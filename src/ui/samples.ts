// The sandbox samples: the first time a team opens pin mode with a sandbox key (`pk_test_`, while
// the config's `sandboxSamples` says the app has no test report yet), pin mode shows three sample
// pins, each tagged Sample, with "Samples · sandbox key only" above the bar. A sample's thread
// opens as the outreach preview shows it: "Love this app!" with 🔥 3, "Could this screen have dark
// mode?" with its upvote box at 12, and "Where do I change my username?" with the team's reply.
// After the team's own first Send (a real test report, sent as any other), a 🔥 lands on it at
// about 1 s and "Thanks for the feedback! 🙌" from "{appName} team", labeled Sample reply, at about
// 2 s, with "Your users get this when you reply.".
//
// Everything about a sample is on screen only: no request, no storage, nothing in the report.
// Tapping a sample's reaction, ☺ or upvote changes the screen alone. Your feedback's own ☺ and
// chips are your report's reactions, which the lead sends as a real thread does. The lead (index.ts) counts what's shown
// (`sandboxSamplesShown`, `sandboxSampleOpened`, `sandboxSampleReplyShown`): counts only.
//
// The boxes themselves (a sample's thread, your feedback's) are their own chunk (split/samples.ts,
// pintiv-samples.js; loaded by samples-split.ts once the samples show): here is what the pins, the
// label and the lead need without a box open.
import type { SdkConfig } from '../shared/types.ts';
import type { Pin, Reaction } from './api.ts';
import { h } from './dom.ts';
import { teamLabel, THREAD_TEXT } from './thread-shared.ts';

export const SAMPLES_TEXT = {
  tag: 'Sample',
  label: 'Samples · sandbox key only',
  pin: (n: number): string => `Sample pin ${n}`,
  thread: (n: number): string => `Sample feedback ${n}`,
  yours: 'Your feedback',
  sampleReply: 'Sample reply',
  reply: 'Thanks for the feedback! 🙌',
  callout: 'Your users get this when you reply.',
  team: (app: string | null): string => (app ? `${app} team` : THREAD_TEXT.team),
  justNow: 'just now',
} as const;

/** After Send: the 🔥 lands at 1 s, the reply (and the callout) at 2 s, both timed from Send. */
export const SAMPLE_FIRE_MS = 1000;
export const SAMPLE_REPLY_MS = 2000;

/** A sample pin's ID: never a server ID (those are UUIDs), so nothing mistakes one for feedback. */
export const SAMPLE_ID = 'sample:';
export const isSampleId = (id: string | null | undefined): boolean => typeof id === 'string' && id.startsWith(SAMPLE_ID);
/** Which sample (1 to 3) an ID is, or 0. */
export const sampleOf = (id: string | null | undefined): 0 | 1 | 2 | 3 => {
  const n = isSampleId(id) ? Number((id as string).slice(SAMPLE_ID.length)) : 0;
  return n === 1 || n === 2 || n === 3 ? n : 0;
};

/**
 * Whether this pin mode shows the samples, and the names the team's replies are signed with: only
 * when the config's `sandboxSamples` is `true` and the key is a sandbox key (`pk_test_`); never
 * with a live key, whatever the config says. Null: no samples. `app` is the app's own name (sample
 * 3's reply, with the Team tag), `team` is "{app} team" (the sample reply on your feedback).
 */
export function sandboxOf(config: Pick<SdkConfig, 'enabled' | 'sandboxSamples' | 'appName'>, projectKey: unknown): { team: string; app: string } | null {
  if (config.enabled !== true || config.sandboxSamples !== true) return null;
  if (typeof projectKey !== 'string' || !projectKey.startsWith('pk_test_')) return null;
  const name = teamLabel(typeof config.appName === 'string' ? config.appName : null);
  return { team: SAMPLES_TEXT.team(name), app: name ?? THREAD_TEXT.team };
}

/**
 * Where the three samples sit, as fractions of the window (as on the preview's sample screen):
 * fixed to the window (no anchor), clear of the bar at the bottom.
 */
const SPOTS = [
  { x: 0.559, y: 0.2232 },
  { x: 0.18, y: 0.4357 },
  { x: 0.559, y: 0.6876 },
] as const;

