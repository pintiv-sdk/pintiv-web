# Changelog

All notable changes to the pintiv web SDK (`@pintiv/web` on npm). Versions follow
[Semantic Versioning](https://semver.org); before 1.0.0, a minor version may change the public API.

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
