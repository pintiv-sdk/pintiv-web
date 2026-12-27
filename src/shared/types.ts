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

/**
 * What pintiv hides in screenshots (the API's ScreenshotHiding): `standard`, password and card
 * fields plus the app's own marks (`data-pintiv-mask`, init's `mask`); `secure_fields_only`,
 * password and card fields alone; `none`, nothing but password and one-time-code fields
 * (`input[type=password]`, `autocomplete="one-time-code"`), covered at every level. The sender's
 * Hide tool works at every level.
 */
export type ScreenshotHiding = 'standard' | 'secure_fields_only' | 'none';

/**
 * `/v1/sdk/config`, as the SDK uses it, after lenient parsing (src/core/config.ts). The UI-only fields
 * (`excludedScreenIds`, `maxUploadBytes`, `display`, `statuses`) are as sent until the UI reads
 * them when feedback opens (uiConfig() in src/ui/config.ts): the page-load part never uses them.
 */
export interface SdkConfig {
  enabled: boolean;
  poweredBy: boolean;
  /** Unused: the UI reads Branding's accent colors from `branding` (ui/brand.ts). */
  accentColor?: string | null;
  /**
   * The answer's `branding` as sent: the theme and each theme's accent color, read by the UI when
   * feedback opens (brandingOf() in ui/brand.ts), which also colors the button from then on; and
   * `buttonLabel`, read by the core whenever it draws the button (core/pintiv.ts).
   */
  branding?: unknown;
  /**
   * The answer's `branding.buttonColors` as the button's custom properties: `--pv-a` and
   * `--pv-ao` (the fill, and the mark and ring on it) for the light scheme, `--pv-ad` and
   * `--pv-aod` for the dark one (core/button.ts swaps them in under `prefers-color-scheme: dark`). Set on pintiv's
   * element at the page load (core/pintiv.ts), so the button has them from its first paint. Empty
   * for a scheme without both colors: pintiv's blue there.
   */
  buttonColors?: string;
  excludedScreenIds: string[];
  maxUploadBytes: number;
  /**
   * The answer's `entry` as sent (the API's SdkEntry: what open() does for an SDK without `buttons`),
   * read by the UI when feedback opens (entryOf() in ui/buttons.ts): absent or invalid is `capture`.
   */
  entry?: unknown;
  /**
   * The answer's `buttons` as sent (the API's SdkButtons: what each Send feedback button does), read
   * by the UI when feedback opens (buttonsOf() in ui/buttons.ts): absent or not valid, `entry` decides.
   */
  buttons?: unknown;
  display: { tint: number; border: boolean };
  features: SdkFeatures;
  /** The statuses the app's users may see, in the project's order (at most 12). */
  statuses: SdkStatus[];
  cacheSeconds: number;
  /**
   * What screenshots hide, as the API sent it (a ScreenshotHiding, or anything): read only through
   * screenshotHiding() (src/shared/hiding.ts), where absent or unknown is `standard`. A capture
   * reads it from the newest config (CoreContext.latest), so a change in the dashboard applies
   * from the next config refresh, with no reload.
   */
  screenshotHiding?: unknown;
  /**
   * The answer's `stuckSignals`: whether the SDK counts Where people get stuck
   * (src/stuck/). Only `true` turns it on; absent (an older server) is false.
   */
  stuckSignals?: boolean;
  /**
   * The answer's `sandboxSamples` as sent (true only for a sandbox key while the app has no test
   * report yet): read when pin mode starts (sandboxOf() in ui/samples.ts), where anything but
   * `true` with a sandbox key (`pk_test_`) shows no samples.
   */
  sandboxSamples?: unknown;
  /** The answer's `appName` as sent (the app's display name): the samples sign "{appName} team". */
  appName?: unknown;
  /**
   * The answer's `updates` as sent (the API's SdkAppUpdates: the person's update emails go to the
   * app's own identity, `{via: 'app', email}`), read by the UI (appUpdates() in ui/updates.ts).
   * Only from a request with an identity token, kept in memory only (never in sessionStorage), and
   * dropped by reset().
   */
  updates?: unknown;
  /** The identity token that request carried (null: none), so the UI uses `updates` only for that person. */
  updatesFor?: string | null;
  /**
   * The answer's `fixAsk` as sent (the API's SdkFixAsk: "Is this fixed for you?"),
   * read by the UI (askOf() in ui/fix-ask.ts). Like `updates`: this person's, in memory only (never in
   * sessionStorage), and dropped by reset().
   */
  fixAsk?: unknown;
  /**
   * The answer's `configVersion` as sent (opaque, compared for equality only): the change signal
   * (src/live/) waits with it as `since`. Absent from an older server: no waiting.
   */
  configVersion?: unknown;
  /**
   * The answer's `configChanges` as sent: only `{ enabled: true }` lets the change signal wait
   * (src/live/); absent (an older server) or anything else, the refetches alone bring changes.
   */
  configChanges?: unknown;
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
  // Pin mode's tools at the bottom (the web): a tool picked in the bar, the color changed.
  | 'pinModeToolPicked'
  | 'pinModeColorChanged'
  // The page scrolled under pin mode (a drag, a wheel or trackpad, keys), once per scroll once it
  // has settled, with its `axis`, never pintiv's own scrolls (the stepper, the edge markers).
  | 'pinModeScrolled'
  | 'similarShown'
  | 'similarUpvoted'
  | 'myFeedbackOpened'
  | 'myFeedbackItemOpened'
  // "Is this fixed for you?": the card showed, an answer was sent (`answer`), or it was put off (Not now, ✕, a tap outside).
  | 'reporterAskShown'
  | 'reporterAskAnswered'
  | 'reporterAskDismissed'
  // Not yet's screen preview: it showed, Hide something opened the drawing, Done with boxes on it
  // (`count`, how many), or no preview could be shown or no covered screen made (none is sent then).
  | 'reporterAskPreviewShown'
  | 'reporterAskHideOpened'
  | 'reporterAskAreaHidden'
  | 'reporterAskPreviewFailed'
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
  // A reply that failed after its thread closed: its notice showed, its Open or ✕ was pressed.
  | 'replyNoticeShown'
  | 'replyNoticeOpened'
  | 'replyNoticeClosed'
  // The comment field's Screenshot switched back on (off is `screenshotRemoved`).
  | 'screenshotAddedBack'
  // The pintiv button turning commenting on and off, and the hover preview's whole thread.
  | 'commentsToggled'
  | 'pinPreviewShown'
  // The emoji picker: opened, and a search settled (its result count only, never the text).
  | 'emojiPickerOpened'
  | 'emojiSearched'
  // Update emails, for someone the site gives pintiv an email for: the Sent notice's offer (shown,
  // Get updates taken, left to go with the notice, turning them on failed), and the thread's bell on
  // their own feedback (shown, turned on or off, failed).
  | 'updatesOfferShown'
  | 'updatesOfferTaken'
  | 'updatesOfferIgnored'
  | 'updatesOfferFailed'
  | 'updatesBellShown'
  | 'updatesBellToggled'
  | 'updatesBellFailed'
  | 'pinMoved'
  // Where people get stuck (src/stuck/): a day's counts sent, with its screens' `count`; and a
  // day's counts dropped unsent, with `reason` (`old`, `retries`, `refused` or `lost`).
  | 'stuckSignalsSent'
  | 'stuckSignalsDropped'
  // The sandbox samples (a sandbox key, before the app's first test report): shown in pin mode, a
  // sample's thread opened (which sample, 1 to 3), and the sample reply shown after the first Send.
  | 'sandboxSamplesShown'
  | 'sandboxSampleOpened'
  | 'sandboxSampleReplyShown'
  // The pintiv button moved by the visitor, once per drop: `side`, `by`.
  | 'pintivButtonMoved'
  // No longer sent since 0.8.1, kept here so code that names them still compiles: the screenshot's
  // review and its remove question (the Screenshot switch has neither now), the field's Updates
  // switch and its popover (updates are offered after Send), and Archive (people's own feedback
  // has none now).
  | 'screenshotReviewed'
  | 'screenshotRemoveAsked'
  | 'screenshotRemoveCancelled'
  | 'updatesPopoverShown'
  | 'updatesToggled'
  | 'feedbackArchived'
  | 'feedbackRestored'
  // A phone's thread sheet closed with a swipe down on its handle or header (`sheet`: `thread`).
  | 'sheetSwipedDown'
  // Someone else's feedback or reply reported from the thread's ⋯: Report pressed (`on`), the
  // report sent (`on`, `reason`), its Undo, and a report or Undo that failed (`on`).
  | 'reportStarted'
  | 'feedbackReported'
  | 'reportUndone'
  | 'reportFailed'
  // A person hidden from the thread's ⋯: Hide pressed, the hide sent, its Undo, and a hide or Undo that failed.
  | 'hidePersonStarted'
  | 'personHidden'
  | 'personHideUndone'
  | 'personHideFailed'
  // My feedback's Hidden people: the row shown and opened (`count`: the people in it), and Show again done or failed.
  | 'hiddenPeopleShown'
  | 'hiddenPeopleOpened'
  | 'personShownAgain'
  | 'personShowAgainFailed';

/**
 * An event's properties, counts and fixed names only (never text, a page, an ID or user data):
 * `pinsShown` {count, anchored, byScroll, byScreen, offscreen}, `pinsScopeChanged` {scope},
 * `pinsFiltersApplied` {count}, `drawToolUsed` {tool}, `similarShown` {count}, `outboxSent` {count};
 * Where people get stuck: `stuckSignalsSent` {count} (the day's screens), `stuckSignalsDropped` {reason};
 * Commenting: `commentSent` {charsBucket, screenshot, imagesCount, drew, updates}, `reactionAdded` and
 * `reactionRemoved` {emoji, on, from}, `threadOpened` {from}, `imageAttached` {source, count},
 * `commentsToggled` {state, via}, `pinPreviewShown` {comments, loaded};
 * upvotes: `pinUpvoted` and `pinUnupvoted` {from}, `similarUpvoted` (none); the emoji picker:
 * `emojiPickerOpened` {on}, `emojiSearched` {count} (the results shown, never the search text);
 * Updates: `updatesOffer*` (none), `updatesBellToggled` {on} (never the email or a name);
 * pin mode's tools: `pinModeToolPicked` {tool}, `pinModeColorChanged` {kind}, `pinModeScrolled` {axis}, and `pinsScopeChanged`
 * and `pinsFiltersApplied` carry `from` (`bar`: the tools at the bottom; `top_right`: a phone's filter);
 * the sandbox samples: `sandboxSamplesShown` and `sandboxSampleReplyShown` (none), `sandboxSampleOpened` {sample};
 * moving your own pin: `pinMoved` {when, by} (never the feedback, its ID or where the pin went).
 * the pintiv button moved: `pintivButtonMoved` {side, by};
 * a phone's thread sheet swiped down to close it: `sheetSwipedDown` {sheet};
 * reporting: `reportStarted`, `reportUndone` and `reportFailed` {on}, `feedbackReported` {on, reason};
 * hiding a person: `hidePersonStarted`, `personHidden`, `personHideUndone`, `personHideFailed` (none);
 * Hidden people: `hiddenPeopleShown` and `hiddenPeopleOpened` {count}, `personShownAgain` and
 * `personShowAgainFailed` (none). Never the person, their name, the feedback or its ID.
 * the release question's screen preview: `reporterAskAreaHidden` {count} (the boxes on it, never where).
 */
export interface PintivEventProperties {
  /** `pinMoved`: the new pin before Send, or a pin you sent. */
  when?: 'before_send' | 'after_send';
  count?: number;
  anchored?: number;
  byScroll?: number;
  byScreen?: number;
  offscreen?: number;
  scope?: 'mine' | 'all';
  /** `opened`: how pintiv was opened (`open()`, `feedback()`, `pointOut()` or `pinHere()`). */
  entry?: Entry;
  /**
   * `opened` and `chooserShown`: whether the open came from a named Send feedback button (a valid
   * `placement`); never the name. For the site's onEvent only: pintiv's counts don't carry it.
   */
  placementNamed?: boolean;
  /** `drawToolUsed`: the mark's tool. `pinModeToolPicked`: the tool picked in the bar (`comment` too). */
  tool?: 'comment' | 'arrow' | 'box' | 'pen' | 'highlight' | 'hide';
  /** `pinModeColorChanged`: one of the color menu's defaults, or a custom color; never the color itself. */
  kind?: 'default' | 'custom';
  /** `pinModeScrolled`: the way the page mostly scrolled, across (`x`) or up and down (`y`). */
  axis?: 'x' | 'y';
  /** reporterAskAnswered: Yes, it works (`fixed`) or Not yet sent (`still_happening`). */
  answer?: 'fixed' | 'still_happening';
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
   * tester's reply, or a team reply. `updatesBellToggled`: true when update emails are now on, false off.
   * `reportStarted`, `feedbackReported`, `reportUndone`, `reportFailed`: the feedback, or an app user's reply.
   */
  on?: 'feedback' | 'reply' | 'team_reply' | boolean;
  /**
   * Where it came from. `threadOpened`: pin mode. `reactionAdded`, `reactionRemoved`: a chip, the
   * picker's grid, its Frequently used row, or its search results (👍 on the feedback too: a reaction).
   * `pinUpvoted`, `pinUnupvoted`: the upvote box (`box`) or the similar-feedback line (`similar`) only;
   * `picker` is no longer sent for them (deprecated there: older versions sent it for 👍 picked on the
   * feedback, which is now a `reactionAdded`). `pinsScopeChanged`, `pinsFiltersApplied`: pin mode's
   * tools at the bottom (`bar`), or a phone browser's filter top right (`top_right`).
   * (`menu`, `toast`, `my_feedback`: 0.8.0's Archive events, no longer sent.)
   */
  from?: 'pin_mode' | 'chip' | 'picker' | 'frequent' | 'search' | 'box' | 'similar' | 'bar' | 'top_right' | 'menu' | 'toast' | 'my_feedback';
  /** `savedReportSent`: how long the report waited in this browser, in whole seconds. */
  waitSeconds?: number;
  /**
   * `savedReportExpired`: why a saved report was deleted unsent. `stuckSignalsDropped`: why a day's
   * counts were dropped unsent (`old`: older than 7 days; `retries`: 429 or a 5xx 3 times;
   * `refused`: any other 4xx; `lost`: a timeout or a lost connection, never resent).
   * `feedbackReported`: the reason picked (`spam`, `abusive`, `private_information`, `something_else`).
   */
  reason?: 'age' | 'limit' | 'signOut' | 'refused' | 'old' | 'retries' | 'lost' | 'spam' | 'abusive' | 'private_information' | 'something_else';
  /** `imageAttached`: how the images came (with `count`). */
  source?: 'picker' | 'paste' | 'drop';
  /**
   * `commentsToggled`: the button's disc,
   * its pill's words (`label` turning on, `done` turning off), the shortcut, the bar's Done or ×, or Esc.
   * (`keep`, `hide_part`, `app`, `pintiv`: 0.8.0's remove question and Updates switch, no longer sent.)
   */
  via?: 'button' | 'label' | 'shortcut' | 'done' | 'esc' | 'keep' | 'hide_part' | 'app' | 'pintiv';
  /** `commentsToggled`: commenting turned on or off. */
  state?: 'on' | 'off';
  /** `pinPreviewShown`: the comment and the replies the card showed. */
  comments?: number;
  /** `pinPreviewShown`: the whole thread was in (false: the pin list's first comment only). */
  loaded?: boolean;
  /** `pintivButtonMoved`: the side it stuck to. */
  side?: 'left' | 'right';
  /** `pintivButtonMoved` and `pinMoved`: dragged, or moved with Shift + arrow keys. */
  by?: 'drag' | 'keyboard';
  /** `sandboxSampleOpened`: which sandbox sample's thread opened (1, 2 or 3, as numbered on the page; a count, as the API takes it). */
  sample?: number;
  /** `sheetSwipedDown`: the sheet swiped closed, a pin's thread. */
  sheet?: 'thread';
}

/** A comment's length in characters, as a bucket (`commentSent`). */
export type CharsBucket = '1-19' | '20-49' | '50-99' | '100-199' | '200+';

/** The corner the pintiv button sits in. */
export type ButtonCorner = 'bottom-right' | 'bottom-left';

/**
 * Where the pintiv button sits: its corner (`bottom-right` by default), and `x` and `y`, its
 * distance in px from that corner's side and bottom edges (whole numbers, 0 to 400; 24 by default).
 * An invalid field falls back to its default.
 */
export interface ButtonPosition {
  corner?: ButtonCorner;
  x?: number;
  y?: number;
}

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
  /** Where the pintiv button sits (default: bottom-right, 24 px in from each edge). */
  position?: ButtonPosition;
  /**
   * Report pintiv's own errors to pintiv (default true): the SDK's version, the OS, the error's
   * type, the SDK part and pintiv's own frames, nothing about the page or the person. `false`
   * turns the reports off; pintiv still catches its errors and hides its button after one.
   */
  diagnostics?: boolean;
  /**
   * Send pintiv anonymous counts of its own feedback flow (default true): the events `onEvent` gets,
   * with the time since feedback opened, how it opened, its screenshots and the step a close left;
   * never text, screenshots, page URLs, screen names or user IDs. `false` sends none.
   */
  usageAnalytics?: boolean;
  /** Called with each event's name, and its properties for the events that have some. Counts only. */
  onEvent?: (event: PintivEvent, properties?: PintivEventProperties) => void;
}

