// SPDX-License-Identifier: Apache-2.0
/**
 * What makes a finished migration a project that people go on with: a map from the old files to the new ones, how the
 * game is put together, how a change is checked, and an honest account of what was compared, what differs on purpose
 * and what nobody has seen yet.
 */
import fs from 'node:fs';
import path from 'node:path';
import { json } from '../inspect.mjs';
import { originOf } from '../origins/index.mjs';
import { chainOf } from './alike.mjs';
import { filesAt, readJson, textIn } from './gates.mjs';
import { acceptedIn, isPiece } from './jobs.mjs';
import { checkLedger, COURSES, coursesIn, keepCourses, notesOf, PLAY } from '../rewrite/review.mjs';
import { COMMON_GUIDE } from './prompts.mjs';
import { gather, mainReason, reportPage, reportText } from './report.mjs';
import { calledAs, opensInWing, quotedPlace, speaksChinese, startsWing } from './say.mjs';
import { toOwner, outcomeOf } from './words.mjs';

/** What stands around the text that the tool writes into a file. A second one in the same file has a name. */
const marksOf = name => [
  `<!-- written by egret-migrate auto${name ? `: ${name}` : ''} -->`,
  `<!-- /egret-migrate auto${name ? `: ${name}` : ''} -->`
];

/**
 * Puts text between two marks in a file, in the place of what stood there. What people wrote around it stays. The first
 * time it goes to the end, or with `isFirst` below the title.
 */
function putInto(file, text, { head = '', name, isFirst = false } = {}) {
  const known = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : head,
    marks = marksOf(name),
    own = `${marks[0]}\n\n${text.trim()}\n\n${marks[1]}`,
    from = known.indexOf(marks[0]),
    to = known.indexOf(marks[1]),
    [title] = isFirst ? (/^# .*\n/.exec(known) ?? []) : [];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    from >= 0 && to > from
      ? known.slice(0, from) + own + known.slice(to + marks[1].length)
      : title
        ? `${title}\n${own}\n\n${known.slice(title.length).trimStart()}`
        : `${known.trimEnd()}${known.trim() ? '\n\n' : ''}${own}\n`
  );
}

const cell = text => String(text).replaceAll('|', '\\|').replace(/\s+/g, ' ');

/** Whether an entry of the ledger says that the new game does it. */
const isThere = entry => entry?.status === 'done' || entry?.status === 'changed';

/** Everything that the ledger, the comparisons and the agents say about how the new game stands. */
export function accountOf({ run }, { project, blank }) {
  const filled = readJson(path.join(project, 'design/ledger.json')),
    ledger = checkLedger(blank.units, filled, textIn(project)),
    things = blank.units.flatMap(unit => unit.does.map(one => ({ ...one, file: unit.file, unit: unit.id }))),
    isWritten = one => [filled.units[one.unit], filled.units[one.unit]?.does?.[one.id]].every(isThere),
    walks = run.jobs.filter(one => !isPiece(one)),
    // What was not held against the original as it should have been, and why.
    unchecked = [
      ...run.jobs
        .filter(one => one.unread)
        .map(one => [
          `${one.id}: no other AI compared its code with the original`,
          `${one.id}：没有别的 AI 拿它的代码和原作核对过`
        ]),
      ...(walks.some(one => !one.asked)
        ? []
        : [
            [
              'No way through the game was compared: none plays to its end in the original',
              '一条走法都没有对照过：在原作里没有一条能走完'
            ]
          ]),
      ...walks
        .filter(one => one.leftOut?.length)
        .map(one => [
          `${one.title}: in this window the original itself does not get to the end of ${one.leftOut.join(', ')}`,
          `${one.title}：在这个窗口里原作自己也走不完 ${one.leftOut.join('、')}`
        ]),
      ...(walks.some(one => one.turned) || !walks.some(one => !one.asked)
        ? []
        : [
            ['No window was turned or pulled while the game ran', '玩到一半转屏、拉窗口大小：没有对照过，请自己试一试']
          ]),
      ...(run.shaders ?? [])
        .filter(one => one.status === 'not compared')
        .map(one => [`${one.name}: this shader was not compared`, `${one.name}：这个着色器没有对照过`])
    ],
    // What another agent found in the code at its last look, and nobody has seen mended.
    doubtful = run.jobs
      .filter(one => one.doubts?.length)
      .map(one =>
        one.confirms
          ? [
              `${one.id}: another AI found this, and it was still so when it was looked at once more: ${one.doubts.join(' ')}`,
              `${one.id}：另一个 AI 核对时挑出这些，后来回头再看还没有改好：${one.doubts.join(' ')}`
            ]
          : [
              `${one.id}: another AI still found this when it looked the second time, and nobody looked again after that: ${one.doubts.join(' ')}`,
              `${one.id}：第二次核对还挑出这些，之后改没改好没有人再核对过：${one.doubts.join(' ')}`
            ]
      ),
    // Nobody has seen these at work, in the old game or the new one.
    unseen = things.filter(one => one.ran === false),
    written = unseen.filter(isWritten);
  return {
    ...{ ledger, filled },
    differences: Object.entries({ ...filled.differences, ...acceptedIn(run) }).map(([name, why]) => ({ name, why })),
    seen: things.length - unseen.length,
    things: things.length,
    unseen: written,
    // What was left out cannot be tried by anybody.
    absent: unseen.length - written.length,
    ...{ unchecked, doubtful },
    walks,
    agreed: walks.filter(one => one.status === 'done').length,
    aside: run.jobs.filter(one => one.status === 'aside')
  };
}

