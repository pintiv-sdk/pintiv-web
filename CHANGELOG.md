# Changelog

All notable changes to the pintiv web SDK (`@pintiv/web` on npm). Versions follow
[Semantic Versioning](https://semver.org); before 1.0.0, a minor version may change the public API.

## [0.8.1] - 2026-12-27

### Added

- Report and Hide on someone else's feedback or reply (the thread's ⋯): "What's wrong with it?"
  with four reasons, then "Reported. You won't see it again." with Undo; "Hide everything from
  <name>?" ("this person" without a name), then the same notice with Undo. What's reported or hidden
  goes for that person at once. My feedback's last row, "Hidden people" with how many, lists them,
  each with Show again. It loads from `pintiv-moderation.js` the first time it's needed. Counts
  only: `reportStarted`, `feedbackReported` (`on`, `reason`), `reportUndone`, `reportFailed`,
  `hidePersonStarted`, `personHidden`, `personHideUndone`, `personHideFailed`, `hiddenPeopleShown`
  and `hiddenPeopleOpened` (`count`), `personShownAgain`, `personShowAgainFailed`.
- Updates offered after Send, for someone your site's identity token gives an email for and who gets
  none yet: the Sent notice becomes a card with "Want to hear back?" and Get updates, which turns
  update emails on for that comment ("You'll get updates by email."). About 8 seconds, never
  offline or on a reply; ignored 3 times in a row, not offered for 30 days. While pintiv can't tell
  whether they get updates already, it doesn't offer. The thread of their own feedback has a bell
  to turn them on or off. Counts only: `updatesOfferShown`, `updatesOfferTaken`,
  `updatesOfferIgnored`, `updatesOfferFailed`, `updatesBellShown`, `updatesBellToggled` (`on`),
  `updatesBellFailed`.

### Changed

- The comment field has no Updates switch any more (and no "Updates go to …" popover):
  `updatesToggled` and `updatesPopoverShown` are no longer sent.
- No Archive on people's own feedback: the thread's ⋯ has Edit and Delete only, and My feedback
  has no Archived list, Restore or "Archived" toast. Anything archived with an older version shows
  in My feedback again, with the rest. `feedbackArchived` and `feedbackRestored` are no longer sent.
- My feedback's items show the status (or "Fixed Dec 18" once it's fixed, "Released Dec 18" for
  an idea) and when they were sent, then one line at most: "1 new reply", "Does it work for you?"
  for a fixed one, or else the team's latest reply, quoted (from servers that send it). On a phone,
  its sheet closes with ✕ at the top right.
- The comment field's Screenshot is a switch: one click turns it off (the word stays, struck
  through) and one click turns it back on, for that comment only. "Send without the screenshot?"
  and the screenshot review are gone, with `screenshotReviewed`, `screenshotRemoveAsked` and
  `screenshotRemoveCancelled`; turning it back on sends `screenshotAddedBack`.
- Types: the events no longer sent (`screenshotReviewed`, `screenshotRemoveAsked`,
  `screenshotRemoveCancelled`, `updatesToggled`, `updatesPopoverShown`, `feedbackArchived`,
  `feedbackRestored`) keep their names in `PintivEvent`, and their old `from` and `via` values stay,
  so code that names them still compiles.
