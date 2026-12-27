# pintiv web SDK (`@pintiv/web`)

pintiv lets the people who use your website or web app send visual feedback: they click "Send
feedback", drop a pin on a masked screenshot of the page (or select an area) and write a comment.
pintiv delivers it to your team.

- What loads with the page is under 10 KB gzipped and does nothing until the browser is idle; the
  rest (the feedback UI, the capture and the upload) loads the first time someone opens feedback
  (or when "Is this fixed for you?" has a question to ask), and the parts most opens never use (a
  pin's thread, My feedback, the filters, the drawing tools, attached images, the emoji picker)
  the first time each is used.
- No cookies, no `eval`, and nothing pintiv does throws into your page.
- ESM with its own type declarations. Licensed under the [Apache License 2.0](LICENSE).

The source, and this guide, are on GitHub: [pintiv-sdk/pintiv-web](https://github.com/pintiv-sdk/pintiv-web#readme).

## Install

```sh
npm install @pintiv/web
```

```ts
import { pintiv } from '@pintiv/web';

pintiv.init({ projectKey: 'pk_test_…' });
```

Call `init` once, in the browser (not during server-side rendering). A new pintiv project gets a
sandbox key (`pk_test_…`) at once: use it while you integrate. Your bundler puts the UI in its own
chunk, loaded on the first open.

More options:

```ts
pintiv.init({
  projectKey: 'pk_test_…',        // required: the project's publishable key
  mask: ['.account-balance'],     // extra CSS selectors to mask in screenshots
  shortcut: 'alt+shift+f',        // the default; false turns it off
  appVersion: '2026.12.1',        // your site's release (1 to 64 characters), sent with each call
  position: { corner: 'bottom-right', x: 24, y: 24 }, // the default: where the button sits
  diagnostics: true,              // the default; false turns pintiv's error reports off
  usageAnalytics: true,           // the default; false sends no anonymous counts (What pintiv counts)
  onEvent: (event, properties) => {}, // each event's name, with counts and fixed values only
});
```

`position` puts the button in either bottom corner: `corner` is `'bottom-right'` (the default) or
`'bottom-left'`, and `x` and `y` are px from that corner's edges (whole numbers, 0 to 400; 24 by
default). An invalid value falls back to that field's default.

People can move the button too: they drag it, or press Shift + an arrow key while it has focus. It
sticks to the nearer side, 24 px in, at the height they let go, and that spot wins over `position`
on later page loads (kept per app in the browser's `localStorage`). The first hover in a browser
shows "Click to comment · Drag to move". Each move is the `onEvent` event `pintivButtonMoved`, with
`side` (`left` or `right`) and `by` (`drag` or `keyboard`).

`onEvent` gets each event's name with its counts and fixed values (see What pintiv counts). Added in
0.5.0: `pinModeToolPicked` (`tool`) and `pinModeColorChanged` (`kind`: `default` or `custom`, never
the color) for the pinning tools; `feedbackArchived` (`from`: `menu`) and `feedbackRestored`
(`from`: `toast` or `my_feedback`); `pinMoved` (`when`: `before_send` or `after_send`; `by`: `drag`
or `keyboard`); `pintivButtonMoved` (`side`, `by`); and, for Sample feedback with a sandbox key,
`sandboxSamplesShown`, `sandboxSampleOpened` (`sample`: `1` to `3`) and `sandboxSampleReplyShown`.
`pinsScopeChanged` and `pinsFiltersApplied` carry `from` (`bar`, or `top_right` on a phone). None
carries feedback, its ID or a position.
From 0.8.1: `screenshotAddedBack` (the Screenshot switch turned back on), `replyNoticeShown`,
`replyNoticeOpened` and `replyNoticeClosed` (a reply that failed after its thread closed) and
`sheetSwipedDown` (`sheet`: `thread`, a phone's thread sheet swiped closed) are added, with the
Report and Hide events and the updates offer's and bell's (see "What 0.8.1 changes" below and the
CHANGELOG), and `reporterAskAreaHidden` (`count`) and `reporterAskPreviewFailed` for "Is this fixed
for you?"; `feedbackArchived`, `feedbackRestored`, `screenshotReviewed`, `screenshotRemoveAsked`,
`screenshotRemoveCancelled`, `updatesToggled` and `updatesPopoverShown` are no longer sent (their
names stay in the `PintivEvent` type, so code that names them still compiles).

Added in 0.6.0, for "Is this fixed for you?" (below): `reporterAskShown` (the card showed),
`reporterAskAnswered` (`answer`: `fixed` or `still_happening`) and `reporterAskDismissed` (Not now,
its ✕, Esc, a tap outside, or feedback opening while it shows), never with the comment, the text
or the screenshot.

**If you count upvotes with `pinUpvoted`:** from 0.6.0, 👍 is an ordinary reaction on the feedback
as on every reply. Picking 👍 on someone's feedback (in the emoji picker or on a chip) sends
`reactionAdded` or `reactionRemoved` (`emoji` 👍, `on` `feedback`) and no longer upvotes.
`pinUpvoted` and `pinUnupvoted` now come only from the upvote box (`from` `box`) and the similar
feedback line (`from` `similar`), never with `from` `picker`, so they count upvotes alone, and a
site that counted them may see fewer than with 0.5.0.

Added in 0.7.0: `pinModeScrolled` (`axis`: `x` or `y`), once per scroll of the page under pin mode,
when it has settled; never for pintiv's own scrolls.

## Or with a script tag

Without a bundler, load the same SDK from pintiv's web app. Paste it before `</body>`; it starts
pintiv by itself:

```html
<script src="https://app.pintiv.com/sdk/web/v1/pintiv.js" data-project-key="pk_test_…" async></script>
```

`data-position="bottom-left"`, `data-offset-x` and `data-offset-y` on the tag place the button, as
`position` does. The calls below are then on `window.pintiv`.

## What 0.8.1 changes for your site

Nothing to change in your code: no option or call was removed or renamed, the events no longer sent
keep their names in the `PintivEvent` type (so TypeScript that names them still compiles), and the
script tag stays the same. What people see, and the events (`onEvent`) that changed:

- **Report and Hide** on someone else's feedback or reply, and **Hidden people** in My feedback, each
  with Undo or Show again. They load from `pintiv-moderation.js` the first time they're needed.
- **Updates after Send:** the comment field has no Updates switch; someone your identity token gives
  an email for, and who gets none yet, is offered them on the Sent notice ("Want to hear back?"), and
  their own thread has a bell. `updatesToggled` and `updatesPopoverShown` are no longer sent.
- **The Screenshot switch** turns off and on with one click, with no question; **"Is this fixed for
  you?"** asks "The team changed this in X. Does it work for you?", and its "Not yet" shows the screen
  that goes with the reply, with Hide something (`pintiv-ask-preview.js`).
- **No Archive** on people's own feedback; anything archived before shows in My feedback again.
  `feedbackArchived` and `feedbackRestored` are no longer sent.
- **On a phone's browser:** the comment and thread sheets as designed, and a thread's sheet closes
  with a swipe down.

If your site's Content-Security-Policy lists pintiv's script files one by one, add
`pintiv-moderation.js` and `pintiv-ask-preview.js` beside the others (or allow the folder).

## What 0.8.0 changes for your site

Nothing to change in your code: no option, call or event was removed or renamed, and the script
tag stays the same. What's different:

- **Sign-in codes typed one digit per box are masked** at every Screenshot privacy level, as a
  field marked `one-time-code` always was (Masking, below).
- **`pintiv.isEnabled = false` stops every upload,** those under way too, and `identify()` sends
  nothing while it's off. What was on its way stays saved and goes once pintiv is on again.
- **A comment refused because the person's sign-in ran out (`401`) is kept** and goes as soon as
  your page calls `identify()` with a fresh token for the same person (Offline, below).
- **New: `pintiv.holdsPrompts`.** While it's true, pintiv shows nothing on its own ("Is this fixed
  for you?", the button's first-hover tip, the "Saved feedback sent" pill); "Is this fixed for
  you?" also waits by itself while your site shows a modal or someone is typing (Holding pintiv's
  own prompts, below).
- **Saved feedback that can't go waits on its own,** so it's never tried about once a second.
- **Sizes:** what loads with the page is smaller (under 10 KB gzipped; with npm, `index.js` alone,
  sharing no chunk with the feedback UI); the feedback UI, loaded on the first open, is about 1.8
  KB gzipped larger.

## Send feedback buttons

The pintiv button opens feedback by itself. Your own Send feedback buttons use one call, and you
decide in pintiv what each one does (App settings › Buttons & triggers › Feedback buttons), with no change to
your site. Name each button by where it is (its placement), or give it no name to use your default:

```ts
document.getElementById('report')?.addEventListener('click', (e) => {
  pintiv.feedback({ from: e.currentTarget as Element, placement: 'page_header' });
});
```

Or, with no code, `data-pintiv-feedback` on any element (best on a button): a click on it opens
feedback from it.

```html
<button type="button" data-pintiv-feedback="settings">Send feedback</button>
```

- `from`: the button that was clicked, or its id (`pintiv.feedback({ from: 'report', placement:
  'page_header' })`); an id with no element on the page is no `from`. `pinHere` and `pointOut`
  take the same.
- `placement`: 1 to 40 letters, digits, `_`, `-` or `.`. It shows up in pintiv after the button is
  first used with a live key. An invalid name is ignored (your default applies; on a local host
  pintiv warns in the console). Never put a person's name, email or ID in one.
- In pintiv you answer two questions, for your default and for any one button. **Where are your
  buttons?** "On the screens people comment on": the pin drops on the page they're on, right away.
  "In a menu, tab bar or settings": on iOS and Android the pin follows them to the screen they want;
  on the web the page is already on screen, so the pin goes on it too. **Ask first?** On: a short
  menu first ("Point out something", and "Explore ideas" when you set an Ideas board URL). Off: straight to
  pinning feedback.
- What a button doesn't set follows your default. The pintiv button and the keyboard shortcut
  always point on the page the person is on, and ask first when your default does.
  `pintiv.open()` is `feedback()` with no name. With an older pintiv server, every button does what
  the project's older Send feedback setting says.
- `pintiv.pinHere({ from })` and `pintiv.pointOut({ from })` are fixed: use `feedback` to let the
  dashboard decide. Both still start pinning feedback on the current page at once, whatever pintiv's settings
  say.

Each does nothing before `init`, while `pintiv.isEnabled` is false, or when the project turned
feedback off. Also: `pintiv.setScreen(name)` (a route template such as `'/users/:id'`, or a name;
never the page's own path), `pintiv.identify(token)`, `pintiv.reset()`, `pintiv.holdsPrompts` (Holding
pintiv's own prompts, below) and `pintiv.version`.

## Identify the user, and reset

If your site has its own signed-in users, pass an identity token your backend makes for them:

```ts
pintiv.identify(token); // null forgets it
```

The token is an HS256 JWT signed with one of the project's identity secrets, with the claims `sub`
(the user ID), `iat` and `exp` (at most an hour after `iat`); `nbf`, `orgId`, `orgName`, `name`,
`email` and `tester` are optional. Make it on your backend, never in the browser, and pass a new
one before it expires. The SDK keeps it in memory only. While `pintiv.isEnabled` is false,
`identify()` keeps the token and sends nothing: no request goes until pintiv is on again.

**Getting the identity secret.** In pintiv, open App settings › Privacy › User identification
and choose Generate identity secret (owners and admins). pintiv makes the secret (`pis_…`) and shows it
once: copy it to your server (for example as `PINTIV_IDENTITY_SECRET`), never into the browser.
A token signed with it must carry `aud` set to your App ID, shown beside the secret (with
`jsonwebtoken` in Node: `jwt.sign({ sub: user.id, name: user.name, email: user.email },
process.env.PINTIV_IDENTITY_SECRET, { algorithm: "HS256", expiresIn: "1h", audience: "<App ID>" })`,
which sets `iat` and `exp` itself); without it the token is refused. To rotate, choose
Generate a new secret: tokens signed with either secret work until you remove the old one, so switch
your server to the new one first, then choose Remove old secret.

- **`name`**: other people on your site see it on this person's pins (the hover preview) and threads, with a round
  avatar of its initial, as the project's Names on pins setting shapes it ("Sam R." by default,
  the full name, or "App user" when it's off). The server works the name out; the SDK shows it as
  it comes. The person sees their own as "You", and the team's replies show the team's name.
- **`email`**: the team's replies and status changes can go to that email, with no sign-in.
  Someone who gets none yet sees "Want to hear back?" with Get updates on the Sent notice; Get
  updates turns them on for that comment ("You'll get updates by email."). Someone who gets them
  already keeps getting them. The thread of their own feedback has a bell to turn them on or off.
  Put an `email` in the token only when your site has verified that the person owns it. Without
  one, there's no offer and no bell.

Other people never see the email, and neither the name nor the email goes into an event
(`updatesOfferShown`, `updatesOfferTaken`, `updatesOfferIgnored`, `updatesOfferFailed`,
`updatesBellShown`, `updatesBellToggled` with `on`, `updatesBellFailed`), a log or the browser's
storage.

Call `pintiv.reset()` when the user signs out. It forgets the identity token and where their update
emails go, deletes the unsent feedback pintiv keeps for this site, and gives the browser a new
install ID, so the next person starts anonymous and My feedback shows them nothing of the last
person's.

**Contact email: deprecated.** A submission's `contactEmail` field (an email typed in the app) is
deprecated: this SDK has no call that sets it, and pintiv's server accepts the
field and ignores it: it isn't stored, and your team never sees it. To let your team reply, use an
identity token with an `email` claim, or pintiv's sign-in for updates.

## When feedback is sent

`pintiv.on('sent', listener)` calls `listener` once for each piece of feedback sent from this page,
when pintiv's server has it, with what your page needs to show "Your feedback arrived". It returns the
function that stops listening:

```ts
const stop = pintiv.on('sent', (report) => {
  report.id;        // the submission's ID, or null when another tab of your site sent it
  report.title;     // the comment's first non-empty line, at most 120 characters (cut with …)
  report.element;   // the element the pin was on, such as 'button#export-csv', or null
  report.page;      // the page's path, such as '/settings/billing': never the query or the hash
  report.browser;   // such as 'Chrome 131'
  report.os;        // such as 'macOS'
  report.window;    // the window's size then, in CSS px: { width: 1440, height: 900 }
  report.thumbnail; // a small JPEG of the screenshot sent (a data: URL, at most 320 px wide), or null
});
stop(); // no more calls
```

- It fires once for each piece of feedback sent: pinning stays on after Send, so one session may
  send several. Not for feedback that's undone or refused, nor while it waits offline. Feedback
  saved offline fires when it goes while feedback is still on in this page; once feedback is turned
  off, or on a later page load, it goes without firing. Not for feedback sent before `reset()`.
- `thumbnail` is made from the screenshot pintiv uploaded: masked, with Hide areas burned in (drawn
  marks go as marks, never in the image), so it shows nothing the upload doesn't (when the full page went, it's the part
  that was on screen). It's null when no screenshot went (removed, an excluded screen, or the
  capture failed). It's made only while a listener is registered, so register before the send.
- It stays in your page: pintiv sends nothing for it, and it's not an `onEvent` event or one of
  pintiv's counts. What the listener throws, or a promise it returns that rejects, stays in your
  listener and never breaks pintiv.
- `on` works before `init`, and on `window.pintiv` with the script tag. An event other than
  `'sent'` is ignored. A listener added twice is called once; at most the first 50 listeners are
  called.
- `PintivSentReport` is the report's type (`import type { PintivSentReport } from '@pintiv/web'`).

## "Is this fixed for you?"

When your team ships a fix for feedback someone sent (from this browser, or as the same signed-in
user) and they run that version, a card above the pintiv button asks them once: their own comment,
its thumbnail and date, "The team changed this in {version}. Does it work for you?", and "Yes, it
works" and "Not yet" (its ✕, Esc, a click outside or opening feedback mean not now). Never in
the page's first 5 seconds, never while feedback is open and never over another pintiv screen.
"Yes, it works" and "Not yet" go to the feedback's thread as their reply; not now only puts the ask
off. "Not yet" asks "What's missing?" for a few words and, unless they untick "Attach this screen
({version})", a screenshot of the page as it is, masked as every screenshot is, with pintiv's card
left out. With no connection, an answer waits and goes later, as feedback does.

It needs `appVersion` in `init`: from 0.6.0, pintiv sends it with each call to pintiv's API (not
with an error report), as the `X-Pintiv-App-Version` header, so pintiv can tell which version the
person runs. Without
`appVersion` the card never shows. The ask is kept in memory only, and `reset()` forgets it. Its
events are `reporterAskShown`, `reporterAskAnswered` and `reporterAskDismissed` (see Install).

