// Builds the npm package `@pintiv/web` into dist/ of the package's folder:
//   dist/esm/     ESM, split: index.js loads ui-ui.js on the first open (ui-stuck.js and ui-live.js when the
//                 config turns them on), and ui-ui.js loads ui-picker.js (the emoji picker and its data) when a
//                 picker first opens and its split chunks (ui-<name>.js) the first time each part is used;
//                 index.js shares no chunk with them (buildEsm)
//   dist/types/   its type declarations (tsc -p tsconfig.types.json)
// and checks THIRD_PARTY_NOTICES: the notices of every package bundled into dist/esm.
//
//   node build.ts      (npm run build, from the package's folder; Node 22.18 or later)
//
// The same code builds the package everywhere it's built, so a build from a source tree is byte
// for byte the one checked before a release. It writes nothing outside dist/.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type BuildOptions, type Metafile } from 'esbuild';

/** The browsers the build targets (the README names them). */
export const TARGET = ['chrome120', 'edge120', 'firefox121', 'safari16.4'];

/** The esbuild options every build shares, with the version baked in from package.json. */
export function commonOptions(root: string): BuildOptions {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
  return {
    bundle: true,
    minify: true,
    target: TARGET,
    // Any legal comment in a bundled package goes to <file>.LEGAL.txt beside it; the notices for the
    // packages' license files are written there too (thirdPartyNotices below).
    legalComments: 'linked',
    charset: 'utf8',
    define: { __PINTIV_VERSION__: JSON.stringify(pkg.version) },
    logLevel: 'warning',
  };
}

/** The package a bundled input file comes from: its folder under the last node_modules, or null. */
function packageDir(input: string): string | null {
  const parts = input.split('/');
  const at = parts.lastIndexOf('node_modules');
  if (at < 0 || !parts[at + 1]) return null;
  const n = parts[at + 1]?.startsWith('@') ? 3 : 2;
  return parts.slice(0, at + n).join('/');
}

/**
 * Third-party data kept in the source tree rather than installed (generated from a package by a
 * script): the source file, which opens with a legal comment `/*! <name> <version> (<license>)`,
 * a blank line, then the license's text.
 */
export const VENDORED: readonly { source: string; name: string; version: string; license: string }[] = [
  // The emoji picker's data.
  { source: 'src/ui/emoji/data.ts', name: 'emojibase-data', version: '18.0.0', license: 'MIT' },
];

/** The license text in a vendored file's legal comment (VENDORED), or null when it has none. */
export function vendoredLicense(source: string, v: (typeof VENDORED)[number]): string | null {
  const head = `/*! ${v.name} ${v.version} (${v.license})\n\n`;
  const at = source.indexOf(head);
  const end = at < 0 ? -1 : source.indexOf('\n*/', at);
  return end < 0 ? null : source.slice(at + head.length, end).trim();
}

/**
 * The third-party notices for a build, from its inputs: each bundled package's name, version,
 * license and license file, as MIT and the like require them to travel with the code, and the
 * same for each vendored file bundled (VENDORED).
 */
export function thirdPartyNotices(what: string, inputs: readonly string[], cwd = process.cwd()): string {
  const dirs = [...new Set(inputs.map(packageDir).filter((d): d is string => d !== null))];
  const found: { name: string; part: string }[] = dirs.map((d) => {
    const abs = join(cwd, d);
    const pkgJson = JSON.parse(readFileSync(join(abs, 'package.json'), 'utf8')) as { name: string; version: string; license?: string };
    const file = readdirSync(abs).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
    const text = file ? readFileSync(join(abs, file), 'utf8').trim() : `License: ${pkgJson.license ?? 'unknown'}`;
    return { name: pkgJson.name, part: `${pkgJson.name} ${pkgJson.version} (${pkgJson.license ?? 'see below'})\n\n${text}\n` };
  });
  for (const v of VENDORED) {
    const file = inputs.map((i) => resolve(cwd, i)).find((f) => f.replaceAll('\\', '/').endsWith(`/${v.source}`));
    if (!file) continue;
    const text = vendoredLicense(readFileSync(file, 'utf8'), v);
    if (!text) throw new Error(`${v.source} has no license comment for ${v.name}`);
    found.push({ name: v.name, part: `${v.name} ${v.version} (${v.license})\n\n${text}\n` });
  }
  if (found.length === 0) return `${what} bundles no third-party code.\n`;
  found.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return `${what} includes the following third-party software.\n\n${found.map((f) => f.part).join('\n---\n\n')}`;
}

export interface NpmBuild {
  metafile: Metafile;
  /** THIRD_PARTY_NOTICES as this build needs it. */
  notices: string;
}

/**
 * The parts the page-load entry (index.js) imports on demand: the UI (ui-ui.js), Where people get
 * stuck (ui-stuck.js) and the change signal (ui-live.js), each built on its own, as the script tag's
 * files are.
 */
