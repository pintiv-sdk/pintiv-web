// `@pintiv/web`: import { pintiv } from '@pintiv/web'; pintiv.init({ projectKey: 'pk_test_…' }).
// The UI, capture and upload are a separate chunk, loaded on the first open.
import { createPintiv, type PintivApi } from './core/pintiv.ts';

export type { ButtonCorner, ButtonPosition, PintivEvent, PintivOptions, PintivSentReport } from './shared/types.ts';
export type { PintivApi } from './core/pintiv.ts';

// Where people get stuck (src/stuck/) is its own chunk too, loaded only when the config turns it on.
export const pintiv: PintivApi = createPintiv(
  () => import('./ui/index.ts'),
  () => import('./stuck/index.ts'),
);
export default pintiv;