/** What does the work of an old file now: the modules that its entries name, or why there are none. */
function placeOf(file, planned, { project, blank, filled }, say) {
  const units = blank.units.filter(one => one.file === file).map(one => filled.units[one.id] ?? {}),
    isFile = one => one && fs.existsSync(path.join(project, one)),
    named = units
      .flatMap(one => [one, ...Object.values(one.does ?? {})])
      .filter(isThere)
      .flatMap(one => filesAt(one.at)),
    modules = [...new Set([...named, ...(units.some(isThere) ? [planned] : [])])].filter(isFile);
  if (modules.length)
    return modules
      .slice(0, 4)
      .map(one => `\`${one}\``)
      .join(', ');
  const dropped = units.length && units.every(one => one.status === 'dropped') && units[0].note;
  return dropped ? `${say('left out', '不要了')}: ${cell(dropped)}` : say('not written yet', '还没有写');
}

function mapText({ run }, known, say) {
  const rows = run.jobs.filter(isPiece).flatMap(piece =>
    piece.files.map((file, n) => {
      const steps = piece.steps.slice(0, 4).map(one => `\`${one}\``);
      return `| ${placeOf(file, piece.places[n], known, say)} | \`${file}\` | ${piece.id} | ${steps.join(', ')} |`;
    })
  );
  return `# ${say('Where everything is', '什么在哪里')}

${say(
  'Each file of the old game, the module that does its work now, the part of the game it belongs to, and the steps in `design/steps` that go through it.',
  '旧游戏的每个文件、现在做这些事的模块、它属于游戏的哪一部分，以及 `design/steps` 里走得到它的步骤脚本。'
)}

| ${say('Module', '模块')} | ${say('Old file', '旧文件')} | ${say('Part', '部分')} | ${say('Steps', '步骤脚本')} |
| --- | --- | --- | --- |
${rows.join('\n')}
`;
}

/** How Egret Wing is started, for a file that goes with the project to computers of every kind. */
const WING = startsWing('any');

function guideText({ run, folder }, say, project) {
  const relative = path.relative(project, folder).split(path.sep).join('/'),
    study = `${relative}/${run.study.place}`,
    aside = run.jobs.filter(one => one.status === 'aside');
  return `${say('## Going on with this game', '## 怎样继续做这款游戏')}

${say(
  `${run.title} was a game of ${originOf(run).name[0]}. \`egret-migrate auto\` had it written anew for Egret ${run.engine}. No old engine and no imitation of it is in here: this is an ordinary project of Egret Wing.`,
  `${run.title} 原来是${originOf(run).name[1]} 的游戏，由 \`egret-migrate auto\` 用白鹭 ${run.engine} 重新写成。这里没有旧引擎，也没有模仿它的代码，就是一个普通的 Egret Wing 工程。`
)}

${say(
  `Egret Wing is the tool in which games of Egret 7 are made. It runs in the browser: start it with \`${WING}\`, ${opensInWing(false)}. There the game can be played, its interfaces, tables and pictures edited, and packages for phones, computers and mini games made.`,
  `Egret Wing 是做白鹭 7 游戏的工具，在浏览器里用：运行 \`${WING}\`，在打开的网页里${opensInWing(true)}。在里面可以试玩，改界面、数据表和图片，也可以做成手机、电脑上的安装包和小游戏。`
)}

