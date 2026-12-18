// Send feedback buttons: what feedback() (and open(), pintiv's button and the shortcut) does, from
// the config's `buttons` (the API's SdkButtons), resolved when feedback opens. Pure, for tests.
//
// - A named button with an entry in `placements` takes that entry's `where` and `askFirst`; a field
//   the entry leaves out (or one with a value this SDK doesn't know) follows `default`.
// - A named button with no entry, and a button with no name, follow `default`.
// - pintiv's own button and the keyboard shortcut always point on the page the person is on
//   (`where: here`), with the default's `askFirst`.
// - No `buttons` (an older server), or not valid: the config's `entry` decides, as open() did.
// - pinHere() and pointOut() are fixed to their behavior and never come here.
//
// On the web the page is already on screen, so `here` and `out` both point on it: `here` is
// pinHere()'s flow, `out` pointOut()'s (the same on the web), and Ask first's sheet offers them as
// its capture option (`this_screen` or `pick_screen`), then the ideas board when there's one.
import type { EntryOption, Launch, SdkConfig } from '../shared/types.ts';

export type ButtonWhere = 'here' | 'out';

export interface ButtonSettings {
  where: ButtonWhere;
  askFirst: boolean;
}

export interface Buttons {
  default: ButtonSettings;
  /** Each named button's own settings (a field left out follows the default). A Map: no prototype keys. */
  placements: Map<string, Partial<ButtonSettings>>;
  /** The ideas board Ask first offers, or null. */
  boardUrl: string | null;
}

/** What an open does: pin mode at once (`direct`: spreading from `from`), plain pin mode, or a chooser first. */
export type OpenPlan =
  | { kind: 'direct' }
  | { kind: 'pin' }
  | { kind: 'choose'; options: EntryOption[]; title?: string; subtitle?: string };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined;

/** What open() did before `buttons`: straight to pin mode (`capture`) or the chooser (`choose`). */
export interface Entry {
  mode: 'capture' | 'choose';
  options: EntryOption[];
  title?: string;
  subtitle?: string;
}

function option(v: unknown): EntryOption | null {
  if (!isObj(v)) return null;
  const title = str(v.title, 120);
  const subtitle = str(v.subtitle, 240);
  const text = { ...(title ? { title } : {}), ...(subtitle ? { subtitle } : {}) };
  if (v.kind === 'capture' && (v.behavior === 'pick_screen' || v.behavior === 'this_screen')) {
    return { kind: 'capture', behavior: v.behavior, ...text };
  }
  if (
    v.kind === 'link' &&
    typeof v.url === 'string' &&
    v.url.length <= 2048 &&
    /^https:\/\/[^\s]+$/.test(v.url) &&
    (v.icon === 'ideas' || v.icon === 'link' || v.icon === 'support')
  ) {
    return { kind: 'link', url: v.url, icon: v.icon, ...text };
  }
  return null;
}

/** The config's `entry` (what open() did before `buttons`), read leniently: absent or invalid is `capture`. */
export function entryOf(v: unknown): Entry {
  const capture: Entry = { mode: 'capture', options: [] };
  if (!isObj(v) || v.mode !== 'choose' || !Array.isArray(v.options)) return capture;
  const options = v.options.slice(0, 4).map(option).filter((o): o is EntryOption => o !== null);
  if (options.length === 0) return capture;
  const title = str(v.title, 120);
  const subtitle = str(v.subtitle, 240);
  return { mode: 'choose', options, ...(title ? { title } : {}), ...(subtitle ? { subtitle } : {}) };
}

const whereOf = (v: unknown): ButtonWhere | undefined => (v === 'here' || v === 'out' ? v : undefined);
/** On a local host only (debug), when feedback() was given a placement the API would refuse. */
export const PLACEMENT_WARNING = 'pintiv: a placement is 1 to 40 letters, digits, _, - or .; this one is ignored, and the default applies.';
/**
 * A local host (a debug build, as the server and core/net.ts's buildKind() decide): localhost, a
 * name under .localhost, or 127.0.0.1. Here, not imported from the core, so the npm build's
 * page-load chunk doesn't grow by an export.
 */
