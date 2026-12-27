// The release question's Not yet step: the screen that goes with the reply, shown before it's sent
// ("This is what the team gets"), and "Hide something", which opens pin mode's drawing over the page
// with its Hide tool picked while the card steps aside; Done (or Esc) brings the card back with the
// boxes on the preview.
//
// The screen is taken (masked as every screenshot is, pintiv's own layer left out) when the step
// opens, when "Attach this screen" is ticked again after a failure, and each time Hide something
// opens (so what's drawn over the live page lines up with the picture). It's kept in memory only,
// one canvas at a time, and let go when the card goes. On Send the boxes are burned into a copy of
// its pixels before it's encoded: only that JPEG is sent or kept in the outbox; a copy that can't be
// made sends the reply without a screen. Nothing here is logged; the counts carry no text.
//
// A chunk of its own (pintiv-ask-preview.js; split.ts), loaded the first time a Not yet step opens:
// it imports nothing at run time, and gets the UI's helpers from use(). Every listener catches its
// own errors.
import type { Capture } from '../capture.ts';
import type { DrawingModel, Rect } from '../draw.ts';
import type { DrawingHandle } from '../draw-ui.ts';
import type { AskLink, PintivEvent, PintivEventProperties } from '../../shared/types.ts';
import type { Kit } from '../ask-preview-split.ts';

let k: Kit;

/** Wires the UI's helpers in (split.ts calls it once the chunk has loaded, before anything else). */
export function use(kit: Kit): void {
  k = kit;
}

/** The row's words (word for word). */
export const PREVIEW_TEXT = {
  gets: 'This is what the team gets',
  hide: 'Hide something',
} as const;

/** The thumbnail's side (CSS px): the screen at that width, from its top (thumbCrop). */
export const THUMB = 66;

/** A page's scroll (CSS px). */
export interface Scroll {
  x: number;
  y: number;
}

/**
 * The boxes in the capture's pixels. The drawing keeps each box where it was drawn on the page,
 * at the scroll `ref` it started at (a point drawn with the page scrolled by d from `ref` is kept d
 * further along, its `drawnAt`); the capture shows the page at scroll `at`, `scale` canvas px per
 * CSS px. So each box moves by ref − at; one drawn with the page elsewhere is also burned where it
 * was on screen then (over fixed content, a header, that didn't move), as pin mode does. Each is
 * grown outward to whole pixels with a 1 px margin, as the capture's masks are.
 */
export function captureRects(model: DrawingModel, ref: Scroll, at: Scroll, scale: number): Rect[] {
  const out = model.shifted(ref.x - at.x, ref.y - at.y);
  for (const m of model.marks) {
    const a = m.points[0];
    const b = m.points[m.points.length - 1];
    const d = m.drawnAt ?? { x: 0, y: 0 };
    if (m.tool !== 'hide' || !a || !b || (d.x === at.x - ref.x && d.y === at.y - ref.y)) continue;
    out.addHide({ x: Math.min(a.x, b.x) - d.x, y: Math.min(a.y, b.y) - d.y, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });
  }
  return out.hideRects(scale, scale);
}

/**
 * The thumbnail as drawn: the screen at the square's width, from its top (a tall one cut at the
 * square's foot). `from`: the part of the `w` × `h` picture shown; `to`: where it goes in a `side`
 * × `side` square (a wide screen fills its top part only).
 */
export function thumbCrop(w: number, h: number, side: number): { from: Rect; to: Rect } {
  if (!(w > 0 && h > 0 && side > 0)) return { from: { x: 0, y: 0, w: 0, h: 0 }, to: { x: 0, y: 0, w: 0, h: 0 } };
  const shown = Math.min(h, w);
  return { from: { x: 0, y: 0, w, h: shown }, to: { x: 0, y: 0, w: side, h: Math.max(1, Math.round((side * shown) / w)) } };
}