### Holding pintiv's own prompts

Some screens shouldn't be interrupted. `pintiv.holdsPrompts` (true or false, false by default,
for this page only: never kept) holds what pintiv shows on its own:

```ts
pintiv.holdsPrompts = true;  // a purchase or onboarding screen opens
pintiv.holdsPrompts = false; // it's done: a held "Is this fixed for you?" shows a second later
```

While it's true, pintiv shows nothing nobody asked for: no "Is this fixed for you?", no first-hover
tip on the button, no "Saved feedback sent" pill. What the person opens still opens, the button
stays, sending and counts go on, and nothing is deleted. A card already open stays open: a hold
never closes it under someone's finger. Only `true` holds; anything else is false.

pintiv also waits by itself, with no code, while the site shows something over its screen or the
person is typing in it: an open modal `<dialog>` (`showModal()`), a visible element with
`aria-modal="true"`, or the focus in a text field (an input, a textarea or editable content), outside
pintiv's own elements. It looks only when an ask may show, never on each change of the page; once
nothing holds it, it waits one more second and looks again, so it doesn't open between two screens.
A purchase or onboarding screen that is a plain page, with none of these, is what `holdsPrompts` is
for. An ask held to the end of the page was never shown: the server doesn't count it, and serves it
again on a later page load.

