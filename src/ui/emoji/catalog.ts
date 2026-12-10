// The emoji picker's catalog: the packed data (data.ts) decoded once, the skin tones, the lookup
// from any emoji the picker shows (toned forms too) to its entry, and the search. Search runs on
// the device only; nothing here sends or keeps what was typed.
import { EMOJI_DATA } from './data.ts';

export interface EmojiEntry {
  /** The emoji without a skin tone. */
  emoji: string;
  /** Its name, such as "face with tears of joy". */
  name: string;
  /** Its shortcode without colons, such as "joy". */
  code: string;
  /** 0: no skin tones; 1: a tone after the first code point; 2: after the first and the last. */
  tone: 0 | 1 | 2;
  /** Lower case name, shortcode and keywords, for the search. */
  hay: string;
  /** Its category's index in CATEGORIES. */
  cat: number;
}

export interface Category {
  name: string;
  entries: EmojiEntry[];
}

/** The skin tone modifiers, 1 to 5 (0 is the default yellow). */
const TONE_MARKS = ['', '\u{1F3FB}', '\u{1F3FC}', '\u{1F3FD}', '\u{1F3FE}', '\u{1F3FF}'] as const;
export const TONE_COUNT = 6;
export const TONE_NAMES = ['Default skin tone', 'Light skin tone', 'Medium-light skin tone', 'Medium skin tone', 'Medium-dark skin tone', 'Dark skin tone'] as const;

const snake = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

let decoded: { cats: Category[]; all: EmojiEntry[]; byEmoji: Map<string, { entry: EmojiEntry; tone: number }> } | null = null;

function decode(): NonNullable<typeof decoded> {
  if (decoded) return decoded;
  const cats: Category[] = [];
  const all: EmojiEntry[] = [];
  const byEmoji = new Map<string, { entry: EmojiEntry; tone: number }>();
  EMOJI_DATA.forEach(([name, packed], cat) => {
    const entries: EmojiEntry[] = [];
    for (const rec of packed.split('|')) {
      const [emoji = '', tone = '', short = '', label = '', tags = ''] = rec.split('~');
      if (!emoji) continue;
      const code = short || snake(label);
      const entry: EmojiEntry = {
        emoji,
        name: label,
        code,
        tone: tone === '2' ? 2 : tone === '1' ? 1 : 0,
        hay: `${label.toLowerCase()} ${code} ${tags.split(';').join(' ')}`,
        cat,
      };
      entries.push(entry);
      all.push(entry);
      byEmoji.set(emoji, { entry, tone: 0 });
      if (entry.tone) for (let t = 1; t < TONE_COUNT; t++) byEmoji.set(toned(entry, t), { entry, tone: t });
    }
    cats.push({ name, entries });
  });
  decoded = { cats, all, byEmoji };
  return decoded;
}

/** Every category, in order, with its emoji. */
export function categories(): readonly Category[] {
  return decode().cats;
}

/** Every emoji, in the categories' order. */
export function allEmoji(): readonly EmojiEntry[] {
  return decode().all;
}

/** The emoji in skin tone `t` (0 to 5), or as it is when it takes no tone. */
export function toned(e: EmojiEntry, t: number): string {
  const mark = TONE_MARKS[t] ?? '';
  if (!e.tone || !mark) return e.emoji;
  const cps = [...e.emoji];
  let rest = cps.slice(1);
  if (rest[0] === '\u{FE0F}') rest = rest.slice(1);
  const out = (cps[0] ?? '') + mark + rest.join('');
  return e.tone === 2 ? out + mark : out;
}

/** The entry (and tone) of an emoji the picker shows, or undefined. */
export function lookup(emoji: string): { entry: EmojiEntry; tone: number } | undefined {
  return decode().byEmoji.get(emoji);
}

/** ":joy:", or ":wave::skin-tone-3:" for a toned emoji (the shortcode convention). */
export function shortcodeOf(emoji: string): string {
  const hit = lookup(emoji);
  if (!hit) return '';
  return `:${hit.entry.code}:${hit.tone ? `:skin-tone-${hit.tone + 1}:` : ''}`;
}

/**
 * The emoji whose name, shortcode or keywords contain every word of `query` (case-insensitive,
 * colons ignored), best first: the name or shortcode exactly, then a name or shortcode that starts
 * with the query, then the rest, each in the categories' order. An empty query finds nothing.
 */
export function searchEmoji(query: string): EmojiEntry[] {
  const q = query.toLowerCase().replace(/:/g, ' ').trim();
  if (!q) return [];
  const words = q.split(/\s+/).slice(0, 8);
  const qs = snake(q);
  const ranks: EmojiEntry[][] = [[], [], []];
  for (const e of decode().all) {
    if (!words.every((w) => e.hay.includes(w))) continue;
    const name = e.name.toLowerCase();
    const rank = name === q || e.code === q || e.code === qs ? 0 : name.startsWith(q) || e.code.startsWith(q) || (qs && e.code.startsWith(qs)) ? 1 : 2;
    ranks[rank]?.push(e);
  }
  return ranks.flat();
}