/**
 * Feedback this page sent, as `pintiv.on('sent', …)` hands it to the site: what a page needs to
 * show "Your feedback arrived". It stays in the page: pintiv sends nothing for it.
 */
export interface PintivSentReport {
  /** The submission's ID on pintiv's server; null when another tab or page of the site sent it. */
  id: string | null;
  /** The comment's first non-empty line, trimmed, at most 120 characters (cut with `…`); '' for none. */
  title: string;
  /** The element the pin was on, such as `button#export-csv`; null when none. */
  element: string | null;
  /** The page's path (`/settings/billing`): never the origin, the query or the hash. */
  page: string;
  /** The browser and its major version, such as `Chrome 131` (`Browser` when unknown). */
  browser: string;
  /** The operating system, such as `macOS` (`Unknown` when unknown). */
  os: string;
  /** The browser window's size in CSS pixels when the pin was sent. */
  window: { width: number; height: number };
  /**
   * A small JPEG of the screenshot that was sent (at most 320 px wide, a `data:image/jpeg` URL):
   * masked, with Hide areas burned in (drawn marks go with the feedback as marks, never in the
   * image). Null when no screenshot was sent.
   */
  thumbnail: string | null;
}

/** A listener for `pintiv.on('sent', …)`. */
export type PintivSentListener = (report: PintivSentReport) => unknown;

