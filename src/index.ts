// `@pintiv/web`: import { pintiv } from '@pintiv/web'; pintiv.init({ projectKey: 'pk_test_…' }).
// The UI, capture and upload are a separate chunk, loaded on the first open.
import { createPintiv, type PintivApi } from './core/pintiv.ts';

export type { PintivEvent, PintivOptions } from './shared/types.ts';
export type { PintivApi } from './core/pintiv.ts';

export const pintiv: PintivApi = createPintiv(() => import('./ui/index.ts'));
export default pintiv;
