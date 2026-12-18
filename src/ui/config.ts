// The config's fields only the UI uses, read leniently when feedback opens: the page-load part keeps
// them as `/v1/sdk/config` sent them (core/config.ts), so it stays small. Anything absent or invalid
// falls back to the defaults the mobile SDKs use: display tint 0.06 with the border, no statuses,
// no excluded screens, 5 MB uploads. Reading a config already read gives the same config.
import type { SdkConfig, SdkStatus } from '../shared/types.ts';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const hex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

export const DEFAULT_DISPLAY = { tint: 0.06, border: true } as const;
/** The largest upload, and the default (5 MB). */
export const MAX_UPLOAD_BYTES = 5_242_880;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function status(v: unknown): SdkStatus | null {
  if (!isObj(v)) return null;
  // 32 code points, as the spec counts.
  const name = typeof v.name === 'string' && /^[^]{1,32}$/u.test(v.name) ? v.name : undefined;
  if (typeof v.id !== 'string' || !UUID.test(v.id) || !name) return null;
  if (!hex(v.color)) return null;
  if (v.group !== 'todo' && v.group !== 'in_progress' && v.group !== 'done') return null;
  return { id: v.id.toLowerCase(), name, color: v.color, group: v.group };
}

/** `c` with its UI-only fields read: the statuses (valid ones, at most 12), the display, the upload limit, the excluded screens. */
export function uiConfig(c: SdkConfig): SdkConfig {
  const statuses: unknown = c.statuses;
  const display: unknown = c.display;
  const max: unknown = c.maxUploadBytes;
  const excluded: unknown = c.excludedScreenIds;
  const d = isObj(display) ? display : {};
  const tint = d.tint;
  return {
    ...c,
    excludedScreenIds: Array.isArray(excluded) ? excluded.filter((s): s is string => typeof s === 'string').slice(0, 500) : [],
    maxUploadBytes: typeof max === 'number' && max > 0 ? Math.min(max, MAX_UPLOAD_BYTES) : MAX_UPLOAD_BYTES,
    display: typeof tint === 'number' && tint >= 0 && tint <= 0.5 && typeof d.border === 'boolean' ? { tint, border: d.border } : { ...DEFAULT_DISPLAY },
    statuses: Array.isArray(statuses) ? statuses.slice(0, 12).map(status).filter((x): x is SdkStatus => x !== null) : [],
  };
}
