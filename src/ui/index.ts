// The part loaded on first open: the chooser (with My feedback), pin mode with the pintiv bar
// (the pins already on the page, edge markers, Mine | All, the filters and ✎ Draw), the comment
// box (with similar feedback), a pin's thread, their phone sheets, the capture and the upload.
// Everything is drawn in pintiv's shadow root; every failure is caught and closes pintiv quietly.
//
// Send closes the comment box at once and pin mode stays on; the upload runs in the
// background (the full-page screenshot rendered after Send, kept in the outbox until the server
// has it). A send that gets no answer, or 408/429/5xx once its retries are spent, is saved:
// the "Saved" pill and the pin's cloud-off mark until the outbox sends it (the
// `online` event, the tab coming back, a page load). One the server refused gets the warning mark
// and a notice. Your own pins on this page show filled, with a card on hover or focus,
// even with Pins off.
//
// Pin mode doesn't freeze the page. The page shows live under the tint and scrolls as it
// does without pintiv (wheel, trackpad, scrollbars, touch drags; keys while focus is in pintiv's
// layer, see scroll.ts). The stage lets pointers through; a press on the page is taken at the
// window (capture phase) and drops a pin where it lands, so the page never sees it. What pintiv
// draws (pins, the drop, the open comment box, the drawing, the cards) follows the page. The
// viewport is captured as the pin is dropped (the viewport version and the box's thumbnail), and
// the full page is rendered after Send with the drop mapped at the scroll it was made at.
import type { AskLink, CoreContext, DiagnosticsPart, EntryOption, FlushContext, FlushTrigger, PintivSentReport, ScreenshotHiding, SdkConfig, ViewRect } from '../shared/types.ts';
import { pagePath, reportTitle, sentThumbnail, tellSent } from './sent.ts';
import { askForget, askPutOff, startAsk } from './fix-ask.ts';
import { localHost, PLACEMENT_WARNING, planOpen, type OpenPlan } from './buttons.ts';
import { screenshotHiding } from '../shared/hiding.ts';
import { onScreen, popoverPlace, promptPlacement, SPREAD_EASING, SPREAD_MS, spreadCircle } from './prompt.ts';
import { sheet } from '../shared/mark.ts';
import { uiConfig } from './config.ts';
// Moving the pintiv button: UiModule.move.
export { move } from './move.ts';
import { viewport } from './move.ts';
import { featureOn } from '../shared/feature.ts';
import { cleanScreen } from '../shared/screen.ts';
import { api, type MyFeedbackItem, type Pin, type PinQuery, type PinSpot, type Reaction, type ReactionFrom, type Thread } from './api.ts';
import { reactedIn, withReaction } from './reactions.ts';
import { CHIP_CSS, findStatus } from './chip.ts';
import { burnedCopy, DrawingModel, MAX_HIDES, MAX_MARKS, type AnnotationMark, type DrawMark } from './draw.ts';
import { DRAW_CSS, drawOverlay, type DrawingHandle } from './draw-ui.ts';
import { drawingLoaded, loadDrawing } from './drawing-split.ts';
import type * as DrawingChunk from './split/drawing.ts';
import { loadColor, saveColor, TOOLS_CSS, TOOLS_TEXT, toolsBar, type PinTool, type ToolsBar } from './tools.ts';
import { badgeCount, defaults as filterDefaults, load as loadFilters, save as saveFilters, storageKey, toQuery, type PinFilters } from './filters.ts';
import { filterButton, FILTERS_CSS, scopeToggle } from './filters-ui.ts';
import { loadFilters as loadFiltersPanel } from './filters-split.ts';
import type { openFilters as OpenFilters } from './split/filters.ts';
import { fillSplitCss, onSplitCss, SPLIT_TEXT } from './split.ts';
import { ARCHIVE_CSS, archivedToast, type ArchivedToast } from './archive.ts';
import { chooserOption, MY_FEEDBACK_CSS, MY_FEEDBACK_TEXT, type ChooserOption, type MyFeedbackView, type WaitingCard, type WaitingSource } from './my-feedback.ts';
import { loadMyFeedback } from './my-feedback-split.ts';
import type { openMyFeedback as OpenMyFeedback } from './split/my-feedback.ts';
import { PINS_CSS, PinsLayer } from './pins-layer.ts';
import { followDrag, keepScroll, KEY_SAVE_MS, keyMove, MOVE_CSS, movedSpot, moveToast, PIN_MOVE_TEXT, pinTip, scrollAtDrop, type PinTip } from './pin-move.ts';
import { createSimilar, SIMILAR_CSS } from './similar.ts';
import { forgetReplies, stepHint, THREAD_CSS, THREAD_TEXT, type ThreadHandle, type ThreadOptions } from './thread-shared.ts';
import { loadThread, threadLoaded } from './thread-split.ts';
import { UPVOTE_CSS } from './upvote.ts';
import { svg, type Icon } from '../shared/svg.ts';
import { buildAnchor, describeElement, resolveAnchorPath, type WebAnchor } from './anchor.ts';
import { captureFullPage, captureViewport, watchPasswords, dropRegionAt, layoutFingerprint, pageScroller, toJpeg, type Capture, type FullCapture, type LayoutFingerprint } from './capture.ts';
import { fullShot, type DropAt, type ShotMeta } from './full-shot.ts';
import { applyScroll, keyScroll, onScrollbar, scrollerAt, wheelPx } from './scroll.ts';
import { browserOffline, itemSize, keptHeaders, offlineResult, outbox, refusal, whoOf, type DeliverResult, type OutboxChange, type OutboxItem } from './outbox.ts';
import { OFFLINE_CSS, OFFLINE_TEXT, offlineNote, pageVisible, showPill, syncOfflineNote } from './offline.ts';
import { halt as stopRequests, resume } from './halt.ts';
import { OUTBOX_HINT } from '../shared/outbox-keys.ts';
import { CARD_CSS, pinCard, placeCard, type LocalState } from './pin-card.ts';
import { appUpdates, siteName, UPDATES_CSS, UPDATES_TEXT, updatesPopover } from './updates.ts';
import { h, icon, isPhone, reducedMotion, trapFocus } from './dom.ts';
import {
  ICON_BULB, ICON_CHEVRON, ICON_CLOSE, ICON_INFO, ICON_LINK, ICON_OUT, ICON_PIN_TILE, ICON_SUPPORT, LOGO_PIN, PIN_BACKING, PIN_MARK,
} from './icons.ts';
import { buildMeta, capErrors, pageUrl, parseUserAgent, type Browser, type WebErrors } from './meta.ts';
import { fitBesideBox } from './send-key.ts';
import { IMAGE_CODES, idempotencyKey, refusedReason } from './submit.ts';
import { UI_CSS } from './styles.ts';
import { brandCss, brandingOf, forceTheme, referralUrlOf, type BrandTheme } from './brand.ts';
import { DOCK_CSS, keyboardDock, pageSpacer, revealLast, sheetMaxHeight, type KeyboardDock, type PageSpacer } from './dock.ts';
import {
  chip, CHIP_ICONS, FIELD_CSS, FIELD_TEXT, fieldParts, growField, isSendKey, removeConfirm, sentToast, sentWithPopover, shotReview,
  tokenOf, UNDO_MS, type Chip, type Popover, type Toast,
} from './field.ts';
import { imageTray, IMAGES_CSS, revoke as revokeImage, wireDropAndPaste, type ImageTray, type PreparedImage } from './images.ts';
import { charsBucket } from '../shared/buckets.ts';
import type { PintivEvent, UsageLink } from '../shared/types.ts';
import { quietly, usage, usageIfAny, type UsageFlow } from './usage.ts';
import { PinPreview } from './preview.ts';
import { isSampleId, placeNear, SAMPLE_FIRE_MS, SAMPLE_REPLY_MS, sampleOf, samplePins, SAMPLES_CSS, SAMPLES_TEXT, samplesLabel, sandboxOf, type YoursHandle } from './samples.ts';
import { loadSamples, samplesLoaded, type SamplesChunk } from './samples-split.ts';
import { counts as placementCounts } from './placement.ts';
import { centerPlan, screenOrder, ScrollGestures, type Axis, type ScrollBox } from './pin-scroll.ts';
import { fail, guard, report as reportError, setFail, settle } from './diagnostics.ts';

/** The thread chunk's openThread (split/thread.ts), handed over once it's loaded. */
type OpenThread = (o: ThreadOptions) => ThreadHandle;

const DRAG_MIN = 6;
/** A touch that moved further than this (CSS px) before its release isn't a tap. */
const TAP_SLOP = 10;
/** How long the click after a tap's drop is waited for (and swallowed). */
const SWALLOW_MS = 700;
/** The open comment box's pin, as the pins layer knows it (for the edge markers). */
export const DRAFT_ID = 'draft:composer';
/** Pointer events on the page that pin mode keeps from it (the stage lets pointers through). */
/** Keys that scroll up and down (on the page, or from pin mode's stage). */
const SCROLL_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
/** The most ancestors read for the boxes that scroll around a pin. */
const MAX_BOX_LEVELS = 24;
const PAGE_BLOCKED = ['pointerup', 'mousedown', 'mouseup', 'click', 'auxclick', 'dblclick', 'contextmenu', 'touchstart', 'touchend', 'selectstart', 'dragstart'] as const;
/** What pin mode adds to the page while it's on (a sheet the document adopts, removed at the end). */
export const PAGE_CSS = '*,*::before,*::after{cursor:crosshair!important}iframe,frame,embed,object{pointer-events:none!important}';
/** Of those, the ones whose default is cancelled too (a link's click, a focus, a text selection, a drag). */
const PAGE_CANCELLED: ReadonlySet<string> = new Set(['mousedown', 'click', 'auxclick', 'dblclick', 'selectstart', 'dragstart']);
/** How long the "Sent" toast shows: Undo's window. */
export const SENT_NOTE_MS = UNDO_MS;
/** How long past UNDO_MS a held send stays marked held in the outbox (the commit clears it sooner). */
const HOLD_MARGIN_MS = 1000;
/** A send another tab or page is sending: how often this page looks whether it went. */
export const OTHER_POLL_MS = 2000;
/** While a feature the config turned off waits for the person to finish typing, how often it looks again. */
export const OFF_CHECK_MS = 1000;
/** The "↓ N below" marker's own distance from the bottom (its stylesheet's), in px. */
const MARKER_BOTTOM = 16;

/**
 * The "↓ N below" marker's distance from the window's bottom (px; null: its stylesheet's), given
 * its middle `at` and half width, where it would sit (`bottom`) and the toasts and pills at the
 * bottom (`notes`, viewport rects): any of them across its width in the window's lower half puts
 * it 8 px above the highest one, never on top of it or under it.
 */
export function markerBottom(at: number, half: number, bottom: number | null, notes: { left: number; right: number; top: number; bottom: number; width: number; height: number }[], windowH: number): number | null {
  const mine = bottom ?? MARKER_BOTTOM;
  let out = bottom;
  for (const r of notes) {
    if (!(r.width > 0 && r.height > 0) || at + half <= r.left || at - half >= r.right) continue;
    // Only the notes at the bottom (a toast in the upper half is no bottom note).
    if (r.bottom < windowH / 2) continue;
    out = Math.max(mine, out ?? 0, windowH - r.top + 8);
  }
  return out;
}
/** A full-page render nobody has used for this long is let go (its canvas is large). */
export const FULL_IDLE_MS = 30_000;
/** The most a full-page render waits for a painted frame (a hidden tab may never paint). */
export const FRAME_WAIT_MS = 250;

/** The Sent note's copy. */
export const SEND_TEXT = {
  note: 'Sent',
  /** The Sent note, after "Sent": what the feedback was on (the element's name, when it has one). */
  noteOn: (name: string | null): string => (name ? `Your feedback on ${name}` : 'Your feedback'),
  failed: "Couldn't send your feedback.",
  refused: (reason: string): string => `Couldn't send: ${reason}.`,
  retry: 'Retry',
  discard: 'Discard',
} as const;
/** The Screenshot and Images switches' names. */
export const SHOT_TEXT = {
  removedLabel: 'Screenshot removed. Add it back',
  addedBack: 'Screenshot added back',
  imagesLabel: (n: number): string => (n > 0 ? `${FIELD_TEXT.imagesLabel}, ${n} of 3 attached` : FIELD_TEXT.imagesLabel),
} as const;
/** The tint over the page in pin mode: the accent's channels (pintiv's blue without one) at `alpha`. */
export const tintColor = (alpha: number): string => `rgba(var(--pv-rgb,37,4,253),${alpha})`;

/** The most reactions kept waiting for a report's server ID. */
const MAX_PENDING = 20;
/** The reports sent in one pin mode whose pins the samples stay beside (the oldest dropped first). */
const MAX_SENT_HERE = 50;
/** A pin sent from this page: how often its thread looks whether its server ID is in, and for how long at most. */
const ID_POLL_MS = 150;
const ID_WAIT_MS = 120_000;
/** A pin deleted before its server copy was in: tries of its delete once it is (1 s, then 2 s apart). */
const DELETE_TRIES = 3;
/**
 * A send that was online at Send and that the server couldn't take: tried again after each of these
 * (ms), quietly; after the last, the outbox sends it when the browser comes back online or on the
 * next page load, as any saved feedback.
 */
const QUIET_RETRY_MS = [5_000, 15_000, 30_000, 60_000, 120_000];
/** When pin mode opens: the threads of the first few pins on screen are fetched ahead, at most this many. */
const PREFETCH_FIRST = 3;
/**
 * Your pins deleted before their server copy was in: kept off the page for the rest of its life (a
 * pin mode opened again too) while their delete goes, at most MAX_SENT_HERE (the oldest dropped).
 */
const gone = new Map<string, number>();
const keepGone = (id: string): void => {
  gone.set(id, 0);
  if (gone.size > MAX_SENT_HERE) gone.delete(gone.keys().next().value ?? '');
};

/** The split chunks' own CSS, each added once its chunk has loaded (split.ts). */
const splitCss: string[] = [];
/**
 * Every UI stylesheet, in order (each theme's sheet is built from it: forceTheme()), with the
 * loaded chunks' own CSS (`chunks`) at their marks, where those rules were before the split.
 */
export const ALL_CSS = (chunks: readonly string[] = splitCss): string =>
  fillSplitCss(
    UI_CSS + PINS_CSS + FILTERS_CSS + CHIP_CSS + THREAD_CSS + UPVOTE_CSS + SIMILAR_CSS + DRAW_CSS + MY_FEEDBACK_CSS + CARD_CSS + FIELD_CSS + UPDATES_CSS + IMAGES_CSS + OFFLINE_CSS + DOCK_CSS + ARCHIVE_CSS + MOVE_CSS + TOOLS_CSS + SAMPLES_CSS,
    chunks,
  );
/** The UI's sheet for each theme, built on the first open with it. */
const uiSheets: Partial<Record<BrandTheme, CSSStyleSheet>> = {};
// A chunk's own CSS, once it has loaded: into each theme's sheet already built (adopted, so it
// applies at once, before the chunk draws anything), and from ALL_CSS() into each one built later.
// A sheet that can't take it keeps what it had (the chunk still works).
onSplitCss((css) => {
  if (splitCss.includes(css)) return;
  splitCss.push(css);
  for (const theme of Object.keys(uiSheets) as BrandTheme[]) {
    try {
      uiSheets[theme]?.replaceSync(forceTheme(ALL_CSS(), theme));
    } catch {
      /* this theme's sheet stays as it was */
    }
  }
});
/** Branding's sheet (brandCss()), and the CSS it holds. */
let brandSheet: CSSStyleSheet | null = null;
let brandSheetCss = '';
/** The shadow root the sheets were adopted in (the button's too): a fresh config restyles it, open or not. */
let brandRoot: ShadowRoot | null = null;

/**
 * Branding, from `config`: the UI's sheet for its theme, then the accent's sheet (pintiv's layer
 * and its button), replacing an earlier config's. Everything pintiv shows reads its colors from
 * them, so a fresh config's restyles what's on screen at once (pins, pin mode, threads, the button).
 */
function applyBranding(root: ShadowRoot, config: SdkConfig): void {
  const branding = brandingOf(config.branding);
  const ui = (uiSheets[branding.theme] ??= sheet(forceTheme(ALL_CSS(), branding.theme)));
  const css = brandCss(branding);
  if (brandSheet && css !== brandSheetCss) brandSheet.replaceSync(css);
  brandSheet ??= sheet(css);
  brandSheetCss = css;
  brandRoot = root;
  const had = root.adoptedStyleSheets;
  const stale = Object.values(uiSheets).some((s) => s !== ui && had.includes(s));
  if (stale || had.indexOf(ui) < 0 || had.indexOf(brandSheet) < had.indexOf(ui)) {
    const mine = new Set<CSSStyleSheet>([...Object.values(uiSheets), brandSheet]);
    root.adoptedStyleSheets = [...had.filter((s) => !mine.has(s)), ui, brandSheet];
  }
}

/**
 * A config was applied (src/core/pintiv.ts): pintiv's button (once an open styled it) and what's
 * open take it now. Never throws.
 */
export function configChanged(config: SdkConfig): void {
  try {
    const c = uiConfig(config);
    if (brandRoot) applyBranding(brandRoot, c);
    session?.configChanged(c);
  } catch (err) {
    fail('sheet', err);
  }
}
let session: Session | null = null;

// pintiv's own errors (src/ui/diagnostics.ts): the core calls report() after one.
// pintiv's own error, from the core. It never lifts the halt of isEnabled = false: the core's
// report may come a moment after pintiv was turned off (the next open, flush or ask lifts it).
export { reportError as report };
// What an event's properties may hold (the core runs every event through it once the UI loaded).
export { cleanProperties as clean } from './props.ts';

/**
 * A config served "Is this fixed for you?", or the site's holdsPrompts changed (src/ui/fix-ask.ts):
 * the card waits for its moment, never while feedback is open or the site holds it. Never throws.
 */
export function ask(link: AskLink): void {
  try {
    // On again after isEnabled = false (the core's link says whether pintiv may: its isEnabled,
    // the origin allowed, not failed): requests may go.
    if (link.may?.() === true) resume();
    startAsk(link, () => session !== null);
  } catch (err) {
    fail('sheet', err);
  }
}

export function open(ctx: CoreContext): void {
  try {
    // The core opens only while pintiv is on.
    resume();
    setFail(ctx.fail);
    // "Is this fixed for you?" never stays over feedback: a card on screen counts as Not now.
    askPutOff();
    // From the first open on, a password field a show-password toggle turns into text stays covered.
    watchPasswords();
    if (session) return;
    // The config's UI-only fields, read now (the page-load part keeps them as sent).
    session = new Session({
      ...ctx,
      config: uiConfig(ctx.config),
      latest: () => {
        const l = ctx.latest?.();
        return l ? uiConfig(l) : null;
      },
    });
    session.start();
  } catch (err) {
    try {
      session?.end();
    } catch {
      // ending what's half open
    }
    session = null;
    fail('open', err);
  }
}

export function close(halt = false): void {
  // isEnabled = false: every request stops first (those under way abort; what they carried, a send
  // held for Undo too, stays saved in the outbox), until the next open or flush.
  if (halt === true) stopRequests();
  try {
    session?.end();
  } catch (err) {
    session = null;
    fail('sheet', err);
  }
}


/** A second init moved the button while feedback is open: the chooser and My feedback follow. Never throws. */
export function moved(position: CoreContext['options']['position']): void {
  try {
    session?.place(position);
  } catch {
    // the next open places them
  }
}

/** Esc on the pintiv button while on: what Esc does in pintiv's layer (the innermost thing closes first). */
export function escape(): boolean {
  try {
    if (!session) return false;
    session.escape();
    return true;
  } catch (err) {
    fail('sheet', err);
    return false;
  }
}

/**
 * A page load, the `online` event, the tab coming back or the site signing someone in: sends what's
 * waiting in this browser for this project and install; with the page in front, the sent pill ("2 pieces of saved feedback sent"),
 * unless the site holds prompts.
 */
export async function flushOutbox(ctx: FlushContext, trigger: FlushTrigger = 'load'): Promise<void> {
  try {
    // The core flushes only while pintiv is on.
    resume();
    setFail(ctx.fail);
    const sent = await outbox().flush(ctx, trigger);
    // Not while the site holds prompts (holdsPrompts): the feedback is sent all the same.
    if (sent > 0 && pageVisible() && ctx.held?.() !== true) showPill('sent', sent);
  } catch (err) {
    // The outbox handles its own storage and network failures: anything left is pintiv's own error.
    fail('outbox', err);
  }
}

/** pintiv's anonymous counts: each event the site's onEvent gets (src/ui/usage.ts). */
export function track(link: UsageLink): void {
  try {
    usage(() => session?.usageFlow() ?? null).track(link);
  } catch {
    // counts are never worth an error
  }
}

/** reset(): forgets everything waiting in this browser, the counts not sent yet too. */
export async function clearOutbox(): Promise<void> {
  try {
    usageIfAny()?.reset();
  } catch {
    // nothing queued
  }
  // Replies kept after a sign-in ran out were the previous person's.
  forgetReplies();
  try {
    await outbox().clear();
  } catch {
    // nothing kept
  }
}

/** identify() or reset() changed who is signed in: what's open and per person follows at once. */
export function identityChanged(): void {
  try {
    // The ask was the previous person's.
    askForget();
    session?.identityChanged();
  } catch (err) {
    fail('identity', err);
  }
}

/** The dropped pin: the white backing under pintiv's blue pin (icons.ts), its tip at its box's bottom centre. */
function droppedPin(): HTMLElement {
  return h('span', { class: 'pv-pin', 'aria-hidden': 'true' }, svg(PIN_BACKING), svg(PIN_MARK));
}

/**
 * "Powered by pintiv" under the sheets: a link to the organization's referral link
 * (the config's `branding.referralUrl`, read by referralUrlOf() in brand.ts) in a new tab, with no
 * referrer; plain text without one.
 */
function powered(url: string | null): HTMLElement {
  const parts = ['Powered by', icon(LOGO_PIN), h('b', {}, 'pintiv')] as const;
  return h('div', { class: 'pv-powered' }, ...(url ? [h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, ...parts)] : parts));
}

const OPTION_TEXT = {
  capture: (phone: boolean): [string, string] => [
    'Point out something',
    phone ? 'Tap a spot on the page and leave a comment.' : 'Click a spot on the page and leave a comment.',
  ],
  ideas: ['Explore ideas', 'Suggest improvements and vote on ideas.'],
  link: ['Open link', 'Opens in a new tab.'],
  support: ['Get help', 'Contact the team behind this site.'],
} as const;

interface Point {
  x: number;
  y: number;
}

/** What Send took (the box closes at once, so the rest works from this). */
interface SendSnap {
  comment: string;
  /** The pin, viewport CSS px as it was dropped. */
  p: Point;
  /** The dragged box's corners, viewport CSS px as it was dropped, or null. */
  box: [Point, Point] | null;
  anchor: WebAnchor | null;
  pinnedTo: string | null;
  /** The viewport capture taken as the pin was dropped (null: none, or it failed). */
  capP: Promise<Capture | null>;
  /** The screenshot was removed in the box: none is sent. */
  removed: boolean;
  /** The drop's generation, for its full-page render. */
  gen: number;
  /** The drawing, as its marks sat in the viewport when the pin was dropped (a copy). */
  marks: DrawingModel;
  /** The page as the pin was dropped: the full page is mapped at that scroll. */
  at: DropAt;
  /** The viewport as the pin was dropped (CSS px). */
  vw: number;
  vh: number;
  screenId: string;
  page: string;
  window: { w: number; h: number; dpr: number };
  errors: WebErrors | null;
  ua: Browser;
  /** The images attached (up to 3, shrunk and stripped), in order. */
  images: Blob[];
  /** The Updates switch (null: not offered, the visitor isn't identified). */
  updates: boolean | null;
  /** Whether anything was drawn (analytics: `commentSent`'s `drew`). */
  drew: boolean;
  /** The field's text as typed (Undo puts it back). */
  text: string;
}

/**
 * A Send held for UNDO_MS. Its job is prepared and kept in the outbox at once (a page
 * unload never loses it), but nothing is rendered or sent until `decide(true)`; Undo (`decide(false)`)
 * takes it out of the outbox and reopens its field.
 */
interface Held {
  snap: SendSnap;
  job: SendJob;
  drop: DropState;
  named: string | null;
  images: PreparedImage[];
  shots: boolean;
  timer: number;
  /** The hold's outcome, for the job: true, it goes; false, undone (nothing is sent). */
  decide: (go: boolean) => void;
  /** The page's drawing as Send took it (cleared for the next pin; Undo brings it back). */
  drawn: DrawingModel;
  /** The scroll those marks are kept at (Session.drawRef then). */
  drawRef: Point;
  /** The scroller that scroll is of (Session.scroller then). */
  scroller: Element | null;
}

/** A pin sent from this page: its badge until the server's pin is in, and its send. */
interface SendJob {
  key: string;
  /** Its badge, numbered locally (id `local:<key>`). */
  pin: Pin;
  /** 'saved': no connection; kept, and the outbox sends it when the browser is back online. */
  state: 'sending' | 'sent' | 'failed' | 'saved';
  /** The browser was offline as Send was clicked (the toast already said "Saved"). */
  offlineAtSend?: boolean;
  /** When Send was clicked (ms; later than the page's previous Send): what's kept is ordered by it, oldest first. */
  at: number;
  /** A refused send's reason (never retried, not kept). */
  refused: string | null;
  /** The submission's ID once sent (the server's pin swaps in by it). */
  serverId: string | null;
  /** What's kept and sent. */
  item: OutboxItem | null;
  /** The viewport-only version (taken as the pin was dropped), sent should the full-page one be refused for its size or meta. */
  fallback: OutboxItem | null;
  /** The headers as Send was clicked (the install ID and the identity then): it goes with these. */
  headers: Record<string, string>;
  /** The outbox's epoch as Send was clicked: reset() ends it, and the send then never goes. */
  epoch: number;
  /** For the site's on('sent') listeners (src/ui/sent.ts): the report but its ID; null once told. */
  report?: Omit<PintivSentReport, 'id'> | null;
  /** The comment as sent (its thread shows it before the server's copy is in). */
  comment: string;
  /** Deleted from its thread before its server copy was in: deleted once it is, never shown again. */
  deleted?: boolean;
  /** It never goes in from this page: undone, reset, sent or dropped elsewhere, or deleted before it went. */
  over?: boolean;
  /**
   * Online at Send, and the server couldn't take it (no answer, 408, 429, 5xx, once the outbox's
   * retries were spent): kept as saved in the outbox and tried again quietly (QUIET_RETRY_MS), the pin
   * still looking sent. `quietTries`: how many of those tries so far.
   */
  quiet?: boolean;
  quietTries?: number;
}

/** A full-page render, shared by the sends from one frozen capture. */
/** The open comment box's drop (it follows the page as it scrolls). */
interface DropState {
  /** The page's element under the pin, or null. */
  el: Element | null;
  /** The pin within the element (0–1 of its box). */
  fx: number;
  fy: number;
  /** The pin and the dragged box as dropped, viewport CSS px. */
  p0: Point;
  box0: [Point, Point] | null;
  /** The page's scroll as it was dropped (pageScroll()). */
  scroll0: Point;
  pinEl: HTMLElement;
  outlineEl: HTMLElement | null;
  boxEl: HTMLElement | null;
  /** The viewport capture taken at the drop, and whether a Send took it (else it's freed). */
  capP: Promise<Capture | null>;
  sent: boolean;
  /** Dropped by a drawing (a tool in the bar): the field opens right beside the pin. */
  drawn?: boolean;
}

interface FullEntry {
  gen: number;
  /** The hiding level it's masked at: the drop capture's, so both images of a send hide the same. */
  hiding: ScreenshotHiding | undefined;
  full: Promise<FullCapture | null>;
  /** Sends using it now. */
  users: number;
  /** Let go (a new capture, the session's end): its canvas is freed once nobody uses it. */
  dropped: boolean;
}

