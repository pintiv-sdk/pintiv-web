// Similar feedback in the comment box (the `similar` feature): as the person types, feedback already
// left on this page that sounds alike, each with its upvote, in the upvote box's chevron-and-count
// look (the iOS SDK's SimilarLookup and SimilarCard). The draft goes to the server only for this
// (`POST /v1/sdk/similar`); it is never logged or put in an event. Failures stay quiet: no list and
// no error (pintiv's own errors go to diagnostics.ts).
import type { CoreContext, SdkStatus } from '../shared/types.ts';
import { api, type SimilarItem } from './api.ts';
import { fail, guard, settle } from './diagnostics.ts';
import { h, icon } from './dom.ts';
import { ICON_CHEVRON } from './upvote.ts';

/** From this many characters (trimmed, user-perceived characters, as on mobile). */
export const SIMILAR_MIN_CHARS = 12;
/** The pause in typing before asking, in ms. */
export const SIMILAR_PAUSE_MS = 400;
/** The most items shown. */
export const SIMILAR_MAX_ITEMS = 3;
/** The most requests one composer makes, so a runaway can't spam. */
export const SIMILAR_MAX_REQUESTS = 60;
/** How many answers (and shown lists) are remembered, so going back to a text asks nothing. */
const MAX_REMEMBERED = 16;

export const SIMILAR_STRINGS = {
  title: 'Similar feedback on this page',
  upvote: 'Upvote',
  upvoted: 'Upvoted',
  announce: 'Upvoted. Thanks!',
  votes: (n: number): string => `${n} ${n === 1 ? 'vote' : 'votes'}`,
};

type Ctx = Pick<CoreContext, 'apiBase' | 'headers' | 'originRefused' | 'emit' | 'config' | 'isTester'>;

export interface SimilarOptions {
  ctx: Ctx;
  /** The screen sent with each request (the lead passes `ctx.screen() ?? location.pathname`). */
  screen: () => string;
  /** The composer: the section is appended to it (the caller may move it with insertBefore). */
  container: HTMLElement;
  /** Called after the section changed height, so the box can be re-positioned. */
  onResize?: () => void;
}

export interface Similar {
  /** The section (hidden while there's no list). */
  el: HTMLElement;
  /** The comment changed: call on every input event with the textarea's value. */
  input(text: string): void;
  /** Cancels the timer, aborts the request in flight; nothing more happens after. */
  destroy(): void;
}

let segmenter: Intl.Segmenter | null | undefined;

/** Whether `text` has at least `n` user-perceived characters (grapheme clusters, as Swift counts). */
export function hasChars(text: string, n: number): boolean {
  if (text.length < n) return false;
  try {
    segmenter ??= typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter() : null;
  } catch {
    segmenter = null;
  }
  let i = 0;
  if (segmenter) {
    for (const _ of segmenter.segment(text)) if (++i >= n) return true;
    return false;
  }
  for (const _ of text) if (++i >= n) return true;
  return false;
}

/** Whether a feature level is on for this visitor (core/config.ts's featureOn, kept out of the core chunk). */
const featureOn = (ctx: Ctx): boolean => {
  const lvl = ctx.config.features.similar;
  return lvl === 'everyone' || (lvl === 'testers' && ctx.isTester);
};

const sameList = (a: SimilarItem[], b: SimilarItem[]): boolean =>
  a.length === b.length && a.every((x, i) => x.id === b[i]?.id && x.upvotes === b[i]?.upvotes && x.upvoted === b[i]?.upvoted);

