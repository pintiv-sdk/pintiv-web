/**
 * pintiv's mark (the pintiv pin), from the approved design: 41 × 49, one filled path, its points to
 * a tenth of a unit: each within 0.05 of the design's (under a fortieth of a CSS px at the button's
 * 20 × 24 px), so only the antialiasing of an edge pixel can differ, by a shade; fewer bytes.
 */
export const MARK_PATH =
  'M17.8 47C13 42 5.1 33.5 4.2 32.2C0.8 27.8-0.7 21.6 0.3 17C2.2 8.6 8.1 2.4 16.2 0.5C31.5-3 45.2 12 39.8 26.5C38.6 29.7 36.5 32.8 33.1 36.5C21.9 48.5 21.5 48.9 20.5 48.9C19.7 48.9 19.3 48.6 17.8 47ZM12.3 32.6C14.5 30.3 15.7 29.8 19.9 29.6C23.8 29.4 25.4 29 27.4 27.7C34.3 23.2 33.3 13.1 25.5 9.4C23.8 8.6 23.5 8.6 20.8 8.6C18.1 8.6 17.9 8.6 15.9 9.6C13.4 10.8 11.6 12.6 10.4 15.2L9.6 17L9.5 25.1C9.4 33.4 9.5 34 10.5 34C10.7 34 11.6 33.3 12.3 32.6Z';
export const MARK_BOX = '0 0 41 49';

/** A constructable stylesheet with `css`. */
export function sheet(css: string): CSSStyleSheet {
  const s = new CSSStyleSheet();
  s.replaceSync(css);
  return s;
}
