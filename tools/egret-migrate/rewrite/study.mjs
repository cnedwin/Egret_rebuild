// SPDX-License-Identifier: Apache-2.0
/**
 * Reads a classic Egret 5 game before it is written anew: its sources, skins and resources, and what it shows, plays and
 * says while it runs. The ledger names everything the game does. What the run did not reach is marked, so that more steps
 * can be written for it. A project that lacks something to run with is read all the same.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isFile, isInside, readClassicProject, withoutQuery } from '../classic-project.mjs';
import { createFileNames, openBrowser, openSide, playerOf, storageOf, tour, viewOf } from '../compare.mjs';
import { rm } from '../files.mjs';
import { hash, json, refuse } from '../inspect.mjs';
import { findCompiler, portProject } from '../port.mjs';
import { exportsOf, playConfined } from './confined.mjs';
import { countsOf, createRunCheck } from './coverage.mjs';
import { createLive, framesIn } from './live.mjs';
import { drawnPictures, namesToAsk } from './drawn.mjs';
import { exploreGame } from './explore.mjs';
import { hearSounds, playedSounds, printSounds, stampEvents, turnChance } from './game-page.mjs';
import { keysUnder, readResources } from './resources.mjs';
import { describeStage, outline } from './scene-page.mjs';
import { readSkin } from './skins.mjs';
import { readSources } from './sources.mjs';
import { combineShaders } from '../shaders/convert.mjs';
import { gatherShaders } from '../shaders/evidence.mjs';
import { pictureShaders, tellShaders, watchPace, watchShaders } from '../shaders/evidence-page.mjs';
import { shaderNotes } from '../shaders/verdict.mjs';

const NOT_SKINS = /^(?:bin-debug|bin-release|libs|node_modules|template|scripts)\//;
export const SOUND = /\.(?:mp3|ogg|wav|m4a|aac|webm)$/i;
/**
 * So many frames after a picture `review` takes the next ones. They tell what moves by itself, and what only comes late.
 * The frames pass here as well: steps that play the original from end to end do so in a review too.
 */
export const LATER = [9, 33];

function readSkins(owner) {
  const skins = [],
    problems = [];
  for (const key of keysUnder(owner)
    .filter(one => one.endsWith('.exml') && !NOT_SKINS.test(one))
    .sort())
    try {
      skins.push(readSkin(fs.readFileSync(path.join(owner, key), 'utf8'), key));
    } catch (error) {
      problems.push(`${key}: ${error.message}`);
    }
  return { skins, problems };
}

/** The skins that `*.thm.json` files give to classes. */
function readThemes(owner) {
  const themes = new Map(),
    problems = [];
  for (const key of keysUnder(owner).filter(one => /\.thm\.json$/.test(one) && !NOT_SKINS.test(one)))
    try {
      const { skins = {} } = JSON.parse(fs.readFileSync(path.join(owner, key), 'utf8').replace(/^\uFEFF/, ''));
      for (const [name, skin] of Object.entries(skins)) themes.set(name, skin);
    } catch (error) {
      problems.push(`${key}: ${error.message}`);
    }
  return { themes, problems };
}

/** Notes in every unit which skins it wears, and in every skin who wears it. */
function linkSkins(units, skins, themes) {
  const byName = new Map();
  for (const skin of skins)
    for (const name of [skin.class, `skins.${skin.class}`, skin.file])
      if (name && !byName.has(name)) byName.set(name, skin);
  for (const unit of units) {
    const named = [...unit.skins, themes.get(unit.class)]
      .map(name => byName.get(name?.replace(/^\.\//, '')))
      .filter(Boolean);
    unit.skins = [...new Set(named.map(skin => skin.file))];
    for (const skin of named) (skin.worn ??= new Set()).add(unit.id);
  }
}

/**
 * Steps files with the names that their pictures get. A file may also export `storage`, what the browser kept for the
 * game when the player comes back to it, and `query`, what follows the address of the page, such as `guide=0`. Files
 * that are `confined` do not come into this process.
 */
export async function loadSteps(files, code, confined = false) {
  const loaded = [],
    names = createFileNames();
  for (const [index, file] of [files ?? []]
    .flat()
    .map(one => path.resolve(one))
    .entries()) {
    if (!isFile(file)) refuse(code, `There is no steps file ${file}.`);
    const steps = await (confined ? exportsOf(file) : import(pathToFileURL(file).href)).catch(error =>
        refuse(code, `${file} cannot be read: ${error.message}`)
      ),
      { storage, query } = steps,
      run = confined ? steps.plays && (player => playConfined(file, player)) : steps.default;
    if (typeof run !== 'function')
      refuse(code, `${file} is no steps file: it exports no default function that takes a player.`);
    // Two files of one name lie in two folders.
    const name = path.basename(file).replace(/\.\w+$/, ''),
      text = fs.readFileSync(file, 'utf8');
    loaded.push({
      ...{ run, storage, query, frames: framesIn(text), print: hash(text).slice(0, 16) },
      name: names(loaded.some(one => one.name === name) ? `${name}-${index + 1}` : name)
    });
  }
  return loaded;
}

/** What follows the address of the page: what a steps file asks for, and over it what the command line says. */
export function queryOf({ query: given }, own) {
  const [query, over] = [own, given].map(one => new URLSearchParams([one ?? []].flat().join('&')));
  for (const name of new Set(over.keys())) query.delete(name);
  for (const [name, value] of over) query.append(name, value);
  return query.size ? `?${query}` : '';
}

/**
 * How many ways a computer plays at the same time. One of them has three pages open, which take four cores, and between
 * two and three gigabytes where a phone is shown. The agents and the rest of the computer need some, too.
 */
export const lanesFor = (cores, memory) => Math.max(1, Math.min(3, cores >> 2, Math.floor(memory / 7.5 / 2 ** 30)));

/**
 * Plays some steps files at the same time, as many as this computer bears, and gives the results in order. Every page has
 * a clock of its own, so none of them notices the others.
 */
export async function abreast(steps, play) {
  const results = [],
    waiting = [...steps.entries()],
    lanes = lanesFor(os.availableParallelism(), os.totalmem());
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) results[next[0]] = await play(next[1], next[0]);
    })
  );
  return results;
}

