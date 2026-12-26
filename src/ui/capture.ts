// DOM capture of the visible viewport, with masking done in the cloned DOM before anything is drawn.
import { createContext, destroyContext, domToCanvas } from 'modern-screenshot';
import { PINTIV_INTERNAL } from '../shared/internal.ts';
import { guard } from './diagnostics.ts';
import { screenshotHiding } from '../shared/hiding.ts';
import { GLYPH_CSS, iconParts, noFonts, pageFonts, type FontPlan } from './fonts.ts';
import type { ScreenshotHiding } from '../shared/types.ts';

/** Password, card and one-time-code fields: masked at `standard` and `secure_fields_only`. */
export const BUILT_IN_MASK =
  'input[type="password" i],[autocomplete^="cc-" i],[autocomplete~="current-password" i],' +
  '[autocomplete~="new-password" i],[autocomplete~="one-time-code" i]';
/**
 * Password and one-time-code fields: masked at every level, `none` included. At `none` this is
 * the whole selector, with only shownPassword checked besides (no card heuristics).
 */
export const ALWAYS_MASK = 'input[type="password" i],[autocomplete~="one-time-code" i]';
/** What the app's code marks private in the page: masked at `standard` only (as init's `mask`). */
export const APP_MASK = '[data-pintiv-mask]';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Capture {
  canvas: HTMLCanvasElement;
  /** The hiding level it was masked at, sent as `meta.screenshotHiding` (absent: `standard`). */
  hiding?: ScreenshotHiding;
  width: number;
  height: number;
  scale: number;
  viewportW: number;
  viewportH: number;
}

export interface ClonePairing {
  /** Called on each live child before it is cloned (document order). */
  filter: (node: Node) => boolean;
  /** Called with each element's finished clone (post-order). */
  onCloneEachNode: (clone: Node) => void;
  /** Replaces placeholders and undoes the page-scroll transform; false when the capture must be dropped. */
  finish: () => boolean;
  aborted: () => boolean;
}

// A 1x1 #e5e7eb PNG, used for images that can't be fetched.
const GRAY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mN4+vw1AAVsArjs/Cr/AAAAAElFTkSuQmCC';
const GRAY = '#e5e7eb';
const MAX_RECTS = 500;
const CARD_RE = /card|cc[-_ ]?(num|no|cid|cvv|csc)|creditcard|\bpan\b|cvv|cvc|csc|security.?code/i;
const SECRET_AC = /(^|\s)(current-password|new-password|one-time-code)(\s|$)/i;
const NOT_CARD_RE = /phone|mobile|tel|order|track|imei|invoice|ref/i;
/** A password field by its name, also once a show-password toggle made it type=text. */
const PASSWORD_NAME_RE = /passw|^pwd$|passcode/i;
const CB_PROPS = ['transform', 'translate', 'rotate', 'scale', 'perspective', 'filter', 'backdrop-filter'];
const TEXTISH = /^(text|tel|number|search)?$/;
// Clones whose content isn't just text and background: masked ones are swapped for a plain box.
const REPLACED = /^(img|canvas|video|audio|iframe|html|object|embed|picture|svg)$/i;
const BLACK =
  ';background:#000!important;background-image:none!important;color:transparent!important;' +
  '-webkit-text-fill-color:transparent!important;text-shadow:none!important;box-shadow:none!important;' +
  'caret-color:transparent!important;appearance:none!important;-webkit-appearance:none!important';

/**
 * What a capture at `hiding` masks: at `standard` (and any level the SDK doesn't know), the
 * built-in selector, the app's marks and each valid extra one; at `secure_fields_only`, the
 * built-in selector alone (the app's marks and `mask` are ignored); at `none`, ALWAYS_MASK:
 * password and one-time-code fields, and password fields shown as text (see isMasked). An
 * unusable selector still masks everything (fail closed).
 */
export function maskSelector(extra: readonly string[], hiding: unknown = 'standard'): string {
  const level = screenshotHiding(hiding);
  if (level === 'none') return ALWAYS_MASK;
  if (level === 'secure_fields_only') return BUILT_IN_MASK;
  let out = `${BUILT_IN_MASK},${APP_MASK}`;
  try {
    const frag = document.createDocumentFragment();
    const probe = document.createElement('i');
    probe.id = 'pintiv-probe';
    frag.appendChild(probe);
    for (const s of Array.isArray(extra) ? extra : []) {
      if (typeof s !== 'string' || !s.trim()) continue;
      try {
        // The probe must still match after it: an open comment or string would swallow what follows.
        if (frag.querySelector(`${s}\n,#pintiv-probe`) === probe) out += `,${s}`;
      } catch {
        // Invalid selector: dropped.
      }
    }
  } catch {
    // No document: built-ins only.
  }
  return out;
}

/** An input that looks like a card field, judged by its own attributes and current value only. */
export function isCardNumberLike(el: Element): boolean {
  if (el.nodeName.toUpperCase() !== 'INPUT') return false;
  const a = (n: string): string => el.getAttribute(n) ?? '';
  if (!TEXTISH.test(a('type').toLowerCase())) return false;
  if (CARD_RE.test(['name', 'id', 'autocomplete', 'aria-label', 'placeholder', 'title'].map(a).join(' '))) return true;
  const v = String((el as HTMLInputElement).value ?? '');
  const d = v.replace(/[ -]/g, '');
  if (!/^[\d -]+$/.test(v) || !/^\d{13,19}$/.test(d)) return false;
  // A card-shaped field (numeric, 19-23 long) with 13-19 digits, typed right or not.
  const max = Number(a('maxlength'));
  if (a('inputmode').toLowerCase() === 'numeric' && max >= 19 && max <= 23) return true;
  // Otherwise any Luhn-valid 13-19 digit value, except in fields that say they hold something
  // else (phone numbers, order and tracking IDs, IMEIs).
  if (a('type').toLowerCase() === 'tel' || /^tel/i.test(a('autocomplete')) || NOT_CARD_RE.test(`${a('name')} ${a('id')}`)) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    const n = (d.charCodeAt(d.length - 1 - i) - 48) * (i % 2 ? 2 : 1);
    sum += n > 9 ? n - 9 : n;
  }
  return sum % 10 === 0;
}

/** Inputs seen as password fields on this page since pintiv's UI loaded (see watchPasswords). */
const wasPassword = new WeakSet<Element>();
/** Roots (the document, open shadow roots) being watched. */
const watched = new WeakSet<Node>();
let observer: MutationObserver | null = null;
const PASSWORD_AC = /(^|\s)(current-password|new-password)(\s|$)/i;
const isInput = (n: Node): boolean => n.nodeName.toUpperCase() === 'INPUT';
const isPasswordType = (el: Element): boolean => /^password$/i.test(el.getAttribute('type') ?? '');

// Each element of a subtree (the node itself included), open shadow roots' too: password inputs
// are remembered, and each shadow root found is watched.
const scan = (node: Node, each?: (el: Element) => void): void => {
  if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return;
  const els = (node as ParentNode).querySelectorAll('*');
  const visit = (el: Element): void => {
    if (isInput(el) && isPasswordType(el)) wasPassword.add(el);
    each?.(el);
    // Not pintiv's own UI (its host, <pintiv-sdk>): its changes are never the page's passwords.
    if (el.shadowRoot && el.nodeName.toUpperCase() !== 'PINTIV-SDK') remember(el.shadowRoot);
  };
  if (node.nodeType === 1) visit(node as Element);
  els.forEach(visit);
};

// Watches a root (the document, an open shadow root) once, and remembers its password fields.
const remember = (root: Document | ShadowRoot): void => {
  if (!watched.has(root) && observer) {
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['type'], attributeOldValue: true });
    watched.add(root);
  }
  scan(root);
};

// A type attribute changed from password. Or, within one batch of changes (in either order), a
// remembered password input (or what held it) taken out of a parent and a text-entry input put in
// the same parent: a toggle that swaps elements, as keyed or v-if renders do. Added subtrees are
// scanned, so password fields and shadow roots that arrive later are remembered and watched.
const onMutations = (recs: MutationRecord[]): void => {
  try {
    const lost = new Set<Node>();
    const gained: [Node, Element][] = [];
    for (const r of recs) {
      if (r.type === 'attributes') {
        if (/^password$/i.test(r.oldValue ?? '')) wasPassword.add(r.target as Element);
        continue;
      }
      r.removedNodes.forEach((n) => {
        let had = wasPassword.has(n as Element);
        if (!had && n.nodeType === 1) (n as Element).querySelectorAll('input').forEach((e) => (had ||= wasPassword.has(e)));
        if (had) lost.add(r.target);
      });
      r.addedNodes.forEach((n) =>
        scan(n, (el) => {
          if (isInput(el) && TEXTISH.test((el.getAttribute('type') ?? '').toLowerCase())) gained.push([r.target, el]);
        }),
      );
    }
    for (const [parent, el] of gained) if (lost.has(parent)) wasPassword.add(el);
  } catch {
    // dropped
  }
};

/**
 * Remembers the page's password fields from the first open on, for the page's life: those there
 * (open shadow roots included), and each one a show-password toggle turns into text later (its
 * `type` changes from `password`, or an input takes its place). Called on each open and capture;
 * one MutationObserver, on `type` changes and child lists only (added subtrees are scanned, so
 * shadow roots that arrive later are watched; one attached to an element already on the page is
 * found at the next capture). Never throws. Nothing runs before feedback opens.
 */
