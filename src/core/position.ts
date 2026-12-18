// Where the pintiv button sits (`position` in init, or the script tag's data-position,
// data-offset-x and data-offset-y): its corner and its distance from that corner's edges. Read
// leniently, field by field: anything invalid falls back to that field's default. Never throws.
import type { ButtonPosition } from '../shared/types.ts';

export type Position = Readonly<Required<ButtonPosition>>;

/** Today's spot: bottom-right, 24 px in from the right and bottom edges. */
export const DEFAULT_POSITION: Position = { corner: 'bottom-right', x: 24, y: 24 };
/** The largest offset, in px. */
export const MAX_OFFSET = 400;

/** A field of `o`, or undefined when reading it throws (a getter, a Proxy). */
function field(o: unknown, k: keyof ButtonPosition): unknown {
  try {
    return typeof o === 'object' && o !== null ? (o as ButtonPosition)[k] : undefined;
  } catch {
    return undefined;
  }
}

/** A whole number from 0 to MAX_OFFSET, else `d`. */
const offset = (v: unknown, d: number): number => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_OFFSET ? (v as number) : d);

/** `position` from init, every field checked. */
export function parsePosition(v: unknown): Position {
  const corner = field(v, 'corner');
  return {
    corner: corner === 'bottom-left' || corner === 'bottom-right' ? corner : DEFAULT_POSITION.corner,
    x: offset(field(v, 'x'), DEFAULT_POSITION.x),
    y: offset(field(v, 'y'), DEFAULT_POSITION.y),
  };
}

/** A data attribute's offset ("24"): its whole number, else undefined (so the default applies). */
export const attrOffset = (s: string | undefined): number | undefined => (s !== undefined && /^\d{1,3}$/.test(s.trim()) ? Number(s.trim()) : undefined);

/** The script tag's data-position, data-offset-x and data-offset-y, as init's `position`. */
export function positionOfTag(d: DOMStringMap | undefined): ButtonPosition {
  return { corner: d?.position?.trim() as ButtonPosition['corner'], x: attrOffset(d?.offsetX), y: attrOffset(d?.offsetY) };
}

/**
 * A visitor's own spot for the button: dragged or moved with Shift + arrow keys,
 * kept per app in this browser's localStorage under spotKey(), as its side and its px from the
 * bottom ("l320", "r24"). It wins over the site's own `position`. Read with the page; saved by
 * the UI chunk (ui/move.ts). Storage that throws (private mode) reads as none: the start position.
 */
export const SPOT_PREFIX = 'pintiv.btn.';
/** The storage key: from the project key's hash (FNV-1a, base 36), never the key itself. */
export function spotKey(projectKey: string): string {
  let h = 2166136261;
  for (let i = 0; i < projectKey.length; i++) h = Math.imul(h ^ projectKey.charCodeAt(i), 16777619);
  return SPOT_PREFIX + (h >>> 0).toString(36);
}
/** The saved spot, 24 px in from its side, or null (none, unreadable, or storage that throws). */
export function savedSpot(projectKey: string): Position | null {
  try {
    const m = /^([lr])(\d{1,5})$/.exec(localStorage.getItem(spotKey(projectKey)) ?? '');
    return m ? { corner: m[1] == 'l' ? 'bottom-left' : 'bottom-right', x: 24, y: +(m[2] as string) } : null;
  } catch {
    return null;
  }
}
