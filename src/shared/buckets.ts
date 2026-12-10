import type { CharsBucket } from './types.ts';

/**
 * A comment's length as a bucket, for `commentSent`: analytics get how long a comment was,
 * never the text, and a bucket (not the count) so a length can't single out one comment.
 * `n` is the length in characters (code points). An empty comment can't be sent, so anything
 * under 20 (0, a negative or a non-number too) is `1-19`. UI side only: core doesn't import it.
 */
export function charsBucket(n: number): CharsBucket {
  return n >= 200 ? '200+' : n >= 100 ? '100-199' : n >= 50 ? '50-99' : n >= 20 ? '20-49' : '1-19';
}