export function watchPasswords(doc: Document = document): void {
  try {
    observer ??= new MutationObserver(onMutations);
    remember(doc);
  } catch {
    // Not watched: the checks below still cover what declares itself a password.
  }
}

/**
 * A password field shown as text, covered at every level (`none` included): one seen as a password
 * field on this page, or a text-entry input that says it holds a password (`autocomplete`
 * current-password or new-password, a password-like name or id), so one revealed before pintiv
 * opened is too. Checkboxes, buttons and email fields named after passwords are not.
 */
export function shownPassword(el: Element): boolean {
  if (!isInput(el)) return false;
  if (wasPassword.has(el)) return true;
  if (!TEXTISH.test((el.getAttribute('type') ?? '').toLowerCase())) return false;
  if (PASSWORD_AC.test(el.getAttribute('autocomplete') ?? '')) return true;
  return PASSWORD_NAME_RE.test(el.getAttribute('name') ?? '') || PASSWORD_NAME_RE.test(el.id);
}

/** A field's own words that say it holds a sign-in or verification code. */
const CODE_NAME_RE = /otp|one.?time|totp|2fa|mfa|verif\w*.?code|pass.?code|pin.?code|sms.?code|auth\w*.?code|digit/i;
/** Boxes of 1 or 2 characters together that make one code (4 to 8 digits, as sign-in codes are). */
const CODE_GROUP_MIN = 4;
/** Ancestors looked at for the code's other boxes. */
const CODE_GROUP_DEPTH = 3;
/** A code has at most 8 boxes; a group of more fields than this is a form. */
const CODE_GROUP_MAX = 12;
const shortBox = (el: Element): boolean => {
  const max = Number(el.getAttribute('maxlength'));
  return isInput(el) && TEXTISH.test((el.getAttribute('type') ?? '').toLowerCase()) && max >= 1 && max <= 2;
};

/**
 * One box of a one-digit-per-box sign-in or verification code, covered at every level (`none`
 * included), as a one-time-code field is: a text-entry input whose own words say it's a code (its
 * name, id, label or placeholder: otp, one-time, 2fa, verification code, passcode, digit…); or a
 * box of 1 or 2 characters that's numeric (inputmode numeric, type tel or number, a digits
 * pattern), or whose group (an ancestor up to CODE_GROUP_DEPTH up) holds such boxes alone, at
 * least CODE_GROUP_MIN of them or one a one-time-code field (only its first box often says so), and
 * at most CODE_GROUP_MAX. A quantity box of 2 characters with none of these stays shown.
 */
export function codeBox(el: Element): boolean {
  if (!isInput(el) || !TEXTISH.test((el.getAttribute('type') ?? '').toLowerCase())) return false;
  const a = (n: string): string => el.getAttribute(n) ?? '';
  if (CODE_NAME_RE.test([a('name'), el.id, a('aria-label'), a('placeholder')].join(' '))) return true;
  if (!shortBox(el)) return false;
  if (/^(numeric|decimal)$/i.test(a('inputmode')) || /^(tel|number)$/i.test(a('type')) || /^(\[0-9\]|\\d)/.test(a('pattern'))) return true;
  // Its group: the nearest ancestor holding other fields (each box may have a wrapper of its own).
  // A code's group holds its boxes alone; a code in parts (3 + 3, with a dash between) is looked at
  // one level up. A group of more than CODE_GROUP_MAX fields is a form, not a code: the walk stops
  // there, reading at most CODE_GROUP_MAX + 1 fields per ancestor (a page of many fields stays fast).
  let p: Element | null = el.parentElement;
  for (let i = 0; p && i < CODE_GROUP_DEPTH; i++, p = p.parentElement) {
    const all = p.getElementsByTagName('input');
    let n = 0;
    let otp = false;
    let k = 0;
    for (let b = all[0]; b; b = all[++k]) {
      // Mostly hidden fields: a form.
      if (k > CODE_GROUP_MAX * 4) return false;
      if ((b.getAttribute('type') ?? '').toLowerCase() === 'hidden') continue;
      if (++n > CODE_GROUP_MAX || !shortBox(b)) return false;
      otp ||= /(^|\s)one-time-code(\s|$)/i.test(b.getAttribute('autocomplete') ?? '');
    }
    if (n >= CODE_GROUP_MIN || (n >= 2 && otp)) return true;
  }
  return false;
}

// Card, password and one-time-code fields (shown or hidden), checked directly too since selector
// support varies. At `none` (ALWAYS_MASK), only a password field shown as text (shownPassword) and
// a code's boxes (codeBox).
const sensitiveInput = (el: Element, selector: string): boolean => {
  if (shownPassword(el) || codeBox(el)) return true;
  if (selector === ALWAYS_MASK) return false;
  if (isCardNumberLike(el) || SECRET_AC.test(el.getAttribute('autocomplete') ?? '')) return true;
  if (el.nodeName.toUpperCase() !== 'INPUT') return false;
  if (el.getAttribute('type')?.toLowerCase() === 'password') return true;
  if (PASSWORD_NAME_RE.test(el.getAttribute('name') ?? '') || PASSWORD_NAME_RE.test(el.id)) return true;
  const sec = el.ownerDocument.defaultView?.getComputedStyle(el).getPropertyValue('-webkit-text-security');
  return !!sec && sec !== 'none';
};

/**
 * Whether an element is masked: it matches `selector` or is a sensitive input (not at `none`'s
 * ALWAYS_MASK). A null selector masks nothing. An unusable selector masks everything (fail closed).
 */
export function isMasked(el: Element, selector: string | null): boolean {
  if (selector === null) return false;
  try {
    return el.matches(selector) || sensitiveInput(el, selector);
  } catch {
    return true;
  }
}

/** The display's pixel ratio, at most 2, so neither side passes 4096 px. */
export function captureScale(viewportW: number, viewportH: number, dpr: number): number {
  const d = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const side = (n: number): number => (Number.isFinite(n) && n > 0 ? 4096 / n : 2);
  return Math.max(0.05, Math.min(d, 2, side(viewportW), side(viewportH)));
}

/** Viewport rects of visible masked elements, at most 500; none for a null selector. */
export function maskRects(doc: Document, selector: string | null, exclude: Element | null): Rect[] {
  const out: Rect[] = [];
  if (selector === null) return out;
  const win = doc.defaultView;
  const vw = win?.innerWidth ?? Infinity;
  const vh = win?.innerHeight ?? Infinity;
  const add = (el: Element): void => {
    if (out.length >= MAX_RECTS || exclude?.contains(el)) return;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh) {
      out.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
  };
  try {
    doc.querySelectorAll(selector).forEach(add);
    doc.querySelectorAll('input').forEach((el) => {
      if (sensitiveInput(el, selector)) add(el);
    });
  } catch {
    // Keep what was found.
  }
  return out;
}

export interface PairingOptions {
  /** Scrolled elements drawn unscrolled (whole): their children's scroll transform is undone. */
  flat?: readonly Element[];
  /**
   * Where the viewport's top-left sits in the render, CSS px (default 0, 0): fixed elements are
   * drawn at the render's top, so one re-pinned below a scrolled element is offset by it.
   */
  fixedOrigin?: { x: number; y: number };
  /** Loaded font families the capture can't draw: icon text in them is hidden, its box kept. */
  missing?: Set<string>;
}

interface Entry {
  live: Node;
  masked: boolean;
  /** An iframe's HTML clone, seen once already (it is reported twice). */
  seen: Node | null;
}

