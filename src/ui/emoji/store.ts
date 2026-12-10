// What the emoji picker remembers on this site (localStorage, like the SDK's other keys): the last
// picks (Frequently used, at most FREQUENT_MAX, most recent first) and the skin tone. Every access
// is guarded (storage may be blocked or full) and every value is checked when read: anything
// unexpected is ignored, never thrown.
import { lookup } from './catalog.ts';

// The same names as in src/shared/emoji.ts, which pintiv.reset() removes. Written out here so the
// picker chunk shares no module with the UI chunk; a test checks that they match.
export const FREQUENT_KEY = 'pintiv.emoji.frequent';
export const TONE_KEY = 'pintiv.emoji.tone';
export const FREQUENT_MAX = 16;
/** Frequently used before any pick on this site. */
export const FREQUENT_DEFAULT: readonly string[] = ['👍', '❤️', '😂', '🔥', '👀', '🎉', '🙏', '✅', '🚀'];
/** Longer than any list this code writes: such a value is ignored rather than parsed. */
const MAX_STORED_CHARS = 4096;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function get(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function set(key: string, value: string): void {
  try {
    storage()?.setItem(key, value);
  } catch {
    // blocked or full: this page goes on without it
  }
}

/** Only emoji the picker knows, once each, at most FREQUENT_MAX. */
function clean(list: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const v of list) {
    if (typeof v !== 'string' || v.length > 64 || out.includes(v) || !lookup(v)) continue;
    out.push(v);
    if (out.length >= FREQUENT_MAX) break;
  }
  return out;
}

/** Frequently used: the stored picks, most recent first, or the defaults before any pick (or when the value is unusable). */
export function readFrequent(): string[] {
  const raw = get(FREQUENT_KEY);
  if (raw === null || raw.length > MAX_STORED_CHARS) return [...FREQUENT_DEFAULT];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...FREQUENT_DEFAULT];
    const list = clean(parsed);
    return list.length ? list : [...FREQUENT_DEFAULT];
  } catch {
    return [...FREQUENT_DEFAULT];
  }
}

/** Puts `emoji` first in Frequently used (moved up when it's there already); returns the new list. */
export function recordFrequent(emoji: string): string[] {
  const list = clean([emoji, ...readFrequent()]);
  set(FREQUENT_KEY, JSON.stringify(list));
  return list;
}

/** The skin tone chosen on this site, 0 (default) to 5. */
export function readTone(): number {
  const raw = get(TONE_KEY);
  return raw !== null && /^[0-5]$/.test(raw) ? Number(raw) : 0;
}

export function writeTone(tone: number): void {
  if (Number.isInteger(tone) && tone >= 0 && tone <= 5) set(TONE_KEY, String(tone));
}