/** The three sample pins, numbered 1 to 3. */
export function samplePins(): Pin[] {
  return SPOTS.map((s, i) => ({
    id: `${SAMPLE_ID}${i + 1}`,
    number: i + 1,
    x: s.x,
    y: s.y,
    statusId: null,
    type: null,
    version: null,
    upvotes: i === 1 ? 12 : 0,
    replies: i === 2 ? 1 : 0,
    mine: false,
    upvoted: false,
    preview: SAMPLES[i]?.text ?? '',
    anchor: null,
    createdAt: null,
    teamReplies: i === 2 ? 1 : 0,
    viewport: null,
    editedAt: null,
    reactions: i === 0 ? [{ emoji: '🔥', count: 3, reacted: false }] : [],
  }));
}

/** A sample's message: its author's initial and name, when, and its words. */
export interface SampleMessage {
  initial: string;
  name: string;
  when: string;
  text: string;
}

/** The samples' words, as the preview writes them. */
export const SAMPLES: readonly SampleMessage[] = [
  { initial: 'M', name: 'Maya L.', when: '2 days ago', text: 'Love this app!' },
  { initial: 'C', name: 'Chris D.', when: '5 days ago', text: 'Could this screen have dark mode?' },
  { initial: 'P', name: 'Priya S.', when: '1 week ago', text: 'Where do I change my username?' },
];

/** A sample's box (or your feedback's): the parts the lead needs. */
export interface SampleHandle {
  el: HTMLElement;
  close(): void;
  focus(): void;
  /** Places it again beside its pin (a scroll, a resize): the card, and your feedback's callout under it. */
  place(): void;
}

export interface YoursHandle extends SampleHandle {
  /** The 🔥 lands (with its small bounce, unless reduced motion). */
  fire(): void;
  /** The team's sample reply and the callout show. */
  reply(): void;
  /** The reactions they gave themselves on their report (the lead's, sent as in a real thread). */
  setMine(list: readonly Reaction[]): void;
}

/** What a box (split/samples.ts) is opened with by the lead. */
export interface BoxOptions {
  layer: HTMLElement;
  phone: boolean;
  /**
   * Places the box beside its pin (called again as it grows or the page moves), leaving `reserve`
   * px free under it (your feedback's callout).
   */
  place: (box: HTMLElement, reserve: number) => void;
  onClose: () => void;
}

/**
 * Places a sample's box (or yours) beside its pin at `pt` (window coordinates): to its right, else
 * its left; on a phone, across the window below the pin (above it when there's no room below), as
 * the frames draw it. `bottom` is the lowest the box may reach (the window's foot, less what must
 * stay in view under it: your feedback's callout, and on a phone the label above the bar).
 */
export function placeNear(box: HTMLElement, pt: { x: number; y: number } | null, phone: boolean, vw: number, bottom: number): void {
  const w = box.offsetWidth || 352;
  const ht = box.offsetHeight || 200;
  const clampN = (n: number, lo: number, hi: number): number => Math.min(Math.max(n, lo), Math.max(lo, hi));
  if (!pt) {
    box.style.left = `${Math.max(8, Math.round((vw - w) / 2))}px`;
    box.style.top = `${clampN(Math.round((bottom - ht) / 2), 8, bottom - ht)}px`;
    return;
  }
  if (phone) {
    box.style.left = `${clampN(Math.round((vw - w) / 2), 8, vw - w - 8)}px`;
    const below = pt.y + 20;
    const top = below + ht <= bottom ? below : pt.y - 20 - ht;
    box.style.top = `${clampN(top, 8, bottom - ht)}px`;
    return;
  }
  let left = pt.x + 26;
  if (left + w > vw - 8) left = pt.x - 26 - w;
  box.style.left = `${clampN(left, 8, vw - w - 8)}px`;
  box.style.top = `${clampN(pt.y - 24, 8, bottom - ht)}px`;
}

/** The label above the bar: "Samples · sandbox key only". Decorative (the pins say Sample). */
export function samplesLabel(): HTMLElement {
  return h('div', { class: 'pv-sm-label', 'data-pintiv': 'samples-label' }, SAMPLES_TEXT.label);
}

/**
 * The samples' CSS (with THREAD_CSS and PINS_CSS), as the approved frames draw them: the Sample tag
 * beside a pin, the label above the bar (above the tip, on the bar's side; centred on a phone, and
 * up with the tip when "↓ n below" shows), the cards (352 px, radius 16), the Sample chips, the
 * samples' avatars, the 🔥 chips and the ☺, the callout pill under your feedback's card and the
 * 🔥's landing. Light as drawn; the dark theme keeps pintiv's own dark surfaces.
 */