/** Pairs live nodes with their clones, masks clones and marks the boxes to swap in. Fails closed. */
export function createClonePairing(
  doc: Document,
  selector: string | null,
  exclude: Element | null,
  root: Node = doc.documentElement,
  opts: PairingOptions = {},
): ClonePairing {
  const stack: Entry[] = [{ live: root, masked: root.nodeType === 1 && isMasked(root as Element, selector), seen: null }];
  // [clone, live, kind]: 0 gray box, 1 "Embedded content", 2 black box.
  const boxes: [Element, Element, number][] = [];
  const transforms: [HTMLElement, string][] = [];
  const scroller = doc.scrollingElement ?? doc.documentElement;
  // Scrolled elements drawn unscrolled at full length (the page and a shell's main scroller).
  const flat = new Set<Node>([scroller, ...(opts.flat ?? [])]);
  const fx = opts.fixedOrigin?.x ?? 0;
  const fy = opts.fixedOrigin?.y ?? 0;
  const win = doc.defaultView;
  let dead = false;

  // An out-of-flow clone below a scrolled element (other than the root) would get the scroll
  // transform's element as its containing block: put it back where it is on screen.
  const pin = (el: HTMLElement, live: Element, fixed: boolean): void => {
    if (!win) return;
    let anchor: Element | null = null;
    let cb: Element | null = null;
    for (let c = live, a = live.parentElement; a && a !== doc.documentElement; c = a, a = a.parentElement) {
      const cs = win.getComputedStyle(a);
      const isCb =
        (!fixed && !!cs.position && cs.position !== 'static') ||
        CB_PROPS.some((k) => !/^(none)?$/.test(cs.getPropertyValue(k))) ||
        /paint|layout|strict|content/.test(cs.contain) ||
        /transform|perspective|filter/.test(cs.willChange) ||
        /size/.test(cs.getPropertyValue('container-type'));
      if (!anchor && !flat.has(a) && (a.scrollTop || a.scrollLeft)) {
        if (c !== live) anchor = c;
        else if (!isCb) transforms.push([el, el.style.transform]);
      }
      if (isCb) {
        cb = a;
        break;
      }
    }
    if (!anchor) return;
    const cs = win.getComputedStyle(live);
    const r = cb?.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    const t = parseFloat(cs.top);
    const l = parseFloat(cs.left);
    if (!Number.isFinite(t) || !Number.isFinite(l)) return;
    const y = (cb && r ? r.top + cb.clientTop - cb.scrollTop : fixed ? -fy : -win.scrollY) + t - ar.top - anchor.clientTop;
    const x = (cb && r ? r.left + cb.clientLeft - cb.scrollLeft : fixed ? -fx : -win.scrollX) + l - ar.left - anchor.clientLeft;
    const set = (k: string, v: string): void => el.style.setProperty(k, v, 'important');
    set('top', `${y}px`);
    set('left', `${x}px`);
    set('right', 'auto');
    set('bottom', 'auto');
    for (const k of ['width', 'height']) if (/px$/.test(cs.getPropertyValue(k))) set(k, cs.getPropertyValue(k));
  };

  const filter = (node: Node): boolean => {
    const top = stack[stack.length - 1];
    if (dead || !top || top.masked) return false;
    if (node.ownerDocument !== doc || (exclude && (node === exclude || exclude.contains(node)))) return false;
    // pintiv's own room after the page's end is no part of the page.
    if (isSpacer(node)) return false;
    if (node.nodeType !== 3) {
      stack.push({ live: node, masked: node.nodeType === 1 && isMasked(node as Element, selector), seen: null });
    }
    return true;
  };

  const onCloneEachNode = (clone: Node): void => {
    if (dead) return;
    const top = stack[stack.length - 1];
    if (!top) {
      dead = true;
      return;
    }
    if (top.seen === clone) {
      stack.pop();
      return;
    }
    const a = top.live.nodeName.toUpperCase();
    const b = clone.nodeName.toUpperCase();
    const ok =
      a === b ||
      (a === 'CANVAS' && b === 'IMG') ||
      (a === 'VIDEO' && (b === 'IMG' || b === 'CANVAS')) ||
      (a === 'IFRAME' && b === 'HTML');
    if (!ok) {
      dead = true;
      return;
    }
    if (a === 'IFRAME' && b === 'HTML') top.seen = clone;
    else stack.pop();
    if (clone.nodeType !== 1) return;
    const el = clone as HTMLElement;
    const live = top.live as Element;
    if (top.masked) {
      el.replaceChildren();
      for (const n of ['value', 'placeholder', 'class', 'src', 'srcset', 'poster', 'srcdoc']) el.removeAttribute(n);
      if ('value' in el) (el as HTMLInputElement).value = '';
      if (el.style) el.style.cssText += BLACK;
      if (REPLACED.test(b)) boxes.push([el, live, 2]);
    } else if (a === 'IFRAME') {
      boxes.push([el, live, 1]);
    } else if ((a === 'CANVAS' && b !== 'IMG') || (a === 'VIDEO' && b !== 'IMG')) {
      boxes.push([el, live, 0]);
    } else if (opts.missing?.size && el.style) {
      hideIcons(el, live, opts.missing);
    }
    // Inline handlers (onload, onerror...) would run again on the clone.
    if (el.hasAttributes()) for (const n of el.getAttributeNames()) if (/^on/i.test(n)) el.removeAttribute(n);
    const pos = el.style?.position;
    if (pos === 'fixed' || pos === 'absolute') pin(el, live, pos === 'fixed');
    // The page scroll is applied on the root (or the page is drawn whole), so undo the scroll
    // transform put on its children; the same for a shell's main scroller drawn at full length.
    if (live.parentNode && flat.has(live.parentNode) && el.style) transforms.push([el, el.style.transform]);
  };

  const finish = (): boolean => {
    if (dead || stack.length) {
      dead = true;
      return false;
    }
    for (const [el, t] of transforms) el.style.transform = t;
    for (const [clone, live, kind] of boxes) {
      const parent = clone.parentNode;
      if (!parent) continue;
      const box = doc.createElement('div');
      const s = box.style;
      s.cssText = (clone as HTMLElement).style?.cssText ?? '';
      const r = live.getBoundingClientRect();
      const h = live as HTMLElement;
      const w = typeof h.offsetWidth === 'number' ? h.offsetWidth : r.width;
      const ht = typeof h.offsetHeight === 'number' ? h.offsetHeight : r.height;
      const inline = !s.display || s.display.startsWith('inline');
      s.cssText +=
        `;display:${inline ? 'inline-flex' : 'flex'}!important;align-items:center;justify-content:center;` +
        `box-sizing:border-box!important;width:${w}px!important;height:${ht}px!important;overflow:hidden!important;` +
        `background:${kind === 2 ? '#000' : GRAY}!important;background-image:none!important;` +
        'color:#6b7280!important;-webkit-text-fill-color:#6b7280!important;font:12px/1.2 system-ui,sans-serif!important;' +
        'text-align:center;vertical-align:top';
      if (kind === 1) box.textContent = 'Embedded content';
      parent.replaceChild(box, clone);
    }
    boxes.length = 0;
    transforms.length = 0;
    return true;
  };

  return { filter, onCloneEachNode, finish, aborted: () => dead };
}

/**
 * An icon drawn in a font the capture can't draw would show as words (its ligature's name) or
 * boxes: its glyphs are made transparent in the clone, and its box keeps its size on the page.
 */
function hideIcons(el: HTMLElement, live: Element, missing: Set<string>): void {
  const parts = iconParts(live, missing);
  if (!parts) return;
  if (parts.includes('t')) {
    const h = live as HTMLElement;
    const r = live.getBoundingClientRect();
    const w = typeof h.offsetWidth === 'number' ? h.offsetWidth : r.width;
    const ht = typeof h.offsetHeight === 'number' ? h.offsetHeight : r.height;
    const display = live.ownerDocument.defaultView?.getComputedStyle(live).display ?? '';
    const inline = display === 'inline' || display === '';
    el.style.cssText +=
      ';color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;' +
      `box-sizing:border-box!important;width:${w}px!important;height:${ht}px!important;` +
      `min-width:0!important;max-width:none!important;min-height:0!important;max-height:none!important;overflow:hidden!important` +
      (inline ? ';display:inline-block!important;vertical-align:middle' : '');
  }
  const pseudo = [parts.includes('b') ? 'b' : '', parts.includes('a') ? 'a' : ''].filter(Boolean).join(' ');
  if (pseudo) el.setAttribute('data-pintiv-glyph', pseudo);
}

function pageBackground(doc: Document, win: Window): string {
  for (const el of [doc.documentElement, doc.body]) {
    if (!el) continue;
    const c = win.getComputedStyle(el).backgroundColor;
    if (c && c !== 'transparent' && !/[,/]\s*0\)$/.test(c)) return c;
  }
  return '#fff';
}

/** Renders the visible viewport to a canvas, masked. Null on any failure. */
export async function captureViewport(opts: {
  exclude: Element | null;
  mask: readonly string[];
  /** The config's level (absent or unknown: `standard`), read when the capture starts. */
  hiding?: unknown;
  doc?: Document;
  /**
   * How far pin mode pushed the page down (the bar's height, CSS px; 0: not at all). The
   * window's top strip that tall (under the bar) is left out: the capture is the page's viewport
   * below the bar, as the page lays out without pintiv in a window that much shorter.
   */
  top?: number;
}): Promise<Capture | null> {
  try {
    const doc = opts.doc ?? document;
    const win = doc.defaultView;
    const root = doc.documentElement;
    if (!win) return null;
    const vw = win.innerWidth || root.clientWidth;
    const vh = win.innerHeight || root.clientHeight;
    if (!(vw > 0 && vh > 0)) return null;
    const top = pageTop(opts.top, vh);
    const scale = captureScale(vw, vh, win.devicePixelRatio);
    watchPasswords(doc);
    const hiding = screenshotHiding(opts.hiding);
    const selector = maskSelector(opts.mask, hiding);
    const rects = maskRects(doc, selector, opts.exclude);
    const canvas = await withFonts(doc, (fonts) => renderViewport(doc, win, root, vw, vh, scale, selector, opts.exclude, fonts));
    if (!canvas) return null;
    const g = canvas.getContext('2d');
    if (!g) return null;
    g.fillStyle = '#000';
    for (const r of rects.concat(maskRects(doc, selector, opts.exclude))) {
      const x = Math.floor(r.x * scale) - 1;
      const y = Math.floor(r.y * scale) - 1;
      g.fillRect(x, y, Math.ceil((r.x + r.w) * scale) + 1 - x, Math.ceil((r.y + r.h) * scale) + 1 - y);
    }
    if (!top) return { canvas, hiding, width: canvas.width, height: canvas.height, scale, viewportW: vw, viewportH: vh };
    // Masked first (above), then the strip under the bar cut off.
    const cut = cropTop(canvas, Math.round(top * scale));
    if (!cut) return null;
    return { canvas: cut, hiding, width: cut.width, height: cut.height, scale, viewportW: vw, viewportH: vh - top };
  } catch {
    return null;
  }
}