class Session {
  private readonly ctx: CoreContext;
  private readonly layer: HTMLDivElement;
  private readonly cleanups: (() => void)[] = [];
  private ended = false;
  private phone = isPhone();
  // pin mode
  /** Screenshots are taken on this page (it isn't one of the project's excluded screens). */
  private shots = false;
  private stage: HTMLDivElement | null = null;
  /** The open comment box's drop, with what follows the page. */
  private dropState: DropState | null = null;
  /** Re-places the open comment box beside its pin (computers). */
  private placeComposer: (() => void) | null = null;
  /** The scroller the page moves with (a shell's main panel; null: the document). */
  private scroller: Element | null = null;
  /** The page's scroll the drawing's marks are kept at (set when a drawing starts empty). */
  private drawRef: Point = { x: 0, y: 0 };
  /** The pointer's last place over the page (the keys scroll what's under it). */
  private pagePtr: Point | null = null;
  /** A press on the page under way (its listeners' removal). */
  private gesture: (() => void) | null = null;
  /** The page's cursor while pin mode is on (a crosshair), as a sheet adopted by the document. */
  private pageSheet: CSSStyleSheet | null = null;
  private marks: HTMLElement[] = [];
  private composer: HTMLElement | null = null;
  private composerCleanup: (() => void) | null = null;
  /** The open field's Updates switch looks again at who is covered (identify() changed the person). */
  private composerIdentity: (() => void) | null = null;
  /** The open field holds something (a comment, images, images being prepared). */
  private composerBusy: (() => boolean) | null = null;
  /** A feature the config turned off, waiting for the person to finish typing (turnedOff). */
  private offTimer = 0;
  private cursor: Point | null = null;
  private cursorEl: HTMLElement | null = null;
  /**
   * How far down the stage starts: 0 (there's no bar across the top; the tools float at the bottom
   * beside the pintiv button, over the page). Kept for the stage's coordinates.
   */
  private readonly barH = 0;
  /** The tools at the bottom (tools.ts): the tip above them shows the hints. */
  private tools: ToolsBar | null = null;
  /** What a click or a drag on the page does: Comment (a pin) or one of the drawing tools. */
  private tool: PinTool = 'comment';
  /** The tip's words while no thread has its own ('' once the first click faded it). */
  private hintText = '';
  /** Announces the thanks: in the page from the start, so screen readers read the change. */
  private live: HTMLElement | null = null;
  // The Sent note, the failed-sends notice, the sends from this page and your pin's card.
  private sentNote: HTMLElement | null = null;
  private noteTimer = 0;
  private noticeEl: HTMLElement | null = null;
  /** The open comment field's offline note. */
  private offNote: HTMLElement | null = null;
  /** The last Send's time (each later one is at least 1 ms after it). */
  private lastSendAt = 0;
  /** A look again at saved sends another tab was sending (one at a time). */
  private recheckTimer = 0;
  private jobs: SendJob[] = [];
  /** The hover card with the pin's whole thread. */
  private readonly preview: PinPreview;
  /** Bumped by each drop (its full-page render, after Send, is its own). */
  private capGen = 0;
  private fullCache: FullEntry | null = null;
  private fullIdle = 0;
  /** The drops' viewport captures, one at a time. */
  private capChain: Promise<unknown> = Promise.resolve();
  /** The full renders and their encodes, one at a time. */
  private heavyChain: Promise<unknown> = Promise.resolve();
  // Pins on the page, their filters, a pin's thread, drawing and My feedback.
  private pins: PinsLayer | null = null;
  private pinList: Pin[] = [];
  private pinVersions: string[] = [];
  private pinsOn = false;
  private filters: PinFilters | null = null;
  private filterDefaults: PinFilters | null = null;
  private filterBtn: { el: HTMLButtonElement; setCount: (n: number) => void } | null = null;
  private filtersPanel: { close: () => void } | null = null;
  /** The filters' chunk is loading (a click meanwhile opens nothing more). */
  private filtersLoading = false;
  private pinsLoad: AbortController | null = null;
  /** The open thread, or a sample's box or your feedback's (which also place themselves: `place`). */
  private thread: (ThreadHandle & { place?: () => void }) | null = null;
  private threadPin: string | null = null;
  private myFeedback: MyFeedbackView | null = null;
  private drawing: DrawingHandle | null = null;
  /**
   * A drawing tool picked while the drawing surface's chunk loads (its first use; split.ts): the
   * turn that opens it once it's in, 0 when none waits. Comment, a thread or the end of pin mode
   * meanwhile drops it.
   */
  #drawWaiting = 0;
  #drawTurns = 0;
  private readonly drawModel = new DrawingModel();
  /** Drawing is on for this pin mode (features.drawing, and screenshots are taken here). */
  private canDraw = false;
  /** A phone's comment dock (and its scrim), stepped aside while the next mark is drawn. */
  private aside: HTMLElement[] = [];
  private toast: HTMLElement | null = null;
  // The held send, its toast, and the field's Draw switch.
  private held: Held | null = null;
  private sentToast: Toast | null = null;
  /** Watches the toasts and pills at the bottom come and go, for the "↓ N below" marker. */
  private notesWatch: MutationObserver | null = null;
  /** The toast after Archive, with Undo (one at a time: a newer archive replaces it). */
  private archToast: ArchivedToast | null = null;
  /** Moving your own pin (pin-move.ts): the "Pin moved" toast with Undo, the tip, a drag under way, the keys' move. */
  #moveToast: Toast | null = null;
  /** The pins layer's peek (a pin under the mouse or focused, or none), kept to run again (rePeek). */
  #peek: ((pin: Pin | null, badge: HTMLElement | null, how: 'pointer' | 'focus') => void) | null = null;
  /** The pin under the mouse, as the last pointer peek said (null: none). */
  #pointerPeek: { pin: Pin; badge: HTMLElement } | null = null;
  /** Pointer peeks so far: a thread that waited for its chunk peeks again only when one came meanwhile. */
  #pointerPeeks = 0;
  /** A split chunk's "couldn't load" note (splitFailed): its own slot, so it never closes the move toast's Undo. */
  #splitNote: Toast | null = null;
  #moveTip: PinTip | null = null;
  #moveDrag: (() => void) | null = null;
  /** A drag of a pin is under way (a press that moved). */
  #dragging = false;
  /** The first pins on screen had their threads fetched ahead (once a pin mode). */
  #prefetched = false;
  #keyMoving: { pin: Pin; from: Point; to: Point; timer: number } | null = null;
  /** When a drag of a pin last ended: the click that follows it doesn't open the pin. */
  #movedAt = 0;
  /** Bumped by each sample box asked for: of the asks made while its chunk loaded, only the latest opens. */
  #samplesAsk = 0;
  /** The open comment box's pin moved (before Send): its element, anchor and field follow. */
  #redrop: ((q: Point, live: boolean) => void) | null = null;
  /** The chooser's My feedback option (its list is handed to My feedback): loaded again after an Undo. */
  private chooserOpt: ChooserOption | null = null;
  /** Counts identify() and reset(): an archive or Undo answered after one is the previous person's. */
  private who = 0;
  private composerDraw: Chip | null = null;
  /** When a pointer last pressed in pintiv's layer (its focus isn't the keyboard's). */
  private pressAt = 0;
  /** Set while pintiv itself moves focus to a pin (no hover preview for that). */
  private quietFocus = false;
  /** The pinHere()/pointOut() prompt is up (the follow label stays hidden). */
  private prompting = false;
  /** The hint's prompt: hidden (false) while a finger is down or the page scrolls, back (true) once it has settled. */
  private promptBack: ((show: boolean) => void) | null = null;
  /** Ends the hint's prompt for good (a pin dropped, a key, a mouse press). */
  private promptHide: (() => void) | null = null;
  /** The scrolls under pin mode (pin-scroll.ts): the hint, the stepper's own scrolls, pinModeScrolled. */
  private gestures: ScrollGestures | null = null;
  /**
   * The stepper's order while stepping (screen order when the first step was taken): kept while it
   * steps, so the stepper's own scrolls (a carousel, a list inside the page) can't reorder it; read
   * again once the person scrolls, or a thread opens or closes another way.
   */
  private stepOrder: string[] | null = null;
  /** What this open does (ui/buttons.ts): pin mode, at once or plain, or the chooser first. */
  private plan: OpenPlan = { kind: 'pin' };
  /** Bumped by each pin opened or jumped to, so a slower jump can't reopen an older pin. */
  private navs = 0;
  /** Bumped by each thread asked for: one still waiting for its chunk opens only when it's the latest (withThread). */
  private threadAsks = 0;
  /** The sends from this session that kept their screenshot (pintiv's counts: the screens covered). */
  private shotsSent = 0;
  /**
   * The sandbox samples (ui/samples.ts), from this open's config: the name the team's sample
   * replies are signed with, or null (none: a live key, or `sandboxSamples` not true). On screen
   * only: never in a request, storage or the report.
   */
  private sandbox: { team: string; app: string } | null = null;
  /** The sample pins and their label while they show (empty and null while they're hidden). */
  private samples: Pin[] = [];
  private samplesTag: HTMLElement | null = null;
  /**
   * This page's pins are known (their first load in this pin mode ended, or failed): the samples
   * wait for it, so they never show and then leave because the page had pins all along.
   */
  private pinsKnown = false;
  /** sandboxSamplesShown was counted in this pin mode (once, when the samples first show). */
  private samplesCounted = false;
  /**
   * The server IDs of the reports sent in this pin mode (at most MAX_SENT_HERE, the oldest
   * dropped): their pins are the person's own Sends here, which the samples stay beside (as the
   * design draws your feedback beside them), not pins the page already had.
   */
  private sentHere: string[] = [];
  /**
   * Reports sent in this pin mode that went in without a server ID known here (the server had it
   * already, or another tab sent it): that many of the visitor's own pins nobody can match stay
   * counted as sent here, not as pins the page had. At most MAX_SENT_HERE.
   */
  private idlessSent = 0;
  /**
   * Your feedback's reactions still waiting for the report's server ID when the samples went (pins
   * arrived): they're sent once the ID is in, as they would have been.
   */
  private yoursLeft: NonNullable<Session['yours']> | null = null;
  /**
   * The first Send with the samples on: its pin (the local one, then the server's), its comment
   * as typed (on screen only) and the sample 🔥 and reply on their timers.
   */
  private yours: {
    localId: string;
    serverId: string | null;
    comment: string;
    fire: boolean;
    reply: boolean;
    timers: number[];
    /** The reactions they gave their own report from its box, as it shows them. */
    mine: Reaction[];
    /** Given before the report had its server ID: sent once it has one (at most MAX_PENDING, the oldest dropped). */
    pending: Map<string, { want: boolean; from: ReactionFrom }>;
    /** Emoji with a request on its way (one at a time each, as in a thread). */
    busy: Set<string>;
  } | null = null;
  /** sandboxSampleReplyShown was counted in this pin mode (once, even after an Undo and a new Send). */
  private replyCounted = false;
  private yoursBox: YoursHandle | null = null;

