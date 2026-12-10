# Changelog

All notable changes to the pintiv web SDK (`@pintiv/web` on npm). Versions follow
[Semantic Versioning](https://semver.org); before 1.0.0, a minor version may change the public API.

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
