// Types shared by the page-load part (src/core) and the part loaded on first open (src/ui).

/** Who gets an in-app feature (the API's FeatureLevel). */
export type FeatureLevel = 'off' | 'testers' | 'everyone';

export type EntryOption =
  | { kind: 'capture'; behavior: 'pick_screen' | 'this_screen'; title?: string; subtitle?: string }
  | { kind: 'link'; url: string; icon: 'ideas' | 'link' | 'support'; title?: string; subtitle?: string };

/** A status the SDK may show (the API's SdkStatus). */
export interface SdkStatus {
  id: string;
  name: string;
  /** `#RRGGBB`. */
  color: string;
  group: 'todo' | 'in_progress' | 'done';
}

/** `features` (the API's SdkFeatures), as the web SDK uses it. Absent or invalid: `off`. */
export interface SdkFeatures {
  drawing: FeatureLevel;
  similar: FeatureLevel;
  pins: FeatureLevel;
  myFeedback: FeatureLevel;
  /** Web only: page errors and failed requests sent with feedback (`meta.web.errors`). */
  pageErrors: FeatureLevel;
}

/** `/v1/sdk/config`, as the SDK uses it, after lenient parsing (src/core/config.ts). */
export interface SdkConfig {
  enabled: boolean;
  poweredBy: boolean;
  accentColor: string | null;
  excludedScreenIds: string[];
  maxUploadBytes: number;
  entry: { mode: 'capture' | 'choose'; options: EntryOption[]; title?: string; subtitle?: string };
  display: { tint: number; border: boolean };
  features: SdkFeatures;
  /** The statuses the app's users may see, in the project's order (at most 12). */
  statuses: SdkStatus[];
  cacheSeconds: number;
  /**
   * The answer's `updates` as sent (the API's SdkAppUpdates: the person's update emails go to the
   * app's own identity, `{via: 'app', email}`), read by the UI (appUpdates() in ui/updates.ts).
   * Only from a request with an identity token, kept in memory only (never in sessionStorage), and
   * dropped by reset().
   */
  updates?: unknown;
  /** The identity token that request carried (null: none), so the UI uses `updates` only for that person. */
  updatesFor?: string | null;
}

/** The events, counts only (no text, page or user data), as the mobile SDKs name them. */
export type PintivEvent =
  | 'opened'
  | 'closed'
  | 'chooserShown'
  | 'chooserCaptureChosen'
  | 'chooserIdeasChosen'
  | 'pinPlaced'
  | 'areaSelected'
  | 'composerShown'
  | 'screenshotRemoved'
  | 'sendTapped'
  | 'submitted'
  | 'submitFailed'
  | 'shortcutUsed'
  // Pins, threads, filters, drawing, similar feedback and My feedback (the mobile names).
  | 'pinsShown'
  | 'pinOpened'
  | 'pinsStepped'
  | 'pinUpvoted'
  | 'pinUnupvoted'
  | 'pinReplySent'
  | 'pinsScopeChanged'
  | 'pinsFiltersApplied'
  | 'toolboxOpened'
  | 'toolboxClosed'
  | 'drawToolUsed'
  | 'drawUndone'
  | 'similarShown'
  | 'similarUpvoted'
  | 'myFeedbackOpened'
  | 'myFeedbackItemOpened'
  // New on the web.
  | 'edgeMarkerClicked'
  // A failed send's notice (Retry, Discard), and unsent feedback sent on a later page load.
  | 'submitRetried'
  | 'submitDiscarded'
  | 'outboxSent'
  // Reports saved offline (as on iOS): saved, sent later, discarded, deleted unsent.
  | 'reportSavedOffline'
  | 'savedReportSent'
  | 'savedReportDiscarded'
  | 'savedReportExpired'
  // Commenting on the page (the comment field, threads, reactions, images, the screenshot).
  | 'commentFieldOpened'
  | 'commentSent'
  | 'commentUndone'
  | 'commentEdited'
  | 'commentDeleted'
  | 'reactionAdded'
  | 'reactionRemoved'
  | 'threadOpened'
  | 'pinHovered'
  | 'imageAttached'
  | 'imageRemoved'
  | 'imageLimitReached'
  | 'screenshotReviewed'
  | 'screenshotRemoveAsked'
  | 'screenshotRemoveCancelled'
  // The pintiv button turning commenting on and off, and the hover preview's whole thread.
  | 'commentsToggled'
  | 'pinPreviewShown'
  // The emoji picker: opened, and a search settled (its result count only, never the text).
  | 'emojiPickerOpened'
  | 'emojiSearched'
  // The field's Updates switch: the popover saying where update emails go, and turning them on or off.
  | 'updatesPopoverShown'
  | 'updatesToggled';