  constructor(ctx: CoreContext) {
    this.ctx = ctx;
    this.layer = h('div', { class: 'pv-layer', 'data-pintiv': 'layer' });
    this.preview = new PinPreview({
      layer: this.layer,
      build: (pin, thread) =>
        pinCard({ pin, statuses: this.ctx.config.statuses, phone: this.phone, sendState: this.shownState(pin.id), thread, movable: !this.phone && this.#movableId(pin) !== null }),
      place: (el, badge) => placeCard(el, badge.getBoundingClientRect(), { w: innerWidth, h: innerHeight }, this.barH),
      load: (id, signal) => api.thread(this.ctx, id, signal),
      // A pin sent from this page has a thread once the server's copy is in (its own ID until then).
      loadable: (pin) => !pin.id.startsWith('local:') && pin.id !== DRAFT_ID && !isSampleId(pin.id),
      open: (pin) => this.onPinOpen(pin),
      emit: (e, p) => this.ctx.emit(e, p),
      // Kept per person and install: another identity never sees the last one's copy.
      scope: () => {
        const hd = safe(() => this.ctx.headers()) ?? {};
        return `${hd['X-Install-Id'] ?? ''} ${hd.Authorization ?? ''}`;
      },
    });
  }

  start(): void {
    const { root } = this.ctx;
    // Branding, from this open's config.
    applyBranding(root, this.ctx.config);
    root.append(this.layer);
    // The chooser and My feedback sit above the button, on its corner's side.
    this.place(this.ctx.options.position);
    // Keys typed in pintiv never reach the page's own shortcuts.
    // Nor do pointer events: the page's click-outside handlers don't see pin mode's clicks.
    const stop = (e: Event): void => e.stopPropagation();
    for (const type of ['keydown', 'keyup', 'keypress', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend', 'contextmenu']) {
      // Passive for touches (a stop never needs to cancel a scroll).
      this.listen(this.layer, type, stop, type === 'touchstart' || type === 'touchend' ? { passive: true } : undefined);
    }
    this.listen(this.layer, 'keydown', (e) => this.onKey(e as KeyboardEvent));
    this.listen(this.layer, 'pointerdown', () => void (this.pressAt = Date.now()), { capture: true, passive: true });
    // The offline events go through this page's emit; the field's note follows the browser.
    const ob = outbox();
    ob.useEmit((e, p) => this.ctx.emit(e, p));
    const unwatch = ob.watch((c) => safe(() => this.onOutbox(c)));
    this.cleanups.push(unwatch);
    // A local pin not sent yet follows it too (saved while offline, sending once back online).
    const onLine = (): void =>
      void safe(() => {
        syncOfflineNote(this.offNote, browserOffline());
        if (this.jobs.some((j) => j.state === 'sending')) this.restyle();
      });
    this.listen(window, 'online', onLine);
    this.listen(window, 'offline', onLine);
    // Another tab sent (or dropped) one of this page's saved sends: its hint changed.
    this.listen(window, 'storage', (e) => {
      if ((e as StorageEvent).key === OUTBOX_HINT) this.go(this.recheckSaved());
    });
    this.live = h('div', { class: 'pv-sr', role: 'status' });
    this.layer.append(this.live);
    // pinHere()/pointOut() with pins on, or a Send feedback button the dashboard sets to point at
    // once: straight to pin mode, spreading from the button. Ask first (or the older `entry`): the chooser.
    const plan = (this.plan = planOpen(this.ctx.launch, this.ctx.config, this.on('pins')));
    // eslint-disable-next-line no-console
    if (this.ctx.launch.button?.invalid && localHost(location.hostname)) safe(() => console.warn(PLACEMENT_WARNING));
    if (plan.kind === 'choose') this.showChooser(plan.options, plan.title, plan.subtitle);
    else this.go(this.startPinMode(plan.kind === 'direct'), true, 'pins');
  }

  /** Puts the chooser and My feedback above the button at `position` (also when it moves while open). */
  place(position: CoreContext['options']['position']): void {
    safe(() => {
      // Its height as shown (the core's CSS keeps it on screen as the window shrinks).
      const r = this.ctx.button?.parentElement?.getBoundingClientRect();
      const vh = viewport().h;
      const p = position && r && r.height > 0 ? { ...position, y: Math.round(vh - r.bottom) } : position;
      const vars = popoverPlace(p, vh);
      for (const [k, v] of Object.entries(vars)) this.layer.style.setProperty(k, v);
      this.layer.toggleAttribute('data-pop-below', vars['--pv-pop-b'] === 'auto');
    });
    // The tools follow the button to its new corner.
    safe(() => this.tools?.setCorner(position?.corner ?? 'bottom-right'));
  }

  end(): void {
    if (this.ended) return;
    // The step and screens it closed at, for pintiv's counts (`closed`), before the held send goes.
    safe(() => usageIfAny()?.closed(this.usageFlow()));
    // A held send goes now: Done, Esc or close() never loses it.
    safe(() => this.commitHeld());
    // A move by the keys not saved yet is saved now; a drag under way is let go.
    safe(() => this.#flushKeyMove());
    safe(() => this.#moveDrag?.());
    this.ended = true;
    this.composerCleanup?.();
    this.releaseDrop();
    this.gesture?.();
    this.gesture = null;
    this.pinsLoad?.abort();
    safe(() => this.closeSentToast());
    safe(() => this.notesWatch?.disconnect());
    this.notesWatch = null;
    clearTimeout(this.recheckTimer);
    clearTimeout(this.offTimer);
    safe(() => this.preview.destroy());
    // Sends under way go on in the background (kept in the outbox until the server has them); the
    // full-page render is freed once they're done with it.
    this.dropFull();
    for (const c of [() => this.#moveToast?.close(), () => this.#splitNote?.close(), () => this.archToast?.close(), () => this.thread?.close(), () => this.filtersPanel?.close(), () => this.drawing?.close(), () => this.myFeedback?.close(), () => this.pins?.destroy(), () => this.tools?.destroy()]) safe(c);
    this.tools = null;
    this.archToast = null;
    this.#moveToast = null;
    this.#moveTip = null;
    this.thread = null;
    this.filtersPanel = null;
    this.drawing = null;
    this.myFeedback = null;
    this.pins = null;
    for (const c of this.cleanups.splice(0)) c();
    this.layer.remove();
    safe(() => this.unsetPageCursor());
    safe(() => this.ctx.button?.removeAttribute('data-tools'));
    session = null;
    this.ctx.button?.setAttribute('aria-expanded', 'false');
    this.ctx.onClosed();
    // Focus goes back to the button (shown again by onClosed).
    if (this.ctx.button?.isConnected && this.ctx.button.offsetParent !== null) this.ctx.button.focus();
  }

  /**
   * Where this feedback is, for pintiv's counts: drawing; writing a comment; a Send held for Undo or
   * uploading; the chooser (before pin mode); else pin mode. And the screens it covers so far: the
   * sends that kept their screenshot, the held one's, and the open comment's.
   */
  usageFlow(): UsageFlow {
    const held = this.held;
    // A drawing tool stays picked while commenting and sending: those come first.
    const step = this.composer
      ? 'comment'
      : held || this.jobs.some((j) => j.state === 'sending' && !j.quiet)
        ? 'sending'
        : this.drawing
          ? 'draw'
          : !this.stage && this.plan.kind === 'choose'
            ? 'chooser'
            : 'pin';
    const screens = this.shotsSent + (held?.shots && !held.snap.removed ? 1 : 0) + (this.composer && this.dropState && this.shots ? 1 : 0);
    return { step, screens };
  }

  /**
   * A send's outcome: the site's onEvent hears of it; pintiv's counts don't when a reset() came
   * since it began (the previous person's, which would go with the next install ID).
   */
  private jobEmit(job: SendJob, event: 'submitted' | 'submitFailed'): void {
    const emit = (): void => this.ctx.emit(event);
    if (outbox().stale(job.item?.key ?? job.key, job.epoch)) quietly(emit);
    else emit();
  }

  /**
   * The site's on('sent') listeners hear of a send once (src/ui/sent.ts: never emit(), never
   * guard(): what they throw is the site's). Not after a reset() since Send: the previous person's.
   */
  private tellSent(job: SendJob, id: string | null): void {
    const r = job.report;
    job.report = null;
    const fresh = () => !outbox().stale(job.item?.key ?? job.key, job.epoch);
    if (r && fresh()) tellSent(this.ctx.sent, { id, ...r }, fresh);
  }

  /** Adds a listener (guarded: what it throws is pintiv's, never the page's) removed at the end. */
  private listen(target: EventTarget, type: string, fn: (e: Event) => void, opts?: AddEventListenerOptions, where: DiagnosticsPart = 'sheet'): void {
    const g = guard(where, fn);
    target.addEventListener(type, g, opts);
    this.cleanups.push(() => target.removeEventListener(type, g, opts));
  }

  private onKey(e: KeyboardEvent): void {
    // Esc while an input method composes cancels the composition, not pintiv.
    if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    this.escape();
  }

  /** Someone else is signed in now: an open My feedback drops the previous person's cards at once. */
  identityChanged(): void {
    this.who++;
    // The Archived toast's Undo is the previous person's: it goes (the focus on it moves on).
    const hadFocus = safe(() => this.archToast?.hasFocus()) === true;
    safe(() => this.archToast?.close());
    this.archToast = null;
    // The "Pin moved" toast's Undo is the previous person's too.
    safe(() => this.#moveToast?.close());
    this.#moveToast = null;
    safe(() => this.#splitNote?.close());
    this.#splitNote = null;
    safe(() => this.myFeedback?.whoChanged());
    if (hadFocus) safe(() => this.focusAfterToast(null));
    safe(() => this.composerIdentity?.());
  }

  /** Esc: the innermost open thing closes; with nothing open, commenting turns off. */
  escape(): void {
    // The innermost first: the thread, the filters, the color menu and My feedback handle their own
    // Esc and stop it; these are the fallbacks. A drawing tool picked isn't open: Esc leaves.
    if (this.thread) this.closeThread();
    else if (this.preview.shown) this.closeCard();
    else if (this.tools?.menuOpen()) this.tools.closeMenu();
    else if (this.composer) this.closeComposer();
    else this.turnOff('esc');
  }

  /** Esc (nothing else open) or Done (the pintiv button) turns commenting off. */
  private turnOff(via: 'esc' | 'done'): void {
    this.ctx.emit('commentsToggled', { state: 'off', via });
    this.end();
  }

  /**
   * A fresh config while open: it's the session's from now on (statuses, display, what's read when
   * used). Pin mode's tint and border follow at once, the pins restyle (Branding is restyled by its
   * sheet); feedback turned off ends the session, and pins turned off leave only your own pins,
   * once nobody is typing (looked at again every OFF_CHECK_MS meanwhile).
   */
  configChanged(config: SdkConfig): void {
    if (this.ended) return;
    (this.ctx as { config: SdkConfig }).config = config;
    const stage = this.stage;
    const tint = stage?.querySelector<HTMLElement>('.pv-tint');
    if (tint) tint.style.background = tintColor(config.display.tint);
    const border = stage?.querySelector('.pv-border');
    if (stage && !config.display.border) border?.remove();
    else if (stage && !border) tint?.after(h('div', { class: 'pv-border' }));
    this.restyle();
    this.turnedOff();
  }

  /**
   * Whether someone is at work here: a comment or images in the field, a send held (its Undo), a
   * drawing (the tools open, or marks not sent yet), a reply, a send or an edit in a thread. Sends
   * already on their way don't count: they go on after the session ends, as with Done.
   */
  typing(): boolean {
    return !!(this.composerBusy?.() || this.held || this.drawing || this.drawModel.marks.length || this.thread?.busy?.());
  }

  /** Feedback or pins the config in use turned off: done now, or once nobody is typing. */
  private turnedOff(): void {
    clearTimeout(this.offTimer);
    const off = !this.ctx.config.enabled;
    if (!off && !(this.pinsOn && !this.on('pins'))) return;
    if (this.typing()) {
      this.offTimer = window.setTimeout(guard('config', () => this.turnedOff()), OFF_CHECK_MS);
      return;
    }
    if (off) this.end();
    else {
      this.pinsOff();
      this.go(this.loadPins());
    }
  }

  private on(feature: 'pins' | 'similar' | 'myFeedback' | 'drawing'): boolean {
    return featureOn(this.ctx.config.features[feature], this.ctx.isTester);
  }

  /**
   * Whether ⋯ on your own feedback offers Archive: only with My feedback on for this visitor in the
   * config, as My feedback › Archived is the only way to get archived feedback back. Also off once
   * the chooser's My feedback list came back 403 feature_off (best effort: read as the thread opens;
   * a direct launch never asks). The archive routes stay as they are on the server.
   */
  private canArchive(): boolean {
    return this.on('myFeedback') && !(this.chooserOpt?.featureOff() ?? false);
  }

  /**
   * Whether this visitor may reply in a thread: with Pins,
   * Similar or My feedback on. With all three off (your own pins still show) the thread is
   * read-only: no reply box, rather than an error after the server's 403.
   */
  private canReply(): boolean {
    // pinsOn: Pins as the server has it for this visitor (a 403 feature_off turns it off).
    return this.pinsOn || this.on('similar') || this.on('myFeedback');
  }

  /**
   * Runs an async step: a failure never reaches the page. With `where` it's pintiv's own error
   * (reported); without, an expected one (storage, network) and dropped. Fatal: pintiv ends too.
   */
  private go(p: Promise<unknown>, fatal = false, where?: DiagnosticsPart): void {
    p.catch((err: unknown) => {
      if (fatal) safe(() => this.end());
      if (where) fail(where, err);
    });
  }

  /** The screen's name for the pins and similar feedback: setScreen's, else the page's path. */
  private screenName(): string {
    return this.ctx.screen() ?? cleanScreen(safe(() => location.pathname)) ?? '/';
  }

  // The chooser.
  private showChooser(options: EntryOption[], title?: string, subtitle?: string): void {
    const { ctx, phone } = this;
    const scrim = h('div', { class: phone ? 'pv-scrim pv-dim' : 'pv-scrim' });
    scrim.addEventListener('click', guard('sheet', () => this.turnOff('done')));
    const list = h('ul', { class: 'pv-opts' });
    let hasIdeas = false;
    for (const o of options) {
      let tile: HTMLElement;
      let text: readonly [string, string];
      let trail: Icon;
      if (o.kind === 'capture') {
        tile = icon(ICON_PIN_TILE, 'pv-tile');
        text = OPTION_TEXT.capture(phone);
        trail = ICON_CHEVRON;
      } else {
        hasIdeas ||= o.icon === 'ideas';
        tile = icon(o.icon === 'ideas' ? ICON_BULB : o.icon === 'support' ? ICON_SUPPORT : ICON_LINK, 'pv-tile');
        text = OPTION_TEXT[o.icon];
        trail = ICON_OUT;
      }
      const label = o.title ?? text[0];
      const btn = h(
        'button',
        { type: 'button', class: o.kind === 'capture' ? 'pv-opt pv-primary' : 'pv-opt', 'data-kind': o.kind },
        tile,
        h('span', {}, h('b', {}, label), h('small', {}, o.subtitle ?? text[1])),
        icon(trail),
      );
      if (o.kind === 'link') btn.setAttribute('aria-label', `${label} (opens in a new tab)`);
      btn.addEventListener('click', guard('sheet', () => this.choose(o)));
      list.append(h('li', {}, btn));
      // My feedback, right after the capture option (as on the phone sheet).
      if (o.kind === 'capture' && this.on('myFeedback') && !list.querySelector('[data-kind=myFeedback]')) {
        const opt = safe(() => chooserOption({ ctx, onOpen: () => this.showMyFeedback(opt?.items() ?? null) }));
        if (opt) {
          this.chooserOpt = opt;
          list.append(opt.el);
          this.cleanups.push(() => safe(() => opt.dispose()));
        }
      }
    }
    const closeBtn = h('button', { type: 'button', class: 'pv-x', 'aria-label': 'Close' }, icon(ICON_CLOSE));
    closeBtn.addEventListener('click', guard('sheet', () => this.turnOff('done')));
    const pop = h(
      'div',
      {
        class: phone ? 'pv-pop pv-sheet' : 'pv-pop',
        role: 'dialog',
        tabindex: -1,
        'aria-modal': 'true',
        'aria-labelledby': 'pv-chooser-title',
        'aria-describedby': 'pv-chooser-sub',
        'data-pintiv': 'chooser',
      },
      phone && h('div', { class: 'pv-grab', 'aria-hidden': 'true' }),
      h('div', { class: 'pv-head' }, h('h2', { class: 'pv-title', id: 'pv-chooser-title' }, title ?? 'Feedback'), !phone && closeBtn),
      h('p', { class: 'pv-sub', id: 'pv-chooser-sub' }, subtitle ?? 'Help make this site better.'),
      list,
      hasIdeas && h('p', { class: 'pv-note' }, icon(ICON_INFO), 'Explore ideas opens the community feedback board.'),
      phone && h('button', { type: 'button', class: 'pv-close-link' }, 'Close'),
      ctx.config.poweredBy && powered(referralUrlOf(ctx.config.branding)),
    );
    pop.querySelector('.pv-close-link')?.addEventListener('click', guard('sheet', () => this.turnOff('done')));
    this.layer.append(scrim, pop);
    this.cleanups.push(trapFocus(pop));
    ctx.button?.setAttribute('aria-expanded', 'true');
    pop.querySelector<HTMLElement>('.pv-opt')?.focus();
    ctx.emit('chooserShown', { placementNamed: ctx.launch.entry === 'placement' });
  }

  // My feedback, in place of the chooser; an item opens its thread over the list.
  // Its chunk loads the first time (split.ts): the chooser stays until it's in; a chunk that can't
  // load leaves the chooser as it was, with the note a failed load of the list shows.
  private showMyFeedback(initial: MyFeedbackItem[] | null): void {
    const chooser = this.layer.querySelector('[data-pintiv=chooser]');
    const who = this.who;
    settle(
      'sheet',
      loadMyFeedback().then((m) => {
        // Closed, or on to something else, while it loaded: nothing to open.
        if (!chooser?.isConnected || this.myFeedback) return;
        if (!m) {
          this.splitFailed(MY_FEEDBACK_TEXT.failed);
          return;
        }
        // identify() or reset() while it loaded: the list loads again for who is here now.
        this.openMyFeedbackView(m.openMyFeedback, who === this.who ? initial : null);
      }),
    );
  }

  /**
   * A split chunk couldn't load (offline, blocked): the note a failed request shows, and what was on
   * screen stays as it was. The next use tries the chunk again.
   */
  private splitFailed(text: string): void {
    this.#splitNote?.close();
    const note = moveToast(this.layer, text);
    this.#splitNote = note;
    // Above a "Pin moved" toast that's still up (its Undo stays), rather than over it.
    const move = this.#moveToast?.el;
    if (move?.isConnected) note.el.style.setProperty('bottom', `${64 + move.offsetHeight + 8}px`, 'important');
  }

  private openMyFeedbackView(openMyFeedback: typeof OpenMyFeedback, initial: MyFeedbackItem[] | null): void {
    const { ctx, phone } = this;
    this.layer.replaceChildren(...this.keptInLayer());
    this.myFeedback = openMyFeedback({
      ctx,
      layer: this.layer,
      phone,
      initial,
      waiting: this.waitingSource(),
      // Tab reaches the Archived toast's Undo too.
      extraFocus: () => {
        const undo = this.archToast?.el.querySelector<HTMLElement>('[data-pintiv=archive-undo]');
        return undo ? [undo] : [];
      },
      onOpenItem: (item) => this.openListThread(item),
      // Restored from My feedback › Archived: its pin is back on the page.
      onRestored: () => this.go(this.loadPins(), false, 'pins'),
      onBack: () => {
        this.myFeedback?.close();
        this.myFeedback = null;
        this.layer.replaceChildren(...this.keptInLayer());
        const plan = this.plan;
        if (plan.kind === 'choose') this.showChooser(plan.options, plan.title, plan.subtitle);
        else this.turnOff('done');
      },
      // The list's scrim or Esc while a thread is open over it closes the thread only.
      onClose: () => {
        if (this.thread) this.thread.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: false }));
        else this.turnOff('esc');
      },
    });
  }

  /**
   * My feedback's view of the outbox: the current person's reports waiting in this browser
   * (this project, API base and install; never another identity's), and Discard.
   */
  private waitingSource(): WaitingSource {
    const { ctx } = this;
    const ob = outbox();
    // Who is here now, asked on every load and every Discard (identify() may have changed it).
    const now = async () => {
      const current = { ...ctx.headers() };
      const scope = { projectKey: ctx.options.projectKey, apiBase: ctx.apiBase, installId: current['X-Install-Id'] ?? '' };
      return { scope, who: await whoOf(ctx.options.projectKey, current) };
    };
    return {
      load: async (): Promise<WaitingCard[]> => {
        try {
          const { scope, who } = await now();
          const list = await ob.waiting(scope, who);
          return list.map((i) => ({
            key: i.key,
            created: i.created,
            comment: typeof i.meta.comment === 'string' ? i.meta.comment : '',
            shot: i.blob instanceof Blob ? i.blob : null,
          }));
        } catch {
          return [];
        }
      },
      discard: async (key) => {
        try {
          const { scope, who } = await now();
          return await ob.discard(key, scope, who);
        } catch {
          return false;
        }
      },
      watch: (fn) => ob.watch((c) => fn(c.kind === 'sent')),
    };
  }

  private openListThread(item: MyFeedbackItem): void {
    this.withThread((open) => this.openListThreadWith(open, item));
  }

  private openListThreadWith(openThread: OpenThread, item: MyFeedbackItem): void {
    const list = this.myFeedback?.el ?? null;
    this.thread?.close();
    const who = this.who;
    const handle: ThreadHandle = (this.thread = openThread({
      ctx: this.ctx,
      layer: this.layer,
      phone: this.phone,
      feedbackId: item.id,
      preview: { upvotes: 0, upvoted: false, statusId: item.statusId, version: null, preview: item.preview, mine: true },
      place: (box) => centerBox(box),
      canReply: this.canReply(),
      canArchive: this.canArchive(),
      // On a phone the sheet and its reply field ride on the keyboard (no pin here).
      ...(this.phone ? { onMount: (box: HTMLElement, parts: { scroll: HTMLElement }) => this.dockThread(box, parts.scroll, null) } : {}),
      onClose: () => {
        this.closeThread();
        if (list) {
          list.hidden = false;
          const items = Array.from(list.querySelectorAll<HTMLElement>('.pv-mf-item'));
          (items.find((b) => b.dataset.id === item.id) ?? items[0])?.focus();
        }
      },
      // Archived from the list: back to the list, which loads again without it (and with "Archived (n) ›").
      // Its thread may have closed already (or another item's opened) while the request was on its way.
      onArchived: (id) => {
        if (this.thread === handle) {
          this.closeThread();
          if (list) list.hidden = false;
          list?.focus({ preventScroll: true });
        }
        safe(() => this.myFeedback?.refresh());
        this.archivedNow(id, who);
      },
    }));
    if (list) list.hidden = true;
  }

  /**
   * Archive went through: "Archived. It's in My feedback › Archived." with Undo for UNDO_MS. Undo
   * restores it (DELETE .../archive): the pin comes back, and My feedback's list has it again.
   */
  private archivedNow(id: string, who: number): void {
    // Answered after identify() or reset(): the previous person's archive, no toast for this one.
    if (this.ended || who !== this.who) return;
    safe(() => this.archToast?.close());
    this.archToast = null;
    const toast: ArchivedToast | null = safe(() =>
      archivedToast({
        layer: this.layer,
        onUndo: () =>
          this.go(
            api.archive(this.ctx, id, false, 'toast').then(async (r) => {
              if (this.ended || who !== this.who) return;
              // A newer archive replaced this toast meanwhile: a done Undo still counts and shows.
              const current = this.archToast === toast;
              if (!r.ok) return current ? toast?.failed() : undefined;
              const hadFocus = current && (toast?.hasFocus() ?? false);
              if (current) {
                toast?.close();
                this.archToast = null;
              }
              this.ctx.emit('feedbackRestored', { from: 'toast' });
              safe(() => this.myFeedback?.refresh());
              if (this.chooserOpt?.el.isConnected) safe(() => this.chooserOpt?.refresh());
              // The focus was on Undo: it goes back where the person was (the list, or the pin once it's back).
              if (hadFocus) this.focusAfterToast(null);
              await this.loadPins();
              if (hadFocus && !this.ended) this.focusAfterToast(id);
            }),
            false,
            'pins',
          ),
        onExpire: (hadFocus) => {
          if (this.archToast === toast) this.archToast = null;
          if (hadFocus) safe(() => this.focusAfterToast(null));
        },
      }),
    );
    this.archToast = toast;
  }

  /** What stays in the layer as the chooser and My feedback take turns: the live region, and the Archived toast (its Undo lasts its 5 seconds). */
  private keptInLayer(): HTMLElement[] {
    const toast = this.archToast?.el;
    return [...(this.live ? [this.live] : []), ...(toast?.isConnected ? [toast] : [])];
  }

  /** After the Archived toast with the focus on it: My feedback's list when it's open, else the pin `id` (when it's on the page) or pin mode's stage. */
  private focusAfterToast(id: string | null): void {
    if (this.ended) return;
    const list = this.myFeedback?.el;
    if (list?.isConnected && !list.hidden) return list.focus({ preventScroll: true });
    const pinBtn = id && this.stage ? Array.from(this.stage.querySelectorAll<HTMLElement>('[data-pin]')).find((b) => b.dataset.pin === id && !b.hidden) : null;
    // Neither (the chooser, after My feedback went back to it): its first option.
    const option = this.stage ? null : this.layer.querySelector<HTMLElement>('.pv-opt');
    this.quietFocus = true;
    try {
      (pinBtn ?? this.stage ?? option)?.focus({ preventScroll: true });
    } finally {
      this.quietFocus = false;
    }
  }

  private closeThread(): void {
    this.stepOrder = null;
    const had = this.thread !== null;
    const pinId = this.threadPin;
    safe(() => this.thread?.close());
    this.thread = null;
    this.threadPin = null;
    this.pins?.select(null);
    if (had && this.stage) {
      safe(() => this.tools?.setTip(this.hintText));
      // Focus goes back to the pin that opened the thread, else to the stage.
      const pinBtn = pinId ? Array.from(this.stage.querySelectorAll<HTMLElement>('[data-pin]')).find((b) => b.dataset.pin === pinId && !b.hidden) : null;
      // Put back by pintiv: no hover preview for it (the next Esc turns comments off).
      this.quietFocus = true;
      try {
        (pinBtn ?? this.stage).focus({ preventScroll: true });
      } finally {
        this.quietFocus = false;
      }
    }
  }

  private choose(o: EntryOption): void {
    if (o.kind === 'link') {
      this.ctx.emit('chooserIdeasChosen');
      try {
        window.open(o.url, '_blank', 'noopener,noreferrer');
      } catch {
        // a blocked pop-up: nothing to do
      }
      this.end();
      return;
    }
    this.ctx.emit('chooserCaptureChosen');
    this.layer.replaceChildren(...this.keptInLayer());
    this.go(this.startPinMode(), true, 'pins');
  }

  // Pin mode. The page stays live under the tint and the bar (nothing is captured until
  // a pin is dropped), and scrolls as it does without pintiv.
  private async startPinMode(direct = false): Promise<void> {
    const { ctx } = this;
    // setScreen's name, else the path: the same name submissions report as screenId.
    const excluded = ctx.config.excludedScreenIds.includes(this.screenName());
    // The button's "on" look paints first.
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    if (this.ended) return;
    this.shots = !excluded;
    const phone = this.phone;
    const hint = phone ? TOOLS_TEXT.tipPhone : TOOLS_TEXT.tip;
    this.canDraw = this.on('drawing') && this.shots;
    this.pinsOn = this.on('pins');
    let scopeEl: HTMLElement | null = null;
    if (this.pinsOn) {
      const key = storageKey(ctx.options.projectKey, ctx.apiBase);
      this.filterDefaults = filterDefaults(ctx.options.appVersion);
      this.filters = loadFilters(key, ctx.config.statuses.map((st) => st.id)) ?? this.filterDefaults;
      if (!phone) scopeEl = scopeToggle({ value: this.filters.scope, onChange: (scope) => this.setScope(scope) });
      this.filterBtn = filterButton({ count: this.badge(), onClick: () => this.showFilters() });
    }
    this.hintText = hint;
    const stage = h('div', {
      class: 'pv-stage',
      tabindex: 0,
      role: 'application',
      'aria-label': `Feedback mode. ${hint} Or press Enter, move the pin with the arrow keys and press Enter again to drop it. Page Up, Page Down, Space and the arrow keys scroll the page.`,
      'data-pintiv': 'stage',
    });
    const label = phone ? null : h('div', { class: 'pv-follow', 'aria-hidden': 'true', hidden: true }, 'Click to drop a pin');
    const tint = h('div', { class: 'pv-tint' });
    tint.style.background = tintColor(ctx.config.display.tint);
    stage.append(tint);
    const border = ctx.config.display.border ? h('div', { class: 'pv-border' }) : null;
    if (border) stage.append(border);
    if (label) stage.append(label);
    // The drawing's marks (they stay when the toolbox closes, and move with the page).
    safe(() => drawOverlay(stage, this.drawModel));
    // The pins layer is always there: your own pins show even with Pins off.
    const pinsBox = h('div', { 'data-pintiv': 'pins' });
    stage.append(pinsBox);
    this.pins = safe(
      () =>
        new PinsLayer({
          container: pinsBox,
          stageRect: () => stage.getBoundingClientRect(),
          pageTop: () => this.pageTop,
          onOpen: (pin) => this.onPinOpen(pin),
          onMarker: (pin) => {
            ctx.emit('edgeMarkerClicked');
            safe(() => this.goToPin(pin));
          },
          avoid: () => [this.toast, this.sentNote, this.#moveToast?.el, this.#splitNote?.el].filter((e): e is HTMLElement => !!e?.isConnected),
          look: (pin) => {
            const job = this.jobOf(pin.id);
            return {
              mine: pin.mine || !!job,
              mark: true,
              done: findStatus(ctx.config.statuses, pin.statusId)?.group === 'done',
              state: job ? this.shownState(pin.id) : null,
              sample: isSampleId(pin.id),
              move: this.#movableId(pin) !== null,
            };
          },
          onPress: (pin, badge, e) => this.#onPinPress(pin, badge, e),
          onKey: (pin, badge, e) => this.#onPinKey(pin, badge, e),
          onPeek: (this.#peek = (pin, badge, how) => {
            if (how === 'pointer') {
              this.#pointerPeek = pin && badge ? { pin, badge } : null;
              this.#pointerPeeks++;
            }
            // Your pin shows its card under the mouse as any pin does, its footer saying it drags too;
            // while it's being dragged, none.
            if (how === 'pointer' || !pin) this.#moveTip?.hide();
            if (pin && badge && how === 'pointer' && this.#dragging) {
              this.preview.close();
              return;
            }
            // Focus moved there by pintiv (back to the pin after Send): no preview pops up.
            if (pin && badge && isSampleId(pin.id)) this.preview.leave();
            else if (pin && badge) {
              // A mouse press focuses the pin too: only other focus (the keyboard's) shows it at once.
              const keyboard = how === 'focus' && Date.now() - this.pressAt > 500;
              if (!this.quietFocus && !(this.thread && this.threadPin === pin.id)) this.preview.enter(pin, badge, keyboard ? 'focus' : 'pointer');
            } else this.preview.leave();
          }),
          // Each placement (a scroll, a resize): the drop, the boxes and the drawing follow.
          onPlaced: () => this.follow(),
        }),
    );
    this.stage = stage;
    stage.style.top = '0px';
    this.#moveTip = safe(() => pinTip(stage));
    this.layer.append(stage);
    // The tools at the bottom, beside the pintiv button (its pill stays open: "Done Esc"), after the
    // stage in Tab's order (then Done). The tint and the border cover the whole page.
    safe(() => ctx.button?.setAttribute('data-tools', phone ? 'compact' : ''));
    const drawColor = loadColor();
    this.drawModel.color = drawColor;
    this.tools = safe(() =>
      toolsBar({
        layer: this.layer,
        phone,
        drawing: this.canDraw,
        button: () => this.ctx.button ?? null,
        corner: ctx.options.position?.corner ?? 'bottom-right',
        color: drawColor,
        scope: scopeEl,
        filter: this.filterBtn?.el ?? null,
        tip: hint,
        onTool: (t) => this.pickTool(t),
        onColor: (c, kind) => {
          this.drawModel.color = c;
          saveColor(c);
          ctx.emit('pinModeColorChanged', { kind });
        },
        onUndo: () => this.undoMark(),
        onPlaced: () => this.placeMarkers(),
      }),
    );
    // pinHere()/pointOut(): `from`'s box as pin mode opens (it may have moved since the call).
    const fromNow = direct ? safe(() => ctx.measureFrom()) : null;
    this.scroller = pageScroller(document, ctx.host);
    this.drawRef = this.pageScroll();
    // The pointer over the page: the follow label, and where the keys scroll.
    this.listen(window, 'pointermove', (e) => {
      const ev = e as PointerEvent;
      const mine = this.fromPintiv(ev);
      if (!mine) this.pagePtr = { x: ev.clientX, y: ev.clientY };
      if (!label) return;
      label.hidden = mine || !!this.composer || !!this.thread || !!this.drawing || ev.pointerType === 'touch' || this.prompting || ev.clientY < this.barH;
      if (label.hidden) return;
      // Left of the pointer near the right edge, so it stays on screen.
      const right = ev.clientX + 14 + label.offsetWidth > innerWidth - 8;
      label.style.left = `${right ? ev.clientX - 14 - label.offsetWidth : ev.clientX + 14}px`;
      label.style.top = `${ev.clientY - this.barH + 14}px`;
    }, { passive: true }, 'pins');
    if (label) this.listen(document.documentElement, 'pointerleave', () => void (label.hidden = true), { passive: true }, 'pins');
    // `from` in stage coordinates (the page is live, so the stage's are the page's less barH).
    const fromStage = fromNow ? { ...fromNow, top: fromNow.top - this.barH } : null;
    // A button the bar covers has no prompt.
    const from = fromStage && onScreen(fromStage, innerHeight, this.barH) ? fromStage : null;
    if (direct) {
      // The spread: the tint and the border grow out of the button's centre.
      safe(() => spread([tint, border].filter((e): e is HTMLDivElement => e !== null), fromStage, stage.clientWidth, stage.clientHeight));
    }
    // A scroll under pin mode (a drag, a wheel, a fling, pintiv's own steps): followed so the hint
    // hides while it goes on and comes back once it has settled, and each scroll of the person's
    // counts once. Before pin mode's own press handlers, which stop the press on the window.
    this.watchScrolls();
    if (from) {
      // The prompt points at the button; the first click or tap hides it (and drops the pin). A
      // finger down or a scroll hides it for as long as they last: it comes back where the page
      // settles, pointing at the button again while that is still on screen.
      const prompt = h('div', { class: 'pv-prompt', role: 'status', 'data-pintiv': 'prompt' }, phone ? 'Tap anywhere to leave feedback' : 'Click to drop a pin');
      this.layer.append(prompt);
      const placePrompt = (at0: ViewRect | null): boolean => {
        const at = at0 && onScreen(at0, innerHeight, this.barH) ? promptPlacement(at0, { w: prompt.offsetWidth, h: prompt.offsetHeight }, { w: innerWidth, h: innerHeight }, this.barH) : null;
        if (!at) return false;
        prompt.style.left = `${at.left}px`;
        prompt.style.top = `${at.top}px`;
        prompt.dataset.side = at.side;
        prompt.style.setProperty('--pv-arrow', `${at.arrow}px`);
        return true;
      };
      safe(() => placePrompt(from));
      this.prompting = true;
      const hide = (): void => {
        this.prompting = false;
        this.promptBack = null;
        prompt.remove();
      };
      this.promptHide = hide;
      // Back once the page has settled: where the button is now (when it still shows).
      this.promptBack = (show: boolean): void => {
        if (!this.prompting || this.ended) return;
        if (!show) {
          prompt.hidden = true;
          return;
        }
        const now = safe(() => ctx.measureFrom());
        const at = now ? { ...now, top: now.top - this.barH } : null;
        prompt.hidden = safe(() => placePrompt(at)) !== true;
      };
      this.listen(window, 'pointerdown', (e) => {
        // A finger may be a tap (it drops the pin) or a drag (it scrolls): hidden while it's down.
        if ((e as PointerEvent).pointerType === 'touch' || (e as PointerEvent).pointerType === 'pen') this.promptBack?.(false);
        else hide();
      }, { capture: true, passive: true }, 'pins');
      this.listen(this.layer, 'keydown', hide, undefined, 'pins');
    }
    safe(() => this.showSamples());
    this.go(this.loadPins(), false, 'pins');
    // A press on the page is pin mode's (the capture phase, before the page's own handlers);
    // the page never sees it. Wheel, scrollbars and touch drags are left to the page: wheel and
    // touchstart are only heard passively (watchScrolls), never cancelled.
    this.listen(window, 'pointerdown', (e) => this.onPagePointer(e as PointerEvent), { capture: true }, 'pins');
    // Leaving the page while a send is held: it goes now (kept in the outbox, as any unsent feedback is).
    this.listen(window, 'pagehide', () => safe(() => this.commitHeld()), undefined, 'upload');
    // A toast or a pill coming or going at the bottom: the "↓ N below" marker moves clear of it
    // (the layer's and the root's own children only: never the page's).
    safe(() => {
      const notes = new MutationObserver(guard('pins', () => this.placeMarkers()));
      notes.observe(this.layer, { childList: true });
      notes.observe(this.ctx.root, { childList: true });
      this.notesWatch = notes;
    });
    // Their entrance animations move them up by a few px: measured again once they end.
    for (const at of [this.layer, this.ctx.root]) this.listen(at, 'animationend', () => safe(() => this.placeMarkers()), undefined, 'pins');
    for (const type of PAGE_BLOCKED) {
      // touchstart and touchend can't cancel a scroll from a passive listener, and don't need to.
      const passive = type === 'touchstart' || type === 'touchend';
      this.listen(window, type, (e) => this.blockPage(e), { capture: true, passive }, 'pins');
    }
    // A touch the browser took for a scroll (a drag) is no tap: it drops nothing.
    this.listen(window, 'pointercancel', () => void (this.tapPending = null), { capture: true, passive: true }, 'pins');
    this.listen(stage, 'keydown', (e) => this.onStageKey(e as KeyboardEvent), undefined, 'pins');
    // Keys that scroll, while focus is in pintiv's layer (not in a text field).
    this.listen(this.layer, 'keydown', (e) => this.onScrollKey(e as KeyboardEvent), undefined, 'pins');
    // No pins layer (it failed to start): the drop and the drawing follow the scroll themselves.
    if (!this.pins) this.listen(window, 'scroll', () => this.follow(), { capture: true, passive: true }, 'pins');
    let resizeTimer = 0;
    this.listen(window, 'resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(guard('pins', () => {
        // The page's scroller can change with the width (a shell on a computer, a document on a
        // phone); not while marks are kept at the old one's scroll.
        if (this.drawModel.marks.length === 0) {
          this.scroller = pageScroller(document, ctx.host);
          this.drawRef = this.pageScroll();
        }
        this.pins?.schedule();
        this.follow();
      }), 250);
    }, { passive: true }, 'pins');
    this.cleanups.push(() => clearTimeout(resizeTimer));
    // Leaving the page (a navigation, or into the back-forward cache): pintiv closes.
    this.listen(window, 'pagehide', () => this.end(), undefined, 'pins');
    safe(() => this.setPageCursor());
    // The pintiv button (outside the layer) stays in Tab's cycle while comments are on.
    this.cleanups.push(trapFocus(this.layer, () => (this.ctx.button ? [this.ctx.button] : [])));
    stage.focus({ preventScroll: true });
  }

  /**
   * How far the page is pushed down (0: pin mode no longer moves the page; there's no bar across
   * the top). A point on the page as stored is the client point less this.
   */
  private get pageTop(): number {
    return 0;
  }

  /** A client point as a point on the page's own viewport. */
  private toPage(p: Point): Point {
    return { x: p.x, y: p.y - this.pageTop };
  }

  /** Scrolls the page by dy to bring a pin above a phone's dock, with room after its end when it ends first. */
  private scrollPinBy(spacer: PageSpacer | null, dy: number, smooth: boolean): void {
    safe(() => spacer?.make(dy));
    this.scrollPageBy(dy, smooth);
  }

  /** Scrolls the page (its main panel in a shell, else the window) by dy CSS px. */
  private scrollPageBy(dy: number, smooth: boolean): void {
    const behavior = (smooth ? 'smooth' : 'instant') as ScrollBehavior;
    const root = document.scrollingElement ?? document.documentElement;
    const s = this.scroller;
    if (s?.isConnected && s !== root) s.scrollBy({ top: dy, behavior });
    else window.scrollBy({ top: dy, behavior });
  }

  /** The page's scroll: its main panel's in a shell, else the window's. */
  private pageScroll(): Point {
    return scrollOf(this.scroller);
  }

  /** An event from pintiv's own layer (its shadow host is on the event's path). */
  private fromPintiv(e: Event): boolean {
    try {
      const host = this.ctx.host;
      return e.composedPath().some((t) => t === host || t === this.layer);
    } catch {
      return false;
    }
  }

  /** A press on the page (the window's capture phase). A primary press drops a pin. */
  private onPagePointer(e: PointerEvent): void {
    if (this.ended || !this.stage || this.drawing || this.fromPintiv(e)) return;
    // The page's scrollbars stay the page's.
    if (onScrollbar(e.target, e.clientX, e.clientY)) return;
    // Never the page's handlers; the browser's own (a context menu, a middle-click scroll) stay.
    e.stopImmediatePropagation();
    if (e.button !== 0) return;
    e.preventDefault();
    this.onPointerDown(e);
  }

  /** The rest of a press on the page never reaches it (links, buttons, focus, selection). */
  private blockPage(e: Event): void {
    // The click that follows a tap that dropped a pin goes nowhere (not the sheet that just opened).
    if (e.type === 'click' && this.swallowUntil > Date.now()) {
      this.swallowUntil = 0;
      e.stopImmediatePropagation();
      if (e.cancelable) e.preventDefault();
      return;
    }
    // A tap (a touch released where it went down, not taken for a scroll) drops its pin now: iOS
    // never sends a click for a tap on an element with no handler of its own.
    const tap = e.type === 'pointerup' ? this.tapPending : null;
    if (tap) {
      this.tapPending = null;
      e.stopImmediatePropagation();
      tap(e as PointerEvent);
      return;
    }
    // A mouse press under way ends here (wherever it's released: the page or pintiv's bar).
    const up = e.type === 'pointerup' ? this.gestureUp : null;
    if (up) {
      this.gestureUp = null;
      e.stopImmediatePropagation();
      up(e as PointerEvent);
      return;
    }
    if (this.ended || this.drawing || this.fromPintiv(e)) return;
    const m = e as MouseEvent;
    if (typeof m.clientX === 'number' && onScrollbar(e.target, m.clientX, m.clientY)) return;
    e.stopImmediatePropagation();
    // A middle press keeps the browser's own autoscroll (its page handlers are still kept from it).
    if (PAGE_CANCELLED.has(e.type) && e.cancelable && !(e.type === 'mousedown' && m.button === 1)) e.preventDefault();
  }

  /** A touch press waiting for its release (a tap drops a pin; a drag is cancelled by the scroll). */
  private tapPending: ((e: PointerEvent) => void) | null = null;
  /** Until when the click after a tap's drop is swallowed (ms since the epoch). */
  private swallowUntil = 0;
  /** A mouse press's release (blockPage hears pointerup first, in the window's capture phase). */
  private gestureUp: ((e: PointerEvent) => void) | null = null;

  /**
   * While pin mode is on, the page's cursor is a crosshair (pintiv's own layer keeps its own), and
   * its frames take no pointer: a click on one drops a pin on it (a frame's own document would
   * take the click, and pin mode would never hear it).
   */
  private setPageCursor(): void {
    if (typeof CSSStyleSheet === 'undefined' || !('adoptedStyleSheets' in document)) return;
    const s = new CSSStyleSheet();
    s.replaceSync(PAGE_CSS);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, s];
    this.pageSheet = s;
  }

  private unsetPageCursor(): void {
    const s = this.pageSheet;
    this.pageSheet = null;
    if (s) document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== s);
  }

