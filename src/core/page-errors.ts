// Ring buffers of recent console errors and failed requests, armed only while page errors are on.
// Each entry is scrubbed as it's recorded (secrets and personal data hidden), so the buffers never
// hold an unhidden value; the page pays that per recorded error only, never per successful request.

import type { PageErrorEntry } from '../shared/types.ts';
import { scrub, scrubPath } from '../shared/scrub.ts';

const CAP = 20;
const MSG = 500;

export interface PageErrors {
  /** The (already scrubbed) entries, oldest first, in a new list. */
  entries(): PageErrorEntry[];
  disarm(): void;
}

type Fn = (...a: unknown[]) => unknown;

import { PINTIV_INTERNAL } from '../shared/internal.ts';

export { PINTIV_INTERNAL };

export function armPageErrors(win: Window = window, opts: { ignoreBase?: string } = {}): PageErrors {
  const logs: PageErrorEntry[] = [];
  const reqs: PageErrorEntry[] = [];
  const xhrs = new WeakMap<object, [string, string, number, number]>();
  const perf = (): number => win.performance?.now() ?? Date.now();
  let on = true;
  let busy = false;
  const restores: (() => void)[] = [];

  const str = (v: unknown): string => {
    try {
      const e = v as { name?: unknown; message?: unknown } | null;
      const s =
        typeof v === 'string'
          ? v
          : typeof e?.message === 'string'
            ? `${typeof e.name === 'string' ? e.name : 'Error'}: ${e.message}`
            : String(v);
      // Room past MSG, so scrub sees a value that straddles the cut whole (it cuts to MSG after).
      return s.slice(0, 5e3);
    } catch {
      return '?';
    }
  };
  const log = (parts: unknown[]): void => {
    if (!on || busy) return;
    busy = true;
    try {
      // At most 64 parts (bounded work, however many); scrub cuts to MSG itself, after hiding, so a
      // value straddling the cut is still hidden.
      logs.push({ kind: 'console', message: scrub(parts.slice(0, 64).map(str).join(' '), MSG), at: Date.now() });
      if (logs.length > CAP) logs.shift();
    } catch {
      // dropped
    }
    busy = false;
  };
  const req = (method: unknown, url: unknown, status: number, start: number, at: number): void => {
    try {
      if (!on || (status > 0 && status < 400)) return;
      const u = String(url).slice(0, 2048);
      const base = opts.ignoreBase;
      if (base && (u.startsWith(base) || new URL(u, win.location.href).href.startsWith(base))) return;
      reqs.push({
        kind: 'request',
        method: (typeof method === 'string' && method ? method : 'GET').toUpperCase().slice(0, 16),
        path: scrubPath(u, win.location.href),
        status,
        durationMs: Math.max(0, Math.round(perf() - start)),
        at,
      });
      if (reqs.length > CAP) reqs.shift();
    } catch {
      // dropped
    }
  };

  // Installs a wrapper; on disarm, puts the original back only if ours is still in place.
  const patch = (obj: object | undefined, key: string, wrap: (orig: Fn) => Fn): void => {
    try {
      const o = obj as Record<string, unknown> | undefined;
      const orig = o?.[key];
      if (!o || typeof orig !== 'function') return;
      const w = wrap(orig as Fn);
      o[key] = w;
      restores.push(() => {
        if (o[key] === w) o[key] = orig;
      });
    } catch {
      // not patchable
    }
  };

  patch((win as unknown as { console?: object }).console, 'error', (orig) =>
    function (this: unknown, ...a: unknown[]) {
      log(a);
      return orig.apply(this, a);
    },
  );

  patch(win, 'fetch', (orig) =>
    function (this: unknown, ...a: unknown[]) {
      let method: unknown, url: unknown, start = 0, at = 0;
      // pintiv's own capture fetches (fonts, images) are marked: never the page's errors.
      const mine = (a[1] as { [PINTIV_INTERNAL]?: unknown } | undefined)?.[PINTIV_INTERNAL] === true;
      if (on && !mine) {
        try {
          const [input, init] = a as [unknown, { method?: unknown } | undefined];
          const r = input as { url?: unknown; method?: unknown; href?: unknown } | null;
          url = typeof input === 'string' ? input : (r?.url ?? r?.href ?? String(input));
          method = init?.method ?? r?.method;
          start = perf();
          at = Date.now();
        } catch {
          // dropped
        }
      }
      const p = orig.apply(this, a);
      if (on && !mine) {
        try {
          // A derived promise: the page's ignored rejection still reaches unhandledrejection.
          return (p as Promise<{ status?: unknown }>).then(
            (res) => {
              req(method, url, Number(res?.status) || 0, start, at);
              return res;
            },
            (err: unknown) => {
              req(method, url, 0, start, at);
              throw err;
            },
          );
        } catch {
          // not a promise
        }
      }
      return p;
    },
  );

  const proto = (win as unknown as { XMLHttpRequest?: { prototype: object } }).XMLHttpRequest?.prototype;
  patch(proto, 'open', (orig) =>
    function (this: unknown, ...a: unknown[]) {
      try {
        if (on && this) xhrs.set(this, [String(a[0]), String(a[1]), 0, 0]);
      } catch {
        // dropped
      }
      return orig.apply(this, a);
    },
  );
  patch(proto, 'send', (orig) =>
    function (this: unknown, ...a: unknown[]) {
      try {
        const x = this as XMLHttpRequest;
        const rec = on && x ? xhrs.get(x) : undefined;
        if (rec) {
          rec[2] = perf();
          rec[3] = Date.now();
          x.addEventListener(
            'loadend',
            () => {
              xhrs.delete(x);
              req(rec[0], rec[1], x.status, rec[2], rec[3]);
            },
            { once: true },
          );
        }
      } catch {
        // dropped
      }
      return orig.apply(this, a);
    },
  );

  const onError = (e: Event): void => {
    const ev = e as ErrorEvent;
    log([ev.error ?? ev.message]);
  };
  const onRejection = (e: Event): void => {
    log(['Unhandled rejection:', (e as PromiseRejectionEvent).reason]);
  };
  try {
    win.addEventListener('error', onError, { passive: true });
    win.addEventListener('unhandledrejection', onRejection, { passive: true });
  } catch {
    // no events
  }

  return {
    entries() {
      try {
        // A new list of the (already scrubbed) entries; readers only read them (capErrors copies).
        return [...logs, ...reqs].sort((x, y) => x.at - y.at);
      } catch {
        return [];
      }
    },
    disarm() {
      on = false;
      logs.length = reqs.length = 0;
      for (const r of restores) {
        try {
          r();
        } catch {
          // left as a pass-through
        }
      }
      try {
        win.removeEventListener('error', onError);
        win.removeEventListener('unhandledrejection', onRejection);
      } catch {
        // ignore
      }
    },
  };
}
