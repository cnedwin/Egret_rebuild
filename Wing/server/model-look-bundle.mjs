// SPDX-License-Identifier: Apache-2.0
/**
 * The module an agent has the preview bench look at (`model-look.mjs`), bundled as Wing bundles a game
 * (`playable-bundle.mjs`): the game's own modules by their relative paths, '@egret/3d' from the engine the game is
 * pinned to, and nothing else. What is wrong with it is told as the agent needs it: the first error, with the file and
 * the line of the game's own module, whether the compiler found it or the page did.
 */
import fs from 'node:fs';
import { SourceMap } from 'node:module';
import path from 'node:path';
import { parse } from 'acorn';
import { build, transform } from 'esbuild';
import { MODEL_KIT_FILE } from './model-kit.mjs';
import { publicModule, resolveModule } from './project-modules.mjs';
import { isEngineSpecifier } from './ts-modular.mjs';

/** The address of the bench's page, which no name server knows: only the bench answers it, inside its own browser. */
export const BENCH_ORIGIN = 'https://look.invalid';
/** Where the page has the engine, the bundle, and the game's folder, whose `assets/` it may load. */
export const ENGINE_URL = '/engine/egret3d.mjs';
export const MODULE_URL = '/model.mjs';
export const GAME_URL = '/game/';

const RUNTIME = new Set(['@egret/wing/runtime', '/runtime/wing-sdk.mjs']);
const ENGINES = new Set(['/vendor/egret/egret2d.mjs', '/vendor/egret/egret3d.mjs']);
const PROJECT = 'wing-project';

/** The names an engine exports, by the engine's file: it is read again only when it is another file. */
const exportsOf = new Map();