${[
  say(
    '`docs/map.md` says where the work of each old file is done now.',
    '`docs/map.md` 写着每个旧文件做的事现在在哪里。'
  ),
  ...(fs.existsSync(path.join(project, COMMON_GUIDE))
    ? [
        say(
          `\`${COMMON_GUIDE}\` says what the common layer offers: screens, windows, rows, saved values, sounds. Use it, and do not write any of it again.`,
          `\`${COMMON_GUIDE}\` 写着公共层提供什么：画面、窗口、列表行、存档、声音。直接用它，不要再写一份。`
        )
      ]
    : []),
  say(
    '`src/parts` lists the parts of the game. A new screen or window is a module of its own, and `register()` of its part tells the common layer of it by name.',
    '`src/parts` 列着游戏的各个部分。新的画面或窗口是单独的模块，由它那一部分的 `register()` 按名字登记到公共层；加了新的部分，就在 `src/parts/index.ts` 里也写上它。'
  ),
  say(
    '`src/skins` holds the interfaces, `tables.json` the tables and `slots.json` the pictures and sounds. All three can be edited in Wing.',
    '界面在 `src/skins`，数据表在 `tables.json`，图片和声音在 `slots.json`。三样都可以在 Wing 里改。'
  ),
  say(
    '`design` is the memory of the move: the old sources, their pictures, the ledger and the steps. The game does not need it to run.',
    '`design` 是搬家的记录：旧代码、旧画面、台账和步骤脚本。游戏运行时用不到它。'
  )
]
  .map(one => `- ${one}`)
  .join('\n')}

${say('### After a change', '### 改动以后')}

${say(
  'Check the types and run the tests. Then `guard` plays the game along the steps in `design/steps`, as it is now and as it was in the last commit, and shows what a player would notice, with pictures. It says where its report is:',
  '先检查类型，再跑测试。然后 `guard` 照 `design/steps` 里的步骤，把现在的游戏和上次提交的游戏各玩一遍，列出玩家会注意到的变化，配上改动前后的图，并说出报告在哪里：'
)}

