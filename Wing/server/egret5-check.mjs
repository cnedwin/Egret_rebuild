// SPDX-License-Identifier: Apache-2.0
/**
 * Whether a folder a creator picked holds an Egret 5 game that Wing can bring to Egret 7, and what is missing where it
 * cannot. Only the project's files are read; nothing in it is run or changed. Egret Migrate looks closer when it reads
 * the project, and what it then says is put here into the workbench's words too.
 */
import fs from 'node:fs';
import path from 'node:path';

/** The releases of Egret 5 whose games Egret Migrate runs beside their rewrite. */
export const FIRST_EGRET5 = '5.1.0';
export const LAST_EGRET5 = '5.4.1';
const SETTINGS = 'egretProperties.json';
/** Folders that hold no project of their own, or one that was built from the project around them. */
const PASSED_OVER = new Set(['node_modules', 'bin-debug', 'bin-release', 'libs', 'resource', 'src', 'template']);
const MOST_FOLDERS = 3000;
/** Folder names that say nothing of the game in them. */
export const ANY_PROJECT = /^(?:project|client|code|game|src|source|app|web|basic|egret|egretproject)$/i;

/** What stands at a path. Where this account may not look, nothing does. */
const statOf = file => {
  try {
    return fs.statSync(file, { throwIfNoEntry: false });
  } catch {
    return undefined;
  }
};
const isFile = file => statOf(file)?.isFile() === true;
const isFolder = file => statOf(file)?.isDirectory() === true;
const readText = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');

/** The entry of a folder with this name, whatever its case: projects made on Windows are not careful about it. */
function entryOf(folder, name) {
  try {
    const names = fs.readdirSync(folder);
    const found = names.find(one => one === name) ?? names.find(one => one.toLowerCase() === name.toLowerCase());
    return found === undefined ? null : path.join(folder, found);
  } catch {
    return null;
  }
}