- A reply that fails after its thread closed shows a notice above the pintiv button, with Open
  (that thread, opening pintiv first when it's closed) and ✕, until one is pressed
  (`replyNoticeShown`, `replyNoticeOpened`, `replyNoticeClosed`).
- "Is this fixed for you?" asks "The team changed this in 3.3. Does it work for you?" with "Yes, it
  works" and "Not yet" only; ✕, Esc or a click outside still mean "not now", as before. "Not yet"
  asks "What's missing?", and Yes thanks with "Thanks! The team will see that it works."
- "Not yet" shows the screen that goes with the reply under "Attach this screen" ("This is what
  the team gets"), with "Hide something": pin mode's drawing with Hide picked, Done back to the
  preview with the boxes on it. The boxes are burned into the image before upload, and only that
  copy is sent or kept (`reporterAskPreviewShown`, `reporterAskHideOpened`, `reporterAskAreaHidden`
  with `count`, `reporterAskPreviewFailed`). It loads from `pintiv-ask-preview.js` the first time.
- Your own feedback's upvote box shows in its thread and on its hover card, with other people's
  count (0 until someone upvotes), never as upvoted, and isn't a button: a click does nothing.
- On a phone: the comment sheet has a grab handle, a taller field and text links (Images,
  Screenshot, Draw) with a Send button; the Sent toast reads "Sent. Tap anywhere for another.";
  a thread's sheet leaves the page undimmed and closes with a swipe down (`sheetSwipedDown`).
- A reply that didn't send says "Couldn't send. Try again." in red under the field, as designed.

### Fixed

- A reply is posted once. Each reply carries one `Idempotency-Key`, made at its first Send and
  sent again with every Send of the same text and images (a new one when they change), so a reply
  sent again after a lost connection is never posted twice. The answer to "Is this fixed for you?"
  does the same, also when it's sent later from the saved queue. A key the server already has
  (`409 idempotency_key_reused`) counts as sent, never as "Try again", but only for a key the same
  person already sent with that same reply; for anyone else it's a failure, and the next Send gets
  a new key.
- A reply typed and not sent is kept, in memory only, for its thread and its person: closing the
  thread, opening another pin or pressing Esc doesn't lose it, and it's back when the thread opens
  again. A reply that fails after its thread closed says so ("Your reply wasn't sent. It's kept in
  its thread to send again.") and stays in its thread's box. Kept replies are forgotten on
  `reset()`, when someone else signs in, and when feedback is turned off (`isEnabled = false`, or
  the project's settings). A person whose identity token pintiv can't read (not a JWT, or no `sub`)
  is told apart by the token itself: their text is kept while the token stays the same, and each
  other token is another person.

## [0.8.0] - 2026-12-25

### Privacy and consent

- The boxes of a sign-in or verification code typed one digit per box are masked at every
  Screenshot privacy level, "Hide nothing" included, as a field marked `one-time-code` always was:
  boxes whose own words say they hold a code, numeric boxes of one or two characters, and groups
  of four or more boxes of one or two characters (two or more beside a `one-time-code` box).
- `pintiv.isEnabled = false` stops every upload, also with feedback open: a send held for Undo or
  on its way, the outbox's flush, replies, edits, reactions, upvotes, the similar-feedback lookup
  and pintiv's own error reports. What they carried stays saved and goes once pintiv is on again.
  `identify()` sends nothing while it's off: no request for settings, no saved feedback.
- A send refused because the person's sign-in ran out (`401`) is kept, and the person is told,
  also once feedback has closed. It goes as soon as the site signs the same person in again with
  a fresh token (`identify()`, or a later page with the new token), without waiting out a pause
  (three times in a row at most: when each new sign-in is refused too, it waits as other saved
  feedback does).
  A reply refused that way stays in its thread's box for that person. To tell a new sign-in from
  the refused one, the browser keeps 12 hex digits of a hash of the refused sign-in beside the saved
  feedback, never the token.

### Added

- `pintiv.holdsPrompts` (true or false, false by default, for this page only), beside `isEnabled`:
  while it's true, pintiv shows nothing on its own ("Is this fixed for you?", the button's
  first-hover tip, the "Saved feedback sent" pill). What the person opens still opens, the button
  stays, sending and counts go on. Set back to false, a held "Is this fixed for you?" shows a second
  later.

### Changed

- Saved feedback that can't go waits on its own (30 seconds, doubling up to 30 minutes, and 10
  seconds after an `online` event), across pages and tabs, and goes after the others: it's never
  tried about once a second, and never holds the others up.
- "Is this fixed for you?" waits, with no code, while the site shows something over its screen or
  the person is typing in it: an open modal `<dialog>`, a visible `aria-modal="true"` element, or
  the focus in a text field, outside pintiv's own elements. Looked at only when the ask may show;
  once nothing holds it, it waits one more second, so it doesn't open between two screens. A held
  ask isn't reported shown, so it comes back on a later page. A card already open stays open when
  a hold starts.
- The npm package's page-load part (`index.js`) no longer shares a chunk with the feedback UI: it
  loads on its own, as the script tag's `pintiv.js` does, and imports the UI, Where users may get stuck
  and the change signal only when they're used.
- Sizes: what loads with the page is smaller (`pintiv.js` 10,077 B gzipped, from 10,141 B in 0.7.0;
  the npm package's page-load part 9,850 B, from 10,210 B); the feedback UI, loaded on the first
  open, is about 1.8 KB gzipped larger.

### Fixed

- A masked field in a sticky header stuck at the top of the page is masked where the screenshot
  draws the header, with no second black box over the page that was under it.
- A site's `onEvent` that calls `reset()`, `open()` or `isEnabled` from inside pintiv's own events
  no longer loops (`savedReportExpired`), opens feedback while off (`opened`), or loses its open
  (`closed` during `reset()`).

## [0.7.0] - 2026-12-24

### Added

- Changes made in the dashboard show on pages already open within seconds, with nothing to reload
  or reopen. While the page is visible, one tab of the site keeps one request open to pintiv's API
  (`GET /v1/sdk/config/changes`), answered when something changes or after about 25 seconds, and
  tells the site's other tabs (a Web Lock and a `BroadcastChannel`); each visible tab then asks for
  its settings again with `If-None-Match` (a `304` keeps them), as it does when the tab comes back. A
  hidden tab sends nothing. The code is its own file, `pintiv-live.js` (about 2 KB gzipped, beside
  `pintiv.js`; a chunk of the npm package), loaded only when pintiv's API offers it. With the API's
  switch off, or in a browser without Web Locks or `BroadcastChannel`, changes show when the tab comes back or feedback
  opens. The README says when the request is open and what a Content Security Policy needs.
- Scrolling in pin mode: "↑ n above" and "↓ n below" count what's scrolled away as the page (or a
  list or carousel in it) scrolls, and the "Tap anywhere to leave feedback" hint hides while a
  finger is down and comes back once the scroll has settled. A drag never drops a pin.
- ← → in an open thread step through the pins in screen order (top to bottom), and each step, like
  "↑ n above" and "↓ n below", scrolls that pin to the middle of the screen (smoothly, or at once
  with reduced motion) and opens its thread.
- New event: `pinModeScrolled` (`axis`: `x` or `y`), once per scroll of the page under pin mode,
  when it has settled; never for pintiv's own scrolls.

### Changed

- New settings apply at once, wherever they arrive from: the pintiv button, pin mode (its tint and
  border), the pins and an open thread take new Branding colors, statuses and display where they
  are. Feedback or pins turned off in the dashboard wait until nobody is typing (a comment, images,
  a reply, an edit or a send under way), then feedback closes or only your own pins stay.
- On a phone, while a new pin's comment field is open, a drag on the page no longer scrolls it: the
  pin stays on what it points at.
- The online send toast is drawn as the approved design: "Sent" with Undo, no ✕. The upload and its
  retries run out of sight: when the server can't take it now (`408`, `429`, `5xx`, a timeout), the
  feedback is kept and retried quietly, with no "Saved…" pill, now or when it goes. Offline at Send
  and a refused send are as before.
- The "↓ N below" marker keeps 8 px above a toast or the saved pill, never on top of it.
- The pintiv button's disc has a 2 px ring in the color of its mark (white with pintiv's blue).
- Sizes: what loads with the page is a little smaller (`pintiv.js` 10,141 B gzipped, from 10,168 B);
  the feedback UI is about 4.4 KB gzipped larger.

### Fixed

- Pins and the pintiv button stay visible with any accent color. On an accent too light for white
  to show on it (under 3:1 contrast with white), everything pintiv drew in white on a pin is
  pintiv's dark navy instead: the dropped pin's backing and hole, your own pins' ring and mark, the
  number on a filled pin, the "↑ n above" and "↓ n below" markers' text and ring, the fill of
  others' pins, and the pintiv button's mark and ring, from the page's first paint. On any other
  accent, the pins look as before. The pinned element's outline, with any accent, is the accent's
  dashes between two 2 px rings in that edge color (white, or the navy on a light accent), where it
  had a soft white glow outside, so even a white accent shows on a white page.

## [0.6.0] - 2026-12-23

### Added

- "Is this fixed for you?" When the team ships a fix for feedback someone sent (from this browser,
  or as the same signed-in user), and they run that version (the site's `appVersion`), a card above
  the pintiv button asks once: "Your feedback", their own comment (its first 140 characters), a line
  with its date, version and screen ("You sent this Dec 14 · 3.2.1 · Checkout"), its thumbnail,
  "The team fixed this in {version}. Is it fixed for you?", and "Yes, it's fixed", "Still
  happening" and "Not now" (its ✕, Esc or a click outside count as Not now, and so does opening
  feedback while it shows). Never in the page's first 5 seconds (or longer, as pintiv's settings
  say), never while feedback is open (pinning feedback included), never over another pintiv screen,
  and each ask at most once per page. Yes shows "Thanks! The team will see that it's fixed." for 3
  seconds. Still happening turns the card into a short reply: "What's still wrong?" (optional, up to
  1,000 characters), "Attach this screen ({version})" (on; the visible page, masked as every screenshot
  is, with pintiv's own card left out) and "Send to the team". Yes and Still happening go to the
  feedback's thread as the person's reply; Not now only puts the ask off. With no connection,
  answers wait and go later, as feedback does. The card is 360 px wide, follows Appearance and
  branding, is reachable with Tab, and focus goes back to the page when it closes. The ask is kept
  in memory only; `reset()` forgets it. When pintiv's settings carry an ask, the feedback UI loads
  without feedback being opened, to show it.
- The card's date, version, screen and thumbnail come with the ask itself, so they show even when
  My feedback is off; My feedback is read only for an older server that leaves them out. The
  thumbnail loads once per card shown, with no cookies, no identity token and never from the
  browser's cache; if it has expired, is gone or isn't ready (or doesn't load in 15 seconds), the
  card shows without it.
- New events: `reporterAskShown`, `reporterAskAnswered` (`answer`: `fixed` or `still_happening`)
  and `reporterAskDismissed`, never with the comment, the text or the screenshot.
- Every call to pintiv's API (not an error report) now carries the site's `appVersion` as the
  `X-Pintiv-App-Version` header when it sets one. "Is this fixed for you?" needs it: without `appVersion`, the card never shows.
- pintiv button style (App settings › Appearance and branding): with Icon only, the pintiv button
  stays the pintiv icon in every state and never grows into the "Send feedback" or "Done" pill (on
  hover, on focus or while pinning feedback); its tooltip says "Send feedback" ("Done" when on),
  and its accessible name and the shortcut stay. Icon and label, the default, is as before. Nothing
  to change on the site.
- "Powered by pintiv" links to the organization's referral link when pintiv's settings carry one
  (opened in a new tab, with no referrer). Without one, or with Show "Powered by pintiv" off, it is
  as before.

### Changed

- 👍 is an ordinary reaction on every message, the feedback included: picking 👍 on someone's
  feedback (in the emoji picker, its Frequently used row, its search or a chip) adds or takes back
  a 👍 chip, with its own count, and counts toward the message's 20 different emoji. It no longer
  upvotes: only the upvote box (and the similar-feedback line) does, and its count is the upvotes
  alone. The 👍 chip now shows on the feedback in the hover preview and in "Your feedback" after
  Send too. Picking 👍 sends `reactionAdded` or `reactionRemoved` (`emoji` 👍, `on` `feedback`);
  `pinUpvoted` and `pinUnupvoted` now come only with `from` `box` or `similar` (never `picker`), so
  a site that counts `pinUpvoted` may see fewer than with 0.5.0.
- A pin you send looks sent at once: no pulse and no "Sending…" on it; the upload and its retries
  happen out of sight. When the browser was online at Send but pintiv couldn't take the feedback,
  pintiv tries again quietly (after 5, 15, 30, 60 and 120 seconds), then sends it as it sends saved
  feedback; the pin keeps looking sent, and "Saved on your device. We'll send it when you're back
  online." shows once. A pin shows something only when the send is refused ("Couldn't send") or
  was saved offline.
- A pin you just sent opens its thread at once on a click, with Edit, Archive (when on) and
  Delete, before pintiv's server has it. Delete there works as Undo during Undo's 5 seconds; during
  the upload the pin goes at once and the feedback is deleted once it arrives.
- Your own pin's hover shows its hover card, as any pin's does (no upvote box on your own
  feedback), ending "Click the pin to reply · Drag it to move"; "Your pin · Drag to move" is gone.
- Threads open at once from what's already known, with no loading text (screen readers still hear
  "Loading"); replies and reactions fill in as they arrive. Reply shows from the start and sends
  once the thread is in. "Couldn't load this thread." with Try again shows only if loading fails
  twice. When pinning feedback starts, the threads of the first 3 pins on screen are fetched ahead,
  and a thread fetched for the hover card is reused for 60 seconds.
- Drawn marks in any color (red, orange, yellow, green, blue, black, white or a custom color) are
  sent as marks, so a drawing no longer limits the screenshot to the viewport: only Hide is painted
  into the screenshot (and then only the viewport goes). The `sent` listener's `thumbnail` has Hide
  areas burned in, never drawn marks. Needs a server that takes every mark color.
- Smaller on open: the parts most opens never use (a pin's thread, My feedback, the filters,
  Sample feedback, the drawing tools and preparing an attached image) load the first time each is
  used, from files of their own (`pintiv-thread.js`, `pintiv-my-feedback.js`,
  `pintiv-filters.js`, `pintiv-samples.js`, `pintiv-drawing.js` and `pintiv-images.js` beside
  `pintiv.js`; chunks of the npm package). If one can't load, pintiv says so ("Couldn't load
  this. Try again.", "Couldn't load this thread." or "Couldn't load your feedback.") and the next
  try loads it. With a strict CSP, a `script-src` that lists files rather than the origin needs
  them all. What loads with the page is unchanged.

### Fixed

- Screenshots draw the page's icon fonts (such as Material Symbols, or a font of private-use
  icons) as icons, not as their names in words. When a screenshot is taken, the capture reads the
  page's `@font-face` rules and fetches again, with CORS, the stylesheets it can't read and the
  font files the page already loaded (usually from the browser's cache, with no Referer and no
  cookies cross-origin), at most 24 faces, 6 MB a file and 12 MB in all, within 4 seconds; nothing
  runs at page load. A font it can't fetch (a CSP or a host without CORS headers) isn't drawn: its
  text draws in a fallback font and its icons are left out, their place kept empty, never drawn as
  words. With a strict CSP, `connect-src` should list the origins of the page's stylesheets too.
  The README says what's fetched again (Content Security Policy). The feedback UI is about 2.7 KB
  gzipped larger.