export const CSS = `
.pv-ask[hidden]{display:none}
.pv-ask-pv{display:flex;align-items:center;gap:14px;min-height:82px;flex:none;padding:8px 10px;border-radius:12px;background:#f4f4fb}
.pv-ask-pv[hidden]{display:none}
.pv-ask-pv canvas{flex:none;width:${THUMB}px;height:${THUMB}px;border-radius:6px;background:#fff}
.pv-ask-pv div{display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-width:0}
.pv-ask-pv p{margin:0;font-size:14px;font-weight:500;line-height:18.2px}
.pv-ask-hide{all:unset;cursor:pointer;color:#2300ff;font-size:14px;font-weight:600;line-height:18.2px}
.pv-ask-hide:hover{text-decoration:underline}
.pv-ask-hide:focus-visible,.pv-ah-done:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-ah{position:fixed;inset:0;z-index:2147483647;pointer-events:none;font:400 14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
.pvd-svg{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;overflow:visible}
.pvd-surface{position:absolute;inset:0;z-index:3;cursor:crosshair;touch-action:none;pointer-events:auto}
.pv-ah-st{position:absolute;inset:0;overflow:hidden;box-shadow:inset 0 0 0 2px var(--pv-blue),inset 0 0 24px 6px rgba(37,4,253,.28)}
.pv-ah .pv-tools,.pv-ah .pv-tip{left:50%;right:auto;transform:translateX(-50%)}
.pv-ah .pv-tools-phone~.pv-tip{bottom:78px;transform:none}
.pv-ah-done{all:unset;box-sizing:border-box;flex:none;display:flex;align-items:center;gap:10px;height:40px;margin-left:4px;padding:0 16px;border-radius:20px;cursor:pointer;color:#fff;font-size:15px;font-weight:600;background:#040838}
.pv-ah-done kbd{font:inherit;font-size:13px;color:#9a9fb5}
.pv-tools-phone .pv-ah-done{height:32px;padding:0 12px;font-size:13px}
.pv-tools-phone .pv-ah-done kbd{display:none}
.pv-ask-pv.pv-dk{background:var(--pv-quote)}
.pv-dk .pv-ask-hide{color:#9d8cff}
`;