export const localHost = (hostname: string): boolean =>
  hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost');
/** The API's ButtonPlacementName. */
const PLACEMENT = /^[A-Za-z0-9_.-]{1,40}$/;
/** The API's at most 50 placements. */
const MAX_PLACEMENTS = 50;

/** The config's `buttons`, read leniently; null when absent or its `default` isn't valid (then `entry` decides). */
export function buttonsOf(v: unknown): Buttons | null {
  try {
    if (!isObj(v) || !isObj(v.default)) return null;
    const where = whereOf(v.default.where);
    const askFirst = v.default.askFirst;
    if (!where || typeof askFirst !== 'boolean') return null;
    const placements = new Map<string, Partial<ButtonSettings>>();
    if (isObj(v.placements)) {
      for (const [name, o] of Object.entries(v.placements)) {
        if (placements.size >= MAX_PLACEMENTS) break;
        if (!PLACEMENT.test(name) || !isObj(o)) continue;
        const w = whereOf(o.where);
        const a = typeof o.askFirst === 'boolean' ? o.askFirst : undefined;
        placements.set(name, { ...(w ? { where: w } : {}), ...(a !== undefined ? { askFirst: a } : {}) });
      }
    }
    const b = v.boardUrl;
    const boardUrl = typeof b === 'string' && b.length <= 2048 && /^https:\/\/[^\s]+$/.test(b) ? b : null;
    return { default: { where, askFirst }, placements, boardUrl };
  } catch {
    return null;
  }
}

/** A button's settings: every field on its own, the placement's own, else the default's. */
export function resolveButton(buttons: Buttons, button: NonNullable<Launch['button']>): ButtonSettings {
  const d = buttons.default;
  if (button.via === 'pintiv') return { where: 'here', askFirst: d.askFirst };
  const own = button.placement !== null ? buttons.placements.get(button.placement) : undefined;
  return { where: own?.where ?? d.where, askFirst: own?.askFirst ?? d.askFirst };
}

/** Ask first's sheet: its capture option ("Point at the app", following `where`), then the ideas board. */
export function askFirstOptions(where: ButtonWhere, boardUrl: string | null): EntryOption[] {
  const options: EntryOption[] = [{ kind: 'capture', behavior: where === 'out' ? 'pick_screen' : 'this_screen' }];
  if (boardUrl) options.push({ kind: 'link', url: boardUrl, icon: 'ideas' });
  return options;
}

/**
 * What this open does. pinHere()/pointOut() with pins on (`launch.direct`): pin mode at once. A
 * Send feedback button with `buttons`: Ask first's sheet, else pin mode at once (spreading from the
 * button for feedback() and open(), with pins on as for pinHere(); plain for pintiv's own button and
 * the shortcut, and with pins off). Anything else: the config's `entry`, as before.
 */
export function planOpen(launch: Launch, config: Pick<SdkConfig, 'entry' | 'buttons'>, pinsOn: boolean): OpenPlan {
  if (launch.direct) return { kind: 'direct' };
  const buttons = launch.button ? buttonsOf(config.buttons) : null;
  if (launch.button && buttons) {
    const s = resolveButton(buttons, launch.button);
    if (s.askFirst) return { kind: 'choose', options: askFirstOptions(s.where, buttons.boardUrl) };
    return launch.button.via === 'call' && pinsOn ? { kind: 'direct' } : { kind: 'pin' };
  }
  const entry = entryOf(config.entry);
  if (entry.mode !== 'choose') return { kind: 'pin' };
  return { kind: 'choose', options: entry.options, ...(entry.title ? { title: entry.title } : {}), ...(entry.subtitle ? { subtitle: entry.subtitle } : {}) };
}