- The Team label in a thread is readable in the dark theme (light text on a dark violet chip,
  whatever the accent color).

## [0.5.0] - 2026-12-17

- People can move their own pin. Before Send (on a computer), hovering the new pin shows "Drag to
  move your pin": the comment field and the element's outline go with it, and on release it points
  at the element under it (Esc during the drag puts it back). While pinning feedback, their own
  sent pins show "Your pin · Drag to move" on hover: drag one (it saves on release), or move it 8 px
  a press with Shift + arrow keys (it saves 1 second after the last press). The move is saved
  (`PATCH /v1/sdk/feedback/{id}/pin`) on the screenshot as it was taken. "Pin moved" then shows
  with Undo for 5 seconds (Undo says "Pin put back" to screen readers); if the move fails, the pin
  goes back with "Couldn't move your pin. Try again." Only your own feedback's pins move. New
  event: `pinMoved` (`when`: `before_send` or `after_send`; `by`: `drag` or `keyboard`), never with
  the feedback, its ID or where the pin went.
- People can drag the pintiv button anywhere on the page (mouse, pen or touch: a press that moves 4
  px or more; less is a click, as before), or move it with Shift + arrow keys while it has focus. On
  release it sticks to the nearer side, 24 px in, at the height let go, 24 px or more from the top
  and bottom. It's kept per app in that browser's `localStorage` (a key from a hash of the project
  key) and wins over `position`; a smaller window keeps it on screen. The first hover in a browser
  shows "Click to comment · Drag to move"; hovering no longer opens the "Send feedback" pill (focus
  still does, and "Done Esc" while on). The chooser opens below a button moved into the top half.
  New event: `pintivButtonMoved` (`side`, `by`), once per drop.