const LAZY = { 'ui-ui': 'src/ui/index.ts', 'ui-stuck': 'src/stuck/index.ts', 'ui-live': 'src/live/index.ts' } as const;

/**
 * The ESM build into <outDir> (emptied first): index.js on its own, with each lazy part's import
 * kept as an import of its file; then the UI (ui-ui.js, with its chunks: the emoji picker's,
 * ui-picker.js, and the split ones, ui-<name>.js), Where people get stuck and the change signal,
 * each on its own. No chunk is shared between the page-load part and the rest, so what loads with
 * the page is index.js alone (the few small modules both use are in each), and the lazy parts
 * import nothing from it.
 */
export async function buildEsm(root: string, outDir = join(root, 'dist/esm')): Promise<NpmBuild> {
  rmSync(outDir, { recursive: true, force: true });
  const common: BuildOptions = {
    ...commonOptions(root),
    outdir: outDir,
    format: 'esm',
    metafile: true,
    banner: { js: '/*! @pintiv/web, Apache-2.0. Third-party notices: THIRD_PARTY_NOTICES */' },
  };
  const lazyFiles = new Map(Object.entries(LAZY).map(([name, source]) => [resolve(root, source), `./${name}.js`]));
  const core = await build({
    ...common,
    entryPoints: [join(root, 'src/index.ts')],
    plugins: [
      {
        name: 'pintiv-lazy-parts',
        setup(b) {
          // index.ts's import('./ui/index.ts') and the like: kept, as an import of the part's file.
          b.onResolve({ filter: /^\.\/(ui|stuck|live)\/index\.ts$/ }, (args) => {
            const file = lazyFiles.get(resolve(args.resolveDir, args.path));
            return file ? { path: file, external: true } : undefined;
          });
        },
      },
    ],
  });
  const ui = await build({
    ...common,
    entryPoints: { 'ui-ui': join(root, LAZY['ui-ui']) },
    entryNames: '[name]',
    splitting: true,
    // Named, not hashed: esbuild's [hash] also covers where the bundled packages were installed
    // (a pnpm workspace or a plain npm install), and the build must be the same bytes wherever it
    // runs. Two chunks with one name fail the build (checked below) rather than overwrite each other.
    chunkNames: 'ui-[name]',
  });
  const stuck = await build({ ...common, entryPoints: { 'ui-stuck': join(root, LAZY['ui-stuck']) }, entryNames: '[name]' });
  const live = await build({ ...common, entryPoints: { 'ui-live': join(root, LAZY['ui-live']) }, entryNames: '[name]' });
  const metafile: Metafile = { inputs: {}, outputs: {} };
  for (const r of [core, ui, stuck, live]) {
    if (!r.metafile) throw new Error('esbuild gave no metafile');
    Object.assign(metafile.inputs, r.metafile.inputs);
    for (const [file, out] of Object.entries(r.metafile.outputs)) {
      if (metafile.outputs[file]) throw new Error(`two parts of the npm build made ${file}`);
      metafile.outputs[file] = out;
    }
  }
  // The page-load entry imports none of the lazy parts statically, and they import nothing from it.
  for (const [file, out] of Object.entries(metafile.outputs)) {
    for (const imp of out.imports) {
      const fromCore = file.endsWith('/index.js') || file === 'index.js';
      if (imp.kind === 'import-statement' && (fromCore ? imp.external : /(^|\/)index\.js$/.test(imp.path))) {
        throw new Error(`${file} imports ${imp.path} statically`);
      }
    }
  }
  return { metafile, notices: thirdPartyNotices('@pintiv/web', Object.keys(metafile.inputs)) };
}

/** The type declarations into dist/types (emptied first). */
export function buildTypes(root: string): void {
  rmSync(join(root, 'dist/types'), { recursive: true, force: true });
  execFileSync(join(root, 'node_modules/.bin/tsc'), ['-p', join(root, 'tsconfig.types.json')], { stdio: 'inherit' });
}

async function main(): Promise<void> {
  const root = process.cwd();
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { name?: string; version?: string };
  if (pkg.name !== '@pintiv/web' || !existsSync(join(root, 'src/index.ts'))) {
    throw new Error('Run the build from the @pintiv/web package folder (npm run build).');
  }
  const { notices } = await buildEsm(root);
  buildTypes(root);
  // The notices the package ships must be the ones its bundle needs.
  const shipped = existsSync(join(root, 'THIRD_PARTY_NOTICES')) ? readFileSync(join(root, 'THIRD_PARTY_NOTICES'), 'utf8') : '';
  if (shipped !== notices) {
    throw new Error("THIRD_PARTY_NOTICES isn't the notices of the packages bundled into dist/esm: update it from this build.");
  }
  process.stdout.write(`@pintiv/web ${pkg.version ?? ''}: dist/esm and dist/types built.\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
