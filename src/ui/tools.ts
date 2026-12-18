// Pin mode's tools, floating at the bottom beside the pintiv button ("Done Esc"), centered on it:
// Comment (the pin, picked at first), Arrow, Box, Pen, Highlight, Hide, Undo | the color button |
// Mine · All | the filter with its count. On a phone browser, a compact bar (Comment, the drawing
// tools and the color) left of Done; the filter sits top right and Mine · All is in its sheet.
// The tip shows above the bar. The color button opens its menu upward: the defaults and "Custom
// color…" (the browser's own picker); the last color stays picked (localStorage). No events here:
// the caller emits them. Every listener catches its own errors.
import { MARK_BOX, MARK_PATH } from '../shared/mark.ts';
import type { Icon } from '../shared/svg.ts';
import { guard } from './diagnostics.ts';
import { h, icon } from './dom.ts';
import { colorHex, DRAW_COLORS, DRAW_TOOLS, isDrawColor, type DrawColor, type DrawTool, type PaletteColor } from './draw.ts';
import { DRAW_STRINGS, ICON_UNDO, TOOL_ICONS } from './draw-ui.ts';

/** What a click or a drag on the page does: drop a comment's pin, or draw with a tool. */
export type PinTool = 'comment' | DrawTool;
export const PIN_TOOLS: readonly PinTool[] = ['comment', ...DRAW_TOOLS];

/** Whether the bar's middle is in the window's top half: what hangs off it (menus, tip, toasts) opens under it. */
export const barHigh = (bar: { top: number; height: number }): boolean => bar.height > 0 && bar.top + bar.height / 2 < innerHeight / 2;