/** pin mode's offset as captures use it: a whole CSS px count under the window's height, else 0. */
export function pageTop(top: number | undefined, vh: number): number {
  return typeof top === 'number' && Number.isFinite(top) && top > 0 && top < vh ? top : 0;
}

/**
 * A copy of `canvas` without its top `rows` canvas px (the strip under pintiv's bar); the
 * original's pixels are freed. Null (both freed) when no copy can be made.
 */
export function cropTop(canvas: HTMLCanvasElement, rows: number): HTMLCanvasElement | null {
  const r = Math.max(0, Math.min(canvas.height - 1, Math.round(rows)));
  if (r === 0) return canvas;
  let out: HTMLCanvasElement | null = null;
  try {
    out = canvas.ownerDocument.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height - r;
    const g = out.getContext('2d');
    if (!g) throw new Error('no context');
    g.drawImage(canvas, 0, r, canvas.width, out.height, 0, 0, out.width, out.height);
    return out;
  } catch {
    releaseCanvas(out);
    return null;
  } finally {
    releaseCanvas(canvas);
  }
}

let fontsFailed = false;

/** Adds the capture's own CSS (inlined web fonts, hidden icon glyphs) to the render's style element. */
function addCaptureCss(ctx: { svgStyleElement?: HTMLStyleElement } | null, doc: Document, fonts: FontPlan): void {
  ctx?.svgStyleElement?.appendChild(doc.createTextNode(`${fonts.css}\n${GLYPH_CSS}\n`));
}

/** One render of the viewport, masked in the clone; null on any failure or after 15 s. */
async function renderViewport(
  doc: Document,
  win: Window,
  root: HTMLElement,
  vw: number,
  vh: number,
  scale: number,
  selector: string | null,
  exclude: Element | null,
  fonts: FontPlan,
  maxCanvas = 4096,
): Promise<HTMLCanvasElement | null> {
  let ctx: Awaited<ReturnType<typeof createContext>> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const pairing = createClonePairing(doc, selector, exclude, root, { missing: fonts.missing });
    const rr = root.getBoundingClientRect();
    const blockRoot = win.getComputedStyle(root).display === 'block';
    ctx = await createContext(root, {
      width: vw,
      height: vh,
      scale,
      backgroundColor: pageBackground(doc, win),
      workerNumber: 0,
      timeout: 4000,
      maximumCanvasSize: maxCanvas,
      // pintiv inlines the page's web fonts itself (fonts.ts): the library's own font step can't
      // read cross-origin style sheets.
      font: false,
      // Marked as pintiv's own, so the page-error buffer doesn't record its failures.
      fetch: { placeholderImage: GRAY_PNG, requestInit: { [PINTIV_INTERNAL]: true } as RequestInit },
      features: { restoreScrollPosition: true },
      filter: pairing.filter,
      onCloneEachNode: pairing.onCloneEachNode,
      onCloneNode: (clone) => {
        // Throwing here stops the render; the error is caught below.
        if (!pairing.finish()) throw new Error('mask');
        addCaptureCss(ctx, doc, fonts);
        const s = (clone as HTMLElement).style;
        // Shift by the page scroll with margins: a transform would pin fixed elements to the root.
        s.setProperty('margin-left', `${rr.left}px`, 'important');
        s.setProperty('margin-top', `${rr.top}px`, 'important');
        s.setProperty('width', `${rr.width}px`, 'important');
        s.setProperty('height', `${rr.height}px`, 'important');
        if (blockRoot) s.setProperty('display', 'flow-root', 'important');
      },
    });
    const render = domToCanvas(ctx).catch(() => null);
    const canvas = await Promise.race([
      render,
      new Promise<null>((resolve) => {
        timer = setTimeout(guard('capture', () => resolve(null)), 15000);
      }),
    ]);
    return canvas && !pairing.aborted() ? canvas : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (ctx) {
      try {
        destroyContext(ctx);
      } catch {
        // Already gone.
      }
    }
  }
}

/** JPEG at falling quality until it fits maxBytes; null if it never fits. */
export async function toJpeg(canvas: HTMLCanvasElement, maxBytes: number): Promise<Blob | null> {
  for (const q of [0.85, 0.7, 0.55, 0.4]) {
    const blob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob(resolve, 'image/jpeg', q);
      } catch {
        resolve(null);
      }
    });
    if (!blob || blob.type !== 'image/jpeg') return null;
    if (blob.size <= maxBytes) return blob;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Full-page capture (sent with the feedback, rendered after Send in the background).

/** Each side of a full-page image at most (Safari's canvas side limit). */
export const MAX_FULL_SIDE = 16_384;
/** The area of a full-page image at most (Safari's canvas area limit). */
export const MAX_FULL_AREA = 16_000_000;
/** A page longer than this (CSS px) that doesn't fit at scale 1 is cut to it, centred on the viewport. */
export const MAX_FULL_CUT = 12_000;

export interface FullCapture {
  canvas: HTMLCanvasElement;
  /** The hiding level it was masked at, sent as `meta.screenshotHiding` (absent: `standard`). */
  hiding?: ScreenshotHiding;
  /** Canvas px. */
  width: number;
  height: number;
  /** Canvas px per CSS px (<= 2, >= 1 unless the page is too wide for 1). */
  scale: number;
  /** The image's size in CSS px (width / scale). */
  cssW: number;
  cssH: number;
  /** The viewport's rect within the image, CSS px of the image. */
  viewport: { x: number; y: number; w: number; h: number };
  mode: 'document' | 'shell' | 'viewport';
  /** ms per step, for the timing table: { clone, render, mask, total }. */
  timings: Record<string, number>;
  /** The page's layout when it was rendered (absent for the viewport fallback). */
  layout?: LayoutFingerprint;
  /** How a drop on the viewport lands in the image, hit-tested live (absent: the viewport offset only). */
  drops?: DropContext;
}

/** What a drop's region is looked up in, and how each region maps into the image. */
export interface DropContext {
  doc: Document;
  /** pintiv's own host (the frozen stage over the page): skipped when hit-testing. */
  exclude: Element | null;
  /** The shell's main scroller (null in document mode). */
  main: Element | null;
  t: ImageTransform;
}

/**
 * The page's layout, cheaply: the viewport, the document's scroll size and scroll, and the main
 * scroller's. Taken when the viewport is frozen and when the full page is rendered: a hide drawn
 * on the frozen viewport is burned into the full page only when the two are the same.
 */
export interface LayoutFingerprint {
  vw: number;
  vh: number;
  docW: number;
  docH: number;
  scrollX: number;
  scrollY: number;
  /** The main scroller's scroll size, scroll and place, or null when there is none. */
  main: { w: number; h: number; top: number; left: number; x: number; y: number } | null;
}

export interface FullPlan {
  /** Canvas px per CSS px. */
  scale: number;
  /** The cut's top within the whole page, CSS px (0 when not cut). */
  y0: number;
  /** The cut's length, CSS px (the page's whole length when not cut). */
  len: number;
}

const floor3 = (n: number): number => Math.floor(n * 1000) / 1000;

/**
 * The scale and the cut for a `cssW` x `cssH` page whose viewport is at `viewY` (`viewH` tall):
 * each side <= 16,384 canvas px and the area <= 16 MP. The scale comes down first, from
 * min(dpr, 2) to 1; then the length is cut to 12,000 CSS px centred on the viewport (and further,
 * to what fits at scale 1); a scale below 1 only when even that is too wide. Null for a bad size.
 */
export function planFullCapture(p: { cssW: number; cssH: number; dpr: number; viewY: number; viewH: number }): FullPlan | null {
  const { cssW: w, cssH: h } = p;
  if (!(Number.isFinite(w) && Number.isFinite(h) && w >= 1 && h >= 1)) return null;
  const s0 = Number.isFinite(p.dpr) ? Math.min(2, Math.max(1, p.dpr)) : 1;
  const viewH = Number.isFinite(p.viewH) && p.viewH > 0 ? Math.min(p.viewH, h) : Math.min(h, 1);
  const viewY = Number.isFinite(p.viewY) ? p.viewY : 0;
  // The largest scale at which w x len fits.
  const fit = (len: number): number =>
    floor3(Math.min(MAX_FULL_SIDE / w, MAX_FULL_SIDE / len, Math.sqrt(MAX_FULL_AREA / (w * len))));
  const cutAt = (len: number, scale: number): FullPlan => {
    const l = Math.max(1, Math.min(h, Math.floor(len)));
    const y0 = Math.round(Math.min(Math.max(0, viewY + viewH / 2 - l / 2), h - l));
    return { scale, y0, len: l };
  };
  // 1. The whole length, the scale lowered as far as 1.
  let s = Math.min(s0, fit(h));
  if (s >= 1) return { scale: s, y0: 0, len: h };
  // 2. Cut to 12,000 CSS px.
  const len = Math.min(h, MAX_FULL_CUT);
  s = Math.min(s0, fit(len));
  if (s >= 1) return cutAt(len, s);
  // 3. Cut further, to what fits at scale 1 (a wide page), keeping at least the viewport.
  const atOne = Math.min(len, MAX_FULL_SIDE, Math.floor(MAX_FULL_AREA / w));
  if (w <= MAX_FULL_SIDE && atOne >= viewH) return cutAt(atOne, 1);
  // 4. Last resort, too wide for scale 1: the most length the widest scale that fits allows.
  s = floor3(Math.min(1, MAX_FULL_SIDE / w, Math.sqrt(MAX_FULL_AREA / (w * viewH))));
  if (!(s > 0)) return null;
  const l = Math.min(len, Math.floor(MAX_FULL_SIDE / s), Math.floor(MAX_FULL_AREA / (w * s * s)));
  return cutAt(Math.max(viewH, l), s);
}

