// The pintiv button, bottom-right, 24 px in: it turns commenting on and off. Off, the
// brand disc with the white mark; on, white with a 3 px brand ring and the brand mark. Hover or
// focus grows it into one pill, "Send feedback ⌥⇧F" (off) or "Done Esc" (on): the words are part
// of the button, so a click anywhere on the pill does what the button does. One tab stop. Drawn
// in pintiv's shadow root with a constructable stylesheet.
import { svg } from '../shared/svg.ts';
import { ariaShortcut, shortcutLabel, type Shortcut } from './shortcut.ts';

/** pintiv's mark (the pintiv pin), from the approved design: 41 × 49, one filled path. */
export const MARK_PATH =
  'M17.8 47.03C12.99 42.04 5.12 33.46 4.17 32.21C0.83 27.79-0.72 21.65 0.32 17.01C2.22 8.57 8.11 2.41 16.17 0.54C31.53-3.05 45.18 11.96 39.81 26.54C38.64 29.66 36.52 32.81 33.08 36.53C21.89 48.5 21.49 48.88 20.46 48.88C19.7 48.88 19.29 48.61 17.8 47.03ZM12.29 32.56C14.51 30.31 15.73 29.82 19.89 29.58C23.82 29.36 25.4 28.98 27.35 27.71C34.3 23.25 33.29 13.1 25.53 9.44C23.82 8.62 23.5 8.57 20.84 8.57C18.07 8.57 17.88 8.6 15.92 9.57C13.4 10.82 11.63 12.61 10.44 15.17L9.57 16.98L9.49 25.07C9.41 33.43 9.46 33.95 10.49 33.95C10.74 33.95 11.55 33.32 12.29 32.56Z';
export const MARK_BOX = '0 0 41 49';

/** The pill's words, off and on. */
export const BUTTON_TEXT = { off: 'Send feedback', on: 'Done', onKey: 'Esc' } as const;

/** The button off and on: 56 px disc; the pill #040838, 18 px in, 12 px gaps; the words 600 14 px, the keys 500 13 px #9a9fb5. */
const CSS = `
:host{all:initial}
.pv-launch{position:fixed;right:24px;bottom:24px;z-index:2147483647;display:flex;font:500 14px/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.pv-launch[hidden]{display:none}
.pv-btn{all:unset;box-sizing:border-box;display:flex;align-items:center;height:56px;border-radius:28px;cursor:pointer;transition:background-color .15s ease,box-shadow .15s ease}
.pv-words{display:flex;align-items:center;gap:12px;max-width:0;overflow:hidden;opacity:0;white-space:nowrap;box-sizing:border-box;transition:max-width .18s ease,opacity .15s ease,padding .18s ease}
.pv-say{color:#fff;font-weight:600}
.pv-words kbd{font:inherit;font-size:13px;color:#9a9fb5}
.pv-disc{box-sizing:border-box;width:56px;height:56px;border-radius:50%;flex:none;display:grid;place-items:center;background:#2504fd;color:#fff;box-shadow:0 8px 20px rgba(36,5,252,.3)}
.pv-disc svg{width:20px;height:24px}
.pv-btn[data-on] .pv-disc{background:#fff;color:#2504fd;border:3px solid #2504fd}
.pv-btn:focus-visible{outline:3px solid #9d8cff;outline-offset:3px}
@media (hover:hover){.pv-btn:hover{background:#040838;box-shadow:0 12px 32px rgba(5,8,56,.22)}.pv-btn:hover .pv-words{max-width:260px;opacity:1;padding:0 12px 0 18px}}
.pv-btn:focus-visible{background:#040838;box-shadow:0 12px 32px rgba(5,8,56,.22)}
.pv-btn:focus-visible .pv-words{max-width:260px;opacity:1;padding:0 12px 0 18px}
@media (prefers-reduced-motion:reduce){.pv-btn,.pv-words{transition:none}}
`;

/** How the button was used: its disc, or the words of its pill. */
export type ButtonVia = 'button' | 'label';

export interface Button {
  el: HTMLButtonElement;
  setVisible(v: boolean): void;
  /** On: the white disc and "Done Esc"; off: the brand disc and "Send feedback". */
  setOn(on: boolean): void;
}

export function sheet(css: string): CSSStyleSheet {
  const s = new CSSStyleSheet();
  s.replaceSync(css);
  return s;
}

export function drawButton(root: ShadowRoot, shortcut: Shortcut | null, onClick: (via: ButtonVia) => void, onEsc: () => void): Button {
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet(CSS)];
  const wrap = document.createElement('div');
  wrap.className = 'pv-launch';
  wrap.hidden = true;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'pv-btn';
  btn.setAttribute('data-pintiv', 'button');
  const words = document.createElement('span');
  words.className = 'pv-words';
  words.setAttribute('aria-hidden', 'true');
  const say = document.createElement('span');
  say.className = 'pv-say';
  const kbd = document.createElement('kbd');
  const keys = shortcut ? shortcutLabel(shortcut) : '';
  if (shortcut) btn.setAttribute('aria-keyshortcuts', ariaShortcut(shortcut));
  words.append(say, kbd);
  const disc = document.createElement('span');
  disc.className = 'pv-disc';
  disc.append(svg([20, 24, MARK_BOX, ['path', { d: MARK_PATH, fill: 'currentColor', 'fill-rule': 'evenodd' }]]));
  btn.append(words, disc);
  // A click on the words is the label's (counted apart); Enter and Space are the button's.
  btn.addEventListener('click', (e) => onClick(e.composedPath().includes(words) ? 'label' : 'button'));
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && btn.hasAttribute('data-on')) {
      e.preventDefault();
      onEsc();
    }
  });
  wrap.append(btn);
  root.append(wrap);
  const setOn = (on: boolean): void => {
    btn.toggleAttribute('data-on', on);
    say.textContent = on ? BUTTON_TEXT.on : BUTTON_TEXT.off;
    kbd.textContent = on ? BUTTON_TEXT.onKey : keys;
    btn.setAttribute('aria-label', on ? BUTTON_TEXT.on : BUTTON_TEXT.off);
  };
  setOn(false);
  return { el: btn, setVisible: (v) => void (wrap.hidden = !v), setOn };
}