export const TOOLS_TEXT = {
  bar: 'Feedback tools',
  comment: 'Comment',
  tip: 'Click anywhere to comment, or pick a tool and draw.',
  tipPhone: 'Tap anywhere to leave feedback',
  color: 'Color',
  colorLabel: (name: string): string => `Color: ${name}`,
  custom: 'Custom color…',
  customName: 'Custom',
  names: { red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green', blue: 'Blue', black: 'Black', white: 'White' } as Record<PaletteColor, string>,
} as const;

/** Where the last color picked is kept (this browser, every site's pintiv: a person's own choice). */
export const COLOR_KEY = 'pintiv.drawColor';
/** The room between the bar and the pintiv button, and above the bar for the tip and the menus (CSS px). */
export const BAR_GAP = 12;

const ICON_COMMENT: Icon = [18, 21, MARK_BOX, ['path', { d: MARK_PATH, fill: 'currentColor', 'fill-rule': 'evenodd' }]];

/** The color kept from the last pin mode (red when there's none, or storage is blocked). */
export function loadColor(): DrawColor {
  try {
    const v = window.localStorage.getItem(COLOR_KEY);
    return isDrawColor(v) ? v : 'red';
  } catch {
    return 'red';
  }
}

/** Keeps the color for the next pin mode (quietly not, when storage is blocked or full). */
export function saveColor(c: DrawColor): void {
  try {
    if (isDrawColor(c)) window.localStorage.setItem(COLOR_KEY, c);
  } catch {
    // kept for this pin mode only
  }
}

/** A color's name for people (a custom one is "Custom"). */
export const colorName = (c: DrawColor): string => (TOOLS_TEXT.names as Record<string, string>)[c] ?? TOOLS_TEXT.customName;

export interface ToolsOptions {
  layer: HTMLElement;
  phone: boolean;
  /** The drawing tools and the color show only when drawing is on (and screenshots are taken). */
  drawing: boolean;
  /** The pintiv button: the bar sits beside it, centered on it. */
  button: () => HTMLElement | null;
  corner: 'bottom-left' | 'bottom-right';
  color: DrawColor;
  /** Mine · All (computers) and the filter button, when Pins are on. */
  scope?: HTMLElement | null;
  filter?: HTMLElement | null;
  /** The first tip ('' for none). */
  tip: string;
  onTool: (t: PinTool) => void;
  onColor: (c: DrawColor, kind: 'default' | 'custom') => void;
  onUndo: () => void;
  /** The bar moved (a resize, the button grew): what sits beside it follows. */
  onPlaced?: () => void;
}

export interface ToolsBar {
  el: HTMLElement;
  tip: HTMLElement;
  setTool(t: PinTool): void;
  setColor(c: DrawColor): void;
  setUndo(on: boolean): void;
  /** The tip's words ('' hides it). */
  setTip(text: string): void;
  /** The first tip fades (after the first click). */
  fadeTip(): void;
  /** The bar's box (client px), or null before it's laid out. */
  rect(): DOMRect | null;
  place(): void;
  closeMenu(): void;
  menuOpen(): boolean;
  /** The pintiv button moved to the other corner (a second init()). */
  setCorner(c: 'bottom-left' | 'bottom-right'): void;
  /** Takes the filter button out (Pins turned off after all). */
  dropPins(): void;
  destroy(): void;
}

/** The bar, its tip and its color menu, in `layer`. */
export function toolsBar(o: ToolsOptions): ToolsBar {
  const { phone } = o;
  const offs: (() => void)[] = [];
  const on = (t: EventTarget, type: string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void => {
    const g = guard('pins', fn);
    t.addEventListener(type, g, opts);
    offs.push(() => t.removeEventListener(type, g, opts));
  };
  let tool: PinTool = 'comment';
  let corner = o.corner;
  let color: DrawColor = o.color;
  const toolBtns = new Map<PinTool, HTMLButtonElement>();
  const tools: PinTool[] = o.drawing ? [...PIN_TOOLS] : ['comment'];
  for (const t of tools) {
    const name = t === 'comment' ? TOOLS_TEXT.comment : DRAW_STRINGS.tool[t];
    const b = h(
      'button',
      { type: 'button', class: 'pv-tb', 'aria-label': name, 'aria-pressed': String(t === tool), title: t === 'comment' ? name : `${name}: ${DRAW_STRINGS.toolHint[t]}`, 'data-tool': t },
      icon(t === 'comment' ? ICON_COMMENT : TOOL_ICONS[t]),
    );
    on(b, 'click', () => {
      if (t !== tool) o.onTool(t);
    });
    toolBtns.set(t, b);
  }
  const sep = (): HTMLElement => h('span', { class: 'pv-tsep', 'aria-hidden': 'true' });
  const undo = o.drawing && !phone ? h('button', { type: 'button', class: 'pv-tb', 'aria-label': DRAW_STRINGS.undo, title: `${DRAW_STRINGS.undo} (Ctrl+Z)`, disabled: true, 'data-act': 'undo' }, icon(ICON_UNDO)) : null;
  if (undo) on(undo, 'click', () => o.onUndo());
  const dot = h('i', { class: 'pv-tdot' });
  const colorBtn = o.drawing ? h('button', { type: 'button', class: 'pv-tb pv-tcolor', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'data-act': 'color' }, dot) : null;
  if (colorBtn) on(colorBtn, 'click', () => (menu ? closeMenu(true) : openMenu()));
  let scope = phone ? null : (o.scope ?? null);
  let filter = o.filter ?? null;
  if (filter && phone) filter.classList.add('pv-f-top');
  const el = h(
    'div',
    { class: phone ? 'pv-tools pv-tools-phone' : 'pv-tools', role: 'toolbar', 'aria-label': TOOLS_TEXT.bar, 'data-pintiv': 'bar', 'data-corner': o.corner },
    ...toolBtns.values(),
    undo && sep(),
    undo,
    colorBtn && sep(),
    colorBtn,
    (scope || (filter && !phone)) && o.drawing ? sep() : null,
    scope,
    phone ? null : filter,
  );
  if (el.lastElementChild?.classList.contains('pv-tsep')) el.lastElementChild.remove();
  const tip = h('div', { class: 'pv-tip', role: 'status', 'data-pintiv': 'tip' });
  o.layer.append(el, tip);
  // Phone browsers: the filter sits top right, on its own.
  if (filter && phone) o.layer.append(filter);

  // A tool with no button here (Hide from the screenshot review, with drawing off) is still kept, so
  // Comment takes pin mode back to plain comments.
  const setTool = (t: PinTool): void => {
    tool = (PIN_TOOLS as readonly string[]).includes(t) ? t : 'comment';
    for (const [k, b] of toolBtns) b.setAttribute('aria-pressed', String(k === tool));
  };
  const setColor = (c: DrawColor): void => {
    color = isDrawColor(c) ? c : 'red';
    dot.style.background = colorHex(color);
    colorBtn?.setAttribute('aria-label', TOOLS_TEXT.colorLabel(colorName(color)));
    colorBtn?.setAttribute('data-color', color);
    syncMenu();
  };

  // The color menu, upward from the color button.
  let menu: HTMLElement | null = null;
  let swatches: HTMLButtonElement[] = [];
  let picker: HTMLInputElement | null = null;
  const syncMenu = (): void => {
    for (const s of swatches) s.setAttribute('aria-pressed', String(s.dataset.color === color));
    const custom = menu?.querySelector<HTMLElement>('[data-act=custom]');
    custom?.setAttribute('aria-pressed', String(!(DRAW_COLORS as readonly string[]).includes(color)));
  };
  const pick = (c: DrawColor, kind: 'default' | 'custom'): void => {
    const changed = c !== color;
    setColor(c);
    if (changed) o.onColor(c, kind);
  };
  function openMenu(): void {
    if (!colorBtn || menu) return;
    swatches = DRAW_COLORS.map((c) => {
      const i = h('i');
      i.style.background = colorHex(c);
      const b = h('button', { type: 'button', class: 'pv-cm-sw', 'aria-label': TOOLS_TEXT.names[c], 'data-color': c }, i);
      b.addEventListener('click', guard('draw', () => {
        pick(c, 'default');
        closeMenu(true);
      }));
      return b;
    });
    const input = h('input', { type: 'color', class: 'pv-cm-input', tabindex: -1, 'aria-hidden': 'true', value: colorHex(color) });
    picker = input;
    // The browser's picker: the color follows as it moves; picked once it's set.
    input.addEventListener('input', guard('draw', () => {
      const v = input.value.toLowerCase();
      if (isDrawColor(v)) setColor(v);
    }));
    input.addEventListener('change', guard('draw', () => {
      const v = input.value.toLowerCase();
      if (!isDrawColor(v)) return;
      setColor(v);
      o.onColor(v, 'custom');
      closeMenu(true);
    }));
    const custom = h('button', { type: 'button', class: 'pv-cm-custom', 'data-act': 'custom' }, h('i', { 'aria-hidden': 'true' }), TOOLS_TEXT.custom);
    custom.addEventListener('click', guard('draw', () => {
      try {
        if (typeof input.showPicker === 'function') input.showPicker();
        else input.click();
      } catch {
        try {
          input.click();
        } catch {
          // no picker in this browser: the defaults stay
        }
      }
    }));
    menu = h(
      'div',
      { class: 'pv-cmenu', role: 'group', 'aria-label': TOOLS_TEXT.color, 'data-pintiv': 'color-menu' },
      h('span', { class: 'pv-cm-lab', 'aria-hidden': 'true' }, TOOLS_TEXT.color),
      h('div', { class: 'pv-cm-row' }, ...swatches),
      h('hr', { class: 'pv-cm-hr' }),
      custom,
      input,
    );
    menu.addEventListener('keydown', guard('draw', (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) {
        // Esc closes the menu only, not pin mode.
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true);
        return;
      }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const i = swatches.indexOf(e.composedPath()[0] as HTMLButtonElement);
      if (i < 0) return;
      e.preventDefault();
      swatches[(i + (e.key === 'ArrowRight' ? 1 : swatches.length - 1)) % swatches.length]?.focus({ preventScroll: true });
    }));
    syncMenu();
    o.layer.append(menu);
    colorBtn.setAttribute('aria-expanded', 'true');
    placeMenu();
    (swatches.find((s) => s.dataset.color === color) ?? custom).focus({ preventScroll: true });
  }
  function closeMenu(focus = false): void {
    if (!menu) return;
    menu.remove();
    menu = null;
    swatches = [];
    picker = null;
    colorBtn?.setAttribute('aria-expanded', 'false');
    if (focus) colorBtn?.focus({ preventScroll: true });
  }
  // A press anywhere else closes it (the picker's own window isn't in the page).
  on(window, 'pointerdown', (e) => {
    if (!menu) return;
    const path = e.composedPath();
    if (path.includes(menu) || (colorBtn && path.includes(colorBtn)) || (picker && path.includes(picker))) return;
    closeMenu();
  }, { capture: true, passive: true });

  const placeMenu = (): void => {
    if (!menu || !colorBtn) return;
    const b = colorBtn.getBoundingClientRect();
    const bar = el.getBoundingClientRect();
    const w = menu.offsetWidth;
    const left = Math.min(innerWidth - w - 8, Math.max(8, b.left + b.width / 2 - w / 2));
    menu.style.left = `${Math.round(left)}px`;
    // Upward from the bar; downward from a bar in the window's top half (the button moved up there).
    const down = barHigh(bar);
    menu.style.bottom = down ? 'auto' : `${Math.round(innerHeight - bar.top + BAR_GAP + 2)}px`;
    menu.style.top = down ? `${Math.round(bar.bottom + BAR_GAP + 2)}px` : '';
  };

  const place = (): void => {
    const btn = o.button();
    const r = btn?.isConnected ? btn.getBoundingClientRect() : null;
    const right = corner !== 'bottom-left';
    if (r && r.width > 0) {
      const mid = r.top + r.height / 2;
      el.style.bottom = `${Math.max(4, Math.round(innerHeight - mid - el.offsetHeight / 2))}px`;
      if (phone) {
        // Left of Done (right of it from the bottom-left corner), as wide as the room.
        el.style.left = right ? '8px' : `${Math.round(r.right + 8)}px`;
        el.style.right = 'auto';
        el.style.maxWidth = `${Math.max(120, Math.round(right ? r.left - 14 : innerWidth - r.right - 14))}px`;
      } else if (right) {
        el.style.right = `${Math.round(innerWidth - r.left + BAR_GAP)}px`;
        el.style.left = 'auto';
        el.style.maxWidth = `${Math.max(160, Math.round(r.left - BAR_GAP - 8))}px`;
      } else {
        el.style.left = `${Math.round(r.right + BAR_GAP)}px`;
        el.style.right = 'auto';
        el.style.maxWidth = `${Math.max(160, Math.round(innerWidth - r.right - BAR_GAP - 8))}px`;
      }
    }
    // The tip and the Sent toast sit above the bar: its right edge (left edge from the left corner), BAR_GAP up.
    const bar = el.getBoundingClientRect();
    if (bar.width > 0) {
      const layer = o.layer.style;
      layer.setProperty('--pv-tb-top', `${Math.round(innerHeight - bar.top + BAR_GAP)}px`);
      layer.setProperty('--pv-tb-right', `${Math.round(innerWidth - bar.right)}px`);
      layer.setProperty('--pv-tb-left', `${Math.round(bar.left)}px`);
      layer.setProperty('--pv-tb-h', `${Math.round(innerHeight - bar.top)}px`);
      // A bar in the window's top half (the button moved up there): the tip and the toasts go under it.
      layer.setProperty('--pv-tb-below', `${Math.round(bar.bottom + BAR_GAP)}px`);
      o.layer.classList.toggle('pv-tools-high', barHigh(bar));
    }
    placeMenu();
    o.onPlaced?.();
  };
  on(window, 'resize', place, { passive: true });
  // Measured again once its pop-in animation ends (a box measured mid-animation is scaled down).
  on(el, 'animationend', place);
  // The button grows into its "Done Esc" pill as pin mode starts: the bar follows its width.
  let ro: ResizeObserver | null = null;
  try {
    const btn = o.button();
    if (btn && typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(guard('pins', () => place()));
      ro.observe(btn);
    }
  } catch {
    ro = null;
  }
  const setSide = (): void => {
    o.layer.classList.remove('pv-tools-left', 'pv-tools-right');
    o.layer.classList.add('pv-tools-on', `pv-tools-${corner === 'bottom-left' ? 'left' : 'right'}`);
    el.dataset.corner = corner;
  };
  setSide();

  let faded = false;
  const setTip = (text: string): void => {
    tip.textContent = text;
    tip.hidden = !text;
    tip.classList.remove('pv-tip-out');
    o.onPlaced?.();
  };
  setTip(o.tip);
  setColor(color);
  place();

  return {
    el,
    tip,
    setTool,
    setColor,
    setUndo: (v) => {
      if (undo) undo.disabled = !v;
    },
    setTip,
    fadeTip: () => {
      if (faded || tip.hidden) return;
      faded = true;
      tip.classList.add('pv-tip-out');
      window.setTimeout(guard('pins', () => {
        if (!tip.classList.contains('pv-tip-out')) return;
        tip.hidden = true;
        o.onPlaced?.();
      }), 300);
    },
    rect: () => {
      const r = el.getBoundingClientRect();
      return r.width > 0 ? r : null;
    },
    place,
    setCorner: (c) => {
      if (c === corner) return;
      corner = c;
      setSide();
      place();
    },
    closeMenu: () => closeMenu(),
    menuOpen: () => menu !== null,
    dropPins: () => {
      scope?.remove();
      filter?.remove();
      scope = null;
      filter = null;
      const last = el.lastElementChild;
      if (last?.classList.contains('pv-tsep')) last.remove();
      place();
    },
    destroy: () => {
      closeMenu();
      for (const off of offs.splice(0)) off();
      ro?.disconnect();
      el.remove();
      tip.remove();
      filter?.remove();
    },
  };
}

