import type { FeatureLevel } from './types.ts';

/** Whether a feature at `level` is on for this visitor. */
export const featureOn = (lvl: FeatureLevel, isTester: boolean): boolean =>
  lvl === 'everyone' || (lvl === 'testers' && isTester);
