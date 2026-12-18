// What pintiv hides in screenshots: the app's App settings › Privacy › Hide in screenshots, the
// config's `screenshotHiding` (the API's ScreenshotHiding). The page-load part keeps the value as
// sent; the UI part reads it through this, at capture time.
import type { ScreenshotHiding } from './types.ts';

/**
 * A level as the SDK applies it: anything it doesn't know (absent, another value, not a string) is
 * `standard`, the default, which hides the most: an unknown value never hides less.
 */
export function screenshotHiding(v: unknown): ScreenshotHiding {
  return v === 'secure_fields_only' || v === 'none' ? v : 'standard';
}
