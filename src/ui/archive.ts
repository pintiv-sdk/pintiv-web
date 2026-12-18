// Archive: the person's own feedback, archived from the thread's ⋯, is hidden for them only (the
// team keeps it as it is, and others still see its pin). Here: the toast that says so, with Undo
// for UNDO_MS, and the words and dates of My feedback › Archived (my-feedback.ts draws the list).
// Nothing here throws into the page: a listener's error goes to diagnostics.ts.
import { guard } from './diagnostics.ts';
import { h } from './dom.ts';
import { UNDO_MS, type Toast } from './field.ts';

export const ARCHIVE_TEXT = {
  toast: "Archived. It's in My feedback › Archived.",
  undo: 'Undo',
  undoLabel: 'Undo: put it back',
  undoing: 'Putting it back…',
  undoFailed: "Couldn't undo. Try again.",
  archived: 'Archived',
  /** My feedback's last line, when anything is archived: "Archived (2) ›" (the › is drawn). */
  link: (n: number): string => `Archived (${n})`,
  linkLabel: (n: number): string => (n === 1 ? 'Archived, 1 item' : `Archived, ${n} items`),
  note: (days: number): string => `Kept here ${days} days, then off your list. The team still has them.`,
  onListUntil: (date: string): string => `On your list until ${date}`,
  restore: 'Restore',
  restoreLabel: 'Restore: back to My feedback',
  restoreFailed: "Couldn't restore. Try again.",
  empty: 'Nothing archived.',
} as const;

/** "Dec 11": a date as the list shows it (month and day, in the person's time zone); '' when it isn't one. */
export function shortDate(iso: string | null | undefined): string {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return '';
  try {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(t));
  } catch {
    return '';
  }
}

export interface ArchivedToast extends Toast {
  /** Undo's request failed: the toast says so and offers Undo again, for another UNDO_MS. */
  failed(): void;
  /** Whether the focus is in the toast (on Undo): whoever closes it puts the focus somewhere useful. */
  hasFocus(): boolean;
}

/**
 * The toast after Archive: "Archived. It's in My feedback › Archived." with Undo, dark, at the bottom
 * centre, for `ms` (UNDO_MS). A polite status, so screen readers announce it. Undo is taken once
 * (it shows "Putting it back…" while `onUndo` runs, and keeps the focus); `failed()` offers it
 * again. Closes itself after `ms`, calling `onExpire` with whether the focus was in it.
 */
export function archivedToast(o: { layer: HTMLElement; onUndo: () => void; onExpire?: (hadFocus: boolean) => void; ms?: number }): ArchivedToast {
  const ms = o.ms ?? UNDO_MS;
  const label = h('span', { class: 'pv-arch-t' }, ARCHIVE_TEXT.toast);
  const undo = h('button', { type: 'button', class: 'pv-arch-undo', 'aria-label': ARCHIVE_TEXT.undoLabel, 'data-pintiv': 'archive-undo' }, ARCHIVE_TEXT.undo);
  const el = h('div', { class: 'pv-arch-toast', role: 'status', 'aria-live': 'polite', 'data-pintiv': 'archive-toast' }, label, undo);
  let closed = false;
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const hasFocus = (): boolean => {
    const r = el.getRootNode();
    const a = 'activeElement' in r ? (r as Document | ShadowRoot).activeElement : null;
    return !!a && el.contains(a);
  };
  const close = (): void => {
    if (closed) return;
    closed = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    el.remove();
  };
  // Hovering or focusing the toast doesn't stop the clock: Undo's window is the same for everyone.
  const arm = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(
      guard('sheet', () => {
        if (closed) return;
        const had = hasFocus();
        close();
        o.onExpire?.(had);
      }),
      ms,
    );
  };
  undo.addEventListener('click', guard('sheet', () => {
    // aria-disabled, not disabled: a disabled button would drop the focus to the page.
    if (closed || busy) return;
    busy = true;
    undo.setAttribute('aria-disabled', 'true');
    if (timer !== null) clearTimeout(timer);
    timer = null;
    label.textContent = ARCHIVE_TEXT.undoing;
    o.onUndo();
  }));
  o.layer.append(el);
  arm();
  return {
    el,
    close,
    failed: () => {
      if (closed) return;
      label.textContent = ARCHIVE_TEXT.undoFailed;
      busy = false;
      undo.removeAttribute('aria-disabled');
      arm();
    },
    hasFocus,
  };
}

export const ARCHIVE_CSS = `
.pv-arch-toast{position:fixed;left:0;right:0;bottom:64px;margin:0 auto;width:max-content;max-width:calc(100vw - 16px);box-sizing:border-box;display:flex;align-items:center;gap:12px;padding:6px 8px 6px 16px;min-height:42px;border-radius:12px;background:#040838;font-size:14px;line-height:18px;font-weight:400;box-shadow:var(--pv-shadow);pointer-events:auto;z-index:6;animation:pv-pop .16s ease-out}
.pv-layer .pv-arch-toast{color:#fff}
.pv-arch-undo{all:unset;box-sizing:border-box;height:30px;padding:0 8px;border-radius:8px;font-weight:600;line-height:30px;cursor:pointer;color:#a8a0ff}
.pv-layer .pv-arch-undo{color:#a8a0ff}
.pv-arch-undo:hover{background:rgba(255,255,255,.1)}
.pv-arch-undo:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-arch-undo[aria-disabled=true]{opacity:.6;cursor:default}
.pv-mf-archlink{all:unset;box-sizing:border-box;width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:12px;padding:12px 14px;border-radius:14px;color:var(--pv-ink);font-size:14px;font-weight:500;cursor:pointer}
.pv-mf-archlink:hover{background:var(--pv-soft)}
.pv-mf-archlink .pv-ic{color:var(--pv-muted)}
.pv-mf-archlink[hidden]{display:none}
.pv-mf-archlink:focus-visible,.pv-mf-restore:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-mf-anote{margin:0 0 12px;color:var(--pv-muted);font-size:13px}
.pv-mf-arch{display:grid;gap:6px;padding:14px;border-radius:14px;border:1px solid var(--pv-line);color:var(--pv-ink)}
.pv-mf-achip{display:inline-flex;align-items:center;padding:2px 8px;border-radius:8px;background:var(--pv-line);color:var(--pv-muted);font-size:12.5px;font-weight:500}
.pv-mf-adate{color:var(--pv-muted);font-size:12.5px}
.pv-mf-afoot{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--pv-muted);font-size:13px}
.pv-mf-restore{font-size:14px;font-weight:600}
.pv-mf-restore[aria-disabled=true]{opacity:.6;cursor:default}
`;
