// The field's Updates switch for a person the site identified with an email: the server says (the
// config's `updates`, `{via: 'app', email}`) that the team's replies and status changes go to the
// email in the site's own identity token, so Updates starts on and nothing asks the person to sign
// in. Clicking the switch while it's on shows a small dark popover above it: "Updates go to
// <email>" and "From your <site> account. Click to turn off." ("Tap" on phones). Clicking the
// popover turns updates off for this feedback; clicking the switch again turns them back on.
//
// The email shows only to the person it's for (the config that said so was asked for with their
// own token, and a different person's token, or none, hides it), never in an event, a log or
// storage. Nothing here throws into the page: pintiv's own errors go to diagnostics.ts.
import type { SdkConfig } from '../shared/types.ts';
import { fail, guard } from './diagnostics.ts';
import { h } from './dom.ts';
import { visibleBottom, type Popover } from './field.ts';

export const UPDATES_TEXT = {
  goTo: (email: string): string => `Updates go to ${email}`,
  from: (site: string, phone: boolean): string => `From your ${site} account. ${phone ? 'Tap' : 'Click'} to turn off.`,
  /** The switch's words while on and covered (the design's check). */
  onCovered: 'Updates ✓',
  /** The switch's spoken name while the site's identity covers the person. */
  coveredLabel: 'Updates by email to your account',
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

/** The site's name for "From your … account": its host name, without a leading `www.`. */
export function siteName(hostname: string = location.hostname): string {
  const host = typeof hostname === 'string' ? hostname.replace(/^www\./i, '') : '';
  return host.length > 0 ? Array.from(host).slice(0, 64).join('') : 'this site';
}

/** The popover's top-left and its arrow's x (from its left edge), above the switch, else under it. */
export function placeUpdatesPopover(
  anchor: { left: number; right: number; top: number; bottom: number },
  size: { w: number; h: number },
  win: { w: number; bottom: number },
  gap = 10,
): { left: number; top: number; arrowX: number; below: boolean } {
  const cx = (anchor.left + anchor.right) / 2;
  const left = Math.round(Math.min(Math.max(8, cx - size.w / 2), Math.max(8, win.w - size.w - 8)));
  const above = anchor.top - gap - size.h;
  const below = above < 8 && anchor.bottom + gap + size.h <= win.bottom - 8;
  const top = Math.round(below ? anchor.bottom + gap : Math.max(8, above));
  // The arrow points at the switch's centre, kept off the popover's rounded corners.
  const arrowX = Math.round(Math.min(Math.max(16, cx - left), Math.max(16, size.w - 16)));
  return { left, top, arrowX, below };
}

/**
 * The popover: one button (so the keyboard reaches it: Enter or Space turns updates off), with the
 * email and where it comes from. It closes on Esc, on a click anywhere else, and once used.
 */
export function updatesPopover(o: {
  anchor: HTMLElement;
  layer: HTMLElement;
  email: string;
  site: string;
  phone: boolean;
  onTurnOff: () => void;
  onClose: () => void;
}): Popover {
  const title = UPDATES_TEXT.goTo(o.email);
  const sub = UPDATES_TEXT.from(o.site, o.phone);
  const arrow = h('span', { class: 'pv-upop-arrow', 'aria-hidden': 'true' });
  const el = h(
    'button',
    { type: 'button', class: 'pv-upop', 'data-pintiv': 'updates-popover', 'aria-label': `${title}. ${sub}` },
    h('span', { class: 'pv-upop-t' }, title),
    h('span', { class: 'pv-upop-s' }, sub),
    arrow,
  );
  const place = (): void => {
    const r = o.anchor.getBoundingClientRect();
    const p = placeUpdatesPopover(r, { w: el.offsetWidth || 300, h: el.offsetHeight || 57 }, { w: innerWidth, bottom: visibleBottom() });
    el.style.left = `${p.left}px`;
    el.style.top = `${p.top}px`;
    el.dataset.below = String(p.below);
    arrow.style.left = `${p.arrowX}px`;
  };
  let closed = false;
  const onDown = guard('sheet', (e: Event): void => {
    try {
      const path = e.composedPath();
      // The switch's own click toggles the popover (the session's handler): not a click elsewhere.
      if (!path.includes(el) && !path.includes(o.anchor)) close();
    } catch {
      close();
    }
  });
  const close = (): void => {
    if (closed) return;
    closed = true;
    el.remove();
    o.anchor.setAttribute('aria-expanded', 'false');
    try {
      document.removeEventListener('pointerdown', onDown, true);
    } catch {
      // nothing to remove
    }
    try {
      o.onClose();
    } catch (err) {
      fail('sheet', err);
    }
  };
  el.addEventListener('click', guard('sheet', (e: MouseEvent) => {
    e.stopPropagation();
    close();
    o.onTurnOff();
  }));
  el.addEventListener('keydown', guard('sheet', (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
    o.anchor.focus({ preventScroll: true });
  }));
  o.layer.append(el);
  try {
    place();
  } catch {
    // placed by the stylesheet's defaults
  }
  o.anchor.setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', onDown, true);
  // On a desktop the popover takes focus (a keyboard or screen reader reaches it at once); on a
  // phone the field keeps it, so the keyboard stays up, as the design shows.
  if (!o.phone) el.focus({ preventScroll: true });
  return {
    el,
    close,
    place: () => {
      try {
        place();
      } catch {
        // stays where it is
      }
    },
  };
}

/** The popover: #0B0E2A, 12 px corners, 12/10 px padding; the email 13/500 white, the line under it 12/400 #B8BCD6. */
export const UPDATES_CSS = `
.pv-upop{all:unset;box-sizing:border-box;position:fixed;z-index:7;display:flex;flex-direction:column;gap:4px;max-width:min(300px,calc(100vw - 16px));padding:10px 12px;border-radius:12px;background:#0b0e2a;color:#fff;box-shadow:0 12px 32px rgba(5,8,56,.22);cursor:pointer;pointer-events:auto;text-align:left;animation:pv-pop .12s ease-out}
.pv-layer .pv-upop{color:#fff}
.pv-layer .pv-chip2[data-covered=true][data-on=true]{box-shadow:inset 0 0 0 1px var(--pv-link)}
.pv-upop-t{font-size:13px;line-height:17px;font-weight:500;overflow-wrap:anywhere}
.pv-upop-s{font-size:12px;line-height:16px;font-weight:400;color:#b8bcd6}
.pv-upop-arrow{position:absolute;top:100%;width:0;height:0;margin-left:-7px;border:7px solid transparent;border-top:8px solid #0b0e2a;border-bottom:0}
.pv-upop[data-below=true] .pv-upop-arrow{top:auto;bottom:100%;border-top:0;border-bottom:8px solid #0b0e2a}
.pv-upop:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
@media (prefers-reduced-motion:reduce){.pv-upop{animation:none}}
`;
