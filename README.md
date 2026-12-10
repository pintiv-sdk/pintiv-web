# pintiv web SDK (`@pintiv/web`)

pintiv lets the people who use your website or web app send visual feedback: they click "Send
feedback", drop a pin on a masked screenshot of the page (or select an area) and write a comment.
pintiv delivers it to your team.

- What loads with the page is under 10 KB gzipped and does nothing until the browser is idle; the
  rest (the feedback UI, the capture and the upload) loads the first time someone opens feedback.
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
  appVersion: '2026.12.1',        // your site's release (1 to 64 characters)
  diagnostics: true,              // the default; false turns pintiv's error reports off
});
```

## Or with a script tag

Without a bundler, load the same SDK from pintiv's web app. Paste it before `</body>`; it starts
pintiv by itself:

```html
<script src="https://app.pintiv.com/sdk/web/v1/pintiv.js" data-project-key="pk_test_…" async></script>
```

The calls below are then on `window.pintiv`.

## Three ways to open pintiv

The pintiv button opens feedback by itself. Your own buttons can too, with the same calls as the
iOS and Android SDKs:

| Call | What it does |
| --- | --- |
| `pintiv.open()` | The chooser (or straight to pin mode), as the project's settings say: what the pintiv button does. |
| `pintiv.pinHere({ from })` | Pin mode on the current page at once, with no chooser. `from` is optional: the element the person clicked, usually your button. |
| `pintiv.pointOut({ from })` | On the web the page is already on screen, so the same as `pinHere`: your code reads the same on every platform. |

```ts
document.getElementById('report')?.addEventListener('click', (e) => {
  pintiv.pinHere({ from: e.currentTarget as Element });
});
```

Each does nothing before `init`, while `pintiv.isEnabled` is false, or when the project turned
feedback off. Also: `pintiv.setScreen(name)`, `pintiv.identify(token)`, `pintiv.reset()` and
`pintiv.version`.

## Identify the user, and reset

If your site has its own signed-in users, pass an identity token your backend makes for them:

```ts
pintiv.identify(token); // null forgets it
```

The token is an HS256 JWT signed with one of the project's identity secrets, with the claims `sub`
(the user ID), `iat` and `exp` (at most an hour after `iat`); `nbf`, `orgId`, `orgName`, `name`,
`email` and `tester` are optional. Make it on your backend, never in the browser, and pass a new
one before it expires. The SDK keeps it in memory only.

- **`name`**: other people on your site see it on this person's pins (the hover preview) and threads, with a round
  avatar of its initial, as the project's Names on pins setting shapes it ("Sam R." by default,
  the full name, or "A tester" when it's off). The server works the name out; the SDK shows it as
  it comes. The person sees their own as "You", and the team's replies show the team's name.
- **`email`**: the comment field's Updates switch starts on, and the team's replies and status
  changes go to that email, with no sign-in. A click on the switch shows "Updates go to <email>"
  and "From your <site> account. Click to turn off." ("Tap" on phones; <site> is the page's host
  name without `www.`); a click on
  that turns updates off for this feedback, and the switch turns them back on. Put an `email` in
  the token only when your site has verified that the person owns it. Without one, the switch
  works as before.

Other people never see the email, and neither the name nor the email goes into an event
(`updatesPopoverShown`, `updatesToggled` with `on` and `via`: `app` or `pintiv`), a log or the
browser's storage.

Call `pintiv.reset()` when the user signs out. It forgets the identity token and where their update
emails go, deletes the unsent feedback pintiv keeps for this site, and gives the browser a new
install ID, so the next person starts anonymous and My feedback shows them nothing of the last
person's.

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

## Masking

Masking happens while the screenshot is drawn, in the browser: masked content is never drawn, and
its pixels never leave the page. Always masked:

- password fields and one-time codes;
- card fields (`autocomplete="cc-…"`) and inputs that look like card-number fields;
- anything marked `data-pintiv-mask`, and its contents:

```html
<div data-pintiv-mask>Account balance: $1,024.00</div>
```

- the CSS selectors you pass in `init({ mask })`.

Iframes and embedded web views become a box labelled "Embedded content": pintiv never draws
another frame's content. People can remove the screenshot and send text only.

## Offline

While the browser is offline, a note above Send says "You're offline. Send saves this and sends
it when you're back online." Send then works as usual, and the toast says "Saved. Sends when
you're back online." A send that gets no answer (no network, a timeout), or
`408`, `429` or `5xx` once its retries are spent, is saved the same way ("Saved. Sends when
you're back online." for 4 seconds), and its pin keeps a small cloud-off mark until it's sent.
Any other refusal shows "Couldn't send: <reason>." and is never kept. Saved reports send
themselves, oldest first, each with its own `Idempotency-Key` (so none is ever made twice), when
the browser is back online, when the tab comes back and on the next page load; with the page in
front, "2 saved reports sent" shows for 4 seconds. My feedback lists them at the top, under
"Waiting to send", with Discard (which asks first).

## Content Security Policy

pintiv works under a strict CSP. It needs, beside your own sources:

```
script-src  <the script's origin>
connect-src https://api.pintiv.com <every origin your page loads images, CSS backgrounds and web fonts from>
img-src 'self' data: blob: https://api.pintiv.com
```

- `script-src`: the origin `pintiv.js` and `pintiv-ui.js` load from (with the npm package, your
  own bundle's origin, already allowed).
- `connect-src`: pintiv's API (`https://staging.api.pintiv.com` for staging). The screenshot is
  uploaded to the API, which stores it in pintiv's screenshots bucket: the browser never connects
  to the bucket. The capture also re-reads the page's own images, CSS backgrounds and web fonts
  with `fetch`, which `connect-src` governs: list their origins too (often already there for a
  same-origin site). An origin left out, or one that doesn't send CORS headers, comes out as a
  neutral box in the screenshot, and the browser reports the blocked request to your
  `report-uri`.
- `img-src`, what each part is for:
  - `data:`: the capture draws the page through an in-memory SVG image.
  - `blob:`: thumbnails made in the browser: the previews of images someone attaches before
    sending, and the screenshots of the reports waiting in My feedback. Without it they're
    blank and the rest works.
  - `https://api.pintiv.com`: the images in threads and in My feedback, which pintiv's API serves
    itself (no redirect to another host).
  - `'self'`: your own page's images; keep whatever your policy already allows here.
- With `apiHost: 'staging'` (`data-api-host="staging"`), use `https://staging.api.pintiv.com` in
  both `connect-src` and `img-src`.

pintiv's styles are constructable stylesheets inside its shadow root, so `style-src` needs nothing
added. No `unsafe-eval`, no `unsafe-inline`, no workers. When a strict CSP blocks the capture
library's web-font step, pintiv captures again without the page's web fonts (text then draws in a
fallback font), and doesn't try them again on that page.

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
