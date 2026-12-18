// pinHere() and pointOut(): straight into pin mode from a page's own button. Pure, for tests.
import type { Entry, Launch, SdkConfig, ViewRect } from '../shared/types.ts';
import { featureOn } from './config.ts';

/** An element's box, if it's an element on the page with a size; else null. Never throws. */
export function rectOf(from: unknown): ViewRect | null {
  try {
    // Without Element (no DOM), instanceof throws: caught below, null.
    if (!(from instanceof Element) || !from.isConnected) return null;
    const r = from.getBoundingClientRect();
    const ok = [r.left, r.top, r.width, r.height].every(Number.isFinite) && (r.width > 0 || r.height > 0);
    return ok ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
  } catch {
    return null;
  }
}

/**
 * How an open goes: pinHere()/pointOut() (fixed, no `button`) go straight to pin mode only when the
 * pins feature is on for this visitor; otherwise the config's entry decides, as open() always did.
 * A Send feedback button (`button`: feedback(), open(), pintiv's button, the shortcut) is resolved by
 * the UI from the config's `buttons` (ui/buttons.ts), with `from` kept for its pin mode.
 */
export function launchFor(entry: Entry, config: Pick<SdkConfig, 'features'>, isTester: boolean, from: ViewRect | null, button?: Launch['button']): Launch {
  if (button) return { entry, direct: false, from, button };
  const direct = entry !== 'open' && entry !== 'placement' && featureOn(config.features.pins, isTester);
  return { entry, direct, from: direct ? from : null };
}
