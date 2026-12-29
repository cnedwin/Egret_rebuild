// SPDX-License-Identifier: Apache-2.0
/**
 * What `auto`, `guard` and `web` say to somebody who sits at a terminal: how they are used, how a run ended, and why one was
 * refused, in the language of that person. A program that calls them reads JSON instead.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIGRATE_VERSION } from '../compat/versions.mjs';
import { notShown, onlyWaits } from './words.mjs';

/** Whether to speak Chinese: the language of the game counts, or else that of the computer. */
export const speaksChinese = language => /^zh/i.test(language ?? Intl.DateTimeFormat().resolvedOptions().locale);

/** Refuses in both languages. `message` is what a program reads, and `chinese` what a person in China sees. */
export function refuseIn(code, message, chinese) {
  throw Object.assign(new Error(message), { code, chinese });
}

const beside = path.dirname(fileURLToPath(import.meta.url)),
  home = [beside, path.join(beside, 'auto')].find(folder => fs.existsSync(path.join(folder, 'page')));
/** A file of the workbench. The commands may be packed as one file, with `auto` beside it. */
export const pageOf = name => path.join(home, name);

/** A guide of this tool. It lies beside the file that the commands are packed as, and above this one in the sources. */
export function guideOf(name) {
  return [beside, path.dirname(beside)].map(folder => path.join(folder, name)).find(file => fs.existsSync(file));
}

/** What the page of codes tells about one: what it means and what to do, without its links and marks. */
function rowOf(code, page) {
  const file = code && guideOf(page),
    row =
      file &&
      fs
        .readFileSync(file, 'utf8')
        .split('\n')
        .find(line => line.startsWith(`| \`${code}\` |`));
  return row
    ?.split(/(?<!\\)\|/)
    .slice(2, 4)
    .map(cell =>
      cell
        .trim()
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replaceAll('`', '')
    );
}

/**
 * What a command of this tool said when it stopped, in both languages, with what the page of codes knows about it. The
 * command itself speaks English alone.
 */
export function withHelp(message, code) {
  const [, todo] = rowOf(code, 'DIAGNOSTICS.md') ?? [],
    [found, act] = rowOf(code, 'DIAGNOSTICS.zh-CN.md') ?? [];
  return [
    `${message}${todo ? `\nWhat to do: ${todo}` : ''}`,
    `${found ? `原因：${found}\n怎么办：${act}\n` : ''}原话：${message}`
  ];
}

/** A command that npm brought. PowerShell refuses the script of that name, unless somebody allowed scripts, but not this. */
const fromNpm = (name, system) => (system === 'win32' ? `${name}.cmd` : name);

/** How the user called this command, so that what it tells them to run next works as it stands. */
export const calledAs = (system = process.platform) =>
  process.env.npm_command === 'exec'
    ? `${fromNpm('npx', system)} --yes @egret/migrate@${MIGRATE_VERSION}`
    : fromNpm('egret-migrate', system);

/** How Egret Wing is started. */
export const startsWing = (system = process.platform) => `${fromNpm('npx', system)} --yes @egret/wing`;

/** How the folder of a project is opened in Egret Wing. Its home page keeps that folded away, at the very end. */
export const opensInWing = chinese =>
  chinese
    ? '点「项目主页」，展开最下面的「项目存放位置」，在「打开电脑上已有的游戏文件夹」那一行选好工程的文件夹，再点「打开」'
    : 'press 「项目主页」 (project home), unfold 「项目存放位置」 (where projects are kept) at its end, choose the folder of the project beside 「打开电脑上已有的游戏文件夹」 (open a game folder on this computer), and press 「打开」 (open)';

