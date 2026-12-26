// The pintiv button, bottom-right, 24 px in (or where `position` puts it: either bottom corner,
// 0 to 400 px in; or where the visitor moved it): it turns commenting on and off.
// Off, the brand disc with the white mark and the grab cursor: a press that moves DRAG_PX is a drag,
// and Shift + arrow keys move it too; the first time in a browser, hovering it shows the tip "Click to
// comment · Drag to move". All three are the UI chunk's (ui/move.ts), loaded on the press, the
// keys or that first hover; only the visitor's saved spot is read with the page. On, white with a 3 px brand ring and the brand mark. Hover (on) or
// focus grows it into one pill, "Send feedback ⌥⇧F" (off) or "Done Esc" (on): the words are part
// of the button, so a click anywhere on the pill does what the button does. The pill grows toward
// the middle of the page: to the left from the bottom-right corner, to the right from bottom-left. One tab stop. Drawn
// in pintiv's shadow root with a constructable stylesheet. Branding's accent replaces the brand blue
// through the --pv-a* custom properties: the fill and the mark on it from the page load (the
// config's buttonColors, set on pintiv's element: --pv-a and --pv-ao, and --pv-ad and --pv-aod for
// the dark scheme, swapped in below; the disc's shadow, and the ring and mark while on, follow the
// fill until then), and all of them once the UI chunk loads (ui/brand.ts). In pin mode the UI sets
// data-tools on it, and its own sheet (ui/tools.ts, in the same shadow root) keeps the pill open.
// Branding's button label `icon_only` keeps it to the disc: the pill's words never show (hover,
// focus and pin mode only darken its shadow), and its tooltip (the native title) says "Send
// feedback" ("Done" while on) instead; its accessible name and the shortcut (aria-keyshortcuts)
// stay as they are.
// The disc follows the pin visibility rule: its mark and a 2 px ring are the edge color, the dark
// ink #040838 on a light accent (under 3:1 with white) and white on any other (pintiv's blue
// included), so the disc stands out on a white page and on a dark one alike.
import { svg } from '../shared/svg.ts';
import { ariaShortcut, shortcutLabel, type Shortcut } from './shortcut.ts';
import type { Position } from './position.ts';

// pintiv's mark and the stylesheet helper, which the UI uses too: in a module of their own, so the
// npm build keeps the button out of the chunk the UI shares.
import { MARK_BOX, MARK_PATH, sheet } from '../shared/mark.ts';

export { MARK_BOX, MARK_PATH, sheet };

/** The pill's words, off and on. */
export const BUTTON_TEXT = { off: 'Send feedback', on: 'Done', onKey: 'Esc' } as const;
/** localStorage: the hover tip was seen in this browser (any app); set by ui/move.ts. */
export const TIP_KEY = 'pintiv.tip';
/**
 * The button off and on: 56 px disc; the pill #040838, 18 px in, 12 px gaps; the words 600 14 px, the keys 500 13 px #9a9fb5.
 * The font is system-ui alone: every browser pintiv supports (README: the build's targets) has it,
 * so the names that used to follow it never applied.
 */
const CSS =
  ':host{all:initial}' +
  '.pv-launch{--pv-wp:0 12px 0 18px;position:fixed;bottom:min(var(--pv-y),calc(100% - 80px));z-index:2147483647;display:flex;font:500 14px/1.2 system-ui,sans-serif}' +
  '.pv-launch[hidden],.pv-words[hidden]{display:none}' +
  '.pv-launch[data-corner=bottom-left]{--pv-wp:0 18px 0 12px}' +
  '.pv-launch[data-corner=bottom-left] .pv-btn{flex-direction:row-reverse}' +
  '.pv-btn{all:unset;box-sizing:border-box;display:flex;align-items:center;height:56px;border-radius:28px;cursor:grab;touch-action:none;transition:background-color .15s,box-shadow .15s}' +
  '.pv-words{display:flex;align-items:center;gap:12px;max-width:0;overflow:hidden;opacity:0;white-space:nowrap;box-sizing:border-box;transition:max-width .18s,opacity .15s,padding .18s}' +
  '.pv-say{color:#fff;font-weight:600}' +
  '.pv-words kbd{font:inherit;font-size:13px;color:#9a9fb5}' +
  '.pv-disc{box-sizing:border-box;width:56px;height:56px;border-radius:50%;flex:none;display:grid;place-items:center;background:var(--pv-a,#2504fd);color:var(--pv-ao,#fff);border:2px solid var(--pv-ao,#fff);box-shadow:0 8px 20px color-mix(in srgb,var(--pv-a,#2504fd) 30%,transparent)}' +
  '.pv-btn[data-on] .pv-disc{background:#fff;color:var(--pv-aw,var(--pv-a,#2504fd));border:3px solid var(--pv-aw,var(--pv-a,#2504fd))}' +
  '.pv-btn:focus-visible{outline:3px solid var(--pv-aw,#9d8cff);outline-offset:3px;background:#040838;box-shadow:0 12px 32px rgba(5,8,56,.22)}' +
  '@media (hover:hover){.pv-btn[data-on]:hover{background:#040838;box-shadow:0 12px 32px rgba(5,8,56,.22)}.pv-btn[data-on]:hover .pv-words{max-width:260px;opacity:1;padding:var(--pv-wp)}}' +
  '.pv-btn:focus-visible .pv-words{max-width:260px;opacity:1;padding:var(--pv-wp)}' +
  '@media (prefers-color-scheme:dark){.pv-launch{--pv-a:var(--pv-ad);--pv-ao:var(--pv-aod)}}' +
  '@media (prefers-reduced-motion:reduce){.pv-btn,.pv-words{transition:none}}';