/** Fills a new folder. When that fails it goes away again, so that the mended command may name the same one. */
export async function inNewFolder(given, code, fill) {
  const out = path.resolve(given);
  if (fs.existsSync(out)) refuse(code, 'The output folder exists. Name a new one.');
  try {
    return await fill(out);
  } catch (error) {
    rm(out);
    throw error;
  }
}

/** What a page is given before its first script runs: the time of day, the random numbers and what a player saved. */
export const controlOf = (options, storage) => ({
  ...{ seed: options.seed ?? 7, online: options.online === true, epoch: Date.UTC(2020, 0, 1, 4) },
  storage: storage ?? storageOf(options.storage)
});

/**
 * Collects what a side plays, with the hash of the file behind each sound. `side.hear` asks the page now, and tells which
 * sounds are on. A page forgets all of it when it is loaded anew, and is asked before. `known` are the hashes that need
 * no more than that; other sounds come with a print of what they sound like.
 */
export function listenTo(side, known) {
  const played = [],
    { reload, close } = side;
  // Sounds and presses of the pages before this one.
  let sounds = 0,
    presses = 0;
  side.hear = async () => {
    const told = await side.page.evaluate(playedSounds, known).catch(() => null);
    if (!told) return [];
    played.push(
      ...told.sounds.map(({ index, press, ...one }) => ({
        ...one,
        index: sounds + index,
        press: press && presses + press
      }))
    );
    return told.on.map(one => ({ ...one, index: sounds + one.index }));
  };
  side.reload = async to => {
    await side.hear();
    sounds = played.length;
    presses += await side.page.evaluate(() => window.__heard.presses());
    await reload(to);
  };
  side.close = async () => {
    await side.hear();
    await close();
  };
  return played;
}

/** Notes of everything that a unit does whether it ran, as far as `checks` tell it of the places in the sources. */
export function noteRuns(unit, checks) {
  const ran = checks.get(unit.file) ?? (() => undefined);
  // What nothing names may still be asked for by a name that is put together, as in `cards[name]()`.
  if (unit.methods.some(one => ran(one.probe))) delete unit.unused;
  for (const one of unit.does) {
    let has = ran(one.probe),
      by = has ? (ran.by?.(one.probe) ?? []) : [];
    // A button that waits to be pressed did nothing yet.
    if (has && one.answer !== undefined) {
      const answers = checks.get(one.answer?.[0]);
      has = answers?.(one.answer[1]);
      by = has ? (answers.by?.(one.answer[1]) ?? []) : [];
    }
    if (has !== undefined) one.ran = has;
    // The steps that came here, so that one part of the game can be compared by itself.
    if (by.length) one.by = by;
    if (has) delete one.unused;
    else if (unit.unused) one.unused = true;
  }
  for (const one of [...unit.does, ...unit.inner]) {
    delete one.probe;
    delete one.answer;
  }
  return ran;
}

/** What a page runs before its first script, so that `listenTo` hears it and its events keep the page's time. */
export async function preparePage(page) {
  for (const script of [stampEvents, hearSounds, printSounds]) await page.addInitScript(script);
}

/** Runs steps on a side, or lets it play by itself, and gives up when the time has run out. */
export async function playSide(side, run, milliseconds) {
  let alarm;
  const late = new Promise((_, reject) => {
    alarm = setTimeout(() => reject(new Error('The time ran out. Pass --seconds for more.')), milliseconds);
  });
  await Promise.race([Promise.resolve().then(run), late]).catch(error =>
    side.failures.push((error?.stack ?? String(error)).split('\n').slice(0, 2).join(' | '))
  );
  clearTimeout(alarm);
  // Everything that is asked of the page from here on waits for it to answer.
  if (await side.breakOff())
    side.failures.push('The page no longer answered, as when a loop of the game never ends. It was broken off.');
}

/**
 * Tells which resource of the game a sound is, by the hash of its file. Where several files hold the same it is the one
 * whose name the page asked for, and a list of them where the name does not tell either.
 */
export function nameSounds(owner, resources) {
  const files = new Map();
  for (const { name, type, file } of resources)
    if (file && (type === 'sound' || SOUND.test(file)) && isFile(path.join(owner, file))) {
      const sha256 = hash(fs.readFileSync(path.join(owner, file)));
      files.set(sha256, [...(files.get(sha256) ?? []), { name, file: path.basename(file) }]);
    }
  return (sha256, asked) => {
    const same = files.get(sha256) ?? [],
      exact = same.filter(one => one.file === withoutQuery(asked)),
      names = (exact.length ? exact : same).map(one => one.name);
    return names.length > 1 ? names : names[0];
  };
}

