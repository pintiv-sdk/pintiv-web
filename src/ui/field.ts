// Commenting (the field's parts: the field, its switches, Send, images and the screenshot).
//
// - The one-line field beside the pin: it grows to 4 lines, then scrolls; Send (↑) sits
//   inside it. Once there's text, a row of small switches shows: Screenshot, Images, Draw,
//   Updates. "Sent with it" moved under ⋯ beside the field, and the hint into the bar.
// - The screenshot is always on, not a switch: its chip opens the review (Hide, Draw), with
//   Remove at the bottom; Remove asks first, and Keep it is the default (Enter and Esc keep it).
// - Send: the field closes at once and a dark toast at the bottom centre says "Sent", with
//   Undo and ✕. The upload waits UNDO_MS, so Undo sends nothing (the session holds the send).
//
// The session (index.ts) owns the state; these build the DOM and hold the small rules, so they can
// be tested on their own. Nothing here throws into the page: every handler is wrapped, and what one
// throws goes to diagnostics.ts.
import { guard } from './diagnostics.ts';
import { h, icon, trapFocus } from './dom.ts';
import { ICON_CLOSE, ICON_SEND } from './icons.ts';
import { ICON_CLOUD_OFF, OFFLINE_TEXT } from './offline.ts';
import type { Icon } from '../shared/svg.ts';

/** How long Send waits before anything uploads (Undo's window). */
export const UNDO_MS = 5000;
/** The field grows to this many lines, then scrolls. */
export const FIELD_MAX_LINES = 4;
/** The field's line height (CSS px; FIELD_CSS's .pv-ftext). */
export const FIELD_LINE_PX = 22;

export const FIELD_TEXT = {
  placeholder: 'Add a comment',
  label: 'Your feedback',
  send: 'Send',
  screenshot: 'Screenshot',
  screenshotLabel: 'Review the screenshot',
  noScreenshot: 'No screenshot',
  removedShot: 'No screenshot',
  images: (n: number): string => (n > 0 ? `Images ${n}/3` : 'Images'),
  imagesLabel: 'Add images',
  draw: 'Draw',
  drawLabel: 'Draw on the page',
  updates: 'Updates',
  updatesLabel: 'Get updates on this by email',
  more: 'Sent with it',
  sentWith: 'Sent with it',
  // The screenshot review.
  reviewTitle: 'Screenshot',
  reviewLabel: 'The screenshot sent with your comment',
  hide: 'Hide',
  hideLabel: 'Hide part of the screenshot',
  remove: 'Remove',
  removeLabel: 'Remove the screenshot',
  closeReview: 'Close the screenshot review',
  // The remove-screenshot confirm, the design's text.
  confirmTitle: 'Send without the screenshot?',
  confirmBody:
    'The team won’t see the screen you’re commenting on, which makes it much harder to fix. To keep something private, hide just that part.',
  removeAnyway: 'Remove anyway',
  hidePart: 'Hide part',
  keep: 'Keep it',
  // The tools row's end: Enter sends (Shift+Enter adds a line).
  enterHint: '↵ to send',
} as const;

/**
 * Send's toast. Offline it says "Saved on your device. We'll send it when you're back online." with the
 * cloud-off mark: `sentLabel` gives the words, given whether the browser is online.
 */
export const TOAST_TEXT = {
  sent: 'Sent',
  undo: 'Undo',
  undoLabel: 'Undo: reopen your comment',
  dismiss: 'Dismiss',
} as const;

/** The toast's words for a send now held for Undo: "Sent", or offline "Saved on your device. We'll send it when you're back online." */
export function sentLabel(online: boolean = true): string {
  return online ? TOAST_TEXT.sent : OFFLINE_TEXT.saved;
}