/** How the button was used: its disc, or the words of its pill. */
export type ButtonVia = 'button' | 'label';

export interface Button {
  el: HTMLButtonElement;
  setVisible(v: boolean): void;
  /**
   * On: the white disc and "Done Esc"; off: the brand disc and "Send feedback". `iconOnly`
   * (Branding's `icon_only`): the disc alone, its words as the tooltip.
   */
  setOn(on: boolean, iconOnly?: boolean): void;
  /** Moves it to `p`'s corner, `p.x` and `p.y` px in. */
  setPosition(p: Position): void;
}

export function drawButton(
  root: ShadowRoot,
  shortcut: Shortcut | null,
  onClick: (via: ButtonVia) => void,
  onEsc: () => void,
  position: Position,
  onMove: (e: Event) => void,
): Button {
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet(CSS)];
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = ''): HTMLElementTagNameMap[K] => {
    const el = document.createElement(tag);
    el.className = className;
    return el;
  };
  const wrap = make('div', 'pv-launch');
  wrap.hidden = true;
  const btn = make('button', 'pv-btn');
  btn.type = 'button';
  btn.setAttribute('data-pintiv', 'button');
  const words = make('span', 'pv-words');
  words.setAttribute('aria-hidden', 'true');
  const say = make('span', 'pv-say');
  const kbd = make('kbd');
  const keys = shortcut ? shortcutLabel(shortcut) : '';
  if (shortcut) btn.setAttribute('aria-keyshortcuts', ariaShortcut(shortcut));
  words.append(say, kbd);
  const disc = make('span', 'pv-disc');
  disc.append(svg([20, 24, MARK_BOX, ['path', { d: MARK_PATH, fill: 'currentColor', 'fill-rule': 'evenodd' }]]));
  btn.append(words, disc);
  // A click on the words is the label's (counted apart); Enter and Space are the button's.
  btn.addEventListener('click', (e) => onClick(e.composedPath().includes(words) ? 'label' : 'button'));
  btn.addEventListener('keydown', (e) => {
    const on = btn.hasAttribute('data-on');
    if (e.key === 'Escape' && on) {
      e.preventDefault();
      onEsc();
    }
    // Shift + an arrow key moves it, while off.
    if (e.shiftKey && !on && /^Arrow/.test(e.key)) {
      e.preventDefault();
      onMove(e);
    }
  });
  // The UI chunk (ui/move.ts) takes a press (a drag once it moves DRAG_PX, else the click it was),
  // and, the first time in this browser, a hover (the tip) or the focus (screen readers told how to move it).
  btn.addEventListener('pointerdown', onMove);
  try {
    if (!localStorage.getItem(TIP_KEY)) {
      btn.addEventListener('pointerenter', onMove);
      btn.addEventListener('focus', onMove);
    }
  } catch {
    // no tip where storage throws: it would show on every page
  }
  wrap.append(btn);
  root.append(wrap);
  const setOn = (on: boolean, iconOnly?: boolean): void => {
    btn.toggleAttribute('data-on', on);
    say.textContent = on ? BUTTON_TEXT.on : BUTTON_TEXT.off;
    kbd.textContent = on ? BUTTON_TEXT.onKey : keys;
    btn.setAttribute('aria-label', on ? BUTTON_TEXT.on : BUTTON_TEXT.off);
    // Icon only: no pill (`.pv-words[hidden]`), and the words as the tooltip; else no tooltip (the pill says them).
    words.hidden = !!iconOnly;
    btn.title = iconOnly ? say.textContent : '';
  };
  setOn(false);
  // Set on the element (CSSOM, which a strict style-src allows): the side away from the corner is cleared.
  const setPosition = (p: Position): void => {
    const left = p.corner === 'bottom-left';
    wrap.setAttribute('data-corner', p.corner);
    wrap.style.left = left ? `${p.x}px` : '';
    wrap.style.right = left ? '' : `${p.x}px`;
    // Its height, kept 24 px from the top as the window shrinks (the sheet's min()): it keeps its side and stays on screen.
    wrap.style.setProperty('--pv-y', `${p.y}px`);
  };
  setPosition(position);
  return { el: btn, setVisible: (v) => void (wrap.hidden = !v), setOn, setPosition };
}