const plural = (number, one, many = one + 's') => `${number} ${number === 1 ? one : many}`;

/** What a person or an agent reads first in the folder, in English or in Chinese. */
export function readme(ledger, chinese = false, shaders = []) {
  const { migrate, engine, page, modules, units, skins, resources, drawn, missing, outside, stops, play } = ledger,
    say = (english, words) => (chinese ? words : english),
    all = units.flatMap(unit => unit.does.map(one => ({ ...one, file: unit.file }))),
    // Of a build that somebody else compiled, nothing tells which code ran.
    isCounted = all.some(one => one.ran !== undefined),
    reached = all.filter(one => one.ran).length,
    ran = isCounted
      ? say(`The run came to ${reached} of them.`, `运行时走到了其中 ${reached} 件。`)
      : say('Nothing tells which of them the run came to.', '看不出运行时走到了哪几件。'),
    silent = isCounted ? all.filter(one => !one.ran && !one.unused) : [],
    heard = new Set(play?.sounds.flatMap(one => one.resource)),
    unused = resources.filter(one => !one.uses.length && !['json', 'sheet', 'text', 'font'].includes(one.type)),
    size = `${page['content-width'] ?? '?'}x${page['content-height'] ?? '?'}`,
    fps = page['frame-rate'] ?? 30;
  const lines = [
    say('English | [简体中文](README.zh-CN.md)', '[English](README.md) | 简体中文'),
    '',
    say('# What the original game does', '# 原作会做的事'),
    ''
  ];
  const section = (title, about, rows, most = 200) => {
    if (!rows.length) return;
    lines.push(`## ${title}`, '', about, '', ...rows.slice(0, most));
    const more = rows.length - most;
    if (more > 0) lines.push(say(`- … and ${more} more in ledger.json`, `- 还有 ${more} 条，见 ledger.json`));
    lines.push('');
  };
  lines.push(
    say(
      `Egret ${engine ?? 'of an unknown version'}, stage ${size}, scale mode ${page['scale-mode'] ?? 'unknown'}, ${fps} frames a second${modules.length ? `, modules ${modules.join(', ')}` : ''}.`,
      `白鹭 ${engine ?? '（版本不明）'}，舞台 ${size}，缩放模式 ${page['scale-mode'] ?? '不明'}，每秒 ${fps} 帧${modules.length ? `，模块 ${modules.join('、')}` : ''}。`
    ),
    '',
    units.length
      ? say(
          `${plural(units.length, 'unit')} of code do ${plural(all.length, 'thing')} that a player may notice.${play ? ` ${ran}` : ''}`,
          `${units.length} 个代码单元一共做 ${all.length} 件玩家可能察觉的事。${play ? ran : ''}`
        )
      : say('The sources are not here, so nothing tells what the code does.', '这里没有源码，所以看不出代码做了什么。'),
    say(
      `There are ${plural(skins.length, 'skin')} and ${plural(resources.length, 'resource')}.`,
      `皮肤 ${skins.length} 份，资源 ${resources.length} 个。`
    ),
    '',
    say('| File | What it holds |', '| 文件 | 内容 |'),
    '| --- | --- |',
    say(
      '| `ledger.json` | Every class with what it does, every skin, every resource and who uses it, and every call to scripts of others. `ran` says whether the run reached a thing. `inner` holds what only ties the old program together. `rest` names functions that no entry speaks of |',
      '| `ledger.json` | 每个类和它做的事、每份皮肤、每个资源和用到它的地方，以及对第三方脚本的每次调用。`ran` 表示运行时有没有走到这件事。`inner` 是只把旧程序各部分连起来的事。`rest` 是没有条目讲到的函数 |'
    ),
    say(
      '| `design/ledger.json` | The same things to be filled in. `rewrite` takes it along into the new project. Say there of each unit and thing where it went |',
      '| `design/ledger.json` | 同样这些事，留好了填写的地方。`rewrite` 会把它带进新工程，在那里写明每个单元、每件事去了哪里 |'
    ),
    say(
      '| `skins.json` | Every skin as a tree: places, states, bindings and motions |',
      '| `skins.json` | 每份皮肤的结构树：位置、状态、绑定和动画 |'
    )
  );
  if (shaders.length)
    lines.push(
      say(
        '| `shaders.json` | Every shader of the game with its source, its numbers and how they moved. `shaders/` holds the picture that each was given |',
        '| `shaders.json` | 游戏自己的每个着色器：源码、参数和参数的变化。`shaders/` 里是交给它们处理的图 |'
      )
    );
  if (play)
    lines.push(
      say(
        '| `pictures/` | What the game showed. Beside each picture, a `.txt` names every visible object with its place, words, picture and effects. The `.json` holds the same for programs |',
        '| `pictures/` | 游戏显示过的画面。每张图旁边的 `.txt` 列出看得见的每样东西，写明位置、文字、图片和效果。`.json` 是同样的内容，给程序用 |'
      )
    );
  if (migrate)
    lines.push(
      say(
        '| `original/web/` | The original, compiled and ready to run on a web server. Opened by itself it is drawn by Egret 7, as after `port`; the pictures here and `review` show it as its own renderer draws it |',
        '| `original/web/` | 编译好的原作，放在网页服务器上就能运行。直接打开时，画面由白鹭 7 来画，和 `port` 的结果一样；这里的图和 `review` 用的是它自己的渲染器 |'
      )
    );
  if (drawn.length)
    lines.push(
      say(
        `| \`drawn/\` | ${plural(drawn.length, 'picture')} that the original cuts or draws by itself while it runs. No list of resources holds them |`,
        `| \`drawn/\` | 原作运行时自己切出或画出的 ${drawn.length} 张图，没有一份资源清单列着它们 |`
      )
    );
  lines.push('');
  section(
    say('What stops it from running', '为什么跑不起来'),
    say(
      'The sources, skins and resources were read. Settle these, and study it again: the rewrite can only be compared with a game that runs.',
      '源码、皮肤和资源都读到了。先解决下面这些，再运行一次 `study`：只有跑得起来的游戏，才能拿来和重写版对照。'
    ),
    stops.map(one => `- ${one.path}: ${one.message}`)
  );
  section(
    say('What the build says', '编译时的提示'),
    say(
      'It chose, changed or left out these, or could not read them. The game that players know may differ there.',
      '编译时替你选定、改动或略过了下面这些，或者读不了它们。玩家手里的版本在这些地方可能不一样。'
    ),
    ledger.notes.map(one => (one.path === '.' ? `- ${one.message}` : `- ${one.path}: ${one.message}`))
  );
  section(
    say('Pictures', '画面'),
    say('What the steps kept.', '按步骤留下的画面。'),
    (play?.scenes ?? []).map(one =>
      say(
        `- [${one.name}](<${one.picture}>) after ${plural(one.frame, 'frame')}${one.outline ? `, [objects](<${one.outline}>)` : ''}`,
        `- [${one.name}](<${one.picture}>)，第 ${one.frame} 帧以后${one.outline ? `，[画面上的东西](<${one.outline}>)` : ''}`
      )
    )
  );
  if (play) {
    section(
      say('Not reached yet', '还没走到的地方'),
      say(
        'The run never came here, as far as the tool can tell. Write steps that do, or the rewrite cannot be compared at these places.',
        '就工具所知，运行时从来没有走到这里。请写步骤走到这些地方，否则重写以后没法对照。'
      ),
      [
        ...silent.map(one => {
          const doubt = one.ran === undefined ? say(' (nothing tells whether it ran)', '（看不出有没有走到）') : '';
          return `- ${one.file}:${one.line} ${one.kind}: ${one.what.slice(0, 140)}${doubt}`;
        }),
        ...skins
          .filter(one => !one.seen.length)
          .map(one => say(`- ${one.file} was never on the screen`, `- ${one.file} 从来没有显示出来`))
      ]
    );
    section(
      say('Sounds that were not heard', '没有听到的声音'),
      say('No step came to where these play.', '没有步骤走到播放它们的地方。'),
      resources.filter(one => one.type === 'sound' && !heard.has(one.name)).map(one => `- ${one.name}`)
    );
    section(
      say('Addresses that gave nothing', '没有取到东西的网址'),
      say(
        'The game asked these while it was played. What it gets from there is missing in the pictures. A steps file can give the game an invented answer, and later the same one to both games.',
        '玩的时候，游戏去这些网址取过东西。从那里取的，画面上都没有。可以在步骤脚本里给它假数据，以后对照时也给两边同样的。'
      ),
      (play.unanswered ?? []).map(address => `- ${address}`)
    );
  }
  section(
    say('Shaders of its own', '自定义着色器'),
    say(
      'Each `egret.CustomFilter` with what becomes of it. `rewrite` writes it to `src/shaders/`; `shaders.json` holds its source, its numbers and how they moved.',
      '每个 `egret.CustomFilter` 和它的转换结论。`rewrite` 会把它写进 `src/shaders/`；`shaders.json` 里有源码、参数和参数的变化。'
    ),
    shaders.flatMap(one => shaderNotes(one, say))
  );
  section(
    say('Nothing calls these', '没有代码用到的'),
    say(
      'No other code of the game names the functions or classes that hold these. Look before you write them anew: what a player can never come to may be dropped.',
      '游戏里没有别的代码提到它们所在的函数或类。重写之前先看一眼：玩家永远走不到的，可以不做。'
    ),
    all.filter(one => one.unused).map(one => `- ${one.file}:${one.line} ${one.kind}: ${one.what.slice(0, 140)}`)
  );
  section(
    say('Scripts of others', '第三方脚本'),
    say(
      'The game calls these. A library that the page loads comes along into the rewrite. What only a platform has, such as `wx`, does not.',
      '游戏调用了这些。页面加载的脚本库会带进新工程。只有平台才有的，例如 `wx`，带不过去。'
    ),
    outside.map(one => {
      const uses = Object.entries(one.uses).map(([member, where]) => `${member} (${where.join(', ')})`);
      return say(`- \`${one.name}\` from ${one.from}: `, `- \`${one.name}\`，来自 ${one.from}：`) + uses.join('; ');
    })
  );
  section(
    say('Resources that are missing', '缺少的资源'),
    say('Skins name these, but no list holds them.', '皮肤里写了这些名字，但没有一份清单列着它们。'),
    missing.map(one => say(`- ${one.name} in ${one.where.join(', ')}`, `- ${one.name}，写在 ${one.where.join('、')}`))
  );
  section(
    say('Resources that nothing names', '没有被提到的资源'),
    say(
      'Neither the sources nor the skins name these. Data files may.',
      '源码和皮肤都没有写到它们的名字。数据文件里可能写了。'
    ),
    units.length ? unused.map(one => `- ${one.name}`) : []
  );
  section(
    say('Trouble', '出错的地方'),
    say('These parts could not be read, or went wrong while the game ran.', '下面这些没能读懂，或者游戏运行时出了错。'),
    [...ledger.problems, ...(play?.failures ?? []), ...(play?.errors ?? [])].map(one => `- ${one}`)
  );
  return lines.join('\n').trimEnd() + '\n';
}

