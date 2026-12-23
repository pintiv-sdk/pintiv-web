// The filters' chunk (split/filters.ts, pintiv-filters.js): its loader, and its kit, what it uses
// from the rest of the UI, handed to it once it's loaded (its `use`; split.ts). The chunk imports
// nothing at run time, so these stay one copy in the UI's own file (pintiv-ui.js): the same
// diagnostics (fail, guard), the same filter state helpers as pin mode's bar, and no shared chunk to
// load on open.
import { fail, guard } from './diagnostics.ts';
import { h, icon, trapFocus } from './dom.ts';
import { clone, MAX_STATUSES, reset, toggleVersion, validVersion } from './filters.ts';
import { segmented } from './filters-ui.ts';
import { splitLoader } from './split.ts';
import { barHigh } from './tools.ts';

export const kit = {
  fail,
  guard,
  h,
  icon,
  trapFocus,
  clone,
  MAX_STATUSES,
  reset,
  toggleVersion,
  validVersion,
  barHigh,
  segmented,
};

export type Kit = typeof kit;

/** The filters' popover and sheet (split/filters.ts), loaded the first time the filter button is clicked. */
export const loadFilters = splitLoader(() => import('./split/filters.ts'), kit);
