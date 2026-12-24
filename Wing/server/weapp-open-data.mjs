// SPDX-License-Identifier: Apache-2.0
// The second program of a WeChat or Douyin mini-game, its open data domain. The platform runs it apart from the game:
// it alone may read the scores of the player's friends, and it draws them on one canvas that the game can put on the
// screen and never read. A project keeps it in `minigame/openDataContext/`, for both platforms.
//
// A package has it as `openDataContext/` at its root, the name that Egret 5 gave it, as such a program names its
// pictures from the root of the package. It belongs to the main package: the platform starts it with the game.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { parse } from 'acorn';
import { transformSync } from 'esbuild';
import { strFromU8, strToU8 } from 'fflate';

/** Where a project keeps the program, and where a package has it. */
export const OPEN_DATA_SOURCE = 'minigame/openDataContext';
export const OPEN_DATA_ROOT = 'openDataContext';
/** What a package for Douyin gives a program that asks for WeChat by name. */
const DOUYIN_NAMES = 'wing-wx.js';

const visible = name =>
  !name.split('/').some(part => part.startsWith('.') || /^(?:thumbs\.db|desktop\.ini)$/i.test(part));
const isScript = name => /\.js$/i.test(name);
const isPicture = name => /^[^:]*\.(?:png|jpe?g|gif|webp|bmp)$/i.test(name);

/** The files of the program in a project, from its folder, without what a file browser leaves behind. */
export function openDataNames(projectDir) {
  const dir = path.join(projectDir, ...OPEN_DATA_SOURCE.split('/'));
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .filter(visible)
    .sort();
}

/**
 * The program as a package has it, by its paths there, or null for a project without one. What the platform would refuse
 * or could not run is told of all at once, each with its file and line.
 */
export function openDataFiles(projectDir, platform = 'wechat') {
  const names = openDataNames(projectDir);
  if (!names.length) return null;
  const read = name => fs.readFileSync(path.join(projectDir, ...OPEN_DATA_SOURCE.split('/'), ...name.split('/')));
  const problems = [];
  const report = (name, line, text) =>
    problems.push({ name, line, text: `${OPEN_DATA_SOURCE}/${name}${line ? ':' + line : ''} ${text}` });
  if (!names.includes('index.js')) report('index.js', 0, '没有这个文件。平台从它开始运行排行程序。');
  const programs = names.filter(isScript).map(name => readProgram(name, read(name).toString('utf8'), report));
  checkPrograms(programs.filter(Boolean), new Set(names), platform, report);
  if (problems.length) {
    const lines = problems.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name) || a.line - b.line);
    throw new Error(
      `好友排行程序有 ${lines.length} 处要改，小游戏没有导出：\n${lines.map(problem => problem.text).join('\n')}`
    );
  }
  const files = Object.create(null);
  let borrows = false;
  for (const name of names) {
    const program = programs.find(one => one?.name === name);
    let source = program && packed(program);
    const lacks = platform === 'douyin' && program ? weChatNames(program) : [];
    if (lacks.length) {
      borrows = true;
      source = named(source ?? program.source, name, lacks);
    }
    files[`${OPEN_DATA_ROOT}/${name}`] = source === undefined ? read(name) : strToU8(source);
  }
  if (borrows) files[`${OPEN_DATA_ROOT}/${DOUYIN_NAMES}`] = strToU8(DOUYIN_CALLS);
  // A program that names a picture by its path in this folder looks for it at that path of the package.
  for (const name of new Set(programs.flatMap(program => program?.pictures ?? [])))
    if (names.includes(name)) files[name] = read(name);
  return files;
}

