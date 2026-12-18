/** pintiv's mark (the pintiv pin), from the approved design: 41 × 49, one filled path. */
export const MARK_PATH =
  'M17.8 47.03C12.99 42.04 5.12 33.46 4.17 32.21C0.83 27.79-0.72 21.65 0.32 17.01C2.22 8.57 8.11 2.41 16.17 0.54C31.53-3.05 45.18 11.96 39.81 26.54C38.64 29.66 36.52 32.81 33.08 36.53C21.89 48.5 21.49 48.88 20.46 48.88C19.7 48.88 19.29 48.61 17.8 47.03ZM12.29 32.56C14.51 30.31 15.73 29.82 19.89 29.58C23.82 29.36 25.4 28.98 27.35 27.71C34.3 23.25 33.29 13.1 25.53 9.44C23.82 8.62 23.5 8.57 20.84 8.57C18.07 8.57 17.88 8.6 15.92 9.57C13.4 10.82 11.63 12.61 10.44 15.17L9.57 16.98L9.49 25.07C9.41 33.43 9.46 33.95 10.49 33.95C10.74 33.95 11.55 33.32 12.29 32.56Z';
export const MARK_BOX = '0 0 41 49';

/** A constructable stylesheet with `css`. */
export function sheet(css: string): CSSStyleSheet {
  const s = new CSSStyleSheet();
  s.replaceSync(css);
  return s;
}
