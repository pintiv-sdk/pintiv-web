// Web fonts in the capture: the @font-face rules of the fonts the page has loaded, with their files
// inlined (the render is an SVG image, which can't load anything itself), and, for a loaded font
// that can't be inlined, icon text in it hidden in the clone rather than drawn as words.
//
// The rules come from every style sheet: those the page can read, and cross-origin ones it can't
// (a font service's stylesheet in a <link> without `crossorigin`), fetched again with CORS (the
// browser usually has them in its cache). Only the faces the page has loaded are inlined. Bounded:
// at most MAX_FACES faces, MAX_FILE bytes a file and MAX_TOTAL in all, and FONT_MS for the whole step;
// a file that failed (CORS refused, blocked, too big) isn't fetched again on this page.
import { PINTIV_INTERNAL } from '../shared/internal.ts';

export const MAX_FACES = 24;
export const MAX_FILE = 6 * 1024 * 1024;
export const MAX_TOTAL = 12 * 1024 * 1024;
export const FONT_MS = 4000;
const MAX_SHEETS = 12;

export interface FontPlan {
  /** @font-face rules with inlined sources ('' when none). */
  css: string;
  /** Families (lowercase, unquoted) the page has loaded that the capture can't draw. */
  missing: Set<string>;
}

interface Face {
  family: string;
  key: string;
  range: string;
  text: string;
  url: string;
}

/** Files inlined recently (data URLs), dropped a while after the last capture. */
const files = new Map<string, string>();
/** Files that failed on this page (each try could cost the site a CSP report), at most 64. */
const failed = new Set<string>();
let clearTimer: ReturnType<typeof setTimeout> | undefined;