/** Words for a command that somebody copies into a terminal of this computer, which reads nothing of its own into them. */
export const quoted = (text, system = process.platform) =>
  system === 'win32'
    ? `"${text
        .replace(/“([^“”]*)”/g, '「$1」')
        .replace(/["“”„]/g, "'")
        .replace(/[$`%]/g, one => ({ $: '＄', '`': '｀', '%': '％' })[one])
        .replace(/\\+$/, '＼')}"`
    : `'${text.replaceAll("'", "'\\''")}'`;

/** The same for a file or a folder. On Windows none has a double quotation mark in its name. */
export function quotedPlace(place, system = process.platform) {
  if (system !== 'win32') return quoted(place, system);
  // Between double ones PowerShell would put something else in the place of these.
  return /[$`]/.test(place) ? `'${place.replaceAll("'", "''")}'` : `"${place}"`;
}

/** Each option with its value, and what it does. */
const OPTIONS = {
  auto: [
    [
      ['Often used', '常用'],
      ['--source <folder>', 'the old project, if it is not the folder you are in', '旧工程，不写就是当前文件夹'],
      ['--out <folder>', 'where the new project goes', '新工程放在哪里，不写就放在旧工程旁边'],
      ['--show', 'only look at the page of a migration, and change nothing', '只看这次迁移的网页，什么也不改'],
      ['--note <text>', 'a word for the AI, or something you want otherwise', '给写代码的 AI 留话，或者提新的要求'],
      [
        '--agent <name>',
        'use only this one: claude, codex or workbuddy. Repeat it for more',
        '只用这一种：claude、codex 或 workbuddy。可以写几次'
      ],
      ['--workers <2>', 'how many pieces are written at the same time', '同时写几块'],
      ['--steps <file>', 'a way through the game that you wrote yourself', '你自己写的一条走法'],
      ['--until plan', 'begin the project and stop before anything is written', '建好工程就停下，先不写'],
      ['--no-open', 'do not open the page in the browser', '不自动打开网页']
    ],
    [
      ['What the original needs to run', '原作要这些才能运行时'],
      ['--query <a=b>', 'a parameter in its address', '网址参数'],
      ['--storage <json>', 'a saved game', '一份存档'],
      ['--page <index.html>', 'another page to begin with', '换一个启动页'],
      [
        '--old <folder>',
        'a build that runs, if this tool is not to compile or find one itself',
        '一份能运行的旧版，不写就自己编译，或在工程里找'
      ],
      ['--classic-modules <folder>', 'a release of Egret 5 for modules it lacks', '缺少引擎模块时，从这份白鹭 5 里取'],
      ['--open-data-context <folder>', 'the ranking of friends of a WeChat game', '微信好友排行榜的目录'],
      ['--online', 'let both games reach the network', '让两个游戏能联网']
    ],
    [
      ['How it works', '怎样做'],
      [
        '--anyway',
        'go on though models in 3D or Spine animations stay behind',
        '有带不过来的 3D 模型或 Spine 动画，也照样做'
      ],
      ['--explore <900>', 'seconds in which it plays the original by itself', '自己玩原作的秒数'],
      ['--model <agent=model>', 'the model of an AI', '某个 AI 用的模型'],
      ['--effort <level>', 'how hard the AI thinks', 'AI 的思考深度'],
      ['--no-judge, --judge', 'without or with another AI that checks the code', '要不要另一个 AI 核对代码'],
      ['--no-scout, --scout', 'without or with an agent that looks for the rest', '要不要让 AI 去找漏掉的地方'],
      ['--turns <24>', 'the presses of the first way through the original', '第一条走法按多少下'],
      ['--view <720x1280>', 'the window', '窗口大小'],
      ['--density <1>', 'pixels of the screen for each one of the window', '屏幕的像素密度'],
      ['--seed <7>', 'another run of chance', '换一组随机数'],
      ['--backend <name>', 'webgpu or webgl2 for the new game', '新游戏用 webgpu 或 webgl2'],
      [
        '--codex-sandbox <kind>',
        'unelevated or elevated, on Windows',
        'Windows 上 Codex 沙箱的方式：unelevated 或 elevated'
      ]
    ],
    [
      ['The new project', '新工程'],
      ['--title <name>', 'its name', '名字'],
      ['--id <name>', 'its short name, in Latin letters', '英文短名'],
      ['--language <zh-CN>', 'its language, and that of this command', '语言，也是这条命令说的语言']
    ],
    [
      ['Places and tools', '位置和工具'],
      ['--run <folder>', 'where the state of the migration goes', '进度放在哪里'],
      ['--port <number>', 'the port of the page', '网页的端口'],
      ['--stay', 'keep the page open at the end', '做完以后网页仍然开着'],
      ['--executable <file>', 'the browser to use', '用哪个浏览器'],
      ['--wing <folder>', 'an Egret Wing of your own', '用你自己的 Egret Wing'],
      ['--engine <file>', 'the engine, `egret2d.mjs`', '引擎文件 egret2d.mjs'],
      ['--typescript, --esbuild, --playwright <module>', 'modules of your own', '用你自己的模块']
    ]
  ],
  guard: [
    [
      ['Options', '选项'],
      ['--project <folder>', 'the project, if it is not the folder you are in', '工程，不写就是当前文件夹'],
      [
        '--keep',
        'keep the game as it is now, and compare with that from then on',
        '把游戏现在的样子记下来，以后就和它比'
      ],
      [
        '--from <version>',
        'compare with this version in Git, and not with what was kept last',
        '和 Git 里的哪个版本比，不写就是上次记下的'
      ],
      ['--out <folder>', 'where the report goes', '报告放在哪里'],
      ['--no-open', 'do not open the report in the browser', '不自动打开报告'],
      ['--steps <file>', 'only this way through the game', '只走这一条走法'],
      [
        '--query <a=b>',
        'a parameter in its address. Unnamed, this and the next two are those of the migration',
        '网址后面带的参数，不写就和迁移时一样。下面两个也是'
      ],
      ['--storage <json>', 'a save to begin with', '一开始就有的存档'],
      ['--seed <7>', 'the seed of the random numbers', '随机数的种子'],
      ['--view <720x1280>', 'the window', '窗口大小'],
      ['--density <1>', 'pixels of the screen for each one of the window', '屏幕的像素密度'],
      ['--seconds <900>', 'the time for each game', '每一边最多玩多少秒'],
      ['--language <zh-CN>', 'the language of the game', '游戏的语言'],
      ['--backend <name>', 'webgpu or webgl2', 'webgpu 或 webgl2'],
      ['--online', 'let both versions reach the network', '让两个版本能联网'],
      ['--executable <file>', 'the browser to use', '用哪个浏览器'],
      ['--wing <folder>', 'an Egret Wing of your own', '用你自己的 Egret Wing'],
      ['--playwright <module>', 'a module of your own', '用你自己的模块']
    ]
  ],
  web: [
    [
      ['Options', '选项'],
      ['--project <folder>', 'the project, if it is not the folder you are in', '工程，不写就是当前文件夹'],
      ['--out <folder>', 'where the folder for your site goes', '做好的文件夹放在哪里，不写就放在工程旁边'],
      ['--wing <folder>', 'an Egret Wing of your own', '用你自己的 Egret Wing']
    ]
  ]
};
const ABOUT = {
  auto: me => [
    `Rewrites a game of Egret 5 or of Cocos Creator 3.8 as a project of Egret 7, from the first look to the last
comparison.

Run it in the folder of the old project:
  ${me} auto

The new project goes beside it, as <old project>-egret7. The old one is only read. You can watch in the browser, and
nothing waits for you. After a stop, the same command goes on from there.

A game of Cocos Creator has to run in a browser first. Make a build for Web Mobile with Debug ticked, in its editor.`,
    `把白鹭 5 或 Cocos Creator 3.8 的旧工程重写成白鹭 7 的新工程，从研究原作一直做到新旧对照。

在旧工程的文件夹里运行：
  ${me} auto

新工程放在它旁边，名字是 <旧工程>-egret7。旧工程只读，不会改动。进度在浏览器里看，中途不用回答什么。
停下以后，再运行同一条命令就从原来的地方继续。

Cocos Creator 的游戏要先有一份能在浏览器里玩的网页版：在编辑器里构建「Web 手机端」，并勾上「调试模式」。`
  ],
  guard: me => [
    `Plays the game as it is now against the one that was kept last, and shows what a player would notice.

Run it in the folder of the new project:
  ${me} guard

When all that it shows is as you want it, keep the game as it is now. The next look counts from there:
  ${me} guard --keep`,
    `让现在的游戏和上次记下的样子照同样的步骤各玩一遍，指出玩家会注意到什么。

在新工程的文件夹里运行：
  ${me} guard

它指出的变化都是你想要的，就把现在的样子记下来，下一次从这里比起：
  ${me} guard --keep`
  ],
  web: me => [
    `Makes a folder for your web site of the game as it is now. It holds what players need, and nothing else.

Run it in the folder of the new project:
  ${me} web

The folder goes beside the project, as <project>-web. Put all that is in it on your site.`,
    `把现在的游戏做成能放到网上的文件夹，里面只有玩游戏要用的文件。

在新工程的文件夹里运行：
  ${me} web

文件夹放在工程旁边，名字是 <工程>-web。把里面的全部文件传到你的网站上就行。`
  ]
};

/** What stands for a value, in Chinese. The others are examples. */
const VALUES = {
  ...{ folder: '文件夹', file: '文件', name: '名字', text: '话', number: '数字', version: '版本' },
  ...{ module: '模块', level: '程度', kind: '方式', agent: '名字', model: '模型' }
};
const inTheirWords = option => option.replace(/<[a-z=]+>/g, all => all.replace(/[a-z]+/g, one => VALUES[one] ?? one)),
  /** How many columns of a terminal a text takes. */
  columns = text => [...text].reduce((sum, one) => sum + (/[\u2e80-\uffef]/.test(one) ? 2 : 1), 0);

/** How `command` is used. `guide` is the file that tells the rest. */
export function helpOf(command, chinese, guide) {
  const n = chinese ? 1 : 0,
    lines = [ABOUT[command](calledAs())[n]];
  for (const [title, ...options] of OPTIONS[command]) {
    const list = options.map(([name, ...words]) => [chinese ? inTheirWords(name) : name, words[n]]),
      width = Math.min(30, Math.max(...list.map(([name]) => columns(name))) + 2);
    lines.push('', `${title[n]}${chinese ? '：' : ':'}`);
    for (const [name, words] of list) {
      const room = width - columns(name);
      lines.push(room > 0 ? `  ${name}${' '.repeat(room)}${words}` : `  ${name}\n  ${' '.repeat(width)}${words}`);
    }
  }
  return [...lines, '', chinese ? `全部说明：${guide}` : `The guide: ${guide}`].join('\n');
}

/** That files in the folder for a web site were changed by its owner, and are written anew now. */
export const overwrittenWords = names => [
  `You had changed these files there, and they are new now. Put your changes in again: ${names.join(', ')}`,
  `这些文件你在里面改过，现在换成了新的，你的改动要再加一次：${names.join('、')}`
];

/** Where everything is after `auto`, and what to do next. How it ended was told before. */
function endOfAuto({ status, project, run, web, overwritten, since, pieces, questions = [], aside = [] }, chinese) {
  if (!project) return '';
  const me = calledAs(),
    // What only waits for another one of them is no matter of its own. The page counts alike.
    asks = questions.filter(one => !one.answer).length + aside.filter(one => !onlyWaits(one, aside)).length,
    list = {
      planned: [
        [`${pieces?.all} pieces are planned in ${project}.`, `工程建好了，分成 ${pieces?.all} 块：${project}`],
        ['Run the same command without `--until plan` to have them written.', '去掉 --until plan 再运行，就开始写。']
      ],
      stopped: [[`What was done so far is in ${run}`, `已经做好的都在 ${run}`]]
    }[status] ?? [
      [`The new project: ${project}`, `新工程：${project}`],
      [`The report, for a browser: ${run}/report.html`, `结果报告，用浏览器打开：${run}/report.html`],
      ...(asks
        ? [
            [
              `${asks} ${asks === 1 ? 'thing waits' : 'things wait'} for your word there.`,
              `报告里有 ${asks} 处想请你看一眼。`
            ]
          ]
        : []),
      ...(web
        ? [
            [
              `To put the game on your web site, take all files in ${web}`,
              `想放到网上：把 ${web} 里的全部文件传到你的网站`
            ],
            ...(overwritten ? [overwrittenWords(overwritten)] : [])
          ]
        : []),
      [
        `To go on with the game: run \`${startsWing()}\`. On its page, ${opensInWing(false)}.`,
        `接着做这款游戏：运行 ${startsWing()}，在打开的网页里${opensInWing(true)}。`
      ],
      ['In the folder of the new project you can also run:', '在新工程的文件夹里还可以运行：'],
      ...[
        [
          'auto --note "…"',
          'Have the AI change something more, or answer what it asked',
          '让 AI 再改什么，或者回答它的问题'
        ],
        ['guard', 'After a change of your own, see what a player would notice', '自己改过以后，看看玩家会注意到什么'],
        ...(since
          ? [
              [
                `guard --from ${since.slice(0, 7)}`,
                'See what is otherwise than when all was done last',
                '看看和上一次做完时比，变了什么'
              ]
            ]
          : []),
        ['web', 'Make the folder for your web site anew', '改过以后，重新做一份能放到网上的文件夹']
        // The command has a line to itself, so that somebody may copy all of it.
      ].map(([command, en, zh]) => [`  ${en}:\n    ${me} ${command}`, `  ${zh}：\n    ${me} ${command}`])
    ];
  return list.map(both => both[chinese ? 1 : 0]).join('\n');
}

/** So many lines about one thing. The report has all of them. */
const LINES = 8,
  /** From so many megabytes on somebody hears what a report takes. */
  ROOM = 50;

/** What `guard` found, in a few lines: what is broken, what has changed, and what nobody has seen. */
function endOfGuard({ status, report, isNew, isKept, unchanged, web, megabytes: heavy = 0, at, ...told }, chinese) {
  const { changes = [], small = [], inner = [], after = [], stopped = [], unseen = [], errors = [], files = [] } = told,
    say = (en, zh) => (chinese ? zh : en),
    /** Whoever named the project was not in its folder, and is not there for the next command either. */
    command = rest => `${calledAs()} ${rest}${at === undefined ? '' : ` --project ${quotedPlace(at)}`}`,
    // The folder of all temporary files is not where anybody looks for some hundreds of megabytes.
    room =
      heavy > ROOM
        ? [
            say(
              `The folder of the report takes ${heavy} MB. Delete it once you have read it.`,
              `报告所在的文件夹占 ${heavy} MB，看完可以整个删掉。`
            )
          ]
        : [],
    some = (list, line) => [
      ...list.slice(0, LINES).map(one => `  ${line(one)}`),
      ...(list.length > LINES ? [say(`  … and ${list.length - LINES} more`, `  ……还有 ${list.length - LINES} 处`)] : [])
    ],
    all = list => list.reduce((sum, { ways }) => sum + ways.length, 0),
    // Two changes at one corner read alike. The report tells them apart.
    counts = Map.groupBy(changes, one => one.text),
    noticed = some([...counts], ([text, list]) => {
      const { size } = new Set(list.flatMap(one => one.screens));
      return size > 1 ? `${text}${say(` (${size} screens)`, `（${size} 幅画面）`)}` : text;
    }),
    halts = some(stopped, ({ why, ways }) => {
      const names = ways.slice(0, 2).map(one => `“${one}”`),
        more = ways.length - names.length;
      return `${why}${say(': ', '：')}${names.join(say(', ', '、'))}${more ? say(` and ${more} more`, `等 ${ways.length} 条`) : ''}`;
    });
  if (status === 'kept')
    return isNew
      ? [
          say('Kept. The next look counts from the game as it is now.', '记下了，下一次就和现在的样子比。'),
          ...(changes.length ? [say('What has changed for a player:', '玩家会注意到的变化：'), ...noticed] : []),
          ...(stopped.length
            ? [
                say(
                  'The game does not get to the end of some ways now. If the game itself is right, have your AI bring their steps in design/steps up to date:',
                  '有的走法现在走不完。如果游戏本身没有错，就让你的 AI 把 design/steps 里的步骤跟着改一下：'
                ),
                ...halts
              ]
            : []),
          ...(web
            ? [
                say(
                  `The folder for your web site, ${web}, holds the game as it was before. To make it anew: ${command('web')}`,
                  `能放到网上的文件夹 ${web} 还是改之前的样子。要重做一份：${command('web')}`
                )
              ]
            : [])
        ].join('\n')
      : say('Nothing has changed since it was kept last.', '和上次记下的一样，没有新的改动。');
  if (['same', 'close'].includes(status) && small.length)
    return [
      say(
        `No large change. ${small.length} small ${small.length === 1 ? 'difference' : 'differences'} to look at:`,
        `没有大的变化。有 ${small.length} 处小的不同，请看一眼：`
      ),
      ...some(small, ({ text }) => text),
      say(`The report, with pictures: ${report}`, `带图的报告：${report}`),
      ...room
    ].join('\n');
  if (['same', 'close'].includes(status))
    return [
      ...(files.length
        ? [say('All that was seen is as before.', '走到的地方都和改动前一样。'), notShown(files, chinese)]
        : [say('A player would notice no change.', '玩家不会注意到任何变化。')]),
      // Whoever has just had the AI change something wonders why nothing is said of it.
      ...(unchanged
        ? [
            say(
              'Nothing was changed since the game was kept last. What the AI changes for you is kept as soon as it is done.',
              '从上次记下以后，工程里没有新的改动。AI 照你说的改的，一改好就已经记下了。'
            ),
            ...(unchanged.since
              ? [
                  say(
                    `To see what it changed last: ${command(`guard --from ${unchanged.since}`)}`,
                    `想看它上次改了什么：${command(`guard --from ${unchanged.since}`)}`
                  )
                ]
              : [])
          ]
        : []),
      say(`The report: ${report}`, `报告：${report}`),
      ...room
    ].join('\n');
  const isBroken = stopped.length || errors.length,
    lesser =
      small.length && !changes.length && !isBroken
        ? [
            say(
              `No large change. ${small.length} small ${small.length === 1 ? 'difference' : 'differences'} to look at:`,
              `没有大的变化。有 ${small.length} 处小的不同，请看一眼：`
            ),
            ...some(small, ({ text }) => text)
          ]
        : [];
  return [
    ...lesser,
    ...(inner.length && !changes.length && !isBroken
      ? [
          say(
            `${lesser.length ? '' : 'The screen is as it was. '}The steps found this under another name: ${inner.map(one => one.join(' → ')).join(', ')}`,
            `${lesser.length ? '' : '画面没有变，只是'}步骤里要找的东西换了内部名字：${inner.map(one => one.join(' → ')).join('、')}`
          )
        ]
      : []),
    ...(errors.length ? [say(`The game reports an error now: ${errors[0]}`, `现在的游戏会报错：${errors[0]}`)] : []),
    ...(stopped.length
      ? [
          say(
            `On ${all(stopped)} ${all(stopped) === 1 ? 'way' : 'ways'} it stops halfway now:`,
            `有 ${all(stopped)} 条走法，现在走到一半就停下了：`
          ),
          ...halts
        ]
      : []),
    ...(changes.length
      ? [say('A player would notice this:', '玩家会注意到这些变化：'), ...noticed]
      : status === 'incomplete' && !lesser.length
        ? [
            say('What was seen is as before.', '看到的地方都和改动前一样。'),
            ...(files.length ? [notShown(files, chinese)] : [])
          ]
        : []),
    ...(after.length
      ? [
          say(
            `The ways that stop halfway show ${after.length} more differences, which mostly come from the same mistake.`,
            `停下的走法上还有 ${after.length} 处不同，多半是同一个毛病引起的。`
          )
        ]
      : []),
    ...(unseen.length
      ? [
          say(
            `${all(unseen)} ways end early, before the change and after it, so nobody has seen the rest of them: ${unseen[0].why}`,
            `有 ${all(unseen)} 条走法没有查完，改动前后都停在同一处：${unseen[0].why}`
          )
        ]
      : []),
    say(`The report, with pictures: ${report}`, `带图的报告：${report}`),
    ...room,
    ...(status === 'incomplete'
      ? []
      : [
          isBroken
            ? say(
                `Mend it and look again. Only if it is meant to be so: ${command('guard --keep')}`,
                `先修好，再查一遍。如果本来就要这样，就记下来：${command('guard --keep')}`
              )
            : isKept
              ? say('All of it is kept already, so there is nothing to write down.', '这些都已经记下了，不用再记。')
              : say(
                  `If this is what you wanted, keep it, and the next look counts from there: ${command('guard --keep')}`,
                  `这正是你想要的，就记下来，下一次从这里比起：${command('guard --keep')}`
                )
        ])
  ].join('\n');
}

/** What somebody has to know who puts the folder of `web` on a server. */
export const ONLINE = [
    [
      'Put all of its files on your web site. The game plays from any folder there, but not with a double click on this computer.',
      '把里面的全部文件传到你的网站上，放在哪个目录下都能玩。在自己电脑上双击 index.html 是打不开的。'
    ],
    [
      'Whoever played the old game has the save in the browser, which gives it only to the same web site. Put the new game there as well, and it is found.',
      '老玩家的存档在他们自己的浏览器里，只有同一个网站才读得到。新游戏放在老游戏所在的网站上，存档就接得上。'
    ],
    [
      'Phones need iOS 16.4, or a browser of October 2021 or later. On anything older the page says that it cannot run.',
      '玩家的苹果手机要 iOS 16.4 以上，别的手机要 2021 年 10 月以后的浏览器。更旧的打不开，网页上会说明。'
    ],
    [
      'The name, the icon and the few words about the game show when somebody shares or finds it. Look at them once before you publish. They are changed in Egret Wing.',
      '别人搜到或者分享游戏时，会看到它的名字、图标和简介。上线前看一眼，要改就在 Egret Wing 里改。'
    ]
  ],
  megabytes = bytes => (bytes / 1e6).toFixed(1);

const endOfWeb = ({ web, files, bytes, overwritten }, chinese) =>
  [
    [
      `The folder for your web site: ${web} (${files} files, ${megabytes(bytes)} MB)`,
      `能放到网上的文件夹：${web}（${files} 个文件，${megabytes(bytes)} MB）`
    ],
    ...(overwritten ? [overwrittenWords(overwritten)] : []),
    ...ONLINE
  ]
    .map(both => both[chinese ? 1 : 0])
    .join('\n');

/** What the terminal says at the end of a command, after what it told on the way. */
export const endOf = (command, report, chinese) =>
  ({ guard: endOfGuard, web: endOfWeb })[command]?.(report, chinese) ?? endOfAuto(report, chinese);
