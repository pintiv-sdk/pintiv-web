// Update emails for someone the site identified with an email: the server says (the config's
// `updates`, `{via: 'app', email}`) that the team's replies and status changes can go to the email
// in the site's own identity token. The comment field has no switch for them: someone who gets
// none yet is offered them after Send (the Sent notice's "Want to hear back?" with Get updates),
// and the thread of their own feedback has a bell to turn them on or off.
//
// The email is never shown, sent in an event, logged or stored here: only whether there is one,
// for the person the config was asked for. Nothing here throws into the page.
import type { SdkConfig } from '../shared/types.ts';

export const UPDATES_TEXT = {
  /** The Sent notice's offer, for someone the site gives pintiv an email for. */
  offer: 'Want to hear back?',
  take: 'Get updates',
  taken: "You'll get updates by email.",
  failed: "Couldn't turn on updates.",
  /** The bell's request failed. */
  bellFailed: "Couldn't change updates.",
  /** The thread's bell (your own feedback). */
  bell: 'Updates by email',
  on: 'Updates on',
  off: 'Updates off',
} as const;

/** The longest email kept (the spec's maxLength). */
const MAX_EMAIL = 320;

/** A JWT's `sub` claim, read (never verified: the server does), or null. */
export function tokenSub(token: string | null | undefined): string | null {
  try {
    const part = token?.split('.')[1];
    if (!part || part.length > 8192) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))) as { sub?: unknown } | null;
    return typeof claims?.sub === 'string' && claims.sub.length > 0 ? claims.sub : null;
  } catch {
    return null;
  }
}

/**
 * Where the person's update emails go when the site's identity covers them: the config's `updates`
 * email, when it's `{via: 'app', email}` and was asked for with a token of the same person as
 * `token` (the one the page holds now: a token renewed for the same `sub` keeps it; another
 * person's, or none after reset(), drops it). Else null: the switch works as before.
 */
export function appUpdates(config: Pick<SdkConfig, 'updates' | 'updatesFor'> | null | undefined, token: string | null): { email: string } | null {
  try {
    const u = config?.updates as { via?: unknown; email?: unknown } | null | undefined;
    if (!token || !u || typeof u !== 'object' || u.via !== 'app') return null;
    const email = u.email;
    if (typeof email !== 'string' || email.length < 3 || email.length > MAX_EMAIL || !email.includes('@') || /[\s\p{Cc}\p{Cf}]/u.test(email)) return null;
    const asked = config?.updatesFor ?? null;
    if (asked !== token) {
      const sub = tokenSub(token);
      if (sub === null || sub !== tokenSub(asked)) return null;
    }
    return { email };
  } catch {
    return null;
  }
}

/** The Sent notice's offer line: under "Sent" and Undo, a hairline above it. */
/** Update emails turned on by the thread's bell (the session no longer offers them): set by index.ts. */
export const updatesHooks: { on: (() => void) | null } = { on: null };

/**
 * The Sent notice with the offer: one card in the theme's own colours (white, dark text, in a light
 * theme), "Sent" and Undo (the brand's text, at the right edge), a line, then "Want to hear back?"
 * and Get updates. 361 wide (the window's width less 16 on a narrower one), 18 px corners, 16/18
 * padding, 14 between its rows. The plain Sent notice, with no offer, stays as it is.
 */
export const UPDATES_CSS = `
.pv-layer .pv-sent[data-offer]{flex-wrap:wrap;row-gap:14px;column-gap:12px;width:361px;max-width:calc(100vw - 16px);box-sizing:border-box;padding:16px 18px;border-radius:18px;background:var(--pv-surface);color:var(--pv-ink);font-size:15px;line-height:22px;font-weight:600;box-shadow:0 8px 28px rgba(4,8,56,.18)}
.pv-layer .pv-sent[data-offer] .pv-sent-t{flex:1;margin:0}
.pv-layer .pv-sent[data-offer] .pv-tundo:not(.pv-offer-b){height:auto;min-height:0;margin-left:auto;padding:0;border-radius:4px;background:none;color:var(--pv-link);font-size:15px;line-height:22px;font-weight:600}
.pv-layer .pv-sent[data-offer] .pv-tundo:focus-visible{outline-color:var(--pv-link)}
@media (prefers-color-scheme:dark){.pv-layer .pv-sent[data-offer]{box-shadow:var(--pv-shadow)}}
.pv-offer{flex-basis:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:14px;border-top:1px solid var(--pv-line);font-weight:400}
.pv-sent .pv-offer-b,.pv-layer .pv-sent .pv-offer-b{min-height:40px;height:auto;padding:9px 14px;border-radius:10px;background:var(--pv-soft);color:var(--pv-link);font-size:15px;font-weight:600;line-height:22px}
`;