/**
 * An event's properties, counts and fixed names only (never text, a page, an ID or user data):
 * `pinsShown` {count, anchored, byScroll, byScreen, offscreen}, `pinsScopeChanged` {scope},
 * `pinsFiltersApplied` {count}, `drawToolUsed` {tool}, `similarShown` {count}, `outboxSent` {count};
 * Commenting: `commentSent` {charsBucket, screenshot, imagesCount, drew, updates}, `reactionAdded` and
 * `reactionRemoved` {emoji, on, from}, `threadOpened` {from}, `imageAttached` {source, count},
 * `screenshotRemoveCancelled` {via}; `commentsToggled` {state, via}, `pinPreviewShown` {comments, loaded};
 * upvotes: `pinUpvoted` and `pinUnupvoted` {from}, `similarUpvoted` (none); the emoji picker:
 * `emojiPickerOpened` {on}, `emojiSearched` {count} (the results shown, never the search text);
 * Updates: `updatesPopoverShown` (none), `updatesToggled` {on, via} (never the email or a name).
 */
export interface PintivEventProperties {
  count?: number;
  anchored?: number;
  byScroll?: number;
  byScreen?: number;
  offscreen?: number;
  scope?: 'mine' | 'all';
  /** `opened`: how pintiv was opened (`open()`, `pointOut()` or `pinHere()`). */
  entry?: Entry;
  tool?: 'arrow' | 'box' | 'pen' | 'highlight' | 'hide';
  /** `commentSent`: the comment's length, as a bucket (charsBucket() in shared/buckets.ts); never the text. */
  charsBucket?: CharsBucket;
  /** `commentSent`: the screenshot was kept, removed before sending, or none was taken. */
  screenshot?: 'kept' | 'removed' | 'none';
  /** `commentSent`: the images attached, 0 to 3. */
  imagesCount?: number;
  /** `commentSent`: anything was drawn. */
  drew?: boolean;
  /** `commentSent`: the person asked for updates. */
  updates?: boolean;
  /**
   * `reactionAdded`, `reactionRemoved`: the reaction, any one emoji (such as `🔥`), picked from the
   * picker or a chip; never typed text. Anything that isn't a single emoji is dropped.
   */
  emoji?: string;
  /**
   * `reactionAdded`, `reactionRemoved`, `emojiPickerOpened`: on the feedback (the first comment), a
   * tester's reply, or a team reply. `updatesToggled`: true when update emails are now on, false off.
   */
  on?: 'feedback' | 'reply' | 'team_reply' | boolean;
  /**
   * Where it came from. `threadOpened`: pin mode. `reactionAdded`, `reactionRemoved`: a chip, the
   * picker's grid, its Frequently used row, or its search results. `pinUpvoted`, `pinUnupvoted`: the
   * upvote box, 👍 picked in the picker on the feedback, or the similar-feedback line.
   */
  from?: 'pin_mode' | 'chip' | 'picker' | 'frequent' | 'search' | 'box' | 'similar';
  /** `savedReportSent`: how long the report waited in this browser, in whole seconds. */
  waitSeconds?: number;
  /** `savedReportExpired`: why a saved report was deleted unsent. */
  reason?: 'age' | 'limit' | 'signOut' | 'refused';
  /** `imageAttached`: how the images came (with `count`). */
  source?: 'picker' | 'paste' | 'drop';
  /**
   * `screenshotRemoveCancelled`: Keep, or Hide a part instead. `commentsToggled`: the button's disc,
   * its pill's words (`label` turning on, `done` turning off), the shortcut, the bar's Done or ×, or Esc.
   * `updatesToggled`: `app` when the site's own identity covers the person's update emails (the
   * popover's way), else `pintiv` (the switch as before).
   */
  via?: 'keep' | 'hide_part' | 'button' | 'label' | 'shortcut' | 'done' | 'esc' | 'app' | 'pintiv';
  /** `commentsToggled`: commenting turned on or off. */
  state?: 'on' | 'off';
  /** `pinPreviewShown`: the comment and the replies the card showed. */
  comments?: number;
  /** `pinPreviewShown`: the whole thread was in (false: the pin list's first comment only). */
  loaded?: boolean;
}

/** A comment's length in characters, as a bucket (`commentSent`). */
export type CharsBucket = '1-19' | '20-49' | '50-99' | '100-199' | '200+';

export interface PintivOptions {
  /** The project's publishable key (a sandbox `pk_test_…` key or a live key). */
  projectKey: string;
  /** `'production'` (default), `'staging'`, or a loopback URL (`http://127.0.0.1:4010`) for tests. */
  apiHost?: string;
  /** Extra CSS selectors masked in screenshots, beside the built-in ones. */
  mask?: string[];
  /** The keyboard shortcut (`'alt+shift+f'` by default), or false for none. */
  shortcut?: string | false;
  /**
   * The site's release (1 to 64 characters, such as `2026.12.1`): sent as `meta.appVersion`, and
   * the pins' version filter starts on it. Absent: `web`, and the filter starts on All versions.
   */
  appVersion?: string;
  /** Keep the query string in `meta.web.page` (default false). */
  keepQuery?: boolean;
  /**
   * Report pintiv's own errors to pintiv (default true): the SDK's version, the OS, the error's
   * type, the SDK part and pintiv's own frames, nothing about the page or the person. `false`
   * turns the reports off; pintiv still catches its errors and hides its button after one.
   */
  diagnostics?: boolean;
  /** Called with each event's name, and its properties for the events that have some. Counts only. */
  onEvent?: (event: PintivEvent, properties?: PintivEventProperties) => void;
}

