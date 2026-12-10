// Reaction chips: one emoji, its count and whether it's yours, under a comment or a reply. A chip
// shows from a count of 1; yours is outlined. On the feedback, 👍 is the upvote (its own box), so
// the feedback's chips never show it; on a reply, 👍 is an ordinary chip. Pure list helpers (no
// requests) for the thread's optimistic changes and the hover card's read-only chips.
import { emojiKey, MAX_REACTIONS_LISTED, type Reaction } from './api.ts';
import { h } from './dom.ts';

/** 👍: on the feedback, the upvote. */
export const UPVOTE_EMOJI = '👍';
/** The most different emoji one comment takes (the server's 409 `reaction_limit` past it). */
export const MAX_EMOJI_PER_COMMENT = 20;

export const REACTION_TEXT = {
  limit: `This comment has ${MAX_EMOJI_PER_COMMENT} different reactions already.`,
} as const;

export const sameEmoji = (a: string, b: string): boolean => emojiKey(a) === emojiKey(b);
export const isUpvoteEmoji = (e: string): boolean => sameEmoji(e, UPVOTE_EMOJI);

const n0 = (n: number): number => Math.max(0, Math.floor(n) || 0);

/** "🔥, 3": a chip's label (the screen reader names the emoji itself; aria-pressed says if it's yours). */
export const reactionLabel = (emoji: string, count: number): string => `${emoji}, ${n0(count)}`;

/** The chips a comment shows: only those given (a count of 1 or more), 👍 left out on the feedback. */
export function shownReactions(list: readonly Reaction[] | undefined, feedback: boolean): Reaction[] {
  if (!list || !Array.isArray(list)) return [];
  return (list as readonly Reaction[]).filter((r) => n0(r.count) >= 1 && !(feedback && isUpvoteEmoji(r.emoji))).slice(0, MAX_REACTIONS_LISTED);
}

/** Whether the caller gave `emoji` in `list`. */
export const reactedIn = (list: readonly Reaction[] | undefined, emoji: string): boolean => (list ?? []).some((r) => sameEmoji(r.emoji, emoji) && r.reacted);

/**
 * `list` with the caller's `emoji` set on (`want`) or off, as a new list: on adds one (a new emoji
 * goes last), off takes one away (gone at 0). Nothing changes when it's already as wanted, so it can
 * be applied again over a fresh server list for a change still on its way.
 */
export function withReaction(list: readonly Reaction[], emoji: string, want: boolean): Reaction[] {
  const out = list.map((r) => ({ ...r }));
  const i = out.findIndex((r) => sameEmoji(r.emoji, emoji));
  const r = out[i];
  if (!r) return want ? [...out, { emoji, count: 1, reacted: true }] : out;
  if (r.reacted === want) return out;
  r.count = n0(r.count) + (want ? 1 : -1);
  r.reacted = want;
  if (r.count < 1) out.splice(i, 1);
  return out;
}

/** A read-only chip (the hover card): the emoji and its count; yours marked. */
export function staticChip(r: Reaction, cls: string): HTMLElement {
  return h('span', { class: r.reacted ? `${cls} ${cls}-on` : cls, role: 'img', 'aria-label': reactionLabel(r.emoji, r.count), 'data-emoji': r.emoji }, `${r.emoji} ${n0(r.count)}`);
}

/** Sets a chip button's content and state (its emoji, count, pressed and busy). */
export function setChip(b: HTMLElement, r: Reaction, busy: boolean): void {
  const c = n0(r.count);
  const want = `${r.emoji} ${c}`;
  if (b.textContent !== want) b.replaceChildren(h('span', { class: 'pv-th-em', 'aria-hidden': 'true' }, r.emoji), ` ${c}`);
  b.setAttribute('aria-label', reactionLabel(r.emoji, c));
  b.setAttribute('aria-pressed', String(r.reacted));
  if (busy) b.setAttribute('aria-busy', 'true');
  else b.removeAttribute('aria-busy');
}