/** The names a packed engine exports. They stand in one list at the end of the file, some megabytes long. */
export function engineNames(engineFile) {
  const { mtimeMs, size } = fs.statSync(engineFile);
  const known = exportsOf.get(engineFile);
  if (known?.mtimeMs === mtimeMs && known.size === size) return known.names;
  const code = fs.readFileSync(engineFile, 'utf8');
  // Find the first export statement, not the last occurrence of "export" in a name like exportGlb3D.
  // Only use the shortcut for a single list of identifiers. Other module shapes need the parser.
  const start = code.search(/\bexport\s*(?:[{*/]|(?:async|class|const|default|function|let|var)\b)/);
  const tail = start < 0 ? null : /^export\s*\{([\w$,\s]*)\}\s*;?\s*$/.exec(code.slice(start));
  const names = tail
    ? tail[1]
        .split(',')
        .map(item =>
          item
            .trim()
            .split(/\s+as\s+/)
            .at(-1)
        )
        .filter(Boolean)
    : parse(code, { ecmaVersion: 'latest', sourceType: 'module' }).body.flatMap(node =>
        node.type === 'ExportNamedDeclaration'
          ? [
              ...node.specifiers.map(({ exported }) => exported.name ?? exported.value),
              ...(node.declaration?.id ? [node.declaration.id.name] : []),
              ...(node.declaration?.declarations ?? []).map(({ id }) => id.name)
            ]
          : []
      );
  exportsOf.set(engineFile, { mtimeMs, size, names: names.filter(name => name !== 'default') });
  return exportsOf.get(engineFile).names;
}

function loaderOf(file) {
  const extension = path.extname(file).toLowerCase();
  return extension === '.ts' || extension === '.tsx' ? extension.slice(1) : 'js';
}

/** An error as the agent reads it: `src/models/knight.ts:12:5: message`, and the line it stands on. */
function told({ text, location }) {
  if (!location) return text;
  const file = String(location.file).replace(new RegExp(`^${PROJECT}:`), '');
  const line = String(location.lineText ?? '').trim();
  return `${file}:${location.line}:${location.column + 1}: ${text.replaceAll(`${PROJECT}:`, '').replaceAll('wing-engine:engine.mjs', '@egret/3d')}${
    line ? `\n    ${line.slice(0, 200)}` : ''
  }`;
}

/**
 * Bundles `model`, a module of the game in `dir`, for the bench's page. Resolves with `{ code, where }`, `where` telling
 * the place in the game's modules of a place in the bundle, or with `{ error }`, what the compiler said first.
 */
export async function bundleModel({ dir, model, engineFile }) {
  const names = engineNames(engineFile);
  let result;
  try {
    result = await build({
      absWorkingDir: dir,
      bundle: true,
      entryPoints: [model],
      outfile: 'model.mjs',
      format: 'esm',
      platform: 'browser',
      sourcemap: 'external',
      sourcesContent: false,
      legalComments: 'none',
      // The bench follows the page with a debugger of its own, and such a line would stop the page for good.
      drop: ['debugger'],
      logLevel: 'silent',
      tsconfigRaw: {},
      write: false,
      plugins: [
        {
          name: 'wing-model-look',
          setup({ onResolve, onLoad }) {
            onResolve({ filter: /.*/ }, ({ path: specifier, importer, namespace, kind }) => {
              if (kind === 'entry-point') return { path: model, namespace: PROJECT };
              if (namespace === 'wing-engine') return { path: specifier, external: true };
              if (isEngineSpecifier(specifier) || ENGINES.has(specifier))
                return { path: 'engine.mjs', namespace: 'wing-engine', sideEffects: false };
              if (RUNTIME.has(specifier)) return { path: 'runtime.js', namespace: 'wing-runtime' };
              const local = resolveModule(dir, importer, specifier);
              if (local) return { path: local.file, namespace: PROJECT, suffix: local.suffix };
              return {
                errors: [
                  {
                    text: /^\.\.?\//.test(specifier)
                      ? `There is no module ${JSON.stringify(specifier)} beside ${importer}`
                      : `A game's module cannot import ${JSON.stringify(specifier)}: only its own modules, by relative path, and "@egret/3d"`
                  }
                ]
              };
            });
            onLoad({ filter: /.*/, namespace: PROJECT }, async ({ path: file }) => {
              const found = publicModule(dir, file);
              if (!found) return { errors: [{ text: `There is no module ${file}` }] };
              const source = fs.readFileSync(found, 'utf8');
              const contents = file === MODEL_KIT_FILE ? withCause(source) : source;
              const loader = loaderOf(file);
              if (!contents.includes('import.meta')) return { contents, loader };
              // A module finds its pictures from its own address, which the bundle does not have.
              try {
                const { code } = await transform(contents, {
                  loader,
                  sourcefile: `${PROJECT}:${file}`,
                  sourcemap: 'inline',
                  tsconfigRaw: {},
                  define: { 'import.meta.url': JSON.stringify(`${BENCH_ORIGIN}${GAME_URL}${file}`) }
                });
                return { contents: code, loader: 'js' };
              } catch (error) {
                return { errors: error.errors ?? [{ text: String(error.message) }] };
              }
            });
            // The engine's own names, so that a name it does not have is an error with a line, not a surprise later.
            onLoad({ filter: /.*/, namespace: 'wing-engine' }, () => ({
              contents: `import * as engine from ${JSON.stringify(ENGINE_URL)};\nexport default engine;\nexport { ${names
                .map(name => JSON.stringify(name))
                .join(', ')} } from ${JSON.stringify(ENGINE_URL)};\n`,
              loader: 'js'
            }));
            // Starting a game is what the runtime is for; the bench has no game to start.
            onLoad({ filter: /.*/, namespace: 'wing-runtime' }, () => ({
              contents:
                'module.exports = new Proxy({}, { get: (_, name) => () => { throw new Error(String(name) + "() belongs to a running game, and the bench has none: name the module that makes the model, not the one that starts the game."); } });\n',
              loader: 'js'
            }));
          }
        }
      ]
    });
  } catch (error) {
    const first = error.errors?.[0];
    return { error: first ? told(first) : String(error.message ?? error) };
  }
  const code = result.outputFiles.find(file => file.path.endsWith('.mjs')).text;
  const map = new SourceMap(JSON.parse(result.outputFiles.find(file => file.path.endsWith('.map')).text));
  return { code, where: placeIn(dir, map) };
}

/**
 * The modeling kit, with the error of a model's own code kept behind the one the kit throws for it. The kits games have
 * until now say only its message, and the place told would be a line of the kit. No line is moved.
 */
const withCause = kit =>
  kit.replace(/(could not be built: \$\{[^\n]*\}`)\);/, (_, message) => `${message}, { cause: error });`);

/** Tells the place in the game's modules, `{ file, line, column, text }`, of a line and column of the bundle; null for none. */
function placeIn(dir, map) {
  return (line, column) => {
    const entry = map.findEntry(line - 1, Math.max(0, column - 1));
    const source = String(entry?.originalSource ?? '');
    const at = source.indexOf(`${PROJECT}:`);
    if (at < 0) return null;
    const file = source.slice(at + PROJECT.length + 1);
    let text = '';
    try {
      text = fs.readFileSync(publicModule(dir, file), 'utf8').split(/\r?\n/)[entry.originalLine]?.trim() ?? '';
    } catch {}
    return { file, line: entry.originalLine + 1, column: entry.originalColumn + 1, text };
  };
}

/**
 * An error of the page as the agent reads it: its message with the places in the game's own modules it passed through,
 * the nearest first. `stacks` are those of the error and of the ones behind it, the first cause first. The engine's and
 * the bench's own lines are left out, and those of Wing's modeling kit unless there is no other: the agent did not
 * write it, and what it must change is the line that called it.
 */
export function tellError({ message, stacks = [] }, where) {
  const all = stacks.map(stack => placesIn(stack, where));
  const own = all.map(places => places.filter(({ file }) => file !== MODEL_KIT_FILE));
  const places = own.find(some => some.length) ?? all.find(some => some.length) ?? [];
  const said = String(message ?? 'It failed without a word.').slice(0, 600);
  const [first, ...callers] = places;
  if (!first) return said;
  return [
    `${first.file}:${first.line}:${first.column}: ${said}`,
    ...(first.text ? [`    ${first.text.slice(0, 200)}`] : []),
    ...(callers.length ? [`    called from ${callers.map(place => `${place.file}:${place.line}`).join(', ')}`] : [])
  ].join('\n');
}

/**
 * Where the game's modules spend most of their time, `{ file, line, share }`: the innermost of their functions that has
 * half of the samples of a V8 `profile` or more, taken in it or in what it calls. Null when there are none.
 */
export function mostlyIn({ nodes }, where) {
  const callers = new Map(nodes.flatMap(node => (node.children ?? []).map(id => [id, node])));
  const places = new Map();
  const placeOf = ({ url, lineNumber, columnNumber }) => {
    if (!url.endsWith(MODULE_URL)) return null;
    const key = `${lineNumber}:${columnNumber}`;
    if (!places.has(key)) places.set(key, where(lineNumber + 1, columnNumber + 1));
    return places.get(key);
  };
  const spent = new Map();
  let all = 0;
  for (const node of nodes) {
    if (!node.hitCount) continue;
    const open = new Set();
    for (let at = node; at; at = callers.get(at.id)) open.add(placeOf(at.callFrame));
    open.delete(null);
    if (open.size) all += node.hitCount;
    for (const place of open) spent.set(place, (spent.get(place) ?? 0) + node.hitCount);
  }
  const [most] = [...spent].filter(([, hits]) => hits >= all / 2).sort(([, a], [, b]) => a - b);
  return most ? { file: most[0].file, line: most[0].line, share: most[1] / all } : null;
}

/** The places in the game's modules a stack of the page names, the nearest first and each line once. */
function placesIn(stack, where) {
  const places = [];
  const frame = new RegExp(
    `${BENCH_ORIGIN.replaceAll('.', '\\.')}${MODULE_URL.replaceAll('.', '\\.')}[^\\s:)]*:(\\d+):(\\d+)`,
    'g'
  );
  for (const [, line, column] of String(stack).matchAll(frame)) {
    const place = where(Number(line), Number(column));
    if (place && !places.some(other => other.file === place.file && other.line === place.line)) places.push(place);
    if (places.length === 6) break;
  }
  return places;
}