/** A family name as compared: unquoted, trimmed, lowercase. */
export const familyKey = (s: string): string => s.trim().replace(/^(['"])(.*)\1$/, '$2').trim().toLowerCase();

/** The first family of a `font-family` list. */
export const firstFamily = (list: string): string => familyKey(list.split(',')[0] ?? '');

const norm = (v: string, d: string): string => {
  const s = v.trim().toLowerCase().replace(/\s+/g, ' ') || d;
  return s === 'normal' && d === '400' ? '400' : s === 'bold' ? '700' : s === '100%' ? 'normal' : s;
};
const rangeKey = (v: string): string => v.toLowerCase().replace(/\s+/g, '') || 'u+0-10ffff';
const faceKey = (family: string, style: string, weight: string, stretch: string, range: string): string =>
  [family, norm(style, 'normal'), norm(weight, '400'), norm(stretch, 'normal'), rangeKey(range)].join('|');

/**
 * The first url() of an @font-face `src` the render can draw, resolved against `base`: EOT and SVG
 * fonts (listed first by older icon fonts' CSS) are passed over. Null when there's none.
 */
export function srcUrl(src: string, base: string): string | null {
  const re = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)\s*(?:format\(\s*["']?([^"')]*)["']?\s*\))?/gi;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const raw = m[1] ?? m[2] ?? m[3] ?? '';
    const format = (m[4] ?? '').toLowerCase();
    if (!raw || /embedded-opentype|^svg$/.test(format) || (!format && /\.(eot|svgz?)([?#]|$)/i.test(raw))) continue;
    try {
      return new URL(raw, base).href;
    } catch {
      return null;
    }
  }
  return null;
}

/** The @import URLs of a style sheet's text, resolved against `base`. */
export function importUrls(css: string, base: string): string[] {
  const out: string[] = [];
  css = css.replace(COMMENT, '');
  const re = /@import\s+(?:url\(\s*)?(?:"([^"]*)"|'([^']*)'|([^)\s;]+))/gi;
  for (let m = re.exec(css); m && out.length < MAX_SHEETS; m = re.exec(css)) {
    try {
      out.push(new URL(m[1] ?? m[2] ?? m[3] ?? '', base).href);
    } catch {
      // Not a URL: skipped.
    }
  }
  return out;
}

const COMMENT = /\/\*[\s\S]*?\*\//g;
// A whole @import statement, its URL quoted or not (font services' URLs can hold ';').
const IMPORT = /@import\s+(?:url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)|"[^"]*"|'[^']*')[^;]*;/gi;
// Requests pintiv makes for the capture: never sending the page's address (the page's own font
// loads send the stylesheet's), never recorded as the page's errors.
const INIT = { mode: 'cors', cache: 'force-cache', referrerPolicy: 'no-referrer', [PINTIV_INTERNAL]: true } as RequestInit;

const isFontFace = (r: CSSRule): r is CSSFontFaceRule => r.type === 5;
const isImport = (r: CSSRule): r is CSSImportRule => r.type === 3;

function addFace(out: Face[], r: CSSFontFaceRule, base: string): void {
  const s = r.style;
  const url = srcUrl(s.getPropertyValue('src'), base);
  const family = familyKey(s.getPropertyValue('font-family'));
  if (!url || !family) return;
  const g = (k: string): string => s.getPropertyValue(k);
  // The rule's descriptors but its source, which is put back inlined.
  let text = '';
  for (let i = 0; i < s.length; i++) {
    const k = s.item(i);
    if (k && k !== 'src' && k !== 'font-display') text += `${k}:${s.getPropertyValue(k)};`;
  }
  out.push({
    family,
    key: faceKey(family, g('font-style'), g('font-weight'), g('font-stretch'), g('unicode-range')),
    range: rangeKey(g('unicode-range')),
    text,
    url,
  });
}

async function fetchText(url: string, signal: AbortSignal): Promise<{ text: string; url: string } | null> {
  if (failed.has(url)) return null;
  try {
    const res = await fetch(url, { ...INIT, signal });
    if (!res.ok) throw new Error('status');
    const text = await res.text();
    return text.length > 2_000_000 ? null : { text, url: res.url || url };
  } catch {
    // Refused (CORS, a policy): not asked again on this page. Cut off by the time limit: asked next time.
    if (!signal.aborted) fail(url);
    return null;
  }
}

function fail(url: string): void {
  if (failed.size >= 64) failed.clear();
  failed.add(url);
}

/** Every @font-face rule the document's style sheets hold, the unreadable ones fetched again. */
async function collectFaces(doc: Document, signal: AbortSignal): Promise<Face[]> {
  const out: Face[] = [];
  const toFetch: string[] = [];
  const walk = (rules: CSSRuleList, base: string, depth: number): void => {
    for (const r of Array.from(rules)) {
      if (isFontFace(r)) addFace(out, r, base);
      else if (isImport(r)) {
        let inner: CSSRuleList | null;
        try {
          inner = r.styleSheet?.cssRules ?? null;
        } catch {
          inner = null;
        }
        if (inner && depth < 4) walk(inner, r.styleSheet?.href ?? base, depth + 1);
        else if (!inner && r.href) {
          try {
            toFetch.push(new URL(r.href, base).href);
          } catch {
            // dropped
          }
        }
      } else if ('cssRules' in r && depth < 8) walk((r as CSSGroupingRule).cssRules, base, depth + 1);
    }
  };
  const sheets: CSSStyleSheet[] = [...Array.from(doc.styleSheets), ...((doc as { adoptedStyleSheets?: CSSStyleSheet[] }).adoptedStyleSheets ?? [])];
  for (const sheet of sheets) {
    let rules: CSSRuleList | null;
    try {
      rules = sheet.cssRules;
    } catch {
      rules = null;
    }
    if (rules) walk(rules, sheet.href ?? doc.baseURI, 0);
    else if (sheet.href) toFetch.push(sheet.href);
  }
  // Cross-origin sheets (and what they import, two levels down), read from their text.
  const Sheet = doc.defaultView?.CSSStyleSheet;
  let fetched = 0;
  for (let level = 0; level < 3 && toFetch.length && Sheet; level++) {
    const urls = toFetch.splice(0).filter((u, i, a) => a.indexOf(u) === i).slice(0, MAX_SHEETS - fetched);
    fetched += urls.length;
    const texts = await Promise.all(urls.map((u) => fetchText(u, signal)));
    for (const t of texts) {
      if (!t) continue;
      try {
        const sheet = new Sheet();
        // @import isn't allowed here (dropped): the imports are read from the text instead.
        const text = t.text.replace(COMMENT, '');
        sheet.replaceSync(text.replace(IMPORT, ''));
        walk(sheet.cssRules, t.url, 0);
        toFetch.push(...importUrls(text, t.url));
      } catch {
        // Unparsable: skipped.
      }
    }
  }
  return out;
}

async function inline(url: string, signal: AbortSignal, room: number): Promise<string | null> {
  if (url.startsWith('data:')) return url.length <= room * 1.4 ? url : null;
  const known = files.get(url);
  if (known !== undefined) return known.length <= room * 1.4 ? known : null;
  if (failed.has(url)) return null;
  // Over the room left in this capture (not over MAX_FILE): not drawn now, not remembered as failed.
  let roomOnly = false;
  try {
    const res = await fetch(url, { ...INIT, signal });
    if (!res.ok) throw new Error('status');
    const over = (n: number): boolean => {
      roomOnly = n <= MAX_FILE;
      return n > Math.min(MAX_FILE, room);
    };
    if (over(Number(res.headers.get('content-length') ?? 0))) throw new Error('size');
    const blob = await res.blob();
    if (!blob.size || over(blob.size)) throw new Error('size');
    const data = await new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => (typeof fr.result === 'string' ? resolve(fr.result) : reject(new Error('read')));
      fr.onerror = () => reject(new Error('read'));
      fr.readAsDataURL(blob);
    });
    // Kept for the next capture only while all kept files stay within MAX_TOTAL.
    let kept = data.length;
    files.forEach((d) => (kept += d.length));
    if (kept / 1.37 <= MAX_TOTAL) files.set(url, data);
    return data;
  } catch {
    // Refused by CORS or a policy, or over MAX_FILE: not asked again on this page. Cut off by the
    // time limit, or over this capture's room: asked again next time.
    if (!signal.aborted && !roomOnly) fail(url);
    return null;
  }
}

/** The faces `document.fonts` has loaded, by key, and their families. */
function loadedFaces(doc: Document): { keys: Set<string>; ranges: Set<string>; families: Set<string> } {
  const keys = new Set<string>();
  const ranges = new Set<string>();
  const families = new Set<string>();
  doc.fonts?.forEach((f) => {
    if (f.status !== 'loaded') return;
    const family = familyKey(f.family);
    families.add(family);
    keys.add(faceKey(family, f.style, f.weight, f.stretch, f.unicodeRange));
    ranges.add(`${family}|${rangeKey(f.unicodeRange)}`);
  });
  return { keys, ranges, families };
}

/**
 * The capture's web fonts: each face the page has loaded, its file inlined, within the caps and
 * FONT_MS. A loaded family with a face that couldn't be inlined is in `missing`. Never throws.
 */
export async function pageFonts(doc: Document, ms = FONT_MS): Promise<FontPlan> {
  const missing = new Set<string>();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const loaded = loadedFaces(doc);
    if (!loaded.families.size) return { css: '', missing };
    const all = await collectFaces(doc, ctl.signal);
    // The rules for loaded faces: matched by all their descriptors, else (descriptors written in
    // another form) by family and range.
    const keys = new Set(all.map((f) => f.key));
    const wanted = all.filter((f) => loaded.keys.has(f.key) || (loaded.ranges.has(`${f.family}|${f.range}`) && ![...loaded.keys].some((k) => k.startsWith(`${f.family}|`) && keys.has(k))));
    const seen = new Set<string>();
    const picked = wanted.filter((f) => !seen.has(f.text + f.url) && seen.add(f.text + f.url)).slice(0, MAX_FACES);
    const embedded = new Set<string>();
    const parts: string[] = [];
    // Two files at a time. Each download reserves its most (MAX_FILE, or what's left) before it
    // starts, so what's fetched at once stays within MAX_TOTAL; then its real size is charged
    // (bytes, as base64 / 1.37).
    let room = MAX_TOTAL;
    let reserved = 0;
    let next = 0;
    const work = async (): Promise<void> => {
      for (let i = next++; i < picked.length; i = next++) {
        const f = picked[i];
        const limit = Math.min(MAX_FILE, room - reserved);
        if (!f || ctl.signal.aborted || limit <= 0) continue;
        reserved += limit;
        let data: string | null;
        try {
          data = await inline(f.url, ctl.signal, limit);
        } finally {
          reserved -= limit;
        }
        if (!data || data.length / 1.37 > room) continue;
        room -= data.length / 1.37;
        embedded.add(f.key);
        parts[i] = `@font-face{${f.text}font-display:block;src:url("${data}")}`;
      }
    };
    await Promise.all([work(), work()]);
    // A loaded face with no inlined rule: its family isn't drawn as on the page.
    doc.fonts?.forEach((f) => {
      if (f.status !== 'loaded') return;
      const family = familyKey(f.family);
      const key = faceKey(family, f.style, f.weight, f.stretch, f.unicodeRange);
      const range = `${family}|${rangeKey(f.unicodeRange)}`;
      if (!embedded.has(key) && !picked.some((p) => embedded.has(p.key) && `${p.family}|${p.range}` === range)) missing.add(family);
    });
    return { css: parts.filter(Boolean).join('\n'), missing };
  } catch {
    return noFonts(doc);
  } finally {
    clearTimeout(timer);
    clearTimeout(clearTimer);
    clearTimer = setTimeout(() => files.clear(), 120_000);
  }
}

/** No web fonts in the capture: every family the page has loaded is missing. */
export function noFonts(doc: Document): FontPlan {
  try {
    return { css: '', missing: loadedFaces(doc).families };
  } catch {
    return { css: '', missing: new Set() };
  }
}

/** Hides the glyphs of the pseudo-elements marked by `data-pintiv-glyph` (b: ::before, a: ::after). */
export const GLYPH_CSS =
  '[data-pintiv-glyph~=b]::before,[data-pintiv-glyph~=a]::after{color:transparent!important;' +
  '-webkit-text-fill-color:transparent!important;text-shadow:none!important}';

// Private-use code points: where many icon fonts put their glyphs.
const PUA = /[\uE000-\uF8FF]|[\uDB80-\uDBFF][\uDC00-\uDFFF]/;
// One word, as ligature icon names are (`visibility`, `arrow_forward`, `looks_3`).
const WORD = /^[\p{L}\p{N}_-]{2,64}$/u;

let measurer: CanvasRenderingContext2D | null | undefined;
/** `text`'s width in a font (CSS `font` shorthand), by one shared canvas; 0 when it can't be measured. */
function textWidth(doc: Document, font: string, text: string): number {
  measurer ??= doc.createElement('canvas').getContext('2d');
  if (!measurer) return 0;
  measurer.font = font;
  return measurer.measureText(text).width;
}

/**
 * One word drawn `width` px wide is a ligature icon's name: at most 1.5 em wide, and at least 1.2
 * times wider in the fallback fonts the capture would draw it in (ligature icons are about 1 em).
 */
function ligatureIcon(doc: Document, text: string, width: number, cs: CSSStyleDeclaration, missing: Set<string>): boolean {
  const size = parseFloat(cs.fontSize);
  if (!WORD.test(text) || !(size > 0) || !(width > 0) || width > size * 1.5) return false;
  const rest = cs.fontFamily.split(',').filter((f) => !missing.has(familyKey(f))).join(',') || 'serif';
  return textWidth(doc, `${cs.fontStyle} ${cs.fontWeight} ${size}px ${rest}`, text) >= width * 1.2;
}

/**
 * Whether `text`, drawn in `live` as on the page, is an icon: private-use code points, or one word
 * the font draws as one glyph (ligatureIcon, by its width on the page).
 */
export function isIconText(text: string, live: Element, cs: CSSStyleDeclaration, missing: Set<string>): boolean {
  if (PUA.test(text)) return true;
  if (!WORD.test(text) || live.childElementCount) return false;
  const range = live.ownerDocument.createRange();
  range.selectNodeContents(live);
  return ligatureIcon(live.ownerDocument, text, range.getBoundingClientRect().width, cs, missing);
}

/**
 * Whether a pseudo-element's `content` is an icon: private-use code points, or one word the page's
 * font draws as one glyph (measured by canvas in the page's fonts, which the page has loaded).
 */
function isIconContent(content: string, doc: Document, ps: CSSStyleDeclaration, missing: Set<string>): boolean {
  if (PUA.test(content)) return true;
  const m = /^"([^"]*)"$/.exec(content.trim());
  const text = m?.[1]?.trim() ?? '';
  if (!WORD.test(text)) return false;
  const width = textWidth(doc, `${ps.fontStyle} ${ps.fontWeight} ${ps.fontSize} ${ps.fontFamily}`, text);
  return ligatureIcon(doc, text, width, ps, missing);
}

/**
 * What of `live` is an icon in a font the capture can't draw: 't' its own text, 'b' its ::before,
 * 'a' its ::after ('' none). Never throws.
 */
export function iconParts(live: Element, missing: Set<string>): string {
  let out = '';
  try {
    const doc = live.ownerDocument;
    const win = doc.defaultView;
    if (!win || !missing.size) return out;
    const cs = win.getComputedStyle(live);
    if (missing.has(firstFamily(cs.fontFamily))) {
      let text = '';
      for (const n of Array.from(live.childNodes)) if (n.nodeType === 3) text += (n as Text).data;
      text = text.trim();
      if (text && isIconText(text, live, cs, missing)) out += 't';
    }
    for (const [p, k] of [['::before', 'b'], ['::after', 'a']] as const) {
      const ps = win.getComputedStyle(live, p);
      const c = ps.content;
      if (c && c !== 'none' && c !== 'normal' && missing.has(firstFamily(ps.fontFamily)) && isIconContent(c, doc, ps, missing)) out += k;
    }
  } catch {
    // Not judged: drawn as it is.
  }
  return out;
}
