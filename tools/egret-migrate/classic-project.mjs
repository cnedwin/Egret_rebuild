// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Reads a classic Egret project for `port`: its engine modules and libraries, its page, its sources and every other file
 * the page needs. Nothing is refused here. Everything that stops a port is collected, so one run names all of it.
 */

/** Entries of a project folder that the game does not load: sources, settings, tools and earlier output. */
const notDelivered = new Set([
  'src',
  'libs',
  'resource',
  'bin-debug',
  'bin-release',
  'scripts',
  'template',
  'node_modules',
  'manifest.json',
  'index.html',
  'tsconfig.json',
  'tslint.json',
  'package.json',
  'package-lock.json',
  'egretProperties.json',
  'wingProperties.json'
]);
const litter = /^(?:\.|Thumbs\.db$|desktop\.ini$)/i;
const external = key => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(key);
const withoutQuery = key => key.replace(/[?#].*$/, '').replace(/^\.\//, '');

export const isFile = file => fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true;
export const isFolder = file => fs.statSync(file, { throwIfNoEntry: false })?.isDirectory() === true;

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

/** The entry of `folder` with this name, whatever its case: projects made on Windows are not careful about it. */
function entry(folder, name) {
  if (!isFolder(folder)) return undefined;
  const names = fs.readdirSync(folder);
  const found = names.find(one => one === name) ?? names.find(one => one.toLowerCase() === name.toLowerCase());
  return found === undefined ? undefined : path.join(folder, found);
}

/** The scripts of one module: `<name>.js` and, for the engine itself, its browser part `<name>.web.js`. */
function moduleScripts(folder, name) {
  if (!folder || !isFolder(folder)) return [];
  return [`${name}.js`, `${name}.web.js`].map(file => entry(folder, file)).filter(file => file && isFile(file));
}

/** Where a classic project keeps one of its modules, in the order its own tools looked. A given release comes first. */
function findModule(owner, { name, path: at }, classicModules) {
  const places = [];
  if (at) {
    const own = path.resolve(owner, at);
    places.push(path.join(own, 'bin', name), path.join(own, 'bin'), path.join(own, 'build', name), own);
  } else if (classicModules) places.push(entry(classicModules, name));
  places.push(entry(path.join(owner, 'libs/modules'), name));
  for (const place of places) {
    const scripts = moduleScripts(place, name);
    if (scripts.length) return scripts;
  }
  return [];
}

/** The scripts the page loads before the game: engine modules and libraries, each with the path it is served at. */
function readModules(owner, properties, manifest, classicModules, problems, notes) {
  const modules = [],
    declared = (properties.modules ?? []).filter(module => typeof module?.name === 'string'),
    found = new Map(declared.map(module => [module.name, findModule(owner, module, classicModules)]));
  const scriptName = file => path.basename(file).toLowerCase(),
    given = new Map([...found].flatMap(([name, files]) => files.map(file => [scriptName(file), { name, file }])));
  const served = file => {
    const key = path.relative(owner, file).split(path.sep).join('/');
    if (!key.startsWith('../') && !path.isAbsolute(key)) return key;
    return `libs/modules/${path.basename(path.dirname(file))}/${path.basename(file)}`;
  };
  const add = (name, file, key = served(file)) => {
    if (!modules.some(one => one.key === key)) modules.push({ module: name, from: file, key });
  };
  // The last classic build listed the scripts in the order the page needs them.
  for (const item of manifest?.initial ?? []) {
    if (external(item)) {
      modules.push({ module: null, url: item, key: item });
      continue;
    }
    const file = path.resolve(owner, withoutQuery(item)),
      known = given.get(scriptName(file));
    if (known) add(known.name, known.file, served(file));
    else if (isFile(file)) add(path.basename(file, '.js'), file);
  }
  const absent = [];
  for (const module of declared) {
    const scripts = found.get(module.name);
    // The first Egret 5 releases loaded resources with a module that later ones replaced, under the same names.
    if (!scripts.length && module.name === 'res' && !declared.some(one => one.name === 'assetsmanager')) {
      const later = findModule(owner, { name: 'assetsmanager' }, classicModules);
      if (later.length) {
        for (const file of later) add('assetsmanager', file);
        notes.push({
          code: 'PORT_MODULE_REPLACED',
          path: 'libs/modules/res',
          message: 'The module res is gone from later Egret 5 releases. assetsmanager, which took its place, is used.'
        });
        continue;
      }
    }
    for (const file of scripts)
      if (!modules.some(one => one.from && scriptName(one.from) === scriptName(file))) add(module.name, file);
    if (scripts.length || modules.some(one => one.module === module.name)) continue;
    if (manifest?.initial?.length && isFolder(path.join(owner, 'libs/modules/egret')))
      notes.push({
        code: 'PORT_MODULE_UNUSED',
        path: module.path ?? `libs/modules/${module.name}`,
        message: `egretProperties.json names ${module.name}, which has no script here. The last classic build ran without it, and so does this one.`
      });
    else if (module.path)
      problems.push({
        code: 'PORT_LIBRARY_MISSING',
        path: module.path,
        message: `The library ${module.name} is not in the folder egretProperties.json names. Restore it from the project's repository.`
      });
    else absent.push(module.name);
  }
  if (absent.length)
    problems.push({
      code: 'PORT_MODULES_MISSING',
      path: 'libs/modules',
      modules: absent,
      message:
        `The project holds no copy of these engine modules: ${absent.join(', ')}. Run \`egret build -e\` in the project, or pass --classic-modules with the folder of an Egret 5 release` +
        `${properties.engineVersion ? ` (the project names ${properties.engineVersion})` : ''} that holds egret/egret.js, eui/eui.js and the others.`
    });
  return modules;
}

/** How the page starts the game: through manifest.json, or with script elements it lists itself. */
export function readPage(html) {
  const player = /<[a-z]+\b[^>]*\bclass\s*=\s*(["'])[^"']*\begret-player\b[^"']*\1[^>]*>/i.exec(
    html.replace(/<!--[\s\S]*?-->/g, '')
  )?.[0];
  const settings = {};
  for (const [, name, , value] of (player ?? '').matchAll(/\bdata-([\w-]+)\s*=\s*(["'])(.*?)\2/gs))
    settings[name] = value;
  const scripts = [...html.matchAll(/<script\b[^>]*?\bsrc\s*=\s*(["'])(.*?)\1[^>]*>\s*<\/script\s*>/gi)].map(match => ({
    src: match[2],
    at: match.index,
    end: match.index + match[0].length
  }));
  const engine = scripts.find(({ src }) => /(?:^|\/)egret\.web(?:\.min)?(?:_\w+)?\.js(?:[?#]|$)/.test(src));
  return {
    settings: player ? settings : null,
    scripts,
    kind: engine ? 'scripts' : /\bmanifest\.json\b/.test(html) ? 'manifest' : null,
    engine,
    /** Which renderer the page asks for, if it says so in plain words. */
    renderMode: /\brunEgret\s*\(\s*\{[^}]*?\brenderMode\s*:\s*(["'])(\w+)\1/.exec(html)?.[2] ?? null
  };
}

/** Files that a page names in its markup and styles, as paths beside the page. */
function pageFiles(html) {
  const found = new Set();
  const patterns = [
    /\b(?:src|href|poster)\s*=\s*(["'])(.*?)\1/gi,
    /\burl\(\s*(["']?)(.*?)\1\s*\)/gi,
    /(["'])((?:[\w.-]+\/)*[\w.-]+\.(?:js|json|css|png|jpe?g|gif|svg|ico|webp|mp3))(?:\?[^"']*)?\1/gi
  ];
  for (const pattern of patterns)
    for (const match of html.matchAll(pattern)) {
      const key = withoutQuery(match[2].trim());
      if (key && !external(key) && !key.startsWith('/') && !key.startsWith('data:'))
        found.add(path.posix.normalize(key));
    }
  return [...found].filter(key => !key.startsWith('../'));
}

/** Other files and folders of the project that its page, code or settings name. */
function otherFiles(owner, texts, taken) {
  const copied = [],
    left = [];
  for (const { name } of fs.readdirSync(owner, { withFileTypes: true })) {
    if (notDelivered.has(name) || litter.test(name) || taken.has(name)) continue;
    const folder = isFolder(path.join(owner, name));
    const mention = folder ? name + '/' : name;
    (texts.some(text => text.includes(mention)) ? copied : left).push(folder ? name + '/' : name);
  }
  return { copied, left };
}

/** The release a classic engine script names for itself. */
export function classicVersion(text) {
  return /\bengineVersion\s*=\s*["'](\d+\.\d+\.\d+)["']/.exec(text)?.[1] ?? null;
}

/** Releases whose renderer is built the same way: 5.0 redrew changed regions, and Egret 5 ended with 5.4.1. */
export function supportedRelease(version) {
  const [major, minor] = version.split('.').map(Number);
  return major === 5 && minor >= 1 && minor <= 4;
}

function minified(file) {
  const other = file.replace(/(?<!\.min)\.js$/, '.min.js');
  return other !== file && isFile(other) ? other : null;
}

/** A web build made by `egret publish`: scripts only, with no sources beside them. */
function readPublished(owner, problems) {
  const page = path.join(owner, 'index.html');
  const html = fs.readFileSync(page, 'utf8');
  let manifest;
  try {
    manifest = readJson(path.join(owner, 'manifest.json'));
  } catch (error) {
    problems.push({ code: 'PORT_JSON', path: 'manifest.json', message: error.message });
  }
  const engine = (manifest?.initial ?? []).find(key => /(?:^|\/)egret(?:\.min)?(?:_\w+)?\.js$/.test(key));
  const text = engine && isFile(path.join(owner, engine)) ? fs.readFileSync(path.join(owner, engine), 'utf8') : '';
  const read = readPage(html),
    version = classicVersion(text);
  if (!read.kind) problems.push(noStart('index.html'));
  if (version && !supportedRelease(version))
    problems.push({
      code: 'PORT_ENGINE_UNSUPPORTED',
      path: engine,
      message: `The build holds the engine ${version}. Egret 7 can take the place of the renderer of 5.1.0 to 5.4.1. Port the project it was built from.`
    });
  return { kind: 'published', owner, manifest, version, page: { path: 'index.html', html, ...read } };
}

const noStart = page => ({
  code: 'PORT_PAGE_SCRIPTS',
  path: page,
  message:
    'The page neither reads manifest.json nor lists egret.web.js, so the place of the Egret 7 renderer is unknown. List egret.web.js in a <script> tag, or start the game from manifest.json as the standard page does.'
});

/**
 * `page` chooses the page to keep. A project has two: index.html, which `egret run` serves, and template/web/index.html,
 * which `egret publish` delivers.
 */
export function readClassicProject(source, { classicModules, page: chosen, release = false } = {}) {
  const owner = path.resolve(source),
    problems = [],
    notes = [];
  const stop = (code, at, message, more) => problems.push({ code, path: at, message, ...more });
  if (!isFolder(owner)) {
    stop('PORT_SOURCE', '.', 'The source is not a folder.');
    return { problems, notes };
  }
  if (!isFile(path.join(owner, 'egretProperties.json'))) {
    if (isFile(path.join(owner, 'index.html')) && isFile(path.join(owner, 'manifest.json')))
      return { ...readPublished(owner, problems), problems, notes };
    stop('PORT_SOURCE', 'egretProperties.json', 'This is neither a classic Egret project nor its published web build.');
    return { problems, notes };
  }
  function settings(name) {
    const file = path.join(owner, name);
    if (!isFile(file)) return undefined;
    try {
      return readJson(file);
    } catch (error) {
      stop('PORT_JSON', name, error.message);
    }
  }
  const properties = settings('egretProperties.json') ?? {};
  const manifest = settings('manifest.json');
  const library = classicModules && path.resolve(classicModules);
  if (library && !entry(path.join(library, 'egret'), 'egret.js'))
    stop(
      'PORT_CLASSIC_MODULES',
      String(classicModules),
      'Expected a folder that holds egret/egret.js and egret/egret.web.js.'
    );
  const modules = readModules(owner, properties, manifest, library, problems, notes);
  const isEngine = name => one => one.from && path.basename(one.from).toLowerCase() === name;
  const engine = modules.find(isEngine('egret.js'));
  if (engine && !modules.some(isEngine('egret.web.js')))
    stop('PORT_MODULE_MISSING', engine.key, 'The engine module lacks egret.web.js beside egret.js.', {
      module: 'egret'
    });
  const version = engine ? classicVersion(fs.readFileSync(engine.from, 'utf8')) : null;
  if (version && !supportedRelease(version))
    stop(
      'PORT_ENGINE_UNSUPPORTED',
      engine.key,
      `The engine module is ${version}. Egret 7 can take the place of the renderer of 5.1.0 to 5.4.1. Pass --classic-modules with one of those releases to run the project on its modules.`
    );
  if (version && properties.engineVersion && version !== properties.engineVersion)
    notes.push({
      code: 'PORT_ENGINE_VERSION',
      path: engine.key,
      message: `egretProperties.json names ${properties.engineVersion}, while the engine script is ${version}. The script decides.`
    });

  const pages = ['index.html', 'template/web/index.html'].filter(key => isFile(path.join(owner, key)));
  const preferred = chosen ?? (release ? pages.at(-1) : pages[0]);
  let page;
  if (!preferred || !isFile(path.join(owner, preferred)))
    stop('PORT_PAGE', preferred ?? 'index.html', 'The project has no page to start the game from.');
  else {
    const html = fs.readFileSync(path.join(owner, preferred), 'utf8');
    page = { path: preferred, html, ...readPage(html) };
    if (!page.kind) problems.push(noStart(preferred));
    if (!page.settings)
      stop('PORT_PAGE', preferred, 'The page has no element of class egret-player, which names the entry class.');
    for (const other of pages) {
      if (other === preferred || !page.settings) continue;
      const theirs = readPage(fs.readFileSync(path.join(owner, other), 'utf8')).settings ?? {};
      const different = Object.keys({ ...page.settings, ...theirs }).filter(
        key => !/^show-/.test(key) && page.settings[key] !== theirs[key]
      );
      if (different.length)
        notes.push({
          code: 'PORT_PAGE_CHOICE',
          path: preferred,
          message:
            `${other} starts the game differently (` +
            different
              .map(key => `${key}: ${page.settings[key] ?? 'none'} here, ${theirs[key] ?? 'none'} there`)
              .join('; ') +
            `). Pass --page ${other} to use it.`
        });
    }
  }
  return {
    kind: 'project',
    owner,
    properties,
    manifest,
    modules: modules.map(one => (one.from ? { ...one, min: minified(one.from) } : one)),
    version,
    page,
    problems,
    notes
  };
}

/** Steps of the classic build that a port does itself or that a web page does not need. */
const KNOWN_STEPS =
  /^(?:Exml|EuiCompiler|IncrementCompile|Compile|WebpackBundle|WebpackDevServer|StartServer|Uglify|Manifest|Rename|Clean|Bricks|SubPackage|\w*[Gg]ame(?:IDE)?)Plugin$/;
const EMPTY_STEP = /^(?:asynconFile\([^)]*\)\{returnfile;?\}|asynconFinish\([^)]*\)\{\}|constructor\(\)\{\})*$/;
const withoutComments = text => text.replace(/\/\*[\s\S]*?\*\/|(^|[^:'"`])\/\/.*$/gm, '$1');

/** What the build script of the project also runs for a web page, by name. The plugin of the template does nothing. */
export function otherBuildSteps(owner) {
  const file = path.join(owner, 'scripts/config.ts');
  if (!isFile(file)) return [];
  const text = withoutComments(fs.readFileSync(file, 'utf8')),
    names = [...new Set([...text.matchAll(/\bnew\s+([A-Za-z_$][\w$]*)\s*\(/g)].map(found => found[1]))];
  const empty = name => {
    const from = new RegExp(
      `import\\s*\\{[^}]*\\b${name.replace(/\$/g, '\\$&')}\\b[^}]*\\}\\s*from\\s*['"](\\.[^'"]+)['"]`
    ).exec(text);
    const source = from && path.join(owner, 'scripts', from[1] + '.ts');
    if (!source || !isFile(source)) return false;
    const body = withoutComments(fs.readFileSync(source, 'utf8')).replace(/\s+/g, '');
    const found = new RegExp(`class${name.replace(/\$/g, '\\$&')}(?:implements[\\w.]+)?\\{(.*)\\}$`).exec(body);
    return found !== null && EMPTY_STEP.test(found[1]);
  };
  return names.filter(name => !KNOWN_STEPS.test(name) && !empty(name));
}

/** What a port was made from, one hash for each of these parts of the project. */
export function inputHashes(owner, kind) {
  const files = [];
  const walk = (folder, part) => {
    for (const { name } of fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const file = path.join(folder, name);
      if (isFolder(file)) walk(file, part);
      else if (!litter.test(name)) files.push({ part, file });
    }
  };
  if (kind === 'published') walk(owner, '.');
  else {
    for (const part of ['src', 'resource', 'libs', 'template']) {
      const folder = path.join(owner, part);
      if (isFolder(folder)) walk(folder, part);
    }
    for (const name of ['index.html', 'egretProperties.json', 'tsconfig.json'])
      if (isFile(path.join(owner, name))) files.push({ part: name, file: path.join(owner, name) });
  }
  const sums = {};
  for (const { part, file } of files) {
    const sum = (sums[part] ??= createHash('sha256'));
    sum.update(path.relative(owner, file).split(path.sep).join('/') + '\0');
    sum.update(createHash('sha256').update(fs.readFileSync(file)).digest());
  }
  return Object.fromEntries(Object.entries(sums).map(([part, sum]) => [part, sum.digest('hex')]));
}

/** Everything the page can ask for apart from scripts: its own files, `resource`, and files the code names. */
export function deliveredFiles(project, texts) {
  const { owner, page } = project;
  const copies = [];
  if (isFolder(path.join(owner, 'resource'))) copies.push({ from: path.join(owner, 'resource'), key: 'resource' });
  // A published build takes the whole template folder along.
  const folder = path.posix.dirname(page.path);
  if (folder !== '.')
    for (const { name } of fs.readdirSync(path.join(owner, folder), { withFileTypes: true }))
      if (name !== 'index.html' && !litter.test(name)) copies.push({ from: path.join(owner, folder, name), key: name });
  const taken = new Set(copies.map(copy => copy.key));
  const missing = [];
  for (const key of pageFiles(page.html)) {
    if (/^(?:manifest\.json|bin-debug\/|libs\/|resource\/)/.test(key) || taken.has(key.split('/')[0])) continue;
    const from = path.join(owner, ...key.split('/'));
    if (isFile(from)) {
      copies.push({ from, key });
      taken.add(key);
    } else if (page.html.includes(`src="${key}`) || page.html.includes(`href="${key}`)) missing.push(key);
  }
  const { copied, left } = otherFiles(owner, [page.html, ...texts], taken);
  for (const name of copied) copies.push({ from: path.join(owner, name), key: name.replace(/\/$/, '') });
  return { copies, left, missing };
}
