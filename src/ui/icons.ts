// The UI's icons, from the approved design, as data (built with createElementNS: src/shared/svg.ts).
import { MARK_BOX, MARK_PATH } from '../shared/mark.ts';
import type { Icon } from '../shared/svg.ts';

/** pintiv's pin as "Powered by" draws it (24 × 28). */
export const PIN_PATH =
  'M3.68 20.59C1.95 18.94 0.77 16.81 0.27 14.48C-0.23 12.14 -0.03 9.71 0.87 7.5C1.76 5.28 3.29 3.39 5.27 2.05C7.25 0.71 9.58 0 11.96 0C14.35 0 16.68 0.71 18.66 2.05C20.64 3.39 22.17 5.28 23.06 7.5C23.96 9.71 24.16 12.14 23.66 14.48C23.16 16.81 21.98 18.94 20.25 20.59L12.96 27.6C12.69 27.86 12.34 28 11.96 28C11.59 28 11.24 27.86 10.97 27.6L3.68 20.59ZM5.5 11.29C5.5 9.99 5.9 8.72 6.63 7.65C7.37 6.58 8.42 5.76 9.63 5.29C10.84 4.83 12.17 4.74 13.43 5.04C14.7 5.35 15.84 6.03 16.71 6.99C17.58 7.96 18.14 9.17 18.31 10.45C18.48 11.74 18.25 13.05 17.66 14.21C17.07 15.37 16.14 16.32 15 16.94C13.86 17.56 12.55 17.82 11.26 17.69C9.2 17.47 7.94 18.74 6.63 19.65C6.53 19.73 6.4 19.77 6.27 19.78C6.14 19.79 6.01 19.76 5.89 19.7C5.77 19.64 5.68 19.55 5.61 19.44C5.54 19.32 5.5 19.19 5.5 19.06V11.29Z';

