// The UI's parts that most opens never use, each its own chunk, loaded the first time it's needed:
// src/ui/split/<name>.ts, the script tag's pintiv-<name>.js and the npm
// package's ui-<name>.js (the build lists them, with a size budget each). The same pattern as
// the emoji picker's chunk (emoji/load.ts): a dynamic import from beside the UI's own file
// (pintiv-ui.js, or the npm package's ui-ui.js), so the script tag finds them in its own folder and
// the npm package's bundler sees them.
//
// A chunk imports nothing at run time: the UI hands it what it shares with the rest (its kit, in the
// chunk's <name>-split.ts beside this file, with its loader) once it's loaded, so the build makes no
// shared chunk and nothing more loads on open. A chunk that fails to load (offline, blocked)
// resolves to null and is forgotten, so the next use tries again; the caller says so the way a
// failed request is said, never a broken screen. Nothing here throws.
//
// A chunk's own CSS (the rules only its elements use) comes with it: its `CSS`, handed to the UI's
// sheets once it's loaded, before its loader resolves. The on-open CSS holds a mark, /*@<name>*/
// (the chunk's name), where each run of those rules was, and the chunk's CSS has the same marks,
// each followed by its run, in the same order: fillSplitCss() puts each run back at its mark. With
// the chunk in, the UI's stylesheet is the very text it was before the split (the same rules in the
// same order, so the same cascade); until then, those rules are left out.

/** How long a chunk may take to load before it counts as failed. */
export const SPLIT_TIMEOUT_MS = 20_000;

/** A chunk's module: `use` wires its kit in before anything else is called. */
export interface SplitModule<K> {
  use(kit: K): void;
  /** Its own CSS, with its marks (fillSplitCss), if it has any. */
  readonly CSS?: string;
}

/** Takes each chunk's own CSS as it loads (index.ts: into the UI's sheets). */
let onCss: ((css: string) => void) | null = null;

/** Has `f` take each chunk's own CSS once the chunk has loaded, before its loader resolves. */
export function onSplitCss(f: (css: string) => void): void {
  onCss = f;
}

// A chunk's mark: /*@<name>*/.
const MARK = /\/\*@([a-z-]+)\*\//g;

/**
 * `css` with each chunk's mark filled from `chunks` (the loaded chunks' CSS: the run after a
 * chunk's nth mark goes at the nth mark with its name), and every other mark dropped.
 */
export function fillSplitCss(css: string, chunks: readonly string[]): string {
  const runs = new Map<string, string[]>();
  for (const c of chunks) {
    const name = /^\/\*@([a-z-]+)\*\//.exec(c)?.[1];
    if (name) runs.set(name, c.split(`/*@${name}*/`).slice(1));
  }
  const at = new Map<string, number>();
  return css.replace(MARK, (_, name: string) => {
    const i = at.get(name) ?? 0;
    at.set(name, i + 1);
    return runs.get(name)?.[i] ?? '';
  });
}

/** A chunk's loader: loads it once and hands it `kit`; a failure is forgotten (the next call tries again). Never rejects. */
export function splitLoader<K, M extends SplitModule<K>>(load: () => Promise<M>, kit: K, timeoutMs = SPLIT_TIMEOUT_MS): () => Promise<M | null> {
  let loading: Promise<M | null> | null = null;
  return () => {
    if (!loading) {
      let p: Promise<M>;
      try {
        // A request that hangs (a captive portal, a stalled connection) counts as failed after
        // timeoutMs, so the feature says so and the next use tries again.
        p = Promise.race([
          load(),
          new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error('timeout')), timeoutMs);
          }),
        ]);
      } catch {
        return Promise.resolve(null);
      }
      loading = p.then(
        (m) => {
          try {
            m.use(kit);
          } catch {
            loading = null;
            return null;
          }
          // Its CSS (once per load): a failure leaves those rules out, and the chunk still works.
          try {
            if (typeof m.CSS === 'string') onCss?.(m.CSS);
          } catch {
            /* the sheets stay as they were */
          }
          return m;
        },
        () => {
          loading = null;
          return null;
        },
      );
    }
    return loading;
  };
}

/** The note when a split chunk couldn't load (one with its own failure text uses that instead). */
export const SPLIT_TEXT = {
  failed: "Couldn't load this. Try again.",
} as const;