- The text cursor in pintiv's fields (the comment, a reply, an edit and the emoji search) takes
  the field's own text color, in the light and dark themes with any accent color, instead of
  pintiv's blue.
- Offline feedback in new words: the Send toast, the Saved pill and a saved pin say "Saved on your
  device. We'll send it when you're back online." (was "Saved. Sends when you're back online.").
  Once sent, the pill says "Saved feedback sent" or "2 pieces of saved feedback sent". My
  feedback's waiting cards say "We'll send it when you're back online" ("2 pieces of feedback
  waiting to send" to screen readers), and Discard asks "Discard this feedback?". The note in the
  comment field while offline is unchanged.
- Archive: ⋯ on your own feedback in a thread offers Archive. It hides that feedback for this
  person only (the team keeps it as it is, and others still see its pin): the thread closes, the
  pin leaves the page, and "Archived. It's in My feedback › Archived." shows with Undo for 5
  seconds. My feedback no longer lists archived feedback and ends with "Archived (n) ›": that list
  says how long items stay ("Kept here 90 days, then off your list. The team still has them.", 30
  days on Free), and each item has the day it was archived, "On your list until …" and Restore,
  which puts it and its pin back. Archive shows only when My feedback is on for that person: with
  it off, there'd be no way to get archived feedback back. Requests: `POST` and
  `DELETE /v1/sdk/me/feedback/{id}/archive`, and `GET /v1/sdk/me/feedback?archived=true`. New
  events: `feedbackArchived` (`from`: `menu`) and `feedbackRestored` (`from`: `toast` or
  `my_feedback`), never with the feedback or its ID.