/** What the page's scrolling looks like, read from the live page (see readScrollInfo). */
export interface ScrollCandidate {
  /** Its visible size within the viewport, CSS px. */
  visW: number;
  visH: number;
  scrollH: number;
  clientH: number;
  overflowY: string;
}

/** Share of the viewport a shell's main scroller must cover. */
export const SHELL_MIN_SHARE = 0.3;

/**
 * Whether the document itself scrolls: it is scrolled, or it is longer than the viewport and
 * neither the root nor the body hides its overflow.
 */
export function documentScrolls(i: { scrollY: number; scrollH: number; clientH: number; htmlOverflowY: string; bodyOverflowY: string }): boolean {
  if (Number.isFinite(i.scrollY) && i.scrollY > 0) return true;
  const hidden = (o: string): boolean => /hidden|clip/.test(o ?? '');
  return i.scrollH > i.clientH + 1 && !hidden(i.htmlOverflowY) && !hidden(i.bodyOverflowY);
}

/**
 * The shell's main scroller among `cands`: scrollable (overflow-y auto, scroll or overlay, longer
 * than its box) and covering at least 30% of the viewport; the largest wins. -1 when none.
 */
export function pickMainScroller(cands: readonly ScrollCandidate[], vw: number, vh: number): number {
  let best = -1;
  let bestArea = 0;
  const min = SHELL_MIN_SHARE * vw * vh;
  cands.forEach((c, i) => {
    if (!/auto|scroll|overlay/.test(c.overflowY ?? '') || !(c.scrollH > c.clientH + 1)) return;
    const area = Math.max(0, c.visW) * Math.max(0, c.visH);
    if (area >= min && area > bestArea) {
      best = i;
      bestArea = area;
    }
  });
  return best;
}

/** A masked element's viewport rect, and where it is drawn from. */
export interface MaskEntry extends Rect {
  /** It is (or is inside) a position: fixed element. */
  fixed: boolean;
  /** It is inside the shell's main scroller. */
  inMain: boolean;
  /**
   * How far a stuck sticky element it's on is from its place in the page's flow (CSS px, down):
   * the full image draws it there (unscrolled), so a point on it moves up by this much.
   */
  shift?: number;
}

/** How viewport rects land in the full image (CSS px of the image, after the cut). */
export type ImageTransform =
  | { mode: 'document'; scrollX: number; scrollY: number; y0: number }
  | {
      mode: 'shell';
      y0: number;
      /** The main scroller's viewport rect, its scroll and how much longer it is drawn (scrollHeight - clientHeight). */
      main: Rect & { scrollX: number; scrollY: number; extra: number };
    };

/**
 * A masked element's viewport rect in the full image. Document: shifted by the page scroll (fixed
 * ones are drawn once at the top, where they sit, so not shifted). Shell: inside the main scroller,
 * shifted by its scroll; below it, by how much longer it is drawn; fixed parts over it and
 * everything above stay put. Then the cut's top is taken off.
 */
export function maskRectToImage(e: MaskEntry, t: ImageTransform): Rect {
  const k = !e.fixed && e.shift && Number.isFinite(e.shift) ? e.shift : 0;
  if (t.mode === 'document') {
    if (e.fixed) return { x: e.x, y: e.y, w: e.w, h: e.h };
    const y = e.y + t.scrollY - t.y0;
    // A stuck sticky element: drawn at its place in the flow, unless that is above the top
    // of the render (a long page cut further down), where it sticks to the top as on screen.
    return { x: e.x + t.scrollX, y: k ? Math.max(y - k, e.y) : y, w: e.w, h: e.h };
  }
  const m = t.main;
  const over = e.x < m.x + m.w && m.x < e.x + e.w && e.y < m.y + m.h && m.y < e.y + e.h;
  if (e.fixed && over) return { x: e.x, y: e.y - t.y0, w: e.w, h: e.h };
  if (e.inMain && !e.fixed) {
    const y = e.y + m.scrollY - t.y0;
    return { x: e.x + m.scrollX, y: k ? Math.max(y - k, e.y - t.y0) : y, w: e.w, h: e.h };
  }
  return { x: e.x, y: e.y + (e.y >= m.y + m.h ? m.extra : 0) - t.y0, w: e.w, h: e.h };
}

/**
 * Viewport rects of all masked elements (on screen or not), with what maskRectToImage needs; at
 * most 500. None for a null selector. One in a stuck sticky element (a header stuck at the top)
 * carries how far that element is from its place in the page's flow (`shift`, as dropFlagsAt
 * reads it), so its mask lands where the full image draws it, not where the page was under it.
 */
export function maskEntries(doc: Document, selector: string | null, exclude: Element | null, main: Element | null): MaskEntry[] {
  const out: MaskEntry[] = [];
  if (selector === null) return out;
  const win = doc.defaultView;
  const seen = new Set<Element>();
  // Each sticky ancestor's shift, read once (stickyShift lays it out unstuck for a moment).
  const shifts = new Map<Element, number>();
  const add = (el: Element): void => {
    if (out.length >= MAX_RECTS || seen.has(el) || exclude?.contains(el)) return;
    seen.add(el);
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return;
    // Fixed within the main scroller only: the scroller itself may well be position: fixed.
    let fixed = false;
    let shift = 0;
    for (let a: Element | null = el; a && a !== doc.documentElement && a !== main && !fixed; a = a.parentElement) {
      const cs = win?.getComputedStyle(a);
      fixed = cs?.position === 'fixed';
      if (!fixed && !shift && win && cs?.position === 'sticky') {
        let k = shifts.get(a);
        if (k === undefined) {
          k = stuckSticky(doc, win, a, cs) ? stickyShift(a) : 0;
          shifts.set(a, k);
        }
        shift = k;
      }
    }
    out.push({ x: r.left, y: r.top, w: r.width, h: r.height, fixed, inMain: !!main && main !== el && main.contains(el), ...(shift && !fixed ? { shift } : {}) });
  };
  try {
    doc.querySelectorAll(selector).forEach(add);
    doc.querySelectorAll('input').forEach((el) => {
      if (sensitiveInput(el, selector)) add(el);
    });
  } catch {
    // Keep what was found.
  }
  return out;
}

/** A point in viewport CSS px (the frozen stage's coordinates) -> 0–1 of the full image. */
export function viewportPointToImage(
  full: Pick<FullCapture, 'cssW' | 'cssH' | 'viewport'>,
  x: number,
  y: number,
): { x: number; y: number } {
  const c = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
  return { x: c((full.viewport.x + x) / full.cssW), y: c((full.viewport.y + y) / full.cssH) };
}

/** A rect in the VIEWPORT capture's canvas px (Capture.scale) -> the full image's canvas px. */
export function viewportCanvasRectToImage(
  full: Pick<FullCapture, 'scale' | 'viewport'>,
  viewportScale: number,
  r: { x: number; y: number; w: number; h: number },
): { x: number; y: number; w: number; h: number } {
  const vs = Number.isFinite(viewportScale) && viewportScale > 0 ? viewportScale : 1;
  const k = full.scale / vs;
  return { x: (r.x / vs + full.viewport.x) * full.scale, y: (r.y / vs + full.viewport.y) * full.scale, w: r.w * k, h: r.h * k };
}

/** The viewport rect in the full image's canvas px, integers, clamped inside the image (meta.capture.viewport). */
export function viewportInImagePx(full: FullCapture): { x: number; y: number; w: number; h: number } {
  const W = Math.max(1, Math.floor(full.width));
  const H = Math.max(1, Math.floor(full.height));
  const v = full.viewport;
  const n = (k: number): number => (Number.isFinite(k) ? k : 0);
  const x = Math.min(Math.max(0, Math.round(n(v.x) * full.scale)), W - 1);
  const y = Math.min(Math.max(0, Math.round(n(v.y) * full.scale)), H - 1);
  const w = Math.max(1, Math.min(W - x, Math.round(n(v.w) * full.scale)));
  const h = Math.max(1, Math.min(H - y, Math.round(n(v.h) * full.scale)));
  return { x, y, w, h };
}

/**
 * pintiv's page-end spacer (see pageSpacer in dock.ts): while a phone's comment field or thread is
 * open it may add room after the page's end (or a panel's), so a pin there can scroll above the
 * dock. It is never captured, and every size a capture reads leaves it out (its room is on the
 * element as data-room, in CSS px), so a render made while it is there is the page as it is.
 */
const isSpacer = (node: Node): boolean => node.nodeType === 1 && (node as Element).getAttribute('data-pintiv') === 'spacer';

interface SpacerAt {
  host: Element;
  room: number;
}

