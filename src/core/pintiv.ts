// The part that loads with the page: init, the config (fetched when the browser is idle), the
// button, the shortcut and the page-error buffers. The UI, capture and upload load on first open.
//
// The config: sessionStorage keeps a copy for the first paint (the button and the page-error
// buffers), for cacheSeconds. It's asked for again on every open, when the tab comes back after a
// while (FRESH_ON_RETURN_MS), and, with the change signal on (src/live/, its own chunk), when the
// dashboard changes it and on every return to the tab (with If-None-Match: a 304 keeps the copy).
// A fresh one applies at once: the button, and what's open.
import type { CoreContext, DiagnosticsPart, Entry, FlushTrigger, Launch, LiveLink, LiveModule, PintivEvent, PintivEventProperties, PintivOptions, PintivSentListener, PintivSentReport, SdkConfig, StuckModule, UiModule, ViewRect } from '../shared/types.ts';
import { launchFor, rectOf } from './launch.ts';
import { featureOn, parseConfig } from './config.ts';
import { buildKind, installId, renewInstallId, resolveApiBase, tokenSaysTester } from './net.ts';
import { armPageErrors } from './page-errors.ts';
import { cleanScreen } from '../shared/screen.ts';
import { drawButton, type Button, type ButtonVia } from './button.ts';
import { parsePosition, savedSpot, spotKey, type Position } from './position.ts';
import { matchShortcut, parseShortcut, type Shortcut } from './shortcut.ts';
import { hintKey, OUTBOX_DB, OUTBOX_HINT } from '../shared/outbox-keys.ts';
import { EMOJI_KEYS } from '../shared/emoji-keys.ts';

export const SDK_VERSION = __PINTIV_VERSION__;
const KEY_RE = /^pk_(test|live)_[A-Za-z0-9]{8,128}$/;
/** A Send feedback button's name, as the API takes it (ButtonPlacementName). */
export const PLACEMENT_RE = /^[A-Za-z0-9_.-]{1,40}$/;
/** The attribute that makes any element a Send feedback button: its value is the placement. */
const FEEDBACK_ATTR = 'data-pintiv-feedback';
const CONFIG_CACHE = 'pintiv.config';
/** pintiv's element, inline and !important: the site's CSS can't hide or move pintiv's layer. */
const HOST_CSS =
  'all:initial;display:block;position:fixed;top:0;left:0;width:0;height:0;overflow:visible;z-index:2147483647;'.replace(/;/g, '!important;');
/** How long an open waits for its fresh config before it opens with the one it has. */
export const OPEN_WAIT_MS = 600;
/** A tab that comes back (visibilitychange to visible) asks again when its config is older than this. */
export const FRESH_ON_RETURN_MS = 60_000;
/**
 * The bounds on config requests from one page, half the API's per-install limit
 * (`config_install`, 120 an hour; `config_ip`, 1,200 an hour): none within MIN_FETCH_GAP_MS of the
 * last (or the config's cacheSeconds, when that's shorter; the change signal's refetch skips this
 * gap), and at most MAX_FETCHES_PER_HOUR in any hour. An open past them uses the config it has. They're per page: several tabs or page
 * loads of one install share the API's limit, and past it (429) the config in use is kept.
 */
export const MIN_FETCH_GAP_MS = 5_000;
export const MAX_FETCHES_PER_HOUR = 60;
/** A config request that hasn't answered by then is dropped, so a stalled one can't hold up later asks. */
export const CONFIG_TIMEOUT_MS = 10_000;

export interface PintivApi {
  init(options: PintivOptions): void;
  /**
   * A Send feedback button: what it does is set in the dashboard (the config's `buttons`), for
   * `placement` (the button's name: 1 to 40 letters, digits, `_`, `-` or `.`) or the default.
   * `from` (the clicked button, or its id) is where pin mode spreads from.
   */
  feedback(options?: { from?: Element | string | null; placement?: string | null }): void;
  /** feedback() with no placement. */
  open(): void;
  /** Fixed: pin mode on this page at once, no chooser; `from` (the clicked button, or its id) is where it spreads from. */
  pinHere(options?: { from?: Element | string | null }): void;
  /** Fixed: on the web, the same as pinHere(): so code reads the same on every platform. */
  pointOut(options?: { from?: Element | string | null }): void;
  setScreen(name: string | null): void;
  identify(token: string | null): void;
  reset(): void;
  /**
   * Listens for `'sent'`: each piece of feedback this page sent, once the server has it (the comment's title,
   * the element, the page's path, the browser, the window's size and a small JPEG of the masked
   * screenshot). Returns the function that stops listening. Nothing is sent to pintiv for it; what
   * the listener throws stays in it. Events other than 'sent' are ignored.
   */
  on(event: 'sent', listener: (report: PintivSentReport) => unknown): () => void;
  isEnabled: boolean;
  /**
   * While true, pintiv shows nothing on its own ("Is this fixed for you?", the button's first-hover
   * tip, the sent pill): what the person opens still opens, the button stays, sending and counts go
   * on. False by default, for this page only. A card already open stays open.
   */
  holdsPrompts: boolean;
  readonly version: string;
}