## When pintiv hits an error

Nothing pintiv does throws into your page. If pintiv's own code hits an error (in a call of yours,
its button, its listeners or its feedback UI), the error stays inside pintiv: everything pintiv
shows closes and its button hides until the page is loaded again, rather than staying on screen
broken.

pintiv then sends itself one short report per kind of error per page load (at most 10, never
retried and never stored), with only: `platform` (`web`), `sdkVersion`, `osName` and `osVersion`
(from the browser's user agent), `kind` (the error's type, such as `TypeError`), `where` (the
part of pintiv, such as `button` or `capture`), `stack` (pintiv's own stack frames, at most 20:
never your code's, never a URL or a path) and `count`. No message, nothing about the page,
nothing about the person and no screenshot; its only pintiv header is `X-Project-Key`.

`diagnostics: false` in `init` (or `data-diagnostics="false"` on the script tag) turns the
reports off; pintiv still catches its errors and hides its button after one.

## Appearance and branding

Appearance and branding is set in the dashboard; nothing to change in the app. In pintiv's dashboard, App
settings › Appearance and branding sets:

- **Theme:** Light or Dark makes pintiv's own UI (the chooser, the bar, the comment field, pins,
  threads, the drawing tools, toasts and My feedback) light or dark whatever the browser's setting;
  System (the default) follows the visitor's `prefers-color-scheme`, as before. It styles
  only pintiv's UI, inside its shadow root, never your page.