const ICON_SHOT: Icon = [14, 14, '0 0 24 24',
  ['rect', { x: 3, y: 3, width: 18, height: 18, rx: 3, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2 }],
  ['path', { d: 'M3 17l5-5 4 4 3-3 6 6', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linejoin': 'round' }],
  ['circle', { cx: 16, cy: 8, r: 1.8, fill: 'currentColor' }]];
const ICON_CLIP: Icon = [14, 14, '0 0 24 24', ['path', { d: 'M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17.2a1.7 1.7 0 0 1-2.4-2.4L15 7', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round' }]];
const ICON_PEN: Icon = [14, 14, '0 0 24 24', ['path', { d: 'M15 5l4 4M3 21v-4L16.5 3.5l4 4L7 21z', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linejoin': 'round' }]];
const ICON_BELL: Icon = [14, 14, '0 0 24 24', ['path', { d: 'M6 9a6 6 0 0 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9zM10 20.5a2.2 2.2 0 0 0 4 0', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }]];
const ICON_MORE: Icon = [16, 16, '0 0 24 24', ['circle', { cx: 5, cy: 12, r: 2, fill: 'currentColor' }], ['circle', { cx: 12, cy: 12, r: 2, fill: 'currentColor' }], ['circle', { cx: 19, cy: 12, r: 2, fill: 'currentColor' }]];

/** The field's height for its content: one line up to FIELD_MAX_LINES, then it scrolls. */
export function fieldHeight(scrollHeight: number, padding = 0, lineHeight = FIELD_LINE_PX, maxLines = FIELD_MAX_LINES): { height: number; scrolls: boolean } {
  const max = lineHeight * maxLines + padding;
  const min = lineHeight + padding;
  const want = Number.isFinite(scrollHeight) ? Math.max(min, Math.ceil(scrollHeight)) : min;
  return { height: Math.min(want, max), scrolls: want > max };
}

/**
 * A textarea's vertical padding and border, in px: what its border-box height holds besides the lines
 * (scrollHeight counts the padding, not the border). 0 when it can't be read.
 */
export function verticalExtras(text: HTMLElement): { padding: number; border: number } {
  try {
    const cs = getComputedStyle(text);
    const px = (v: string): number => {
      const n = parseFloat(v);
      return Number.isFinite(n) && n > 0 ? n : 0;
    };
    const border = cs.boxSizing === 'border-box' ? px(cs.borderTopWidth) + px(cs.borderBottomWidth) : 0;
    return { padding: px(cs.paddingTop) + px(cs.paddingBottom), border };
  } catch {
    return { padding: 0, border: 0 };
  }
}

/** Grows a textarea with its text (fieldHeight), keeping it scrolled to the caret once it's full. */
export function growField(text: HTMLTextAreaElement): void {
  text.style.height = 'auto';
  // The field's 5 px padding top and bottom counts too: FIELD_MAX_LINES full lines show before it scrolls.
  const { padding, border } = verticalExtras(text);
  const fit = fieldHeight(text.scrollHeight, padding);
  const height = fit.height + border;
  const { scrolls } = fit;
  text.style.height = `${height}px`;
  text.style.overflowY = scrolls ? 'auto' : 'hidden';
}

/** Enter sends; Shift+Enter (and Enter while an input method composes) adds a line. */
export function isSendKey(e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'isComposing' | 'keyCode'>, composing = false): boolean {
  return e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && !composing;
}

/** The identity token in a request's headers (Authorization: Bearer …), or null. */
export function tokenOf(headers: Record<string, string> | null | undefined): string | null {
  const a = headers?.Authorization;
  return typeof a === 'string' && a.startsWith('Bearer ') ? a.slice(7) : null;
}

export interface Chip {
  el: HTMLButtonElement;
  /** On (the brand's tint) or off. */
  set(on: boolean): void;
  /** The visible text, and the spoken name when given (else the spoken name stays). */
  label(text: string, ariaLabel?: string): void;
}

/** One of the field's small switches (Screenshot, Images, Draw, Updates). */
export function chip(o: { icon: Icon; text: string; label: string; on?: boolean; toggle?: boolean; data: string; onClick: () => void }): Chip {
  const span = h('span', {}, o.text);
  const el = h('button', { type: 'button', class: 'pv-chip2', 'aria-label': o.label, 'data-pintiv': o.data }, icon(o.icon), span);
  const set = (on: boolean): void => {
    el.dataset.on = String(on);
    if (o.toggle) el.setAttribute('aria-pressed', String(on));
  };
  set(o.on ?? false);
  el.addEventListener('click', guard('sheet', () => o.onClick()));
  const label = (t: string, aria?: string): void => {
    span.textContent = t;
    if (aria !== undefined) el.setAttribute('aria-label', aria);
  };
  return { el, set, label };
}

export const CHIP_ICONS = { shot: ICON_SHOT, images: ICON_CLIP, draw: ICON_PEN, updates: ICON_BELL } as const;

export interface FieldParts {
  /** The field (role dialog), what the session places beside the pin. */
  el: HTMLElement;
  text: HTMLTextAreaElement;
  send: HTMLButtonElement;
  /** Above the switches: the images' tray goes here. */
  trayBox: HTMLElement;
  /** The switches' row, shown once there's text. */
  switches: HTMLElement;
  /** "↵ to send", for the switches' row's end (computers). */
  enterHint: HTMLElement;
  /** Under the switches: similar feedback goes here (one line, once there's a match). */
  similarBox: HTMLElement;
  /** ⋯ beside the field: "Sent with it". */
  more: HTMLButtonElement;
  err: HTMLElement;
  /** Shows the switches once there's text (and keeps them while images are attached). */
  refresh(): void;
}

/**
 * The one-line field and its switches. `sentWith` is the list ⋯ shows (the page, the browser, the window,
 * the page errors); `onMore` opens it. While `busy()` is true (images still being prepared), Send
 * stays off: they'd be left out of the send.
 */
export function fieldParts(o: { phone: boolean; hasImages: () => boolean; onMore: () => void; busy?: () => boolean }): FieldParts {
  const text = h('textarea', {
    class: 'pv-text pv-ftext',
    rows: 1,
    maxlength: 5000,
    placeholder: FIELD_TEXT.placeholder,
    'aria-label': FIELD_TEXT.label,
    'aria-describedby': 'pv-field-hint',
    enterkeyhint: 'send',
  });
  const send = h('button', { type: 'button', class: 'pv-send pv-fsend', 'aria-label': FIELD_TEXT.send, disabled: true, 'data-pintiv': 'send' }, icon(ICON_SEND));
  const more = h('button', { type: 'button', class: 'pv-fmore', 'aria-label': FIELD_TEXT.sentWith, 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'data-pintiv': 'field-more' }, icon(ICON_MORE));
  more.addEventListener('click', guard('sheet', () => o.onMore()));
  const trayBox = h('div', { class: 'pv-ftray' });
  const switches = h('div', { class: 'pv-fsw', role: 'group', 'aria-label': 'Send with it', hidden: true });
  const similarBox = h('div', { class: 'pv-fsim' });
  const err = h('p', { class: 'pv-err', role: 'alert', hidden: true });
  const el = h(
    'div',
    {
      // On a phone, the dock that rides on the keyboard (dock.ts): no sheet, no grab handle.
      class: o.phone ? 'pv-composer pv-field pv-dock' : 'pv-composer pv-field',
      role: 'dialog',
      tabindex: -1,
      'aria-modal': 'true',
      'aria-label': 'Add a comment',
      'data-pintiv': 'composer',
    },
    h('div', { class: 'pv-frow' }, text, more, send),
    trayBox,
    switches,
    err,
    similarBox,
    h('span', { id: 'pv-field-hint', class: 'pv-sr' }, 'Enter to send, Shift+Enter for a new line, Escape to cancel.'),
  );
  const refresh = (): void => {
    const has = text.value.trim().length > 0;
    let busy = false;
    try {
      busy = o.busy?.() === true;
    } catch {
      // the owner's check failed: not busy
    }
    send.disabled = !has || busy;
    switches.hidden = !has && !o.hasImages();
    el.dataset.typed = String(has);
  };
  const enterHint = h('span', { class: 'pv-fenter', 'aria-hidden': 'true', 'data-pintiv': 'enter-hint' }, FIELD_TEXT.enterHint);
  return { el, text, send, trayBox, switches, enterHint, similarBox, more, err, refresh };
}

export interface Popover {
  el: HTMLElement;
  close(): void;
  /** Placed again by its anchor (the phone's dock moved with the keyboard). */
  place?(): void;
}

/** The visible area's bottom edge (client px): the visual viewport's, else the window's. */
export function visibleBottom(): number {
  try {
    const v = window.visualViewport;
    if (v && v.height > 0) return v.offsetTop + v.height;
  } catch {
    // the window's
  }
  return innerHeight;
}

/**
 * A menu's top: under its anchor, or above it when there's no room under it before `bottom` (the
 * phone's dock sits at the bottom of the screen, on the keyboard), kept 8 px inside.
 */
export function menuTop(anchor: { top: number; bottom: number }, height: number, bottom: number, gap = 6): number {
  const below = anchor.bottom + gap;
  if (below + height <= bottom - 8) return Math.round(below);
  return Math.round(Math.max(8, anchor.top - gap - height));
}

/** ⋯: "Sent with it", a small popover under the field. */
export function sentWithPopover(o: { anchor: HTMLElement; layer: HTMLElement; items: string[]; onClose: () => void }): Popover {
  // Focusable (tabindex -1) and focused on open: a keyboard or screen reader reaches it, and Esc
  // (or ⋯ again, the session's toggle) closes it.
  const el = h('div', { class: 'pv-fpop', role: 'dialog', tabindex: -1, 'aria-label': FIELD_TEXT.sentWith, 'data-pintiv': 'sent-with' },
    h('p', { class: 'pv-fpop-t' }, FIELD_TEXT.sentWith),
    h('ul', {}, ...o.items.map((t) => h('li', {}, t))));
  const place = (): void => {
    const r = o.anchor.getBoundingClientRect();
    el.style.top = `${menuTop(r, el.offsetHeight, visibleBottom())}px`;
    el.style.right = `${Math.max(8, Math.round(innerWidth - r.right))}px`;
  };
  o.layer.append(el);
  place();
  o.anchor.setAttribute('aria-expanded', 'true');
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    el.remove();
    o.anchor.setAttribute('aria-expanded', 'false');
    o.onClose();
  };
  el.addEventListener('keydown', guard('sheet', (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
    o.anchor.focus({ preventScroll: true });
  }));
  el.focus({ preventScroll: true });
  return { el, close, place: guard('sheet', place) };
}

/**
 * The screenshot's review, opened from the Screenshot chip: the screenshot with Hide and
 * Draw, and Remove at the bottom. `thumb` is a canvas of the drop's viewport capture (or null while
 * it's taken).
 */
export function shotReview(o: {
  layer: HTMLElement;
  anchor: HTMLElement;
  thumb: HTMLCanvasElement | null;
  onHide: () => void;
  onDraw: (() => void) | null;
  onRemove: () => void;
  onClose: () => void;
}): Popover {
  const close = h('button', { type: 'button', class: 'pv-x pv-rx', 'aria-label': FIELD_TEXT.closeReview }, icon(ICON_CLOSE));
  const hide = h('button', { type: 'button', class: 'pv-rbtn', 'aria-label': FIELD_TEXT.hideLabel, 'data-pintiv': 'review-hide' }, FIELD_TEXT.hide);
  const draw = o.onDraw ? h('button', { type: 'button', class: 'pv-rbtn', 'aria-label': FIELD_TEXT.drawLabel, 'data-pintiv': 'review-draw' }, FIELD_TEXT.draw) : null;
  const remove = h('button', { type: 'button', class: 'pv-rremove', 'aria-label': FIELD_TEXT.removeLabel, 'data-pintiv': 'review-remove' }, FIELD_TEXT.remove);
  const shot = o.thumb ?? h('div', { class: 'pv-rshot pv-rwait', 'aria-hidden': 'true' });
  shot.classList.add('pv-rshot');
  const el = h('div', { class: 'pv-review', role: 'dialog', 'aria-modal': 'true', 'aria-label': FIELD_TEXT.reviewLabel, 'data-pintiv': 'review' },
    h('div', { class: 'pv-rhead' }, h('b', {}, FIELD_TEXT.reviewTitle), close),
    shot,
    h('div', { class: 'pv-rtools' }, hide, draw),
    remove);
  let closed = false;
  const untrap = trapFocus(el);
  const done = (): void => {
    if (closed) return;
    closed = true;
    untrap();
    el.remove();
  };
  const shut = (): void => {
    if (closed) return;
    done();
    o.onClose();
  };
  close.addEventListener('click', guard('sheet', shut));
  hide.addEventListener('click', guard('sheet', () => {
    done();
    o.onHide();
  }));
  draw?.addEventListener('click', guard('sheet', () => {
    done();
    o.onDraw?.();
  }));
  remove.addEventListener('click', guard('sheet', () => {
    done();
    o.onRemove();
  }));
  el.addEventListener('keydown', guard('sheet', (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    shut();
  }));
  o.layer.append(el);
  placeNear(el, o.anchor.getBoundingClientRect());
  hide.focus({ preventScroll: true });
  return { el, close: shut };
}

/** What the confirm's person chose. */
export type ConfirmChoice = 'remove' | 'hide_part' | 'keep';

/**
 * The remove-screenshot question: "Send without the screenshot?" Remove anyway (red text, left),
 * Hide part, and Keep it (the brand button, far right, the default: focused, and Enter and Esc
 * keep it).
 */
export function removeConfirm(o: { layer: HTMLElement; anchor: DOMRect | null; onChoose: (c: ConfirmChoice) => void }): Popover {
  const remove = h('button', { type: 'button', class: 'pv-cremove', 'data-pintiv': 'confirm-remove' }, FIELD_TEXT.removeAnyway);
  const hide = h('button', { type: 'button', class: 'pv-chide', 'data-pintiv': 'confirm-hide' }, FIELD_TEXT.hidePart);
  const keep = h('button', { type: 'button', class: 'pv-ckeep', 'data-pintiv': 'confirm-keep' }, FIELD_TEXT.keep);
  const el = h('div', {
    class: 'pv-confirm',
    role: 'alertdialog',
    'aria-modal': 'true',
    'aria-labelledby': 'pv-confirm-t',
    'aria-describedby': 'pv-confirm-b',
    'data-pintiv': 'confirm',
  },
  h('p', { class: 'pv-confirm-t', id: 'pv-confirm-t' }, FIELD_TEXT.confirmTitle),
  h('p', { class: 'pv-confirm-b', id: 'pv-confirm-b' }, FIELD_TEXT.confirmBody),
  h('div', { class: 'pv-confirm-btns' }, remove, h('span', { class: 'pv-confirm-gap' }), hide, keep));
  const scrim = h('div', { class: 'pv-scrim pv-cscrim', 'data-pintiv': 'confirm-scrim' });
  let closed = false;
  const untrap = trapFocus(el);
  const choose = (c: ConfirmChoice): void => {
    if (closed) return;
    closed = true;
    untrap();
    el.remove();
    scrim.remove();
    o.onChoose(c);
  };
  remove.addEventListener('click', guard('sheet', () => choose('remove')));
  hide.addEventListener('click', guard('sheet', () => choose('hide_part')));
  keep.addEventListener('click', guard('sheet', () => choose('keep')));
  // Clicking outside is Keep it too: nothing is lost by accident.
  scrim.addEventListener('click', guard('sheet', () => choose('keep')));
  el.addEventListener('keydown', guard('sheet', (e: KeyboardEvent) => {
    if (e.isComposing) return;
    // Esc keeps it; Enter keeps it unless another button has the focus (then that button's own).
    const focused = (el.getRootNode() as Document | ShadowRoot).activeElement;
    if (e.key === 'Escape' || (e.key === 'Enter' && (focused === keep || !el.contains(focused) || focused === el))) {
      e.preventDefault();
      e.stopPropagation();
      choose('keep');
    }
  }));
  o.layer.append(scrim, el);
  if (o.anchor) placeNear(el, o.anchor);
  else el.classList.add('pv-centered');
  keep.focus({ preventScroll: true });
  return { el, close: () => choose('keep') };
}

/** Places a popover under `r` (above when there's no room), kept on screen. */
export function placeNear(el: HTMLElement, r: { left: number; top: number; bottom: number; right: number }, gap = 8): void {
  const w = el.offsetWidth || 360;
  const hgt = el.offsetHeight || 200;
  const vw = innerWidth;
  const vh = innerHeight;
  let top = r.bottom + gap;
  if (top + hgt > vh - 8 && r.top - gap - hgt >= 8) top = r.top - gap - hgt;
  top = Math.max(8, Math.min(top, vh - hgt - 8));
  const left = Math.max(8, Math.min(r.right - w, vw - w - 8));
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
}

export interface Toast {
  el: HTMLElement;
  close(): void;
}

/**
 * Send's toast: "Sent", Undo and ✕, dark, at the bottom centre. The session holds the send for UNDO_MS.
 * Online (`flow`): drawn as the approved design, "Sent" with Undo as a small chip and no ✕.
 * Also "Pin moved" (`text`, `undoLabel`, `data`: pin-move.ts), and a note with no Undo (no `onUndo`).
 */
export function sentToast(o: { layer: HTMLElement; online?: boolean; onUndo?: () => void; onDismiss: () => void; text?: string; undoLabel?: string; data?: string; flow?: boolean }): Toast {
  const data = o.data ?? 'toast';
  const undo = o.onUndo ? h('button', { type: 'button', class: 'pv-tundo', 'aria-label': o.undoLabel ?? TOAST_TEXT.undoLabel, 'data-pintiv': `${data}-undo` }, TOAST_TEXT.undo) : null;
  // The online send toast (`flow`): drawn as the design, with Undo and no ✕.
  const x = o.flow ? null : h('button', { type: 'button', class: 'pv-tx', 'aria-label': TOAST_TEXT.dismiss, 'data-pintiv': `${data}-dismiss` }, icon(ICON_CLOSE));
  const online = o.online ?? true;

  const el = h(
    'div',
    { class: 'pv-sent', role: 'status', 'data-pintiv': data, ...(online ? {} : { 'data-offline': 'true' }), ...(o.flow ? { 'data-flow': 'sent' } : {}) },
    !online && icon(ICON_CLOUD_OFF),
    h('span', { class: 'pv-sent-t' }, o.text ?? sentLabel(online)),
    undo,
    x,
  );
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    el.remove();
  };
  // Each once: a closed toast's buttons do nothing (one choice per send).
  undo?.addEventListener('click', guard('sheet', () => {
    if (closed) return;
    close();
    o.onUndo?.();
  }));
  x?.addEventListener('click', guard('sheet', () => {
    if (closed) return;
    close();
    o.onDismiss();
  }));
  o.layer.append(el);
  return { el, close };
}

export const FIELD_CSS = `
.pv-fenter{margin-left:auto;padding:0 4px 0 8px;font-size:12px;font-weight:500;color:#9a9fb5;white-space:nowrap;flex:none}
.pv-fask{display:flex;align-items:center;gap:8px;padding:0 12px 12px 18px;font-size:14px}.pv-fask span{flex:1}
.pv-fask .pv-ckeep{height:32px;line-height:32px;padding:0 12px}.pv-fask .pv-cremove{height:32px;line-height:32px}
.pv-fpowered{border-top:1px solid var(--pv-line);padding:6px 16px 8px}.pv-fpowered .pv-powered{margin:0;justify-content:flex-end}.pv-field:not([data-typed=true]) .pv-fpowered{display:none}
.pv-field{width:392px;border-radius:24px;overflow:visible}
.pv-field.pv-sheet{border-radius:24px 24px 0 0;width:auto}
.pv-frow{display:flex;align-items:flex-start;gap:4px;padding:10px 10px 10px 18px}
.pv-ftext{flex:1;min-height:${FIELD_LINE_PX}px;max-height:none;line-height:${FIELD_LINE_PX}px;padding:5px 0;font-size:16px;resize:none;overflow:hidden}
.pv-fsend{width:32px;height:32px;margin-top:0;align-self:flex-start}
.pv-fsend[disabled]{background:#c9c9d3;opacity:1}
.pv-fmore{all:unset;box-sizing:border-box;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;color:var(--pv-muted);cursor:pointer;flex:none}
.pv-fmore:hover{background:var(--pv-soft)}
.pv-field[data-typed=false] .pv-fmore{display:none}
.pv-ftray{padding:0 16px}
.pv-ftray:empty{display:none}
.pv-fsw{display:flex;flex-wrap:wrap;gap:4px;padding:0 12px 12px}
.pv-fsw[hidden]{display:none}
.pv-chip2{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 8px;border-radius:8px;font-size:14px;font-weight:500;color:var(--pv-muted);cursor:pointer}
.pv-chip2:hover{background:var(--pv-soft)}
.pv-chip2[data-on=true]{background:var(--pv-soft);color:var(--pv-link)}
.pv-layer .pv-chip2[data-on=true]{color:var(--pv-link)}
.pv-chip2:focus-visible,.pv-fmore:focus-visible,.pv-rbtn:focus-visible,.pv-rremove:focus-visible,.pv-cremove:focus-visible,.pv-chide:focus-visible,.pv-ckeep:focus-visible,.pv-tundo:focus-visible,.pv-tx:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-field .pv-err{margin:0 16px 10px}
.pv-fsim .pv-sim{padding:10px 12px 10px 18px}
.pv-fsim .pv-sim-title,.pv-fsim .pv-sim-meta,.pv-fsim .pv-sim-item~.pv-sim-item{display:none}
.pv-fsim .pv-sim-text{font-weight:400;font-size:13px;color:var(--pv-muted);-webkit-line-clamp:1;line-clamp:1}
.pv-fsim .pv-sim-text::before{content:"Similar: "}
.pv-fpop,.pv-review,.pv-confirm{position:fixed;background:var(--pv-surface);color:var(--pv-ink);border-radius:16px;box-shadow:var(--pv-shadow);pointer-events:auto;z-index:6;animation:pv-pop .14s ease-out}
.pv-fpop{padding:12px 16px;max-width:300px;font-size:13px;color:var(--pv-muted)}
.pv-fpop-t{margin:0 0 6px;font-weight:600;color:var(--pv-ink)}
.pv-fpop ul{margin:0;padding:0 0 0 16px}
.pv-review{width:340px;max-width:calc(100vw - 16px);padding:12px 16px 14px}
.pv-rhead{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
.pv-rx{width:28px;height:28px}
.pv-rshot{display:block;width:100%;height:auto;max-height:200px;object-fit:contain;border-radius:8px;border:1px solid var(--pv-line);background:var(--pv-line)}
.pv-rwait{height:160px}
.pv-rtools{display:flex;gap:8px;margin:10px 0}
.pv-rbtn,.pv-chide{all:unset;box-sizing:border-box;height:36px;padding:0 14px;border-radius:10px;background:var(--pv-tile);font-weight:500;cursor:pointer;line-height:36px}
.pv-rremove,.pv-cremove{all:unset;box-sizing:border-box;cursor:pointer;color:#c4231c;font-weight:500;height:36px;line-height:36px;padding:0 10px;border-radius:10px}
.pv-rremove{display:block;width:100%;text-align:center;border-top:1px solid var(--pv-line);border-radius:0;padding-top:4px}
.pv-layer .pv-rremove,.pv-layer .pv-cremove{color:#c4231c}
.pv-cscrim{background:rgba(4,8,56,.18);z-index:6}
.pv-confirm{width:420px;max-width:calc(100vw - 16px);padding:20px 20px 16px;z-index:7}
.pv-confirm.pv-centered{left:50%;top:50%;transform:translate(-50%,-50%)}
.pv-confirm-t{margin:0 0 10px;font-size:17px;font-weight:650}
.pv-confirm-b{margin:0 0 16px;color:var(--pv-muted);font-size:14px;line-height:1.45}
.pv-confirm-btns{display:flex;align-items:center;gap:8px}
.pv-confirm-gap{flex:1}
.pv-ckeep{all:unset;box-sizing:border-box;height:40px;padding:0 16px;border-radius:10px;background:var(--pv-blue);color:var(--pv-on,#fff);font-weight:600;cursor:pointer;line-height:40px}
.pv-layer .pv-ckeep{color:var(--pv-on,#fff)}
.pv-sent{position:fixed;left:0;right:0;bottom:64px;margin:0 auto;width:max-content;max-width:calc(100vw - 16px);display:flex;align-items:center;gap:8px;padding:6px 8px 6px 18px;border-radius:12px;background:#040838;color:#fff;font-weight:500;box-shadow:var(--pv-shadow);pointer-events:auto;z-index:6;animation:pv-pop .16s ease-out}
.pv-sent-t{margin-right:6px}
.pv-sent[data-offline] .pv-ic{flex:none;margin-left:-4px}
.pv-tundo{all:unset;box-sizing:border-box;height:32px;padding:0 12px;border-radius:8px;background:rgba(255,255,255,.12);cursor:pointer;line-height:32px}
.pv-tundo:hover{background:rgba(255,255,255,.2)}
.pv-tx{all:unset;box-sizing:border-box;width:32px;height:32px;display:grid;place-items:center;cursor:pointer;border-radius:8px}
.pv-sent[data-flow]{gap:12px;padding:8px 10px 8px 16px;min-height:34px;box-sizing:border-box;font-size:14px;line-height:18px;box-shadow:0 8px 24px rgba(5,8,56,.16)}
.pv-sent[data-flow] .pv-sent-t{margin-right:0}
.pv-sent[data-flow] .pv-tundo{position:relative;height:25px;padding:4px 10px;border-radius:7px;font-size:13px;font-weight:500;line-height:17px}
.pv-sent[data-flow] .pv-tundo::after{content:"";position:absolute;inset:-8px -10px -8px -6px}
.pv-layer .pv-sent,.pv-layer .pv-tundo,.pv-layer .pv-tx{color:#fff}
@media (prefers-color-scheme:dark){.pv-fsend[disabled]{background:#4a4860}.pv-layer .pv-rremove,.pv-layer .pv-cremove{color:#ff8a80}}
.pv-fpop:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
`;