/** Whether a computed color (`rgb(r, g, b)`) is dark: the card's own surface, whatever its theme or the site's Branding. */
export function darkColor(c: string): boolean {
  const [r = 255, g = 255, b = 255] = (c.match(/\d+(\.\d+)?/g) ?? []).map(Number);
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

/** What the step hands the preview. */
export interface PreviewOptions {
  /** pintiv's shadow root (the drawing goes over the page there). */
  root: ShadowRoot;
  /** The card: it steps aside while the drawing is open. */
  card: HTMLElement;
  /** "Attach this screen": the row shows only while it's ticked. */
  box: HTMLInputElement;
  /** The ask's counts. */
  link: Pick<AskLink, 'emit'>;
  /** Takes the screen: masked, pintiv's own layer left out. Null when it can't. */
  capture: () => Promise<Capture | null>;
}

export interface Preview {
  /**
   * The screen to send, as a JPEG within `max` bytes, the boxes burned in; null when it can't be
   * made (the reply goes without it); undefined when no screen was ever taken (the step takes one
   * as before).
   */
  image(max: number): Promise<Blob | null | undefined>;
  /** The card went: the drawing closes and the screen is let go. */
  stop(): void;
}

const scroll = (): Scroll => ({ x: scrollX || 0, y: scrollY || 0 });

/** A constructable stylesheet with `css`. */
function sheet(css: string): CSSStyleSheet {
  const s = new CSSStyleSheet();
  s.replaceSync(css);
  return s;
}

/** Lets a canvas's pixels go at once. */
function release(c: HTMLCanvasElement | null | undefined): void {
  try {
    if (c) c.width = c.height = 0;
  } catch {
    // not a real canvas
  }
}

/** A phone browser (pin mode's test): a touch screen 600 px wide or less, its compact bar. */
const phoneNow = (): boolean => innerWidth <= 600 && (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);

let own: CSSStyleSheet | null = null;

/** The preview's row in the Not yet step, under the checkbox's line. */
export function preview(o: PreviewOptions): Preview {
  const { root, card, box, link } = o;
  const emit = (event: PintivEvent, props?: PintivEventProperties): void => {
    try {
      link.emit(event, props);
    } catch {
      // a count's handler's error is the host's, not ours
    }
  };
  own ??= sheet(CSS);
  if (!root.adoptedStyleSheets.includes(own)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, own];

  const model = new k.DrawingModel();
  model.tool = 'hide';
  /** The screen kept, and the scroll it shows the page at. */
  let cap: Capture | null = null;
  let at: Scroll = { x: 0, y: 0 };
  /** The scroll the drawing's boxes are kept at (set when the first box's drawing opens). */
  let ref: Scroll = { x: 0, y: 0 };
  let taking: Promise<void> | null = null;
  let stopped = false;
  let shown = false;
  let drawing: DrawingHandle | null = null;
  let layer: HTMLElement | null = null;
  const offs: (() => void)[] = [];

  const thumb = k.h('canvas', { width: THUMB * 2, height: THUMB * 2, 'aria-hidden': 'true' });
  const hide = k.h('button', { type: 'button', class: 'pv-ask-hide', 'data-pintiv': 'ask-hide' }, PREVIEW_TEXT.hide);
  const row = k.h('div', { class: 'pv-ask-pv', hidden: true, 'data-pintiv': 'ask-preview' }, thumb, k.h('div', {}, k.h('p', {}, PREVIEW_TEXT.gets), hide));
  // Light or dark as the card is (its theme, or the site's Branding's surface).
  if (darkColor(getComputedStyle(card).backgroundColor)) row.classList.add('pv-dk');
  box.closest('label')?.after(row);

  const drop = (): void => {
    release(cap?.canvas);
    cap = null;
  };

  /** The thumbnail again, from the screen with the boxes burned into a copy. */
  const paint = (): void => {
    const g = thumb.getContext('2d');
    if (!cap || !g) return;
    const burned = k.burnedCopy(cap.canvas, captureRects(model, ref, at, cap.scale));
    if (!burned) return;
    const { from, to } = thumbCrop(burned.width, burned.height, thumb.width);
    g.clearRect(0, 0, thumb.width, thumb.height);
    if (from.w > 0) g.drawImage(burned, from.x, from.y, from.w, from.h, to.x, to.y, to.w, to.h);
    if (burned !== cap.canvas) release(burned);
  };

  const sync = (): void => {
    row.hidden = !(box.checked && cap);
  };

  /**
   * Takes the screen (one at a time), replacing the one kept. The page scrolled while it was taken
   * (a fling still moving): the picture and the scroll it's read at would differ, so a box could
   * land beside what it covers. It's taken again (3 tries at most), never kept that way.
   */
  const take = (tries = 3): Promise<void> => {
    const before = scroll();
    return (taking ??= o
      .capture()
      .catch(() => null)
      .then((c) => {
        taking = null;
        if (stopped) return release(c?.canvas);
        const now = scroll();
        if (c && (now.x !== before.x || now.y !== before.y)) {
          release(c.canvas);
          if (tries > 1) return take(tries - 1);
          c = null;
        }
        if (!c) {
          if (!cap) emit('reporterAskPreviewFailed');
          return;
        }
        drop();
        cap = c;
        at = before;
        paint();
        sync();
        if (!shown && !row.hidden) {
          shown = true;
          emit('reporterAskPreviewShown');
        }
      }));
  };

  /** The drawing's own listeners and sheet, while it's open. */
  const dOffs: (() => void)[] = [];
  const on = (t: EventTarget, type: string, fn: (e: Event) => void, opts?: AddEventListenerOptions, list = offs): void => {
    const g = k.guard('sheet', fn);
    t.addEventListener(type, g, opts);
    list.push(() => t.removeEventListener(type, g, opts));
  };
  on(box, 'change', () => {
    sync();
    if (box.checked && !cap) void k.guard('sheet', take)();
  });
  on(hide, 'click', () => void k.guard('draw', openHide)());

  /** Done: the drawing closes, the card comes back with the boxes on the preview. */
  function done(): void {
    if (!layer) return;
    try {
      drawing?.close();
    } catch {
      // closed
    }
    drawing = null;
    for (const off of dOffs.splice(0)) off();
    layer.remove();
    layer = null;
    if (stopped) return;
    card.hidden = false;
    paint();
    const count = model.hideCount;
    if (count > 0) emit('reporterAskAreaHidden', { count });
    hide.focus({ preventScroll: true });
  }

  /** Hide something: a fresh screen, then pin mode's drawing over the page with Hide picked. */
  async function openHide(): Promise<void> {
    if (layer || stopped) return;
    const chunk = await k.loadDrawing();
    if (stopped || layer) return;
    if (!chunk) return emit('reporterAskPreviewFailed');
    await take();
    if (stopped || layer || !cap) return;
    if (model.marks.length === 0) ref = scroll();
    const phone = phoneNow();
    const S = k.DRAW_STRINGS;
    const stage = k.h('div', { class: 'pv-ah-st' });
    const undo = k.h('button', { type: 'button', class: 'pv-tb', 'aria-label': S.undo, title: `${S.undo} (Ctrl+Z)`, disabled: !model.canUndo, 'data-act': 'undo' }, k.icon(k.ICON_UNDO));
    const fin = k.h('button', { type: 'button', class: 'pv-ah-done', 'data-pintiv': 'ask-hide-done' }, S.done, phone ? null : k.h('kbd', {}, 'Esc'));
    const bar = k.h(
      'div',
      { class: phone ? 'pv-tools pv-tools-phone' : 'pv-tools', role: 'toolbar', 'aria-label': S.toolbar, 'data-pintiv': 'ask-hide-bar' },
      k.h('button', { type: 'button', class: 'pv-tb', 'aria-label': S.tool.hide, 'aria-pressed': 'true', title: `${S.tool.hide}: ${S.toolHint.hide}`, 'data-tool': 'hide' }, k.icon(k.TOOL_ICONS.hide)),
      phone ? null : k.h('span', { class: 'pv-tsep', 'aria-hidden': 'true' }),
      phone ? null : undo,
      fin,
    );
    const el = k.h('div', { class: 'pv-layer pv-ah', 'data-pintiv': 'ask-hide-drawing' }, stage, bar, k.h('div', { class: 'pv-tip', role: 'status' }, S.toolHint.hide));
    // The card's accent (the site's Branding) for the picked tool and the page's border.
    el.style.setProperty('--pv-blue', getComputedStyle(card).getPropertyValue('--pv-blue').trim() || '#2504fd');
    layer = el;
    // Pin mode's drawing and bar look, only while it's open (pin mode's own sheet may not be there).
    const look = sheet(k.TOOLS_CSS);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, look];
    dOffs.push(() => void (root.adoptedStyleSheets = root.adoptedStyleSheets.filter((x) => x !== look)));
    root.append(el);
    card.hidden = true;
    // The boxes follow the page as it scrolls (they're kept where they were drawn on it).
    const follow = (): void => {
      const s = scroll();
      const svg = stage.querySelector<SVGElement>('svg');
      if (svg) svg.style.transform = `translate(${ref.x - s.x}px,${ref.y - s.y}px)`;
    };
    const syncUndo = (): void => void (undo.disabled = !model.canUndo);
    drawing = chunk.openDrawing({
      stage,
      layer: el,
      model,
      // pin mode's own counts stay pin mode's: this one counts the boxes on Done.
      emit: () => undefined,
      offset: () => {
        const s = scroll();
        return { x: s.x - ref.x, y: s.y - ref.y };
      },
      onMark: syncUndo,
      onUndo: syncUndo,
    });
    follow();
    on(window, 'scroll', follow, { passive: true, capture: true }, dOffs);
    on(undo, 'click', () => {
      drawing?.undo();
      syncUndo();
    }, undefined, dOffs);
    on(fin, 'click', done, undefined, dOffs);
    // Esc is Done, wherever the focus is (a drag on the page takes none).
    on(window, 'keydown', (e) => {
      if ((e as KeyboardEvent).key !== 'Escape') return;
      e.stopPropagation();
      done();
    }, { capture: true }, dOffs);
    emit('reporterAskHideOpened');
    fin.focus({ preventScroll: true });
  }

  void k.guard('sheet', take)();

  return {
    async image(max) {
      if (taking) await taking;
      if (!cap) return undefined;
      const burned = k.burnedCopy(cap.canvas, captureRects(model, ref, at, cap.scale));
      if (!burned) {
        emit('reporterAskPreviewFailed');
        return null;
      }
      try {
        return await k.toJpeg(burned, max);
      } catch {
        return null;
      } finally {
        if (burned !== cap?.canvas) release(burned);
      }
    },
    stop() {
      if (stopped) return;
      stopped = true;
      done();
      for (const off of offs.splice(0)) off();
      drop();
    },
  };
}
