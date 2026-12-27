// The upvote as its own box: an up chevron over the count, at the right of the feedback (the first
// comment). Yours is outlined and tinted in brand; otherwise grey. It's the feedback's upvote (the
// server's `upvotes`), never an emoji chip: a 👍 reaction is a chip of its own, a separate count. The thread's box is a
// button; the hover card, the similar-feedback line and My feedback show the same look read-only.
// On your own feedback the box is always there, in the not-upvoted look (never yours, whatever the
// server says), with the server's count as it is; it isn't a button: plain text for screen readers
// ("0 upvotes"), not focusable, and nothing happens on a tap.
import type { Icon } from '../shared/svg.ts';
import { h, icon } from './dom.ts';

export const UPVOTE_TEXT = {
  upvote: 'Upvote',
  remove: 'Remove your upvote',
  votes: (n: number): string => `${n} ${n === 1 ? 'upvote' : 'upvotes'}`,
} as const;

/** The chevron (10 × 5 in a 12 × 7 box, a 2 px round stroke in the current color). */
export const ICON_CHEVRON: Icon = [12, 7, '0 0 12 7', ['path', { d: 'M1 6l5-5 5 5', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]];

const n0 = (n: number): number => Math.max(0, Math.floor(n) || 0);

/** "Upvote, 12" or "Remove your upvote, 12": the box's label for screen readers. */
export const upvoteLabel = (count: number, upvoted: boolean): string => `${upvoted ? UPVOTE_TEXT.remove : UPVOTE_TEXT.upvote}, ${n0(count)}`;

export interface UpvoteBoxOptions {
  count: number;
  upvoted: boolean;
  /** A button (the thread) or a read-only look (the hover card, similar feedback, My feedback). */
  interactive: boolean;
  /** A smaller, inline version (one line: chevron then count) for lists. */
  compact?: boolean;
  /** Your own feedback: read as text, never upvoted, never a button (`interactive` and `upvoted` ignored). */
  mine?: boolean;
}

/** The box. Interactive: a <button> with aria-pressed; the caller wires the click. */
export function upvoteBox(o: UpvoteBoxOptions): HTMLElement {
  const count = n0(o.count);
  const mine = o.mine === true;
  const cls = `pv-up${o.compact ? ' pv-up-sm' : ''}${o.upvoted && !mine ? ' pv-up-on' : ''}`;
  const kids = [icon(ICON_CHEVRON, 'pv-ic pv-up-ch'), h('span', { class: 'pv-up-n', 'aria-hidden': mine && 'true' }, String(count))] as const;
  // Your own: the count as text for screen readers ("0 upvotes"), the figure shown hidden from them.
  if (mine) return h('span', { class: cls, 'data-pintiv': 'upvote', 'data-mine': true }, ...kids, h('span', { class: 'pv-sr' }, UPVOTE_TEXT.votes(count)));
  if (o.interactive) {
    return h('button', { type: 'button', class: cls, 'aria-pressed': o.upvoted ? 'true' : 'false', 'aria-label': upvoteLabel(count, o.upvoted), 'data-pintiv': 'upvote' }, ...kids);
  }
  return h('span', { class: cls, role: 'img', 'aria-label': UPVOTE_TEXT.votes(count), 'data-pintiv': 'upvote' }, ...kids);
}

/** Updates a box in place (the count and whether it's yours; on your own feedback's box, never upvoted). */
export function setUpvoteBox(el: HTMLElement, count: number, upvoted: boolean): void {
  const c = n0(count);
  const mine = el.hasAttribute('data-mine');
  el.classList.toggle('pv-up-on', upvoted && !mine);
  const n = el.querySelector('.pv-up-n');
  if (n) n.textContent = String(c);
  if (mine) {
    const sr = el.querySelector('.pv-sr');
    if (sr) sr.textContent = UPVOTE_TEXT.votes(c);
  } else if (el instanceof HTMLButtonElement) {
    el.setAttribute('aria-pressed', upvoted ? 'true' : 'false');
    el.setAttribute('aria-label', upvoteLabel(c, upvoted));
  } else {
    el.setAttribute('aria-label', UPVOTE_TEXT.votes(c));
  }
}

/** The box's CSS (44 × 48, radius 10; yours: a 1.5 px brand outline on a brand tint). */
export const UPVOTE_CSS = `
.pv-up{all:unset;box-sizing:border-box;flex:none;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;height:48px;padding:6px 8px;border-radius:10px;border:1.5px solid var(--pv-line);background:var(--pv-surface);color:var(--pv-muted);font-size:13px;font-weight:600;line-height:16px;font-variant-numeric:tabular-nums}
button.pv-up{cursor:pointer}
button.pv-up:hover{background:var(--pv-th-hover2,#ecedf3)}
.pv-up .pv-up-ch svg{width:12px;height:7px}
.pv-up.pv-up-on{border-color:var(--pv-ring,var(--pv-blue));background:var(--pv-tint,#f4f2ff);color:var(--pv-atext,var(--pv-blue))}
.pv-up[aria-busy=true]{opacity:.8}
.pv-up-sm{flex-direction:row;min-width:0;height:22px;padding:0 7px;gap:4px;border-width:1px;border-radius:8px;font-size:12px}
/* The layer's buttons inherit the ink color; the box keeps its own. */
.pv-layer .pv-up{color:var(--pv-muted)}
.pv-layer .pv-up.pv-up-on{color:var(--pv-atext,var(--pv-blue))}
button.pv-up:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
@media (prefers-color-scheme:dark){.pv-layer .pv-up.pv-up-on,.pv-up.pv-up-on{background:var(--pv-tile);color:var(--pv-link);border-color:var(--pv-link)}}
`;