type Settings = CoreContext['options'] & { position: Position; diagnostics: boolean; usageAnalytics: boolean; onEvent?: (e: PintivEvent, p?: PintivEventProperties) => void };

/** The one warning a site whose domain isn't listed gets (403 `origin_not_allowed`). */
export const ORIGIN_WARNING =
  "pintiv: this site's domain isn't allowed for this project key, so pintiv stays hidden. Add this site's domain in pintiv: Settings › General › Web domains.";

/** A text field (where a shortcut's keys may be typing). */
const isTextField = (t: unknown): boolean =>
  t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement || (t instanceof HTMLElement && t.isContentEditable);

/**
 * Runs `fn`, dropping anything it throws: pintiv never throws into the page. With `fail` (a way
 * into pintiv: a public method, a listener), what it throws is pintiv's own error: fail(e).
 */
function safe<T>(fn: () => T, fail?: (e: unknown) => void): T | undefined {
  try {
    return fn();
  } catch (e) {
    fail?.(e);
    return undefined;
  }
}

/**
 * Where people get stuck's storage (src/stuck/store.ts): the counts not sent yet and the session
 * counter in localStorage, the tab's recent screens in sessionStorage. Deleted by reset(),
 * `usageAnalytics: false` and a config that doesn't say `stuckSignals: true`.
 */
const STUCK_KEY = 'pintiv.stuck';
const dropStuck = (): void => {
  for (const k of [STUCK_KEY, STUCK_KEY + '.session']) safe(() => localStorage.removeItem(k));
  safe(() => sessionStorage.removeItem(STUCK_KEY + '.moves'));
};

/**
 * `loadStuck`: Where people get stuck's chunk (src/stuck/), loaded only once a config says
 * `stuckSignals: true` and the site allows usage analytics.
 */
