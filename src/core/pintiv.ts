// The part that loads with the page: init, the config (fetched when the browser is idle), the
// button, the shortcut and the page-error buffers. The UI, capture and upload load on first open.
//
// The config: sessionStorage keeps a copy for the first paint (the button and the page-error
// buffers), for cacheSeconds. What an open uses is asked for again on every open, so a change made
// in the dashboard shows the next time feedback opens; and again when the tab comes back after a
// while (FRESH_ON_RETURN_MS).
import type { CoreContext, DiagnosticsPart, Entry, PintivEvent, PintivEventProperties, PintivOptions, SdkConfig, UiModule, ViewRect } from '../shared/types.ts';
import { launchFor, rectOf } from './launch.ts';
import { featureOn, parseConfig } from './config.ts';
import { buildKind, installId, renewInstallId, resolveApiBase, tokenSaysTester } from './net.ts';
import { armPageErrors } from './page-errors.ts';
import { cleanScreen } from '../shared/screen.ts';
import { drawButton, type Button, type ButtonVia } from './button.ts';
import { matchShortcut, parseShortcut, type Shortcut } from './shortcut.ts';
import { hintKey, OUTBOX_DB, OUTBOX_HINT } from '../shared/outbox-keys.ts';
import { EMOJI_FREQUENT_KEY, EMOJI_TONE_KEY, ONE_EMOJI } from '../shared/emoji.ts';

export const SDK_VERSION = __PINTIV_VERSION__;
const KEY_RE = /^pk_(test|live)_[A-Za-z0-9]{8,128}$/;
const CONFIG_CACHE = 'pintiv.config';
/** How long an open waits for its fresh config before it opens with the one it has. */
export const OPEN_WAIT_MS = 600;
/** A tab that comes back (visibilitychange to visible) asks again when its config is older than this. */
export const FRESH_ON_RETURN_MS = 60_000;
/**
 * The bounds on config requests from one page, half the API's per-install limit
 * (`config_install`, 120 an hour; `config_ip`, 1,200 an hour): none within MIN_FETCH_GAP_MS of the
 * last (or the config's cacheSeconds, when that's shorter), and at most MAX_FETCHES_PER_HOUR in
 * any hour. An open past them uses the config it has. They're per page: several tabs or page
 * loads of one install share the API's limit, and past it (429) the config in use is kept.
 */
export const MIN_FETCH_GAP_MS = 5_000;
export const MAX_FETCHES_PER_HOUR = 60;
/** A config request that hasn't answered by then is dropped, so a stalled one can't hold up later asks. */
export const CONFIG_TIMEOUT_MS = 10_000;

export interface PintivApi {
  init(options: PintivOptions): void;
  /** The chooser (or the config's entry), as before. */
  open(): void;
  /** Pin mode on this page at once, no chooser; `from` (the clicked button) is where it spreads from. */
  pinHere(options?: { from?: Element | null }): void;
  /** On the web, the same as pinHere(): so code reads the same on every platform. */
  pointOut(options?: { from?: Element | null }): void;
  setScreen(name: string | null): void;
  identify(token: string | null): void;
  reset(): void;
  isEnabled: boolean;
  readonly version: string;
}

type Settings = CoreContext['options'] & { diagnostics: boolean; onEvent?: (e: PintivEvent, p?: PintivEventProperties) => void };

/** The one warning a site whose domain isn't listed gets (403 `origin_not_allowed`). */
export const ORIGIN_WARNING =
  "pintiv: this site's domain isn't allowed for this project key, so pintiv stays hidden. Add this site's domain in pintiv: Settings › General › Web domains.";

const PROP_NUMBERS = ['count', 'anchored', 'byScroll', 'byScreen', 'offscreen', 'imagesCount', 'waitSeconds', 'comments'] as const;
/**
 * Each fixed-name property and its values, space-separated: one table and one loop cost the
 * page-load bundle less than a check per property (pintiv.js has a 10 KB budget).
 */