/** Where the spacer is and the room it adds, or null when there is none. Never throws. */
function spacerAt(doc: Document): SpacerAt | null {
  try {
    const s = doc.querySelector('[data-pintiv="spacer"]');
    const host = s?.parentElement;
    const room = Number(s?.getAttribute('data-room'));
    return host && Number.isFinite(room) && room > 0 ? { host, room } : null;
  } catch {
    return null;
  }
}

/** `el`'s scrollHeight without the spacer's room (the page's own length). */
export function ownScrollHeight(doc: Document, el: Element, sp: SpacerAt | null = spacerAt(doc)): number {
  const h = el.scrollHeight;
  if (!sp) return h;
  const root = doc.documentElement;
  const sc = doc.scrollingElement ?? root;
  const page = (e: Element): boolean => e === root || e === sc;
  if (sp.host !== el && !(page(sp.host) && page(el))) return h;
  return Math.max(el.clientHeight || 0, h - sp.room);
}

/** The page's layout now (see LayoutFingerprint); never throws (NaNs, which never match, on failure). */
export function layoutFingerprint(doc: Document, exclude: Element | null = null): LayoutFingerprint {
  try {
    const win = doc.defaultView;
    const root = doc.documentElement;
    const sc = doc.scrollingElement ?? root;
    const vw = win?.innerWidth || root.clientWidth;
    const vh = win?.innerHeight || root.clientHeight;
    const sp = spacerAt(doc);
    let main: LayoutFingerprint['main'] = null;
    const m = win ? findMainScroller(doc, win, vw, vh, exclude) : null;
    if (m) {
      const r = m.getBoundingClientRect();
      main = { w: m.scrollWidth, h: ownScrollHeight(doc, m, sp), top: m.scrollTop, left: m.scrollLeft, x: r.left, y: r.top };
    }
    return { vw, vh, docW: sc.scrollWidth, docH: ownScrollHeight(doc, sc, sp), scrollX: win?.scrollX ?? 0, scrollY: win?.scrollY ?? 0, main };
  } catch {
    return { vw: NaN, vh: NaN, docW: NaN, docH: NaN, scrollX: NaN, scrollY: NaN, main: null };
  }
}

const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.5;

/** The same layout: the same sizes and the same scroll (and the main scroller in the same place). */
export function sameLayout(a: LayoutFingerprint | null | undefined, b: LayoutFingerprint | null | undefined, scroll = true): boolean {
  if (!a || !b) return false;
  const keys = scroll ? (['vw', 'vh', 'docW', 'docH', 'scrollX', 'scrollY'] as const) : (['vw', 'vh', 'docW', 'docH'] as const);
  if (!keys.every((k) => near(a[k], b[k]))) return false;
  const am = a.main;
  const bm = b.main;
  if (!am || !bm) return !am && !bm;
  const mk = scroll ? (['w', 'h', 'top', 'left', 'x', 'y'] as const) : (['w', 'h'] as const);
  return mk.every((k) => near(am[k], bm[k]));
}

/** The region a drop sits on, as maskEntries reports it for a masked element. */
export type DropFlags = Pick<MaskEntry, 'fixed' | 'inMain' | 'shift'>;

/**
 * How far a stuck sticky element is below its place in the page's flow (CSS px): read by
 * laying it out unstuck for a moment (an inline style, put back at once, in the same task: never
 * painted). 0 when it can't tell.
 */
export function stickyShift(el: Element): number {
  const s = (el as HTMLElement).style;
  if (!s || typeof s.setProperty !== 'function') return 0;
  const had = el.hasAttribute('style');
  const value = s.getPropertyValue('position');
  const priority = s.getPropertyPriority('position');
  try {
    const stuck = el.getBoundingClientRect().top;
    s.setProperty('position', 'static', 'important');
    const flow = el.getBoundingClientRect().top;
    const d = stuck - flow;
    return Number.isFinite(d) && d > 0.5 ? d : 0;
  } catch {
    return 0;
  } finally {
    try {
      if (value) s.setProperty('position', value, priority);
      else s.removeProperty('position');
      if (!had && el.getAttribute('style') === '') el.removeAttribute('style');
    } catch {
      // as it was
    }
  }
}

/** A position: sticky element stuck to its scrollport's top (drawn where it sits unscrolled, not shifted). */
function stuckSticky(doc: Document, win: Window, el: Element, cs: CSSStyleDeclaration): boolean {
  const top = parseFloat(cs.top);
  if (!Number.isFinite(top)) return false;
  let portTop = 0;
  let scrolled = win.scrollY > 0;
  for (let a = el.parentElement; a && a !== doc.documentElement && a !== doc.body; a = a.parentElement) {
    if (/auto|scroll|overlay|hidden/.test(win.getComputedStyle(a).overflowY)) {
      portTop = a.getBoundingClientRect().top + a.clientTop;
      scrolled = a.scrollTop > 0;
      break;
    }
  }
  return scrolled && el.getBoundingClientRect().top <= portTop + top + 0.5;
}

/**
 * The region under a viewport point, hit-tested on the live page (pintiv's host skipped): on a
 * fixed element, and inside the shell's main scroller. On a stuck sticky element: not fixed
 * (the full image draws it where it is in the page's flow), with how far it is from there. Null
 * when it can't tell.
 */
export function dropFlagsAt(c: DropContext, x: number, y: number, cache?: Map<Element, DropFlags>): DropFlags | null {
  try {
    const { doc, exclude, main } = c;
    const win = doc.defaultView;
    if (!win || typeof doc.elementsFromPoint !== 'function' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    let hit: Element | null = null;
    for (const h of doc.elementsFromPoint(x, y)) {
      if (exclude && (h === exclude || exclude.contains(h))) continue;
      hit = h;
      break;
    }
    if (!hit) return null;
    const known = cache?.get(hit);
    if (known) return known;
    // Fixed within the main scroller only (it may well be position: fixed itself), as maskEntries.
    let fixed = false;
    let shift = 0;
    for (let a: Element | null = hit; a && a !== doc.documentElement && a !== main && !fixed; a = a.parentElement) {
      const cs = win.getComputedStyle(a);
      fixed = cs.position === 'fixed';
      if (!fixed && !shift && cs.position === 'sticky' && stuckSticky(doc, win, a, cs)) shift = stickyShift(a);
    }
    const out: DropFlags = { fixed, inMain: !!main && main.contains(hit), ...(shift && !fixed ? { shift } : {}) };
    cache?.set(hit, out);
    return out;
  } catch {
    return null;
  }
}

/**
 * A viewport point (CSS px) -> the full image's CSS px, by the region it sits on (as
 * maskRectToImage maps a masked element). Without a region: shifted by the viewport's offset.
 */
export function dropPointToImage(full: Pick<FullCapture, 'viewport' | 'drops'>, x: number, y: number, flags: DropFlags | null): { x: number; y: number } {
  if (!full.drops || !flags) return { x: x + full.viewport.x, y: y + full.viewport.y };
  const r = maskRectToImage({ x, y, w: 0, h: 0, ...flags }, full.drops.t);
  return { x: r.x, y: r.y };
}

/** Frees a canvas's pixels now (WebKit's canvas memory budget is shared with the page). */
export function releaseCanvas(c: HTMLCanvasElement | null | undefined): void {
  try {
    if (c) {
      c.width = 0;
      c.height = 0;
    }
  } catch {
    // Not a real canvas.
  }
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(guard('capture', resolve), 0));
const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * The scroller pin mode's page moves with: null when the document itself scrolls, else a
 * shell's main scroller (null when there's none). Never throws.
 */
export function pageScroller(doc: Document, exclude: Element | null): HTMLElement | null {
  try {
    const win = doc.defaultView;
    if (!win) return null;
    const root = doc.documentElement;
    const vw = win.innerWidth || root.clientWidth;
    const vh = win.innerHeight || root.clientHeight;
    const sc = doc.scrollingElement ?? root;
    const docScrolls = documentScrolls({
      scrollY: win.scrollY,
      scrollH: ownScrollHeight(doc, sc),
      clientH: Math.min(sc.clientHeight || vh, vh),
      htmlOverflowY: win.getComputedStyle(root).overflowY,
      bodyOverflowY: doc.body ? win.getComputedStyle(doc.body).overflowY : '',
    });
    return docScrolls ? null : findMainScroller(doc, win, vw, vh, exclude);
  } catch {
    return null;
  }
}

/**
 * The region under a viewport point now (read as the pin is dropped, since the page may
 * scroll before the full page is rendered): dropFlagsAt with the page's own scroller. Null when it
 * can't tell.
 */
export function dropRegionAt(doc: Document, exclude: Element | null, x: number, y: number): DropFlags | null {
  try {
    const main = pageScroller(doc, exclude);
    return dropFlagsAt({ doc, exclude, main, t: { mode: 'document', scrollX: 0, scrollY: 0, y0: 0 } }, x, y);
  } catch {
    return null;
  }
}

