// The UI chunk's check for one emoji, and the picker's localStorage keys (in emoji-keys.ts, which
// the page-load part imports alone: reset() removes them without loading the picker or this check).

/**
 * Exactly one well-formed emoji, never text, whatever the server sends or a caller passes:
 * - a keycap: 0-9, # or *, an optional U+FE0F, then U+20E3;
 * - a flag: two regional indicators;
 * - England, Scotland or Wales: the black flag, their tag letters, then the cancel tag (only these
 *   three, so no other text can hide in tag characters);
 * - pictographs (each with an optional U+FE0F and an optional skin tone) joined by U+200D.
 * Built from Unicode properties with the `u` flag: no `v` flag (`\p{RGI_Emoji}`) and no
 * Intl.Segmenter, as the build targets Firefox 121 and Safari 16.4. Callers cap the length first.
 */
export const ONE_EMOJI =
  /^(?:[\d#*]\uFE0F?\u20E3|[\u{1F1E6}-\u{1F1FF}]{2}|\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F}|\p{Extended_Pictographic}\uFE0F?[\u{1F3FB}-\u{1F3FF}]?(?:\u200D\p{Extended_Pictographic}\uFE0F?[\u{1F3FB}-\u{1F3FF}]?)*)$/u;

export { EMOJI_FREQUENT_KEY, EMOJI_TONE_KEY } from './emoji-keys.ts';