- **Accent color**, one for each theme: replaces pintiv's blue in pintiv's UI: pins and the pintiv
  button, primary buttons (Send, Done), links and switches, selection (selected chips,
  filters and the area you drag) and the drawing tools' selected tool. Text on the accent (a
  button's label) is white or near-black, whichever has more contrast (WCAG);
  where the accent is text or a line on pintiv's own surfaces, it's made darker or lighter as
  needed to stay readable. Pins and the pintiv button stay visible on any page: on an accent with
  under 3:1 contrast with white, what's white on them (your own pins' ring and mark, the number on
  a filled pin, the markers' text, the dropped pin's backing and hole, the pintiv button's mark and
  ring) is pintiv's dark navy instead, and other
  people's pins, white with an accent border elsewhere, are filled navy. With no color set, pintiv
  keeps its blue. "Powered by pintiv" keeps
  pintiv's own logo; when your organization has a referral link, it links there (in a new tab,
  with no referrer).
- **pintiv button style:** Icon and label (the default) or Icon only. With Icon only, the pintiv
  button stays the pintiv icon in every state and never grows into the "Send feedback" or "Done"
  pill; its tooltip says "Send feedback" ("Done" when on), and its accessible name and the
  shortcut stay.

pintiv reads Appearance and branding with the rest of its settings when the page loads, each time
feedback opens, each time the tab comes back, and as soon as they change: while the page is
visible, pintiv hears a change saved in the dashboard within a few seconds and applies it at once,
with nothing to reload or reopen. The pintiv button, pin mode, the pins and an open thread take the
new colors where they are; turning feedback or pins off waits until the visitor has finished what
they're typing (a comment, a reply or an edit), then closes feedback or leaves only their own pins.
The pintiv button is in the accent from the moment the page loads: the settings pintiv fetches
with the page carry the button's colors (the accent for the visitor's light or dark setting, or
for the theme Appearance and branding sets, with white or near-black on it, as above), so it never
shows pintiv's blue first, and it follows the visitor switching between light and dark at once.