\`\`\`sh
npx --yes --package typescript@5.9.3 tsc -p .
node --test "tests/*.test.ts"
npx --yes @egret/migrate@${run.tool} guard --project .
\`\`\`

${say('`guard --from main` holds it against another version.', '`guard --from main` 是和别的版本对照。')}

${say('This makes the folder for a web server, beside the project:', '这一条在工程旁边做出能放到网上的文件夹：')}

\`\`\`sh
npx --yes @egret/migrate@${run.tool} web --project .
\`\`\`

${say(
  'A fresh clone has no `types/`, as Git does not keep it. Open the project once in Egret Wing first: that writes it, and without it every file has type errors.',
  '刚克隆下来的工程里没有 `types/`，Git 不保存它。先用 Egret Wing 打开一次工程，它会写出来；没有它，每个文件都会报类型错误。'
)}

${say(
  'What is meant to change shows up there too. When all of it is as it should be, have `guard --keep` commit it, and not `git commit`: the next look starts from there, and it also writes down what a later `auto` has to know. That is under which name the steps find a thing by now (`design/play.json`), and which screens differ from the original on purpose (`differences` in `design/ledger.json`).',
  '有意的改动也会列出来。都没有问题，就让 `guard --keep` 来提交，不要自己 `git commit`：下一次从那里比起，它还会写下以后 `auto` 要知道的事，就是步骤里找的东西现在叫什么（`design/play.json`），哪些画面是有意和原作不同的（`design/ledger.json` 的 `differences`）。'
)}

${say(
  'For a web server take the folder that `web` makes, and not the source ZIP of Egret Wing: that one holds all of the project, plays at the root of a site only, and stays empty where the server does not know `.mjs`.',
  '要放到网上，就用 `web` 做的文件夹，不要用 Egret Wing 的工程源码 ZIP：那一份带着整个工程，只能放在网站的根目录，服务器不认识 `.mjs` 时打开是空白的。'
)}

${say(
  'The steps have to keep up with the game. When a way ends early because something was moved, taken out or added on purpose, change its file in `design/steps`, or write a new one: a function that plays the game with `player.until`, `player.tapOn` and `player.shot`. The first line, a comment, says for people what the way is about.',
  '步骤要跟着游戏走。因为有意挪走、去掉或加上了什么，某条走法走到一半停下时，就改它在 `design/steps` 里的脚本，或者另写一份：一个函数，用 `player.until`、`player.tapOn`、`player.shot` 把游戏玩过去。第一行注释用一句人话说明这条走法是做什么的。'
)}

${say(
  `As long as the folder of the migration is there, this holds it against the original once more. The web pages are those that \`web\` makes: \`npx --yes @egret/migrate@${run.tool} review --study "${study}" --game "<web pages>" --project . --steps design/steps/<name>.mjs --out "<new folder>"\`. What the game does otherwise on purpose goes into \`differences\` of \`design/ledger.json\`.`,
  `迁移目录还在的时候，可以再和原作对照，网页目录就是 \`web\` 做出来的那个文件夹：\`npx --yes @egret/migrate@${run.tool} review --study "${study}" --game "<网页目录>" --project . --steps design/steps/<名字>.mjs --out "<新目录>"\`。有意和原作不同的地方写进 \`design/ledger.json\` 的 \`differences\`。`
)}
${
  aside.length
    ? `\n${say('### Not finished', '### 没有完成的')}\n\n${aside.map(one => `- ${one.id}: ${cell(one.why ?? '').slice(0, 300)}`).join('\n')}\n`
    : ''
}`;
}

/** What the new project is and what its owner does with it, for somebody who does not program. */
function readmeText({ run, folder }, say, project, web) {
  const does = `npx --yes @egret/migrate@${run.tool}`,
    beside = place => path.relative(project, place).split(path.sep).join('/'),
    block = command => `\n\n\`\`\`sh\n${command}\n\`\`\``;
  return `${say(
    `A game of Egret ${run.engine}. Egret Migrate had it written anew after the original, which was made with ${originOf(run).name[0]}.`,
    `这是一款白鹭 ${run.engine} 的游戏，由 Egret Migrate 照着原来的${originOf(run).name[1]} 版本重新写成。`
  )}

${say(
  'The commands below run in a terminal, in this folder. They need Node 26 or later. If Windows says that running scripts is disabled, write `npx.cmd` in place of `npx`.',
  '下面的命令都在终端里、这个文件夹里运行，需要 Node 26 或更新的版本。Windows 上如果提示“禁止运行脚本”，把 `npx` 换成 `npx.cmd`。'
)}

${say('## Play it and change it', '## 试玩和修改')}

- ${say(
    `In Egret Wing, the tool in which games of Egret 7 are made. There you play the game, edit its interfaces, pictures and tables, tell an AI what you want, and make packages for phones, computers and mini games. This command opens it in the browser:`,
    `用 Egret Wing。它是做白鹭 7 游戏的工具，在里面能试玩，改界面、图片和数据，跟 AI 说想改什么，也能做成手机、电脑上的安装包和小游戏。这条命令会在浏览器里打开它：`
  )}${block(WING).replaceAll('\n', '\n  ')}

  ${say(`This folder is the project. On the page, ${opensInWing(false)}.`, `这个文件夹就是工程。在网页里${opensInWing(true)}。`)}
- ${say('Have the AI change something:', '让 AI 改点什么：')}${block(`${does} auto --note ${say('"What you want"', '"想改什么"')}`).replaceAll('\n', '\n  ')}

  ${say(
    `This takes the folder \`${beside(folder)}\`. Where it is gone, or was never, as in a clone, tell the AI in Egret Wing instead, or have an agent of your own go by \`AGENTS.md\`.`,
    `它要用到 \`${beside(folder)}\` 这个文件夹。那个文件夹删掉了，或者这份工程是克隆来的，就在 Egret Wing 里跟 AI 说，或者让你自己的 Agent 照 \`AGENTS.md\` 改。`
  )}
- ${say(
    'After you changed something yourself, see what a player would notice. When all of it is as you want it, keep it with `guard --keep`:',
    '自己改过以后，看看玩家会注意到什么。都没问题，就用 `guard --keep` 记下来：'
  )}${block(`${does} guard`).replaceAll('\n', '\n  ')}

