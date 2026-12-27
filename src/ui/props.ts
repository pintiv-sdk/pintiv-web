// What an event's properties may hold before the site's onEvent (and pintiv's counts) get them:
// counts, yes/no, fixed names and one emoji, never text. In the UI chunk, as nearly every event
// with properties comes from it: the page-load part's own events (opened, closed, commentsToggled,
// shortcutUsed, savedReportExpired) carry fixed values only, and once the UI has loaded every
// event goes through clean() (UiModule.clean).
import type { PintivEventProperties } from '../shared/types.ts';
import { ONE_EMOJI } from '../shared/emoji.ts';

const PROP_NUMBERS = ['count', 'anchored', 'byScroll', 'byScreen', 'offscreen', 'imagesCount', 'waitSeconds', 'comments', 'sample'] as const;
/** Each fixed-name property and its values, space-separated. */
const PROP_NAMES: Record<string, string> = {
  scope: 'mine all',
  entry: 'open placement point_out pin_here',
  tool: 'comment arrow box pen highlight hide',
  kind: 'default custom',
  charsBucket: '1-19 20-49 50-99 100-199 200+',
  screenshot: 'kept removed none',
  on: 'feedback reply team_reply',
  from: 'pin_mode chip picker frequent search box similar bar top_right',
  source: 'picker paste drop',
  via: 'button label shortcut done esc',
  state: 'on off',
  reason: 'age limit signOut refused old retries lost spam abusive private_information something_else',
  when: 'before_send after_send',
  side: 'left right',
  by: 'drag keyboard',
  answer: 'fixed still_happening',
  axis: 'x y',
  sheet: 'thread',
};

/** An event's properties, kept to counts, yes/no, fixed names and one emoji (never text): anything else is dropped. */
export function cleanProperties(p: PintivEventProperties | undefined): PintivEventProperties | undefined {
  if (!p || typeof p !== 'object') return undefined;
  const out: Record<string, unknown> = {};
  for (const k of PROP_NUMBERS) {
    const v = p[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(0, Math.round(v));
  }
  for (const k of Object.keys(PROP_NAMES)) {
    const v = (p as Record<string, unknown>)[k];
    if (typeof v === 'string' && PROP_NAMES[k]?.split(' ').includes(v)) out[k] = v;
  }
  const e = p.emoji;
  if (typeof e === 'string' && e.length < 33 && new TextEncoder().encode(e).length < 33 && ONE_EMOJI.test(e)) out.emoji = e;
  if (typeof p.drew === 'boolean') out.drew = p.drew;
  if (typeof p.updates === 'boolean') out.updates = p.updates;
  if (typeof p.on === 'boolean') out.on = p.on;
  if (typeof p.loaded === 'boolean') out.loaded = p.loaded;
  if (typeof p.placementNamed === 'boolean') out.placementNamed = p.placementNamed;
  return Object.keys(out).length ? out : undefined;
}