/** The page's main scroller for a shell layout (a few points sampled), or null. */
function findMainScroller(doc: Document, win: Window, vw: number, vh: number, exclude: Element | null): HTMLElement | null {
  if (typeof doc.elementsFromPoint !== 'function') return null;
  const seen = new Set<Element>();
  const els: HTMLElement[] = [];
  const cands: ScrollCandidate[] = [];
  const sp = spacerAt(doc);
  for (const [fx, fy] of [[0.5, 0.5], [0.6, 0.75], [0.75, 0.4], [0.4, 0.3]] as const) {
    for (const hit of doc.elementsFromPoint(vw * fx, vh * fy)) {
      if (exclude?.contains(hit)) continue;
      for (let a: Element | null = hit; a && a !== doc.documentElement && a !== doc.body; a = a.parentElement) {
        if (seen.has(a)) break;
        seen.add(a);
        const scrollH = ownScrollHeight(doc, a, sp);
        if (!(scrollH > a.clientHeight + 1)) continue;
        const r = a.getBoundingClientRect();
        const visW = Math.min(r.right, vw) - Math.max(r.left, 0);
        const visH = Math.min(r.bottom, vh) - Math.max(r.top, 0);
        els.push(a as HTMLElement);
        cands.push({ visW, visH, scrollH, clientH: a.clientHeight, overflowY: win.getComputedStyle(a).overflowY });
      }
    }
  }
  const i = pickMainScroller(cands, vw, vh);
  return i >= 0 ? (els[i] ?? null) : null;
}

/** Fixed elements outside `main` that overlap it (drawn again over it, as on screen); at most 50. */
function fixedOver(doc: Document, win: Window, main: Element, exclude: Element | null): Rect[] {
  const out: Rect[] = [];
  const m = main.getBoundingClientRect();
  const queue: Element[] = doc.body ? [doc.body] : [];
  let visited = 0;
  while (queue.length && visited < 3000 && out.length < 50) {
    const el = queue.shift() as Element;
    visited++;
    if (el === main || exclude?.contains(el)) continue;
    if (el !== doc.body && win.getComputedStyle(el).position === 'fixed') {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.left < m.right && m.left < r.right && r.top < m.bottom && m.top < r.bottom) {
        out.push({ x: r.left, y: r.top, w: r.width, h: r.height });
      }
      continue;
    }
    for (const c of Array.from(el.children)) queue.push(c);
  }
  return out;
}

interface PartOptions {
  width: number;
  height: number;
  scale: number;
  selector: string | null;
  exclude: Element | null;
  fonts: FontPlan;
  pairing: PairingOptions;
  /** Styles the root's clone (after masking is finished). */
  style: (set: (k: string, v: string) => void) => void;
  timings: Record<string, number>;
}

/** One render of `node` at full length, masked in the clone; null on any failure or after 30 s. */
async function renderPart(doc: Document, win: Window, node: HTMLElement, o: PartOptions): Promise<HTMLCanvasElement | null> {
  let ctx: Awaited<ReturnType<typeof createContext>> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t0 = now();
  let cloned = 0;
  try {
    const pairing = createClonePairing(doc, o.selector, o.exclude, node, { ...o.pairing, missing: o.fonts.missing });
    ctx = await createContext(node, {
      width: o.width,
      height: o.height,
      scale: o.scale,
      backgroundColor: pageBackground(doc, win),
      workerNumber: 0,
      timeout: 4000,
      maximumCanvasSize: MAX_FULL_SIDE,
      font: false,
      fetch: { placeholderImage: GRAY_PNG, requestInit: { [PINTIV_INTERNAL]: true } as RequestInit },
      features: { restoreScrollPosition: true },
      filter: pairing.filter,
      onCloneEachNode: pairing.onCloneEachNode,
      onCloneNode: (clone) => {
        cloned = now();
        if (!pairing.finish()) throw new Error('mask');
        addCaptureCss(ctx, doc, o.fonts);
        const s = (clone as HTMLElement).style;
        o.style((k, v) => s.setProperty(k, v, 'important'));
      },
    });
    const render = domToCanvas(ctx).catch(() => null);
    const canvas = await Promise.race([
      render,
      new Promise<null>((resolve) => {
        timer = setTimeout(guard('capture', () => resolve(null)), 30000);
      }),
    ]);
    const end = now();
    o.timings.clone = (o.timings.clone ?? 0) + ((cloned || end) - t0);
    o.timings.render = (o.timings.render ?? 0) + (cloned ? end - cloned : 0);
    if (!canvas || pairing.aborted()) return null;
    // The library shrinks a canvas past its maximum: refuse that rather than send a wrong scale.
    if (canvas.width !== Math.floor(o.width * o.scale) || canvas.height !== Math.floor(o.height * o.scale)) return null;
    return canvas;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (ctx) {
      try {
        destroyContext(ctx);
      } catch {
        // Already gone.
      }
    }
  }
}

function paintMasks(g: CanvasRenderingContext2D, rects: readonly Rect[], scale: number): void {
  g.fillStyle = '#000';
  for (const r of rects) {
    const x = Math.floor(r.x * scale) - 1;
    const y = Math.floor(r.y * scale) - 1;
    g.fillRect(x, y, Math.ceil((r.x + r.w) * scale) + 1 - x, Math.ceil((r.y + r.h) * scale) + 1 - y);
  }
}

/**
 * Tries `run` with the page's loaded web fonts inlined (pageFonts), then without them when that
 * render fails: text then draws in fallback fonts, and icons in web fonts are hidden. Pages without
 * web fonts skip the font step, and after one failed render it's skipped for the page's life.
 */
async function withFonts<T>(doc: Document, run: (fonts: FontPlan) => Promise<T | null>): Promise<T | null> {
  const webFonts = !fontsFailed && (doc.fonts?.size ?? 0) > 0;
  let out = webFonts ? await run(await pageFonts(doc)) : null;
  if (webFonts && !out) fontsFailed = true;
  out ??= await run(noFonts(doc));
  return out;
}

async function captureDocument(
  doc: Document,
  win: Window,
  vw: number,
  vh: number,
  selector: string | null,
  exclude: Element | null,
  timings: Record<string, number>,
  layout: LayoutFingerprint,
  top = 0,
): Promise<Omit<FullCapture, 'hiding'> | null> {
  const root = doc.documentElement;
  const scroller = doc.scrollingElement ?? root;
  const sx = win.scrollX;
  const sy = win.scrollY;
  const cssW = Math.max(vw, Math.ceil(scroller.scrollWidth));
  const pageH = Math.max(vh, Math.ceil(ownScrollHeight(doc, scroller)));
  // The cut holds the whole window (the strip under the bar is cut off its top after).
  const plan = planFullCapture({ cssW, cssH: pageH, dpr: win.devicePixelRatio, viewY: sy, viewH: vh });
  if (!plan) return null;
  const { scale, y0, len } = plan;
  const t: ImageTransform = { mode: 'document', scrollX: sx, scrollY: sy, y0 };
  const before = maskEntries(doc, selector, exclude, null);
  await tick();
  const rr = root.getBoundingClientRect();
  const blockRoot = win.getComputedStyle(root).display === 'block';
  const viewport = { x: sx, y: sy - y0, w: vw, h: vh };
  const canvas = await withFonts(doc, (fonts) =>
    renderPart(doc, win, root, {
      width: cssW,
      height: len,
      scale,
      selector,
      exclude,
      fonts,
      pairing: { fixedOrigin: { x: viewport.x, y: viewport.y } },
      timings,
      style: (set) => {
        // The page drawn whole from its top (or the cut's), by margins: fixed elements stay at the top.
        set('margin-left', `${rr.left + sx}px`);
        set('margin-top', `${rr.top + sy - y0}px`);
        set('width', `${rr.width}px`);
        set('height', `${rr.height}px`);
        if (blockRoot) set('display', 'flow-root');
      },
    }),
  );
  if (!canvas) return null;
  await tick();
  const m0 = now();
  const g = canvas.getContext('2d');
  // The page's size changed during the render: where its masked elements are drawn is in doubt.
  if (!g || !sameLayout(layout, layoutFingerprint(doc, exclude), false)) {
    releaseCanvas(canvas);
    return null;
  }
  // The second pass with the scroll as it is now (the user may have scrolled during the render).
  const tNow: ImageTransform = { ...t, scrollX: win.scrollX, scrollY: win.scrollY };
  const rects = before.map((e) => maskRectToImage(e, t)).concat(maskEntries(doc, selector, exclude, null).map((e) => maskRectToImage(e, tNow)));
  paintMasks(g, rects, scale);
  timings.mask = now() - m0;
  // Masked first (above, on the live page's render), then the strip the root was pushed down
  // by cut off its top: the image is the page as laid out without pintiv. The viewport's rect and
  // the transform (`t`) then hold for points on the page below the bar (client y less `top`).
  const out = top ? cropTop(canvas, Math.round(top * scale)) : canvas;
  if (!out) return null;
  return {
    canvas: out,
    width: out.width,
    height: out.height,
    scale,
    cssW,
    cssH: len - top,
    viewport: { ...viewport, h: vh - top },
    mode: 'document',
    timings,
    layout,
    drops: { doc, exclude, main: null, t },
  };
}