${say('## Put it on your web site', '## 放到网上')}

${
  web
    ? say(
        `All files in the folder \`${beside(web.folder)}\`, beside this one, go to your web site. After a change, make that folder anew:`,
        `旁边的 \`${beside(web.folder)}\` 文件夹里就是能放到网上的游戏，把里面的文件全部传到你的网站。改过游戏以后，重新做一份：`
      )
    : say(
        'This makes a folder with all that belongs on your web site:',
        '这条命令会做出一个文件夹，把里面的文件全部传到你的网站：'
      )
}${block(`${does} web`)}

${say('## What is in this folder', '## 文件夹里有什么')}

${[
  say('`src`: the code. The interfaces are in `src/skins`.', '`src`：代码，其中界面在 `src/skins`。'),
  say('`assets`, `slots.json`: the pictures and sounds.', '`assets` 和 `slots.json`：图片和声音。'),
  say('`tables.json`: the tables with prices, levels and texts.', '`tables.json`：数据表，比如价格、关卡和文字。'),
  say(
    '`design`: what the original looked like, and how both were compared. The game does not need it to run, `guard` does.',
    '`design`：原作的样子和新旧对照的记录。游戏运行时用不到，`guard` 要用。'
  ),
  say(
    '`AGENTS.md`, `docs/map.md`: for programmers and for an AI.',
    '`AGENTS.md` 和 `docs/map.md`：写给程序员和 AI 看的。'
  )
]
  .map(one => `- ${one}`)
  .join('\n')}

${say(
  `How the move went, with pictures of both games, is in \`${beside(path.join(folder, 'report.html'))}\`. Open it in a browser.`,
  `这次重写的结果报告，带新旧两边的画面，在 \`${beside(path.join(folder, 'report.html'))}\`，用浏览器打开。`
)}`;
}

/**
 * What the folder of a migration is, for whoever finds it beside the game and wonders. It is written as the run begins,
 * as its folders may have been moved since the last time.
 */
export function describeFolder({ run, folder }, chinese, project = run.options.out) {
  const say = (en, zh) => (chinese ? zh : en),
    again = `${calledAs()} auto --run ${quotedPlace(folder)}`,
    block = command => `\n\n  \`\`\`sh\n  ${command}\n  \`\`\``;
  putInto(
    path.join(folder, 'README.md'),
    `${say(
      `This is the record of a move: “${run.title}”, written anew for Egret ${run.engine} by Egret Migrate. The game itself is not in here. It is in \`${project}\`.`,
      `这里是搬家的工作记录：Egret Migrate 正在把「${run.title}」用白鹭 ${run.engine} 重新写一遍，或者已经写完了。游戏不在这里，在 \`${project}\`。`
    )}

- ${say(
      'How it went is in `report.html`, once all of it is written. Open it in a browser.',
      '写完以后，结果在 `report.html` 里，用浏览器打开。'
    )}
- ${say('To see the workbench, with every screen of both games:', '想看工作台，也就是看进度和新旧两边每一幅画面的那个网页：')}${block(`${again} --show`)}
- ${say('To go on after a stop:', '中途停下了，想接着做：')}${block(again)}
- ${say('To have the AI change something in the finished game:', '做完以后，还想让 AI 改点什么：')}${block(`${again} --note ${say('"What you want"', '"想改什么"')}`)}

${say(
  'It holds the pictures of the original, every comparison and the progress of the work. You may delete all of it once you want no more changes from the AI and need the report no longer. The game does without it. What goes with it is the comparison with the original.',
  '里面是原作的画面、每次新旧对照的图和工作进度。不再让 AI 改、也不用再看报告的时候，整个文件夹都可以删掉，不影响游戏；只是以后就不能再和原作对照了。'
)}${
  run.options?.storage
    ? say(
        ' Keep a copy of `storage.json` first: it is the save that the games were played with, and `guard` asks for it with `--storage`.',
        '删之前先把 `storage.json` 另存一份：它是试玩时带着的存档，以后运行 `guard` 要用 `--storage` 指出它。'
      )
    : ''
}`,
    { head: `# ${say('A migration', '迁移的工作记录')}\n` }
  );
}