/** A console error or a failed request, held in memory only (src/core/page-errors.ts). */
export type PageErrorEntry =
  | { kind: 'console'; message: string; at: number }
  | { kind: 'request'; method: string; path: string; status: number; durationMs: number; at: number };

/** How pintiv was opened: `open()`, `pointOut()` or `pinHere()`. */
export type Entry = 'open' | 'point_out' | 'pin_here';

/** A rectangle in the viewport's CSS pixels (an element's bounding box). */
export interface ViewRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How this open started: the call, whether it goes straight to pin mode, and the element it came from. */
export interface Launch {
  entry: Entry;
  /** Straight to pin mode, no chooser: pinHere()/pointOut() with the pins feature on for this visitor. */
  direct: boolean;
  /** `from`'s box when the call was made, or null (pin mode then spreads from the viewport's centre). */
  from: ViewRect | null;
}

/** What the page-load part hands the UI chunk when feedback opens. */
export interface CoreContext {
  readonly options: Readonly<Required<Omit<PintivOptions, 'onEvent' | 'apiHost' | 'appVersion' | 'diagnostics'>>> & {
    apiHost: string;
    /** The site's release, or null when the site didn't give one. */
    appVersion: string | null;
  };
  readonly config: SdkConfig;
  /** The newest config (`config` is the one this open started with), or null. */
  latest?(): SdkConfig | null;
  /** The API's base URL, without a trailing slash. */
  readonly apiBase: string;
  /** Headers every API call carries (key, install ID, platform, version, identity). */
  headers(): Record<string, string>;
  /** The screen name from `setScreen`, or null. */
  screen(): string | null;
  /** Whether this visitor is a tester (localhost or the staging API). */
  readonly isTester: boolean;
  /** The page errors, when `pageErrors` is on for this visitor; else null. */
  pageErrors(): PageErrorEntry[] | null;
  emit(event: PintivEvent, properties?: PintivEventProperties): void;
  /** A web call answered `403 origin_not_allowed`: pintiv goes quiet (no button) and warns once. */
  originRefused(): void;
  /** The pintiv button (it stays, in its "on" look, while feedback is open), so focus can go back to it. */
  readonly button: HTMLButtonElement | null;
  /** The element that holds pintiv's shadow root (excluded from captures). */
  readonly host: HTMLElement;
  /** pintiv's shadow root, where the UI draws. */
  readonly root: ShadowRoot;
  /** Called by the UI when it closes, so the core knows it's idle. */
  onClosed(): void;
  readonly sdkVersion: string;
  /** pintiv's own code threw: it closes, hides its button for this page load and reports it (src/core/pintiv.ts). */
  readonly fail?: (where: DiagnosticsPart, err: unknown) => void;
  /** How this open started. */
  readonly launch: Launch;
  /** `from`'s box now (the page may have moved since the call), or the call's; null when not direct. */
  measureFrom(): ViewRect | null;
}

/** What the page-load part hands the UI chunk to send the feedback kept unsent in this browser. */
export interface FlushContext {
  readonly apiBase: string;
  readonly projectKey: string;
  /** Headers every API call carries (key, install ID, platform, version, identity). */
  headers(): Record<string, string>;
  emit(event: PintivEvent, properties?: PintivEventProperties): void;
  /** pintiv's own code threw: it closes, hides its button for this page load and reports it (src/core/pintiv.ts). */
  readonly fail?: (where: DiagnosticsPart, err: unknown) => void;
}

/** The SDK part an error happened in: the error report's `where` (the API's fixed list). */
export type DiagnosticsPart =
  | 'start'
  | 'config'
  | 'button'
  | 'shortcut'
  | 'open'
  | 'capture'
  | 'mask'
  | 'sheet'
  | 'draw'
  | 'pins'
  | 'thread'
  | 'upload'
  | 'outbox'
  | 'identity'
  | 'storage'
  | 'network'
  | 'other';


/** The UI chunk's entry point. */
export interface UiModule {
  open(ctx: CoreContext): void;
  close(): void;
  /** Sends what's waiting in this browser's outbox for this project and install (once per item). */
  flushOutbox?(ctx: FlushContext, trigger?: 'load' | 'online' | 'visible'): Promise<void>;
  /** Forgets everything waiting in the outbox (reset()). */
  clearOutbox?(): Promise<void>;
  /** Esc on the pintiv button while on: the innermost open thing closes, else commenting turns off. */
  escape?(): boolean;
  /** identify() or reset() changed who is signed in: what's open follows at once. */
  identityChanged?(): void;
  /**
   * Reports pintiv's own error (POST /v1/sdk/diagnostics, to `apiBase` with the project's key only):
   * once per fingerprint per page load. Never throws.
   */
  report?(apiBase: string, projectKey: string, where: DiagnosticsPart, err: unknown): void;
}