export function createPintiv(loadUi: () => Promise<UiModule>, loadStuck?: () => Promise<StuckModule>, loadLive?: () => Promise<LiveModule>): PintivApi {
  let settings: Settings | null = null;
  let apiBase = '';
  let config: SdkConfig | null = null;
  /** When `config` was fetched (a cached copy: when it was first fetched). */
  let configAt = 0;
  /** The answer to this page's newest config request, for the change signal (null: none sent, or no answer). */
  let lastRes: Response | null = null;
  let configLoading: Promise<SdkConfig | null> | null = null;
  /** When this page's config requests went out, the last hour's (bounded by MAX_FETCHES_PER_HOUR). */
  let fetchTimes: number[] = [];
  let enabled = true;
  /** The site's holdsPrompts (this page only). */
  let holds = false;
  let screen: string | null = null;
  let identity: string | null = null;
  let host: HTMLElement | null = null;
  let root: ShadowRoot | null = null;
  let button: Button | null = null;
  /** Where the visitor moved the button (saved, or moved on this page), or null: the site's `position`. */
  let spot: Position | null = null;
  let shortcut: Shortcut | null = null;
  let errors: ReturnType<typeof armPageErrors> | null = null;
  let ui: UiModule | null = null;
  let isOpen = false;
  /** Set once pintiv's own code threw (fail): no button, no shortcut, no opens for this page load. */
  let failed = false;
  /** Counts open() calls, so a superseded one can't clear a later one's state. */
  let opens = 0;
  let generation = 0;
  /** The site's on('sent') listeners: the UI chunk calls them (src/ui/sent.ts), never emit(). */
  const listeners = new Set<PintivSentListener>();
  /**
   * pintiv's own code threw (a public method, a listener, the UI): it stays here. Everything pintiv
   * shows closes and the button hides for this page load, rather than staying broken; and, unless
   * `diagnostics: false`, the UI chunk reports it (once per kind, part and frame per page load).
   * The reporter lives in the UI chunk: the page-load script stays within its budget.
   */
  function fail(where: DiagnosticsPart, e: unknown): void {
    safe(() => {
      if (!failed) {
        failed = true;
        closeAll();
      }
      const s = settings;
      if (s?.diagnostics && enabled && !originRefused) {
        theUi().then((u) => u.report?.(apiBase, s.projectKey, where, e)).catch(() => undefined);
      }
    });
  }
  /** The UI chunk, loaded once (a failed load is tried again on the next call). */
  const theUi = (): Promise<UiModule> => Promise.resolve(ui || loadUi()).then((u) => (ui = u));
  /** Runs `fn` at a way into pintiv: what it throws stays in pintiv (fail). */
  const run = <T>(where: DiagnosticsPart, fn: () => T): T | undefined => safe(fn, (e) => fail(where, e));
  // As the server decides for a web call: a local host, or an identity token with tester: true.
  const tester = (): boolean => buildKind(location.hostname) === 'debug' || tokenSaysTester(identity);

  const emit = (event: PintivEvent, properties?: PintivEventProperties): void => {
    safe(() => {
      // Kept to counts, yes/no, fixed names and one emoji (the UI chunk's clean(), src/ui/props.ts).
      // Before the UI loads, only the page-load part's own events come, with fixed values.
      const props = ui?.clean ? ui.clean(properties) : properties;
      // pintiv's anonymous counts: the UI chunk's sender takes them (a few wait here until it loads).
      if (usage.early.length < 20) usage.early.push([event, props]);
      // track() never throws (it catches everything itself).
      ui?.track?.(usage);
      if (props) settings?.onEvent?.(event, props);
      else settings?.onEvent?.(event);
    });
  };

  /** Set once a call got 403 `origin_not_allowed`: no button, no shortcut, one console warning. */
  let originRefused = false;
  /** On (isEnabled), allowed on this origin and not broken (fail): pintiv may show and send. */
  const may = (): boolean => enabled && !originRefused && !failed;
  const refuseOrigin = (): void => {
    if (originRefused) return;
    originRefused = true;
    // The one console line pintiv ever writes: the site's owner needs to know the fix.
    // eslint-disable-next-line no-console
    safe(() => console.warn(ORIGIN_WARNING));
    if (isOpen) safe(() => ui?.close());
    refreshButton();
  };

  const baseHeaders = (): Record<string, string> => ({
    Accept: 'application/json',
    'X-Project-Key': settings?.projectKey ?? '',
    'X-Install-Id': installId(apiBase),
    // A web call: the server decides the build (debug on a local host, else store) from the
    // Origin, so X-Pintiv-Build isn't sent.
    'X-Pintiv-Platform': 'web',
    'X-Pintiv-Sdk-Version': SDK_VERSION,
    ...(settings?.appVersion ? { 'X-Pintiv-App-Version': settings.appVersion } : {}),
  });

  /**
   * For the UI chunk's counts: the config request's headers (no identity token), and when they may
   * go. Where people get stuck's chunk gets it too, with the config, the screen and the version.
   */
  const usage: LiveLink = {
    base: () => apiBase,
    headers: baseHeaders,
    on: () => !!(settings?.usageAnalytics && enabled && !originRefused && config?.enabled),
    originRefused: refuseOrigin,
    early: [],
    cfg: () => config,
    screen: () => screen,
    appVersion: () => settings?.appVersion ?? null,
    emit,
    // "Is this fixed for you?" (applyConfig): the site's masks, and the headers with the identity token.
    mask: () => settings?.mask,
    auth: headers,
    held: () => holds,
    // The change signal (src/live/): whether it may wait (the site's isEnabled, the domain allowed,
    // pintiv working), and a refetch past the gap with its own headers (If-None-Match).
    may,
    res: () => lastRes,
    refetch: (h) => fetchConfig(true, null, h),
  };

  function ensureHost(): ShadowRoot | null {
    if (root) return root;
    const el = document.createElement('pintiv-sdk');
    // Inline !important: the site's CSS can't hide or move pintiv's layer.
    el.style.cssText = HOST_CSS;
    root = el.attachShadow({ mode: 'open' });
    (document.body ?? document.documentElement).appendChild(el);
    host = el;
    return root;
  }

  let buttonFailed = false;
  /** Shown while pintiv is on here; in its "on" look while feedback is open. */
  function refreshButton(): void {
    safe(() => {
      // Open stays shown while a config that turned feedback off waits for the person to finish typing (the UI closes then).
      const visible = (config?.enabled || isOpen) && may();
      if ((!visible && !button) || buttonFailed) return;
      const r = ensureHost();
      if (!r || !settings) return;
      if (!button) {
        // Drawn once; a browser that can't draw it (no constructable stylesheets) isn't asked again.
        buttonFailed = true;
        // Esc on the button: as Esc in pintiv's layer (a field or thread closes first).
        button = drawButton(
          r,
          shortcut,
          (via) => toggle(via),
          () => run('button', () => void (ui?.escape?.() || toggle('esc'))),
          settings.position,
          // Moving it: the UI chunk's (ui/move.ts, whose move() never throws),
          // loaded on the first press, Shift + arrow key or (the first time in this browser) hover.
          (e) =>
            void theUi().then(
              (u) => u.move?.({ el: button?.el, key: spotKey(settings?.projectKey ?? ''), place: (p) => void ((spot = p), refreshButton()), emit, held: usage.held }, e),
              () => undefined,
            ),
        );
        buttonFailed = false;
      }
      // A second init may have moved it; the visitor's own spot wins.
      button.setPosition(spot ?? settings.position);
      // Branding's button colors (the config's buttonColors, light and dark) before it shows, so
      // it never shows pintiv's blue first; none keeps the blue. On pintiv's element, inherited:
      // once the UI loads, its own Branding sheet (ui/brand.ts, on .pv-launch) comes after them.
      (r.host as HTMLElement).style.cssText = HOST_CSS + (config?.buttonColors ?? '');
      button.setVisible(visible);
      // Branding's button label, read from the branding as sent (no parsed field:
      // the page-load budget): `icon_only` keeps it to the disc; absent or anything else, as before.
      button.setOn(isOpen, (config?.branding as { buttonLabel?: unknown } | undefined)?.buttonLabel === 'icon_only');
    });
  }

  /**
   * The button, its pill's words and the shortcut turn commenting on (as open() does) and
   * off (`via` says which, for `commentsToggled`). Off closes everything pintiv shows.
   */
  function toggle(via: ButtonVia | 'shortcut' | 'esc'): void {
    run('button', () => {
      if (!isOpen) {
        // start() checks the rest (init called, nothing open); may() adds pintiv's own error.
        if (!config?.enabled || !may()) return;
        emit('commentsToggled', { state: 'on', via });
        // The page the person is on, with the default's Ask first (ui/buttons.ts).
        start('open', null, 'pintiv');
        return;
      }
      // The pill's words read "Done" while on.
      emit('commentsToggled', { state: 'off', via: via === 'label' ? 'done' : via });
      closeAll();
    });
  }

  /** Feedback closes: the UI's session ends, or an open still loading is dropped. */
  function closeAll(): void {
    // An open still on its way (the config, the chunk) never opens.
    opens++;
    isOpen = false;
    safe(() => ui?.close());
    refreshButton();
  }

  /**
   * Where people get stuck: its chunk loads (and starts, or lifts a pause) only while the config
   * says so and the usage link is on (usageAnalytics, isEnabled, feedback on, the domain allowed);
   * it follows later configs itself. A config that doesn't say so deletes what wasn't sent, loaded or not.
   * The change signal's chunk loads once a config has `configChanges` (and starts, or follows the
   * config, with each one applied): it decides itself, and stops when the config in use doesn't say
   * `enabled: true`.
   */
  function armChunks(): void {
    if (!config) return;
    if (config.configChanges) loadLive?.().then((m) => m.start(usage), () => undefined);
    if (!config.stuckSignals) dropStuck();
    else if (usage.on()) loadStuck?.().then((m) => m.start(usage), () => undefined);
  }

  /** Page errors are recorded only while on for this visitor (a later identify() can make a tester). */
  function armErrors(): void {
    const on = !!config?.enabled && featureOn(config.features.pageErrors, tester());
    if (on && !errors) errors = safe(() => armPageErrors(window, { ignoreBase: `${apiBase}/v1/` })) ?? null;
    if (!on && errors) {
      errors.disarm();
      errors = null;
    }
  }

  function applyConfig(next: SdkConfig, at: number = Date.now()): void {
    config = next;
    configAt = at;
    armErrors();
    armChunks();
    // "Is this fixed for you?": the UI chunk's ask() decides when its card may show (src/ui/fix-ask.ts).
    if (next.fixAsk && next.enabled && enabled) void theUi().then((u) => run('open', () => u.ask?.(usage)), () => undefined);
    // What's open (and the button, once the UI styles it) takes it now; feedback turned off closes
    // once the person isn't typing (src/ui/index.ts).
    run('config', () => ui?.configChanged?.(next));
    refreshButton();
  }

  /** The first-paint copy, while it's within cacheSeconds, with when it was fetched. */
  function readCache(): { config: SdkConfig; at: number } | null {
    return (
      safe(() => {
        const raw = JSON.parse(sessionStorage.getItem(CONFIG_CACHE) ?? 'null') as {
          base: string; key: string; until: number; at?: unknown; json: unknown;
        } | null;
        const now = Date.now();
        if (!raw || raw.base !== apiBase || raw.key !== settings?.projectKey || !(raw.until >= now)) return null;
        const parsed = parseConfig(raw.json);
        if (!parsed) return null;
        // A copy without a valid `at` (written before it was kept) counts as old: asked for again when the tab comes back.
        return { config: parsed, at: Math.min(Number(raw.at) || 0, now) };
      }) ?? null
    );
  }

  /** Keeps the last hour's request times, at most MAX_FETCHES_PER_HOUR of them. */
  function trimFetchTimes(now: number): void {
    fetchTimes = fetchTimes.filter((t) => now - t < 3_600_000 && t <= now).slice(-MAX_FETCHES_PER_HOUR);
  }

  /** Whether one more config request stays within this page's bounds (see MIN_FETCH_GAP_MS); `now_` skips the gap. */
  function mayFetch(now: number, now_?: unknown): boolean {
    trimFetchTimes(now);
    const last = fetchTimes[fetchTimes.length - 1];
    const gap = Math.min(MIN_FETCH_GAP_MS, (config?.cacheSeconds ?? 0) * 1000);
    // A config asked for with another token (identify() since) is asked for again at once.
    if (!now_ && last !== undefined && now - last < gap && (config?.updatesFor ?? null) === identity) return false;
    return fetchTimes.length < MAX_FETCHES_PER_HOUR;
  }

  /**
   * The config: on page load (`fresh` false) the first-paint copy when it's within cacheSeconds,
   * else the API's. With `fresh` (an open, a tab coming back, `now_`: the change signal) always the
   * API's, within the bounds above; past them, the config in use. One request at a time: concurrent
   * calls share it. `now_`'s headers (the change signal's If-None-Match) are added; any answer but a
   * 200 (a 304 too) keeps the config in use.
   */
  function fetchConfig(fresh = false, placement: string | null = null, now_?: Record<string, string>): Promise<SdkConfig | null> {
    if (configLoading) return configLoading;
    if (!fresh) {
      const cached = readCache();
      if (cached) {
        run('config', () => applyConfig(cached.config, cached.at));
        return Promise.resolve(cached.config);
      }
    }
    const now = Date.now();
    // A page with no config yet always asks (it waits for it).
    if (config && !mayFetch(now, now_)) return Promise.resolve(config);
    trimFetchTimes(now);
    fetchTimes.push(now);
    // Every supported browser has AbortController (README: the build's targets); were a page to break it,
    // this throws into the caller's guard (safe/run), as any failed config request.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CONFIG_TIMEOUT_MS);
    // With the identity token, the answer may say the person's update emails are covered
    // (`updates`): kept in memory with the token it was asked with (the UI uses it only for that
    // token's person), never in sessionStorage; a reset() meanwhile drops it.
    let who: string | null | undefined = identity;
    const gen = generation;
    const h = { ...headers(), ...now_ };
    // In a promise, so a fetch the page replaced that throws at once is a failed request like any other.
    configLoading = new Promise<Response>((resolve) =>
      resolve(
        fetch(`${apiBase}/v1/sdk/config`, {
          // A named button's open names it (and the screen, setScreen's), for the dashboard's list.
          headers: placement ? { ...h, 'X-Pintiv-Placement': placement, ...(screen ? { 'X-Pintiv-Screen': encodeURIComponent(screen) } : {}) } : h,
          credentials: 'omit',
          cache: 'no-store',
          signal: ctrl.signal,
        }),
      ),
    )
      .then(async (res) => {
        lastRes = res;
        if (res.status === 403) {
          // The spec's Error: { error: { code, message } }.
          const body = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null;
          if (body?.error?.code === 'origin_not_allowed') refuseOrigin();
          return null;
        }
        if (!res.ok) return null;
        const json: unknown = await res.json();
        const parsed = parseConfig(json);
        // The config isn't the user's (but `updates`): a reset meanwhile drops only that.
        if (parsed) {
          // Asked for before a reset(): not this person's answer (and its ETag isn't theirs: updatesFor undefined, src/live/).
          // (gen - generation: any other generation; the page-load budget)
          if (gen - generation) parsed.updates = parsed.fixAsk = who = undefined;
          parsed.updatesFor = who;
          safe(() =>
            sessionStorage.setItem(
              CONFIG_CACHE,
              JSON.stringify({ base: apiBase, key: settings?.projectKey, at: Date.now(), until: Date.now() + parsed.cacheSeconds * 1000, json: { ...(json as SdkConfig), updates: undefined, fixAsk: undefined } }),
            ),
          );
          run('config', () => applyConfig(parsed));
        }
        return parsed;
      })
      .catch(() => null)
      .then((c) => {
        clearTimeout(timer);
        configLoading = null;
        // A failed fetch keeps any config already in use (as the mobile SDKs keep their cached copy).
        return c ?? config;
      });
    return configLoading;
  }

  /**
   * A tab that comes back asks for a config older than FRESH_ON_RETURN_MS (a site left open while its
   * settings change). With the change signal on, its chunk asks too, at once (src/live/).
   */
  function onVisible(): void {
    run('config', () => {
      if (document.visibilityState !== 'visible' || !settings || !config || !may()) return;
      if (Date.now() - configAt > FRESH_ON_RETURN_MS) void fetchConfig(true);
      flushOutbox('visible');
    });
  }

  function onKey(e: KeyboardEvent): void {
    run('shortcut', () => {
      if (!shortcut || !config?.enabled || !may() || !matchShortcut(e, shortcut)) return;
      // While on, typing in pintiv's own fields (⌥⇧F types a letter on a Mac) never turns it off.
      if (isOpen && safe(() => isTextField(e.composedPath()[0]))) return;
      e.preventDefault();
      emit('shortcutUsed');
      toggle('shortcut');
    });
  }

  function headers(): Record<string, string> {
    return { ...baseHeaders(), ...(identity ? { Authorization: `Bearer ${identity}` } : {}) };
  }

  const idle = (cb: () => void): void => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(cb, { timeout: 3000 });
    else setTimeout(cb, 200);
  };

  /** How many items wait for this project in this browser (the outbox's localStorage hint). */
  const waiting = (s: Settings): number => {
    const n = (JSON.parse(localStorage.getItem(OUTBOX_HINT) ?? 'null') as Record<string, unknown> | null)?.[hintKey(s.projectKey, apiBase)];
    return typeof n === 'number' && n > 0 ? n : 0;
  };

  /**
   * Feedback kept unsent in this browser (the UI's outbox): sent in the background on the page
   * load (once the config says pintiv is on here), on the `online` event, when the tab comes
   * back and when the site signs someone in (identify()). Only a localStorage hint is read until then; the UI chunk loads only when
   * something waits.
   */
  function flushOutbox(trigger: FlushTrigger = 'load'): void {
    safe(() => {
      const s = settings;
      if (!s || !config?.enabled || !may() || !waiting(s)) return;
      const gen = generation;
      // A chunk that doesn't load (or a flush that fails) is dropped: the next trigger tries again.
      idle(() =>
        void theUi()
          .then((u) => (gen !== generation || !may() ? undefined : u.flushOutbox?.({ apiBase, projectKey: s.projectKey, headers, emit, fail, held: usage.held }, trigger)))
          .catch(() => undefined),
      );
    });
  }

  function context(cfg: SdkConfig, r: ShadowRoot, h: HTMLElement, s: Settings, entry: Entry, from: ViewRect | null, fromEl: unknown, sent: Launch['button']): CoreContext {
    const launch = launchFor(entry, cfg, tester(), from, sent);
    return {
      launch,
      measureFrom: () => (launch.direct || sent ? (rectOf(fromEl) ?? launch.from) : null),
      options: { ...s, position: spot ?? s.position },
      config: cfg,
      latest: () => config,
      apiBase,
      headers,
      screen: () => screen,
      isTester: tester(),
      pageErrors: () => (errors ? errors.entries() : null),
      emit,
      originRefused: refuseOrigin,
      button: button?.el ?? null,
      host: h,
      root: r,
      onClosed: () => {
        isOpen = false;
        emit('closed');
        refreshButton();
      },
      sdkVersion: SDK_VERSION,
      fail,
      sent: listeners,
    };
  }

  /**
   * Every way in: feedback() and open() (`via` call), pintiv's button and the shortcut (`via`
   * pintiv), pinHere() and pointOut() (no `via`: fixed). Same rules: configured, enabled, allowed, not open.
   */
  function start(entry: Entry, options: unknown, via?: 'call' | 'pintiv'): void {
    run('open', () => {
      const s = settings;
      if (!s || isOpen || !may()) return;
      const o = options && typeof options === 'object' ? (options as { from?: unknown; placement?: unknown }) : null;
      // `from`: the element, or its id.
      let fromEl: unknown = o?.from;
      if (typeof fromEl == 'string') fromEl = document.getElementById(fromEl);
      // A name the API would refuse is never sent: that button follows the default (and the UI
      // warns in the console on a local host).
      const p = via === 'call' ? o?.placement : null;
      const placement = typeof p === 'string' && PLACEMENT_RE.test(p) ? p : null;
      if (placement) entry = 'placement';
      const sent = via ? { via, placement, ...(p != null && !placement ? { invalid: true } : {}) } : undefined;
      // The button's box now; measured again just before the page freezes (it may have moved).
      const from = rectOf(fromEl);
      isOpen = true;
      refreshButton();
      const gen = generation;
      const id = ++opens;
      void (async () => {
        let opened = false;
        try {
          // Every open asks for the config again, while the UI chunk loads. The fresh one is used
          // when it comes within OPEN_WAIT_MS; otherwise the open goes on with the config it has,
          // and the fresh one (applied when it arrives) is the next open's. A page with no
          // config yet waits for it.
          const had = config;
          const fresh = fetchConfig(true, placement);
          const uiLoading = ui ?? (had?.enabled ? loadUi() : null);
          // A chunk that fails is caught where it's awaited; this keeps it from being unhandled meanwhile.
          // (A loaded chunk has no catch: only a load is caught.)
          void (uiLoading as Promise<UiModule> | null)?.catch?.(() => undefined);
          let cfg: SdkConfig | null;
          if (had) {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), OPEN_WAIT_MS)));
            cfg = (await Promise.race([fresh, late])) ?? config;
            clearTimeout(timer);
          } else {
            cfg = await fresh;
          }
          const r = ensureHost();
          if (!cfg || !cfg.enabled || !r || !host || gen !== generation || !may()) return;
          ui ??= await (uiLoading ?? loadUi());
          // A reset, isEnabled = false or the project turning feedback off while the UI loaded.
          // Or the origin refused by the open's own request, answered while the chunk loaded.
          if (gen !== generation || id !== opens || !isOpen || !config?.enabled || !may()) return;
          emit('opened', { entry, placementNamed: !!placement });
          // The site's onEvent may have turned pintiv off or reset it just now (a reset, and pintiv's
          // own error, end the open: isOpen is false).
          if (!isOpen || !may()) return;
          opened = true;
          // The newest config: a fresh one that came after OPEN_WAIT_MS but before the chunk is used.
          const u = ui;
          const h = host;
          run('open', () => u.open(context(config ?? cfg, r, h, s, entry, from, fromEl, sent)));
        } catch {
          // the chunk didn't load: nothing opens
        } finally {
          // Only this open's own flag: a later open() may be under way.
          if (!opened && id === opens) {
            isOpen = false;
            refreshButton();
          }
        }
      })();
    });
  }

  const api: PintivApi = {
    version: SDK_VERSION,
    init(options) {
      run('start', () => {
        if (!options || typeof options.projectKey !== 'string') return;
        // A throwing getter is an invalid position: the default.
        const position = safe(() => options.position);
        if (settings) {
          // A second init for the same project (after the script tag's autostart) adds what it
          // can still change: masks, events, keepQuery, the button's position. Anything else is ignored.
          if (options.projectKey !== settings.projectKey) return;
          const s = (settings = { ...settings });
          if (Array.isArray(options.mask)) s.mask = [...new Set(s.mask.concat(options.mask.filter((m) => typeof m === 'string')))];
          if (typeof options.onEvent === 'function') s.onEvent = options.onEvent;
          if (options.keepQuery !== undefined) s.keepQuery = options.keepQuery === true;
          if (position !== undefined) {
            s.position = parsePosition(position);
            refreshButton();
            if (isOpen) ui?.moved?.(spot ?? settings.position);
          }
          return;
        }
        if (!KEY_RE.test(options.projectKey)) return;
        const base = resolveApiBase(options.apiHost);
        if (!base) return;
        apiBase = base;
        const sc = options.shortcut === undefined ? 'alt+shift+f' : options.shortcut;
        settings = {
          projectKey: options.projectKey,
          apiHost: options.apiHost ?? 'production',
          mask: Array.isArray(options.mask) ? options.mask.filter((m) => typeof m === 'string') : [],
          shortcut: sc,
          keepQuery: options.keepQuery === true,
          position: parsePosition(position),
          diagnostics: options.diagnostics !== false,
          usageAnalytics: options.usageAnalytics !== false,
          appVersion:
            typeof options.appVersion === 'string' && /^[0-9A-Za-z][0-9A-Za-z._+-]{0,63}$/.test(options.appVersion.trim())
              ? options.appVersion.trim()
              : null,
          ...(typeof options.onEvent === 'function' ? { onEvent: options.onEvent } : {}),
        };
        shortcut = sc ? parseShortcut(sc) : null;
        // The visitor's own spot, from an earlier page (or none: the site's position).
        spot = savedSpot(settings.projectKey);
        // No usage analytics: Where people get stuck's counts from before are dropped unsent.
        if (!settings.usageAnalytics) dropStuck();
        if (shortcut) document.addEventListener('keydown', onKey, true);
        idle(() => safe(() => void fetchConfig().then(() => flushOutbox(), () => undefined)));
        // Any element with data-pintiv-feedback="<placement>" is a Send feedback button: a click on
        // it (or in it) opens feedback, with no code. An empty value: the default.
        document.addEventListener('click', (e) =>
          run('open', () => {
            const n = e.composedPath().find((t) => t instanceof Element && t.hasAttribute(FEEDBACK_ATTR)) as Element | undefined;
            if (!n) return;
            // A submit button in a form (a <button> is one by default) opens feedback, not the form.
            const b = n as HTMLButtonElement;
            if (b.form && b.type === 'submit') e.preventDefault();
            start('open', { from: n, placement: n.getAttribute(FEEDBACK_ATTR) || null }, 'call');
          }),
        );
        document.addEventListener('visibilitychange', onVisible);
        addEventListener('online', () => flushOutbox('online'));
      });
    },
    // `options` is read inside start()'s safe(): a throwing getter or Proxy never reaches the page.
    feedback(options) {
      start('open', options, 'call');
    },
    open() {
      start('open', null, 'call');
    },
    // `options` is read inside start()'s safe(): a throwing getter or Proxy never reaches the page.
    pinHere(options) {
      start('pin_here', options);
    },
    pointOut(options) {
      start('point_out', options);
    },
    setScreen(name) {
      run('start', () => {
        screen = cleanScreen(name);
        // Where people get stuck follows the screen (back and forth, sessions).
        usage.screenChanged?.();
      });
    },
    identify(token) {
      run('identity', () => {
        const before = identity;
        // 1 to 8,192 characters, none of them whitespace.
        identity = typeof token === 'string' && /^\S{1,8192}$/.test(token) ? token : null;
        safe(armErrors);
        // Someone else is signed in: an open My feedback shows their waiting reports, not the last one's;
        // while open, the settings are asked for again with the new token (where updates go).
        // Closed too, once there's a config: the new person's "Is this fixed for you?" comes with it.
        // While pintiv is off (isEnabled false, the domain refused, or broken), nothing is asked for.
        // The same person signed in again: what their run-out sign-in kept goes now (flushOutbox
        // checks the rest), not after its pause.
        if (identity !== before) {
          if (config && may()) void fetchConfig(true);
          flushOutbox('identify');
          ui?.identityChanged?.();
        }
      });
    },
    reset() {
      run('identity', () => {
        generation++;
        identity = null;
        // The person's update emails (the config's `updates`) are forgotten with them.
        if (config) config.updates = config.fixAsk = undefined;
        armErrors();
        // What's open closes (closeAll marks it closed first: an open() from a listener of the close stands).
        closeAll();
        if (settings) renewInstallId(apiBase);
      });
      run('identity', () => ui?.identityChanged?.());
      // Unsent feedback is the previous user's: deleted (the database, and the UI's copy in memory),
      // each one savedReportExpired (`signOut`), told once the hint is gone: a reset() from that
      // event's listener finds nothing waiting (never a loop).
      let n = safe(() => (settings ? Math.min(waiting(settings), 10) : 0)) ?? 0;
      // The picker's Frequently used and skin tone are the previous user's too.
      // And Where people get stuck's counts not sent yet (its chunk drops its own copy when the install ID changes).
      // And the outbox's pacing (when each item was last tried, and a 401's sign-in mark: the
      // UI's OUTBOX_STALLED and OUTBOX_FLUSHED), also when the UI never loaded on this page.
      for (const k of [OUTBOX_HINT, OUTBOX_HINT + '.stalled', OUTBOX_HINT + '.flushed', ...EMOJI_KEYS]) safe(() => localStorage.removeItem(k));
      // emit() never throws.
      for (; n > 0; n--) emit('savedReportExpired', { reason: 'signOut' });
      dropStuck();
      safe(() => void indexedDB.deleteDatabase(OUTBOX_DB));
      // The counts not sent yet are the previous user's, reset()'s own above too: dropped here and
      // by the UI's clearOutbox() (synchronously, before anything is sent with the new install ID).
      usage.early.length = 0;
      safe(() => void ui?.clearOutbox?.()?.catch(() => undefined));
    },
    on(event, listener) {
      // Never throws: a strict comparison and a Set (a listener added twice is one). The page-load budget
      // (10 KB) leaves room for nothing more: the UI chunk calls the first 50 only, each guarded
      // (src/ui/sent.ts), so a non-function only fails in its own try.
      if (event === 'sent') listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get isEnabled() {
      return enabled;
    },
    set isEnabled(v: boolean) {
      enabled = v !== false;
      run('button', () => {
        // Off: every request stops (open or not), and what's open closes.
        if (!enabled) ui?.close(true);
        refreshButton();
        // isEnabled back on: Where people get stuck may start now, and the change signal wait (or stop).
        armChunks();
        // On again after identify() while off: what identify() would have asked for, now.
        if (may() && config && config.updatesFor !== identity) {
          void fetchConfig(true);
          flushOutbox('identify');
        }
      });
    },
    get holdsPrompts() {
      return holds;
    },
    // Only `true` holds. Let go, a waiting ask looks again a second later (src/ui/fix-ask.ts).
    set holdsPrompts(v: boolean) {
      holds = v === true;
      // ask() never throws (src/ui/index.ts).
      ui?.ask?.(usage);
    },
  };
  return api;
}