const PROP_NAMES: Record<string, string> = {
  scope: 'mine all',
  entry: 'open point_out pin_here',
  tool: 'arrow box pen highlight hide',
  charsBucket: '1-19 20-49 50-99 100-199 200+',
  screenshot: 'kept removed none',
  on: 'feedback reply team_reply',
  from: 'pin_mode chip picker frequent search box similar',
  source: 'picker paste drop',
  via: 'keep hide_part button label shortcut done esc app pintiv',
  state: 'on off',
  reason: 'age limit signOut refused',
};

/** An event's properties, kept to counts, yes/no, fixed names and one emoji (never text): anything else is dropped. */
export function cleanProperties(p: PintivEventProperties | undefined): PintivEventProperties | undefined {
  if (!p || typeof p !== 'object') return undefined;
  const out: Record<string, unknown> = {};
  for (const k of PROP_NUMBERS) {
    const v = p[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(0, Math.round(v));
  }
  for (const k of Object.keys(PROP_NAMES)) {
    const v = (p as Record<string, unknown>)[k];
    if (typeof v === 'string' && PROP_NAMES[k]?.split(' ').includes(v)) out[k] = v;
  }
  const e = p.emoji;
  if (typeof e === 'string' && e.length < 33 && new TextEncoder().encode(e).length < 33 && ONE_EMOJI.test(e)) out.emoji = e;
  if (typeof p.drew === 'boolean') out.drew = p.drew;
  if (typeof p.updates === 'boolean') out.updates = p.updates;
  if (typeof p.on === 'boolean') out.on = p.on;
  if (typeof p.loaded === 'boolean') out.loaded = p.loaded;
  return Object.keys(out).length ? out : undefined;
}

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

export function createPintiv(loadUi: () => Promise<UiModule>): PintivApi {
  let settings: Settings | null = null;
  let apiBase = '';
  let config: SdkConfig | null = null;
  /** When `config` was fetched (a cached copy: when it was first fetched). */
  let configAt = 0;
  let configLoading: Promise<SdkConfig | null> | null = null;
  /** When this page's config requests went out, the last hour's (bounded by MAX_FETCHES_PER_HOUR). */
  let fetchTimes: number[] = [];
  let enabled = true;
  let screen: string | null = null;
  let identity: string | null = null;
  let host: HTMLElement | null = null;
  let root: ShadowRoot | null = null;
  let button: Button | null = null;
  let shortcut: Shortcut | null = null;
  let errors: ReturnType<typeof armPageErrors> | null = null;
  let ui: UiModule | null = null;
  let isOpen = false;
  /** Set once pintiv's own code threw (fail): no button, no shortcut, no opens for this page load. */
  let failed = false;
  /** Counts open() calls, so a superseded one can't clear a later one's state. */
  let opens = 0;
  let generation = 0;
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
      if (s?.diagnostics && !originRefused) {
        Promise.resolve(ui || loadUi()).then((u) => u.report?.(apiBase, s.projectKey, where, e)).catch(() => undefined);
      }
    });
  }
  /** Runs `fn` at a way into pintiv: what it throws stays in pintiv (fail). */
  const run = <T>(where: DiagnosticsPart, fn: () => T): T | undefined => safe(fn, (e) => fail(where, e));
  // As the server decides for a web call: a local host, or an identity token with tester: true.
  const tester = (): boolean => buildKind(location.hostname) === 'debug' || tokenSaysTester(identity);

  const emit = (event: PintivEvent, properties?: PintivEventProperties): void => {
    safe(() => {
      const props = cleanProperties(properties);
      if (props) settings?.onEvent?.(event, props);
      else settings?.onEvent?.(event);
    });
  };

  /** Set once a call got 403 `origin_not_allowed`: no button, no shortcut, one console warning. */
  let originRefused = false;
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
  });

  function ensureHost(): ShadowRoot | null {
    if (root) return root;
    const el = document.createElement('pintiv-sdk');
    // Inline !important: the site's CSS can't hide or move pintiv's layer.
    el.style.cssText =
      'all:initial!important;display:block!important;position:fixed!important;top:0!important;left:0!important;' +
      'width:0!important;height:0!important;overflow:visible!important;z-index:2147483647!important;';
    root = el.attachShadow({ mode: 'open' });
    (document.body ?? document.documentElement).appendChild(el);
    host = el;
    return root;
  }

  let buttonFailed = false;
  /** Shown while pintiv is on here; in its "on" look while feedback is open. */
  function refreshButton(): void {
    safe(() => {
      const visible = !!config?.enabled && enabled && !originRefused && !failed;
      if ((!visible && !button) || buttonFailed) return;
      const r = ensureHost();
      if (!r || !settings) return;
      if (!button) {
        // Drawn once; a browser that can't draw it (no constructable stylesheets) isn't asked again.
        buttonFailed = true;
        // Esc on the button: as Esc in pintiv's layer (a field or thread closes first).
        button = drawButton(r, shortcut, (via) => toggle(via), () => run('button', () => void (ui?.escape?.() || toggle('esc'))));
        buttonFailed = false;
      }
      button.setVisible(visible);
      button.setOn(isOpen);
    });
  }

  /**
   * The button, its pill's words and the shortcut turn commenting on (as open() does) and
   * off (`via` says which, for `commentsToggled`). Off closes everything pintiv shows.
   */
  function toggle(via: ButtonVia | 'shortcut' | 'esc'): void {
    run('button', () => {
      if (!isOpen) {
        if (!settings || !enabled || originRefused || !config?.enabled) return;
        emit('commentsToggled', { state: 'on', via });
        api.open();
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
    if (!next.enabled && isOpen) ui?.close();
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
        // A copy written before `at` was kept: as old as cacheSeconds allows.
        const at = typeof raw.at === 'number' && raw.at <= now ? raw.at : raw.until - parsed.cacheSeconds * 1000;
        return { config: parsed, at };
      }) ?? null
    );
  }

  /** Keeps the last hour's request times, at most MAX_FETCHES_PER_HOUR of them. */
  function trimFetchTimes(now: number): void {
    fetchTimes = fetchTimes.filter((t) => now - t < 3_600_000 && t <= now).slice(-MAX_FETCHES_PER_HOUR);
  }

  /** Whether one more config request stays within this page's bounds (see MIN_FETCH_GAP_MS). */
  function mayFetch(now: number): boolean {
    trimFetchTimes(now);
    const last = fetchTimes[fetchTimes.length - 1];
    const gap = Math.min(MIN_FETCH_GAP_MS, (config?.cacheSeconds ?? 0) * 1000);
    // A config asked for with another token (identify() since) is asked for again at once.
    if (last !== undefined && now - last < gap && (config?.updatesFor ?? null) === identity) return false;
    return fetchTimes.length < MAX_FETCHES_PER_HOUR;
  }

  /**
   * The config: on page load (`fresh` false) the first-paint copy when it's within cacheSeconds,
   * else the API's. With `fresh` (an open, a tab coming back) always the API's, within the bounds
   * above; past them, the config in use. One request at a time: concurrent calls share it.
   */
  function fetchConfig(fresh = false): Promise<SdkConfig | null> {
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
    if (config && !mayFetch(now)) return Promise.resolve(config);
    trimFetchTimes(now);
    fetchTimes.push(now);
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => ctrl?.abort(), CONFIG_TIMEOUT_MS);
    // With the identity token, the answer may say the person's update emails are covered
    // (`updates`): kept in memory with the token it was asked with (the UI uses it only for that
    // token's person), never in sessionStorage; a reset() meanwhile drops it.
    const who = identity;
    const gen = generation;
    // In a promise, so a fetch the page replaced that throws at once is a failed request like any other.
    configLoading = new Promise<Response>((resolve) =>
      resolve(
        fetch(`${apiBase}/v1/sdk/config`, {
          headers: headers(),
          credentials: 'omit',
          cache: 'no-store',
          ...(ctrl ? { signal: ctrl.signal } : {}),
        }),
      ),
    )
      .then(async (res) => {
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
          parsed.updates = gen === generation ? (json as SdkConfig).updates : undefined;
          parsed.updatesFor = who;
          safe(() =>
            sessionStorage.setItem(
              CONFIG_CACHE,
              JSON.stringify({ base: apiBase, key: settings?.projectKey, at: Date.now(), until: Date.now() + parsed.cacheSeconds * 1000, json: { ...(json as SdkConfig), updates: undefined } }),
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

  /** A tab that comes back asks for a config older than FRESH_ON_RETURN_MS (a site left open while its settings change). */
  function onVisible(): void {
    run('config', () => {
      if (document.visibilityState !== 'visible' || !settings || !config || originRefused) return;
      if (Date.now() - configAt > FRESH_ON_RETURN_MS) void fetchConfig(true);
      flushOutbox('visible');
    });
  }

  function onKey(e: KeyboardEvent): void {
    run('shortcut', () => {
      if (!shortcut || !config?.enabled || originRefused || failed || !enabled || !matchShortcut(e, shortcut)) return;
      // While on, typing in pintiv's own fields (⌥⇧F types a letter on a Mac) never turns it off.
      if (isOpen && safe(() => isTextField(e.composedPath()[0]))) return;
      e.preventDefault();
      emit('shortcutUsed');
      toggle('shortcut');
    });
  }

  const headers = (): Record<string, string> => ({ ...baseHeaders(), ...(identity ? { Authorization: `Bearer ${identity}` } : {}) });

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
   * load (once the config says pintiv is on here), on the `online` event and when the tab comes
   * back. Only a localStorage hint is read until then; the UI chunk loads only when
   * something waits.
   */
  function flushOutbox(trigger: 'load' | 'online' | 'visible' = 'load'): void {
    safe(() => {
      const s = settings;
      if (!s || !config?.enabled || !enabled || originRefused || failed || !waiting(s)) return;
      const gen = generation;
      idle(() => {
        void (async () => {
          try {
            ui ??= await loadUi();
            if (gen !== generation || !enabled || originRefused) return;
            await ui.flushOutbox?.({ apiBase, projectKey: s.projectKey, headers, emit, fail }, trigger);
          } catch {
            // the chunk didn't load: the next trigger tries again
          }
        })();
      });
    });
  }

  function context(cfg: SdkConfig, r: ShadowRoot, h: HTMLElement, s: Settings, entry: Entry, from: ViewRect | null, fromEl: unknown): CoreContext {
    const launch = launchFor(entry, cfg, tester(), from);
    return {
      launch,
      measureFrom: () => (launch.direct ? (rectOf(fromEl) ?? launch.from) : null),
      options: s,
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
    };
  }

  /** Every way in: open(), pinHere() and pointOut(). Same rules: configured, enabled, allowed, not open. */
  function start(entry: Entry, options: unknown): void {
    run('open', () => {
      const s = settings;
      if (!s || isOpen || !enabled || originRefused || failed) return;
      const fromEl: unknown = options && typeof options === 'object' ? (options as { from?: unknown }).from : null;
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
          const fresh = fetchConfig(true);
          const uiLoading = ui ?? (had?.enabled ? loadUi() : null);
          // A chunk that fails is caught where it's awaited; this keeps it from being unhandled meanwhile.
          if (uiLoading instanceof Promise) uiLoading.catch(() => undefined);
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
          if (!cfg || !cfg.enabled || !r || !host || gen !== generation || !enabled || originRefused) return;
          ui ??= await (uiLoading ?? loadUi());
          // A reset, isEnabled = false or the project turning feedback off while the UI loaded.
          // Or the origin refused by the open's own request, answered while the chunk loaded.
          if (gen !== generation || id !== opens || !isOpen || !enabled || !config?.enabled || originRefused || failed) return;
          emit('opened', { entry });
          opened = true;
          // The newest config: a fresh one that came after OPEN_WAIT_MS but before the chunk is used.
          const u = ui;
          const h = host;
          run('open', () => u.open(context(config ?? cfg, r, h, s, entry, from, fromEl)));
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
        if (settings) {
          // A second init for the same project (after the script tag's autostart) adds what it
          // can still change: masks, events, keepQuery. Anything else is ignored.
          if (options.projectKey !== settings.projectKey) return;
          if (Array.isArray(options.mask)) {
            const more = options.mask.filter((m) => typeof m === 'string');
            settings = { ...settings, mask: [...new Set(settings.mask.concat(more))] };
          }
          if (typeof options.onEvent === 'function') settings = { ...settings, onEvent: options.onEvent };
          if (options.keepQuery !== undefined) settings = { ...settings, keepQuery: options.keepQuery === true };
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
          diagnostics: options.diagnostics !== false,
          appVersion:
            typeof options.appVersion === 'string' && /^[0-9A-Za-z][0-9A-Za-z._+-]{0,63}$/.test(options.appVersion.trim())
              ? options.appVersion.trim()
              : null,
          ...(typeof options.onEvent === 'function' ? { onEvent: options.onEvent } : {}),
        };
        shortcut = sc ? parseShortcut(sc) : null;
        if (shortcut) document.addEventListener('keydown', onKey, true);
        idle(() => safe(() => void fetchConfig().then(() => flushOutbox(), () => undefined)));
        document.addEventListener('visibilitychange', onVisible);
        addEventListener('online', () => flushOutbox('online'));
      });
    },
    open() {
      start('open', null);
    },
    // `options` is read inside start()'s safe(): a throwing getter or Proxy never reaches the page.
    pinHere(options) {
      start('pin_here', options);
    },
    pointOut(options) {
      start('point_out', options);
    },
    setScreen(name) {
      run('start', () => (screen = cleanScreen(name)));
    },
    identify(token) {
      run('identity', () => {
        const before = identity;
        identity = typeof token === 'string' && token.length > 0 && token.length <= 8192 && !/\s/.test(token) ? token : null;
        safe(armErrors);
        // Someone else is signed in: an open My feedback shows their waiting reports, not the last one's;
        // while open, the settings are asked for again with the new token (where updates go).
        if (identity !== before) {
          if (isOpen) void fetchConfig(true);
          ui?.identityChanged?.();
        }
      });
    },
    reset() {
      run('identity', () => {
        generation++;
        identity = null;
        // The person's update emails (the config's `updates`) are forgotten with them.
        if (config) config.updates = undefined;
        armErrors();
        if (isOpen) ui?.close();
        isOpen = false;
        refreshButton();
        if (settings) renewInstallId(apiBase);
      });
      run('identity', () => ui?.identityChanged?.());
      // Unsent feedback is the previous user's: deleted (the database, and the UI's copy in memory),
      // each one savedReportExpired (`signOut`).
      safe(() => {
        for (let n = settings ? Math.min(waiting(settings), 10) : 0; n > 0; n--) emit('savedReportExpired', { reason: 'signOut' });
      });
      safe(() => localStorage.removeItem(OUTBOX_HINT));
      // The picker's Frequently used and skin tone are the previous user's too.
      safe(() => localStorage.removeItem(EMOJI_FREQUENT_KEY));
      safe(() => localStorage.removeItem(EMOJI_TONE_KEY));
      safe(() => void indexedDB.deleteDatabase(OUTBOX_DB));
      safe(() => void ui?.clearOutbox?.()?.catch(() => undefined));
    },
    get isEnabled() {
      return enabled;
    },
    set isEnabled(v: boolean) {
      enabled = v !== false;
      run('button', () => {
        if (!enabled && isOpen) ui?.close();
        refreshButton();
      });
    },
  };
  return api;
}