/** The release an engine script names for itself, or ''. */
function releaseOf(folder) {
  const script = entryOf(folder, 'egret.js');
  if (!script || !isFile(script)) return '';
  return /\bengineVersion\s*=\s*["'](\d+\.\d+\.\d+)["']/.exec(readText(script))?.[1] ?? '';
}

const runs = version => {
  const [major, minor] = version.split('.').map(Number);
  return major === 5 && minor >= 1 && minor <= 4;
};

/** A path as the creator gave it: absolute, or null. */
export function givenPath(value) {
  const text = typeof value === 'string' ? value.trim().replace(/^(["'])(.*)\1$/, '$2') : '';
  return text && !text.includes('\0') && path.isAbsolute(text) ? path.resolve(text) : null;
}

/** Every Egret project in a folder or in the folders right below it, nearest first. */
export function projectsIn(folder) {
  const found = [];
  let level = [folder],
    seen = 0;
  for (let depth = 0; depth <= 3 && level.length && !found.length; depth++) {
    const below = [];
    for (const at of level) {
      if (isFile(path.join(at, SETTINGS))) {
        found.push(at);
        continue;
      }
      let entries = [];
      try {
        entries = fs.readdirSync(at, { withFileTypes: true });
      } catch {
        // A folder this account may not read holds nothing for it.
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.') || PASSED_OVER.has(entry.name)) continue;
        if (++seen > MOST_FOLDERS) return found;
        below.push(path.join(at, entry.name));
      }
    }
    level = below.sort();
  }
  return found;
}

/**
 * The folder of an Egret 5 release that holds its modules, `egret/egret.js` among them, and the release it names: the
 * folder a creator picked or the `build` folder in it. Null when it is neither.
 */
export function classicEngineIn(folder) {
  for (const at of [folder, path.join(folder, 'build')]) {
    const engine = entryOf(at, 'egret');
    if (!engine || !entryOf(engine, 'egret.js') || !entryOf(engine, 'egret.web.js')) continue;
    return { folder: at, version: releaseOf(engine) };
  }
  return null;
}

/** The game's name: what its page is called, unless that is the engine's own default, and else its folder. */
function titleOf(source, chosen) {
  let page = '';
  try {
    page = /<title>\s*([^<]*?)\s*<\/title>/i.exec(readText(path.join(source, 'index.html')))?.[1] ?? '';
  } catch {
    // Without a page the folder names the game.
  }
  if (!/^(?:egret.*|h5游戏|)$/i.test(page)) return page.slice(0, 40);
  const folders = [source, chosen, path.dirname(source)].map(at => path.basename(at));
  return folders.find(name => !ANY_PROJECT.test(name)) ?? folders[0];
}

const hasSources = folder => {
  let left = MOST_FOLDERS;
  return (function look(at) {
    let entries = [];
    try {
      entries = fs.readdirSync(at, { withFileTypes: true });
    } catch {
      return false;
    }
    return entries.some(entry =>
      entry.isDirectory()
        ? left-- > 0 && look(path.join(at, entry.name))
        : /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')
    );
  })(folder);
};

/** What the creator can do where the engine's modules are not in the project. */
const GIVE_ENGINE =
  '在下面选一个白鹭 5 引擎的文件夹（里面有 egret/egret.js，通常叫 build），或者在原来的工程里运行一次 egret build -e，再回来检查。';
/** What the creator can do where a chosen folder of the engine lacks modules too. */
const GIVE_FULLER_ENGINE = '请换一个更完整的白鹭 5 引擎文件夹，每个模块在里面都有同名的子文件夹。';
const missingModules = (names, chosen) =>
  chosen ? `工程里和选的引擎文件夹里都没有这些模块：${names}。` : `工程里没有带引擎模块：${names}。`;

/** Problems that keep the original from being played, though its sources can be read and a project made of them. */
function whatKeepsItFromRunning(source, properties, named, classic) {
  const problems = [],
    own = path.join(source, 'libs/modules'),
    ownEngine = entryOf(own, 'egret'),
    version = classic?.version || (ownEngine && releaseOf(ownEngine)) || '';
  const say = (code, message, help) => problems.push({ code, message, help });
  const absent = [],
    libraries = [];
  for (const module of Array.isArray(properties.modules) ? properties.modules : []) {
    if (typeof module?.name !== 'string') continue;
    const at = typeof module.path === 'string' && !/^\$\{EGRET_\w+\}/.test(module.path) ? module.path : '';
    if (at) {
      if (!isFolder(path.resolve(source, at)) && !entryOf(own, module.name)) libraries.push(`${module.name}（${at}）`);
    } else if (!entryOf(own, module.name) && !(classic && entryOf(classic.folder, module.name)))
      if (
        module.name !== 'res' ||
        !(entryOf(own, 'assetsmanager') ?? (classic && entryOf(classic.folder, 'assetsmanager')))
      )
        // The first releases of Egret 5 had `res`, which `assetsmanager` later took the place of.
        absent.push(module.name);
  }
  if (absent.length)
    say('MODULES_MISSING', missingModules(absent.join('、'), classic), classic ? GIVE_FULLER_ENGINE : GIVE_ENGINE);
  // Nothing but the settings tells the release of a project without the engine's scripts.
  const old = version || (classic ? '' : named);
  if (libraries.length)
    say(
      'LIBRARY_MISSING',
      `这些第三方库的文件夹不在它该在的地方：${libraries.join('、')}。`,
      '把它们从原来的版本库里放回去，再检查一次。'
    );
  if (/^\d+\.\d+\.\d+$/.test(old) && !runs(old))
    say(
      'ENGINE_TOO_OLD',
      `${classic ? '选的引擎' : '工程用的'}是白鹭 ${old}，能和新游戏并排运行的是 ${FIRST_EGRET5} 到 ${LAST_EGRET5}。`,
      `在下面选一个 ${FIRST_EGRET5} 到 ${LAST_EGRET5} 的白鹭 5 引擎文件夹，用它来跑；或者先在白鹭的工具里用 egret upgrade 升级这个工程。`
    );
  if (!isFile(path.join(source, 'index.html')) && !isFile(path.join(source, 'template/web/index.html')))
    say('NO_PAGE', '工程里没有 index.html，不知道游戏从哪里开始。', '从原来的版本库里找回它，再检查一次。');
  return problems;
}

/**
 * What Wing can do with the folder a creator picked. `source` is the project found in it, or null, and `candidates` all
 * of them where there are several. A problem that `stops` the import is one no part of it can go on with; the others
 * only keep the original from being played, and the project can still be made from its sources.
 */
export function checkEgret5(chosen, { classicEngine = '' } = {}) {
  const told = { chosen, source: null, candidates: [], title: '', engineVersion: '', problems: [], notes: [] };
  const stop = (code, message, help) => {
    told.problems.push({ code, message, help, stops: true });
    return told;
  };
  const folder = givenPath(chosen);
  if (!folder) return stop('NO_FOLDER', '还没有选文件夹。', '请选白鹭 5 工程的文件夹，里面有 egretProperties.json。');
  if (!isFolder(folder))
    return stop('NOT_FOUND', `找不到这个文件夹：${folder}`, '请确认它还在，外接硬盘或网络盘已经接上。');
  const found = projectsIn(folder);
  if (!found.length) {
    if (isFile(path.join(folder, 'index.html')) && isFile(path.join(folder, 'manifest.json')))
      return stop(
        'PUBLISHED',
        '这是发布出来的网页版，里面没有源码。',
        '请选当初发布它的那个工程文件夹，里面有 egretProperties.json 和 src。'
      );
    return stop(
      'NOT_EGRET',
      '这个文件夹里没有白鹭 5 的工程。',
      '请选含有 egretProperties.json 的那个文件夹；它通常和 src、resource 放在一起。'
    );
  }
  if (found.length > 1) {
    told.candidates = found
      .slice(0, 40)
      .map(at => ({ path: at, name: path.relative(folder, at) || path.basename(at) }));
    return told;
  }
  const source = fs.realpathSync(found[0]);
  Object.assign(told, { source, title: titleOf(source, folder) });
  if (source !== fs.realpathSync(folder))
    told.notes.push(`在里面找到了工程：${path.relative(fs.realpathSync(folder), source)}`);
  let properties;
  try {
    properties = JSON.parse(readText(path.join(source, SETTINGS)));
    if (!properties || typeof properties !== 'object') throw new Error('不是一个对象');
  } catch (error) {
    return stop('SETTINGS', `工程的设置文件 ${SETTINGS} 读不出来：${error.message}`, '请修好这个文件，再检查一次。');
  }
  const named = String(properties.engineVersion ?? properties.egret_version ?? ''),
    ownEngine = entryOf(path.join(source, 'libs/modules'), 'egret');
  told.engineVersion = (ownEngine && releaseOf(ownEngine)) || named;
  if (/^\d+\./.test(told.engineVersion) && Number.parseInt(told.engineVersion, 10) < 5)
    return stop(
      'BEFORE_EGRET5',
      `这个工程用的是白鹭 ${told.engineVersion}，Wing 只能导入白鹭 5 的工程。`,
      '请先用白鹭自己的工具（egret upgrade）把它升级到 5.4.1，能正常运行后再导入。'
    );
  if (!hasSources(path.join(source, 'src')))
    return stop(
      'NO_SOURCES',
      '工程的 src 文件夹里没有 TypeScript 源码。',
      '重写要照着源码来。请找到带源码的那一份工程；只有发布出来的网页是不够的。'
    );
  let classic = null;
  if (classicEngine) {
    const given = givenPath(classicEngine);
    classic = given && isFolder(given) ? classicEngineIn(given) : null;
    if (!classic)
      told.problems.push({
        code: 'NOT_AN_ENGINE',
        message: '选的引擎文件夹里没有 egret/egret.js 和 egret/egret.web.js。',
        help: '请选白鹭 5 引擎里放各个模块的文件夹，通常叫 build。'
      });
    else {
      told.classicEngine = classic;
      if (classic.version && named && classic.version !== named)
        told.notes.push(`工程写的是白鹭 ${named}，将用你选的 ${classic.version} 来跑；大多数游戏两者没有差别。`);
    }
  }
  if (!entryOf(source, 'resource'))
    told.notes.push(
      '工程里没有 resource 文件夹。图片、声音和界面通常都在里面：缺了它，原来的画面会是空的，新工程里也没有素材。'
    );
  told.problems.push(...whatKeepsItFromRunning(source, properties, named, classic));
  return told;
}

/** The names a sentence of the tool lists after some words, as `Missing modules: a, b. …`. */
const listed = (message, after) => new RegExp(`${after}: ([^.]+)`).exec(message)?.[1].replaceAll(', ', '、');

/** What only a mini-game platform has, by the name a game calls it. */
const PLATFORMS = new Map([
  ['wx', '微信小游戏'],
  ['qq', 'QQ 小游戏'],
  ['tt', '抖音小游戏'],
  ['ks', '快手小游戏'],
  ['swan', '百度小游戏'],
  ['my', '支付宝小游戏']
]);

/** What Egret Migrate said of a project, by its code, as `[what is wrong, what to do]`. */
const SAID = {
  PORT_MODULES_MISSING: (message, chosen) => [
    missingModules(listed(message, 'engine modules') ?? '见原文', chosen),
    chosen ? GIVE_FULLER_ENGINE : GIVE_ENGINE
  ],
  PORT_MODULE_MISSING: () => ['引擎模块里缺 egret.web.js。', GIVE_ENGINE],
  PORT_CLASSIC_MODULES: () => ['选的引擎文件夹里没有 egret/egret.js 和 egret/egret.web.js。', GIVE_ENGINE],
  PORT_LIBRARY_MISSING: message => [
    `第三方库 ${/^The library (\S+)/.exec(message)?.[1] ?? ''} 的文件夹不在工程里。`,
    '把它从原来的版本库里放回去，再试一次。'
  ],
  PORT_ENGINE_UNSUPPORTED: message => [
    `工程用的白鹭 ${/\b(\d+\.\d+\.\d+)\b/.exec(message)?.[1] ?? '版本'} 不能和新游戏并排运行，能用的是 ${FIRST_EGRET5} 到 ${LAST_EGRET5}。`,
    `选一个这些版本的白鹭 5 引擎文件夹来跑它，或者先用 egret upgrade 升级这个工程。`
  ],
  PORT_PAGE: () => ['工程里没有能启动游戏的网页。', '从原来的版本库里找回 index.html，再试一次。'],
  PORT_PAGE_SCRIPTS: () => [
    'index.html 里看不出引擎是怎么载入的。',
    '请让它像白鹭的标准网页那样，从 manifest.json 载入脚本，或者用 <script> 写明 egret.web.js。'
  ],
  PORT_JSON: () => ['工程的设置文件读不出来。', '请修好它，再试一次。'],
  PORT_TSCONFIG: () => ['tsconfig.json 读不出来。', '请修好它，再试一次。'],
  PORT_SOURCES: () => ['tsconfig.json 没有引入任何源码。', '请确认它包含 src 文件夹，再试一次。'],
  PORT_SOURCE_MODULE: () => [
    '有源码写了 import 或 export，白鹭 5 的网页载入不了这样的文件。',
    '请在原来的工程里去掉它们，能正常运行后再导入。'
  ],
  PORT_SOURCE_CYCLE: () => ['有几个类互相继承，排不出载入的先后。', '请在原来的工程里改好，能正常运行后再导入。'],
  COMPARE_BROWSER: () => [
    '浏览器没有启动起来。',
    '请确认装了 Edge、Chrome 或 Chromium，并且能打开；关掉占用很多内存的程序后再试一次。'
  ],
  STUDY_NOT_BEGUN: message => {
    const [, thrown] = /It threw `([^`]+)`/.exec(message) ?? [],
      [, name] = /ReferenceError: (\w+) is not defined/.exec(thrown ?? '') ?? [];
    if (PLATFORMS.has(name))
      return [
        `网页打开了，但游戏没有开始：它要用 ${name}，${PLATFORMS.get(name)}里才有，浏览器里没有。`,
        `在原工程里改成没有 ${name} 也能开始，再试一次；也可以先不要画面，照源码建工程。`
      ];
    return [
      thrown
        ? `网页打开了，但游戏没有开始，报了错：${thrown.replace(/[。.]+$/, '')}。`
        : '网页打开了，但游戏没有开始。',
      '它可能在等登录、服务器或网址里的参数。Wing 运行原作时不联网，这样的游戏要先在原工程里改成不联网也能开始，再试一次；也可以先不要画面，照源码建工程。'
    ];
  },
  // The tool gave no reason of its own.
  MIGRATE_FAILED: () => [
    '迁移工具自己出了错，没有做完。',
    '请再试一次。还是这样，就先确认原来的工程在白鹭 5 里能编译通过；反馈这个问题时，请带上工具的原话。'
  ],
  STUDY_SOURCE: () => ['这个文件夹不是白鹭 5 的工程。', '请重新选择。'],
  STUDY_OUTPUT: () => ['存放画面的文件夹已经在用。', '请再试一次。'],
  REWRITE_OUTPUT: () => ['新工程的位置已经有文件夹了。', '请再试一次。']
};

/**
 * What Egret Migrate said, in the workbench's words, with its own sentence kept beside them. `chosen` is whether the
 * creator picked a folder of the old engine.
 */
export function explained({ code = '', message = '', path: at } = {}, chosen = false) {
  const [text, help] = SAID[code]?.(message, chosen) ?? [message, ''];
  return { code, message: text, help, ...(text !== message && { original: message }), ...(at && { path: at }) };
}
