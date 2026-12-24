// `/v1/sdk/config`, read leniently: anything absent or invalid falls back to the defaults the
// mobile SDKs use (poweredBy on, features off). Every other field is kept as sent: the UI reads
// them leniently, with the same defaults, when feedback opens (uiConfig() in ui/config.ts), so the
// page-load part stays small.
// The keyboard shortcut isn't in the config: the site sets it in code.
import type { FeatureLevel, SdkConfig, SdkFeatures } from '../shared/types.ts';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function level(v: unknown): FeatureLevel {
  return v === 'testers' || v === 'everyone' ? v : 'off';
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

const hex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
/**
 * One scheme of `branding.buttonColors` as the button's custom properties (`d`: '' for light,
 * 'd' for dark); '' unless both its fill and icon are `#RRGGBB`. The icon is the pin visibility
 * rule's edge color (the dark ink on a light fill, white otherwise): the disc's mark and its ring.
 */
const colors = (v: unknown, d: string): string => (isObj(v) && hex(v.fill) && hex(v.icon) ? `--pv-a${d}:${v.fill};--pv-ao${d}:${v.icon};` : '');

/**
 * The config from the API's JSON, or null when it isn't an object with `enabled`. Every field comes
 * as sent (the UI reads them leniently: uiConfig() in ui/config.ts) but those read here.
 */
export function parseConfig(json: unknown): SdkConfig | null {
  if (!isObj(json) || typeof json.enabled !== 'boolean') return null;
  const branding = isObj(json.branding) ? json.branding : {};
  const button = isObj(branding.buttonColors) ? branding.buttonColors : {};
  const cache = json.cacheSeconds;
  return {
    // As sent: `branding` (the UI's brandingOf() in ui/brand.ts), `excludedScreenIds`, `entry` and
    // `buttons` (read when feedback opens, entryOf() in ui/buttons.ts; absent or invalid is
    // `capture`), `display`, `statuses`, `screenshotHiding` (read through screenshotHiding(),
    // src/shared/hiding.ts), `sandboxSamples` (sandboxOf() in ui/samples.ts), `appName`, and
    // `configVersion` and `configChanges` (the change signal, src/live/). `updates` and `fixAsk` are
    // the person's: the caller keeps or drops them (src/core/pintiv.ts).
    ...(json as unknown as SdkConfig),
    poweredBy: branding.poweredBy !== false,
    buttonColors: colors(button.light, '') + colors(button.dark, 'd'),
    maxUploadBytes: (json.upload as Obj | null | undefined)?.maxBytes as number,
    features: features(json.features),
    cacheSeconds: typeof cache === 'number' && cache >= 0 ? Math.min(cache, 86_400) : 3600,
    stuckSignals: json.stuckSignals === true,
  };
}

// Whether a feature is on for this visitor: in a module of its own, which the UI imports, so the npm
// build keeps the config's parser out of the chunk the UI shares.
export { featureOn } from '../shared/feature.ts';
