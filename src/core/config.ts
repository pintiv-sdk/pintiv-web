// `/v1/sdk/config`, read leniently: anything absent or invalid falls back to the defaults the
// mobile SDKs use (poweredBy on, features off). `entry` and `buttons` are kept as sent: the UI reads
// them when feedback opens (ui/buttons.ts). So are the fields only the UI uses (the statuses, the
// display, the upload limit, the excluded screens): the UI reads them leniently, with the same
// defaults, when feedback opens (uiConfig() in ui/config.ts), so the page-load part stays small.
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
 * 'd' for dark); '' unless both its fill and icon are `#RRGGBB`.
 */
const colors = (v: unknown, d: string): string => (isObj(v) && hex(v.fill) && hex(v.icon) ? `--pv-a${d}:${v.fill};--pv-ao${d}:${v.icon};` : '');

/** The config from the API's JSON, or null when it isn't an object with `enabled`. */
export function parseConfig(json: unknown): SdkConfig | null {
  if (!isObj(json) || typeof json.enabled !== 'boolean') return null;
  const branding = isObj(json.branding) ? json.branding : {};
  const button = isObj(branding.buttonColors) ? branding.buttonColors : {};
  const cache = json.cacheSeconds;
  return {
    enabled: json.enabled,
    poweredBy: branding.poweredBy !== false,
    branding: json.branding,
    buttonColors: colors(button.light, '') + colors(button.dark, 'd'),
    // As sent, from here to `statuses` (the types are the UI's once uiConfig() in ui/config.ts has read them).
    excludedScreenIds: json.excludedScreenIds as string[],
    maxUploadBytes: (json.upload as Obj | null | undefined)?.maxBytes as number,
    // As sent: the UI reads it when feedback opens (entryOf() in ui/buttons.ts), so the page-load
    // part stays small; absent or invalid is `capture`.
    entry: json.entry,
    // As sent: the UI resolves it when feedback opens (ui/buttons.ts); absent or invalid, `entry` decides.
    buttons: json.buttons,
    display: json.display as SdkConfig['display'],
    features: features(json.features),
    statuses: json.statuses as SdkConfig['statuses'],
    cacheSeconds: typeof cache === 'number' && cache >= 0 ? Math.min(cache, 86_400) : 3600,
    // As sent: the UI reads it through screenshotHiding() (src/shared/hiding.ts), where anything
    // absent or unknown is `standard`; the page-load part never uses it.
    screenshotHiding: json.screenshotHiding,
    stuckSignals: json.stuckSignals === true,
    // As sent: the UI reads them when pin mode starts (sandboxOf() in ui/samples.ts), where only
    // `true` with a sandbox key shows the samples; the page-load part never uses them.
    sandboxSamples: json.sandboxSamples,
    appName: json.appName,
  };
}

// Whether a feature is on for this visitor: in a module of its own, which the UI imports, so the npm
// build keeps the config's parser out of the chunk the UI shares.
export { featureOn } from '../shared/feature.ts';