/** Says at the top of the plan that it is done, and takes out what asks for lines that nobody has to write any more. */
function closePlan(file, { ledger }, say) {
  const isDone = !ledger.unfinished.length,
    text = fs.readFileSync(file, 'utf8'),
    without = text.replace(
      /\n## [^\n]*\n\n- (?:Nothing yet\. Add one line for each\.|还没有。以后每有一处，就加一行。)\n/,
      ''
    );
  if (without !== text) fs.writeFileSync(file, without);
  putInto(
    file,
    isDone
      ? say(
          'All of this is written by now. What stands below is the plan from the beginning, for reference. How to go on is in `README.md` and `AGENTS.md`.',
          '**下面这些已经全部写完了。** 这里留着的是开工时的计划，只作参考。怎样接着做，看 `README.md` 和 `AGENTS.md`。'
        )
      : say(
          'Most of this is written by now. What is left stands in `AGENTS.md`. What stands below is the plan from the beginning.',
          '下面这些大部分已经写完，还没有完成的写在 `AGENTS.md` 里。这里留着的是开工时的计划。'
        ),
    { name: 'status', isFirst: true }
  );
}

/** Notes for the page which decisions still tell something, in which words, and where to see what the owner asked for. */
function settleDecisions(run, things) {
  const { decisions = [], told = {} } = run,
    bestOf = one => chainOf(told, toOwner(one.text)).at(-1),
    isBest = one => bestOf(one) === toOwner(one.text),
    known = new Set();
  // Of those that somebody found to say the same, one is enough: the best, where that is a decision. What only looks alike
  // may be two things, and its owner may want to take back either.
  for (const one of decisions.toSorted((a, b) => isBest(b) - isBest(a))) {
    const thing = one.undone ? undefined : things.find(({ texts }) => texts.includes(toOwner(one.text))),
      best = bestOf(one),
      words = told[best]?.words ?? best;
    Object.assign(one, {
      hidden: !thing || Boolean(thing.yours) || known.has(best),
      words: words === one.text ? undefined : words
    });
    if (thing) known.add(best);
  }
  for (const job of run.jobs) {
    if (!job.asked || !job.met || job.screen) continue;
    job.look = things.find(one => one.wish === job.asked)?.screens[0];
  }
}

/** What the owner accepted on the page stands in the ledger from then on, so that no later comparison brings it up. */
function noteAccepted({ run }, project) {
  const accepted = acceptedIn(run);
  if (!Object.keys(accepted).length) return;
  const file = path.join(project, 'design/ledger.json'),
    ledger = readJson(file);
  ledger.differences = { ...ledger.differences, ...accepted };
  fs.writeFileSync(file, json(ledger));
}

/** What is as in the original by now stands so in the ledger too: whoever works on the game next goes by it. */
function settleLedger(project, entries = []) {
  const file = path.join(project, 'design/ledger.json'),
    ledger = readJson(file);
  let isSame = true;
  for (const { unit, thing, status, note } of entries) {
    const whole = ledger.units[unit],
      entry = thing ? whole?.does?.[thing] : whole;
    // What was left out names no place where it is now.
    if (status !== 'changed' || entry?.note !== note) continue;
    Object.assign(entry, { status: 'done', note: '' });
    isSame = false;
  }
  if (!isSame) fs.writeFileSync(file, json(ledger));
}