/** A console error or a failed request, held in memory only (src/core/page-errors.ts). */
/** A page error or failed request, scrubbed (secrets and personal data `[hidden]`) as it's recorded. */
export type PageErrorEntry =
  | { kind: 'console'; message: string; at: number }
  | { kind: 'request'; method: string; path: string; status: number; durationMs: number; at: number };

/**
 * How pintiv was opened: `open()`, `feedback()` without a valid placement or the pintiv button
 * (`open`); `feedback()` with a valid placement (`placement`, never the name); `pointOut()` or `pinHere()`.
 */
export type Entry = 'open' | 'placement' | 'point_out' | 'pin_here';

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
  /**
   * A Send feedback button, which the config's `buttons` resolve (ui/buttons.ts): `feedback()` and
   * `open()` (`call`, with `placement`, the valid name or null) or pintiv's own button and the
   * keyboard shortcut (`pintiv`). Absent: `pinHere()` and `pointOut()`, fixed to their behavior.
   * `invalid`: feedback() was given a placement the API would refuse (ignored: the default applies).
   */
  button?: { via: 'call' | 'pintiv'; placement: string | null; invalid?: boolean };
}

/** What the page-load part hands the UI chunk when feedback opens. */
export interface CoreContext {
  readonly options: Readonly<Required<Omit<PintivOptions, 'onEvent' | 'apiHost' | 'appVersion' | 'diagnostics' | 'usageAnalytics' | 'position'>>> & {
    apiHost: string;
    /** The site's release, or null when the site didn't give one. */
    appVersion: string | null;
    /** Where the button sits, every field checked (absent: the default corner and offsets). */
    position?: Readonly<Required<ButtonPosition>>;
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
  /** The site's `pintiv.on('sent', …)` listeners (src/ui/sent.ts calls them, each guarded). */
  readonly sent?: ReadonlySet<PintivSentListener>;
  /** How this open started. */
  readonly launch: Launch;
  /** `from`'s box now (the page may have moved since the call), or the call's; null when not direct. */
  measureFrom(): ViewRect | null;
}

/**
 * What starts a flush of the feedback kept unsent in this browser: a page load, the `online` event,
 * the tab coming back, or the site signing someone in (identify()).
 */
export type FlushTrigger = 'load' | 'online' | 'visible' | 'identify';

/** What the page-load part hands the UI chunk to send the feedback kept unsent in this browser. */
export interface FlushContext {
  readonly apiBase: string;
  readonly projectKey: string;
  /** Headers every API call carries (key, install ID, platform, version, identity). */
  headers(): Record<string, string>;
  emit(event: PintivEvent, properties?: PintivEventProperties): void;
  /** pintiv's own code threw: it closes, hides its button for this page load and reports it (src/core/pintiv.ts). */
  readonly fail?: (where: DiagnosticsPart, err: unknown) => void;
  /** The site's `holdsPrompts`: while true, the sent pill doesn't show (the sending goes on). */
  readonly held?: () => boolean;
}

/**
 * What the page-load part hands the UI chunk with each event, for pintiv's anonymous counts
 * (src/ui/usage.ts, POST /v1/sdk/events).
 */
export interface UsageLink {
  /** The API's base URL. */
  base(): string;
  /** The config request's headers (key, install ID, platform, version), never the identity token. */
  headers(): Record<string, string>;
  /** Counts may be queued and sent: `usageAnalytics` on, enabled, feedback on, the domain allowed. */
  on(): boolean;
  /** A call answered `403 origin_not_allowed`. */
  originRefused(): void;
  /** The events emitted and not taken yet (at most 20): the UI chunk takes them on each track(). */
  early: [PintivEvent, PintivEventProperties?][];
}

/**
 * What the page-load part hands the Where people get stuck chunk (src/stuck/index.ts): the usage
 * link (its `on()` is the site's `usageAnalytics`, `isEnabled`, feedback on and the domain
 * allowed), the newest config, the screen `setScreen` named and the site's `appVersion`.
 */
export interface StuckLink extends UsageLink {
  cfg(): SdkConfig | null;
  screen(): string | null;
  appVersion(): string | null;
  emit(event: PintivEvent, properties?: PintivEventProperties): void;
  /** Set by the chunk: setScreen() was called. */
  screenChanged?: (() => void) | undefined;
}

/**
 * What the page-load part hands the UI chunk for "Is this fixed for you?" (src/ui/fix-ask.ts):
 * the usage link (its `cfg()` has the `fixAsk`), the site's masks and the headers of a call for this person (with
 * the identity token). The UI finds pintiv's layer and button itself, and keeps the card away while the button
 * says feedback is open (pin mode included) or is hidden (pintiv off here).
 */
export interface AskLink extends StuckLink {
  mask(): readonly string[] | undefined;
  auth(): Record<string, string>;
  /** The site's `holdsPrompts`: while true, pintiv shows nothing on its own (the card waits, unchecked). */
  held?: () => boolean;
  /** Whether pintiv may show and send: the site's `isEnabled`, the domain allowed, pintiv not failed. */
  may?: () => boolean;
}

/**
 * What the page-load part hands the change signal's chunk (src/live/): the usage link (its
 * `headers()` are the config request's, without the identity token; its `cfg()` the config in use),
 * and three of its own.
 */
export interface LiveLink extends AskLink {
  /** Whether it may wait: the site's `isEnabled`, the domain allowed, pintiv not failed. */
  may(): boolean;
  /**
   * The answer to the page's newest config request (null: none yet), as it came: after a 200, its
   * ETag is the config's. Another request that got no answer (no network, a time-out) leaves it.
   */
  res(): Response | null;
  /**
   * Asks for the config now (past the gap between requests, within the hourly bound) with `h` added
   * to the headers (If-None-Match), and applies a 200. Whether an answer came: res() is a new one.
   * Never rejects.
   */
  refetch(h: Record<string, string>): Promise<unknown>;
}

/** The change signal's chunk's entry point: called with every config fetched (and on isEnabled). */
export interface LiveModule {
  start(link: LiveLink): void;
}

/** The Where people get stuck chunk's entry point. */
export interface StuckModule {
  start(link: StuckLink): void;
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
/** What the UI chunk gets to move the pintiv button (src/ui/move.ts). */
export interface MoveLink {
  /** The pintiv button (its parent is the element `position` places). */
  el: HTMLElement | undefined;
  /** Where the visitor's spot is kept in localStorage (spotKey: from the project key's hash). */
  key: string;
  /** Places it at `p` for the rest of this page (the UI saves it for later ones). */
  place(p: Readonly<Required<ButtonPosition>>): void;
  emit(event: PintivEvent, properties?: PintivEventProperties): void;
  /** The site's `holdsPrompts`: while true, the first hover's tip and the keyboard's hint wait for a later one. */
  held?: () => boolean;
}

export interface UiModule {
  /**
   * A config served a `fixAsk` (`link.cfg()`): "Is this fixed for you?" shows at the next moment it may
   * (src/ui/fix-ask.ts). Never throws.
   */
  ask?(link: AskLink): void;
  open(ctx: CoreContext): void;
  /**
   * Closes what's open. `halt` (isEnabled = false; called open or not): first every request stops,
   * those under way too (what they carried stays saved), until the next open or flush. Never throws.
   */
  close(halt?: boolean): void;
  /** Sends what's waiting in this browser's outbox for this project and install (once per item). */
  flushOutbox?(ctx: FlushContext, trigger?: FlushTrigger): Promise<void>;
  /** Forgets everything waiting in the outbox (reset()). */
  clearOutbox?(): Promise<void>;
  /** Esc on the pintiv button while on: the innermost open thing closes, else commenting turns off. */
  escape?(): boolean;
  /**
   * Moving the pintiv button (ui/move.ts), while off: `e` is a press on it
   * (pointerdown: a drag once it moves DRAG_PX, else the click it was), Shift + an arrow key
   * (keydown), or the first hover in this browser (pointerenter: the tip).
   */
  move?(link: MoveLink, e: Event): void;
  /** A second init moved the button while open: the chooser and My feedback follow it. */
  moved?(position: Readonly<Required<ButtonPosition>>): void;
  /** identify() or reset() changed who is signed in: what's open follows at once. */
  identityChanged?(): void;
  /**
   * Reports pintiv's own error (POST /v1/sdk/diagnostics, to `apiBase` with the project's key only):
   * once per fingerprint per page load. Never throws.
   */
  report?(apiBase: string, projectKey: string, where: DiagnosticsPart, err: unknown): void;
  /** An event's properties kept to counts, yes/no, fixed names and one emoji (src/ui/props.ts). */
  clean?(properties: PintivEventProperties | undefined): PintivEventProperties | undefined;
  /** Queues the events waiting in `link.early` for pintiv's anonymous counts (src/ui/usage.ts). Never throws. */
  track?(link: UsageLink): void;
  /**
   * A config was applied (any fetch, the change signal's too): pintiv's button and what's open take
   * its Branding, display and statuses now; feedback or pins turned off wait until the person
   * isn't typing. Never throws.
   */
  configChanged?(config: SdkConfig): void;
}