  /** Keys that scroll the page, while focus is in pintiv's layer but not in a text field. */
  private onScrollKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || this.ended) return;
    const t = e.composedPath()[0];
    if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement || t instanceof HTMLSelectElement || (t instanceof HTMLElement && t.isContentEditable)) return;
    const pageKey = e.key === 'PageUp' || e.key === 'PageDown' || e.key === 'Home' || e.key === 'End';
    // Space presses a button and the arrows belong to pintiv's controls: those scroll only from
    // the stage itself.
    if (!pageKey && t !== this.stage) return;
    const probe = keyScroll(e, innerHeight);
    if (!probe) return;
    const axis = 'by' in probe && probe.by.x !== 0 ? 'x' : 'y';
    const dir = 'by' in probe ? (Math.sign(axis === 'x' ? probe.by.x : probe.by.y) as -1 | 1) : probe.to === 'start' ? -1 : 1;
    const pt = this.pagePtr ?? { x: innerWidth / 2, y: (innerHeight + this.barH) / 2 };
    const el = scrollerAt(document, pt.x, pt.y, this.ctx.host, axis, dir) ?? (this.scroller?.isConnected ? this.scroller : null);
    if (!el) return;
    const root = el === (document.scrollingElement ?? document.documentElement);
    // A page's worth is what shows under the bar.
    const visible = root ? innerHeight - this.barH : Math.min(el.clientHeight, innerHeight - this.barH);
    const s = keyScroll(e, visible);
    if (!s) return;
    e.preventDefault();
    applyScroll(el, s, !reducedMotion());
  }

  /** The wheel over the drawing surface: the page's scroller under the pointer moves instead. */
  private onDrawWheel(e: WheelEvent): void {
    if (!this.drawing || e.ctrlKey) return;
    const t = e.composedPath()[0];
    if (!(t instanceof HTMLElement) || !t.classList.contains('pvd-surface')) return;
    const d = wheelPx(e, innerHeight - this.barH);
    const axis = Math.abs(d.x) > Math.abs(d.y) ? 'x' : 'y';
    const v = axis === 'x' ? d.x : d.y;
    if (!v) return;
    const el = scrollerAt(document, e.clientX, e.clientY, this.ctx.host, axis, v < 0 ? -1 : 1);
    if (!el) return;
    e.preventDefault();
    applyScroll(el, { by: d }, false);
  }

  /**
   * What pintiv draws follows the page (after each pins placement, at most once a frame): the
   * open drop (its pin, outline and box), the comment box beside it, the drawing, an open thread
   * and a hover card.
   */
  private follow(): void {
    if (this.ended) return;
    const barH = this.barH;
    safe(() => {
      const svg = this.stage?.querySelector<SVGElement>(':scope > svg.pvd-svg');
      const s = this.pageScroll();
      if (svg) svg.style.transform = `translate(${this.drawRef.x - s.x}px,${this.drawRef.y - s.y}px)`;
    });
    const d = this.dropState;
    if (d) {
      safe(() => {
        const pt = this.dropPoint(d);
        const dx = pt.x - d.p0.x;
        const dy = pt.y - d.p0.y;
        d.pinEl.style.left = `${pt.x}px`;
        d.pinEl.style.top = `${pt.y - barH}px`;
        if (d.boxEl && d.box0) placeBox(d.boxEl, { x: d.box0[0].x + dx, y: d.box0[0].y + dy - barH }, { x: d.box0[1].x + dx, y: d.box0[1].y + dy - barH });
        if (d.outlineEl && d.el?.isConnected) {
          const r = d.el.getBoundingClientRect();
          Object.assign(d.outlineEl.style, { left: `${r.left - 4}px`, top: `${r.top - barH - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
        }
      });
      safe(() => this.placeComposer?.());
    }
    const th = this.thread;
    if (th?.place && (isSampleId(this.threadPin) || this.#yoursBoxOpen())) {
      const place = th.place;
      safe(() => place());
    } else if (th && this.threadPin && !this.phone) {
      safe(() => {
        const pt = this.pins?.pinPoint(this.threadPin ?? '');
        if (pt) positionBeside(th.el, pt, barH);
      });
    }
    safe(() => this.preview.follow());
  }

  /** The open drop's pin now, viewport CSS px: on its element, else moved by the page's scroll. */
  private dropPoint(d: DropState): Point {
    const el = d.el;
    if (el?.isConnected) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) return { x: r.left + d.fx * r.width, y: r.top + d.fy * r.height };
    }
    const s = this.pageScroll();
    return { x: d.p0.x - (s.x - d.scroll0.x), y: d.p0.y - (s.y - d.scroll0.y) };
  }

  // The pins already on this page.
  private badge(): number {
    return this.filters && this.filterDefaults ? badgeCount(this.filters, this.filterDefaults, this.phone) : 0;
  }

  /**
   * The pins on this page: with Pins on, as Mine | All and the filters say; with Pins off, only
   * yours (scope=mine, no filters), from any visit.
   */
  private async loadPins(): Promise<void> {
    if (!this.pins) return;
    const screen = this.screenName();
    const on = this.pinsOn && this.filters !== null;
    const q = on && this.filters ? toQuery(this.filters, screen) : mineQuery(screen);
    this.pinsLoad?.abort();
    const ctrl = new AbortController();
    this.pinsLoad = ctrl;
    const asked = Date.now();
    const r = await api.pins(this.ctx, q, ctrl.signal);
    if (this.ended || ctrl.signal.aborted) return;
    // Pins deleted before this list was asked for are the server's to leave out now.
    for (const [id, at] of gone) if (at && at < asked) gone.delete(id);
    if (!r.ok) {
      // 403 feature_off with Pins on: the feature is off for this visitor after all; only yours
      // then. Any other failure (or an older API that refuses even yours): none this time, quietly.
      if (r.featureOff && on) {
        this.pinsOff();
        this.go(this.loadPins(), false, 'pins');
        return;
      }
      // None this time: the page shows as empty, so the samples may show.
      const first = !this.pinsKnown;
      this.pinsKnown = true;
      if (first && this.sandbox) this.drawPins();
      return;
    }
    this.pinsKnown = true;
    // With Pins off only yours ever show (the server sends only yours; anything else is dropped).
    this.pinList = (on ? r.value.pins : r.value.pins.filter((p) => p.mine)).filter((p) => !gone.has(p.id));
    this.pinVersions = r.value.versions;
    // Sent without its ID (the server had it already): its server copy is in this list by now.
    for (const j of this.jobs) if (j.state === 'sent' && !j.serverId) this.noteIdlessSent();
    this.jobs = this.jobs.filter((j) => !(j.state === 'sent' && !j.serverId));
    safe(() => this.dropYoursPending());
    // What waited for an ID that will never come here goes (nothing on screen shows it any more).
    if (this.yoursLeft && !this.jobOf(this.yoursLeft.localId)) this.yoursLeft = null;
    // A thread open on a pin sent from this page follows it to the server's copy.
    const swapped = this.jobs.find((j) => j.pin.id === this.threadPin && j.serverId && this.pinList.some((p) => p.id === j.serverId));
    if (swapped?.serverId) this.threadPin = swapped.serverId;
    // A sample's box, your feedback's and a pin still on its way (its pin still local) aren't the server's to close.
    const tp = this.threadPin;
    if (tp && !this.pinList.some((p) => p.id === tp) && !isSampleId(tp) && !this.isYours(tp) && !this.jobOf(tp)) this.closeThread();
    const counts = this.drawPins();
    if (this.threadPin) this.pins?.select(this.threadPin);
    safe(() => this.prefetchFirst());
    // The samples are never counted as pins shown.
    if (counts) this.ctx.emit('pinsShown', this.samples.length ? (safe(() => placementCounts((this.pins?.placements() ?? []).filter((p) => !isSampleId(p.pin.id)))) ?? counts) : counts);
  }

  /**
   * The server's pins and the ones sent from this page that aren't in yet, drawn. Focus moves only
   * when it was on a pin's badge (the keyboard's): back to that pin's new badge (the server's
   * copy for a local pin that swapped), else to the stage. Anywhere else (the comment box, the
   * bar, a hover card's pin) it stays where it is.
   */
  private drawPins(): ReturnType<PinsLayer['setPins']> | null {
    const ids = new Set(this.pinList.map((p) => p.id));
    const active = safe(() => this.ctx.root.activeElement);
    let focused = active instanceof HTMLElement && active.classList.contains('pv-pn') ? (active.dataset.pin ?? null) : null;
    // A sent pin whose server copy is in swaps to it (its number, its thread).
    for (const j of this.jobs) if (j.serverId && ids.has(j.serverId) && focused === j.pin.id) focused = j.serverId;
    // Your feedback's sample box follows its pin to the server's copy.
    const y = this.yours;
    for (const j of this.jobs) {
      if (!y || j.pin.id !== y.localId || !j.serverId) continue;
      const first = y.serverId === null;
      y.serverId = j.serverId;
      if (first) this.flushYours(y);
      if (ids.has(j.serverId) && this.threadPin === j.pin.id) this.threadPin = j.serverId;
    }
    // Reactions left waiting when the samples went: sent now that the report has its ID.
    const left = this.yoursLeft;
    const leftJob = left ? this.jobs.find((j) => j.pin.id === left.localId && j.serverId) : undefined;
    if (left && leftJob?.serverId) {
      this.yoursLeft = null;
      left.serverId = leftJob.serverId;
      this.flushYours(left);
    }
    for (const j of this.jobs) if (j.serverId) this.noteSentHere(j.serverId);
    this.jobs = this.jobs.filter((j) => !(j.serverId && ids.has(j.serverId)));
    this.closeCard();
    safe(() => this.syncSamples());
    // The samples first: the 50 drawn at most always hold them.
    const counts = this.pins?.setPins([...this.samples, ...this.pinList, ...this.jobs.map((j) => j.pin)]) ?? null;
    if (focused !== null) {
      const b = this.pins?.badge(focused);
      // Put back by pintiv, not the person: no hover preview for it.
      if (b && !b.hidden) {
        this.quietFocus = true;
        try {
          b.focus({ preventScroll: true });
        } finally {
          this.quietFocus = false;
        }
      }
      else this.stage?.focus({ preventScroll: true });
    }
    return counts;
  }

  private jobOf(pinId: string): SendJob | null {
    return this.jobs.find((j) => j.pin.id === pinId) ?? null;
  }

  /**
   * Once a pin mode, when its pins are first drawn: the threads of the first PREFETCH_FIRST on screen
   * (by number) are fetched ahead, so opening one shows it at once.
   */
  private prefetchFirst(): void {
    if (this.#prefetched || this.ended || !this.pins) return;
    this.#prefetched = true;
    const pins = new Map(this.pinList.map((p) => [p.id, p]));
    let n = 0;
    for (const id of this.stepIds()) {
      if (n >= PREFETCH_FIRST) break;
      const pin = pins.get(id);
      const b = this.pins.badge(id);
      if (!pin || !b || b.hidden || !b.isConnected) continue;
      const r = b.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) continue;
      this.preview.prefetch(pin);
      n++;
    }
  }

  /**
   * The server's ID of a pin you may move now, else null: yours (the server's `mine`: this browser's,
   * or as you with a valid identity token), as the server has it: never a sample, nor a pin sent from
   * this page until the server's copy is in (only that has the spot as stored).
   */
  #movableId(pin: Pin): string | null {
    return pin.mine && !isSampleId(pin.id) && pin.id !== DRAFT_ID && !this.jobOf(pin.id) ? pin.id : null;
  }

  /** The pin as it's drawn now (the pins may have loaded again since `pin` was read), else `pin`. */
  #currentPin(pin: Pin): Pin {
    return this.pinList.find((p) => p.id === pin.id) ?? pin;
  }

  /**
   * A press on `el` (its point at `x`, `y`, client px) that moves becomes a drag: `move` and `end`
   * get the point it's at (kept on the stage, below the bar), `cancel` puts it back. One at a time.
   */
  #dragFrom(e: PointerEvent, el: HTMLElement, x: number, y: number, move: (q: Point) => void, end: (q: Point) => void, cancel: () => void): void {
    this.#moveDrag?.();
    this.#flushKeyMove();
    const at = (p: Point): Point => {
      const s = this.stage?.getBoundingClientRect();
      const q = { x: p.x - e.clientX + x, y: p.y - e.clientY + y };
      return s ? { x: clamp(q.x, s.left + 1, s.right - 1), y: clamp(q.y, Math.max(s.top, this.barH) + 1, s.bottom - 1) } : q;
    };
    const done = (): void => {
      this.#dragging = false;
      if (this.#moveDrag === stop) this.#moveDrag = null;
      this.#movedAt = Date.now();
      delete el.dataset.moving;
    };
    const stop = followDrag(e, {
      onStart: () => {
        this.#dragging = true;
        el.dataset.moving = '';
        this.#moveTip?.hide();
        // The card goes at once: the pin moves without it.
        this.preview.close();
      },
      onMove: (p) => move(at(p)),
      onEnd: (p) => {
        done();
        end(at(p));
      },
      onCancel: () => {
        done();
        cancel();
      },
    }, el);
    this.#moveDrag = stop;
  }

  /** A press on a pin: yours (movableId) follows the pointer once it moves; let go, it's saved. */
  #onPinPress(pin: Pin, badge: HTMLElement, e: PointerEvent): void {
    const id = this.#movableId(pin);
    if (e.button || this.drawing || !id) return;
    const r = badge.getBoundingClientRect();
    const from = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    this.#dragFrom(e, badge, from.x, from.y, (q) => this.#hold(pin, q), (q) => this.#savePinMove(pin, from, q, 'drag'), () => this.pins?.hold(id, null));
  }

  /** Draws your pin at `q` (client px) while it's being moved. */
  #hold(pin: Pin, q: Point): void {
    const s = this.stage?.getBoundingClientRect();
    if (s) this.pins?.hold(pin.id, { x: q.x - s.left, y: q.y - s.top });
  }

  /** Shift + an arrow key on your pin: it moves KEY_STEP px, and saves KEY_SAVE_MS after the last press. */
  #onPinKey(pin: Pin, badge: HTMLElement, e: KeyboardEvent): void {
    const d = keyMove(e);
    if (!d || !this.#movableId(pin)) return;
    e.preventDefault();
    e.stopPropagation();
    let k = this.#keyMoving;
    if (k?.pin !== pin) {
      this.#flushKeyMove();
      const r = badge.getBoundingClientRect();
      k = this.#keyMoving = { pin, from: { x: r.left + r.width / 2, y: r.top + r.height / 2 }, to: { x: 0, y: 0 }, timer: 0 };
      k.to = k.from;
    }
    const s = this.stage?.getBoundingClientRect();
    k.to = s ? { x: clamp(k.to.x + d.x, s.left + 1, s.right - 1), y: clamp(k.to.y + d.y, Math.max(s.top, this.barH) + 1, s.bottom - 1) } : k.to;
    this.#hold(pin, k.to);
    this.preview.leave();
    clearTimeout(k.timer);
    k.timer = window.setTimeout(guard('pins', () => this.#flushKeyMove()), KEY_SAVE_MS);
  }

  /** The keys' move, saved now (KEY_SAVE_MS after the last press, another pin's move, or leaving). */
  #flushKeyMove(): void {
    const k = this.#keyMoving;
    this.#keyMoving = null;
    if (!k) return;
    clearTimeout(k.timer);
    this.#savePinMove(k.pin, k.from, k.to, 'keyboard');
  }

  /**
   * Your pin, moved from `from` to `to` (client px), is saved at once: its new spot on its
   * screenshot (the screenshot stays as it was taken) and the element under it now.
   */
  #savePinMove(drawn: Pin, from: Point, to: Point, by: 'drag' | 'keyboard'): void {
    if (from.x === to.x && from.y === to.y) return void this.pins?.hold(drawn.id, null);
    const pin = this.#currentPin(drawn);
    const spot = movedSpot(pin, to.x - from.x, to.y - from.y, innerWidth, innerHeight - this.pageTop);
    const el = elementAt(to.x, to.y, this.ctx.host);
    const anchor = el ? (safe(() => keepScroll(pageAnchor(buildAnchor(el, to.x, to.y), this.pageTop), pin.anchor)) ?? null) : null;
    const pinnedTo = el ? (safe(() => describeElement(el)) ?? null) : null;
    this.#putPin(drawn, { annotation: { type: 'pin', x: spot.x, y: spot.y }, anchor, offScreenshot: spot.off, pinnedTo }, by);
  }

  /**
   * Puts your pin at `body`'s spot: drawn there at once, saved through the move route; if the server
   * says no, it goes back, with a note. A move (`by`) then shows "Pin moved" with Undo for UNDO_MS:
   * Undo is the same route with the spot it moved from (`by` null).
   */
  #putPin(drawn: Pin, body: PinSpot, by: 'drag' | 'keyboard' | null): void {
    const pin = this.#currentPin(drawn);
    const before = { x: pin.x, y: pin.y, anchor: pin.anchor };
    const set = (v: object): void => {
      Object.assign(this.#currentPin(pin), v);
      this.pins?.hold(pin.id, null);
    };
    set({ x: body.annotation.x, y: body.annotation.y, anchor: body.anchor });
    this.#moveToast?.close();
    const who = this.who;
    this.go(
      api.movePin(this.ctx, pin.id, body).then((r) => {
        if (this.ended || who !== this.who) return;
        if (!r.ok) set(before);
        else if (by) this.ctx.emit('pinMoved', { when: 'after_send', by });
        const text = !r.ok ? (by ? PIN_MOVE_TEXT.failed : PIN_MOVE_TEXT.undoFailed) : by ? PIN_MOVE_TEXT.moved : PIN_MOVE_TEXT.undone;
        this.announce(text);
        if (r.ok && !by) return;
        // Undo: the spot it moved from; a failed Undo offers it again.
        const undo = r.ok ? r.value.previous : by ? null : body;
        this.#moveToast?.close();
        this.#moveToast = safe(() =>
          moveToast(this.layer, text, undo ? () => this.#putPin(pin, undo, null) : undefined, () => this.focusPin(pin.id)),
        );
      }),
      false,
      'pins',
    );
  }

  /**
   * What a local pin and its card say about its send: only a send that didn't go (failed, or saved
   * for later). One on its way (held for Undo, being prepared, uploading or retrying) or sent shows
   * nothing: the pin looks sent from Send on. While the browser is offline a send
   * that hasn't gone yet is saved, as the Send toast already said.
   */
  private shownState(pinId: string): LocalState | null {
    const job = this.jobOf(pinId);
    if (!job) return null;
    // Saved only for a send offline at Send (the person was told so then); online at Send, nothing shows.
    if (job.state === 'sending') return browserOffline() && job.offlineAtSend ? 'saved' : null;
    return job.state === 'sent' ? null : job.state;
  }

  /** A pin's click: the thread; a pin sent from this page shows its card until it's in. */
  private onPinOpen(pin: Pin): void {
    // The click that ends a drag of the pin isn't one.
    if (Date.now() - this.#movedAt < 400) return;
    const n = sampleOf(pin.id);
    if (n) {
      this.openSamplePin(pin, n);
      return;
    }
    if (this.isYours(pin.id)) {
      // The sample "Your feedback" box only until its pin is on the server: then its real thread.
      const y = this.yours;
      const sid = y ? (y.serverId ?? this.jobOf(y.localId)?.serverId ?? null) : null;
      if (sid) this.openPin({ ...pin, id: sid });
      else this.openYoursBox(true);
      return;
    }
    const job = this.jobOf(pin.id);
    if (!job) {
      this.openPin(pin);
      return;
    }
    if (job.serverId) {
      this.openPin({ ...pin, id: job.serverId });
      return;
    }
    // On its way (held for Undo, or uploading): its thread opens at once, as any of yours does.
    if (!this.shownState(pin.id) && job.state === 'sending') {
      this.openPin(pin, false, job);
      return;
    }
    // A send that didn't go (failed, or saved for later): its card says so.
    const b = this.pins?.badge(pin.id);
    if (b) this.showCard(pin, b);
  }

  /**
   * A pin sent from this page: the server's ID once it's in; null when it never goes in (failed,
   * saved for later, undone or gone). Looked at every ID_POLL_MS, for ID_WAIT_MS at most.
   */
  private waitId(job: SendJob, pastEnd = false): Promise<string | null> {
    const t0 = Date.now();
    return new Promise((resolve) => {
      const look = (): void => {
        if (job.serverId) return resolve(job.serverId);
        const never = job.over || (job.deleted && job.quiet) || job.state === 'failed' || job.state === 'saved' || (job.state === 'sent' && !job.serverId);
        // A delete waits past the end of pin mode too (the upload goes on in the background).
        if (never || (this.ended && !pastEnd) || Date.now() - t0 > (pastEnd ? 5 * ID_WAIT_MS : ID_WAIT_MS)) return resolve(null);
        window.setTimeout(guard('upload', look), ID_POLL_MS);
      };
      look();
    });
  }

  /**
   * Delete, from the thread of a pin sent from this page whose server copy isn't in yet. Held for
   * Undo: the same as Undo, so nothing is sent (the comment field doesn't come back). Uploading: the
   * pin goes now, and the feedback is deleted once it's in, with nothing shown; a send that then
   * never goes in is taken out of the outbox, so it never goes.
   */
  private deleteLocal(job: SendJob): boolean {
    if (this.held?.job === job) {
      this.closeThread();
      this.undo(true);
      return true;
    }
    // Failed, saved, or waiting between quiet tries (nothing on its way): it never goes now, as Discard.
    if (job.state === 'failed' || job.state === 'saved' || job.quiet) {
      // It didn't go (its thread stayed open as it failed or was saved): it never will, as Discard.
      this.closeThread();
      job.over = true;
      this.jobs = this.jobs.filter((j) => j !== job);
      const key = job.item?.key;
      if (key) this.go(outbox().drop(key));
      this.ctx.emit('submitDiscarded');
      safe(() => this.drawPins());
      this.renderNotice();
      return true;
    }
    if (job.state !== 'sending') return false;
    job.deleted = true;
    this.closeThread();
    this.jobs = this.jobs.filter((j) => j !== job);
    // Out of this browser's unsent feedback now: leaving the page meanwhile never sends it later.
    // A send already on its way goes on (and is deleted once in).
    const key = job.item?.key;
    if (key) this.go(outbox().drop(key));
    safe(() => this.drawPins());
    this.go(this.deleteWhenIn(job));
    return true;
  }

  private async deleteWhenIn(job: SendJob): Promise<void> {
    const id = await this.waitId(job, true);
    if (!id) {
      // Never went in: it never goes (the outbox would send it once back online).
      const key = job.item?.key;
      if (key) await outbox().drop(key);
      return;
    }
    keepGone(id);
    this.pinList = this.pinList.filter((p) => p.id !== id);
    if (!this.ended) safe(() => this.drawPins());
    for (let i = 0; i < DELETE_TRIES; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, 1000 * i));
      const r = await api.deleteFeedback(this.ctx, id).catch(() => ({ ok: false as const }));
      if (r.ok) {
        // Deleted: a pins list asked for after now no longer has it (one asked before may still).
        if (gone.has(id)) gone.set(id, Date.now());
        // As a Delete in the thread counts it.
        this.ctx.emit('commentDeleted');
        safe(() => this.preview.drop(id));
        return;
      }
    }
    // It couldn't be deleted: it stays off this page; a later look (a reload) shows it again.
  }

  /** A pin sent from this page shows its card (its send's state) at once, until it's in. */
  private showCard(pin: Pin, badge: HTMLElement): void {
    if (this.thread && this.threadPin === pin.id) return;
    safe(() => this.preview.show(pin, badge));
  }

  private closeCard(): void {
    safe(() => this.preview.close());
  }

  /**
   * The sandbox samples, when this open's config says so (a sandbox key, `sandboxSamples` true).
   * They show only once this page's pins are known, and only while pin mode has nothing else on
   * the page: see syncSamples.
   */
  private showSamples(): void {
    if (this.sandbox || !this.stage || !this.pins) return;
    const sb = sandboxOf(this.ctx.config, this.ctx.options.projectKey);
    if (!sb) return;
    this.sandbox = sb;
  }

  /** A report sent in this pin mode has its server ID: its pin is the person's own Send here. */
  private noteSentHere(serverId: string): void {
    if (this.sentHere.includes(serverId)) return;
    this.sentHere.push(serverId);
    if (this.sentHere.length > MAX_SENT_HERE) this.sentHere.splice(0, this.sentHere.length - MAX_SENT_HERE);
  }

  /** A pin of a report sent in this pin mode (held, on its way, or its server copy). */
  private sentInThisPinMode(id: string): boolean {
    return this.isYours(id) || this.sentHere.includes(id) || this.jobs.some((j) => j.pin.id === id || j.serverId === id);
  }

  /** A report sent in this pin mode went in without a server ID known here. */
  private noteIdlessSent(): void {
    this.idlessSent = Math.min(this.idlessSent + 1, MAX_SENT_HERE);
  }

  /**
   * The samples and their label show only while pin mode has nothing else on this page: no
   * numbered pins and none of the visitor's own from before (the design draws them alone). Pins
   * arriving later take the page: the samples, their label and an open sample's box go. They
   * show once the page's pins are known, never beside a report already sent in this pin mode,
   * but stay beside the person's own Sends made while they show (your feedback beside them, as
   * the design draws it). Counted once a pin mode, when they first show. Called before each
   * drawing of the pins.
   */
  private syncSamples(): void {
    if (!this.sandbox || this.ended) return;
    // Own pins no ID here matches: one each for the Sends that went in without an ID, and for those
    // still on their way (the server copy can come in a load before the Send's own answer).
    let unmatched = this.idlessSent + this.jobs.filter((j) => !j.serverId).length;
    const others = this.pinList.some((p) => {
      if (this.sentInThisPinMode(p.id)) return false;
      if (p.mine && unmatched > 0) {
        unmatched--;
        return false;
      }
      return true;
    });
    if (others) {
      if (this.samples.length) this.hideSamples();
      return;
    }
    if (this.samples.length || !this.pinsKnown) return;
    // A report already sent here (before the pins were known, or the samples went for pins since
    // archived): the samples don't join it.
    if (this.jobs.length || this.pinList.length) return;
    this.samples = samplePins();
    // Their boxes' chunk loads now (split.ts), so a box opens at once when it's asked for.
    void loadSamples();
    // After the bar, as the tip is (the label sits above both, on the bar's side).
    this.samplesTag = samplesLabel();
    this.layer.append(this.samplesTag);
    if (!this.samplesCounted) {
      this.samplesCounted = true;
      this.ctx.emit('sandboxSamplesShown');
    }
  }

  /** The samples go (the page has pins of its own now); they may come back. */
  private hideSamples(): void {
    this.samples = [];
    this.samplesTag?.remove();
    this.samplesTag = null;
    if (isSampleId(this.threadPin)) {
      // Its badge goes with the samples: the focus goes to the stage, not to it.
      this.threadPin = null;
      this.closeThread();
    }
    // The sample 🔥 and reply belong with the samples: they stop, your feedback's box closes and
    // their pin opens as any other from now on. Reactions given in the box before the report had
    // its ID still go once it has one.
    const y = this.yours;
    this.stopYours(true);
    if (y && !y.serverId && y.pending.size) this.yoursLeft = y;
  }

  /**
   * The pins ← → steps through, in screen order (top to bottom, where each is now, off-screen ones
   * too): never the samples. A pin on another screen, or not loaded, isn't among them.
   */
  private stepIds(): string[] {
    const kept = this.stepOrder;
    if (kept && this.threadPin && kept.includes(this.threadPin)) return kept;
    return screenOrder(this.pins?.placements() ?? [], isSampleId, (p) => this.anchorPoint(p.pin));
  }

  /** Where a pin's anchor is on its element now (client px), or null (no element, or none laid out). */
  private anchorPoint(pin: Pin): Point | null {
    const a = pin.anchor;
    if (!a || typeof a.target !== 'string' || (a.scroll && a.scroll.container === a.target)) return null;
    const el = resolveAnchorPath(a.target);
    const r = el?.getBoundingClientRect();
    if (!r || !(r.width > 0) || !(r.height > 0)) return null;
    const frac = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5);
    return { x: r.left + frac(a.offset?.x) * r.width, y: r.top + frac(a.offset?.y) * r.height - this.barH };
  }

  /** The sample "Your feedback" box is what's open (not its pin's real thread, once it's in). */
  #yoursBoxOpen(): boolean {
    return this.yoursBox !== null && this.isYours(this.threadPin);
  }

  /** Whether `id` is the pin of your first Send's sample 🔥 and reply (its local or server ID). */
  private isYours(id: string | null): boolean {
    const y = this.yours;
    return !!y && id !== null && (id === y.localId || id === y.serverId);
  }

  /** Where a pin's box goes: beside it (window coordinates), else the middle of the window. */
  private placeAt(box: HTMLElement, ids: readonly (string | null)[], reserve = 0): void {
    let pt: { x: number; y: number } | null = null;
    for (const id of ids) if (id && !pt) pt = this.pins?.pinPoint(id) ?? null;
    // On a phone the label above the bar stays in view under the card (as the frames draw it).
    const label = this.phone ? safe(() => this.samplesTag?.getBoundingClientRect().top) : undefined;
    const foot = typeof label === 'number' && label > 0 ? Math.min(label, innerHeight) : innerHeight;
    placeNear(box, pt ? { x: pt.x, y: pt.y + this.barH } : null, this.phone, innerWidth, foot - 8 - reserve);
  }

  /**
   * Runs `open` with the samples' boxes' chunk (split.ts): at once when it's in (as before the
   * split; it loads as the samples show), else once it has loaded, with the screen as it was
   * meanwhile. Dropped if the person moved on while it loaded: pintiv closed, a pin opened, a
   * comment field, a drawing or a box opened or closed, another box asked for since (only the
   * latest opens: a double click opens one), or `still` says it no longer applies. A chunk that
   * can't load leaves the screen as it was, with the note (`quiet`: without it, for a box the person
   * didn't ask for); the next ask tries again.
   */
  private withSamples(open: (m: SamplesChunk) => void, still: () => boolean, quiet = false): void {
    const ask = ++this.#samplesAsk;
    const now = samplesLoaded();
    if (now) {
      open(now);
      return;
    }
    const was = { navs: this.navs, composer: this.composer, drawing: this.drawing, thread: this.thread };
    settle(
      'sheet',
      loadSamples().then((m) => {
        if (this.ended || ask !== this.#samplesAsk) return;
        if (this.navs !== was.navs || this.composer !== was.composer || this.drawing !== was.drawing || this.thread !== was.thread || !still()) return;
        if (!m) {
          if (!quiet) this.splitFailed(SPLIT_TEXT.failed);
          return;
        }
        open(m);
      }),
    );
  }

  /** A sample's thread, from its local words: no request, nothing kept. */
  private openSamplePin(pin: Pin, n: 1 | 2 | 3): void {
    const sb = this.sandbox;
    if (!sb) return;
    this.withSamples(
      (m) => this.openSampleBox(m.openSample, pin, n, sb),
      () => this.sandbox === sb && this.samples.some((p) => p.id === pin.id),
    );
  }

  private openSampleBox(openSample: SamplesChunk['openSample'], pin: Pin, n: 1 | 2 | 3, sb: { team: string; app: string }): void {
    this.navs++;
    this.closeCard();
    if (this.composer) this.closeComposer();
    this.closeDrawing();
    safe(() => this.thread?.close());
    this.thread = null;
    this.threadPin = pin.id;
    this.pins?.select(pin.id);
    this.stage?.querySelector<HTMLElement>('.pv-follow')?.setAttribute('hidden', '');
    // The usual tip (a real thread's "← → to step" doesn't apply here).
    if (!this.phone) safe(() => this.tools?.setTip(this.hintText));
    this.thread = openSample({
      layer: this.layer,
      phone: this.phone,
      n,
      app: sb.app,
      place: (box, reserve) => this.placeAt(box, [pin.id], reserve),
      onClose: () => this.closeThread(),
    });
    this.ctx.emit('sandboxSampleOpened', { sample: n });
  }

  /**
   * Your feedback's box beside your pin, as the sample 🔥 and reply stand now. Opened at Send
   * (the focus stays with the "Sent" toast's pin), and again from a click on your pin.
   */
  private openYoursBox(focus: boolean): void {
    const y = this.yours;
    const sb = this.sandbox;
    if (!y || !sb) return;
    // Opened at Send without being asked for: a chunk that can't load just leaves it out (the
    // "Sent" toast stays as it is); a click on their pin then tries again.
    this.withSamples(
      (m) => this.openYoursNow(m.openYours, y, sb, focus),
      () => this.yours === y && this.sandbox === sb,
      !focus,
    );
  }

  private openYoursNow(openYours: SamplesChunk['openYours'], y: NonNullable<Session['yours']>, sb: { team: string; app: string }, focus: boolean): void {
    const id = y.serverId && !this.jobOf(y.localId) ? y.serverId : y.localId;
    this.navs++;
    this.closeCard();
    if (this.composer) this.closeComposer();
    this.closeDrawing();
    safe(() => this.thread?.close());
    this.thread = null;
    this.threadPin = id;
    this.pins?.select(id);
    this.stage?.querySelector<HTMLElement>('.pv-follow')?.setAttribute('hidden', '');
    // The usual tip (a real thread's "← → to step" doesn't apply here).
    if (!this.phone) safe(() => this.tools?.setTip(this.hintText));
    const box = openYours({
      layer: this.layer,
      phone: this.phone,
      comment: y.comment,
      team: sb.team,
      fire: y.fire,
      reply: y.reply,
      mine: y.mine,
      // Their report's own reactions, as its real thread gives them (the requests and the counts).
      onPick: (emoji, from) => safe(() => this.reactYours(emoji, from)),
      onChip: (emoji) => safe(() => this.reactYours(emoji, 'chip')),
      onPickerOpen: () => this.ctx.emit('emojiPickerOpened', { on: 'feedback' }),
      place: (el, reserve) => this.placeAt(el, [y.serverId, y.localId], reserve),
      onClose: () => this.closeThread(),
    });
    this.yoursBox = box;
    this.thread = {
      el: box.el,
      close: () => {
        if (this.yoursBox === box) this.yoursBox = null;
        box.close();
      },
      focus: () => box.focus(),
      place: () => box.place(),
    };
    if (y.reply) this.countReply();
    if (focus) box.focus();
  }

  /** The sample reply is on screen: counted once. */
  private countReply(): void {
    if (!this.yours || this.replyCounted) return;
    this.replyCounted = true;
    this.ctx.emit('sandboxSampleReplyShown');
  }

  /** Your first Send with the samples on: its box now, the 🔥 at 1 s and the reply at 2 s. */
  private startYours(localId: string, comment: string): void {
    const sb = this.sandbox;
    if (!sb) return;
    const y = { localId, serverId: null, comment, fire: false, reply: false, timers: [] as number[], mine: [] as Reaction[], pending: new Map<string, { want: boolean; from: ReactionFrom }>(), busy: new Set<string>() };
    this.yours = y;
    y.timers.push(
      window.setTimeout(guard('sheet', () => {
        if (this.yours !== y) return;
        y.fire = true;
        this.yoursBox?.fire();
      }), SAMPLE_FIRE_MS),
      window.setTimeout(guard('sheet', () => {
        if (this.yours !== y) return;
        y.reply = true;
        const box = this.yoursBox;
        if (!box) return;
        box.reply();
        // Screen readers hear it (the box doesn't take the focus from the "Sent" toast).
        this.announce(`${sb.team}: ${SAMPLES_TEXT.reply} ${SAMPLES_TEXT.callout}`);
        this.countReply();
      }), SAMPLE_REPLY_MS),
    );
    this.cleanups.push(() => this.stopYours(false));
    this.openYoursBox(false);
  }

  /**
   * A reaction they give their own report from its box (a chip, or a pick from its ☺), as its real
   * thread gives it: on screen at once, then the request (👍 too: a reaction); a refusal
   * puts the screen back. Before the report has its server ID (held for Undo, or on its way), it
   * waits and goes once the ID is in.
   */
  private reactYours(emoji: string, from: ReactionFrom): void {
    const y = this.yours;
    if (!y || y.busy.has(emoji)) return;
    const want = !reactedIn(y.mine, emoji);
    y.mine = withReaction(y.mine, emoji, want);
    this.yoursBox?.setMine(y.mine);
    if (!y.serverId) {
      const was = y.pending.get(emoji);
      y.pending.delete(emoji);
      // Given and taken back before it could go: nothing to send.
      if (was && was.want !== want) return;
      y.pending.set(emoji, { want, from });
      while (y.pending.size > MAX_PENDING) {
        const oldest = y.pending.keys().next().value;
        if (oldest === undefined) break;
        y.pending.delete(oldest);
      }
      return;
    }
    this.sendYours(y, y.serverId, emoji, want, from);
  }

  /**
   * Their report went in without a server ID this page can use (the server had it already): what
   * waited for one can't be sent, so the screen takes it back.
   */
  private dropYoursPending(): void {
    const y = this.yours;
    if (!y || y.serverId || !y.pending.size || this.jobOf(y.localId)) return;
    for (const [emoji, p] of y.pending) y.mine = withReaction(y.mine, emoji, !p.want);
    y.pending.clear();
    this.yoursBox?.setMine(y.mine);
  }

  /** What waited for the report's server ID goes now. */
  private flushYours(y: NonNullable<Session['yours']>): void {
    const id = y.serverId;
    if (!id) return;
    const all = [...y.pending.entries()];
    y.pending.clear();
    for (const [emoji, p] of all) this.sendYours(y, id, emoji, p.want, p.from);
  }

  private sendYours(y: NonNullable<Session['yours']>, id: string, emoji: string, want: boolean, from: ReactionFrom): void {
    y.busy.add(emoji);
    void api
      .react(this.ctx, id, emoji, want, from)
      .then((r) => {
        y.busy.delete(emoji);
        if (this.ended) return;
        if (!r.ok) {
          y.mine = withReaction(y.mine, emoji, !want);
          if (this.yours === y) this.yoursBox?.setMine(y.mine);
          return;
        }
        this.ctx.emit(want ? 'reactionAdded' : 'reactionRemoved', { emoji, on: 'feedback', from });
        // The hover card's kept copy of the report is stale.
        safe(() => this.preview.drop(id));
      })
      .catch(() => {
        y.busy.delete(emoji);
      });
  }

  /** The sample 🔥 and reply stop (Undo: forgotten, so the next Send gets them; the session's end). */
  private stopYours(forget: boolean): void {
    const y = this.yours;
    if (!y) return;
    for (const t of y.timers.splice(0)) clearTimeout(t);
    if (this.#yoursBoxOpen()) this.closeThread();
    if (forget) this.yours = null;
  }

  /** The pins feature is off for this visitor after all: only your pins, no Mine | All, no filters. */
  private pinsOff(): void {
    this.pinsOn = false;
    this.closeThread();
    safe(() => this.filtersPanel?.close());
    safe(() => this.tools?.dropPins());
    this.filterBtn = null;
  }

  private setScope(scope: 'mine' | 'all'): void {
    if (!this.filters || this.filters.scope === scope) return;
    this.filters = { ...this.filters, scope };
    saveFilters(storageKey(this.ctx.options.projectKey, this.ctx.apiBase), this.filters);
    this.filterBtn?.setCount(this.badge());
    this.ctx.emit('pinsScopeChanged', { scope, from: this.filtersFrom() });
    this.go(this.loadPins(), false, 'pins');
  }

  /** Where the filters were changed from, for the events: the bar (computers), or a phone's filter top right. */
  private filtersFrom(): 'bar' | 'top_right' {
    return this.phone ? 'top_right' : 'bar';
  }

  // The filters' chunk loads the first time (split.ts): the screen stays as it is until it's in, and
  // a click meanwhile opens nothing more. Closed, or on to something else (another pin, the
  // composer, drawing, My feedback) while it loaded: nothing to open. A chunk that can't load leaves
  // the screen as it was, with the note; the next click tries again.
  private showFilters(): void {
    const btn = this.filterBtn?.el;
    if (!btn || !this.filters || !this.filterDefaults || this.filtersPanel || this.filtersLoading) return;
    const navs = this.navs;
    const { composer, drawing, myFeedback } = this;
    this.filtersLoading = true;
    settle(
      'pins',
      loadFiltersPanel().then((m) => {
        this.filtersLoading = false;
        if (this.ended || this.navs !== navs || this.composer !== composer || this.drawing !== drawing || this.myFeedback !== myFeedback) return;
        if (this.filterBtn?.el !== btn || !btn.isConnected || this.filtersPanel) return;
        if (!m) {
          this.splitFailed(SPLIT_TEXT.failed);
          return;
        }
        this.openFiltersPanel(m.openFilters);
      }),
    );
  }

  private openFiltersPanel(openFilters: typeof OpenFilters): void {
    const btn = this.filterBtn?.el;
    const state = this.filters;
    const d = this.filterDefaults;
    if (!btn || !state || !d || this.filtersPanel) return;
    this.closeThread();
    const screen = this.screenName();
    this.filtersPanel = openFilters({
      anchor: btn,
      // Upward from the tools at the bottom (computers; a phone's filters are a sheet).
      above: () => this.tools?.rect() ?? null,
      layer: this.layer,
      phone: this.phone,
      state,
      defaults: d,
      versions: this.pinVersions,
      statuses: this.ctx.config.statuses,
      countFor: (draft, signal) => api.pins(this.ctx, toQuery(draft, screen), signal).then((r) => (r.ok ? r.value.pins.length : null)),
      onApply: (next) => {
        const scopeChanged = next.scope !== state.scope;
        this.filters = next;
        saveFilters(storageKey(this.ctx.options.projectKey, this.ctx.apiBase), next);
        this.filterBtn?.setCount(this.badge());
        if (scopeChanged) this.ctx.emit('pinsScopeChanged', { scope: next.scope, from: this.filtersFrom() });
        this.ctx.emit('pinsFiltersApplied', { count: this.badge(), from: this.filtersFrom() });
        this.go(this.loadPins(), false, 'pins');
      },
      onClose: () => {
        this.filtersPanel = null;
      },
    });
  }

  /**
   * A thread opens with `run` once its chunk is in (thread-split.ts): at once when
   * it already is, as before the split; else what's on screen stays as it is while it loads. The
   * latest request wins: a newer one, or anything opened or closed meanwhile (pintiv itself, another
   * pin or sample, the list, the composer, the drawing, the filters, a thread), drops it. A chunk
   * that can't load says so as a thread that can't load does, and leaves the pin or the list as it was.
   */
  private withThread(run: (open: OpenThread) => void): void {
    const ask = ++this.threadAsks;
    const now = threadLoaded();
    if (now) return run(now.openThread);
    const scene = this.threadScene();
    const peeks = this.#pointerPeeks;
    settle(
      'thread',
      loadThread().then((m) => {
        if (ask !== this.threadAsks || this.ended || this.threadScene().some((v, i) => v !== scene[i])) return;
        if (!m) return this.splitFailed(THREAD_TEXT.loadFailed);
        run(m.openThread);
        // Hover events that came while it loaded come after the thread opens when it opens at once.
        if (this.#pointerPeeks !== peeks) this.#rePeek();
      }),
    );
  }

  /**
   * After a thread that waited for its chunk opens, when hover events came while it loaded: the pin
   * still under the mouse peeks again, as when the thread opens at once. There, those events (a
   * browser's hover after the click) come after the thread took focus (whose focusout hides the
   * move tip), and show "Your pin · Drag to move" again; here they came before that focusout.
   */
  #rePeek(): void {
    const at = this.#pointerPeek;
    if (!at || !at.badge.isConnected || this.ended) return;
    try {
      if (!at.badge.matches(':hover')) return;
    } catch {
      return;
    }
    safe(() => this.#peek?.(at.pin, at.badge, 'pointer'));
  }

  /** What a thread waiting for its chunk opens over: when any of it changed, the person moved on. */
  private threadScene(): readonly unknown[] {
    return [this.navs, this.stage, this.thread, this.threadPin, this.composer, this.drawing, this.#drawTurns, this.filtersPanel, this.myFeedback];
  }

  /**
   * A pin's thread, beside the pin (a sheet on a phone); its chunk loads the first time (withThread).
   * `job`: a pin sent from this page whose server copy isn't in yet, shown from its own words.
   */
  private openPin(pin: Pin, stepped = false, job: SendJob | null = null): void {
    this.withThread((open) => this.openPinWith(open, pin, stepped, job));
  }

  /** A pin sent from this page, as its thread shows it before the server's copy is in. */
  private localThread(job: SendJob): Thread {
    const p = job.pin;
    return {
      id: p.id,
      author: 'you',
      comment: job.comment,
      statusId: null,
      type: null,
      version: p.version,
      createdAt: p.createdAt ?? new Date().toISOString(),
      upvotes: 0,
      upvoted: false,
      reactions: [],
      editedAt: null,
      replies: [],
      editable: true,
    };
  }

  private openPinWith(openThread: OpenThread, pin: Pin, stepped: boolean, job: SendJob | null = null): void {
    const { ctx } = this;
    this.navs++;
    const order = stepped ? this.stepOrder : null;
    this.closeCard();
    if (this.composer) this.closeComposer();
    this.closeDrawing();
    safe(() => this.thread?.close());
    this.threadPin = pin.id;
    // A step keeps the stepper's order; a pin opened another way starts it again from the screen.
    this.stepOrder = order;
    this.pins?.select(pin.id);
    this.stage?.querySelector<HTMLElement>('.pv-follow')?.setAttribute('hidden', '');
    const ids = this.stepIds();
    // The tip above the bar says where this pin is and how to step (computers: a phone has no arrow keys).
    if (!this.phone) safe(() => this.tools?.setTip(stepHint(ids.indexOf(pin.id) + 1, ids.length)));
    const who = this.who;
    this.thread = openThread({
      ctx,
      layer: this.layer,
      phone: this.phone,
      feedbackId: pin.id,
      preview: pin,
      // What's already known shows at once: a pin on its way, from its own words; else the hover
      // card's kept copy (none: it loads, with nothing to see meanwhile).
      initial: job ? this.localThread(job) : this.preview.cached(pin.id),
      load: (signal) => this.preview.request(pin.id, signal),
      ...(job ? { serverId: () => this.waitId(job), onDelete: () => this.deleteLocal(job) } : {}),
      place: (box) => {
        // A pin on its way: beside the server's copy once that's in its place.
        const pt = this.pins?.pinPoint(pin.id) ?? (job?.serverId ? this.pins?.pinPoint(job.serverId) : null);
        if (pt) positionBeside(box, pt, this.barH);
        else centerBox(box);
      },
      onStep: (dir) => safe(() => this.stepPin(dir)),
      canReply: this.canReply(),
      canArchive: this.canArchive(),
      onClose: () => this.closeThread(),
      // The hover card's kept copy of this thread is stale.
      onMutated: () => {
        this.preview.drop(pin.id);
        if (job?.serverId) this.preview.drop(job.serverId);
      },
      onDeleted: (id) => {
        this.closeThread();
        this.pinList = this.pinList.filter((p) => p.id !== pin.id && p.id !== id);
        // A pin sent from this page goes with it (its local copy, whether or not its server copy was listed yet).
        this.jobs = this.jobs.filter((j) => j !== job && j.serverId !== id && j.serverId !== pin.id);
        safe(() => this.drawPins());
        this.go(this.loadPins(), false, 'pins');
      },
      // Archived (for this person only): the pin leaves the page at once, with Undo on a toast. Its
      // thread may have closed already (or another pin's opened) while the request was on its way.
      // A pin sent from this page whose server copy isn't listed yet goes too (its local job).
      onArchived: (id) => {
        if (this.threadPin === pin.id || this.threadPin === id) this.closeThread();
        this.pinList = this.pinList.filter((p) => p.id !== pin.id && p.id !== id);
        this.jobs = this.jobs.filter((j) => j.serverId !== pin.id && j.serverId !== id && j !== job);
        safe(() => this.drawPins());
        this.go(this.loadPins(), false, 'pins');
        this.archivedNow(id, who);
      },
      onChange: (st) => {
        pin.upvotes = st.upvotes;
        pin.upvoted = st.upvoted;
        pin.replies = st.replies;
        // The hover card shows the feedback's reactions and upvotes as they are now.
        pin.reactions = st.reactions;
      },
      // On a phone the sheet and its reply field ride on the keyboard, the pin kept above them.
      ...(this.phone ? { onMount: (box: HTMLElement, parts: { scroll: HTMLElement }) => this.dockThread(box, parts.scroll, pin.id) } : {}),
    });
    // A step counts as pinsStepped only (as on iOS), not as another pinOpened.
    if (!stepped) ctx.emit('pinOpened');
  }

  /**
   * On a phone, a thread's sheet (its reply field at its foot) rides on the keyboard as the comment
   * field does: placed from the visual viewport, opaque down to the keyboard, short enough for the
   * pin to show above it. As the keyboard rises the last message (the one being answered) is kept in
   * view, and the page is scrolled so the pin is above the sheet, with room added after the page's
   * end while the thread is open when the pin is at the very end. What it returns undoes it all.
   */
  private dockThread(box: HTMLElement, list: HTMLElement, pinId: string | null): () => void {
    box.classList.add('pv-thdock');
    const spacer = pageSpacer({ scroller: () => this.scroller });
    const pinEl = (): HTMLElement | null =>
      pinId === null ? null : Array.from(this.stage?.querySelectorAll<HTMLElement>('[data-pin]') ?? []).find((b) => b.dataset.pin === pinId && !b.hidden && b.isConnected) ?? null;
    const dock = safe(() =>
      keyboardDock({
        el: box,
        pin: () => {
          const r = pinEl()?.getBoundingClientRect();
          return r && r.height > 0 ? { pin: { top: r.top, bottom: r.bottom }, outline: null } : null;
        },
        barBottom: () => this.barH,
        scrollBy: (dy, smooth) => this.scrollPinBy(spacer, dy, smooth),
        maxHeight: (p) => sheetMaxHeight(p, this.barH, document.documentElement.clientHeight || innerHeight),
        onRise: () => revealLast(list),
        keepOnGrow: true,
      }),
    );
    // The pin is brought above the sheet as it opens (once it's laid out).
    const first = requestAnimationFrame(() => safe(() => dock?.keepPin()));
    return () => {
      cancelAnimationFrame(first);
      safe(() => dock?.destroy());
      spacer.remove();
      box.classList.remove('pv-thdock');
    };
  }

  /**
   * ← → while a thread is open: the next or previous pin in screen order. The page scrolls so it
   * sits near the middle of the screen, and its thread opens.
   */
  private stepPin(dir: -1 | 1): void {
    safe(() => this.pins?.replace());
    const ids = this.stepIds();
    if (ids.length < 2 || !this.threadPin) return;
    this.stepOrder = ids;
    const i = ids.indexOf(this.threadPin);
    const id = i < 0 ? ids[dir > 0 ? 0 : ids.length - 1] : ids[(i + dir + ids.length) % ids.length];
    const next = this.pinList.find((p) => p.id === id);
    if (!next) return;
    this.ctx.emit('pinsStepped');
    this.goToPin(next, true);
  }

  /**
   * An edge marker (the nearest pin that way) or a step: the page scrolls so the pin sits near the
   * middle of the screen (smoothly, or at once with reduced motion) and the pin's thread opens
   * (nothing to capture again: the page is live). The open comment box's own marker scrolls back
   * to its pin.
   */
  private goToPin(pin: Pin, stepped = false): void {
    if (this.ended) return;
    this.navs++;
    if (pin.id === DRAFT_ID) {
      const d = this.dropState;
      safe(() => {
        if (d?.el?.isConnected) d.el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' as ScrollBehavior });
        else if (d) {
          const s = this.pageScroll();
          const top = d.scroll0.y + d.p0.y - (innerHeight + this.barH) / 2;
          if (this.scroller?.isConnected) this.scroller.scrollTo({ top: this.scroller.scrollTop + (top - s.y), behavior: 'instant' as ScrollBehavior });
          else scrollTo({ left: scrollX, top, behavior: 'instant' as ScrollBehavior });
        }
      });
      this.pins?.replace();
      this.composer?.querySelector<HTMLElement>('.pv-text')?.focus({ preventScroll: true });
      return;
    }
    const nav = this.navs;
    const was = { thread: this.thread, threadPin: this.threadPin, composer: this.composer, drawing: this.drawing };
    this.revealPin(pin, () => {
      // Pin mode closed, another pin was asked for meanwhile, or the person did something else
      // while the page scrolled (closed the thread, dropped a pin, started drawing): theirs wins.
      if (this.ended || this.navs !== nav) return;
      if (this.thread !== was.thread || this.threadPin !== was.threadPin || this.composer !== was.composer || this.drawing !== was.drawing) return;
      this.openPin(pin, stepped);
    });
  }

  /**
   * Scrolls so `pin` sits near the middle of the screen (as near as the page allows), then `then`.
   * Each scrolling box around the pin's element centers it in itself, then the page moves it to the
   * middle. On a computer the thread opens at once and follows the pin as it moves; on a phone it
   * opens once the scroll has settled (its sheet then keeps the pin above itself).
   */
  private revealPin(pin: Pin, then: () => void): void {
    const g = this.gestures;
    g?.cancelOwn();
    const plan = safe(() => this.centerPlanFor(pin));
    if (!plan || (plan.boxes.length === 0 && plan.pageTop === null)) {
      safe(() => this.pins?.replace());
      then();
      return;
    }
    const smooth = !reducedMotion();
    const behavior = (smooth ? 'smooth' : 'instant') as ScrollBehavior;
    const now = !this.phone || !smooth || !g;
    // pintiv's own scroll: not counted as the person's (pinModeScrolled).
    g?.own(now ? undefined : then);
    safe(() => {
      for (const m of plan.boxes) m.el.scrollTo({ left: m.left, top: m.top, behavior });
      if (plan.pageTop !== null) this.scrollPageTo(plan.pageTop, behavior);
    });
    safe(() => this.pins?.replace());
    if (now) then();
  }

  /** How each box and the page scroll to bring `pin` to the middle of the screen (pin-scroll.ts), or null. */
  private centerPlanFor(pin: Pin): ReturnType<typeof centerPlan<Element>> | null {
    this.pins?.replace();
    const placed = this.pins?.placements().find((q) => q.pin.id === pin.id) ?? null;
    // A pin kept at its screenshot's point doesn't move with the page: nothing to scroll.
    if (placed?.kind === 'byScreen') return null;
    const a = pin.anchor;
    const via = placed ? (placed.kind === 'above' || placed.kind === 'below' ? placed.via : placed.kind) : null;
    let el: Element | null = null;
    // Inside a scrolling box: its target (with every box around it), or the box it was dropped in.
    let own = false;
    if (a && via !== 'byScroll') el = resolveAnchorPath(a.target);
    if (!el && a?.scroll && a.scroll.container !== 'html') {
      el = resolveAnchorPath(a.scroll.container);
      own = !!el;
    }
    // On its element: the anchor's point there (a placement's x is kept on the screen, so a pin off
    // to a side of a carousel would read as nearer than it is).
    const off = a?.offset;
    const frac = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5);
    const r0 = el && !own ? el.getBoundingClientRect() : null;
    let pt = r0 && r0.width > 0 && r0.height > 0 ? { x: r0.left + frac(off?.x) * r0.width, y: r0.top + frac(off?.y) * r0.height } : placed ? { x: placed.x, y: placed.y + this.barH } : null;
    if (!pt) {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      pt = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    const root = document.scrollingElement ?? document.documentElement;
    const main = this.scroller?.isConnected && this.scroller !== root ? this.scroller : null;
    const boxes = el ? scrollBoxes(el, own, main) : [];
    const page = main
      ? { scroll: { x: main.scrollLeft, y: main.scrollTop }, max: { x: main.scrollWidth - main.clientWidth, y: main.scrollHeight - main.clientHeight } }
      : { scroll: { x: scrollX, y: scrollY }, max: { x: root.scrollWidth - root.clientWidth, y: root.scrollHeight - (root.clientHeight || innerHeight) } };
    return centerPlan(pt, boxes, page, { x: innerWidth / 2, y: (this.barH + innerHeight) / 2 });
  }

  /** Scrolls the page (its main panel in a shell, else the window) to `top`. */
  private scrollPageTo(top: number, behavior: ScrollBehavior): void {
    const root = document.scrollingElement ?? document.documentElement;
    const s = this.scroller;
    if (s?.isConnected && s !== root) s.scrollTo({ top, left: s.scrollLeft, behavior });
    else window.scrollTo({ top, left: scrollX, behavior });
  }

  /**
   * The hint (the tip above the bar, and the prompt by the button) hides while a finger is down or
   * the person scrolls (`away`), and comes back once the page has settled. The tip comes back with
   * its words as they are then (a faded first tip stays gone).
   */
  private hintAway(away: boolean): void {
    if (this.ended) return;
    safe(() => {
      const tip = this.tools?.tip;
      if (tip) tip.style.visibility = away ? 'hidden' : '';
    });
    safe(() => this.promptBack?.(!away));
  }

  /**
   * Follows the scrolls under pin mode (pin-scroll.ts): wheel, trackpad, fingers, keys and the
   * scroll events of the page and of every element in it, all heard passively (never cancelled).
   * A scroll hides the hint; once it has settled (the finger up, any fling over) the pins are
   * placed again, the hint comes back, and a scroll of the person's counts once
   * (`pinModeScrolled`, with its axis). pintiv's own scrolls (the stepper, the edge markers) don't count.
   */
  private watchScrolls(): void {
    const g = new ScrollGestures({
      // The person's scroll hides the hint; pintiv's own (a step) keeps the tip, which says which
      // pin is open. A scroll the page makes by itself moves the button from the prompt: the
      // prompt hides until it settles (the tip, at the bar, stays).
      onStart: (user, own) => {
        if (user) this.hintAway(true);
        else if (!own) safe(() => this.promptBack?.(false));
      },
      onSettle: (axis: Axis, user: boolean) => {
        if (this.ended) return;
        safe(() => this.pins?.replace());
        this.hintAway(false);
        if (!user) return;
        // The stepper counts what's there now.
        this.stepOrder = null;
        this.ctx.emit('pinModeScrolled', { axis });
      },
    });
    this.gestures = g;
    this.cleanups.push(() => {
      g.destroy();
      if (this.gestures === g) this.gestures = null;
    });
    const posOf = (t: EventTarget | null): Point | null =>
      t === document || t === window ? { x: scrollX, y: scrollY } : t instanceof Element ? { x: t.scrollLeft, y: t.scrollTop } : null;
    safe(() => {
      g.note(document, { x: scrollX, y: scrollY });
      const s = this.scroller;
      if (s?.isConnected) g.note(s, { x: s.scrollLeft, y: s.scrollTop });
    });
    const opts = { capture: true, passive: true };
    // Scroll doesn't bubble: the capture phase hears scrolling elements too (pintiv's own, in its
    // shadow root, never reach the window).
    this.listen(window, 'scroll', (e) => g.scroll(e.target, safe(() => posOf(e.target)) ?? null), opts, 'pins');
    this.listen(window, 'wheel', (e) => {
      const w = e as WheelEvent;
      g.wheel(w.deltaX, w.deltaY);
    }, opts, 'pins');
    this.listen(window, 'keydown', (e) => {
      // Keys typed in a field (the page's, or pintiv's) don't scroll.
      const t = e.composedPath()[0];
      if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement || t instanceof HTMLSelectElement || (t instanceof HTMLElement && t.isContentEditable)) return;
      const k = (e as KeyboardEvent).key;
      const axis = k === 'ArrowLeft' || k === 'ArrowRight' ? 'x' : SCROLL_KEYS.has(k) ? 'y' : null;
      if (axis) g.key(axis);
    }, opts, 'pins');
    // Fingers by their touches (a touch the browser takes for a scroll ends its pointer events at
    // once, while the finger stays down; touchmove isn't needed, the scrolls themselves say which
    // way); the mouse by its pointer (a press on a scrollbar).
    const touches = (e: Event, fn: (t: Touch) => void): void => {
      const list = (e as TouchEvent).changedTouches;
      for (let i = 0; list && i < list.length && i < 10; i++) {
        const t = list[i];
        if (t) fn(t);
      }
    };
    const fingers = (e: Event): number[] => {
      const list = (e as TouchEvent).touches;
      const ids: number[] = [];
      for (let i = 0; list && i < list.length && i < 10; i++) {
        const t = list[i];
        if (t) ids.push(t.identifier);
      }
      return ids;
    };
    // A touch's end goes to the element it began on: one the page removes meanwhile (a list that
    // recycles its rows) is out of the window's reach, so its end is heard there too, once.
    const ends = new Map<EventTarget, () => void>();
    const hearEnd = (t: EventTarget | null): void => {
      if (!t || t === window || t === document || ends.has(t) || ends.size >= 10) return;
      const end = guard('pins', (e: Event): void => {
        off();
        if (!e.composedPath().includes(window)) lifted(e);
      });
      const off = (): void => {
        t.removeEventListener('touchend', end, true);
        t.removeEventListener('touchcancel', end, true);
        ends.delete(t);
      };
      t.addEventListener('touchend', end, { capture: true, passive: true });
      t.addEventListener('touchcancel', end, { capture: true, passive: true });
      ends.set(t, off);
    };
    this.cleanups.push(() => {
      for (const off of [...ends.values()]) off();
    });
    this.listen(window, 'touchstart', (e) => {
      touches(e, (t) => g.down(t.identifier, 'touch', t.clientX, t.clientY));
      g.sync(fingers(e));
      safe(() => hearEnd(e.composedPath()[0] ?? null));
      // The hint hides while a finger is down (a tap or a drag: it's not known yet).
      this.hintAway(true);
    }, opts, 'pins');
    const lifted = (e: Event): void => {
      touches(e, (t) => g.up(t.identifier, 'touch'));
      g.sync(fingers(e));
      // A finger that didn't scroll (a tap drops the pin first, and ends the hint): it comes back.
      if (!g.fingerDown && !g.scrolling) setTimeout(guard('pins', () => !g.scrolling && !g.fingerDown && this.hintAway(false)), 0);
    };
    this.listen(window, 'touchend', lifted, opts, 'pins');
    this.listen(window, 'touchcancel', lifted, opts, 'pins');
    this.listen(window, 'pointerdown', (e) => {
      const p = e as PointerEvent;
      if (p.pointerType === 'mouse') g.down(p.pointerId, 'mouse', p.clientX, p.clientY);
    }, opts, 'pins');
    const mouseUp = (e: Event): void => {
      const p = e as PointerEvent;
      if (p.pointerType === 'mouse') g.up(p.pointerId, 'mouse');
    };
    this.listen(window, 'pointerup', mouseUp, opts, 'pins');
    this.listen(window, 'pointercancel', mouseUp, opts, 'pins');
  }

  /**
   * A tool from the bar. A drawing tool: the drawing surface over the page (a drag draws; on
   * release with no field open, the field opens beside the drawing). It stays picked for the next
   * mark. Comment: back to plain comments (a click drops a pin, a drag selects an area).
   */
  private pickTool(t: PinTool, via: 'bar' | 'field' = 'bar'): void {
    const stage = this.stage;
    if (!stage || this.ended) return;
    // Hide (the screenshot review's Hide part) works whenever screenshots are taken, drawing on or off.
    const next: PinTool = t === 'hide' ? (this.shots ? 'hide' : 'comment') : t !== 'comment' && this.canDraw ? t : 'comment';
    const changed = next !== this.tool;
    this.tool = next;
    safe(() => this.tools?.setTool(next));
    if (changed && via === 'bar') this.ctx.emit('pinModeToolPicked', { tool: next });
    if (next === 'comment') {
      this.closeDrawing();
      this.bringBack();
      return;
    }
    this.drawModel.tool = next;
    // On a phone the comment dock (and its scrim) covers the page: it steps aside for the next mark.
    if (this.phone && this.composer && this.aside.length === 0) {
      this.aside = [this.composer, this.layer.querySelector<HTMLElement>('[data-pintiv=composer-scrim]')].filter((e): e is HTMLElement => !!e);
      for (const e of this.aside) e.hidden = true;
    }
    // Open, or on its way (another drawing tool picked meanwhile is the model's tool when it opens).
    if (this.drawing || this.#drawWaiting) return;
    // The surface is its own chunk (split.ts): once loaded it opens at once; the first time, the
    // page stays as it is until it's in.
    const chunk = drawingLoaded();
    if (chunk) {
      this.openSurface(chunk.openDrawing, stage);
      return;
    }
    const turn = (this.#drawWaiting = ++this.#drawTurns);
    settle(
      'draw',
      loadDrawing().then((m) => {
        // Comment, a thread or the end of pin mode came meanwhile: nothing to open.
        if (this.#drawWaiting !== turn) return;
        this.#drawWaiting = 0;
        if (this.ended || this.stage !== stage || this.drawing || this.tool === 'comment') return;
        if (!m) {
          // Couldn't load (offline, blocked): back to Comment, as when the surface closes.
          this.bringBack();
          this.drawingClosed();
          this.splitFailed(SPLIT_TEXT.failed);
          return;
        }
        this.openSurface(m.openDrawing, stage);
      }),
    );
  }

  /** The drawing surface over the page, for the picked drawing tool (its chunk loaded). */
  private openSurface(openDrawing: typeof DrawingChunk.openDrawing, stage: HTMLElement): void {
    this.closeThread();
    safe(() => this.filtersPanel?.close());
    // A new drawing's marks are kept at the page's scroll now.
    if (this.drawModel.marks.length === 0) {
      this.scroller = pageScroller(document, this.ctx.host) ?? this.scroller;
      this.drawRef = this.pageScroll();
      this.follow();
    }
    this.composerDraw?.set(true);
    // The wheel over the drawing surface (it takes the pointer, so a drag draws): passed on to the
    // page's scroller under the pointer. Non-passive, and only while drawing: it has to cancel the
    // wheel's own scroll (which would move the document under a shell's main panel) to move that
    // scroller instead.
    const wheel = guard('draw', (e: Event): void => this.onDrawWheel(e as WheelEvent));
    stage.addEventListener('wheel', wheel, { passive: false });
    const handle = openDrawing({
      stage,
      layer: this.layer,
      model: this.drawModel,
      emit: (event, props) => this.ctx.emit(event, props),
      // Marks stay where they're drawn on the page: points are kept at drawRef's scroll.
      offset: () => {
        const s = this.pageScroll();
        return { x: s.x - this.drawRef.x, y: s.y - this.drawRef.y };
      },
      onMark: (_m, start) => this.onMark(start),
      onUndo: () => this.syncUndo(),
      onClose: () => {
        stage.removeEventListener('wheel', wheel);
        if (this.drawing === handle) this.drawing = null;
        this.drawingClosed();
      },
    });
    this.drawing = handle;
  }

  /** The drawing went (or never opened): the bar back on Comment, the field's Draw switch off when no marks. */
  private drawingClosed(): void {
    if (this.tool !== 'comment') {
      this.tool = 'comment';
      safe(() => this.tools?.setTool('comment'));
    }
    this.composerDraw?.set(this.drawModel.marks.length > 0);
  }

  /** The drawing surface goes (its marks stay); one still waiting for its chunk won't open. */
  private closeDrawing(): void {
    if (this.#drawWaiting) {
      this.#drawWaiting = 0;
      this.drawingClosed();
    }
    safe(() => this.drawing?.close());
  }

  /**
   * A mark was drawn. With no field open, the field opens beside it with the cursor in it: its
   * pin where the drag began (the drawing is sent with it). With the field open, the drawing grows
   * and the cursor goes back to the field.
   */
  private onMark(start: Point): void {
    this.syncUndo();
    this.fadeTip();
    if (this.ended || !this.stage) return;
    if (this.composer) {
      this.bringBack();
      this.composerDraw?.set(true);
      this.composer.querySelector<HTMLElement>('.pv-text')?.focus({ preventScroll: true });
      return;
    }
    this.ctx.emit('pinPlaced');
    this.drop(start, null, false);
  }

  /** A phone's comment dock that stepped aside for a mark comes back. */
  private bringBack(): void {
    for (const e of this.aside.splice(0)) e.hidden = false;
  }

  /** Undo in the bar: the last mark goes. */
  private undoMark(): void {
    let done = false;
    if (this.drawing) done = this.drawing.undo();
    else if (this.drawModel.undo()) {
      done = true;
      const stage = this.stage;
      if (stage) safe(() => drawOverlay(stage, this.drawModel));
      this.ctx.emit('drawUndone');
    }
    if (done) this.announce('Mark removed');
    this.syncUndo();
  }

  /** The bar's Undo and the field's Draw switch follow the drawing. */
  private syncUndo(): void {
    const n = this.drawModel.marks.length;
    safe(() => this.tools?.setUndo(n > 0));
    if (this.composer) this.composerDraw?.set(n > 0 || this.drawing !== null);
  }

  /** The field's Draw switch (and the review's Draw): the last drawing tool, or back to Comment. */
  private toggleDrawing(): void {
    if (this.drawing || this.#drawWaiting) {
      this.pickTool('comment', 'field');
      return;
    }
    this.pickTool(this.drawModel.tool, 'field');
  }

  /**
   * "↓ N below" (and "↑ N above") keep clear of the tools: on a computer, moved to the side of the
   * page away from the button; on a phone, above the bar.
   */
  private placeMarkers(): void {
    const box = this.stage?.querySelector<HTMLElement>('[data-pintiv=pins]');
    const bar = this.tools?.rect();
    if (!box || !bar) return;
    // Its width (about 120 px; measured once it shows).
    const half = Math.max(120, box.querySelector<HTMLElement>('.pv-mk-b')?.offsetWidth ?? 0) / 2;
    let at = innerWidth / 2;
    // Its distance from the bottom: null keeps the stylesheet's (16 px).
    let bottom: number | null = null;
    if (this.phone) {
      // Right above the bar (the tip moves up above it while it shows: TOOLS_CSS).
      bottom = innerHeight - bar.top + 12;
    } else {
      const left = this.ctx.options.position?.corner === 'bottom-left';
      // The design's place at 1440 px: its middle 304 px from the bar's edge, kept on the page.
      const x = left ? Math.min(innerWidth - 64, bar.right + 304) : Math.max(64, bar.left - 304);
      const under = left ? innerWidth / 2 > bar.left - 80 : innerWidth / 2 < bar.right + 80;
      at = under || (left ? x > innerWidth / 2 : x < innerWidth / 2) ? x : innerWidth / 2;
      box.style.setProperty('--pv-mk-left', at === innerWidth / 2 ? '50%' : `${Math.round(at)}px`);
      // A narrow window with no room beside the bar: the marker (about 120 px wide) goes above it instead.
      const overlaps = at + half + 8 > bar.left && at - half - 8 < bar.right;
      if (overlaps) bottom = innerHeight - bar.top + 12;
    }
    // A toast or the saved pill below it: the marker sits 8 px above, never on top.
    bottom = markerBottom(at, half, bottom, this.bottomNotes().map((el) => el.getBoundingClientRect()), innerHeight);
    if (bottom === null) box.style.removeProperty('--pv-mk-bottom');
    else box.style.setProperty('--pv-mk-bottom', `${Math.round(bottom)}px`);
  }

  /** The toasts and pills at the bottom that the "↓ N below" marker keeps clear of. */
  private bottomNotes(): HTMLElement[] {
    const pill = this.ctx.root.querySelector<HTMLElement>('.pv-opill');
    return [this.sentToast?.el, this.#moveToast?.el, this.#splitNote?.el, this.archToast?.el, pill]
      .filter((e): e is HTMLElement => !!e?.isConnected && !e.hidden);
  }

  /**
   * A press on the page: a click drops a pin where it lands; a mouse drag selects an area. A
   * touch drops its pin on its click (a tap): a drag scrolls the page, and never clicks.
   */
  private onPointerDown(e: PointerEvent): void {
    const stage = this.stage;
    // While the drawing's chunk loads (a drawing tool picked), a press drops no pin either.
    if (!stage || e.button !== 0 || this.drawing || this.#drawWaiting) return;
    this.gesture?.();
    this.gesture = null;
    this.tapPending = null;
    // A click beside an open thread closes it (a new pin takes the next click). Your feedback's
    // sample box (opened by pintiv at Send, nothing typed in it) gives way to the new pin at once:
    // drop() closes it, as with a live key, where no box is open after Send.
    if (this.thread && !this.#yoursBoxOpen()) {
      this.closeThread();
      return;
    }
    const barH = this.barH;
    if (e.clientY < barH) return;
    if (e.pointerType === 'touch') {
      const id = e.pointerId;
      this.tapPending = (u) => {
        if (this.ended || this.drawing || this.#drawWaiting || !this.stage || u.pointerId !== id) return;
        // Moved further than a tap: not one (a browser that didn't take it for a scroll).
        if (Math.hypot(u.clientX - e.clientX, u.clientY - e.clientY) > TAP_SLOP) return;
        if (this.composer) this.closeComposer();
        if (u.clientY < barH) return;
        this.swallowUntil = Date.now() + SWALLOW_MS;
        this.ctx.emit('pinPlaced');
        this.drop({ x: u.clientX, y: u.clientY }, null);
      };
      return;
    }
    if (this.composer) this.closeComposer();
    const start = { x: e.clientX, y: e.clientY };
    const id = e.pointerId;
    let box: HTMLElement | null = null;
    let end = start;
    const move = guard('pins', (ev: Event): void => {
      const p = ev as PointerEvent;
      if (p.pointerId !== id) return;
      end = { x: clamp(p.clientX, 0, stage.clientWidth), y: clamp(p.clientY, barH, barH + stage.clientHeight) };
      if (!box && Math.hypot(end.x - start.x, end.y - start.y) < DRAG_MIN) return;
      if (!box) {
        box = h('div', { class: 'pv-box' });
        stage.append(box);
        this.marks.push(box);
      }
      placeBox(box, { x: start.x, y: start.y - barH }, { x: end.x, y: end.y - barH });
    });
    const off = (): void => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointercancel', cancel, true);
      if (this.gestureUp === up) this.gestureUp = null;
      if (this.gesture === off) this.gesture = null;
    };
    const up = (ev: PointerEvent): void => {
      if (ev.pointerId !== id) {
        // Another pointer's release: this press goes on.
        this.gestureUp = up;
        return;
      }
      off();
      if (this.ended) return;
      if (box) {
        const tl = { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) };
        const br = { x: Math.max(start.x, end.x), y: Math.max(start.y, end.y) };
        this.ctx.emit('areaSelected');
        this.drop(tl, [tl, br]);
      } else {
        this.ctx.emit('pinPlaced');
        this.drop(start, null);
      }
    };
    const cancel = guard('pins', (ev: Event): void => {
      if ((ev as PointerEvent).pointerId !== id) return;
      off();
      if (box) {
        box.remove();
        this.marks = this.marks.filter((m) => m !== box);
      }
    });
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointercancel', cancel, true);
    this.gestureUp = up;
    this.gesture = off;
  }

  /**
   * Keyboard pin placement (the arrows and Space scroll the page until it starts): Enter shows
   * a cursor in the middle, the arrows move it (Shift: faster), Enter or Space drops the pin there,
   * Esc puts the cursor away.
   */
  private onStageKey(e: KeyboardEvent): void {
    const stage = this.stage;
    if (!stage || e.target !== stage || e.isComposing || this.#drawWaiting) return;
    if (!this.cursor) {
      if (e.key === 'Enter' && !this.composer) {
        e.preventDefault();
        this.cursor = { x: stage.clientWidth / 2, y: stage.clientHeight / 2 };
        this.cursorEl = h('div', { class: 'pv-cursor', 'data-pintiv': 'cursor' });
        stage.append(this.cursorEl);
        this.cursorEl.style.left = `${this.cursor.x}px`;
        this.cursorEl.style.top = `${this.cursor.y}px`;
      }
      return;
    }
    const step = e.shiftKey ? 40 : 10;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
    };
    const mv = moves[e.key];
    if (mv) {
      e.preventDefault();
      const c = this.cursor;
      this.cursor = { x: clamp(c.x + mv[0], 0, stage.clientWidth - 1), y: clamp(c.y + mv[1], 0, stage.clientHeight - 1) };
      if (this.cursorEl) {
        this.cursorEl.style.left = `${this.cursor.x}px`;
        this.cursorEl.style.top = `${this.cursor.y}px`;
      }
    } else if (e.key === 'Escape') {
      // The cursor goes; pin mode stays.
      e.preventDefault();
      e.stopPropagation();
      this.cursorEl?.remove();
      this.cursorEl = null;
      this.cursor = null;
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const c = this.cursor;
      this.cursorEl?.remove();
      this.cursorEl = null;
      this.cursor = null;
      if (this.composer) this.closeComposer();
      this.ctx.emit('pinPlaced');
      this.drop({ x: c.x, y: c.y + this.barH }, null);
    }
  }

  /**
   * A pin at `p` (viewport CSS px: the live page's), with its box when dragged. Its pin, the
   * element's outline and the box follow the page as it scrolls.
   */
  private drop(p: Point, box: [Point, Point] | null, outlined = true): void {
    const stage = this.stage;
    if (!stage) return;
    // The first click: the tip fades, and the hint goes for good.
    this.fadeTip();
    safe(() => this.promptHide?.());
    // A sample's box (or your feedback's) gives way to the new pin's field, however it was dropped.
    if (isSampleId(this.threadPin) || this.#yoursBoxOpen()) this.closeThread();
    // A new pin while a send is held: the held one goes now; its toast makes way for the new comment.
    safe(() => this.commitHeld());
    safe(() => this.closeSentToast());
    const pin = droppedPin();
    pin.style.left = `${p.x}px`;
    pin.style.top = `${p.y - this.barH}px`;
    stage.append(pin);
    this.marks.push(pin);
    // The element under the pin, on the live page as it is now.
    const el = elementAt(p.x + (box ? 1 : 0), p.y + (box ? 1 : 0), this.ctx.host);
    let outline: HTMLElement | null = null;
    let fx = 0.5;
    let fy = 0.5;
    if (el) {
      const r = el.getBoundingClientRect();
      fx = r.width > 0 ? (p.x - r.left) / r.width : 0.5;
      fy = r.height > 0 ? (p.y - r.top) / r.height : 0.5;
    }
    // A drawing's pin has no outline: the field opens beside the drawing, not the element.
    if (el && outlined) {
      const r = el.getBoundingClientRect();
      outline = h('div', { class: 'pv-outline' });
      Object.assign(outline.style, { left: `${r.left - 4}px`, top: `${r.top - this.barH - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
      stage.append(outline);
      this.marks.push(outline);
    }
    const boxEl = box ? (this.marks.find((m) => m.classList.contains('pv-box')) ?? null) : null;
    this.showComposer(p, box, el, { fx, fy, pinEl: pin, outlineEl: outline, boxEl, drawn: !outlined });
  }

  // The comment field: one line beside the pin (a bottom sheet on phones). It replaces the old
  // comment box: the screenshot is a chip that opens its review, "Sent with it" is under ⋯ and the
  // hint is in the bar. As before, the viewport is captured now (the drop's screenshot, and the
  // version sent should the full page not be), and the field follows its pin as the page scrolls.
  // `resume`: Undo reopens a held send's field with its text and images.
  private showComposer(
    p: Point,
    box: [Point, Point] | null,
    el: Element | null,
    parts: { fx: number; fy: number; pinEl: HTMLElement; outlineEl: HTMLElement | null; boxEl: HTMLElement | null; drawn?: boolean },
    resume: Held | null = null,
  ): void {
    const { ctx, phone } = this;
    // Moving the pin (before Send) points it at another element: these follow it (redrop below).
    let anchor: WebAnchor | null = resume ? resume.snap.anchor : el ? safe(() => pageAnchor(buildAnchor(el, p.x, p.y), this.pageTop)) : null;
    let pinnedTo = resume ? resume.snap.pinnedTo : el ? safe(() => describeElement(el)) : null;
    // For the toast's screen-reader text only (shown in pintiv's UI, never sent).
    let named = resume ? resume.named : el ? safe(() => nameForPeople(el)) : null;
    const gen = resume ? resume.snap.gen : ++this.capGen;
    // The page as the pin was dropped: the full page is mapped at this scroll after Send.
    const at: DropAt = resume
      ? resume.snap.at
      : { layout: layoutFingerprint(document, ctx.host), flags: safe(() => dropRegionAt(document, ctx.host, p.x, p.y)) ?? null };
    // What's stored is on the page's own viewport (below the bar), as without pintiv. A
    // resumed send (Undo) already holds its point and box there: not moved again.
    const pageTop = this.pageTop;
    let own = resume ? resume.snap.p : this.toPage(p);
    const ownBox: [Point, Point] | null = resume ? resume.snap.box : box ? [this.toPage(box[0]), this.toPage(box[1])] : null;
    const vw = resume ? resume.snap.vw : innerWidth;
    const vh = resume ? resume.snap.vh : innerHeight - pageTop;
    // The project's excluded screens are looked at again for each drop (the page is live: a
    // single-page app may have moved to another screen since pin mode opened).
    const shots = resume ? resume.shots : this.shots && !ctx.config.excludedScreenIds.includes(this.screenName());
    const capP = resume ? resume.snap.capP : shots ? this.dropCapture(at) : Promise.resolve(null);
    const drop: DropState = resume
      ? { ...resume.drop, pinEl: parts.pinEl, outlineEl: parts.outlineEl, boxEl: parts.boxEl, sent: false }
      : { el, fx: parts.fx, fy: parts.fy, p0: p, box0: box, scroll0: this.pageScroll(), pinEl: parts.pinEl, outlineEl: parts.outlineEl, boxEl: parts.boxEl, capP, sent: false, drawn: parts.drawn === true };
    this.dropState = drop;
    let cap: Capture | null = null;
    let removed = resume ? resume.snap.removed : false;
    let updates: boolean | null = resume ? resume.snap.updates : null;
    const ua = resume ? resume.snap.ua : parseUserAgent(navigator.userAgent, navigator.maxTouchPoints);
    const errorsOn = ctx.pageErrors() !== null;
    let pop: Popover | null = null;
    const closePop = (): void => {
      const pp = pop;
      pop = null;
      safe(() => pp?.close());
    };
    let tray: ImageTray | null = null;
    // Images still being prepared: Send waits for them (they'd be left out).
    const preparing = (): number => safe(() => tray?.pending() ?? 0) ?? 0;
    const fieldOpts = { phone, hasImages: () => (tray?.count() ?? 0) > 0, busy: () => preparing() > 0, onMore: () => openMore() };
    const f = fieldParts(fieldOpts);
    const { text, send, err } = f;
    const box_ = f.el;
    // While the browser is offline, the note above Send says what Send will do.
    const offNote = offlineNote();
    box_.insertBefore(offNote, box_.querySelector('.pv-frow'));
    syncOfflineNote(offNote, browserOffline());
    this.offNote = offNote;
    const showErr = (msg: string): void => {
      err.textContent = msg;
      err.hidden = false;
      place();
    };
    // Attached images, up to 3: the picker, a paste or a drop on the field. Nothing uploads before Send.
    tray = safe(() =>
      imageTray({
        emit: (event, props) => ctx.emit(event as PintivEvent, props),
        onChange: (n) => {
          imagesChip.label(FIELD_TEXT.images(n));
          imagesChip.el.setAttribute('aria-label', SHOT_TEXT.imagesLabel(n));
          imagesChip.set(n > 0);
          f.refresh();
          place();
        },
        note: (t) => showErr(t),
        // The last image removed from the keyboard: focus back to the text, not lost.
        onEmpty: () => text.focus({ preventScroll: true }),
      }),
    );
    if (tray) f.trayBox.append(tray.el);
    // "Powered by pintiv" stays where the comment is written, unless the project turned it off.
    if (ctx.config.poweredBy) box_.append(h('div', { class: 'pv-fpowered' }, powered(referralUrlOf(ctx.config.branding))));
    // The field's switches: Screenshot (always on: its review), Images, Draw, Updates.
    const shotChip = chip({
      icon: CHIP_ICONS.shot,
      text: shots ? FIELD_TEXT.screenshot : FIELD_TEXT.noScreenshot,
      label: shots ? FIELD_TEXT.screenshotLabel : FIELD_TEXT.noScreenshot,
      on: shots && !removed,
      data: 'chip-screenshot',
      onClick: () => openReview(),
    });
    if (!shots) shotChip.el.disabled = true;
    const renderShot = (): void => {
      shotChip.set(shots && !removed);
      shotChip.label(shots && !removed ? FIELD_TEXT.screenshot : FIELD_TEXT.removedShot);
      // Removed: activating it adds it back, and its name says so.
      shotChip.el.setAttribute('aria-label', !shots ? FIELD_TEXT.noScreenshot : removed ? SHOT_TEXT.removedLabel : FIELD_TEXT.screenshotLabel);
    };
    const imagesChip = chip({ icon: CHIP_ICONS.images, text: FIELD_TEXT.images(0), label: FIELD_TEXT.imagesLabel, data: 'chip-images', onClick: () => tray?.openPicker() });
    const drawChip = this.canDraw
      ? chip({ icon: CHIP_ICONS.draw, text: FIELD_TEXT.draw, label: FIELD_TEXT.drawLabel, toggle: true, on: this.drawModel.marks.length > 0, data: 'chip-draw', onClick: () => this.toggleDrawing() })
      : null;
    // Updates: only someone identified can get them by email (anonymous visitors get none). When
    // the site's own identity covers them (the config's `updates`, for this person), they start on
    // and go to that email: clicking the switch while on says where (the popover), and the popover
    // turns them off for this feedback; the switch turns them back on. No sign-in either way.
    // Who is covered is asked again on each click and when identify() changes the person (the
    // newest config, the token now): never someone else's email.
    const identified = tokenOf(safe(() => ctx.headers())) !== null;
    const coverNow = (): { email: string } | null =>
      safe(() => appUpdates(ctx.latest?.() ?? ctx.config, tokenOf(ctx.headers()))) ?? null;
    let covered = coverNow();
    if (identified && updates === null) updates = true;
    let updatesPop: Popover | null = null;
    const renderUpdates = (): void => {
      if (!updatesChip) return;
      const on = updates === true;
      updatesChip.set(on);
      updatesChip.label(covered && on ? UPDATES_TEXT.onCovered : FIELD_TEXT.updates, covered ? UPDATES_TEXT.coveredLabel : FIELD_TEXT.updatesLabel);
      updatesChip.el.dataset.covered = String(covered !== null);
      // A popup only while a click opens one (covered and on).
      if (covered && on) {
        updatesChip.el.setAttribute('aria-haspopup', 'true');
        updatesChip.el.setAttribute('aria-expanded', String(updatesPop !== null));
      } else {
        updatesChip.el.removeAttribute('aria-haspopup');
        updatesChip.el.removeAttribute('aria-expanded');
      }
    };
    const setUpdates = (on: boolean): void => {
      updates = on;
      renderUpdates();
      ctx.emit('updatesToggled', { on, via: covered ? 'app' : 'pintiv' });
      if (covered) this.announce(on ? UPDATES_TEXT.on : UPDATES_TEXT.off);
    };
    const openUpdates = (): void => {
      const c = covered;
      if (!c || !updatesChip) return;
      closePop();
      const p = updatesPopover({
        anchor: updatesChip.el,
        layer: this.layer,
        email: c.email,
        site: siteName(),
        phone,
        onTurnOff: () => {
          setUpdates(false);
          if (!phone) updatesChip.el.focus({ preventScroll: true });
        },
        onClose: () => {
          if (pop === p) pop = null;
          if (updatesPop === p) updatesPop = null;
        },
      });
      pop = p;
      updatesPop = p;
      // On a phone the field keeps the focus (and the keyboard): the popover's words are said.
      if (phone) this.announce(p.el.getAttribute('aria-label') ?? '');
      ctx.emit('updatesPopoverShown');
    };
    /** The person may have changed (identify()), or a newer config come: covered again, or not. */
    const recover = (): void => {
      const now = coverNow();
      if (now?.email === covered?.email) return;
      if (updatesPop) closePop();
      covered = now;
      renderUpdates();
    };
    const updatesChip = identified
      ? chip({ icon: CHIP_ICONS.updates, text: FIELD_TEXT.updates, label: FIELD_TEXT.updatesLabel, toggle: true, on: updates === true, data: 'chip-updates', onClick: () => {
          recover();
          if (covered && updates === true) {
            // On: the popover says where they go (a second click closes it).
            if (updatesPop) closePop();
            else openUpdates();
            return;
          }
          setUpdates(!(updates ?? true));
        } })
      : null;
    renderUpdates();
    this.composerIdentity = recover;
    const dirty = (this.composerBusy = () => !!(text.value.trim() || tray?.count() || preparing()));
    f.switches.append(...[shotChip.el, tray ? imagesChip.el : null, drawChip?.el ?? null, updatesChip?.el ?? null].filter((e): e is HTMLButtonElement => e !== null));
    // "↵ to send" at the row's end (computers: a phone's keyboard has its own Send).
    if (!phone) f.switches.append(f.enterHint);
    this.composerDraw = drawChip;
    renderShot();
    capP.then(guard('sheet', (c: Capture | null) => {
      cap = c;
      if (this.composer !== box_) return;
      // The capture failed (or the page moved first): no screenshot to review.
      if (!c && shots) {
        shotChip.el.disabled = true;
        shotChip.set(false);
        shotChip.label(FIELD_TEXT.noScreenshot);
        shotChip.el.setAttribute('aria-label', FIELD_TEXT.noScreenshot);
      }
    }), () => undefined);
    const sentWith = [
      safe(() => new URL(location.href).pathname) ?? '/',
      ua.browser,
      ua.os,
      `${innerWidth}×${innerHeight}`,
      errorsOn && countErrors(ctx.pageErrors()?.length ?? 0),
    ].filter((s): s is string => typeof s === 'string' && s.length > 0);
    const openMore = (): void => {
      if (pop) {
        closePop();
        return;
      }
      pop = sentWithPopover({ anchor: f.more, layer: this.layer, items: sentWith, onClose: () => void (pop = null) });
    };
    // The screenshot review (Hide, Draw), Remove at the bottom, and Remove asks first.
    const openReview = (): void => {
      closePop();
      if (!shots) return;
      if (removed) {
        // "Screenshot removed. Add it back": it's back, and that's said.
        removed = false;
        renderShot();
        this.announce(SHOT_TEXT.addedBack);
        return;
      }
      ctx.emit('screenshotReviewed');
      pop = shotReview({
        layer: this.layer,
        anchor: box_,
        thumb: cap ? thumbnail(cap, 308) : null,
        onHide: () => this.hidePart(),
        onDraw: this.canDraw ? () => this.toggleDrawing() : null,
        onRemove: () => askRemove(),
        onClose: () => {
          pop = null;
          shotChip.el.focus({ preventScroll: true });
        },
      });
    };
    const askRemove = (): void => {
      ctx.emit('screenshotRemoveAsked');
      pop = removeConfirm({
        layer: this.layer,
        anchor: phone ? null : box_.getBoundingClientRect(),
        onChoose: (c) => {
          pop = null;
          if (c === 'remove') {
            removed = true;
            ctx.emit('screenshotRemoved');
            renderShot();
            text.focus({ preventScroll: true });
          } else {
            ctx.emit('screenshotRemoveCancelled', { via: c === 'hide_part' ? 'hide_part' : 'keep' });
            if (c === 'hide_part') this.hidePart();
            else shotChip.el.focus({ preventScroll: true });
          }
        },
      });
    };
    // Similar feedback: one line with its upvote, once there's a match (from 12 characters).
    const similar = safe(() => createSimilar({ ctx, screen: () => this.screenName(), container: f.similarBox, onResize: () => place() }));
    if (similar && similar.el.parentElement !== f.similarBox) f.similarBox.append(similar.el);
    let asking: HTMLElement | null = null;
    const onInput = (): void => {
      similar?.input(text.value);
      // The field grows with the text to 4 lines, then scrolls; the box stays on screen.
      growField(text);
      f.refresh();
      err.hidden = true;
      place();
    };
    text.addEventListener('input', () => safe(onInput));
    // Send takes what's needed (the comment, the drop, the marks, the screenshot, the images)
    // and the field closes at once. Nothing uploads for UNDO_MS (Undo sends nothing).
    const submit = (): void => {
      const comment = text.value.trim();
      if (!comment || this.composer !== box_ || preparing() > 0) return;
      ctx.emit('sendTapped');
      const entries = ctx.pageErrors();
      drop.sent = true;
      // The marks as they sat on the page's viewport when the pin was dropped (they're kept at
      // drawRef's scroll, in stage coordinates: the stage is barH below the window's top, the
      // page's viewport pageTop below it; the same, so nothing moves).
      const toOwn = this.barH - pageTop;
      const all = this.drawModel.shifted(this.drawRef.x - drop.scroll0.x, this.drawRef.y - drop.scroll0.y + toOwn);
      // A hide drawn while the page sat elsewhere may be over fixed content (a header, a shell's
      // sidebar) that didn't move: it's burned where it was drawn on screen too, never only where
      // the page's content went (privacy: a hide that misses leaks what it covered).
      for (const m of this.drawModel.marks) {
        if (m.tool !== 'hide') continue;
        const a = m.points[0];
        const b = m.points[m.points.length - 1];
        const d = m.drawnAt ?? { x: 0, y: 0 };
        if (!a || !b || (d.x === drop.scroll0.x - this.drawRef.x && d.y === drop.scroll0.y - this.drawRef.y)) continue;
        all.addHide({ x: Math.min(a.x, b.x) - d.x, y: Math.min(a.y, b.y) - d.y + toOwn, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });
      }
      // The marks the drop's viewport shows (one drawn away from it would be clamped to its edge).
      const marks = all.within(vw, vh);
      // Each mark's region (a fixed header, the main panel), read now while the page is where it
      // was dropped (scrolled since: the pin's region stands for them).
      const now = this.pageScroll();
      if (now.x === drop.scroll0.x && now.y === drop.scroll0.y) {
        at.regions = safe(() => markRegions(marks, ctx.host, pageTop)) ?? [];
      }
      const images = tray?.images() ?? [];
      const snap: SendSnap = {
        comment,
        p: own,
        box: ownBox,
        anchor,
        pinnedTo,
        capP,
        removed,
        gen,
        marks,
        at,
        vw,
        vh,
        // The same name the pins and similar feedback ask for: setScreen's, else the path.
        screenId: resume ? resume.snap.screenId : this.screenName(),
        page: resume ? resume.snap.page : pageUrl(location.href, ctx.options.keepQuery),
        window: resume ? resume.snap.window : { w: innerWidth, h: innerHeight, dpr: devicePixelRatio || 1 },
        errors: entries ? capErrors(entries, Date.now()) : null,
        ua,
        images: images.map((i) => i.blob),
        updates,
        drew: this.drawModel.marks.length > 0,
        text: text.value,
      };
      // The tray's thumbnails go with the held send (Undo brings them back): not revoked here.
      tray?.clear(false);
      this.hold(snap, { ...drop }, named, images, shots);
    };
    send.addEventListener('click', () => safe(submit));
    // Esc with text asks first (Discard / Keep editing); an empty field just closes.
    const ask = (): void => {
      if (asking) return;
      const discard = h('button', { type: 'button', class: 'pv-cremove', 'data-pintiv': 'discard' }, 'Discard');
      const keep = h('button', { type: 'button', class: 'pv-ckeep', 'data-pintiv': 'keep-editing' }, 'Keep editing');
      asking = h('div', { class: 'pv-fask', role: 'alertdialog', 'aria-label': 'Discard your comment?' }, h('span', {}, 'Discard your comment?'), discard, keep);
      const stopAsking = (): void => {
        asking?.remove();
        asking = null;
        place();
        text.focus({ preventScroll: true });
      };
      discard.addEventListener('click', () => safe(() => this.closeComposer()));
      keep.addEventListener('click', () => safe(stopAsking));
      asking.addEventListener('keydown', guard('sheet', (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        // A second Esc: discard, as the first one asked.
        safe(() => this.closeComposer());
      }));
      box_.insertBefore(asking, f.similarBox);
      place();
      keep.focus({ preventScroll: true });
    };
    // Safari sends the Enter that commits a composition after compositionend: skip that one too.
    let composing = false;
    text.addEventListener('compositionstart', guard('sheet', () => void (composing = true)));
    text.addEventListener('compositionend', guard('sheet', () => void setTimeout(guard('sheet', () => (composing = false)), 0)));
    text.addEventListener('keydown', guard('sheet', (e: KeyboardEvent) => {
      if (isSendKey(e, composing)) {
        e.preventDefault();
        safe(submit);
      }
    }));
    // Esc anywhere in the field (the text, ⋯, Send, a switch, an image's ✕): an open ⋯ popover
    // closes first (focus back on ⋯); else with text or images it asks first; else it bubbles to
    // the session, which closes the field.
    box_.addEventListener('keydown', guard('sheet', (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229) return;
      safe(() => {
        if (pop) {
          e.preventDefault();
          e.stopPropagation();
          const wasMore = pop.el.dataset.pintiv === 'sent-with';
          closePop();
          if (wasMore) f.more.focus({ preventScroll: true });
          return;
        }
        if (text.value.trim() || (tray?.count() ?? 0) > 0 || preparing() > 0) {
          e.preventDefault();
          e.stopPropagation();
          ask();
        }
      });
    }));
    const unwire = tray ? safe(() => wireDropAndPaste(box_, tray)) : null;
    // On a phone the page stays undimmed behind the dock, and a tap outside the field while the
    // keyboard is up only puts the keyboard away (the dock drops to the bottom, a tap on the field
    // brings it back); a tap outside with the keyboard away closes the box. A drag on it doesn't
    // scroll: the pin stays on what it points at while it waits (swipe the field down or send it
    // first). The tap that dropped the pin had its click taken before the box opened.
    const scrim = phone ? h('div', { class: 'pv-scrim', 'data-pintiv': 'composer-scrim' }) : null;
    if (scrim) {
      scrim.style.touchAction = 'none';
      scrim.style.overscrollBehavior = 'none';
    }
    // Whether the field had the focus as the tap began (a press outside it may take the focus first).
    let typing = false;
    const focusedText = (): boolean => (box_.getRootNode() as Document | ShadowRoot).activeElement === text;
    scrim?.addEventListener('pointerdown', () => void (typing = safe(focusedText) === true));
    scrim?.addEventListener('click', () => safe(() => {
      if (this.composer !== box_) return;
      const was = typing || focusedText();
      typing = false;
      if (was) text.blur();
      else this.closeComposer();
    }));
    if (scrim) this.layer.append(scrim);
    this.layer.append(box_);
    this.composer = box_;
    const untrap = trapFocus(box_);
    // On a phone the dock rides on the keyboard (dock.ts), and the pin is kept in view above it, with
    // room added after the page's end while the field is open when the pin is at the very end.
    let dock: KeyboardDock | null = null;
    const spacer: PageSpacer | null = phone ? pageSpacer({ scroller: () => this.scroller }) : null;
    this.composerCleanup = () => {
      untrap();
      closePop();
      if (this.composerIdentity === recover) this.composerIdentity = null;
      if (this.composerBusy === dirty) this.composerBusy = null;
      dock?.destroy();
      dock = null;
      spacer?.remove();
      scrim?.remove();
      similar?.destroy();
      unwire?.();
      // Left unsent (Esc, a new pin): the thumbnails' object URLs go.
      tray?.destroy();
      this.composerDraw = null;
    };
    const place = (): void => {
      if (this.composer !== box_) return;
      if (phone) {
        dock?.place();
        return;
      }
      const pt = this.dropPoint(drop);
      const r = drop.el?.isConnected && drop.outlineEl ? drop.el.getBoundingClientRect() : null;
      positionComposer(box_, pt, r, this.barH, drop.drawn === true);
      // The Updates popover follows its switch (the field follows its pin as the page scrolls).
      if (updatesPop) updatesPop.place?.();
    };
    this.placeComposer = place;
    // The pin moves before Send (computers): dragged, it carries the field and the element's outline;
    // let go, it points at the element under it, as if dropped there. The screenshot is the drop's.
    this.#redrop = phone
      ? null
      : (q: Point, live: boolean): void => {
          if (this.composer !== box_) return;
          const now = this.pageScroll();
          const sx = now.x - drop.scroll0.x;
          const sy = now.y - drop.scroll0.y;
          const at0 = { x: q.x + sx, y: q.y + sy };
          const under = elementAt(q.x, q.y, ctx.host);
          const r = under?.getBoundingClientRect() ?? null;
          drop.el = live ? null : under;
          drop.fx = r && r.width > 0 ? (q.x - r.left) / r.width : 0.5;
          drop.fy = r && r.height > 0 ? (q.y - r.top) / r.height : 0.5;
          drop.p0 = at0;
          drop.pinEl.style.left = `${q.x}px`;
          drop.pinEl.style.top = `${q.y - this.barH}px`;
          // A drop on no element had no outline: one is made for the element it's dragged onto.
          if (!drop.outlineEl && !drop.drawn && r && this.stage) {
            drop.outlineEl = h('div', { class: 'pv-outline' });
            this.stage.append(drop.outlineEl);
            this.marks.push(drop.outlineEl);
          }
          const o = drop.outlineEl;
          if (o) {
            o.style.display = r ? '' : 'none';
            if (r) Object.assign(o.style, { left: `${r.left - 4}px`, top: `${r.top - this.barH - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
          }
          place();
          if (live) return;
          // Let go: as dropped here (at the drop's scroll, which the screenshot shows).
          anchor = under ? (safe(() => scrollAtDrop(pageAnchor(buildAnchor(under, q.x, q.y), this.pageTop), sx, sy)) ?? null) : null;
          pinnedTo = under ? (safe(() => describeElement(under)) ?? null) : null;
          named = under ? (safe(() => nameForPeople(under)) ?? null) : null;
          own = this.toPage(at0);
          if (sx === 0 && sy === 0) at.flags = safe(() => dropRegionAt(document, ctx.host, q.x, q.y)) ?? null;
          safe(() => this.pins?.setDraft(draftPin(anchor, own, vw, vh)));
          ctx.emit('pinMoved', { when: 'before_send', by: 'drag' });
        };
    if (!phone) safe(() => this.#wireNewPin(drop.pinEl, text));
    if (phone) {
      // The pin is brought into view only once the drop's capture is taken: a scroll before it would
      // throw the screenshot away (dropCapture drops one taken after the page moved).
      let captured = false;
      const settled = (): void => {
        captured = true;
        if (this.composer === box_) safe(() => dock?.keepPin());
      };
      capP.then(settled, settled);
      dock = safe(() =>
        keyboardDock({
          el: box_,
          pin: () => {
            if (!captured || !drop.pinEl.isConnected) return null;
            const r = drop.pinEl.getBoundingClientRect();
            const o = (drop.outlineEl ?? drop.boxEl)?.getBoundingClientRect() ?? null;
            return { pin: { top: r.top, bottom: r.bottom }, outline: o ? { top: o.top, bottom: o.bottom } : null };
          },
          barBottom: () => this.barH,
          // Only ever after the drop's capture (pin() is null before it): the room never shows in it.
          scrollBy: (dy, smooth) => this.scrollPinBy(spacer, dy, smooth),
          // "Sent with it" (⋯) stays beside ⋯ as the dock moves with the keyboard.
          onPlace: () => pop?.place?.(),
        }),
      );
    }
    // The edge markers count the box's pin while it's scrolled out of view (computers: a phone's
    // box is a sheet that never leaves the screen, and its scrim covers the markers).
    if (!phone) safe(() => this.pins?.setDraft(draftPin(anchor, own, vw, vh)));
    if (resume) {
      text.value = resume.snap.text;
      if (resume.images.length) tray?.restore(resume.images);
      safe(onInput);
    }
    f.refresh();
    place();
    text.focus({ preventScroll: true });
    this.stage?.querySelector<HTMLElement>('.pv-follow')?.setAttribute('hidden', '');
    ctx.emit('composerShown');
    ctx.emit('commentFieldOpened');
  }

  /**
   * The open comment box's pin, before Send: "Drag to move your pin" on hover; a press that moves
   * drags it (the field and the outline follow), and let go it's dropped there (redrop). Esc puts
   * it back as dropped.
   */
  #wireNewPin(pinEl: HTMLElement, text: HTMLElement): void {
    pinEl.dataset.move = '';
    const on = (type: 'pointerenter' | 'pointerleave' | 'pointerdown', fn: (e: PointerEvent) => void): void => pinEl.addEventListener(type, guard('pins', fn));
    on('pointerenter', (e) => void (e.pointerType === 'mouse' && !this.#dragging && this.#moveTip?.show(pinEl.getBoundingClientRect(), PIN_MOVE_TEXT.tipNew)));
    on('pointerleave', () => this.#moveTip?.hide());
    on('pointerdown', (e) => {
      const d = this.dropState;
      if (e.button || this.drawing || !d) return;
      e.stopPropagation();
      e.preventDefault();
      const saved = { p0: d.p0, el: d.el, fx: d.fx, fy: d.fy };
      this.#dragFrom(
        e,
        pinEl,
        parseFloat(pinEl.style.left) || 0,
        (parseFloat(pinEl.style.top) || 0) + this.barH,
        (q) => this.#redrop?.(q, true),
        (q) => {
          this.#redrop?.(q, false);
          text.focus({ preventScroll: true });
        },
        () => {
          if (this.dropState !== d) return;
          Object.assign(d, saved);
          if (d.outlineEl) d.outlineEl.style.display = d.el ? '' : 'none';
          this.follow();
        },
      );
    });
  }

  /** The Hide part of the screenshot review: the drawing, on its Hide tool. */
  private hidePart(): void {
    this.pickTool('hide', 'field');
  }

  /** Esc or a new pin: the comment is dropped and pin mode goes on. */
  private closeComposer(): void {
    this.aside = [];
    this.composerCleanup?.();
    this.composerCleanup = null;
    this.composer?.remove();
    this.composer = null;
    this.placeComposer = null;
    this.#redrop = null;
    safe(() => this.#moveDrag?.());
    safe(() => this.#moveTip?.hide());
    this.releaseDrop();
    safe(() => this.pins?.setDraft(null));
    for (const m of this.marks.splice(0)) m.remove();
    safe(() => this.tools?.setTip(this.hintText));
    this.stage?.focus({ preventScroll: true });
  }

  /**
   * What a capture starting now hides (App settings › Privacy › Hide in screenshots): read from the
   * newest config, not the one this open started with, so a change in the dashboard applies from
   * the SDK's next config refresh, with no reload. Absent, unknown or unreadable: `standard`.
   */
  private hiding(): ScreenshotHiding {
    const { ctx } = this;
    return safe(() => screenshotHiding((ctx.latest?.() ?? ctx.config).screenshotHiding)) ?? 'standard';
  }

  /**
   * The drop's viewport capture, at the drop's scroll: one at a time (each clones the whole page),
   * and thrown away when the page scrolled before it was taken (the pin, the box and the marks are
   * where the page was as the pin was dropped).
   */
  private dropCapture(at: DropAt): Promise<Capture | null> {
    const { ctx } = this;
    const run = async (): Promise<Capture | null> => {
      if (this.ended) return null;
      const scrolled = (): boolean => !sameScroll(at.layout, layoutFingerprint(document, ctx.host));
      if (scrolled()) return null;
      const cap = await captureViewport({ exclude: ctx.host, mask: ctx.options.mask, hiding: this.hiding(), top: this.pageTop });
      if (cap && (this.ended || scrolled())) {
        freeCanvas(cap.canvas);
        return null;
      }
      return cap;
    };
    const p = this.capChain.then(run, run).catch(() => null);
    this.capChain = p;
    return p;
  }

  /** The open drop is let go: its capture is freed unless a Send took it. */
  private releaseDrop(): void {
    const d = this.dropState;
    this.dropState = null;
    if (d && !d.sent) d.capP.then((c) => c && freeCanvas(c.canvas), () => undefined);
  }

  /**
   * The field closes at once and the pin stays as yours (numbered here until the server's
   * number is in); pin mode goes on, with Done in the bar. The send is held for UNDO_MS: it's
   * kept in the outbox at once (a page unload doesn't lose it) but nothing is rendered or uploaded
   * meanwhile, so Undo sends nothing (and takes it out again) and reopens the field. A second Send, a
   * new pin, Done or leaving the page sends the held one at once.
   */
  private hold(s: SendSnap, drop: DropState, named: string | null, images: PreparedImage[], shots: boolean): void {
    this.commitHeld();
    const { ctx, stage } = this;
    this.closeComposer();
    // The held send has its marks (s.marks): the page's drawing starts clean for the next pin, and
    // a copy is kept for Undo. The tool stays picked for the next mark.
    const drawn = this.drawModel.shifted(0, 0);
    const drawRef = { ...this.drawRef };
    this.drawModel.clear();
    if (stage) safe(() => drawOverlay(stage, this.drawModel));
    this.syncUndo();
    const key = idempotencyKey();
    const top = Math.max(0, ...this.pinList.map((p) => p.number), ...this.jobs.map((j) => j.pin.number));
    const vw = s.vw || innerWidth || 1;
    const vh = s.vh || innerHeight || 1;
    const job: SendJob = {
      key,
      pin: {
        id: `local:${key}`,
        number: top + 1,
        x: clamp(s.p.x / vw, 0, 1),
        y: clamp(s.p.y / vh, 0, 1),
        statusId: null,
        type: null,
        version: ctx.options.appVersion,
        upvotes: 0,
        replies: 0,
        mine: true,
        upvoted: false,
        preview: Array.from(s.comment).slice(0, 140).join(''),
        anchor: s.anchor,
        createdAt: new Date().toISOString(),
        teamReplies: 0,
        viewport: null,
        editedAt: null,
        reactions: [],
      },
      state: 'sending',
      refused: null,
      serverId: null,
      item: null,
      fallback: null,
      // The identity and the install as Send is clicked: a reset() later never changes whose it is.
      headers: safe(() => ({ ...ctx.headers() })) ?? {},
      epoch: outbox().epoch(),
      offlineAtSend: browserOffline(),
      at: (this.lastSendAt = Math.max(Date.now(), this.lastSendAt + 1)),
      comment: s.comment,
    };
    this.jobs.push(job);
    safe(() => this.drawPins());
    let decide: (go: boolean) => void = () => undefined;
    const gate = new Promise<boolean>((r) => (decide = r));
    const held: Held = { snap: s, job, drop, named, images, shots, timer: 0, decide, drawn, drawRef, scroller: this.scroller };
    held.timer = window.setTimeout(() => safe(() => this.commitHeld()), UNDO_MS);
    this.held = held;
    // Prepared and kept in the outbox now (the outbox's unsent store covers the hold); sent on commit only.
    this.go(this.runJob(job, s, gate));
    this.showSent(named);
    // Focus goes back to the pin (the field's own, now yours).
    this.focusPin(job.pin.id);
    // With the samples on, the first Send gets the sample 🔥 and reply (on screen only; the
    // report itself goes as any other).
    if (this.samples.length && !this.yours) safe(() => this.startYours(job.pin.id, s.comment));
  }

  /** Says `text` through the session's live region (screen readers). */
  private announce(text: string): void {
    const live = this.live;
    if (!live) return;
    live.textContent = '';
    live.textContent = text;
  }

  /** Focus on a pin's badge (without its hover preview), else on the stage. */
  private focusPin(id: string): void {
    const b = this.pins?.badge(id);
    if (b?.isConnected && !b.hidden) {
      this.quietFocus = true;
      try {
        b.focus({ preventScroll: true });
      } finally {
        this.quietFocus = false;
      }
    } else this.stage?.focus({ preventScroll: true });
  }

  /**
   * The held send goes: its job (kept since Send) renders and uploads. The page's drawing is the
   * next pin's now (cleared at Send): never touched here.
   */
  private commitHeld(): void {
    const held = this.held;
    if (!held) return;
    this.held = null;
    clearTimeout(held.timer);
    // The toast closing with the focus on it (Undo, ✕): the focus goes to the sent pin, not the page.
    const hadFocus = !this.ended && this.toastHasFocus();
    // The toast goes with the hold: the upload runs out of sight (nothing changes when pintiv answers).
    this.closeSentToast();
    const { ctx } = this;
    const s = held.snap;
    // The thumbnails' object URLs: the blobs go on in the send.
    for (const i of held.images) safe(() => revokeImage(i));
    if (held.shots && !s.removed) this.shotsSent++;
    ctx.emit('commentSent', {
      charsBucket: charsBucket(Array.from(s.comment).length),
      screenshot: !held.shots ? 'none' : s.removed ? 'removed' : 'kept',
      imagesCount: s.images.length,
      drew: s.drew,
      updates: s.updates === true,
    });
    held.decide(true);
    if (hadFocus) this.focusPin(held.job.pin.id);
  }

  /** Whether the focus is in the "Sent" toast. */
  private toastHasFocus(): boolean {
    const el = this.sentToast?.el;
    if (!el?.isConnected) return false;
    const root = el.getRootNode() as Document | ShadowRoot;
    const a = root.activeElement;
    return !!a && el.contains(a);
  }

  /**
   * Undo: the held marks are the page's drawing again. Nothing drawn since: as they were, with
   * their scroller and scroll; else they're put back before the new ones, moved to where the new
   * ones are kept (their scroller may have changed meanwhile). Within the drawing's caps (MAX_MARKS
   * marks, MAX_HIDES hidden areas): the held ones first.
   */
  private restoreMarks(held: Held): void {
    const back = held.drawn.marks;
    if (!back.length) return;
    // The model's own list (marks is read-only to callers that draw; Undo puts its own back).
    const list = this.drawModel.marks as DrawMark[];
    let all: DrawMark[];
    if (list.length === 0) {
      this.scroller = held.scroller;
      this.drawRef = { ...held.drawRef };
      all = [...back];
    } else {
      // A held point p shows at p + held.drawRef - (its scroller's scroll now); kept at drawRef's.
      const was = scrollOf(held.scroller);
      const now = this.pageScroll();
      const dx = held.drawRef.x - was.x - this.drawRef.x + now.x;
      const dy = held.drawRef.y - was.y - this.drawRef.y + now.y;
      all = [
        ...back.map((m) => ({
          ...m,
          points: m.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
          ...(m.drawnAt ? { drawnAt: { x: m.drawnAt.x + dx, y: m.drawnAt.y + dy } } : dx || dy ? { drawnAt: { x: dx, y: dy } } : {}),
        })),
        ...list,
      ];
    }
    let marks = 0;
    let hides = 0;
    const kept = all.filter((m) => (m.tool === 'hide' ? ++hides <= MAX_HIDES : ++marks <= MAX_MARKS));
    list.splice(0, list.length, ...kept);
    const stage = this.stage;
    if (stage) safe(() => drawOverlay(stage, this.drawModel));
  }

  /**
   * Undo: nothing was sent; the field reopens at its pin with the text and the images. `deleted`:
   * Delete from its thread during the hold, the same as Undo but the pin and its comment go (no
   * field, no marks back).
   */
  private undo(deleted = false): void {
    const held = this.held;
    if (!held || this.ended) return;
    this.held = null;
    clearTimeout(held.timer);
    held.job.over = true;
    // Its thread (opened in the hold) goes with it.
    if (this.threadPin === held.job.pin.id) this.closeThread();
    if (deleted) {
      // Undo's own click closes its toast; Delete's doesn't.
      safe(() => this.sentToast?.close());
      this.sentNote = null;
    }
    this.sentToast = null;
    clearTimeout(this.noteTimer);
    // Nothing is sent: its job takes it out of the outbox and lets its lease go.
    held.decide(false);
    this.jobs = this.jobs.filter((j) => j !== held.job);
    // Nothing was sent: no sample 🔥 or reply for it (the next Send gets them).
    if (this.yours?.localId === held.job.pin.id) safe(() => this.stopYours(true));
    if (this.yoursLeft?.localId === held.job.pin.id) this.yoursLeft = null;
    safe(() => this.drawPins());
    this.ctx.emit('commentUndone');
    if (deleted) {
      // Nothing reopens: the drop's capture and the images' previews are freed here.
      held.snap.capP.then((c) => c && freeCanvas(c.canvas), () => undefined);
      for (const i of held.images) safe(() => revokeImage(i));
      this.pins?.schedule();
      return;
    }
    const stage = this.stage;
    if (!stage) return;
    // The held send's marks are the page's drawing again (with any drawn since).
    safe(() => this.restoreMarks(held));
    this.syncUndo();
    // The pin and its element's outline again, where its element is now (the page may have moved).
    const d = held.drop;
    const p = this.dropPoint(d);
    const pin = droppedPin();
    pin.style.left = `${p.x}px`;
    pin.style.top = `${p.y - this.barH}px`;
    stage.append(pin);
    this.marks.push(pin);
    let outline: HTMLElement | null = null;
    // A drawing's pin has none (its field opens beside the drawing).
    if (d.el?.isConnected && !d.drawn) {
      outline = h('div', { class: 'pv-outline' });
      stage.append(outline);
      this.marks.push(outline);
    }
    this.showComposer(p, held.snap.box, d.el, { fx: d.fx, fy: d.fy, pinEl: pin, outlineEl: outline, boxEl: null }, held);
    this.follow();
  }

  /**
   * The dark toast says "Sent" with Undo while the send is held, above the tools (where the tip
   * was): online drawn as the design (no ✕); offline, the saved line with Undo and ✕. The upload and
   * its retries then run out of sight. Done stays the pintiv button's.
   */
  private showSent(named: string | null = null): void {
    this.closeSentToast();
    const offline = browserOffline();
    this.sentToast = safe(() =>
      sentToast({
        layer: this.layer,
        online: !offline,
        ...(offline ? {} : { flow: true }),
        onUndo: () => this.undo(),
        // ✕: Undo is gone, so the held send goes now; focus back on that pin.
        onDismiss: () => {
          this.sentToast = null;
          const id = this.held?.job.pin.id ?? null;
          safe(() => this.commitHeld());
          if (id) this.focusPin(id);
          else this.stage?.focus({ preventScroll: true });
        },
      }),
    );
    this.sentNote = this.sentToast?.el ?? null;
    if (this.live) {
      this.live.textContent = '';
      const on = named ? SEND_TEXT.noteOn(named) : null;
      this.live.textContent = offline ? (on ? `${OFFLINE_TEXT.saved} ${on}` : OFFLINE_TEXT.saved) : on ? `${SEND_TEXT.note}: ${on}` : SEND_TEXT.note;
    }
    // The tip gives way to the toast (it sits where the toast does).
    safe(() => this.fadeTip(true));
    this.pins?.schedule();
    this.noteTimer = window.setTimeout(guard('sheet', () => this.closeSentToast()), SENT_NOTE_MS);
  }

  /** The send toast goes (Undo, its time, a new pin, the end), whoever's it was. */
  private closeSentToast(): void {
    clearTimeout(this.noteTimer);
    this.sentToast?.close();
    this.sentToast = null;
    if (this.sentNote) {
      this.sentNote = null;
      this.pins?.schedule();
    }
  }

  /** The first tip goes after the first click (at once with `now`: the Sent toast takes its place). */
  private fadeTip(now = false): void {
    this.hintText = '';
    if (!now) this.tools?.fadeTip();
    else if (!this.thread) this.tools?.setTip('');
  }

  /** Runs `fn` after the full renders and encodes before it: at most one at a time. */
  private heavy<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
    const p = this.heavyChain.then(fn, fn).catch(() => fallback);
    this.heavyChain = p;
    return p;
  }

  /**
   * The render after Send, one per drop (the page is live, so each send's page is its own). It
   * starts after a painted frame (the box has closed and the note shows), one render at a time.
   */
  private fullFor(gen: number, hiding: ScreenshotHiding | undefined): FullEntry | null {
    if (this.ended) return null;
    if (this.fullCache?.gen === gen && this.fullCache.hiding === hiding) return this.fullCache;
    this.dropFull();
    const { ctx } = this;
    const full = this.heavy(async (): Promise<FullCapture | null> => {
      await paintedFrame();
      if (this.ended) return null;
      return captureFullPage({ exclude: ctx.host, mask: ctx.options.mask, hiding, top: this.pageTop });
    }, null);
    const entry: FullEntry = { gen, hiding, full, users: 0, dropped: false };
    this.fullCache = entry;
    return entry;
  }

  /** Lets the shared full render go (a new capture, the end): freed once no send uses it. */
  private dropFull(): void {
    clearTimeout(this.fullIdle);
    const e = this.fullCache;
    this.fullCache = null;
    if (!e) return;
    e.dropped = true;
    if (e.users === 0) freeFull(e);
  }

  /** A send is done with the full render: freed when let go, else after FULL_IDLE_MS unused. */
  private doneWithFull(e: FullEntry): void {
    e.users = Math.max(0, e.users - 1);
    if (e.users > 0) return;
    if (e.dropped) {
      freeFull(e);
      return;
    }
    clearTimeout(this.fullIdle);
    this.fullIdle = window.setTimeout(guard('upload', () => {
      if (this.fullCache === e && e.users === 0) this.dropFull();
    }), FULL_IDLE_MS);
  }

  /** The meta for a send, with the shot (or none). */
  private metaFor(s: SendSnap, shot: (ShotMeta & { anchor: WebAnchor | null }) | null, marks: AnnotationMark[]): Record<string, unknown> {
    const { ctx } = this;
    return buildMeta({
      comment: s.comment,
      screenId: s.screenId,
      sdkVersion: ctx.sdkVersion,
      locale: navigator.language || 'en',
      ua: s.ua,
      page: s.page,
      window: s.window,
      pinnedTo: s.pinnedTo,
      errors: s.errors,
      appVersion: ctx.options.appVersion,
      keepQuery: ctx.options.keepQuery,
      marks: shot ? marks : [],
      shot,
      updates: s.updates,
    });
  }

  /**
   * The background part of a Send. At Send (the hold): the viewport version, kept in the outbox at
   * once under this page's lease, so leaving the page covers it. Then `go` (the hold's outcome):
   * undone, it's taken out of the outbox and nothing is sent; else the full page when it
   * renders: under a NEW key, the viewport version removed first, and only while this page still
   * holds the viewport version's lease (else another tab or page is sending that one). Any hide
   * stroke: no full page, the viewport version with the hides burned in. Then the send, with the
   * headers taken as Send was clicked (in memory only: what's kept is whose it is, never the
   * token). reset() meanwhile: nothing more is kept or sent.
   */
  private async runJob(job: SendJob, s: SendSnap, go: Promise<boolean> = Promise.resolve(true)): Promise<void> {
    const { ctx } = this;
    const ob = outbox();
    const max = ctx.config.maxUploadBytes;
    // This page sends it: no other tab's page load may meanwhile.
    ob.lease(job.key);
    let cap: Capture | null = null;
    let hides: ReturnType<DrawingModel['hideRects']> = [];
    let drawn: AnnotationMark[] = [];
    let viewShot: (ShotMeta & { anchor: WebAnchor | null }) | null = null;
    let item: OutboxItem | null = null;
    const imgs = s.images.slice(0, 3);
    let stale = false;
    // Undone while it was being prepared: it's never kept (a page gone before the drop would leave it).
    let undone = false;
    go.then((v) => void (undone = !v), () => undefined);
    // Held for Undo until then: no other page sends it meanwhile, whatever the leases.
    const heldUntil = Date.now() + UNDO_MS + HOLD_MARGIN_MS;
    // What the site's on('sent') listeners get once it's sent: the thumbnail is added below.
    const report = safe(() => ({
      title: reportTitle(s.comment),
      element: s.pinnedTo || null,
      page: pagePath(s.page),
      browser: s.ua.browser,
      os: s.ua.os,
      window: { width: s.window.w, height: s.window.h },
      thumbnail: null as string | null,
    }));
    job.report = report;
    // The thumbnail only when the site listens (one small draw and encode, while the send is held).
    const thumbOf = (c: HTMLCanvasElement): string | null => (report && ctx.sent?.size ? sentThumbnail(c) : null);
    try {
      const scope = {
        projectKey: ctx.options.projectKey,
        apiBase: ctx.apiBase,
        installId: job.headers['X-Install-Id'] ?? '',
        who: await whoOf(ctx.options.projectKey, job.headers),
      };
      // The drop's viewport capture (taken as the pin was dropped), unless the screenshot was removed.
      cap = s.removed ? null : await s.capP.catch(() => null);
      hides = cap ? s.marks.hideRects(cap.scale, cap.scale) : [];
      // Every mark goes as meta.annotations, whatever its color: none is painted.
      drawn = cap ? fitBesideBox(s.marks.encode(cap.viewportW, cap.viewportH), s.box !== null) : [];
      // Hidden areas are burned into a copy of the screenshot's pixels before it's encoded (never
      // sent as marks); a copy that can't be made sends no screenshot at all.
      let jpeg: Blob | null = null;
      if (cap && hides.length) {
        const burned = burnedCopy(cap.canvas, hides);
        jpeg = burned ? await toJpeg(burned, max).catch(() => null) : null;
        // The thumbnail is of the copy that's uploaded (hides burned in), never of cap.canvas.
        if (burned && jpeg && report) report.thumbnail = thumbOf(burned);
        if (burned && burned !== cap.canvas) freeCanvas(burned);
      } else if (cap) {
        jpeg = await toJpeg(cap.canvas, max).catch(() => null);
        if (jpeg && report) report.thumbnail = thumbOf(cap.canvas);
      }
      viewShot = cap && jpeg
        ? {
            pin: { x: s.p.x / cap.viewportW, y: s.p.y / cap.viewportH },
            box: s.box ? ([[s.box[0].x / cap.viewportW, s.box[0].y / cap.viewportH], [s.box[1].x / cap.viewportW, s.box[1].y / cap.viewportH]] as [[number, number], [number, number]]) : null,
            anchor: s.anchor,
            width: cap.width,
            height: cap.height,
            scale: cap.scale,
            hiding: cap.hiding,
          }
        : null;
      if (!viewShot && report) report.thumbnail = null;
      const viewMeta = this.metaFor(s, viewShot, drawn);
      const viewBlob = viewShot ? jpeg : null;
      // The images go with every version of the send (the same parts, in order, on a retry).
      const built: OutboxItem = { ...scope, key: job.key, created: job.at, meta: viewMeta, blob: viewBlob, ...(imgs.length ? { images: imgs } : {}), size: itemSize(viewMeta, viewBlob, imgs), attempts: 0, heldUntil, ...(job.offlineAtSend ? {} : { quiet: true }) };
      if (ob.stale(job.key, job.epoch)) stale = true;
      else if (!undone) {
        await ob.keep(built, job.epoch);
        item = built;
        job.item = built;
      }
    } catch {
      // what could be built is kept (else nothing)
    }
    // Nothing is rendered or sent until the hold ends.
    const sent = await go.catch(() => true);
    if (!sent) {
      // Undone: never sent. The drop's capture stays the reopened field's (it frees it).
      if (item) await ob.drop(item.key);
      ob.release(job.key);
      job.item = null;
      return;
    }
    // Removed in the field: the drop's capture was never used; its pixels go now (once: a sent drop is never released).
    if (s.removed) s.capP.then((c) => c && freeCanvas(c.canvas), () => undefined);
    if (stale) {
      if (cap) freeCanvas(cap.canvas);
      ob.release(job.key);
      return this.cancelled(job);
    }
    // Committed: kept again without the hold's mark (while it's still ahead: else it may be sent and gone).
    if (item && (item.heldUntil ?? 0) > Date.now()) {
      const free: OutboxItem = { ...item };
      delete free.heldUntil;
      item = free;
      job.item = free;
      await ob.keep(free, job.epoch);
    }
    // Any hide stroke: the drop's viewport screenshot with it burned in, never the full page.
    const entry = item && cap && viewShot && !hides.length ? this.fullFor(s.gen, cap.hiding) : null;
    if (entry) entry.users++;
    try {
      const f = entry ? await entry.full : null;
      if (item && cap && viewShot && entry && f && f.mode !== 'viewport' && !ob.stale(job.key, job.epoch)) {
        const out = await this.heavy(() => fullShot(f, cap, { p: s.p, box: s.box, drawn, hides, at: s.at }, max), null);
        if (out && !ob.stale(job.key, job.epoch) && !job.deleted) {
          // The viewport version is still this page's to send (not taken by another tab or page)?
          if (!(await ob.reclaim(job.key))) {
            this.leaveToOther(job);
            return;
          }
          const meta = this.metaFor(s, { ...out.shot, anchor: s.anchor }, out.marks);
          const next: OutboxItem = { ...item, key: idempotencyKey(), meta, blob: out.blob, size: itemSize(meta, out.blob, imgs) };
          ob.lease(next.key);
          await ob.replace(job.key, next, job.epoch);
          ob.release(job.key);
          job.fallback = item;
          job.item = next;
        }
      }
    } catch {
      // what could be built goes (the viewport version, kept above), else nothing
    } finally {
      if (entry) this.doneWithFull(entry);
      // The drop's capture was this send's alone: its pixels go now (what's kept is the JPEG).
      if (cap) freeCanvas(cap.canvas);
    }
    await this.deliver(job);
  }

  /**
   * Sends a job's item; the failed-sends notice when it doesn't go. The first send right after
   * Send: with the headers taken as Send was clicked. Retry (`kept`): as a kept item goes again
   * (keptHeaders: the current Authorization when it's still the same user; someone else's waits,
   * failed, for Retry), on which a 401 isn't a refusal.
   */
  private async deliver(job: SendJob, kept = false): Promise<void> {
    const { ctx } = this;
    const ob = outbox();
    // This send is this page's now (the outbox's own changes are for jobs waiting between tries).
    job.quiet = false;
    // Deleted from its thread before it went: it never goes.
    if (job.deleted) {
      job.over = true;
      if (job.item) await ob.drop(job.item.key);
      ob.release(job.item?.key ?? job.key);
      ob.release(job.key);
      return;
    }
    job.state = 'sending';
    job.refused = null;
    this.restyle();
    let item = job.item;
    let headers: Record<string, string> | null = job.headers;
    if (kept && item) {
      const current = safe(() => ({ ...ctx.headers() })) ?? {};
      headers = keptHeaders(item, current, await whoOf(ctx.options.projectKey, current));
    }
    if (!headers) {
      // Not this identity's: it waits (kept) for its own.
      ob.release(item?.key ?? job.key);
      ob.release(job.key);
      job.state = 'failed';
      if (this.ended) return;
      this.restyle();
      this.renderNotice();
      return;
    }
    let r: DeliverResult;
    if (item && browserOffline()) {
      // The browser says it's offline: nothing is tried now (no answer would come); it's saved.
      ob.release(item.key);
      r = ob.stale(item.key, job.epoch) ? { ok: false, status: 0, id: null, code: null, leased: true, cancelled: true } : { ok: false, status: 0, id: null, code: null, leased: true };
    } else r = item ? await ob.deliver(item, headers, job.epoch) : { ok: false, status: 400, id: null, code: null, leased: true };
    // The full page refused for its size or its meta: the viewport version, under a new key. Not
    // when it was the person's images that were refused (the viewport version carries them too).
    if (item && !r.ok && !r.cancelled && r.leased && (r.status === 413 || r.status === 400) && !(r.code && IMAGE_CODES.has(r.code)) && job.fallback) {
      item = { ...job.fallback, key: idempotencyKey() };
      job.fallback = null;
      job.item = item;
      if (ob.stale(item.key, job.epoch)) {
        r = { ...r, cancelled: true };
      } else {
        ob.lease(item.key);
        await ob.keep(item, job.epoch);
        r = await ob.deliver(item, headers, job.epoch);
      }
    }
    ob.release(job.key);
    if (r.cancelled) {
      this.cancelled(job);
      return;
    }
    if (!r.leased) {
      // Another tab or page is sending it with the same key: theirs to send.
      this.leaveToOther(job);
      return;
    }
    if (r.ok) {
      job.state = 'sent';
      // Null when the server had it already (sent by another page): the pins list brings it.
      job.serverId = r.id;
      // Deleted from its thread meanwhile: its server copy never shows here (deleteWhenIn deletes it).
      if (job.deleted && r.id) keepGone(r.id);
      // A quiet try: it was saved first, so it counts as saved feedback sent (savedReportSent), as
      // when the outbox sends it, not as a submission again.
      if (!job.quietTries) this.jobEmit(job, 'submitted');
      this.tellSent(job, r.id);
    } else if (item && offlineResult(r)) {
      // No connection (no answer, or 408/429/5xx once the retries are spent): saved, and
      // sent by the outbox once the browser is back online. Never the warning or Retry.
      // Told "Sent" (online at Send): its later send is quiet too.
      const saved = await ob.markSaved(item, job.epoch, !job.offlineAtSend);
      if (!saved) {
        // reset() meanwhile, or it's gone (another page sent it, or it was discarded).
        if (ob.stale(item.key, job.epoch)) this.cancelled(job);
        else this.goneElsewhere(job);
        return;
      }
      job.item = saved;
      // Online at Send: it keeps looking sent, and it's tried again quietly, with nothing on screen
      // (no Saved pill: the person was told "Sent"). Offline at Send: saved, as before (the Send
      // toast said so already).
      if (job.offlineAtSend) job.state = 'saved';
      else {
        job.state = 'sending';
        job.quiet = true;
        this.quietRetry(job);
      }
    } else if (item && r.status === 401) {
      // The person's identity token ran out: saved (never lost), sent once the site signs them in
      // again (the outbox goes with the current token for the same person). They're told so, also
      // when feedback has closed meanwhile.
      const saved = await ob.markSaved(item, job.epoch);
      if (!saved) {
        if (ob.stale(item.key, job.epoch)) this.cancelled(job);
        else this.goneElsewhere(job);
        return;
      }
      job.item = saved;
      job.state = 'saved';
      job.quiet = false;
      if (!job.quietTries) this.jobEmit(job, 'submitFailed');
      showPill('signedOut', 0, ctx.root);
    } else {
      job.state = 'failed';
      job.refused = refusal(r.status) ? refusedReason(r.status, r.code, (item?.images?.length ?? 0) > 0) : null;
      // A quiet try refused: counted as saved feedback refused (savedReportExpired), as by the outbox.
      if (!job.quietTries) this.jobEmit(job, 'submitFailed');
    }
    if (this.ended) return;
    this.restyle();
    this.renderNotice();
    // The server's number: the pins again, and the sent one swaps in.
    if (job.state === 'sent') this.go(this.loadPins(), false, 'pins');
  }

  /**
   * A send online at Send that the server couldn't take, tried again after QUIET_RETRY_MS[n]: nothing
   * shows (no submitRetried: nobody asked). Stops once it's in, gone, deleted or pin mode ends; past
   * the last, the outbox sends it as any saved feedback.
   */
  private quietRetry(job: SendJob): void {
    const n = job.quietTries ?? 0;
    const wait = QUIET_RETRY_MS[n];
    if (wait === undefined || this.ended) return;
    job.quietTries = n + 1;
    const timer = window.setTimeout(guard('upload', () => {
      if (job.deleted) job.over = true;
      if (this.ended || job.deleted || !job.quiet || job.state !== 'sending' || !this.jobs.includes(job)) return;
      // Offline meanwhile: the outbox sends it once the browser is back.
      if (browserOffline()) return this.quietRetry(job);
      const ob = outbox();
      const item = job.item;
      // Another tab or page is sending it now: theirs to send.
      if (item && !ob.lease(item.key)) return this.leaveToOther(job);
      this.go(
        (async () => {
          if (item) await ob.keep(item, job.epoch);
          await this.deliver(job, true);
        })(),
      );
    }), wait);
    this.cleanups.push(() => clearTimeout(timer));
  }

  /** This page's saved sends that are no longer kept (another tab sent or dropped them): their pins follow. */
  private async recheckSaved(): Promise<void> {
    const ob = outbox();
    for (const job of this.jobs.filter((j) => j.state === 'saved' || j.quiet)) {
      const key = job.item?.key ?? job.key;
      if (ob.leasedElsewhere(key)) {
        // Another tab is sending it now: look again once it's done (its hint may not change again).
        if (!this.ended && !this.recheckTimer) this.recheckTimer = window.setTimeout(guard('upload', () => {
          this.recheckTimer = 0;
          this.go(this.recheckSaved());
        }), OTHER_POLL_MS);
        continue;
      }
      if (await ob.has(key)) continue;
      if ((job.state === 'saved' || job.quiet) && this.jobs.includes(job)) this.goneElsewhere(job);
    }
  }

  /** A send that's no longer kept (sent by another page, or discarded): its local pin goes; the pins list brings the server's. */
  private goneElsewhere(job: SendJob): void {
    job.over = true;
    this.jobs = this.jobs.filter((j) => j !== job);
    if (this.ended) return;
    safe(() => this.drawPins());
    this.renderNotice();
    this.go(this.loadPins(), false, 'pins');
  }

  /**
   * The outbox sent or dropped a saved send of this page's (the `online` event, the tab
   * coming back, My feedback's Discard): its pin follows. Sends this page is making itself are
   * its own deliver()'s.
   */
  private onOutbox(c: OutboxChange): void {
    const job = this.jobs.find((j) => (j.state === 'saved' || j.quiet) && (j.item?.key === c.key || j.key === c.key));
    if (!job || c.kind === 'saved') return;
    if (c.kind === 'sent') {
      job.state = 'sent';
      job.serverId = c.id;
      this.tellSent(job, c.id);
      if (this.ended) return;
      this.restyle();
      this.renderNotice();
      this.go(this.loadPins(), false, 'pins');
      return;
    }
    if (c.why === 'refused') {
      // Refused when it went again: the notice (no Retry), as a refusal at Send.
      job.state = 'failed';
      job.refused = refusedReason(c.status ?? 400, c.code ?? null, (job.item?.images?.length ?? 0) > 0);
      job.item = null;
      if (this.ended) return;
      this.restyle();
      this.renderNotice();
      return;
    }
    // Discarded, past 7 days, over the limit, or a reset elsewhere: never sent; its pin goes.
    this.jobs = this.jobs.filter((j) => j !== job);
    if (this.ended) return;
    safe(() => this.drawPins());
    this.renderNotice();
  }

  /** reset() ran: the send is gone, and so is its pin. */
  private cancelled(job: SendJob): void {
    job.over = true;
    this.jobs = this.jobs.filter((j) => j !== job);
    if (this.ended) return;
    safe(() => this.drawPins());
    this.renderNotice();
  }

  /**
   * Another tab or page holds the send's lease: it's theirs to send. This page looks again every
   * OTHER_POLL_MS: once it's no longer kept, it went (the pins list brings the server's copy); kept
   * and no longer leased, the other one couldn't send it (saved here, for the outbox).
   */
  private leaveToOther(job: SendJob): void {
    const ob = outbox();
    job.state = 'sending';
    job.refused = null;
    const key = job.item?.key ?? job.key;
    const look = async (): Promise<void> => {
      if (!this.jobs.includes(job) || job.state !== 'sending') return;
      if (ob.stale(key, job.epoch)) {
        this.cancelled(job);
        return;
      }
      if (ob.leasedElsewhere(key)) {
        if (!this.ended) setTimeout(guard('upload', () => this.go(look())), OTHER_POLL_MS);
        return;
      }
      const kept = (await ob.list()).find((i) => i.key === key);
      if (kept) {
        // Still kept and nobody's sending it: the other one couldn't (no connection, so
        // it waits as saved, for the outbox to send when the browser is back online).
        const saved = await ob.markSaved(kept, job.epoch, !job.offlineAtSend);
        if (saved && !job.offlineAtSend) {
          // Online at Send: it keeps looking sent, tried again quietly.
          job.item = saved;
          job.state = 'sending';
          job.quiet = true;
          this.quietRetry(job);
        } else if (saved) {
          job.item = saved;
          job.state = 'saved';
        } else {
          job.state = 'failed';
          this.jobEmit(job, 'submitFailed');
        }
      } else {
        this.jobs = this.jobs.filter((j) => j !== job);
        this.noteIdlessSent();
        this.jobEmit(job, 'submitted');
        // Another tab or page sent it: its ID isn't known here.
        this.tellSent(job, null);
      }
      if (this.ended) return;
      this.restyle();
      this.renderNotice();
      if (job.state === 'sending') this.go(this.loadPins(), false, 'pins');
    };
    if (!this.ended) {
      this.restyle();
      this.renderNotice();
    }
    setTimeout(guard('upload', () => this.go(look())), OTHER_POLL_MS);
  }

  private restyle(): void {
    safe(() => this.pins?.restyle());
    const c = this.preview.shown;
    if (c?.pinId.startsWith('local:')) {
      // A local pin's card says how its send is going.
      const pin = this.jobs.map((j) => j.pin).find((p) => p.id === c.pinId);
      this.closeCard();
      if (pin && c.badge.isConnected) this.showCard(pin, c.badge);
    }
  }

  /** The notice under the bar, for the sends that didn't go: Retry (unless refused) and Discard. */
  private renderNotice(): void {
    const failed = this.jobs.filter((j) => j.state === 'failed');
    if (!failed.length) {
      this.noticeEl?.remove();
      this.noticeEl = null;
      return;
    }
    const latest = failed[failed.length - 1];
    const msg = latest?.refused ? SEND_TEXT.refused(latest.refused) : SEND_TEXT.failed;
    const more = failed.length > 1 ? ` ${failed.length} waiting.` : '';
    const canRetry = failed.some((j) => !j.refused);
    const retry = canRetry ? h('button', { type: 'button', class: 'pv-nbtn', 'data-pintiv': 'notice-retry' }, SEND_TEXT.retry) : null;
    const discard = h('button', { type: 'button', class: 'pv-nbtn', 'data-pintiv': 'notice-discard' }, SEND_TEXT.discard);
    retry?.addEventListener('click', guard('upload', () => this.retryFailed()));
    discard.addEventListener('click', guard('upload', () => this.discardFailed()));
    const el = this.noticeEl ?? h('div', { class: 'pv-notice', role: 'alert', 'data-pintiv': 'send-notice' });
    el.replaceChildren(...[h('span', { class: 'pv-ntext' }, msg + more), retry, discard].filter((e): e is HTMLElement => e !== null));
    el.style.top = `${this.barH + 8}px`;
    if (!el.isConnected) this.layer.append(el);
    this.noticeEl = el;
  }

  private retryFailed(): void {
    const ob = outbox();
    for (const job of this.jobs.filter((j) => j.state === 'failed' && !j.refused)) {
      this.ctx.emit('submitRetried');
      const item = job.item;
      // Another tab or page is sending it now: theirs to send (this page looks again later).
      if (item && !ob.lease(item.key)) {
        this.leaveToOther(job);
        continue;
      }
      job.state = 'sending';
      this.go(
        (async () => {
          if (item) await ob.keep(item, job.epoch);
          await this.deliver(job, true);
        })(),
      );
    }
    this.restyle();
    this.renderNotice();
    this.stage?.focus({ preventScroll: true });
  }

  private discardFailed(): void {
    const ob = outbox();
    const failed = this.jobs.filter((j) => j.state === 'failed');
    for (const job of failed) {
      this.ctx.emit('submitDiscarded');
      if (job.item) this.go(ob.drop(job.item.key));
    }
    this.jobs = this.jobs.filter((j) => j.state !== 'failed');
    safe(() => this.drawPins());
    this.renderNotice();
    this.stage?.focus({ preventScroll: true });
  }
}

/** Your own pins only, no filters (Pins off). */
function mineQuery(screen: string): PinQuery {
  return { screen, scope: 'mine', versions: [], since: null, statuses: [], types: [] };
}

/**
 * Waits for a painted frame (the next animation frame, then a task after it), or FRAME_WAIT_MS at
 * most: a hidden tab may never run animation frames.
 */
export function paintedFrame(maxMs = FRAME_WAIT_MS): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const go = (): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      setTimeout(resolve, 0);
    };
    const timer = setTimeout(go, maxMs);
    try {
      requestAnimationFrame(go);
    } catch {
      go();
    }
  });
}

/** Lets a canvas's pixels go (WebKit's canvas memory is per page, shared with the site's own). */
function freeCanvas(c: HTMLCanvasElement): void {
  try {
    c.width = 0;
    c.height = 0;
  } catch {
    // already gone
  }
}

/** Frees a full-page render's canvas once it has rendered (or failed). */
function freeFull(e: { full: Promise<FullCapture | null> }): void {
  e.full.then((f) => f && freeCanvas(f.canvas), () => undefined);
}

function safe<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const roleForPeople = (el: Element): string =>
  el.closest('button,[role=button]') ? 'button' : el.closest('a[href]') ? 'link' : el.closest('input,textarea,select') ? 'field' : '';

/**
 * For pintiv's own UI only (never sent): 'the Export CSV button', from the element's own label; null
 * when it has none (or it's masked). The app's mark is kept out here at every hiding level: the
 * level is about screenshots, and leaving a name out of pintiv's own UI hides nothing the sender needs.
 */
export function nameForPeople(el: Element): string | null {
  const t = (el.getAttribute('aria-label') ?? (el instanceof HTMLInputElement ? '' : el.textContent) ?? '').replace(/\s+/g, ' ').trim();
  const name = t.length > 0 && t.length <= 40 && !el.closest('[data-pintiv-mask]') ? t : '';
  if (!name) return null;
  const role = roleForPeople(el);
  return `the ${name}${role ? ` ${role}` : ''}`;
}

/** A scroller's scroll now (null or gone: the window's). */
/**
 * The boxes that scroll around `el` (innermost first), up to the page's scroller: `main` (a shell's
 * main panel) or the document, never among them. `self`: `el` is a box the pin moves with (the pin
 * was dropped on it by its scroll), so it's the first. Across shadow roots, by their hosts.
 */
export function scrollBoxes(el: Element, self: boolean, main: Element | null): ScrollBox<Element>[] {
  const out: ScrollBox<Element>[] = [];
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  let p: Element | null = self ? el : el.parentElement ?? hostOf(el);
  for (let i = 0; p && p !== doc.body && p !== doc.documentElement && p !== main && i < MAX_BOX_LEVELS; i++, p = p.parentElement ?? hostOf(p)) {
    const cs = win?.getComputedStyle(p);
    if (!cs) continue;
    const mx = /auto|scroll|overlay/.test(cs.overflowX) ? p.scrollWidth - p.clientWidth : 0;
    const my = /auto|scroll|overlay/.test(cs.overflowY) ? p.scrollHeight - p.clientHeight : 0;
    if (mx <= 0 && my <= 0) continue;
    const r = p.getBoundingClientRect();
    // Right to left, scrollLeft runs from -max to 0.
    const rtl = cs.direction === 'rtl';
    out.push({
      el: p,
      rect: { left: r.left, top: r.top, width: r.width, height: r.height },
      scroll: { x: p.scrollLeft, y: p.scrollTop },
      max: { x: rtl ? 0 : Math.max(0, mx), y: Math.max(0, my) },
      min: { x: rtl ? -Math.max(0, mx) : 0, y: 0 },
    });
  }
  return out;
}

function hostOf(el: Element): Element | null {
  const root = el.getRootNode();
  return typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot ? root.host : null;
}

function scrollOf(el: Element | null): Point {
  if (el && el.isConnected) return { x: el.scrollLeft, y: el.scrollTop };
  return { x: scrollX, y: scrollY };
}

/** The same scroll (the window's and the main scroller's), within half a pixel. */
export function sameScroll(a: LayoutFingerprint, b: LayoutFingerprint): boolean {
  const near = (x: number, y: number): boolean => Math.abs(x - y) < 0.5;
  if (!near(a.scrollX, b.scrollX) || !near(a.scrollY, b.scrollY)) return false;
  if (!a.main || !b.main) return !a.main && !b.main;
  return near(a.main.top, b.main.top) && near(a.main.left, b.main.left);
}

/** The region under each drawn mark's end (an arrow's head, else its first point), on screen only; at most MAX_MARK_REGIONS. */
function markRegions(marks: DrawingModel, host: Element, pageTop = 0): { x: number; y: number; flags: NonNullable<DropAt['flags']> }[] {
  const out: { x: number; y: number; flags: NonNullable<DropAt['flags']> }[] = [];
  for (const m of marks.marks) {
    if (m.tool === 'hide' || out.length >= MAX_MARK_REGIONS) continue;
    const k = m.tool === 'arrow' ? m.points[m.points.length - 1] : m.points[0];
    // Marks are on the page's viewport (below the bar); the live page is hit-tested where they show.
    if (!k || k.x < 0 || k.y < 0 || k.x > innerWidth || k.y > innerHeight - pageTop) continue;
    const flags = dropRegionAt(document, host, k.x, k.y + pageTop);
    if (flags) out.push({ x: k.x, y: k.y, flags });
  }
  return out;
}
const MAX_MARK_REGIONS = 64;

/**
 * An anchor as the page lays out without pintiv. Its offset is within its element and its
 * scroll offset is the page's own (pin mode moved the page and its scroll by the same amount); the
 * document's length less what pin mode added (pageTop).
 */
export function pageAnchor(a: WebAnchor | null, pageTop: number): WebAnchor | null {
  if (!a?.scroll || a.scroll.container !== 'html' || !(pageTop > 0)) return a;
  const h = a.scroll.contentSize.h;
  return { ...a, scroll: { ...a.scroll, contentSize: { ...a.scroll.contentSize, h: Math.max(0.01, Math.round((h - pageTop) * 100) / 100) } } };
}

/** The open comment box's pin for the pins layer (for its edge markers): never drawn as a badge. */
function draftPin(anchor: WebAnchor | null, p: Point, vw: number, vh: number): Pin {
  return {
    id: DRAFT_ID,
    number: 0,
    x: clamp(p.x / (vw || 1), 0, 1),
    y: clamp(p.y / (vh || 1), 0, 1),
    statusId: null,
    type: null,
    version: null,
    upvotes: 0,
    replies: 0,
    mine: true,
    upvoted: false,
    preview: '',
    anchor,
    createdAt: '',
    teamReplies: 0,
    viewport: null,
    editedAt: null,
    reactions: [],
  };
}

const countErrors = (n: number): string => (n === 1 ? '1 page error' : `${n} page errors`);

function placeBox(box: HTMLElement, a: Point, b: Point): void {
  Object.assign(box.style, {
    left: `${Math.min(a.x, b.x)}px`,
    top: `${Math.min(a.y, b.y)}px`,
    width: `${Math.abs(b.x - a.x)}px`,
    height: `${Math.abs(b.y - a.y)}px`,
  });
}

/** The most frames looked through under a drop. */
const MAX_FRAMES = 20;

/**
 * The page's element at a viewport point, skipping pintiv's own layer. Frames take no pointer
 * in pin mode (PAGE_CSS), so hit-testing passes through them: a frame under the point, inside the
 * element hit, is the element.
 */
export function elementAt(x: number, y: number, host: Element): Element | null {
  const all = safe(() => document.elementsFromPoint(x, y)) ?? [];
  const hits = all.filter((e) => e !== host && !host.contains(e));
  const hit = hits.find((e) => e !== document.documentElement && e !== document.body) ?? hits[0] ?? null;
  const frame = safe(() => {
    const frames = Array.from((hit ?? document).querySelectorAll('iframe,frame,embed,object')).slice(0, MAX_FRAMES);
    return frames.find((f) => {
      const r = f.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && r.width > 0 && r.height > 0;
    });
  });
  return frame ?? hit;
}

/**
 * A thread beside its pin: to the right of the pin, its top a little above it; to the left
 * when there's no room on the right; kept on screen. `p` is in stage coordinates (barH lower).
 */
function positionBeside(box: HTMLElement, p: Point, barH: number): void {
  const w = box.offsetWidth || 380;
  const ht = box.offsetHeight || 320;
  const py = p.y + barH;
  let left = p.x + 26;
  if (left + w > innerWidth - 8) left = p.x - 26 - w;
  box.style.left = `${clamp(left, 8, Math.max(8, innerWidth - w - 8))}px`;
  box.style.top = `${clamp(py - 24, barH + 8, Math.max(barH + 8, innerHeight - ht - 8))}px`;
}

/**
 * pinHere()/pointOut(): the tint and border grow as a circle out of `from`'s centre (else the
 * stage's) until they frame the viewport, about 300 ms, decelerating; with reduced motion, a fade.
 */
function spread(els: HTMLElement[], from: ViewRect | null, w: number, h: number): void {
  const { x, y, r } = spreadCircle(from, { w, h });
  for (const el of els) {
    if (typeof el.animate !== 'function') continue;
    if (reducedMotion()) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
    else
      el.animate([{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${r}px at ${x}px ${y}px)` }], {
        duration: SPREAD_MS,
        easing: SPREAD_EASING,
      });
  }
}

/** A box in the middle of the window (a thread opened from My feedback, or an off-screen pin). */
function centerBox(box: HTMLElement): void {
  const w = box.offsetWidth || 360;
  const ht = box.offsetHeight || 240;
  box.style.left = `${Math.max(8, Math.round((innerWidth - w) / 2))}px`;
  box.style.top = `${Math.max(8, Math.round((innerHeight - ht) / 2))}px`;
}

function thumbnail(cap: Capture, width = 104): HTMLCanvasElement {
  const c = h('canvas', { class: 'pv-thumb', 'aria-hidden': 'true' });
  c.width = width;
  // The screenshot review shows it whole, at its own shape; the small one is cropped.
  c.height = width > 104 ? Math.max(1, Math.round((width * cap.canvas.height) / Math.max(1, cap.canvas.width))) : 68;
  const g = c.getContext('2d');
  if (g) {
    const s = Math.max(c.width / cap.canvas.width, c.height / cap.canvas.height);
    const w = cap.canvas.width * s;
    const hh = cap.canvas.height * s;
    g.drawImage(cap.canvas, (c.width - w) / 2, (c.height - hh) / 2, w, hh);
  }
  return c;
}

/** How far the dropped pin reaches above its point: its 32 px and its 2 px edge (styles.ts's .pv-pin). */
const PIN_RISE = 34;

/**
 * Beside the pin, attached to its element: below the element (aligned with the pin), else above
 * it, else beside the pin; flipped and clamped to stay on screen. `p` and `el` are viewport CSS px
 * (the live page's). While the pin is scrolled out of view the box goes with it (not clamped
 * to the screen), so it never covers the page away from its pin.
 */
export function positionComposer(box: HTMLElement, p: Point, el: { top: number; bottom: number } | null, barH: number, beside = false): void {
  const w = box.offsetWidth || 340;
  const ht = box.offsetHeight || 200;
  const top0 = barH + 8;
  const maxTop = Math.max(top0, innerHeight - ht - 8);
  const px = p.x;
  const py = p.y;
  const below = (el ? el.bottom : py) + 12;
  // Above: clear of the element and of the pin (a pin near the element's top reaches above it).
  const above = Math.min(el ? el.top : py, py - PIN_RISE) - 12 - ht;
  let top: number;
  let left = px + 40 - w;
  const away = py < barH || py > innerHeight;
  // Away: with the pin itself (an element's far edge could be screens away).
  if (away) top = py + 12;
  else if (beside) {
    // A drawing's pin: the field opens right beside it (left of it near the right edge).
    top = py - 34;
    left = px + 22 + w > innerWidth - 8 ? px - 22 - w : px + 22;
  } else if (below + ht <= innerHeight - 8) top = below;
  else if (above >= top0) top = above;
  else {
    // No room above or below: beside the pin, right of it unless that's off screen.
    top = py - 24;
    left = px + 22 + w > innerWidth - 8 ? px - 22 - w : px + 22;
  }
  if (left < 8 && px + 22 + w <= innerWidth - 8) left = Math.max(8, px - 40);
  box.style.left = `${clamp(left, 8, Math.max(8, innerWidth - w - 8))}px`;
  box.style.top = `${away ? Math.round(top) : clamp(top, top0, maxTop)}px`;
}
