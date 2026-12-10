// `/v1/sdk/config`, read leniently: anything absent or invalid falls back to the defaults the
// mobile SDKs use (entry `capture`, display tint 0.06 with the border, poweredBy on, features off,
// no statuses). The keyboard shortcut isn't in the config: the site sets it in code.
import type { EntryOption, FeatureLevel, SdkConfig, SdkFeatures, SdkStatus } from '../shared/types.ts';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined;

export const DEFAULT_DISPLAY = { tint: 0.06, border: true } as const;

function level(v: unknown): FeatureLevel {
  return v === 'testers' || v === 'everyone' ? v : 'off';
}

function option(v: unknown): EntryOption | null {
  if (!isObj(v)) return null;
  const title = str(v.title, 120);
  const subtitle = str(v.subtitle, 240);
  const text = { ...(title ? { title } : {}), ...(subtitle ? { subtitle } : {}) };
  if (v.kind === 'capture' && (v.behavior === 'pick_screen' || v.behavior === 'this_screen')) {
    return { kind: 'capture', behavior: v.behavior, ...text };
  }
  if (
    v.kind === 'link' &&
    typeof v.url === 'string' &&
    v.url.length <= 2048 &&
    /^https:\/\/[^\s]+$/.test(v.url) &&
    (v.icon === 'ideas' || v.icon === 'link' || v.icon === 'support')
  ) {
    return { kind: 'link', url: v.url, icon: v.icon, ...text };
  }
  return null;
}

function entry(v: unknown): SdkConfig['entry'] {
  const capture: SdkConfig['entry'] = { mode: 'capture', options: [] };
  if (!isObj(v) || v.mode !== 'choose' || !Array.isArray(v.options)) return capture;
  const options = v.options.slice(0, 4).map(option).filter((o): o is EntryOption => o !== null);
  if (options.length === 0) return capture;
  const title = str(v.title, 120);
  const subtitle = str(v.subtitle, 240);
  return { mode: 'choose', options, ...(title ? { title } : {}), ...(subtitle ? { subtitle } : {}) };
}

function features(v: unknown): SdkFeatures {
  const f = isObj(v) ? v : {};
  return {
    drawing: level(f.drawing),
    similar: level(f.similar),
    pins: level(f.pins),
    myFeedback: level(f.myFeedback),
    pageErrors: level(f.pageErrors),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function status(v: unknown): SdkStatus | null {
  if (!isObj(v)) return null;
  // 32 code points, as the spec counts.
  const name = typeof v.name === 'string' && v.name.length > 0 && Array.from(v.name).length <= 32 ? v.name : undefined;
  if (typeof v.id !== 'string' || !UUID.test(v.id) || !name) return null;
  if (typeof v.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(v.color)) return null;
  if (v.group !== 'todo' && v.group !== 'in_progress' && v.group !== 'done') return null;
  return { id: v.id.toLowerCase(), name, color: v.color, group: v.group };
}

/** The config from the API's JSON, or null when it isn't an object with `enabled`. */
export function parseConfig(json: unknown): SdkConfig | null {
  if (!isObj(json) || typeof json.enabled !== 'boolean') return null;
  const branding = isObj(json.branding) ? json.branding : {};
  const upload = isObj(json.upload) ? json.upload : {};
  const display = isObj(json.display) ? json.display : {};
  const tint = display.tint;
  const validDisplay = typeof tint === 'number' && tint >= 0 && tint <= 0.5 && typeof display.border === 'boolean';
  const maxBytes = upload.maxBytes;
  const cache = json.cacheSeconds;
  return {
    enabled: json.enabled,
    poweredBy: branding.poweredBy !== false,
    accentColor: typeof branding.accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(branding.accentColor) ? branding.accentColor : null,
    excludedScreenIds: Array.isArray(json.excludedScreenIds)
      ? json.excludedScreenIds.filter((s): s is string => typeof s === 'string').slice(0, 500)
      : [],
    maxUploadBytes: typeof maxBytes === 'number' && maxBytes > 0 ? Math.min(maxBytes, 5_242_880) : 5_242_880,
    entry: entry(json.entry),
    display: validDisplay ? { tint, border: display.border as boolean } : { ...DEFAULT_DISPLAY },
    features: features(json.features),
    statuses: Array.isArray(json.statuses)
      ? json.statuses.slice(0, 12).map(status).filter((x): x is SdkStatus => x !== null)
      : [],
    cacheSeconds: typeof cache === 'number' && cache >= 0 ? Math.min(cache, 86_400) : 3600,
  };
}

/** Whether a feature at `level` is on for this visitor. */
export const featureOn = (lvl: FeatureLevel, isTester: boolean): boolean =>
  lvl === 'everyone' || (lvl === 'testers' && isTester);