- Edit and Delete in a thread: ⋯ on your own feedback or reply shows Edit only while the server
  says it can still be edited (the thread's `editable`): not once the team replied (a private reply
  too) or set a status. Before, Edit stayed until a team reply came after it, and saving after a
  status change or a private reply failed with "The team has replied, so this can't be changed
  now." With a server older than `editable`, Edit works as before. Your own feedback can now be
  deleted after the team acted on it: its ⋯ keeps Delete (and Archive) without Edit, where in 0.4.0
  the ⋯ went away. Your replies keep the old cut-off: no Edit or Delete after a team reply.
- Where users may get stuck: when the project's plan includes it (pintiv's settings say
  `stuckSignals`) and `usageAnalytics` is on, pintiv counts per screen rage taps (3 or more taps
  within 1 second within 40 px), taps with no response (on something that looks tappable where
  nothing happens within 600 ms) and repeated backtracking (moves back and forth between the same
  two screens, 3 or more within 60 seconds), and sends the counts once per finished UTC day (`POST
  /v1/sdk/stuck-signals`), at most once: no screenshots, recordings or text, never a page's path, a
  tap's position or a user ID. Screens are the names `setScreen` gives: name them by route template
  (`/users/:id`) or a name, never the page's own path. Elements are named by `data-pintiv-id`, `id`
  or their tag and role. Its code is a chunk of its own (`pintiv-stuck.js` beside `pintiv.js`;
  `ui-stuck.js` in the npm package), loaded only then; nothing more runs at page load. `reset()` and
  `usageAnalytics: false` delete the counts not sent, as does a config without `stuckSignals`.
  Nothing is sent offline or with Data Saver on: the counts wait in this browser's storage for up to
  7 days, and a day the server answers with 429 or a 5xx is tried again later, up to 3 times. New
  events: `stuckSignalsSent` (`count`: the day's screens) and `stuckSignalsDropped` (`reason`:
  `old`, `retries`, `refused` or `lost`). With a strict CSP, `script-src` covers `pintiv-stuck.js`
  as it covers `pintiv.js`.