export const TOOLS_CSS = `
.pv-btn[data-tools]{background:#040838;box-shadow:0 12px 32px rgba(5,8,56,.22)}
.pv-btn[data-tools] .pv-words{max-width:260px;opacity:1;padding:var(--pv-wp)}
.pv-btn[data-tools=compact]{height:46px;border-radius:23px}
.pv-btn[data-tools=compact] .pv-disc{width:46px;height:46px}
.pv-btn[data-tools=compact] .pv-words{padding:0 10px 0 16px;font-size:13px;gap:0}
.pv-btn[data-tools=compact] kbd{display:none}
.pv-tools{position:fixed;bottom:24px;right:206px;left:auto;display:flex;align-items:center;gap:2px;height:52px;box-sizing:border-box;padding:6px 8px 6px 6px;background:#070a2b;color:#f6f7fb;border-radius:28px;box-shadow:0 4px 14px rgba(4,8,56,.28);pointer-events:auto;z-index:4;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;animation:pv-pop .14s ease-out}
.pv-tools::-webkit-scrollbar{display:none}
.pv-layer .pv-tb{all:unset;box-sizing:border-box;width:40px;height:40px;border-radius:20px;display:grid;place-items:center;cursor:pointer;color:#f6f7fb;flex:none}
.pv-layer .pv-tb:hover{background:rgba(255,255,255,.12)}
.pv-layer .pv-tb[aria-pressed=true]{background:var(--pv-blue);color:var(--pv-on,#fff)}
.pv-layer .pv-tb[disabled]{opacity:.4;cursor:default;background:none}
.pv-tb .pv-ic{display:grid;place-items:center}
.pv-tsep{width:1px;height:24px;background:rgba(255,255,255,.2);flex:none}
.pv-tdot{display:block;width:22px;height:22px;border-radius:50%;box-sizing:border-box;border:2.4px solid #fff}
.pv-layer .pv-tcolor[aria-expanded=true]{box-shadow:inset 0 0 0 2px #fff}
.pv-tools .pv-f-scope{background:rgba(255,255,255,.12);border:0;box-shadow:none;padding:4px;gap:2px;flex:none;margin:0 2px}
.pv-layer .pv-tools .pv-f-scope button{padding:0 10px;height:28px;line-height:28px;border-radius:16px;font-size:14px;font-weight:500;color:rgba(255,255,255,.75)}
.pv-layer .pv-tools .pv-f-scope button[aria-pressed=true]{background:var(--pv-blue);color:var(--pv-on,#fff)}
.pv-layer .pv-tools .pv-f-btn{width:36px;height:36px;background:transparent;border:0;box-shadow:none;color:#fff;flex:none;margin-left:2px}
.pv-layer .pv-tools .pv-f-btn:hover{background:rgba(255,255,255,.12)}
.pv-tools .pv-f-badge{top:-2px;right:-6px;min-width:20px;height:18px;line-height:18px;font-size:11px;box-shadow:none}
.pv-layer .pv-tb:focus-visible,.pv-tools .pv-f-scope button:focus-visible,.pv-tools .pv-f-btn:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:-1px}
.pv-tools-phone{height:42px;padding:4px 5px 4px 4px;gap:1px;border-radius:24px}
.pv-layer .pv-tools-phone .pv-tb{width:32px;height:32px;border-radius:16px}
.pv-tools-phone .pv-ic svg{max-width:18px;max-height:18px}
.pv-tools-phone .pv-tdot{width:19px;height:19px;border-width:2px}
.pv-layer .pv-f-btn.pv-f-top{position:fixed;top:calc(8px + env(safe-area-inset-top,0px));right:12px;width:36px;height:36px;z-index:4;pointer-events:auto;border:0;box-shadow:0 2px 6px rgba(4,8,56,.25)}
.pv-tip{position:fixed;right:var(--pv-tb-right,206px);bottom:var(--pv-tb-top,88px);max-width:calc(100vw - 16px);box-sizing:border-box;padding:8px 14px;border-radius:10px;background:#070a2b;color:#fff;font-size:13px;line-height:16px;font-weight:400;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none;z-index:4;transition:opacity .3s ease}
.pv-tools-left .pv-tip{right:auto;left:var(--pv-tb-left,206px)}
.pv-tip[hidden]{display:none}
.pv-tip.pv-tip-out{opacity:0}
.pv-tools-phone~.pv-tip{right:0;left:0;margin:0 auto;width:max-content;border-radius:16px;font-weight:500;padding:8px 16px}
.pv-layer:has(.pv-mk-b:not([hidden])) .pv-tools-phone~.pv-tip{bottom:calc(var(--pv-tb-top,88px) + 43px)}
.pv-cmenu{position:fixed;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;padding:14px 16px;background:#fff;color:#1b1c33;border:1px solid #e3e5ee;border-radius:16px;box-shadow:0 8px 24px rgba(4,8,56,.18);pointer-events:auto;z-index:7;animation:pv-pop .14s ease-out}
.pv-cm-lab{font-size:13px;font-weight:500;color:#6b7087;line-height:16px}
.pv-cm-row{display:flex;gap:10px}
.pv-layer .pv-cm-sw{all:unset;box-sizing:border-box;width:24px;height:24px;border-radius:50%;cursor:pointer;display:grid;place-items:center}
.pv-cm-sw i{display:block;width:24px;height:24px;border-radius:50%;box-sizing:border-box;border:1px solid #d1d4de}
.pv-cm-sw[aria-pressed=true] i{border:0;box-shadow:0 0 0 3px var(--pv-blue,#2504fd)}
.pv-cm-hr{border:0;border-top:1px solid #e3e5ee;margin:0}
.pv-layer .pv-cm-custom{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:10px;cursor:pointer;font-size:14px;line-height:18px;color:#1b1c33}
.pv-cm-custom i{display:block;width:24px;height:24px;border-radius:50%;background:conic-gradient(#e5342b,#ff9500,#ffd23f,#34c759,#2504fd,#b620e0,#e5342b)}
.pv-cm-custom[aria-pressed=true] i{box-shadow:0 0 0 3px var(--pv-blue,#2504fd)}
.pv-cm-input{position:absolute;left:16px;bottom:8px;width:1px;height:1px;opacity:0;border:0;padding:0;pointer-events:none}
.pv-cm-sw:focus-visible,.pv-cm-custom:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-layer.pv-tools-on .pv-sent{left:auto;right:var(--pv-tb-right,206px);bottom:var(--pv-tb-top,88px);margin:0}
.pv-layer.pv-tools-on.pv-tools-left .pv-sent{right:auto;left:var(--pv-tb-left,206px)}
.pv-layer.pv-tools-on .pv-hinttoast{bottom:var(--pv-tb-top,88px)}
.pv-layer.pv-tools-high .pv-tip,.pv-layer.pv-tools-on.pv-tools-high .pv-sent,.pv-layer.pv-tools-on.pv-tools-high .pv-hinttoast{top:var(--pv-tb-below);bottom:auto!important}
.pv-layer.pv-tools-on .pv-tools-phone~.pv-sent{left:0;right:0;margin:0 auto}
.pv-layer:has(.pv-dock:not([hidden]),.pv-sheet) :is(.pv-tools-phone,.pv-tip,.pv-f-top){display:none}
@media (forced-colors:active){.pv-layer .pv-tb[aria-pressed=true],.pv-layer .pv-tcolor[aria-expanded=true],.pv-cm-sw[aria-pressed=true],.pv-cm-custom[aria-pressed=true]{outline:2px solid Highlight}.pv-tdot,.pv-cm-sw i,.pv-cm-custom i{forced-color-adjust:none}}
@media (prefers-reduced-motion:reduce){.pv-tip{transition:none}}
`;
