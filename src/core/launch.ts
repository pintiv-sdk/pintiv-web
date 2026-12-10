// pinHere() and pointOut(): straight into pin mode from a page's own button. Pure, for tests.
import type { Entry, Launch, SdkConfig, ViewRect } from '../shared/types.ts';
import { featureOn } from './config.ts';

/** An element's box, if it's an element on the page with a size; else null. Never throws. */
export function rectOf(from: unknown): ViewRect | null {
  try {
    if (typeof Element === 'undefined' || !(from instanceof Element) || !from.isConnected) return null;
    const r = from.getBoundingClientRect();
    const ok = [r.left, r.top, r.width, r.height].every(Number.isFinite) && (r.width > 0 || r.height > 0);
    return ok ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
  } catch {
    return null;
  }
}

/**
 * How an open goes: pinHere()/pointOut() go straight to pin mode only when the pins feature is on
 * for this visitor; otherwise (and for open()) the config's entry decides, as open() always has.
 */
export function launchFor(entry: Entry, config: Pick<SdkConfig, 'features'>, isTester: boolean, from: ViewRect | null): Launch {
  const direct = entry !== 'open' && featureOn(config.features.pins, isTester);
  return { entry, direct, from: direct ? from : null };
}