- Sample feedback: each time a team starts pinning feedback with a sandbox key (`pk_test_…`)
  while `GET /v1/sdk/config`'s `sandboxSamples` is true (the app has no test feedback yet), it
  shows three sample pins, each tagged Sample, and "Samples · sandbox key only" above the bar, with
  the usual tip. A sample's thread, a card beside its pin (on a phone too), shows "Love this app!"
  with 🔥 3 and an add-reaction button, "Could this screen have dark mode?" with its upvote at 12,
  or "Where do I change my username?" with a reply from the app's name (the config's `appName`),
  tagged Team. The team's own pin and comment are real test feedback, sent as any other; after
  Send, "Your feedback" opens beside the pin: a 🔥 lands on it at about 1 s and "Thanks for the
  feedback! 🙌" from "{app name} team", labeled Sample reply, at about 2 s, with "Your users get
  this when you reply." as its own pill under the card (said to screen readers too). Undo takes
  them back with the feedback, and a click on the page drops the next pin at once. Never with a live
  key, whatever the config says.
- Sample feedback is on screen only: no request, nothing stored, nothing in what's sent; tapping a
  sample's reaction, add-reaction button or upvote changes the screen alone. On "Your feedback", the
  add-reaction button and their own reactions are the feedback's, sent and counted as in its thread
  (a reaction given before the feedback is in goes once it is). New counts: `sandboxSamplesShown`,
  `sandboxSampleOpened` (`sample`: `1` to `3`) and `sandboxSampleReplyShown` (stored as
  `sandbox_samples_shown`, `sandbox_sample_opened` and `sandbox_sample_reply_shown`).
- They show only on a page where pinned feedback has nothing else to show: no numbered pins and
  none of the visitor's own from earlier visits. Until the page's pins are known the samples wait;
  when pins arrive later the samples, their label and an open sample go and the pins show (and they
  come back if the page is empty again). The team's own Sends made while they show keep them.
  `sandboxSamplesShown` counts once each time someone starts pinning feedback, only when the
  samples actually show.
- Password fields (`input[type=password]`) and one-time-code fields (`autocomplete="one-time-code"`)
  are covered in every screenshot at every Screenshot privacy level, Hide nothing (`none`) included.
  Nothing else changes at Hide nothing: card fields, `data-pintiv-mask` marks and `mask` selectors
  still show as they are.
- A password field a show-password toggle turned into text stays covered at every level, Hide
  nothing included: one that was a password field on the page since pintiv first opened (from the
  first open on, pintiv notices a password field whose `type` changes, or one a toggle replaces with
  a text field), or one that says it holds a password (`autocomplete` `current-password` or
  `new-password`, or a password-like name or id), so one revealed before pintiv opened is covered
  too. Before, a shown password with no password-like name was drawn at every level.
- Page errors: each console error and failed request has its secrets and personal data (tokens and
  keys, emails, card numbers) replaced by `[hidden]` as it's recorded, not only when feedback sends,
  so the last 20 console errors and the last 20 failed requests kept in memory never hold them. A
  console message is now hidden before it's cut to 500 characters, not after, so a value across the
  cut is hidden whole; a message cut there ends in "…". Request paths are sent as before.