To hear changes, one tab of the site at a time keeps one request open to pintiv's API
(`GET /v1/sdk/config/changes`, answered when something changes or after about 25 seconds, then
asked again within a second), only while it's visible: the other tabs hear it from that one (a Web
Lock and a `BroadcastChannel`), and a hidden tab sends nothing. Its code (`pintiv-live.js`, about
2 KB gzipped) loads from the same folder as `pintiv.js` (with the npm package, a chunk of your
bundle) once pintiv's settings, fetched with the page, say the API offers it.

- **Open:** from the page load (once the browser is idle and pintiv's settings are in), while the
  page is visible, in the one tab of the site that holds the Web Lock. Feedback needn't be open.
- **Not open:** in a hidden tab (it lets the request go, and a visible tab takes over); while
  `pintiv.isEnabled` is false; on a domain the project doesn't allow, or after pintiv stopped on an
  error of its own; in a browser without Web Locks or `BroadcastChannel`; and when pintiv's API
  turns it off or refuses it (it then waits for the next settings). After a failed request it waits
  a moment before trying again, longer after repeated failures (at most a minute).
- **Turning it off:** there's no separate `init` option; pintiv's API decides whether it's offered.
  `pintiv.isEnabled = false` closes it, with the rest of pintiv on that page.

Whenever it isn't open, changes show when the tab comes back or feedback opens.

## Masking

Masking happens while the screenshot is drawn, in the browser: masked content is never drawn, and
its pixels never leave the page. By default, pintiv masks:

- password fields and one-time codes;
- card fields (`autocomplete="cc-…"`) and inputs that look like card-number fields;
- anything your code marks private: anything marked `data-pintiv-mask`, and its contents,

```html
<div data-pintiv-mask>Account balance: $1,024.00</div>
```

  and the CSS selectors you pass in `init({ mask })`.

What pintiv masks is set for each app in pintiv's dashboard, in App settings › Privacy › Screenshot privacy; your `data-pintiv-mask` marks and `mask` selectors follow it, with no change to your
code, from the next time feedback opens:

- **Hide sensitive fields** (`standard`, the default): all of the above.
- **Hide passwords and card details only** (`secure_fields_only`): password and card fields only;
  your `data-pintiv-mask` marks and `mask` selectors are ignored.
- **Hide nothing** (`none`): pintiv masks nothing but password fields (`input[type=password]`),
  one-time-code fields (`autocomplete="one-time-code"`) and the boxes of a code typed one digit per
  box, which stay covered at every level. Feedback
  saved offline at this level keeps the rest of its screenshot unmasked, in the browser's
  storage on the sender's own device, until it sends (see Offline).
  A password field a show-password toggle turned into text stays covered too, at every level: one
  that was a password field on the page since pintiv first opened, or that says it holds a password
  (`autocomplete` `current-password` or `new-password`, or a name or id like `password`).

The Hide tool, for the person sending feedback, works the same at every level.

Iframes and embedded web views become a box labelled "Embedded content": pintiv never draws
another frame's content. People can remove the screenshot and send text only.

## Commenting

People comment while pinning feedback: a one-line field beside the pin with Send inside, and, once there's
text, the Screenshot and Images switches (and Draw and Updates, when the project and the person have
them). A pin opens its thread: the comment, its upvote, the replies and a Reply field. It opens at
once from what's already known, with no loading text, and the replies and reactions fill in as
they arrive. A pin you just sent looks sent at once (the upload happens out of sight), opens its
thread at once, and can be deleted at once (during Undo's 5 seconds, Delete is Undo). Hovering
your own pin shows its card, ending "Click the pin to reply · Drag it to move".
While pinning feedback, the page (and any list or carousel in it) scrolls as it does without pintiv:
"↑ n above" and "↓ n below" count the pins scrolled away, a drag never drops a pin, and ← → in a
thread, like the markers, scroll that pin to the middle of the screen and open its thread. On a
phone, while a new pin's comment field is open, a drag on the page doesn't scroll it.

- **Sent, with Undo:** Send closes the field, and a toast says "Sent" with Undo for 5 seconds.
  Nothing of the comment goes to pintiv until then (and then out of sight); a second Send, a new pin, Done, Esc or the
  shortcut turning commenting off, or leaving the page, ends the 5 seconds early and sends it. Undo
  sends nothing and reopens the field at the same pin with the text, the images, the drawing and the
  screenshot as they were (`commentUndone`; `commentSent` never comes for it). Replies send at once,
  with no Undo.
- **Reactions:** any emoji, on the feedback and on every reply (the team's too), from ☺ ("Add
  reaction"): an emoji picker with a search (on the device only), Frequently used and every emoji by
  category, with a skin tone. A reaction shows as a chip, the emoji and its count, once someone gave
  it; yours is outlined, and a click on a chip adds or takes back yours. Up to 20 different emoji on
  a message, 👍 among them like any other, on the feedback too; the upvote is apart, in its own box
  on the feedback, and only that box upvotes. The picker remembers its
  Frequently used and skin tone in `localStorage`; `reset()` removes them.
- **Images:** up to 3 on a comment, and up to 3 on each reply, picked, pasted or dropped: JPEG, PNG,
  WebP, GIF, BMP or AVIF, up to 40 MB (a picked file of another type, such as HEIC or SVG, gets
  "Couldn't add that image."; a pasted or dropped one is ignored). Each is drawn again in the
  browser at most 2,048 px on its longest side and re-encoded as WebP (JPEG where the browser
  can't), under 2 MB. Only the pixels are re-encoded, so the original's metadata (EXIF with its GPS
  location, XMP, ICC profiles) never leaves the browser. Nothing uploads before Send, and a comment
  or reply needs text as well. In a thread, people see the images on their own messages only.
## Offline

While the browser is offline, a note above Send says "You're offline. Send saves
this and sends it when you're back online." Send then works as usual, and the toast says
"Saved on your device. We'll send it when you're back online." A send that gets no answer (no network, a timeout), or
`408`, `429` or `5xx` once its retries are spent, is saved the same way. Sent while offline, its pin
keeps a small cloud-off mark until it's sent; sent while online (the toast said "Sent"), the pin
keeps looking sent, and pintiv tries again quietly after 5, 15, 30, 60 and 120 seconds before it
waits with the rest of the saved feedback: no pill, now or when it goes.
A send refused because the person's sign-in ran out (`401`: the identity token expired) is saved
too, and the person is told "Saved on your device. We'll send it once you're signed in again.",
also when feedback has closed meanwhile; it goes as soon as your page calls `identify()` with a
fresh token for the same person (also on a later page), without waiting out the pause below
(three times in a row at most: when each new sign-in is refused too, it waits as below). A reply refused that way stays in its thread's box for that person
("Your reply wasn't sent: you're signed out. It's kept in its thread for when you're signed in
again."). Any other refusal shows "Couldn't send: <reason>." and is never kept. Saved feedback
sends itself, oldest first, each with its own `Idempotency-Key` (so none is ever made twice), when
the browser is back online, when the tab comes back and on the next page load; with the page in
front, "2 pieces of saved feedback sent" shows for 4 seconds. One that can't go waits on its own
(30 seconds, doubling up to 30 minutes, and 10 seconds for an `online` event; kept across pages and
tabs) and goes after the others, so it's never tried about once a second and never holds the
others up (`localStorage` keeps when each was last tried and how many times in a row, and after a
`401` 12 hex digits of a hash of the refused sign-in, never the token; `reset()` deletes them). `pintiv.isEnabled = false` stops every upload, those under way too: what they carried
stays saved and goes once pintiv is on again. My feedback lists them at the top, under
"Waiting to send", with Discard (which asks first). Saved feedback's screenshot is masked when
it's taken, as the app's Screenshot privacy level says: at "Nothing" it's stored unmasked but for
password and one-time-code fields and a code's boxes, on the sender's own device until it sends.

## What pintiv counts

Unless your site opts out, the SDK sends pintiv anonymous counts of its own feedback flow, so pintiv
can see where people stop and how long each step takes (`POST /v1/sdk/events`, to the API host).
Nothing is counted before someone uses pintiv, and nothing is sent while `isEnabled` is false, while
the project has feedback turned off or while your site's domain isn't allowed.

- **Which steps:** the events `onEvent` gets (pintiv turned on, the chooser, feedback opened, a pin
  placed, the comment field, Send, sent, closed, feedback saved offline and sent later, …), each
  with the time it happened and its own counts and fixed values. While feedback is open, each also
  says how many milliseconds since it opened, how it was opened (`button` for the button,
  `open()` and `feedback()` with no name, `placement` for a named button, never its name,
  `pin_here` or `point_out`) and how many screenshots it has so far (`0`, `1`, `2-3`,
  `4-10` or `11+`); `closed` says the step it was left at (`chooser`, `pin`, `comment`, `draw` or
  `sending`).
- **The random install ID:** each batch carries the project key, the platform (`web`), the SDK's
  version and the same random install ID as pintiv's other calls (made by the SDK and kept in
  `localStorage`: not a cookie, not a device or advertising identifier). pintiv's analytics get
  only a one-way hash of it with the project's ID. `reset()` gives the browser a new install ID and
  drops the counts not sent yet.
- **Never:** comment or reply text, screenshots, page URLs or titles, screen names, search text,
  CSS selectors, user IDs, the identity token or anything in it, email addresses or names.
- **How:** in memory only (at most 100 waiting, the oldest dropped first), sent in batches every 10
  seconds while some wait, when feedback closes and when the page is hidden or closed; a batch
  that fails is tried once more, then dropped; at most 60 requests an hour from one page.
- **The opt-out:** `usageAnalytics: false` in `init` (or `data-usage-analytics="false"` on the
  script tag) sends none.
- **Where users may get stuck** is counted apart, per screen, and is the one count that carries screen
  names (the route templates or names you give `setScreen`): see Where users may get stuck, below.
  The same opt-out turns it off.

## Where users may get stuck

When your plan includes it (Growth and up, and the trial), pintiv counts, per screen, where users may
get stuck on your site, so pintiv's dashboard can show which screens and buttons trip people up.
**Counts only: no screenshots, no recordings, no text.**

- **Rage taps:** 3 or more taps (clicks) within 1 second, each within 40 px (40 pt) of the others.
  One run of taps counts once.
- **Taps with no response:** a tap on something that looks tappable (a button or link, an element
  with a button's role, an image, a label in a list row, or anything with a pointer cursor) where
  nothing happens within 600 ms: no navigation, no change to the page (pintiv watches the page's
  DOM, inputs, scrolling and focus for those 600 ms) and no request started. A request is seen
  only once it ends, so the tap is judged up to 5 seconds later. Typing fields and plain text never
  count.
- **Repeated backtracking:** moving between the same two screens 3 or more times within 60 seconds
  (A → B → A → B), counted once, on the screen it started from (A).

**Screens are the names you give with `setScreen`.** Name each screen by its route template, such
as `pintiv.setScreen('/users/:id')`, or by a name such as `'Checkout'`; never by the page's own
path (`/users/jane-doe`, `/search/flu`), which can hold names, slugs or search words. pintiv counts
nothing on a page with no screen named, nor on a screen named exactly as the page's own path (`/`
aside): a route with no parameter (`/settings`) is its own path, so give it a name (`'Settings'`). A screen name must read as a name, as the server checks it: letters, digits, single
spaces and `’ ' _ . - / & ( ) + ,`, a `:` only to start a route parameter (`/users/:id`), at most 6
words, no number of 5 or more digits and nothing that looks like an ID, a token, an email or a web
address; a screen that doesn't is left out of the counts on its own.

**What's kept and sent**, per UTC day and `appVersion`: for each screen, its three counts and the
sessions that showed it; its top 5 elements with their rage taps and taps with no response; and
the sessions this browser had that day. An element is named by its `data-pintiv-id`, else its
`id`, when either is an identifier (letters, digits, `_ . : -`, starting with a letter or `_`, at
most 64 characters, no 7 digits in a row), else its tag and role (`button`, `div:button`). Give the
buttons that matter a `data-pintiv-id` (`<button data-pintiv-id="Checkout.Pay">`). A session ends
after 30 minutes with no tap or screen change. Never: text (what a page shows or people type), a
page's path or URL, a tap's position or time, the order of screens, a screenshot, a user ID, the
identity token or anything about the person. The install ID goes only in the request's header, as
on every pintiv call (for the API's hourly limit), never with the counts.

In pintiv's dashboard, a screen's counts sit beside the open feedback pinned on the same screen
(matched by the screen's name, so name a screen the same for both), and an element's beside
feedback whose pin points at it.

**When:** only while `usageAnalytics` is on (the default), `isEnabled` is true, feedback is on for
the project, your site's domain is allowed and pintiv's settings say the plan includes it
(`stuckSignals`). Its code (`pintiv-stuck.js`, about 6 KB gzipped, from the same folder as
`pintiv.js`; with npm, a chunk of the package) loads only then, once pintiv's settings arrive when
the browser is idle; nothing more runs at page load. Each tap costs a few passive listeners' worth
of work: a few selector checks, and a style read (the cursor) when the element isn't plainly a
button, link or image; a tap on something tappable adds a timer, and pintiv watches the page's DOM
only from its pointerdown to 600 ms later, and its requests until it's judged. The counts wait in `localStorage` (`pintiv.stuck`; the session counter in
`pintiv.stuck.session`, and this tab's recent screens in `sessionStorage`, `pintiv.stuck.moves`,
for repeated backtracking across page loads), at most 10 days and versions, 100 screens a day and 10
elements a screen.

**Sending:** once a day: a finished UTC day is sent the next time the site loads (or when the day
ends while it's open), as one `POST /v1/sdk/stuck-signals` to the API host per day and version, of
at most 60 KB. Each day is sent at most once: it's taken out of the browser's store before it's
sent, sent again only after `429` or a `5xx` (when the server stored nothing; up to 3 tries, after
`Retry-After`, at least 10 minutes), and dropped after a timeout or a lost connection (so a day's
counts may be a little low, never doubled), after any other refusal (counting then stops until
pintiv's settings say it's on again), and when it's older than 7 days. Nothing is sent offline or
with Data Saver on (`Save-Data`); the counts wait. Safari's Low Data Mode has no signal a web page
can read. Tabs share one store and send through the browser's Web Locks, so two tabs never send the
same day.

**Turning it off:** `usageAnalytics: false` (or `data-usage-analytics="false"`) counts and sends
none, and deletes the counts not sent (and the session counter and recent screens); so do pintiv's
settings saying it's off. `reset()` deletes them too, in every open tab. While `isEnabled` is false
nothing is counted or sent, and the code doesn't load. The `stuckSignalsSent` (with `count`, the day's screens) and
`stuckSignalsDropped` (with `reason`: `old`, `retries`, `refused` or `lost`) events say what
happened to each day.

## Content Security Policy

pintiv works under a strict CSP. It needs, beside your own sources:

```
script-src  <the script's origin>
connect-src https://api.pintiv.com <every origin your page loads images, stylesheets, CSS backgrounds and web fonts from>
img-src 'self' data: blob: https://api.pintiv.com
```

- `script-src`: the origin `pintiv.js` loads from. Its other files load from the same folder, so
  the same origin covers them: `pintiv-ui.js` (the first time someone opens feedback), the parts
  loaded the first time each is used (`pintiv-picker.js`, `pintiv-my-feedback.js`,
  `pintiv-samples.js`, `pintiv-filters.js`, `pintiv-drawing.js`, `pintiv-thread.js` and
  `pintiv-images.js`, `pintiv-moderation.js`, `pintiv-ask-preview.js`) and
  `pintiv-stuck.js` (Where users may get stuck) and `pintiv-live.js` (hearing dashboard changes
  within seconds). A policy that lists files rather than the origin
  needs all of them. With the npm package, your own bundle's origin, already allowed.
- `connect-src`: pintiv's API (`https://staging.api.pintiv.com` for staging). The request held
  open for dashboard changes (from 0.7.0) goes there too, as an ordinary `fetch`: nothing more to
  add. The screenshot is
  uploaded to the API, which stores it in pintiv's screenshots bucket: the browser never connects
  to the bucket. The capture also re-reads the page's own images, CSS backgrounds, web fonts
  and cross-origin stylesheets with `fetch`, which `connect-src` governs: list their origins too
  (often already there for a same-origin site). An image from an origin left out, or one that
  doesn't send CORS headers, comes out as a neutral box in the screenshot (a web font: see below),
  and the browser reports the blocked request to your `report-uri`.
- `img-src`, what each part is for:
  - `data:`: the capture draws the page through an in-memory SVG image.
  - `blob:`: thumbnails made in the browser: the previews of images someone attaches before
    sending, and the screenshots of the feedback waiting in My feedback. Without it they're
    blank and the rest works.
  - `https://api.pintiv.com`: the images in threads and in My feedback, which pintiv's API serves
    itself (no redirect to another host).
  - `'self'`: your own page's images; keep whatever your policy already allows here.
- With `apiHost: 'staging'` (`data-api-host="staging"`), use `https://staging.api.pintiv.com` in
  both `connect-src` and `img-src`.

pintiv's styles are constructable stylesheets inside its shadow root, so `style-src` needs nothing
added. No `unsafe-eval`, no `unsafe-inline`, no workers. A web font the capture can't fetch again
(the policy blocks its stylesheet or file, or its host sends no CORS headers) isn't drawn: its text
draws in a fallback font, and its icons are left out (their place kept empty). A request refused
that way isn't tried again on that page. If the screenshot can't be drawn with the page's web fonts
at all, pintiv draws it again without them (text in a fallback font, icons left out) and leaves them
out for the rest of that page.

Under Trusted Types (`require-trusted-types-for 'script'`), pintiv works too: its UI uses no
HTML string sinks. The capture library's one (`srcdoc`, for a sandbox it reads default styles
from) is refused, which the browser reports to your `report-uri`; the capture works without it. Icons drawn from an external SVG sprite (`<use href="/sprite.svg#icon">`) need
another sink (`insertAdjacentHTML`), so under Trusted Types they come out blank in the screenshot,
with one more report.

## Browser support

Chrome and Edge 120 or later, Firefox 121 or later, Safari 16.4 or later.

## Building from source

Node 22 (`.nvmrc`):

```sh
npm ci
npm run build
```

The build writes `dist/esm` and `dist/types`, what the npm package holds.

## Support and license

Questions and problems: support@pintiv.com. The web SDK is licensed under the
[Apache License 2.0](LICENSE); see [NOTICE](NOTICE) for the third-party software it bundles.