const LANGUAGE = { ecmaVersion: 'latest', locations: true, allowReturnOutsideFunction: true };
/** A script, or a module with `import` and `export`, which the tools of WeChat turn into a script. */
function readProgram(name, source, report) {
  try {
    return facts({ name, source, isModule: false }, parse(source, { ...LANGUAGE, sourceType: 'script' }));
  } catch (asScript) {
    try {
      const ast = parse(source, { ...LANGUAGE, sourceType: 'module', allowAwaitOutsideFunction: false });
      return facts({ name, source, isModule: true }, ast);
    } catch (asModule) {
      const { message, loc } = /\b(?:import|export)\b/.test(asScript.message) ? asModule : asScript;
      report(name, loc?.line ?? 1, `语法错误：${message.replace(/ \(\d+:\d+\)$/, '')}`);
      return null;
    }
  }
}

/** What there is to know of a file: the names it gives, asks for and tests, and its calls. */
function facts(program, ast) {
  const known = {
    ...program,
    given: new Set(),
    tested: new Set(),
    asked: new Map(),
    provided: new Set(),
    shared: new Set(['sharedCanvas']),
    calls: [],
    sizes: [],
    required: [],
    dynamic: [],
    pictures: []
  };
  const bind = pattern => {
    if (pattern?.type === 'Identifier') known.given.add(pattern.name);
    else if (pattern?.type === 'AssignmentPattern') bind(pattern.left);
    else if (pattern?.type === 'RestElement') bind(pattern.argument);
    else if (pattern?.type === 'ArrayPattern') pattern.elements.forEach(bind);
    else if (pattern?.type === 'ObjectPattern') pattern.properties.forEach(one => bind(one.value ?? one));
  };
  const line = node => node.loc.start.line;
  function visit(node, parent, key) {
    if (!node || typeof node.type !== 'string') return;
    const { type } = node;
    if (type === 'Identifier') {
      const isName =
        (parent?.type === 'MemberExpression' && key === 'property' && !parent.computed) ||
        (['Property', 'MethodDefinition', 'PropertyDefinition'].includes(parent?.type) &&
          key === 'key' &&
          !parent.computed &&
          !parent.shorthand) ||
        ['LabeledStatement', 'BreakStatement', 'ContinueStatement', 'MetaProperty'].includes(parent?.type) ||
        (parent?.type === 'ExportSpecifier' && key === 'exported') ||
        (parent?.type === 'ImportSpecifier' && key === 'imported');
      if (isName) return;
      if (parent?.type === 'UnaryExpression' && parent.operator === 'typeof') known.tested.add(node.name);
      else if (!known.asked.has(node.name)) known.asked.set(node.name, line(node));
      return;
    }
    if (type === 'Literal') {
      if (typeof node.value === 'string' && isPicture(node.value))
        known.pictures.push(node.value.replace(/^\.?\//, ''));
    } else if (type === 'VariableDeclarator') {
      bind(node.id);
      if (node.id.type === 'Identifier' && isShared(node.init)) known.shared.add(node.id.name);
    } else if (/^(?:Function|ArrowFunction)/.test(type)) {
      if (node.id) known.given.add(node.id.name);
      if (type !== 'ArrowFunctionExpression') known.given.add('arguments');
      node.params.forEach(bind);
    } else if (/^Class/.test(type) && node.id) known.given.add(node.id.name);
    else if (type === 'CatchClause') bind(node.param);
    else if (/^Import(?:Default|Namespace)?Specifier$/.test(type)) known.given.add(node.local.name);
    else if (type === 'AssignmentExpression') {
      // A name that is written without a declaration is one of the whole program from there on.
      if (node.left.type === 'Identifier') known.provided.add(node.left.name);
      const { object, property, computed } = node.left;
      if (object?.type === 'Identifier' && !computed) {
        if (/^(?:GameGlobal|globalThis|global|window|self)$/.test(object.name)) known.provided.add(property.name);
        if (/^(?:width|height)$/.test(property.name))
          known.sizes.push({ line: line(node), object: object.name, name: property.name });
      }
    } else if (type === 'ImportExpression') known.dynamic.push({ line: line(node), text: 'import()' });
    else if (/^(?:Import|ExportNamed|ExportAll)Declaration$/.test(type) && node.source)
      known.required.push({ line: line(node), path: node.source.value });
    if (type === 'CallExpression' || type === 'NewExpression') {
      const { callee, arguments: given } = node;
      const [first] = given;
      if (callee.type === 'Identifier') {
        if (callee.name === 'require' && first?.type === 'Literal' && typeof first.value === 'string')
          known.required.push({ line: line(node), path: first.value });
        if (callee.name === 'eval' || (callee.name === 'Function' && given.at(-1)?.value !== 'return this'))
          known.dynamic.push({ line: line(node), text: type === 'NewExpression' ? 'new Function' : callee.name });
      }
    }
    if (type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier')
      known.calls.push({
        line: line(node),
        object: node.object.type === 'Identifier' ? node.object.name : null,
        name: node.property.name,
        // A program that looks whether a call is there before it makes it has a way without it.
        isCall: parent?.type === 'CallExpression' && key === 'callee' && !node.optional && !parent.optional,
        first: parent?.type === 'CallExpression' && key === 'callee' ? parent.arguments[0]?.value : undefined
      });
    for (const [name, value] of Object.entries(node)) {
      if (Array.isArray(value)) for (const child of value) visit(child, node, name);
      else if (value && typeof value === 'object' && name !== 'loc') visit(value, node, name);
    }
  }
  visit(ast, null, '');
  return known;
}
const isShared = node =>
  (node?.type === 'Identifier' && node.name === 'sharedCanvas') ||
  (node?.type === 'CallExpression' && node.callee.property?.name === 'getSharedCanvas');

// https://developers.weixin.qq.com/minigame/dev/guide/open-ability/opendata/basic.html lists what this domain has: frames and
// timers, the size of the window, touches, 2D canvases, pictures from the package or from WeChat, the scores of players
// and the messages of the game. These are the calls of the game that such a program is most often written with by mistake.
const GAME_ONLY = new Set(
  `request downloadFile uploadFile connectSocket sendSocketMessage createUDPSocket createTCPSocket getStorage getStorageSync
  setStorage setStorageSync removeStorage removeStorageSync clearStorage clearStorageSync getStorageInfo getStorageInfoSync
  getFileSystemManager createInnerAudioContext createWebAudioContext createRewardedVideoAd createInterstitialAd createBannerAd
  createUserInfoButton login checkSession loadSubpackage getOpenDataContext requestPayment requestMidasPayment cloud`.split(
    /\s+/
  )
);
/** What WeChat documents for this domain beside the calls that a simulated platform answers. */
const DOCUMENTED = new Set(
  `getFriendSendGiftStatus getGroupInfo getGroupMembersInfo getPotentialFriendList getRelationFriendList
  getUserCloudStorageKeys getUserInteractiveStorage modifyFriendInteractiveStorage onInteractiveStorageModified
  offInteractiveStorageModified sendGiftToFriend shareMessageToFriend`.split(/\s+/)
);
/** What only a page has, and what only the game loads. */
const PAGE_ONLY = new Set(
  `window document navigator location history localStorage sessionStorage indexedDB XMLHttpRequest fetch WebSocket Image Audio
  AudioContext HTMLElement HTMLCanvasElement HTMLImageElement MutationObserver FileReader Worker alert confirm prompt
  getComputedStyle createImageBitmap OffscreenCanvas egret eui RES tween dragonBones Egret`.split(/\s+/)
);

function checkPrograms(programs, names, platform, report) {
  const provided = new Set(programs.flatMap(program => [...program.provided]));
  // A program that brings a page of its own, as an adapter makes one, brings an engine with it, and that has ways for
  // other places which are never gone here. What it asks of a page is not for this check to judge.
  const hasPage = provided.has('window') || provided.has('document');
  for (const program of programs) {
    const { name, given, tested, asked, calls, sizes, shared, required, dynamic } = program;
    for (const { line, path: spec } of required) {
      const found = resolveProgram(name, spec, file => names.has(file));
      if (found === null) report(name, line, `引用了目录外的 ${spec}。排行程序只能引用自己目录里的文件。`);
      else if (found === undefined) report(name, line, `引用的 ${spec} 不在目录里。`);
    }
    for (const { line, text } of dynamic)
      if (text === 'import()' || !hasPage) report(name, line, `用了 ${text}，平台不运行临时生成或临时加载的代码。`);
    if (hasPage) continue;
    for (const [word, line] of asked) {
      if (given.has(word) || tested.has(word) || provided.has(word)) continue;
      if (PAGE_ONLY.has(word)) report(name, line, `用了 ${word}，开放数据域里没有它。`);
      // A program for WeChat runs in Douyin too (`DOUYIN_CALLS`). One for Douyin alone is told what it lacks.
      else if (word === 'tt' && platform === 'wechat' && !asked.has('wx') && !tested.has('wx'))
        report(name, line, '用了 tt，微信里没有它。');
    }
    const hosts = ['wx', 'tt'].filter(host => !given.has(host));
    for (const { line, object, name: word, isCall, first } of calls) {
      if (!isCall) continue;
      const isTried = calls.some(call => call.name === word && call.object === object && !call.isCall);
      if (hosts.includes(object) && GAME_ONLY.has(word) && !isTried)
        report(name, line, `用了 ${object}.${word}，只有游戏能用它。请由游戏取好数据，再用 postMessage 发过来。`);
      else if (word === 'getContext' && typeof first === 'string' && first !== '2d')
        report(name, line, `用了 getContext('${first}')，开放数据域的画布只有 2d。`);
      else if (/^(?:toDataURL|toTempFilePath(?:Sync)?)$/.test(word) && !isTried)
        report(name, line, `用了 ${word}，开放数据域的画布不能导出图片。`);
    }
    for (const { line, object, name: side } of sizes)
      if (shared.has(object)) report(name, line, `给共享画布设了 ${side}，它的大小只能由游戏设定。`);
  }
}

/** The file that a `require` means: undefined where there is none, null where it leads out of the folder. */
export function resolveProgram(from, spec, has) {
  const own = path.posix.join(path.posix.dirname(from), spec);
  const inside = file => !file.startsWith('../') && !path.posix.isAbsolute(file);
  // Without `./` a path is looked up from the file too, and some programs give it from the root of the package.
  const places = /^\.{1,2}(?:\/|$)/.test(spec)
    ? [own]
    : [own, spec, ...(spec.startsWith(OPEN_DATA_ROOT + '/') ? [spec.slice(OPEN_DATA_ROOT.length + 1)] : [])];
  if (!places.some(inside)) return null;
  for (const place of places.filter(inside))
    for (const file of [place, place + '.js', path.posix.join(place, 'index.js')]) if (has(file)) return file;
  return undefined;
}

/** A file in the language that all phones read, or undefined where it is written in that already and stays as it is. */
function packed({ name, source, isModule }) {
  if (!isModule) {
    try {
      parse(source, { ...LANGUAGE, ecmaVersion: 2018, sourceType: 'script' });
      return undefined;
    } catch {
      // Something newer than ES2018.
    }
  }
  return transformSync(source, {
    sourcefile: `${OPEN_DATA_SOURCE}/${name}`,
    target: 'es2018',
    ...(isModule ? { format: 'cjs' } : {}),
    charset: 'utf8',
    legalComments: 'inline',
    logLevel: 'silent'
  }).code;
}

/** The names of WeChat that a file takes for granted. */
const weChatNames = ({ asked, given, tested }) =>
  ['wx', 'sharedCanvas'].filter(name => asked.has(name) && !given.has(name) && !tested.has(name));
/** Gives a file these names, on its first line, so that the others keep their numbers. */
function named(source, name, lacks) {
  const { body } = parse(source, { ...LANGUAGE, sourceType: 'script' });
  const at = body.filter(node => node.directive !== undefined).at(-1)?.end ?? 0;
  const file = ('../'.repeat(name.split('/').length - 1) || './') + DOUYIN_NAMES;
  const names = lacks.map(word => `${word} = require('${file}').${word}`).join(', ');
  return `${source.slice(0, at)}${at ? '; ' : ''}var ${names}; ${source.slice(at).replace(/^\uFEFF/, '')}`;
}
const DOUYIN_CALLS = `// Egret Wing: the files beside this one are written for WeChat. Douyin gives such a program the same calls as tt.
var wx = tt;
if (typeof tt.getFriendCloudStorage !== 'function' && typeof tt.getCloudStorageByRelation === 'function') {
  wx = Object.create(tt);
  wx.getFriendCloudStorage = function(given) {
    return tt.getCloudStorageByRelation(Object.assign({ type: 'friend' }, given));
  };
}
exports.wx = wx;
exports.sharedCanvas = typeof sharedCanvas !== 'undefined' ? sharedCanvas : tt.getSharedCanvas();
`;

/** What stands in the way of the program that `game.json` of a package names, or null. */
export function openDataPackageProblem(root, paths, parts) {
  if (root === undefined) return null;
  const clean = typeof root === 'string' ? root.replace(/\/$/, '') : '';
  if (!clean || !clean.split('/').every(part => part && !/^\.{1,2}$|[\\:\x00-\x1f]/.test(part)))
    return { detail: 'game.json 的 openDataContext 不是包内目录', fix: `请写成 ${OPEN_DATA_ROOT}。` };
  if (!paths.has(clean + '/index.js'))
    return { detail: `好友排行程序缺少 ${clean}/index.js`, fix: '平台从这个文件开始运行排行程序，请重新导出。' };
  if (parts.some(part => part.root && (clean + '/').startsWith(part.root)))
    return { detail: `好友排行程序放进了分包 ${clean}`, fix: '平台随游戏启动它，请放在主包里。' };
  return null;
}

/**
 * The calls of a simulated platform that keep a score where friends see it, which the game has and this program too.
 * Nothing is kept. A score that is no word, which the platforms refuse, is told of with `warn`.
 */
export function savedScores(host, warn, later = work => void setTimeout(work, 0)) {
  const isWord = value => typeof value === 'string';
  const call = isRight => given => {
    const answer = { errMsg: isRight(given) ? 'ok' : 'fail' };
    if (answer.errMsg !== 'ok')
      warn(
        `${host}.setUserCloudStorage 只保存文字：KVDataList 里每一项的 key 和 value 都要是字符串，例如 String(score)。`
      );
    if (!given?.success && !given?.fail && !given?.complete) return Promise.resolve(answer);
    later(() => {
      given[answer.errMsg === 'ok' ? 'success' : 'fail']?.(answer);
      given.complete?.(answer);
    });
  };
  return {
    setUserCloudStorage: call(
      given => Array.isArray(given?.KVDataList) && given.KVDataList.every(one => isWord(one?.key) && isWord(one.value))
    ),
    removeUserCloudStorage: call(() => true)
  };
}

/**
 * The open data domain of a simulated platform: the program of a package in a realm of its own, with the calls that the
 * platform documents for it. `shown` is its canvas as the game has it. Nothing here is drawn or asked of a network.
 */
export function createOpenDataRealm({ entries, root, douyin, width, height, pen, sizeOf, fail, warn }) {
  const folder = root.replace(/\/$/, '');
  const frames = new Map();
  const heard = [];
  const touched = { start: [], move: [], end: [], cancel: [] };
  const unknown = new Set();
  let nextFrame = 0;
  let messages = 0;
  /** The first messages that this program was sent, each once. */
  const sent = new Map();
  let drawn = false;
  let probing = false;
  // The size belongs to the game, and a new one empties the canvas.
  const size = { width: 300, height: 150 };
  function refuse(what) {
    return () => {
      throw new Error(what);
    };
  }
  const shown = {
    getContext: refuse('游戏不能对共享画布调用 getContext'),
    toDataURL: refuse('游戏不能读共享画布'),
    getImageData: refuse('游戏不能读共享画布')
  };
  const own = {};
  for (const side of ['width', 'height']) {
    Object.defineProperty(shown, side, {
      get: () => size[side],
      set: value => void ([size[side], drawn] = [value, false])
    });
    Object.defineProperty(own, side, { get: () => size[side], set: refuse('共享画布的大小只能由游戏设定') });
  }
  const marks = /^(?:fill|stroke|fillRect|strokeRect|fillText|strokeText|drawImage|putImageData)$/;
  const canvas = target => {
    let context;
    target.getContext = kind => {
      if (kind !== '2d') return null;
      return (context ??= new Proxy(pen(target), {
        get: (held, name) =>
          target === own && marks.test(name) ? (...given) => ((drawn = true), held[name](...given)) : held[name]
      }));
    };
    return target;
  };
  canvas(own);
  const friends = ['小明', '小红', '阿强'].map((nickname, i) => ({ nickname, openid: 'friend-' + i, avatarUrl: '' }));
  const scores = given => {
    const data = friends.map((friend, i) => ({
      ...friend,
      KVDataList: (given?.keyList ?? []).map(key => ({ key, value: String(300 - i * 100) }))
    }));
    later(() => (given?.success?.({ data, errMsg: 'ok' }), given?.complete?.({ data })));
  };
  const info = () => ({
    windowWidth: width,
    windowHeight: height,
    screenWidth: width,
    screenHeight: height,
    pixelRatio: 2,
    platform: 'android'
  });
  const listen = list => handler => void (typeof handler === 'function' && list.push(handler));
  const calls = {
    onMessage: listen(heard),
    getSharedCanvas: () => own,
    createCanvas: () => canvas({ width, height }),
    createImage() {
      let source = '';
      return {
        width: 0,
        height: 0,
        get src() {
          return source;
        },
        set src(value) {
          source = String(value);
          later(() => {
            const file = source.replace(/^\.?\/+/, '').split(/[?#]/)[0];
            const isFar = /^(?:https?|data|wxfile|ttfile):/i.test(source);
            const bytes = isFar ? undefined : (entries[file] ?? entries[`${folder}/${file}`]);
            const found = isFar ? { width: 132, height: 132 } : bytes && sizeOf(Buffer.from(bytes));
            if (!found?.width) {
              if (source) fail(`${folder} 里的程序要用的图片不在包里：${source.slice(0, 120)}`);
              this.onerror?.({ errMsg: 'image not found' });
              return;
            }
            Object.assign(this, { width: found.width, height: found.height });
            this.onload?.();
          });
        }
      };
    },
    getSystemInfoSync: info,
    getWindowInfo: info,
    getSystemInfo: given => later(() => (given?.success?.(info()), given?.complete?.(info()))),
    getUserInfo: given =>
      later(
        () => (given?.success?.({ data: [{ ...friends[0], nickName: friends[0].nickname }] }), given?.complete?.({}))
      ),
    [douyin ? 'getCloudStorageByRelation' : 'getFriendCloudStorage']: scores,
    ...(douyin ? {} : { getGroupCloudStorage: scores }),
    getUserCloudStorage: given =>
      later(() => (given?.success?.({ KVDataList: [], errMsg: 'ok' }), given?.complete?.({}))),
    ...savedScores(douyin ? 'tt' : 'wx', warn, work => later(work))
  };
  for (const [name, list] of Object.entries(touched)) {
    const word = `Touch${name[0].toUpperCase()}${name.slice(1)}`;
    calls['on' + word] = listen(list);
    calls['off' + word] = handler => void list.splice(list.indexOf(handler) >>> 0, 1);
  }
  const host = new Proxy(calls, {
    get(held, name) {
      if (name in held || typeof name !== 'string' || GAME_ONLY.has(name) || /^get(?:Friend|Group)?Cloud/.test(name))
        return held[name];
      // One that is not known here does nothing, and is named.
      return () => void (DOCUMENTED.has(name) || unknown.add(name));
    }
  });
  const run = (handler, ...given) => {
    try {
      handler(...given);
    } catch (error) {
      told(error);
    }
  };
  function told(error) {
    const at = new RegExp(`${folder}/[^:()]+:\\d+`).exec(String(error?.stack ?? ''))?.[0];
    const text = `好友排行程序出错${at ? `（${at}）` : ''}：${error?.message ?? error}`;
    // What only the check has asked for may be nothing that this program knows.
    if (probing) warn(`用 { command: 'open' } 试着打开时，${text}`);
    else fail(text);
  }
  const later = work => void setTimeout(() => run(work), 0);
  const timer =
    start =>
    (handler, delay, ...given) =>
      start(() => run(handler, ...given), delay);
  const sandbox = {
    [douyin ? 'tt' : 'wx']: host,
    ...(douyin ? {} : { sharedCanvas: own }),
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    setTimeout: timer(setTimeout),
    setInterval: timer(setInterval),
    clearTimeout,
    clearInterval,
    requestAnimationFrame: handler => (frames.set(++nextFrame, handler), nextFrame),
    cancelAnimationFrame: id => void frames.delete(id)
  };
  sandbox.GameGlobal = sandbox;
  const realm = vm.createContext(sandbox);
  const modules = new Map();
  const has = file => Boolean(entries[`${folder}/${file}`]);
  function load(name) {
    if (modules.has(name)) return modules.get(name).exports;
    const module = { exports: {} };
    modules.set(name, module);
    // On one line with the first of the file, so that an error names the line of the file.
    const code = `(function(require, module, exports) {${strFromU8(entries[`${folder}/${name}`])}\n})`;
    const need = spec => {
      const file = resolveProgram(name, spec, has);
      if (!file) throw new Error(`不能引用 ${spec}`);
      return load(file);
    };
    vm.runInContext(code, realm, { filename: `${folder}/${name}` })(need, module, module.exports);
    return module.exports;
  }
  run(() => {
    if (!has('index.js')) throw new Error(`包里没有 ${folder}/index.js`);
    load('index.js');
  });
  const send = message => {
    // The platform hands over a copy.
    const text = JSON.stringify(message ?? null);
    if (sent.size < 10) sent.set(text, message);
    later(() => {
      for (const handler of heard) run(handler, vm.runInContext('JSON.parse', realm)(text));
    });
  };
  return {
    shown,
    postMessage(message) {
      messages++;
      send(message);
    },
    /** A frame of this domain, beside one of the game. */
    frame(milliseconds) {
      for (const [id, handler] of [...frames]) if (frames.delete(id)) run(handler, milliseconds);
    },
    /** The only place of the game that the canvas may be drawn to is the screen. */
    drawnTo(isScreen) {
      if (!isScreen) fail('共享画布只能画到屏幕上的画布，不能画到其他画布');
    },
    /** Opens a ranking that the simulated player has not seen, as Egret 5 did it, and tells what came of it. */
    async report() {
      const pass = async () => {
        for (let i = 0; i < 4; i++) {
          await new Promise(resolve => setTimeout(resolve, 5));
          this.frame(i * 16);
        }
      };
      if (messages && !heard.length) warn('游戏给好友排行程序发了消息，程序没有用 onMessage 接收。');
      if (messages) await pass();
      if (!drawn && heard.length) {
        probing = true;
        shown.width = width * 2;
        shown.height = height * 2;
        for (const command of ['loadRes', 'open']) {
          send({ command });
          await pass();
        }
      }
      const hasDrawn = drawn;
      if (hasDrawn && heard.length) {
        // A window that changes its size empties the canvas, and the game says the same once more.
        probing = true;
        shown.width = size.width + 60;
        for (const message of [...sent.values()]) {
          if (drawn) break;
          send(message);
          await pass();
        }
        if (!drawn)
          warn(
            '窗口大小变化时，共享画布会清空，游戏再发一次同样的消息，好友排行程序没有重画。请在收到消息时按 sharedCanvas 当时的宽高重新画。'
          );
      }
      if (probing) send({ command: 'close' });
      await pass();
      for (const name of unknown)
        warn(`好友排行程序用了 ${douyin ? 'tt' : 'wx'}.${name}，请在开发者工具里核对开放数据域是否提供它。`);
      return { root: folder, listens: heard.length > 0, messages, drawn: hasDrawn };
    }
  };
}
