// The screen's name, cleaned once, for setScreen and for the page's path alike.

/**
 * A screen name as the server stores it: no NUL, no lone surrogate, trimmed, at most 200 code
 * points; null when nothing is left. Pins, similar feedback and submissions all use this one value.
 */
export function cleanScreen(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const s = Array.from(name.split('\u0000').join('').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD').trim())
    .slice(0, 200)
    .join('')
    .trim();
  return s.length > 0 ? s : null;
}