/** The ledger that a rewrite fills in: for every unit and everything it does, where it went and what became of it. */
export function blankLedger(units) {
  const blank = { at: '', status: '', note: '' };
  return {
    schemaVersion: 1,
    about:
      'at: where it is now: a file of the rewrite, file:line, or file#words that stand in it, such as the name of a function, which stay right as lines move; several with commas between them. status: done, changed (note: what is different and why) or dropped (note: why). A dropped unit settles everything in it. differences: what `review` calls different and is so on purpose, by the name of the screen, the sound or the value in its report, each with the reason.',
    differences: {},
    units: Object.fromEntries(
      units
        .filter(unit => unit.kind !== 'adapter')
        .map(({ id, does }) => [
          id,
          {
            ...blank,
            does: Object.fromEntries(
              does.map(one => [
                one.id,
                { what: one.what, ...blank, ...(one.unused && { note: 'Nothing calls it in the original.' }) }
              ])
            )
          }
        ])
    )
  };
}

const textsOf = owner =>
  keysUnder(owner).filter(key => /\.(?:ts|exml|json|xml|txt)$/.test(key) && !NOT_SKINS.test(key));

/** Tells whether the project itself holds some words, and neither chance nor a player has put them together. */
function holdsWords(owner) {
  const all = textsOf(owner)
      .map(key => fs.readFileSync(path.join(owner, key), 'utf8'))
      .join('\n')
      .replace(/\\n|\s+/g, ' '),
    known = new Map();
  return text => {
    if (!known.has(text)) known.set(text, all.includes(text));
    return known.get(text);
  };
}