- `pintiv.on('sent', listener)`: called once for each piece of feedback this page sent, when
  pintiv's server has it, with what a page needs to show "Your feedback arrived"
  (`PintivSentReport`): `id`, `title` (the comment's first line, at most 120 characters), `element`
  (such as `button#export-csv`), `page` (the path only), `browser`, `os`, `window` (`{ width, height
  }`) and `thumbnail` (a JPEG data URL at most 320 px wide, made from the masked screenshot that was
  uploaded, Hide areas and painted marks burned in; null without one). Returns the function that
  stops listening. It sends nothing to pintiv and is no `onEvent` event; what a listener throws
  stays in it. Not for feedback sent on a later page load.
- `from` in `feedback()`, `pinHere()` and `pointOut()` also takes an element's id
  (`pintiv.feedback({ from: 'report', placement: 'settings' })`), as if the element were passed; an
  id with no element on the page is no `from`. Passing the element works as before.
- Pinned feedback's tools move to the bottom: a dark floating bar left of the pintiv button, which
  stays open as "Done Esc" ("Done" on a phone) and ends pinning feedback. Nothing sits across the
  top any more, and the page is no longer pushed down (fixed and sticky elements stay where they
  are). The bar holds Comment (the pin), Arrow, Box, Pen, Highlight and Hide, Undo, one color
  button, Mine · All and the filter, whose popover opens upward. The ✕ leave button, the "✎ Draw"
  button and the separate drawing toolbox are gone. A tip above the bar ("Click anywhere to comment,
  or pick a tool and draw.") fades after the first pin or mark, and shows "Pin 2 of 5 · ← → to step
  through · Esc to close" in a thread; "Sent" shows there too. On a phone, the filter sits top right
  with Mine · All in its sheet, and "↓ n below" sits above the bar.
- Drawing from the bar: with a tool picked, a drag draws a mark, drops a pin where it began and
  opens the comment field beside it, with the cursor in it; Enter sends it with the drawing. The
  tool stays picked after Send. Ctrl+Z (⌘Z) takes the last mark back.
- One color button, with red, orange, yellow, green, blue, black, white and "Custom color…"; the
  last color is kept in this browser (`localStorage`, `pintiv.drawColor`). Red, yellow, blue and
  white marks are sent as marks (the API's mark colors); orange, green, black and custom-colored
  marks are painted into the screenshot instead, which is then the viewport only, as with Hide.
- The comment field opens with the cursor in it and shows "↵ to send" (computers); Enter sends,
  Shift+Enter adds a line. Esc closes a thread, the hover card, the color menu or the comment field
  first, then stops pinning feedback.
- Events: `pinModeToolPicked` (`tool`: `comment`, `arrow`, `box`, `pen`, `highlight` or `hide`;
  only when picked in the bar) and `pinModeColorChanged` (`kind`: `default` or `custom`; never the
  color). `pinsScopeChanged` and `pinsFiltersApplied` carry `from` (`bar`, or `top_right` on a
  phone). `toolboxOpened` and `toolboxClosed` are no longer sent.
- One call for every Send feedback button: `pintiv.feedback({ from, placement })`, or
  `data-pintiv-feedback="<placement>"` on any element (no code). What each button does is set in the
  dashboard (App settings › Buttons & triggers › Feedback buttons: where the pin goes, and whether
  to ask first), so a button changes with no change to the site. The open's settings request names
  the button (`X-Pintiv-Placement`); an invalid name is ignored (the default applies) with a console
  warning on a local host. The pintiv button and the keyboard shortcut point on the page, asking
  first when the default does. `open()` is `feedback()` with no name. `pinHere()` and `pointOut()`
  keep their fixed behavior. With an older server (no `buttons`), the older setting decides, as
  before. The `opened` event's `entry` adds `placement`, and `opened` and `chooserShown` carry
  `placementNamed` (never the name).
- Appearance and branding, set in the dashboard (nothing to change in the app): the theme forces
  pintiv's own UI light or dark (System follows `prefers-color-scheme`, as before), and each theme's
  accent color replaces pintiv's blue in pintiv's UI (pins and the button, primary buttons, links
  and switches, selection, the drawing tools' selected tool), with white or near-black text on it,
  whichever has more contrast. No color keeps pintiv's blue. It never touches the page's own styles,
  and applies the next time feedback opens.
- The pintiv button is in the accent color from Appearance and branding from the moment the page
  loads, light or dark as the visitor's setting (or the theme Appearance and branding sets) says,
  with white or near-black on it: it no longer shows pintiv's blue until feedback first opens. Its
  colors come with the settings the page already fetches; the page-load script is a little smaller
  than before (the emoji check now loads with the rest of the UI).
- The button can sit in either bottom corner: `position: { corner, x, y }` in `init`
  (`corner` `'bottom-right'`, the default, or `'bottom-left'`; `x` and `y` in px from that corner's
  edges, whole numbers from 0 to 400, 24 by default), or `data-position`, `data-offset-x` and
  `data-offset-y` on the script tag. An invalid value falls back to that field's default. The
  button's pill, the chooser and My feedback open toward the middle of the page. A second `init`
  with the same key may move the button.
- Anonymous counts of pintiv's own feedback flow: the SDK sends pintiv the events `onEvent` gets
  (with the time since feedback opened, how it opened, how many screenshots it has and the step a
  close left; never text, screenshots, page URLs, screen names or user IDs) to
  `POST /v1/sdk/events`, in memory only and in batches (every 10 seconds, when feedback closes and
  when the page is hidden). On by default; `usageAnalytics: false` in `init` (or
  `data-usage-analytics="false"` on the script tag) sends none. See "What pintiv counts" in the
  README.
- Screenshot privacy: what pintiv masks follows the app's setting in the dashboard (App settings ›
  Privacy › Screenshot privacy). "Hide sensitive fields" (`standard`, the default) masks as before:
  password and card fields, `data-pintiv-mask` and the `mask` selectors. "Hide passwords and card
  details only" (`secure_fields_only`) masks password and card fields and ignores `data-pintiv-mask`
  and `mask`. "Hide nothing" (`none`) masks only password and one-time-code fields (see above). The
  level is read as each screenshot is taken, so a change applies to an open page from its next
  settings refresh, with no reload; a level the SDK doesn't know is `standard`. The Hide tool works
  the same at every level. Each submission says which level its screenshot was masked at. No change
  to the public API.
- Other people's feedback, in threads and the pin preview, is credited to "App user" (a reply,
  "Another app user") instead of "A tester" ("Another tester") when the server gives no name. A
  person your site identified still shows by name.
- The pin dropped while commenting is a 32 px pin over a white backing with a 2 px white edge, so
  its center shows white on any page instead of the page behind it. With an accent color from
  Appearance and branding, the pin takes the accent and its edge and center stay white. A comment
  field opened above a pin no longer covers it.
- Docs: the README describes what commenting does today: "Sent" with Undo for 5 seconds (what
  sends early, what Undo brings back; replies have none), reactions (any emoji from the picker, on
  the feedback and every reply, up to 20 different on a message; 👍 on the feedback is the upvote)
  and images (up to 3 on a comment or a reply; the formats and limits taken; re-encoded in the
  browser at 2,048 px at most, so EXIF and its GPS location never leave it). No code change.

## [0.4.0] - 2026-12-10

- People your site identifies: with a `name` in the identity token, other people see the name the
  server gives (as the project's Names on pins setting shapes it) on their pins and threads, with
  a round avatar of its initial. With an `email`, the comment field's Updates switch starts on and
  the team's replies go to that email with no sign-in: clicking it shows "Updates go to <email>",
  and clicking that turns updates off for this feedback. New events `updatesPopoverShown` and
  `updatesToggled` (with `on` and `via`), never with the email or a name.
- Types: `PintivEventProperties.on` may now also be a boolean (on `updatesToggled`), and `via`
  has two more values, `app` and `pintiv`. A handler that reads `on` or `via` as before should
  narrow by the event's name first.
- With `identify`, the request for the project's settings carries the identity token too.
- pintiv keeps its own errors inside: when its code hits one (in a call of yours, its button, its
  listeners or its feedback UI), everything pintiv shows closes and its button hides until the
  next page load, and the page never breaks. pintiv sends itself one short report per kind of
  error per page load (at most 10, never retried or stored) with only `platform`, `sdkVersion`,
  `osName`, `osVersion`, `kind` (the error's type), `where` (the part of pintiv), `stack`
  (pintiv's own frames only, never a URL or a path) and `count`: no message, nothing about the
  page and nothing about the person. `diagnostics: false` in `init` (or `data-diagnostics="false"`
  on the script tag) turns the reports off; pintiv still catches its errors and hides its button.

## [0.3.0] - 2026-12-09

The first release on npm.

- Feedback for websites and web apps: a feedback button, a chooser, and pin mode, where people
  drop a pin on a masked screenshot of the whole page (or select an area) and write a comment.
- Three ways in from your own buttons, named as in the iOS and Android SDKs: `open()`,
  `pinHere({ from })` and `pointOut({ from })`.
- Masking in the browser, while the screenshot is drawn: password and card fields, anything marked
  `data-pintiv-mask`, and the selectors passed in `init({ mask })`. Other frames are never drawn.
- Commenting: a one-line field beside the pin that grows as you type, with Send inside; up to
  three images (picked, pasted or dropped, shrunk and stripped of metadata before sending); and a
  toast with Undo after Send, before anything uploads.
- With the features the project turns on: the pins already left on the page, with a preview on
  hover and compact threads with replies, reactions, and editing and deleting your own; pins
  shown while browsing, when the screen has some; drawing on the screenshot; similar feedback
  before sending; and My feedback.
- Small: what loads with the page is under 10 KB gzipped and waits for the browser to be idle; the
  rest loads the first time feedback opens. ESM with type declarations; one runtime dependency,
  bundled.
