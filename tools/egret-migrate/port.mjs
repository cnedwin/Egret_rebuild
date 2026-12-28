// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MIGRATE_VERSION } from './compat/versions.mjs';
import {
  deliveredFiles,
  filesUnder,
  inputHashes,
  isFile,
  isFolder,
  isInside,
  isWithin,
  otherBuildSteps,
  readClassicProject
} from './classic-project.mjs';
import { compileClassicSources, loadClassicTypeScript } from './classic-sources.mjs';
import { discoverEngineBundle, discoverModulePath, engineInstallHint, missingForPort } from './doctor.mjs';
import { hash, json, refuse } from './inspect.mjs';

/**
 * Moves a classic Egret 5 web game to Egret 7 without editing it. The game, its page, its resources and the classic
 * modules it was written against stay as they are; Egret 7 draws what the stage shows in place of the classic renderer.
 */

const here = fileURLToPath(new URL('.', import.meta.url));
const rendererKey = 'js/egret7-classic.js',
  engineKey = 'js/egret7-engine.js';
const isWebEngine = key => /(?:^|\/)egret\.web(?:\.min)?(?:_\w+)?\.js(?:[?#]|$)/.test(key);
const litter = name => /^(?:\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(name);

const rendererFile = minify => (minify ? 'egret7-classic.min.js' : 'egret7-classic.js');

/** How the renderer script is built from `classic/`. The published package carries both forms. */
const rendererBuild = minify => ({
  entryPoints: [path.join(here, 'classic/entry.mjs')],
  absWorkingDir: here,
  bundle: true,
  write: false,
  format: 'iife',
  // Older browsers skip what they cannot parse and keep the classic renderer.
  target: 'es2018',
  legalComments: 'none',
  banner: { js: '// SPDX-License-Identifier: Apache-2.0\n// Egret 7 draws the stage of this classic Egret 5 project.' },
  minify
});

async function loadEsbuild(explicit, base) {
  const file = discoverModulePath(explicit, 'esbuild', 'EGRET_MIGRATE_ESBUILD', base);
  if (!file || !isFile(file)) return null;
  const loaded = await import(pathToFileURL(file).href);
  const esbuild = loaded.build ? loaded : loaded.default;
  return typeof esbuild?.build === 'function' ? esbuild : null;
}

/** The renderer as the installed package carries it, so that a port needs no bundler. */
export async function rendererFiles(esbuild) {
  const files = [];
  for (const minify of [false, true]) {
    const { outputFiles } = await esbuild.build(rendererBuild(minify));
    files.push({ key: 'classic/' + rendererFile(minify), bytes: outputFiles[0].contents });
  }
  return files;
}

/**
 * Makes a script smaller without raising the language level it needs: left to itself, esbuild writes `??`, `?.` and
 * `catch {` into ES5 scripts, which the browsers of a classic game may not know. `level` is what the script was compiled
 * for. A library that is newer keeps its own level: it gets shorter names and no other syntax.
 */
async function smaller(esbuild, text, level = 'es5') {
  let refusal;
  for (const options of [
    { minify: true, target: level.toLowerCase().replace('latest', 'esnext') },
    { minifyWhitespace: true, minifyIdentifiers: true, target: 'esnext' }
  ])
    try {
      return { text: (await esbuild.transform(text, { charset: 'utf8', logLevel: 'silent', ...options })).code };
    } catch (error) {
      refusal = (error.errors?.[0]?.text ?? error.message).split('\n')[0];
    }
  return { text, refusal };
}

async function rendererScript(esbuild, minify) {
  const built = path.join(here, 'classic', rendererFile(minify));
  if (isFile(built)) return fs.readFileSync(built, 'utf8');
  if (!esbuild) return null;
  const { outputFiles } = await esbuild.build(rendererBuild(minify));
  return outputFiles[0].text;
}

export function findCompiler(explicit, owner) {
  const seen = [];
  for (const base of explicit ? [process.cwd()] : [process.cwd(), owner]) {
    const file = discoverModulePath(explicit, 'typescript', 'EGRET_MIGRATE_TYPESCRIPT', base);
    if (!file || !isFile(file)) continue;
    const compiler = loadClassicTypeScript(file);
    if (compiler?.version.startsWith('5.')) return { compiler };
    seen.push(compiler?.version ?? 'an unknown package');
  }
  return { seen };
}

/** The compiler that reads the sources of a game, or an error of this `code` that says how to get one. */
export function compilerFor(explicit, owner, code) {
  const { compiler } = findCompiler(explicit, owner);
  if (!compiler)
    refuse(
      code,
      'The sources are read with TypeScript 5. Run `npm install --save-dev typescript@5.9.3`, or pass --typescript with an installed package.'
    );
  return compiler;
}

/** The scripts of the game that the last classic build listed, in manifest.json or in the page. */
const listedScripts = ({ manifest, page }) =>
  (manifest?.game ?? page?.scripts.map(({ src }) => src) ?? [])
    .map(key => key.replace(/^\.\//, '').replace(/[?#].*$/, ''))
    .filter(key => /^bin-debug\/.+\.js$/.test(key));

/** The scripts the classic compiler left in bin-debug, for a computer without TypeScript. */
function compiledBefore(project, seen) {
  const { owner, problems, notes } = project,
    game = listedScripts(project);
  const scripts = game
    .filter(key => isFile(path.join(owner, key)))
    .map(key => ({ key, source: null, text: fs.readFileSync(path.join(owner, key), 'utf8') }));
  if (!game.length || scripts.length < game.length) {
    problems.push({
      code: 'PORT_TYPESCRIPT',
      path: 'src',
      message:
        'The sources need the TypeScript 5 compiler. Run `npm install --save-dev typescript@5.9.3`, or pass --typescript with an installed package.' +
        (seen.length ? ` Found ${seen.join(', ')}, which cannot write these scripts.` : '')
    });
    return { scripts: [] };
  }
  notes.push({
    code: 'PORT_COMPILED_SCRIPTS',
    path: 'bin-debug',
    message:
      'No TypeScript 5 compiler was found, so the scripts of the last classic build are used. Sources edited since then are not in them.'
  });
  return { scripts, compiled: { sources: scripts.length, order: 'manifest' } };
}

function readScripts(project, { typescript, release, maps }) {
  const { compiler, seen = [] } = findCompiler(typescript, project.owner);
  if (!compiler) return compiledBefore(project, seen);
  const result = compileClassicSources({
    compiler,
    owner: project.owner,
    declarations: project.modules
      .filter(one => one.from)
      .map(one => one.from.replace(/(?:\.web)?(?:\.min)?\.js$/, '.d.ts'))
      .filter((file, index, all) => isFile(file) && all.indexOf(file) === index),
    loaded: [
      ...project.modules.flatMap(one => [one.from, one.min]).filter(Boolean),
      ...project.page.scripts.map(({ src }) => path.join(project.owner, src.replace(/[?#].*$/, '')))
    ],
    listed: listedScripts(project).map(key => key.slice('bin-debug/'.length, -'.js'.length)),
    release,
    maps
  });
  project.problems.push(...result.problems);
  project.notes.push(...result.notes);
  return result;
}

const under = (folder, ending = '') =>
  isFolder(folder) ? filesUnder(folder).filter(file => file.endsWith(ending)) : [];

const list = value => (Array.isArray(value) ? value : value ? [value] : []);

/**
 * The skins a theme file lists. `egret build` lists every skin again when the theme says so; a delivered build also
 * holds their text, so the page asks for one file instead of one for each skin.
 */
function themes(project, release) {
  const { owner, properties, notes } = project,
    key = file => path.relative(owner, file).split(path.sep).join('/');
  const named = list(properties.eui?.themes).map(name => path.join(owner, name));
  const files = named.length ? named : under(path.join(owner, 'resource'), '.thm.json');
  const written = [];
  for (const file of files) {
    if (!isFile(file)) continue;
    if (!isWithin(owner, file)) {
      notes.push({
        code: 'PORT_THEME',
        path: key(file),
        message: 'This theme lies outside the project, where no page finds it.'
      });
      continue;
    }
    let theme;
    try {
      theme = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    } catch (error) {
      notes.push({ code: 'PORT_THEME', path: key(file), message: error.message });
      continue;
    }
    const before = Array.isArray(theme.exmls) ? theme.exmls : [];
    if (before.some(item => typeof item !== 'string')) continue;
    let exmls = before.filter(name => isFile(path.join(owner, name)));
    if (theme.autoGenerateExmlsList) {
      const roots = list(properties.eui?.exmlRoot);
      const all = (roots.length ? roots : ['resource'])
        .flatMap(root => under(path.join(owner, root), '.exml'))
        .map(key);
      const fresh = all.filter(name => !exmls.includes(name));
      if (fresh.length || exmls.length !== before.length)
        notes.push({
          code: 'PORT_THEME_LIST',
          path: key(file),
          message: `The theme lists every skin itself: ${fresh.length} skins were added and ${before.length - exmls.length} that no longer exist were left out.`
        });
      exmls = [...exmls, ...fresh];
    } else exmls = before;
    const texts = release ? exmls.map(name => ({ name, file: path.join(owner, name) })) : [];
    if (texts.length && texts.every(one => isFile(one.file)))
      theme.exmls = texts.map(one => ({ path: one.name, content: fs.readFileSync(one.file, 'utf8') }));
    else if (exmls.length === before.length && exmls.every((name, index) => name === before[index])) continue;
    else theme.exmls = exmls;
    written.push({ key: key(file), text: JSON.stringify(theme, null, release ? undefined : 2) });
  }
  return written;
}

/** Places the renderer right after the classic browser module, and the game's scripts where the page listed them. */
function pageWithScripts({ html, scripts, engine }, modules, game) {
  const tag = key => `<script src="${key}"></script>`;
  const edits = [];
  if (game) {
    const old = scripts.filter(({ src }) => /^(?:\.\/)?bin-debug\//.test(src));
    old.forEach(({ at, end }, index) => {
      edits.push({ at, end, text: index === 0 ? game.map(tag).join('\n') : '' });
    });
    for (const { src, at, end } of scripts) {
      const module = modules.find(one => one.key === src.replace(/^\.\//, '').replace(/[?#].*$/, ''));
      if (module?.served && module.served !== module.key) edits.push({ at, end, text: tag(module.served) });
    }
  }
  const own = edits.find(edit => edit.at === engine.at);
  const renderer = '\n' + tag(rendererKey);
  if (own) own.text += renderer;
  else edits.push({ at: engine.end, end: engine.end, text: renderer });
  let text = html;
  for (const { at, end, text: next } of edits.sort((one, other) => other.at - one.at))
    text = text.slice(0, at) + next + text.slice(end);
  return text;
}

function manifestWithRenderer(manifest, initial, game) {
  const at = initial.findLastIndex(isWebEngine);
  return { ...manifest, initial: initial.toSpliced(at + 1, 0, rendererKey), game };
}

function readEngine(options, problems, base) {
  const engine = discoverEngineBundle(options.engine && path.resolve(options.engine), base);
  if (!engine) {
    problems.push({
      code: 'PORT_ENGINE',
      path: String(options.engine ?? '@egret/2d'),
      message: engineInstallHint(options.engine)
    });
    return null;
  }
  const text = fs.readFileSync(engine.path, 'utf8');
  const missing = missingForPort(text);
  if (!engine.version?.startsWith('7.') || missing.length)
    problems.push({
      code: 'PORT_ENGINE',
      path: engine.path,
      message: missing.length
        ? `This Egret 7 browser bundle lacks ${missing.join(', ')}. Use the egret2d.mjs of @egret/2d.`
        : 'Expected an Egret 7 browser bundle that names its version.'
    });
  return { ...engine, text };
}

const size = files => files.reduce((sum, file) => sum + fs.statSync(file).size, 0);

export async function portProject(options) {
  const release = options.release === true,
    out = path.resolve(options.out),
    project = readClassicProject(options.source, {
      classicModules: options.classicModules,
      page: options.page,
      release
    }),
    { owner, problems, notes } = project;
  if (fs.existsSync(out))
    problems.push({
      code: 'PORT_OUTPUT',
      path: String(options.out),
      message: 'The output folder exists. Name a new one.'
    });
  else if (owner && isFolder(owner) && isInside(owner, out))
    problems.push({ code: 'PORT_OUTPUT', path: String(options.out), message: 'Write the output outside the project.' });
  const engine = readEngine(options, problems, owner ?? process.cwd());
  const esbuild = await loadEsbuild(options.esbuild, process.cwd());
  const renderer = await rendererScript(esbuild, release);
  if (renderer === null)
    problems.push({
      code: 'PORT_ESBUILD',
      path: 'classic',
      message: 'Building the renderer from a source checkout needs esbuild. Install it or pass --esbuild.'
    });
  const game = project.kind === 'project' && project.page ? readScripts(project, { ...options, release }) : null;
  if (game?.scripts) options.onScripts?.(game.scripts);
  if (problems.length)
    refuse(
      'PORT_REFUSED',
      `${problems.length === 1 ? 'One thing stops this port. Settle it' : `${problems.length} things stop this port. Settle all of them`}, then run it again.`,
      {
        problems,
        notes
      }
    );

  fs.mkdirSync(path.dirname(out), { recursive: true });
  const stage = fs.mkdtempSync(out + '.'),
    web = path.join(stage, 'web');
  const place = key => {
    const file = path.join(web, ...key.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    return file;
  };
  const write = (key, text) => fs.writeFileSync(place(key), text);
  const copyFile = (from, to) => {
    fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE);
    // Some version control systems hand files out read-only, and a copy of one is read-only too.
    const { mode } = fs.statSync(to);
    if (!(mode & 0o200)) fs.chmodSync(to, (mode & 0o777) | 0o200);
  };
  const left = new Map(),
    leave = (file, reason) => left.set(path.relative(owner, file).split(path.sep).join('/'), reason);
  /**
   * Copies a file or a folder of the project. A link is followed and never copied itself: the port writes some of these
   * files again, which must not reach the project.
   */
  const copy = (from, key) => {
    if (isFile(from)) copyFile(from, place(key));
    else if (!isFolder(from)) leave(from, 'leads to no file');
    else
      for (const file of filesUnder(from, leave))
        if (!litter(path.basename(file)))
          copyFile(file, place([key, ...path.relative(from, file).split(path.sep)].join('/')));
  };
  /** Writes a script of a release: smaller, when a bundler is at hand and reads it. */
  async function writeSmaller(key, text, level) {
    const { text: small, refusal } = esbuild ? await smaller(esbuild, text, level) : { text };
    write(key, small);
    if (refusal)
      notes.push({
        code: 'PORT_NOT_MINIFIED',
        path: key,
        message: `esbuild cannot make this script smaller, so it is delivered as it is: ${refusal}`
      });
  }
  try {
    fs.mkdirSync(web);
    let kept = [],
      scripts = [],
      others = { left: [], missing: [], copies: [] };
    if (project.kind === 'published') {
      copy(owner, '.');
      const { initial = [], game: listed = [] } = project.manifest ?? {};
      if (project.page.kind === 'scripts') write('index.html', pageWithScripts(project.page));
      else write('manifest.json', json(manifestWithRenderer(project.manifest, initial, listed)));
      kept = initial.map(key => ({ module: null, key }));
      scripts = listed;
    } else {
      const taken = new Set([rendererKey, engineKey, 'js/main.min.js']);
      for (const module of project.modules) {
        if (!module.from) {
          module.served = module.key;
          continue;
        }
        if (!release) {
          module.served = module.key;
          copy(module.from, module.key);
          continue;
        }
        const name = path.basename(module.from).replace(/(?:\.min)?\.js$/, '');
        for (let n = 1; !module.served || taken.has(module.served); n++)
          module.served = `js/${name}${n > 1 ? '-' + n : ''}.min.js`;
        taken.add(module.served);
        if (module.min || module.from.endsWith('.min.js')) copy(module.min ?? module.from, module.served);
        else await writeSmaller(module.served, fs.readFileSync(module.from, 'utf8'));
      }
      if (release) {
        const text = game.scripts.map(script => script.text).join('\n;\n');
        await writeSmaller('js/main.min.js', text, game.compiled.target);
        scripts = ['js/main.min.js'];
        if (!esbuild)
          notes.push({
            code: 'PORT_NOT_MINIFIED',
            path: 'js/main.min.js',
            message: 'Install esbuild to make the scripts of a release smaller.'
          });
      } else {
        for (const script of game.scripts) write(script.key, script.text);
        scripts = game.scripts.map(script => script.key);
      }
      others = deliveredFiles(project, [
        ...game.scripts.map(script => script.text),
        ...project.modules
          .filter(one => one.from && one.module !== 'egret')
          .map(one => fs.readFileSync(one.from, 'utf8'))
      ]);
      for (const one of others.copies) copy(one.from, one.key);
      for (const theme of themes(project, release)) write(theme.key, theme.text);
      const served = project.modules.map(module => module.served);
      if (project.page.kind === 'scripts') write('index.html', pageWithScripts(project.page, project.modules, scripts));
      else {
        write('index.html', project.page.html);
        write('manifest.json', json(manifestWithRenderer(project.manifest, served, scripts)));
      }
      kept = project.modules.map(({ module, served: key }) => ({ module, key }));
      if (others.left.length)
        notes.push({
          code: 'PORT_FILES_LEFT',
          path: '.',
          message: `Nothing names these entries of the project folder, so they were not copied: ${others.left.join(', ')}.`
        });
      for (const key of others.missing)
        notes.push({
          code: 'PORT_PAGE_FILE',
          path: key,
          message: 'The page names this file, which the project does not hold.'
        });
      const steps = otherBuildSteps(owner);
      if (steps.length)
        notes.push({
          code: 'PORT_BUILD_STEPS',
          path: 'scripts/config.ts',
          message: `The classic build also runs ${steps.join(', ')}, which a port does not. If the game needs what they write, run that build first or add the files to the project.`
        });
    }
    if (left.size) {
      const told = [...left].slice(0, 20).map(([key, reason]) => `${key} ${reason}`);
      if (left.size > told.length) told.push(`and ${left.size - told.length} more`);
      notes.push({
        code: 'PORT_LINKS_LEFT',
        path: [...left.keys()][0],
        message: `These links were not copied: ${told.join('; ')}. If the game needs one, restore what it leads to.`
      });
    }
    write(
      rendererKey,
      (options.backend ? `window.egret7Options = ${JSON.stringify({ backend: options.backend })};\n` : '') + renderer
    );
    write(engineKey, engine.text);

    const local = keys =>
      keys.filter(key => !/^(?:[a-z]+:|\/\/)/i.test(key)).map(key => path.join(web, key.replace(/\?.*$/, '')));
    const resources = under(path.join(web, 'resource'));
    const record = {
      schemaVersion: 1,
      status: 'ported',
      migrate: MIGRATE_VERSION,
      mode: project.kind === 'published' ? 'published' : release ? 'release' : 'debug',
      source: {
        kind: project.kind,
        engine: project.version,
        page: project.page.path,
        start: project.page.settings,
        renderMode: project.page.renderMode,
        // From the output folder, so that a comparison can tell whether the project was edited after this port.
        folder: path.relative(out, owner).split(path.sep).join('/'),
        inputs: inputHashes(owner, project.kind)
      },
      engine: { version: engine.version, sha256: engine.sha256, bytes: engine.bytes, file: engineKey },
      renderer: {
        file: rendererKey,
        bytes: fs.statSync(path.join(web, rendererKey)).size,
        backend: options.backend ?? 'webgl2'
      },
      kept: {
        what: 'The classic modules and libraries of the project, unchanged. Egret 7 draws the stage.',
        bytes: size(local(kept.map(one => one.key)).filter(isFile)),
        scripts: kept
      },
      game: { ...game?.compiled, scripts: scripts.length, bytes: size(local(scripts).filter(isFile)) },
      resources: { files: resources.length, bytes: size(resources) },
      files: Object.fromEntries(
        [...kept.map(one => one.key), rendererKey, engineKey, ...scripts]
          .filter(key => isFile(path.join(web, key)))
          .map(key => [key, hash(fs.readFileSync(path.join(web, key)))])
      ),
      notes
    };
    fs.writeFileSync(path.join(stage, 'port.json'), json(record));
    // A temporary folder opens for its owner only; the port is read by web servers and other people.
    fs.chmodSync(stage, fs.statSync(web).mode & 0o7777);
    fs.renameSync(stage, out);
    const { files: _files, kept: classic, source, ...report } = record,
      { folder: _folder, inputs: _inputs, ...told } = source,
      { firstTypeErrors: _errors, ...summary } = record.game;
    return {
      ...report,
      game: summary,
      source: told,
      kept: { bytes: classic.bytes, scripts: classic.scripts.map(one => one.key) },
      out,
      open: path.join(out, 'web', 'index.html')
    };
  } catch (error) {
    // Only the folder this run made.
    fs.rmSync(stage, { recursive: true, force: true });
    throw error;
  }
}
