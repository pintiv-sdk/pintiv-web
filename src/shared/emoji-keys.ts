// The emoji picker's localStorage keys: reset() (the page-load part) removes them without loading
// the picker or the rest of shared/emoji.ts, which stays in the UI chunk.

/** localStorage: the picker's Frequently used list. */
export const EMOJI_FREQUENT_KEY = 'pintiv.emoji.frequent';
/** localStorage: the picker's skin tone. */
export const EMOJI_TONE_KEY = 'pintiv.emoji.tone';
/** Both, as reset() removes them (one import for the page-load part: its budget). */
export const EMOJI_KEYS = [EMOJI_FREQUENT_KEY, EMOJI_TONE_KEY] as const;
