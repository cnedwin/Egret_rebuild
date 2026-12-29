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
export const litter = /^(?:\.|Thumbs\.db$|desktop\.ini$)/i;
/** What version control keeps in the folders of a project. */
const history = /^\.(?:git|svn|hg)$/i;
export const external = key => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(key);
export const withoutQuery = key => key.replace(/[?#].*$/, '').replace(/^\.\//, '');
/** Folders of the installed engine, as the classic tools write them in egretProperties.json. */
const engineFolder = /^\$\{EGRET_\w+\}/;

/** What a path leads to. A link that leads only to itself leads nowhere, like one whose file is gone. */
function target(file) {
  try {
    return fs.statSync(file, { throwIfNoEntry: false });
  } catch (error) {
    if (error.code === 'ELOOP') return undefined;
    throw error;
  }
}
export const isFile = file => target(file)?.isFile() === true;
export const isFolder = file => target(file)?.isDirectory() === true;

/** Whether `file` is `folder` itself or lies in it. */
export function isWithin(folder, file) {
  const way = path.relative(folder, file);
  return way !== '..' && !way.startsWith('..' + path.sep) && !path.isAbsolute(way);
}

/** Where a path leads, also when its last folders do not exist yet. */
function realPlace(file) {
  if (fs.existsSync(file)) return fs.realpathSync(file);
  const parent = path.dirname(file);
  return parent === file ? file : path.join(realPlace(parent), path.basename(file));
}

/** Whether something that is to be made at `file` would lie in the project. Links are followed. */
export const isInside = (project, file) => isWithin(fs.realpathSync(project), realPlace(file));

/**
 * Every file under a folder, by name. Links are followed, since the art of a game may be kept elsewhere. One that leads
 * nowhere, or back to a folder it is in, is handed to `lost` with that reason instead. What version control keeps
 * there is left out.
 */
export function filesUnder(folder, lost = () => {}) {
  const found = [];
  (function walk(at, above) {
    const entries = fs.readdirSync(at, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const entry of entries) {
      if (history.test(entry.name)) continue;
      const file = path.join(at, entry.name),
        stats = target(file);
      if (stats?.isFile()) found.push(file);
      else if (!stats?.isDirectory()) lost(file, 'leads to no file');
      else {
        const real = entry.isSymbolicLink() ? fs.realpathSync(file) : path.join(above[0], entry.name);
        if (above.some(one => isWithin(real, one))) lost(file, 'leads back to a folder that holds it');
        else walk(file, [real, ...above]);
      }
    }
    // The folder may be a link itself, which leaves the project around it to be met again.
  })(folder, [fs.realpathSync(folder), fs.realpathSync(path.dirname(folder))]);
  return found;
}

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
    declared = (properties.modules ?? [])
      .filter(module => typeof module?.name === 'string')
      .map(module => (engineFolder.test(module.path) ? { name: module.name } : module)),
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
  const listed = (manifest?.initial ?? [])
    .filter(item => !external(item))
    .map(item => scriptName(withoutQuery(item)).replace(/(?:\.web)?(?:\.min)?\.js$/, ''));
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
    const unused = manifest?.initial?.length && !listed.includes(module.name.toLowerCase());
    if (unused && isFolder(path.join(owner, 'libs/modules/egret')))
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

/** A page with blanks in place of its comments, so that everything else keeps its position. */
const withoutMarkupComments = html =>
  html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>|<!--(?:-?>|[\s\S]*?(?:--!?>|$))/gi, part =>
    part.startsWith('<!--') ? ' '.repeat(part.length) : part
  );

/** What a game is called: as its page has it, unless that is what every new project begins with, or as its folder is named. */
export function titleIn(html, owner) {
  const title = /<title>\s*([^<]*?)\s*<\/title>/i.exec(html)?.[1];
  return title && !/^egret$/i.test(title) ? title : path.basename(owner);
}

/** What a page says of its game to a search engine and to whoever shares it, or nothing. */
export function summaryIn(html) {
  const meta = [...withoutMarkupComments(html).matchAll(/<meta\b[^>]*>/gi)].find(([one]) =>
      /\bname\s*=\s*(["'])description\1/i.test(one)
    )?.[0],
    said = /\bcontent\s*=\s*(["'])(.*?)\1/is.exec(meta ?? '')?.[2].trim() ?? '';
  // Every new project of Egret 5 begins with this one.
  return /^egret$/i.test(said) ? '' : said;
}

/** What a page asks for around its stage: words and numbers alone, as they go into the code of a new project. */
export function viewportIn(html) {
  const meta = /<meta\b[^>]*\bname\s*=\s*["']?viewport\b[^>]*>/i.exec(html)?.[0];
  return (/\bcontent\s*=\s*(["'])([^"']*)\1/i.exec(meta)?.[2] ?? '')
    .split(/[,;]/)
    .map(one => one.replaceAll(/\s/g, ''))
    .filter(one => /^[\w-]+=[\w.-]+$/.test(one))
    .join(',');
}

/** How the page starts the game: through manifest.json, or with script elements it lists itself. */
export function readPage(html) {
  const markup = withoutMarkupComments(html);
  const player = /<[a-z]+\b[^>]*\bclass\s*=\s*(["'])[^"']*\begret-player\b[^"']*\1[^>]*>/i.exec(markup)?.[0];
  const settings = {};
  for (const [, name, , value] of (player ?? '').matchAll(/\bdata-([\w-]+)\s*=\s*(["'])(.*?)\2/gs))
    settings[name] = value;
  const scripts = [...markup.matchAll(/<script\b[^>]*?\bsrc\s*=\s*(["'])(.*?)\1[^>]*>\s*<\/script\s*>/gi)].map(
    match => ({
      src: match[2],
      at: match.index,
      end: match.index + match[0].length
    })
  );
  const engine = scripts.find(({ src }) => /(?:^|\/)egret\.web(?:\.min)?(?:_\w+)?\.js(?:[?#]|$)/.test(src));
  return {
    markup,
    settings: player ? settings : null,
    scripts,
    kind: engine ? 'scripts' : /\bmanifest\.json\b/.test(markup) ? 'manifest' : null,
    engine,
    /** Which renderer the page asks for, if it says so in plain words. */
    renderMode: /\brunEgret\s*\(\s*\{[^}]*?\brenderMode\s*:\s*(["'])(\w+)\1/.exec(markup)?.[2] ?? null
  };
}

/**
 * Files that a page names in its markup, styles and code, as paths beside the page. The value is true for a name in a
 * tag, which the page certainly asks for.
 */
function pageFiles(markup) {
  const found = new Map();
  const attribute = /\b(?:src|href|poster)\s*=\s*(["'])(.*?)\1/gi;
  const add = (text, pattern, asked) => {
    for (const match of text.matchAll(pattern)) {
      const name = withoutQuery(match[2].trim());
      if (!name || external(name) || name.startsWith('/') || name.startsWith('data:')) continue;
      const key = path.posix.normalize(name);
      // Code that writes a tag puts its name together from pieces, which leaves a quote or a bracket in the value.
      if (!key.startsWith('../')) found.set(key, found.get(key) || (asked && !/["'`<>{}]/.test(key)));
    }
  };
  add((markup.match(/<[a-z][^<>]*>/gi) ?? []).join('\n'), attribute, true);
  add(markup, attribute, false);
  add(markup, /\burl\(\s*(["']?)(.*?)\1\s*\)/gi, false);
  add(markup, /(["'])((?:[\w.-]+\/)*[\w.-]+\.(?:js|json|css|png|jpe?g|gif|svg|ico|webp|mp3))(?:\?[^"']*)?\1/gi, false);
  return found;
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

/** A page as `--page` names it, with the separators of any system, as a path in the project. */
const pageKey = (owner, chosen) =>
  path.posix.normalize((path.isAbsolute(chosen) ? path.relative(owner, chosen) : chosen).replaceAll('\\', '/'));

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
  const preferred = chosen === undefined ? (release ? pages.at(-1) : pages[0]) : pageKey(owner, chosen);
  let page;
  if (!preferred || !isWithin(owner, path.join(owner, preferred)) || !isFile(path.join(owner, preferred)))
    stop(
      'PORT_PAGE',
      preferred ?? 'index.html',
      chosen === undefined
        ? 'The project has no page to start the game from.'
        : 'The project holds no such page. Name it by its path in the project, such as template/web/index.html.'
    );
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
            `). Pass --page ${other} to use it.` +
            (different.includes('frame-rate')
              ? ' What a game moves by the frame gets faster or slower with the frame rate, so check which page the live game uses.'
              : '')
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

/** Folders and files outside the project that its tsconfig.json compiles along. */
function sharedSources(owner) {
  const file = path.join(owner, 'tsconfig.json'),
    text = isFile(file) ? fs.readFileSync(file, 'utf8') : '',
    found = new Set();
  for (const [, items] of text.matchAll(/"(?:include|files)"\s*:\s*\[([^\]]*)\]/g))
    for (const [, item] of items.matchAll(/"([^"]+)"/g)) {
      const steps = item.split(/[\\/]+/),
        pattern = steps.findIndex(step => /[*?]/.test(step));
      const at = path.resolve(owner, (pattern < 0 ? steps : steps.slice(0, pattern)).join('/') || '.');
      if (!isWithin(owner, at) && !isWithin(at, owner)) found.add(at);
    }
  return [...found];
}

/** What a port was made from, one hash for each of these parts of the project. */
export function inputHashes(owner, kind) {
  const files = [];
  const add = (part, folder, wanted = name => !litter.test(name)) => {
    for (const file of filesUnder(folder)) if (wanted(path.basename(file))) files.push({ part, file });
  };
  if (kind === 'published') add('.', owner);
  else {
    for (const part of ['src', 'resource', 'libs', 'template'])
      if (isFolder(path.join(owner, part))) add(part, path.join(owner, part));
    for (const name of ['index.html', 'egretProperties.json', 'tsconfig.json'])
      if (isFile(path.join(owner, name))) files.push({ part: name, file: path.join(owner, name) });
    for (const shared of sharedSources(owner)) {
      const part = path.relative(owner, shared).split(path.sep).join('/');
      if (isFolder(shared)) add(part, shared, name => /\.[jt]sx?$/.test(name));
      else if (isFile(shared)) files.push({ part, file: shared });
    }
  }
  const sums = {};
  for (const { part, file } of files) {
    const sum = (sums[part] ??= createHash('sha256'));
    sum.update(path.relative(owner, file).split(path.sep).join('/') + '\0');
    sum.update(createHash('sha256').update(fs.readFileSync(file)).digest());
  }
  return Object.fromEntries(Object.entries(sums).map(([part, sum]) => [part, sum.digest('hex')]));
}

/**
 * Everything the page can ask for apart from the scripts a port places itself: its own files, `resource`, and files the
 * code names. The modules already know where they are served.
 */
export function deliveredFiles(project, texts) {
  const { owner, page, modules } = project;
  const copies = [],
    resource = path.join(owner, 'resource');
  // Also as a link that leads nowhere, which the copy then reports.
  if (fs.lstatSync(resource, { throwIfNoEntry: false })) copies.push({ from: resource, key: 'resource' });
  // A published build takes the whole template folder along.
  const folder = path.posix.dirname(page.path);
  if (folder !== '.')
    for (const { name } of fs.readdirSync(path.join(owner, folder), { withFileTypes: true }))
      if (name !== 'index.html' && !litter.test(name)) copies.push({ from: path.join(owner, folder, name), key: name });
  const taken = new Set(copies.map(copy => copy.key));
  // In a page that lists its scripts, the tag of a module now names the place the module is served at.
  const placed = new Set(modules.flatMap(one => (page.kind === 'scripts' ? [one.key, one.served] : [one.served])));
  const missing = [];
  for (const [key, asked] of pageFiles(page.markup)) {
    if (/^(?:manifest\.json|bin-debug\/|resource\/)/.test(key) || placed.has(key) || taken.has(key)) continue;
    const [top, ...rest] = key.split('/'),
      beside = copies.find(copy => copy.key === top);
    if (beside && isFile(path.join(beside.from, ...rest))) continue;
    const from = path.join(owner, top, ...rest);
    if (isFile(from)) {
      copies.push({ from, key });
      taken.add(key);
    } else if (asked) missing.push(key);
  }
  // The code of a game may load a library itself, or a file that belongs to one.
  for (const text of texts)
    for (const [key] of text.matchAll(/\blibs\/(?:[\w.-]+\/)*[\w-][\w.-]*\.\w+/g)) {
      if (placed.has(key) || taken.has(key) || !isFile(path.join(owner, key))) continue;
      copies.push({ from: path.join(owner, key), key });
      taken.add(key);
    }
  const { copied, left } = otherFiles(owner, [page.html, ...texts], taken);
  for (const name of copied) copies.push({ from: path.join(owner, name), key: name.replace(/\/$/, '') });
  return { copies, left, missing };
}