/** Gives the project the name that the game has by now, wherever it and its packages hold one. */
function nameProject(project, title) {
  const own = path.join(project, 'wing.project.json'),
    was = fs.existsSync(own) ? readJson(own).title : undefined;
  for (const [name, change] of [
    ['wing.project.json', one => (one.title = title)],
    ['wing.game.json', one => (one.title = title)],
    ['release.json', one => (one.name = { zh: title, en: title })]
  ]) {
    const file = path.join(project, name);
    if (!fs.existsSync(file)) continue;
    const held = readJson(file),
      before = json(held);
    change(held);
    if (json(held) !== before) fs.writeFileSync(file, json(held));
  }
  // The first line of each guide has the name as well.
  for (const name of ['README.md', 'AGENTS.md', 'design.md']) {
    const file = path.join(project, name);
    if (!was || !fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8'),
      named = text.replace(/^# .*/, line => line.replaceAll(was, () => title));
    if (named !== text) fs.writeFileSync(file, named);
  }
}

/** What may stand in the address of a game without telling anybody a secret: a short number, or a yes or no. */
const isPlain = one =>
  /^[\w-]+=(?:-?\d{1,6}|true|false|on|off|yes|no)$/i.test(one) &&
  !/key|token|pass|secret|auth|sign|session|user|uid|account|phone|code/i.test(one.split('=')[0]);

/**
 * Notes how the game was played, for a later `guard`: what stood in its address, its language and window, and the time
 * of day and its course on each way. The project may be shown to anybody, so it names what is not kept, and no more.
 */
function notePlay({ run, folder }, project) {
  const { query, storage, seed, language, view, density, backend, online } = run.options ?? {},
    asked = [query ?? []].flat().flatMap(one => one.split('&')),
    plain = asked.filter(isPlain),
    lacks = [
      ...asked.filter(one => !plain.includes(one)).map(one => one.split('=')[0]),
      ...(storage ? ['storage'] : [])
    ],
    given = Object.entries({
      ...(plain.length && { query: plain }),
      seed,
      language,
      view,
      density,
      backend,
      online
    }).filter(([, value]) => value !== undefined),
    migration = path.relative(project, folder),
    { names } = notesOf(project),
    { id } = run.origin ?? {};
  fs.mkdirSync(path.dirname(path.join(project, PLAY)), { recursive: true });
  fs.writeFileSync(
    path.join(project, PLAY),
    json({
      schemaVersion: 1,
      ...(id && id !== 'egret5' && { origin: id }),
      ...(!path.isAbsolute(migration) && { migration: migration.split(path.sep).join('/') }),
      ...(given.length && { with: Object.fromEntries(given) }),
      ...(lacks.length && { lacks }),
      ...(run.days && { days: run.days }),
      ...(names?.length && { names })
    })
  );
  keepCourses(path.join(project, COURSES), coursesIn(path.join(folder, path.basename(COURSES))));
}

/** Writes all of it into the project and the folder of the run. */
export async function handOver(state, { project, blank, language, web, check }) {
  const chinese = speaksChinese(language),
    say = (en, zh) => (chinese ? zh : en);
  // That takes some minutes. Until it is over nothing is written here: what changes meanwhile was changed by the owner.
  const { run } = state,
    gone = await check?.(accountOf(state, { project, blank }));
  noteAccepted(state, project);
  settleLedger(project, gone);
  const account = accountOf(state, { project, blank });
  if (run.renamed) nameProject(project, run.renamed);
  // Whoever gave it another name in Egret Wing finds that one in the report.
  else if (fs.existsSync(path.join(project, 'wing.project.json')))
    state.change(() => (run.title = readJson(path.join(project, 'wing.project.json')).title ?? run.title));
  notePlay(state, project);
  fs.mkdirSync(path.join(project, 'docs'), { recursive: true });
  putInto(path.join(project, 'docs/map.md'), mapText(state, { project, blank, filled: account.filled }, say));
  putInto(path.join(project, 'AGENTS.md'), guideText(state, say, project), { head: `# ${run.title}\n` });
  const design = path.join(project, 'design.md'),
    things = gather(run, account);
  state.change(() => settleDecisions(run, things));
  if (fs.existsSync(design)) closePlan(design, account, say);
  if (things.length && fs.existsSync(design))
    putInto(
      design,
      `## ${say('Different from the original on purpose, as it stands now', '有意和原作不同的地方（现在）')}\n\n${say('Every single reason is in `design/ledger.json`.', '逐条的理由在 `design/ledger.json` 里。')}\n\n${things.map(one => `- ${one.yours ? say('As it was asked for: ', '按要求改的：') : ''}${one.text}`).join('\n')}`
    );
  describeFolder(state, chinese, project);
  const site = await web?.();
  putInto(path.join(project, 'README.md'), readmeText(state, say, project, site), { head: `# ${run.title}\n` });
  state.change(() => {
    delete run.renamed;
    run.web = site;
    run.report = 'report.html';
    run.account = {
      ...{ settled: account.ledger.done + account.ledger.changed + account.ledger.dropped },
      ...{ entries: account.ledger.units + account.ledger.does, seen: account.seen, things: account.things },
      because: mainReason(things, outcomeOf(run).explained, chinese)
    };
  });
  const report = path.join(state.folder, run.report);
  fs.writeFileSync(path.join(state.folder, 'report.md'), reportText(state, account, things, chinese));
  fs.writeFileSync(report, reportPage(state, account, things, { project, chinese }));
  return report;
}
