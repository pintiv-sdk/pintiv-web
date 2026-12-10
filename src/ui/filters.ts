// The pins' scope and filters (computer and phone): pure state, the badge, the query, and the
// tab-session persistence (sessionStorage per project key + API base; memory when it's blocked).
import type { PinQuery } from './api.ts';

export type PinScope = 'mine' | 'all';
export type PinWhen = 'week' | 'month' | 'all';
export type PinKind = 'idea' | 'problem';

export interface PinFilters {
  scope: PinScope;
  /** 'all', or the picked versions (1 to MAX_VERSIONS). */
  versions: 'all' | string[];
  when: PinWhen;
  /** Status IDs; empty: all. */
  statuses: string[];
  /** Kinds; empty (or both): all. */
  types: PinKind[];
}

/** The query's caps (the API's contract: versions at most 20, statuses at most 12). */
export const MAX_VERSIONS = 20;
export const MAX_STATUSES = 12;
const DAY_MS = 86_400_000;
const WHEN_DAYS: Record<PinWhen, number> = { week: 7, month: 30, all: 0 };
const MAX_STORED = 8 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const validVersion = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 64 && !v.includes(',');

/** Where the filters start: everyone's pins (as in the mobile SDKs), on the running version (All versions without one). */
export function defaults(appVersion: string | null): PinFilters {
  return { scope: 'all', versions: appVersion && validVersion(appVersion) ? [appVersion] : 'all', when: 'all', statuses: [], types: [] };
}

export const clone = (s: PinFilters): PinFilters => ({
  scope: s.scope,
  versions: s.versions === 'all' ? 'all' : [...s.versions],
  when: s.when,
  statuses: [...s.statuses],
  types: [...s.types],
});

const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((x) => sb.has(x));
};
/** Both kinds is the same as none: all. */
const kinds = (t: readonly PinKind[]): PinKind[] => {
  const s = [...new Set(t)].filter((k) => k === 'idea' || k === 'problem').sort();
  return s.length === 2 ? [] : s;
};

/**
 * The filter button's badge: the filters that differ from their defaults (App version, When,
 * Status, Type: one each), and on phone browsers Show (Mine | All) too.
 */
export function badgeCount(state: PinFilters, d: PinFilters, phone: boolean): number {
  const versions =
    state.versions === 'all' || d.versions === 'all' ? state.versions !== d.versions : !sameSet(state.versions, d.versions);
  return (
    (phone && state.scope !== d.scope ? 1 : 0) +
    (versions ? 1 : 0) +
    (state.when !== d.when ? 1 : 0) +
    (sameSet(state.statuses, d.statuses) ? 0 : 1) +
    (sameSet(kinds(state.types), kinds(d.types)) ? 0 : 1)
  );
}

/** GET /v1/sdk/pins's query for these choices (sorted lists: the same choices make the same URL). */
export function toQuery(state: PinFilters, screen: string, now: number = Date.now()): PinQuery {
  const days = WHEN_DAYS[state.when];
  return {
    screen,
    scope: state.scope,
    versions: state.versions === 'all' ? [] : [...new Set(state.versions)].filter(validVersion).sort().slice(0, MAX_VERSIONS),
    since: days ? new Date(now - days * DAY_MS).toISOString() : null,
    statuses: [...new Set(state.statuses)].sort().slice(0, MAX_STATUSES),
    types: kinds(state.types),
  };
}

/**
 * Reset: back to the defaults. Show (Mine | All) is part of the filters only on phone browsers;
 * on a computer the bar's toggle keeps its value.
 */
export function reset(d: PinFilters, current: PinFilters, phone: boolean): PinFilters {
  const r = clone(d);
  if (!phone) r.scope = current.scope;
  return r;
}

/** Ticks or unticks a version: picking one unticks All versions; unticking the last goes back to All. */
export function toggleVersion(state: PinFilters, version: string): PinFilters {
  const next = clone(state);
  if (!validVersion(version)) return next;
  const list = state.versions === 'all' ? [] : state.versions;
  if (list.includes(version)) {
    const rest = list.filter((v) => v !== version);
    next.versions = rest.length ? rest : 'all';
  } else if (list.length < MAX_VERSIONS) {
    next.versions = [...list, version];
  }
  return next;
}

/** Picks out the valid values of anything read back; null when it isn't filters at all. */
export function sanitize(raw: unknown, knownStatuses?: readonly string[]): PinFilters | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (o.scope !== 'mine' && o.scope !== 'all') return null;
  if (o.when !== 'week' && o.when !== 'month' && o.when !== 'all') return null;
  let versions: 'all' | string[] = 'all';
  if (Array.isArray(o.versions)) {
    const v = [...new Set(o.versions.filter(validVersion))].slice(0, MAX_VERSIONS);
    if (v.length) versions = v;
  } else if (o.versions !== 'all') return null;
  const known = knownStatuses ? new Set(knownStatuses.map((s) => s.toLowerCase())) : null;
  const statuses = Array.isArray(o.statuses)
    ? [...new Set(o.statuses.filter((s): s is string => typeof s === 'string' && UUID.test(s)).map((s) => s.toLowerCase()))]
        .filter((s) => !known || known.has(s))
        .slice(0, MAX_STATUSES)
    : [];
  const types = Array.isArray(o.types) ? [...new Set(o.types.filter((t): t is PinKind => t === 'idea' || t === 'problem'))] : [];
  return { scope: o.scope, versions, when: o.when, statuses, types };
}

/** The storage key: one per project key and API base. */
export const storageKey = (projectKey: string, apiBase: string): string => `pintiv.pinFilters.${projectKey}@${apiBase}`;

// Storage blocked (or full): kept in memory for this page instead. A few keys at most.
const memory = new Map<string, string>();
const MAX_MEMORY = 8;

function store(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** The tab session's filters for this key, or null (none, or nothing valid stored). */
export function load(key: string, knownStatuses?: readonly string[]): PinFilters | null {
  // This page's last save first (it stands even when storage refused it), else the tab's.
  let raw = memory.get(key) ?? null;
  try {
    raw ??= store()?.getItem(key) ?? null;
  } catch {
    raw = null;
  }
  if (raw === null || raw.length > MAX_STORED) return null;
  try {
    return sanitize(JSON.parse(raw), knownStatuses);
  } catch {
    return null;
  }
}

/** Keeps the filters for the tab's session. Never throws. */
export function save(key: string, state: PinFilters): void {
  try {
    const clean = sanitize(state);
    if (!clean) return;
    const raw = JSON.stringify(clean);
    if (!memory.has(key) && memory.size >= MAX_MEMORY) memory.delete(memory.keys().next().value ?? '');
    memory.set(key, raw);
    store()?.setItem(key, raw);
  } catch {
    // blocked or full: the memory copy stands
  }
}

/** For tests: forgets the memory copies. */
export function clearMemory(): void {
  memory.clear();
}