/** A status chip, tinted with the status's colour (text in the ink colour, so it reads in both themes). */
function chip(status: SdkStatus): HTMLElement {
  const el = h('span', { class: 'pv-sim-chip' }, status.name);
  if (/^#[0-9a-f]{6}$/i.test(status.color)) el.style.setProperty('--pv-sim-c', status.color);
  return el;
}

export function createSimilar(opts: SimilarOptions): Similar {
  const { ctx, screen, container, onResize } = opts;
  const list = h('ul', { class: 'pv-sim-list' });
  const live = h('p', { class: 'pv-sr', 'aria-live': 'polite' });
  const el = h('section', { class: 'pv-sim', 'aria-label': SIMILAR_STRINGS.title, hidden: true },
    h('p', { class: 'pv-sim-title' }, SIMILAR_STRINGS.title), list, live);

  let current = '';
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: AbortController | null = null;
  let requests = 0;
  let stopped = !featureOn(ctx);
  let destroyed = false;
  let items: SimilarItem[] = [];
  let upvoting: string | null = null;
  const answers = new Map<string, SimilarItem[]>();
  const shownLists: string[] = [];
  /** Votes given here, so a re-shown answer keeps them. */
  const voted = new Map<string, number>();

  const resized = (): void => {
    try {
      onResize?.();
    } catch {
      // the caller's problem, never the page's
    }
  };

  const withVotes = (l: SimilarItem[]): SimilarItem[] =>
    l.map((i) => {
      const n = voted.get(i.id);
      return n === undefined ? i : { ...i, upvoted: true, upvotes: Math.max(n, i.upvotes) };
    });

  function remember(text: string, l: SimilarItem[]): void {
    answers.delete(text);
    answers.set(text, l);
    while (answers.size > MAX_REMEMBERED) answers.delete(answers.keys().next().value as string);
  }

  function render(): void {
    const root = el.getRootNode() as Document | ShadowRoot;
    const focused = Array.from(list.querySelectorAll('.pv-sim-up')).indexOf(root.activeElement as Element);
    const rows = items.map((item) => {
      const status = item.statusId ? ctx.config.statuses.find((s) => s.id.toLowerCase() === item.statusId) : undefined;
      // The upvote box's compact look (UPVOTE_CSS): the chevron, then the count; one-way here (an
      // upvote given from this line isn't taken back from it).
      const n = Math.max(0, Math.floor(item.upvotes) || 0);
      const btn = h('button', {
        type: 'button',
        class: `pv-sim-up pv-up pv-up-sm${item.upvoted ? ' pv-up-on' : ''}`,
        'aria-pressed': item.upvoted ? 'true' : 'false',
        'aria-label': `${item.upvoted ? SIMILAR_STRINGS.upvoted : SIMILAR_STRINGS.upvote}, ${SIMILAR_STRINGS.votes(item.upvotes)}`,
        'aria-disabled': upvoting !== null || item.upvoted ? 'true' : null,
        'aria-busy': upvoting === item.id ? 'true' : null,
      }, icon(ICON_CHEVRON, 'pv-ic pv-up-ch'), h('span', { class: 'pv-up-n' }, String(n)));
      btn.addEventListener('click', guard('sheet', () => upvote(item.id)));
      return h('li', { class: 'pv-sim-item' },
        h('div', { class: 'pv-sim-body' },
          h('p', { class: 'pv-sim-text' }, item.preview),
          status ? h('p', { class: 'pv-sim-meta' }, chip(status)) : null),
        btn);
    });
    list.replaceChildren(...rows);
    if (focused >= 0) (list.querySelectorAll<HTMLButtonElement>('.pv-sim-up')[Math.min(focused, rows.length - 1)] ?? null)?.focus();
  }

  function show(next: SimilarItem[]): void {
    const l = withVotes(next.slice(0, SIMILAR_MAX_ITEMS));
    if (sameList(l, items)) return;
    const wasHidden = el.hidden;
    items = l;
    el.hidden = l.length === 0;
    render();
    if (l.length > 0) {
      const key = l.map((i) => i.id).join(',');
      if (!shownLists.includes(key)) {
        shownLists.push(key);
        if (shownLists.length > MAX_REMEMBERED) shownLists.shift();
        try {
          ctx.emit('similarShown', { count: l.length });
        } catch {
          // counts only, and never into the page
        }
      }
    }
    if (!(wasHidden && el.hidden)) resized();
  }

  function cancel(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    inFlight?.abort();
    inFlight = null;
  }

  function stop(): void {
    stopped = true;
    cancel();
  }

  async function ask(text: string): Promise<void> {
    if (stopped || destroyed || text !== current) return;
    const known = answers.get(text);
    if (known) {
      show(known);
      return;
    }
    // Past the cap (or with no screen), the list from older text must not stay up as if it matched.
    if (requests >= SIMILAR_MAX_REQUESTS) {
      show([]);
      return;
    }
    const s = Array.from(screen() || '').slice(0, 200).join('');
    if (!s) {
      show([]);
      return;
    }
    inFlight?.abort();
    const ctrl = new AbortController();
    inFlight = ctrl;
    requests++;
    const res = await api.similar(ctx, s, text, ctrl.signal);
    if (ctrl.signal.aborted || destroyed) return;
    inFlight = null;
    if (res.ok) {
      remember(text, res.value);
      if (text === current) show(res.value);
      return;
    }
    // 403 feature_off: no more asking for this composer. Anything else (413, 429, the network, an
    // unreadable answer): no list, no error, and this text isn't asked again.
    if (res.featureOff) stop();
    else remember(text, []);
    show([]);
  }

  function input(raw: string): void {
    if (stopped || destroyed) return;
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (text === current) return;
    current = text;
    cancel();
    if (!hasChars(text, SIMILAR_MIN_CHARS)) {
      show([]);
      return;
    }
    const known = answers.get(text);
    if (known) {
      show(known);
      return;
    }
    // ask() never rejects on the network (api.ts answers a Result): a rejection is pintiv's own.
    timer = setTimeout(
      guard('sheet', () => {
        timer = null;
        settle('sheet', ask(text));
      }),
      SIMILAR_PAUSE_MS,
    );
  }

  function upvote(id: string): void {
    if (destroyed || upvoting !== null) return;
    const item = items.find((i) => i.id === id);
    if (!item || item.upvoted) return;
    upvoting = id;
    render();
    // api.ts answers a Result, never a rejection: one here is pintiv's own.
    settle('sheet', api
      .upvote(ctx, id, true)
      .then((res) => {
        if (destroyed) return;
        upvoting = null;
        if (res.ok && res.value.upvoted) {
          const n = res.value.upvotes;
          voted.set(id, n);
          items = items.map((i) => (i.id === id ? { ...i, upvoted: true, upvotes: n } : i));
          render();
          live.textContent = SIMILAR_STRINGS.announce;
          // The feedback's upvote, as from the thread's box, and the similar line's own count.
          ctx.emit('pinUpvoted', { from: 'similar' });
          ctx.emit('similarUpvoted');
        } else {
          render();
        }
        resized();
      })
      .catch((err: unknown) => {
        upvoting = null;
        if (!destroyed) render();
        fail('sheet', err);
      }));
  }

  try {
    container.append(el);
  } catch {
    // a detached or odd container: the section just isn't shown
  }

  return {
    el,
    input(text: string): void {
      try {
        input(text);
      } catch (err) {
        fail('sheet', err);
      }
    },
    destroy(): void {
      destroyed = true;
      stop();
    },
  };
}

export const SIMILAR_CSS = `
.pv-sim{border-top:1px solid var(--pv-line);padding:10px 16px 12px}
.pv-sim[hidden]{display:none}
.pv-sim-title{margin:0 0 6px;color:var(--pv-muted);font-size:12.5px}
.pv-sim-list{margin:0;padding:0;list-style:none;display:grid;gap:8px}
.pv-sim-item{display:flex;align-items:center;gap:10px}
.pv-sim-body{flex:1;min-width:0}
.pv-sim-text{margin:0;font-weight:600;font-size:14px;line-height:1.3;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-word}
.pv-sim-meta{margin:3px 0 0;display:flex;align-items:center;gap:6px;color:var(--pv-muted);font-size:12px}
.pv-sim-chip{--pv-sim-c:var(--pv-muted);background:color-mix(in srgb,var(--pv-sim-c) 22%,var(--pv-surface));color:var(--pv-ink);border-radius:5px;padding:1px 6px;font-weight:500;white-space:nowrap;max-width:120px;overflow:hidden;text-overflow:ellipsis}
.pv-sim-up.pv-up-sm{height:28px;padding:0 9px;font-size:13px}
/* the layer's button{color:inherit} outranks .pv-up's grey */
.pv-layer .pv-sim-up:not(.pv-up-on){color:var(--pv-muted)}
.pv-sim-up[aria-busy=true]{opacity:.6;animation:pv-pulse 1s ease-in-out infinite}
.pv-sim-up[aria-disabled=true]{cursor:default}
.pv-sim-up:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
`;