const stroke = (d: string, width: number): [string, Record<string, string | number>] => [
  'path',
  { d, fill: 'none', stroke: 'currentColor', 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
];

export const ICON_CLOSE: Icon = [14, 14, '0 0 28 28', ['path', { fill: 'currentColor', d: 'M2.8 28L0 25.2L11.2 14L0 2.8L2.8 0L14 11.2L25.2 0L28 2.8L16.8 14L28 25.2L25.2 28L14 16.8L2.8 28Z' }]];
export const ICON_PIN_TILE: Icon = [20, 24, '0 0 42 51', ['path', {
  fill: '#fff', 'fill-rule': 'evenodd', stroke: '#040838', 'stroke-width': 2,
  d: 'M21 1C32.05 1 41 10.08 41 21.31 41 34.23 21 49 21 49S1 34.23 1 21.31C1 10.08 9.95 1 21 1ZM21 12.08c-5.02 0-9.09 4.13-9.09 9.23s4.07 9.23 9.09 9.23 9.09-4.13 9.09-9.23-4.07-9.23-9.09-9.23Z',
}]];
export const ICON_BULB: Icon = [18, 24, '0 0 30 40', stroke('M10.9 38.18h8.09M9.9 28.08C5.05 25.25 1.82 20.4 1.82 15.15 1.82 7.88 7.88 1.82 14.95 1.82S28.08 7.88 28.08 15.15c0 5.25-3.23 10.1-8.08 12.93v4.04H9.9Z', 3.6)];
export const ICON_LINK: Icon = [20, 20, '0 0 24 24', stroke('M10 14a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1 1M14 10a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1-1', 2.2)];
export const ICON_SUPPORT: Icon = [20, 20, '0 0 24 24',
  ['circle', { cx: 12, cy: 12, r: 9.5, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2 }],
  stroke('M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17.5h.01', 2.2)];
export const ICON_OUT: Icon = [14, 14, '0 0 24 24', stroke('M1.79 22.21L22.21 1.79M22.21 16.09V1.79H7.91', 3.2)];
export const ICON_CHEVRON: Icon = [8, 14, '0 0 8 14', stroke('M1 1l6 6-6 6', 2)];
/** The Sent note's mark: a green disc with a white check. */
export const ICON_TICK: Icon = [20, 20, '0 0 20 20', ['circle', { cx: 10, cy: 10, r: 10, fill: '#16a34a' }], ['path', { d: 'M5.8 10.4l2.8 2.8 5.6-5.8', fill: 'none', stroke: '#fff', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]];
export const ICON_SEND: Icon = [16, 18, '0 0 16 18', stroke('M8 17V2M2 8l6-6 6 6', 2.4)];
export const ICON_INFO: Icon = [13, 13, '0 0 16 16',
  ['circle', { cx: 8, cy: 8, r: 7, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4 }],
  stroke('M8 7.2V11.5M8 4.6v.1', 1.6)];
export const LOGO_PIN: Icon = [12, 14, '0 0 24 28', ['path', { fill: '#2504fd', d: PIN_PATH }]];
/**
 * The dropped pin, from the approved design's "Feedback pin" component (32 × 32; the pin is 27 × 32,
 * its tip at (16, 32)), in that component's coordinates. Two layers: a white solid pin with a 2 px
 * white edge outside it (the backing: filled, with a 4 px stroke on its edge, half of it outside),
 * then pintiv's blue pin with its speech-bubble hole on top, so the hole shows white, not the page.
 * Each layer is drawn 40 × 44 from (-4, -4), for the edge and the shadow (styles.ts's .pv-pin), and
 * casts the component's shadow: #040838 at 30%, 2 px down. Its blur ("4" in the design) is
 * drawn as drop-shadow's 1.5 px, the closest to the design's own 2x render.
 */
const PIN_OUTLINE =
  'M6.65 23.54C4.71 21.65 3.37 19.21 2.8 16.54C2.24 13.88 2.47 11.1 3.48 8.57C4.48 6.04 6.21 3.87 8.44 2.34C10.68 0.82 13.31 0 16 0C18.69 0 21.32 0.82 23.56 2.34C25.79 3.87 27.52 6.04 28.52 8.57C29.53 11.1 29.76 13.88 29.2 16.54C28.63 19.21 27.29 21.65 25.35 23.54L17.12 31.54C16.82 31.84 16.42 32 16 32C15.58 32 15.18 31.84 14.88 31.54L6.65 23.54Z';
const PIN_HOLE =
  'M8.71 12.91C8.71 11.42 9.15 9.97 9.99 8.75C10.82 7.52 11.99 6.58 13.36 6.05C14.73 5.52 16.23 5.42 17.66 5.76C19.08 6.11 20.37 6.89 21.35 7.99C22.34 9.1 22.96 10.48 23.16 11.95C23.35 13.42 23.09 14.92 22.43 16.24C21.76 17.57 20.71 18.66 19.43 19.36C18.14 20.07 16.67 20.37 15.21 20.22C12.88 19.97 11.46 21.41 9.98 22.46C9.86 22.55 9.72 22.6 9.57 22.61C9.42 22.62 9.28 22.58 9.15 22.52C9.01 22.45 8.9 22.34 8.83 22.21C8.75 22.08 8.71 21.94 8.71 21.79V12.91Z';
const PIN_BOX = '-4 -4 40 44';
/** The dropped pin's backing: white, with the 2 px white edge outside it. */
export const PIN_BACKING: Icon = [40, 44, PIN_BOX, ['path', { fill: '#fff', stroke: '#fff', 'stroke-width': 4, d: PIN_OUTLINE }]];
/** The dropped pin's top layer: pintiv's blue pin, its hole see-through (to the backing). */
export const PIN_MARK: Icon = [40, 44, PIN_BOX, ['path', { fill: '#2504fd', 'fill-rule': 'evenodd', d: PIN_OUTLINE + PIN_HOLE }]];
/** pintiv's mark (the pintiv pin): your pins and the avatars. Colored by `color`. */
export const ICON_MARK = (w: number, h: number): Icon => [w, h, MARK_BOX, ['path', { d: MARK_PATH, fill: 'currentColor', 'fill-rule': 'evenodd' }]];