async function captureShell(
  doc: Document,
  win: Window,
  vw: number,
  vh: number,
  main: HTMLElement,
  selector: string | null,
  exclude: Element | null,
  timings: Record<string, number>,
  layout: LayoutFingerprint,
  top = 0,
): Promise<Omit<FullCapture, 'hiding'> | null> {
  const root = doc.documentElement;
  const mr = main.getBoundingClientRect();
  const st = main.scrollTop;
  const sl = main.scrollLeft;
  const extra = Math.max(0, Math.ceil(ownScrollHeight(doc, main) - main.clientHeight));
  const mainH = mr.height + extra;
  const pageH = vh + extra;
  const plan = planFullCapture({ cssW: vw, cssH: pageH, dpr: win.devicePixelRatio, viewY: st, viewH: vh });
  if (!plan) return null;
  const { scale, y0, len } = plan;
  const t: ImageTransform = { mode: 'shell', y0, main: { x: mr.left, y: mr.top, w: mr.width, h: mr.height, scrollX: sl, scrollY: st, extra } };
  const before = maskEntries(doc, selector, exclude, main);
  const over = fixedOver(doc, win, main, exclude);
  await tick();
  // 1. The page at the viewport (the fixed parts, where they sit).
  const frame = await withFonts(doc, async (fonts) => {
    const c0 = now();
    const c = await renderViewport(doc, win, root, vw, vh, scale, selector, exclude, fonts, MAX_FULL_SIDE);
    timings.render = (timings.render ?? 0) + now() - c0;
    return c && c.width === Math.floor(vw * scale) && c.height === Math.floor(vh * scale) ? c : null;
  });
  if (!frame) return null;
  await tick();
  // 2. The main scroller at full length, unscrolled, only the part inside the cut.
  const start = Math.max(0, y0 - mr.top);
  const partH = Math.min(mainH, y0 + len - mr.top) - start;
  const cs = win.getComputedStyle(main);
  let part: HTMLCanvasElement | null = null;
  if (partH >= 1) {
    part = await withFonts(doc, (fonts) =>
      renderPart(doc, win, main, {
        width: mr.width,
        height: partH,
        scale,
        selector,
        exclude,
        fonts,
        pairing: { flat: [main], fixedOrigin: { x: sl, y: st } },
        timings,
        style: (set) => {
          set('position', 'relative');
          for (const k of ['top', 'left', 'right', 'bottom', 'inset']) set(k, 'auto');
          set('margin', '0');
          set('margin-top', `${-start}px`);
          set('transform', 'none');
          set('translate', 'none');
          set('flex', 'none');
          set('box-sizing', 'border-box');
          set('width', `${mr.width}px`);
          set('height', `${mainH}px`);
          set('min-height', '0');
          set('max-height', 'none');
          set('overflow', 'hidden');
          if (cs.display === 'block') set('display', 'flow-root');
        },
      }),
    );
    if (!part) {
      releaseCanvas(frame);
      return null;
    }
  }
  await tick();
  const m0 = now();
  const canvas = doc.createElement('canvas');
  canvas.width = Math.floor(vw * scale);
  canvas.height = Math.floor(len * scale);
  const g = canvas.getContext('2d');
  if (!g || !sameLayout(layout, layoutFingerprint(doc, exclude), false)) {
    // No canvas, or the page's size changed during the render (where masks are drawn is in doubt).
    for (const c of [frame, part, canvas]) releaseCanvas(c);
    return null;
  }
  g.fillStyle = pageBackground(doc, win);
  g.fillRect(0, 0, canvas.width, canvas.height);
  const S = (n: number): number => Math.round(n * scale);
  const bottom = Math.min(vh, mr.bottom);
  // Above the scroller's bottom, as on screen; below it, moved down by the extra length.
  if (bottom > 0) g.drawImage(frame, 0, 0, frame.width, S(bottom), 0, -S(y0), frame.width, S(bottom));
  if (bottom < vh) g.drawImage(frame, 0, S(bottom), frame.width, frame.height - S(bottom), 0, S(bottom + extra - y0), frame.width, frame.height - S(bottom));
  if (part) g.drawImage(part, S(mr.left), S(mr.top + start - y0));
  // Fixed parts over the scroller (a floating header): drawn again on top, where they sit.
  for (const f of over) g.drawImage(frame, S(f.x), S(f.y), S(f.w), S(f.h), S(f.x), S(f.y - y0), S(f.w), S(f.h));
  releaseCanvas(frame);
  releaseCanvas(part);
  // The second pass with the main scroller as it is now (the user may have scrolled during the render).
  const mr2 = main.getBoundingClientRect();
  const tNow: ImageTransform = {
    mode: 'shell',
    y0,
    main: { x: mr2.left, y: mr2.top, w: mr2.width, h: mr2.height, scrollX: main.scrollLeft, scrollY: main.scrollTop, extra },
  };
  const rects = before.map((e) => maskRectToImage(e, t)).concat(maskEntries(doc, selector, exclude, main).map((e) => maskRectToImage(e, tNow)));
  paintMasks(g, rects, scale);
  timings.mask = now() - m0;
  // As captureDocument: masked on the live render, then the strip under the bar cut off; the
  // drops' transform takes points on the page below the bar (the main scroller's rect moved up).
  const out = top ? cropTop(canvas, Math.round(top * scale)) : canvas;
  if (!out) return null;
  return {
    canvas: out,
    width: out.width,
    height: out.height,
    scale,
    cssW: vw,
    cssH: len - top,
    viewport: { x: 0, y: st - y0, w: vw, h: vh - top },
    mode: 'shell',
    timings,
    layout,
    drops: { doc, exclude, main, t: { ...t, main: { ...t.main, y: t.main.y - top } } },
  };
}

/**
 * The whole scrollable page rendered and masked: the document when it scrolls, else an app shell's
 * main scroller at full length (fixed parts drawn once, at the top), else the viewport. Masks are
 * painted in the clone and again over the whole image. Yields between steps. Null on any failure.
 */
export async function captureFullPage(opts: {
  exclude: Element | null;
  mask: readonly string[];
  /** The config's level (absent or unknown: `standard`), as captureViewport. */
  hiding?: unknown;
  doc?: Document;
  /** How far pin mode pushed the page down (see captureViewport): left out of the image. */
  top?: number;
}): Promise<FullCapture | null> {
  const t0 = now();
  try {
    const doc = opts.doc ?? document;
    const win = doc.defaultView;
    if (!win) return null;
    const root = doc.documentElement;
    const vw = win.innerWidth || root.clientWidth;
    const vh = win.innerHeight || root.clientHeight;
    if (!(vw > 0 && vh > 0)) return null;
    watchPasswords(doc);
    const hiding = screenshotHiding(opts.hiding);
    const selector = maskSelector(opts.mask, hiding);
    const timings: Record<string, number> = {};
    const top = pageTop(opts.top, vh);
    let part: Omit<FullCapture, 'hiding'> | null = null;
    // Before anything renders: what a hide drawn on the frozen viewport is checked against.
    const layout = layoutFingerprint(doc, opts.exclude);
    try {
      const scroller = doc.scrollingElement ?? root;
      const docScrolls = documentScrolls({
        scrollY: win.scrollY,
        scrollH: ownScrollHeight(doc, scroller),
        clientH: Math.min(scroller.clientHeight || vh, vh),
        htmlOverflowY: win.getComputedStyle(root).overflowY,
        bodyOverflowY: doc.body ? win.getComputedStyle(doc.body).overflowY : '',
      });
      if (docScrolls) {
        part = await captureDocument(doc, win, vw, vh, selector, opts.exclude, timings, layout, top);
      } else {
        const main = findMainScroller(doc, win, vw, vh, opts.exclude);
        if (main) part = await captureShell(doc, win, vw, vh, main, selector, opts.exclude, timings, layout, top);
      }
    } catch {
      part = null;
    }
    let full: FullCapture | null = part ? { ...part, hiding } : null;
    if (!full) {
      await tick();
      const cap = await captureViewport({ ...opts, hiding });
      if (!cap) return null;
      const cssW = cap.width / cap.scale;
      const cssH = cap.height / cap.scale;
      full = {
        canvas: cap.canvas,
        hiding,
        width: cap.width,
        height: cap.height,
        scale: cap.scale,
        cssW,
        cssH,
        viewport: { x: 0, y: 0, w: cssW, h: cssH },
        mode: 'viewport',
        timings: {},
      };
    }
    full.timings.total = now() - t0;
    return full;
  } catch {
    return null;
  }
}

/**
 * The full capture as a JPEG within maxBytes: falling quality, then the image scaled down (0.75,
 * then 0.5) when the lowest quality still doesn't fit. Returns the capture the JPEG is of (its
 * canvas, size and scale change when scaled down; cssW, cssH and viewport don't; a scaled-down canvas is
 * the caller's to release once encoded). Null if nothing fits.
 */
export async function fullToJpeg(full: FullCapture, maxBytes: number): Promise<{ blob: Blob; full: FullCapture } | null> {
  try {
    const blob = await toJpeg(full.canvas, maxBytes);
    if (blob) return { blob, full };
    for (const f of [0.75, 0.5]) {
      await tick();
      const w = Math.max(1, Math.floor(full.width * f));
      const h = Math.max(1, Math.floor(full.height * f));
      const c = full.canvas.ownerDocument.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      if (!g) {
        releaseCanvas(c);
        return null;
      }
      g.imageSmoothingQuality = 'high';
      g.drawImage(full.canvas, 0, 0, w, h);
      const b = await toJpeg(c, maxBytes);
      if (b) return { blob: b, full: { ...full, canvas: c, width: w, height: h, scale: full.scale * (w / full.width) } };
      // Too big still: its pixels go now, not when it's collected.
      releaseCanvas(c);
    }
    return null;
  } catch {
    return null;
  }
}