export const SAMPLES_CSS = `
.pv-pn-tag{position:absolute;left:calc(100% + 4px);top:50%;transform:translateY(-50%);height:20px;box-sizing:border-box;padding:2px 7px;border-radius:999px;background:#fff;border:1px solid #e4e7ef;color:#5a6079;font-size:10.5px;line-height:14px;font-weight:500;white-space:nowrap;pointer-events:none}
.pv-pn[data-sample]{overflow:visible}
.pv-sm-label{position:fixed;right:var(--pv-tb-right,206px);bottom:calc(var(--pv-tb-top,88px) + 40px);display:flex;align-items:center;height:26px;box-sizing:border-box;padding:4px 10px;border-radius:999px;background:#fff7e6;border:1px solid #f2d28b;color:#6b4500;font-size:11.5px;line-height:16px;font-weight:600;white-space:nowrap;pointer-events:none;z-index:4}
.pv-tools-left~.pv-sm-label{right:auto;left:var(--pv-tb-left,206px)}
.pv-layer.pv-tools-high .pv-sm-label{top:calc(var(--pv-tb-below) + 40px);bottom:auto!important}
.pv-tools-phone~.pv-sm-label{right:0;left:0;margin:0 auto;width:max-content}
.pv-layer:has(.pv-mk-b:not([hidden])) .pv-tools-phone~.pv-sm-label{bottom:calc(var(--pv-tb-top,88px) + 83px)}
.pv-layer:has(.pv-dock:not([hidden]),.pv-sheet) .pv-tools-phone~.pv-sm-label{display:none}
.pv-th.pv-sm{width:352px;max-width:calc(100vw - 16px);border:1px solid #e4e7ef;border-radius:16px}
.pv-sm .pv-th-top{padding:9px 14px;gap:6px;border-bottom-color:#eceef4}
.pv-sm .pv-th-msg{padding:12px 14px;gap:6px}
.pv-sm .pv-th-replies .pv-th-msg{border-top:1px solid #eceef4}
.pv-sm .pv-th-msg:hover{background:none}
.pv-sm .pv-th-who{gap:7px}
.pv-sm .pv-th-age{font-size:12px;line-height:16px;color:#8a90a6}
.pv-sm .pv-th-bd{padding-left:0;gap:6px}
.pv-sm .pv-th-body{font-size:14px;line-height:20px}
.pv-sm .pv-th-scroll{padding-bottom:0}
.pv-sm-chip{display:inline-flex;align-items:center;height:22px;box-sizing:border-box;padding:2px 8px;border-radius:999px;background:#f6f7fb;border:1px solid #e4e7ef;color:#5a6079;font-size:11.5px;line-height:16px;font-weight:500;white-space:nowrap}
.pv-sm .pv-th-top>.pv-sm-chip{margin-right:auto}
.pv-sm-av1{background:#fde7d8;color:#9a4a12}.pv-sm-av2{background:#e0f2fe;color:#075985}.pv-sm-av3{background:#fce7f3;color:#9d174d}
.pv-sm-chips{display:contents}
.pv-sm .pv-th-re{height:24px;padding:0 8px;border-radius:10px;border:1px solid var(--pv-blue);background:var(--pv-tile);color:var(--pv-link);font-size:12px;line-height:15.6px}
.pv-sm .pv-th-re[aria-pressed=true]{background:var(--pv-blue);color:var(--pv-on,#fff)}
.pv-sm .pv-th-add{width:26px;height:20px;border-radius:10px;background:#f6f7fb;color:#5a6079}
.pv-sm .pv-th-add svg{width:14px;height:14px}
.pv-sm-callout{position:fixed;z-index:5;margin:0;box-sizing:border-box;padding:10px 14px;border-radius:12px;background:#eeebff;color:#1c00d6;font-size:14px;line-height:20px;font-weight:600;white-space:nowrap;pointer-events:none;box-shadow:0 4px 12px rgba(5,8,56,.08)}
.pv-sm-callout[hidden]{display:none}
.pv-sm-land{animation:pv-land .42s cubic-bezier(.2,1.4,.4,1)}
@keyframes pv-land{from{transform:scale(.4);opacity:0}to{transform:scale(1);opacity:1}}
@media (prefers-color-scheme:dark){.pv-th.pv-sm{border-color:var(--pv-line)}.pv-sm .pv-th-top,.pv-sm .pv-th-replies .pv-th-msg{border-color:var(--pv-line)}.pv-sm-chip,.pv-sm .pv-th-add{background:var(--pv-soft);border-color:var(--pv-line);color:var(--pv-muted)}.pv-sm .pv-th-age{color:var(--pv-muted)}}
`;