/** Words of the project that may name a picture that no list holds. Those of the sources and skins come first. */
function wordsOf(owner, known) {
  const files = textsOf(owner),
    isData = key => Number(!/\.(?:ts|exml)$/.test(key));
  return namesToAsk(
    files.sort((one, other) => isData(one) - isData(other)).map(key => fs.readFileSync(path.join(owner, key), 'utf8')),
    known
  );
}

/** What the page tells the engine about the game, once its scripts have run. */
function pageSettings() {
  const player = document.querySelector('.egret-player');
  return Object.fromEntries(
    [...(player?.attributes ?? [])].flatMap(({ name, value }) =>
      name.startsWith('data-') ? [[name.slice('data-'.length), value]] : []
    )
  );
}

/**
 * The settings of a page as it tells them. Where a script puts them together, its source holds pieces of code in their
 * place: then it is what the page said when it `ran`, or nothing.
 */
export function settingsOf(written, ran = {}) {
  const isCode = value => /["'`+<>(){}$]/.test(value);
  return Object.fromEntries(
    Object.entries({ ...ran, ...written }).flatMap(([name, value]) => {
      const told = isCode(value) ? ran[name] : value;
      return told === undefined ? [] : [[name, told]];
    })
  );
}

/** Opens the original. Where its page does not open there is nothing to play. */
async function openOriginal(browser, shared) {
  const side = await openSide(browser, 'old', { ...shared, classic: true });
  if (!side.failures.length) return side;
  await side.close();
  throw new Error(side.failures[0]);
}

/** Plays the original once and keeps pictures of what it shows, what it plays and which of its code ran. */
async function playOnce(
  browser,
  { run, name, storage, isFound },
  { options, several, out, start, keys, words, ...shared }
) {
  const milliseconds = (options.seconds ?? 300) * 1000,
    counted = [],
    scenes = [],
    shaders = [];
  const count = page => page.coverage.startJSCoverage({ resetOnNavigation: false });
  const side = await openOriginal(browser, {
    ...{ ...shared, view: viewOf(options.view, start), density: options.density ?? 1 },
    ...{ language: options.language ?? 'zh-CN', control: controlOf(options, storage), milliseconds, keys },
    ...{ out: path.join(out, 'pictures'), prefix: '' },
    // `level` may have a picture `2-start`, and `level-2` one called `start`.
    fileOf: label => shared.fileOf(several ? `${name}: ${label}` : label),
    async before(page) {
      await preparePage(page);
      await page.addInitScript(watchShaders);
      // A way that only holds with the luck of the exploration would not hold in the new game either.
      if (isFound) await page.addInitScript(turnChance);
      await count(page);
    }
  });
  const sounds = listenTo(side),
    { shot, reload } = side;
  /** What each page saw of shaders, with the pictures that they were given. */
  let pictures = [];
  const takeShaders = async () => pictures.push(...((await side.page.evaluate(pictureShaders).catch(() => [])) ?? [])),
    keepShaders = async () => {
      await takeShaders();
      const told = (await side.page.evaluate(tellShaders).catch(() => [])) ?? [];
      if (told.length) shaders.push({ ...(several && { steps: name }), told, pictures });
      pictures = [];
    };
  const stopCount = async () => counted.push(...(await side.page.coverage.stopJSCoverage().catch(() => [])));
  // Loading the page anew forgets what ran in it, so the browser is asked before.
  side.reload = async to => {
    await stopCount();
    await keepShaders();
    await count(side.page);
    await reload(to);
  };
  side.shot = async label => {
    await shot(label);
    const [taken, file] = [...side.pictures].at(-1),
      told = await side.page.evaluate(describeStage, keys);
    const scene = {
      name: several ? `${name}: ${taken}` : taken,
      picture: `pictures/${path.basename(file)}`,
      frame: side.frames
    };
    if (told) {
      scene.outline = scene.picture.replace(/\.png$/, '.txt');
      fs.writeFileSync(path.join(out, scene.outline), outline(told));
      fs.writeFileSync(file.replace(/\.png$/, '.json'), JSON.stringify(told));
      const worn = new Set();
      (function collect(node) {
        worn.add(node.class);
        for (const name of [node.skin, node.skinName]) if (name) worn.add(name);
        node.children?.forEach(collect);
      })(told.tree);
      scene.shows = [...worn];
    }
    scenes.push(scene);
    await takeShaders();
    for (const frames of LATER) await side.step(frames);
  };
  await playSide(
    side,
    () =>
      run
        ? run(playerOf(side))
        : tour([side], {
            turns: options.turns ?? 24,
            seed: options.seed ?? 7,
            until: Date.now() + milliseconds,
            done: []
          }),
    milliseconds
  );
  await stopCount();
  await keepShaders();
  // Whether a number moves by the frame or by the time shows once frames take longer. The game is over by now.
  if (shaders.at(-1)?.told.some(one => one.samples.length > 1)) {
    const longer = await side.page.evaluate(watchPace).catch(() => []);
    for (const [index, { samples }] of longer.entries()) shaders.at(-1).told[index].pace = samples;
  }
  const settings = await side.page.evaluate(pageSettings).catch(() => ({}));
  const { failures, frames, egret } = side,
    errors = [...side.errors.values()],
    unanswered = [...side.unanswered],
    // Code of the game answers this, so it is asked when all else is noted.
    drawn = await side.page.evaluate(drawnPictures, words).catch(() => []);
  await side.close();
  return {
    ...{ shaders, scenes, counted, frames, errors, unanswered, drawn, settings, engine: egret },
    sounds: sounds.map(one => ({ ...(several && { steps: name }), ...one })),
    failures: failures.map(one => (several ? `${name}: ${one}` : one))
  };
}

/** Plays every steps file in a page of its own, as a player who comes for the first time. */
async function play(options, steps, shared) {
  const servers = [],
    runs = steps.length ? steps : [{ name: 'tour' }],
    browser = await openBrowser(options, 'gpu'),
    live = options.live && createLive(options.live),
    fileOf = createFileNames();
  fs.mkdirSync(path.join(shared.out, 'pictures'));
  let played;
  try {
    played = await abreast(runs, (one, index) => {
      options.tell?.(`Playing ${one.name} (${index + 1} of ${runs.length})`);
      return playOnce(browser, one, {
        ...shared,
        options,
        servers,
        fileOf,
        several: runs.length > 1,
        query: queryOf(options, one.query),
        live: live?.way(index, runs.length, one.frames)
      }).catch(({ message }) => ({
        // As when a page never finishes loading. What the others saw and what was read stay.
        ...{ scenes: [], sounds: [], counted: [], drawn: [], shaders: [], errors: [], unanswered: [], frames: 0 },
        failures: [`${one.name}: ${message.split('\n')[0]}`]
      }));
    });
  } finally {
    for (const server of await Promise.all(servers)) server.close();
    await browser.close().catch(() => {});
  }
  const all = name => played.flatMap(one => one[name]),
    drawn = new Map(all('drawn').map(one => [one.name, one]));
  return {
    ...{ scenes: all('scenes'), sounds: all('sounds'), shaders: all('shaders') },
    counted: played.map(({ counted }, i) => ({ steps: runs[i].name, counted })),
    drawn: [...drawn.values()].map(({ name, width, height, png }) => {
      const file = `drawn/${fileOf(name)}.png`;
      fs.mkdirSync(path.join(shared.out, 'drawn'), { recursive: true });
      fs.writeFileSync(path.join(shared.out, file), Buffer.from(png, 'base64'));
      return { name, file, size: [width, height] };
    }),
    ...{ errors: [...new Set(all('errors'))], failures: all('failures') },
    unanswered: [...new Set(all('unanswered'))],
    ...{ frames: played.reduce((sum, one) => sum + one.frames, 0), engine: played.find(one => one.engine)?.engine },
    settings: played[0]?.settings
  };
}

/**
 * Has the tool find its own ways through the original, writes them into `steps/` and gives them as steps to play. The
 * folder is not there when it found none.
 */
async function explore(options, { out, root, start, keys, holds }) {
  const servers = [],
    milliseconds = (options.explore ?? 180) * 1000,
    live = options.live && createLive(options.live),
    browser = await openBrowser(options, 'gpu');
  let found;
  try {
    found = await exploreGame({
      ...{ milliseconds, live, holds, pause: LATER.reduce((sum, frames) => sum + frames) },
      tell: line => options.tell?.(`Exploring: ${line}`),
      open: () =>
        openOriginal(browser, {
          live: live?.way(0, 1, 0),
          ...{ root, out, servers, keys, milliseconds, fileOf: createFileNames() },
          ...{ view: viewOf(options.view, start), density: options.density ?? 1 },
          ...{ language: options.language ?? 'zh-CN', control: controlOf(options), query: queryOf(options) },
          before: preparePage
        })
    });
  } finally {
    for (const server of await Promise.all(servers)) server.close();
    await browser.close().catch(() => {});
  }
  const files = found.files.map(({ name, text }) => {
    const file = path.join(out, 'steps', `${name}.mjs`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  });
  const { screens, left, trouble, dropped } = found;
  return {
    steps: (await loadSteps(files, 'STUDY_INPUT')).map(one => ({ ...one, isFound: true })),
    told: {
      screens: screens.map(one => ({
        name: one.title,
        parts: one.parts,
        presses: one.presses.size,
        deep: one.path.length
      })),
      ...{ files: found.files.map(({ name, screens: shows }) => ({ file: `steps/${name}.mjs`, screens: shows })) },
      ...{ left, trouble, dropped }
    }
  };
}

/** What kept the original from being played: what its build lacks, or a page that opened and never had a stage. */
export function stopsOf(stops, seen) {
  if (!seen || seen.scenes.some(one => one.outline)) return stops;
  const { scenes, errors = [], failures = [] } = seen,
    thrown = errors.find(one => /^(?:logged )?exception: /.test(one))?.replace(/^.*?: | \| .*$/g, ''),
    lacks =
      'parameters in its address, a login or a server. Give it those with `--query name=value`, once for each, or with a steps file, and study it again.',
    failed = failures.map(one => one.split(' | ')[0]).join(' '),
    why = thrown ? `It threw \`${thrown}\`.` : failed;
  let message;
  if (!scenes.length)
    message = failed
      ? `No picture of the game was taken. ${failed}`
      : 'The steps took no picture of the game. Put `await player.shot("start")` into them, with `await` in front of every call, and study it again.';
  else if (why) message = `The page opened, but no game came up in it. ${why} Often such a game lacks ${lacks}`;
  else
    message = `The page opened, but no game came up in it. The pictures show what it waits for: often it is ${lacks}`;
  return [...stops, { code: 'STUDY_NOT_BEGUN', path: 'index.html', message }];
}

/** Compiles the project into an original that runs without the classic tools, and whose scripts lead to the sources. */
async function buildOriginal(options, out) {
  let scripts = [];
  try {
    const { migrate, source, notes } = await portProject({
      ...options,
      out,
      maps: true,
      onScripts: found => (scripts = found)
    });
    return { migrate, source, notes, scripts, stops: [] };
  } catch (error) {
    // What keeps a game from running does not keep it from being read.
    if (error.code !== 'PORT_REFUSED' || error.details.problems.some(one => one.code === 'PORT_OUTPUT')) throw error;
    return {
      ...{ scripts, notes: error.details.notes },
      stops: error.details.problems.map(({ code, path: at, message }) => ({ code, path: at, message }))
    };
  }
}

export const studyProject = options => inNewFolder(options.out, 'STUDY_OUTPUT', out => studyInto(out, options));

async function studyInto(out, options) {
  const began = Date.now(),
    steps = await loadSteps(options.steps, 'STUDY_INPUT', options.confined),
    project = readClassicProject(options.source, options),
    { owner } = project;
  if (!project.kind) refuse('STUDY_SOURCE', project.problems[0].message, { problems: project.problems });
  if (isInside(owner, out)) refuse('STUDY_OUTPUT', 'Write the output outside the project.');
  const { compiler } = findCompiler(options.typescript, owner);
  if (!compiler && project.kind === 'project')
    refuse(
      'STUDY_TYPESCRIPT',
      'The sources are read with TypeScript 5. Run `npm install --save-dev typescript@5.9.3`, or pass --typescript with an installed package.'
    );
  const old = options.old && path.resolve(options.old);
  if (old && !isFile(path.join(old, 'index.html')))
    refuse('STUDY_INPUT', '--old is a folder with an index.html that runs.');
  // An option that does not fit is told now, and not when everything has been read.
  viewOf(options.view, {});
  storageOf(options.storage);
  const built = await buildOriginal(options, path.join(out, 'original'));
  fs.mkdirSync(out, { recursive: true });

  const page = project.page?.settings ?? {},
    { items, parts = new Map(), lists, problems } = readResources(owner),
    { skins, problems: broken } = readSkins(owner);
  const found =
    project.kind === 'project'
      ? readSources({ compiler, project, entry: page['entry-class'], resources: items, parts, skins })
      : { units: [], outside: [], uses: new Map(), problems: [], shaders: [] };
  const { themes, problems: unread } = readThemes(owner);
  linkSkins(found.units, skins, themes);
  const named = type => [...items.values()].filter(one => one.type === type).map(one => one.name),
    pictures = named('image'),
    fonts = [...items.values()].filter(one => one.type === 'font' || one.holds === 'font').map(one => one.name),
    web = old ?? path.join(out, 'original', 'web');
  let seen = null,
    explored;
  if (old || !built.stops.length)
    try {
      const keys = [...pictures, ...fonts, ...parts.keys()].filter(name => !name.includes('.'));
      if (options.explore) {
        explored = await explore(options, { out, root: web, start: page, keys, holds: holdsWords(owner) });
        steps.push(...explored.steps);
      }
      seen = await play(options, steps, {
        out,
        root: web,
        start: page,
        keys,
        words: wordsOf(owner, name => items.has(name) || parts.has(name))
      });
    } catch (error) {
      if (error.code !== 'COMPARE_BROWSER') throw error;
      built.stops.push({ code: error.code, path: 'browser', message: error.message });
    }
  const stops = stopsOf(built.stops, seen);

  // One check for each source. A build that somebody else compiled holds other text, and then nothing is known.
  const checks = new Map();
  for (const script of seen ? built.scripts : []) {
    const found = script.text.trim()
        ? seen.counted.map(one => ({ ...one, runs: countsOf(one.counted, script.text) }))
        : [],
      runs = found.flatMap(one => one.runs);
    if (runs.length && script.map)
      checks.set(
        script.source,
        createRunCheck({
          ts: compiler.ts,
          script,
          runs,
          names: found.flatMap(one => one.runs.map(() => one.steps)),
          source: fs.readFileSync(path.join(owner, script.source), 'utf8')
        })
      );
  }
  const shown = new Map();
  for (const scene of seen?.scenes ?? [])
    for (const name of scene.shows ?? []) shown.set(name, [...(shown.get(name) ?? []), scene.name]);
  for (const unit of found.units) {
    const ran = noteRuns(unit, checks);
    if (seen) unit.idle = unit.methods.filter(one => ran(one.probe) === false).map(one => one.name);
    delete unit.methods;
    if (seen && unit.class && unit.kind !== 'code') unit.seen = shown.get(unit.class) ?? [];
  }
  const inSkins = new Map();
  for (const skin of skins)
    for (const name of skin.sources) inSkins.set(name, [...(inSkins.get(name) ?? []), skin.file]);
  const resources = [...items.values()].map(({ list, ...one }) => {
    const uses = [...(found.uses.get(one.name) ?? []), ...(inSkins.get(one.name) ?? [])];
    return { ...one, uses: [...new Set(uses)].slice(0, 12) };
  });
  const soundOf = nameSounds(owner, resources);
  const drawn = seen?.drawn ?? [],
    known = name => items.has(name) || parts.has(name) || drawn.some(one => one.name === name) || /[\/{.]/.test(name);
  const ledger = {
    schemaVersion: 1,
    ...{ migrate: built.migrate ?? null, source: built.source ?? null, page: settingsOf(page, seen?.settings) },
    engine:
      project.version ?? seen?.engine ?? project.properties?.engineVersion ?? project.properties?.egret_version ?? null,
    modules: (project.properties?.modules ?? project.modules ?? []).map(one => one.name ?? one.module ?? one.key),
    stops,
    units: found.units,
    skins: skins.map(({ children, slots, changes, props, worn, ...one }) => ({
      ...{ ...one, size: [props.width ?? null, props.height ?? null], worn: [...(worn ?? [])] },
      seen: [...new Set([one.class, one.file].flatMap(name => shown.get(name) ?? []))]
    })),
    ...{ resources, drawn },
    missing: [...inSkins].filter(([name]) => !known(name)).map(([name, where]) => ({ name, where })),
    groups: lists,
    outside: found.outside,
    scripts: project.page?.scripts?.map(one => one.src),
    play: seen && {
      frames: seen.frames,
      scenes: seen.scenes.map(({ shows, ...one }) => one),
      sounds: seen.sounds.map(({ steps, at, name, loop, volume, sha256 }) => ({
        steps,
        at,
        name,
        loop,
        volume,
        resource: soundOf(sha256, name)
      })),
      ...{ errors: seen.errors, failures: seen.failures, unanswered: seen.unanswered }
    },
    ...(explored && { explored: explored.told }),
    ...{ notes: built.notes, problems: [...problems, ...broken, ...unread, ...found.problems] }
  };
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(out, name)), { recursive: true });
    fs.writeFileSync(path.join(out, name), text);
  };
  const shaders = combineShaders(found.shaders, gatherShaders(seen?.shaders ?? [])).map(({ png, ...one }) => {
    if (!png) return one;
    const picture = `shaders/${one.name}.png`;
    write(picture, Buffer.from(png, 'base64'));
    return { ...one, picture };
  });
  ledger.shaders = shaders.map(({ name, status, places }) => ({
    ...{ name, status },
    at: places.map(one => `${one.file}:${one.line}`)
  }));
  if (shaders.length)
    write('shaders.json', json({ schemaVersion: 1, frameRate: Number(ledger.page['frame-rate']) || 30, shaders }));
  write('ledger.json', json(ledger));
  write('design/ledger.json', json(blankLedger(found.units)));
  write('skins.json', json(skins.map(({ worn, ...one }) => one)));
  write('README.md', readme(ledger, false, shaders));
  write('README.zh-CN.md', readme(ledger, true, shaders));
  const all = found.units.flatMap(unit => unit.does);
  return {
    ...{ status: stops.length ? 'incomplete' : 'studied', out, stops, notes: built.notes },
    ...{ units: found.units.length, does: all.length },
    ...(seen && {
      ran: all.filter(one => one.ran === true).length,
      notRun: all.filter(one => one.ran === false).length,
      skinsSeen: ledger.skins.filter(one => one.seen.length).length,
      ...{ pictures: seen.scenes.length, drawn: drawn.length },
      failures: seen.failures
    }),
    ...(explored && { explored: explored.told }),
    ...(shaders.length && { shaders: shaders.map(({ name, status }) => ({ name, status })) }),
    ...{ skins: skins.length, resources: resources.length, outside: found.outside.map(one => one.name) },
    ...{ problems: ledger.problems, seconds: Math.round((Date.now() - began) / 100) / 10 }
  };
}
