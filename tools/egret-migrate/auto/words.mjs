// SPDX-License-Identifier: Apache-2.0
/**
 * What the migration says of itself, in English and in Chinese. The terminal and the page both take their words from
 * here, and the page loads this file by itself, so it imports nothing.
 */
const many = (count, one, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;

export const STAGE_WORDS = {
  tools: ['Tools', '准备工具'],
  study: ['Study the original', '研究原作'],
  scout: ['Look for the rest', '补探没走到的'],
  rewrite: ['Begin the project', '建立新工程'],
  write: ['Write and compare', '重写与对照'],
  'hand-over': ['Hand over', '交付']
};

export const STATUS_WORDS = {
  waiting: ['Waiting', '等待'],
  writing: ['Being written', '正在写'],
  checking: ['Being checked', '正在检查'],
  judged: ['Read by another agent', '另一个 Agent 在核对'],
  joining: ['Joining the game', '正在并入'],
  queued: ['Waits for its turn to be played', '排队等着对照'],
  playing: ['Both games play', '新旧同步对照中'],
  mending: ['Being mended', '正在修正'],
  done: ['Done', '完成'],
  aside: ['Set aside', '先放下了']
};

export const RUN_WORDS = {
  running: ['Running', '进行中'],
  planned: ['Planned', '计划已排好'],
  stopped: ['Stopped', '已停下'],
  failed: ['Failed', '出错了'],
  finished: ['Finished', '完成'],
  'needs you': ['Needs you', '需要你看一下']
};

const CAUSES = {
  quota: ['has used up its allowance', '的额度用完了'],
  busy: ['is asked too often', '请求太频繁，被限流了'],
  network: ['cannot reach its service', '连不上它的服务'],
  'signed-out': ['is not signed in', '还没有登录'],
  sandbox: ['cannot start its sandbox', '的沙箱启动不了'],
  disk: ['has no room left on the disk', '没有磁盘空间了']
};
const causeWords = (cause, n) => (CAUSES[cause] ?? ['cannot work at the moment', '暂时不能工作'])[n];

/** What hinders an agent, and what it said of that itself, such as the time from which it can go on. */
const hindrance = ({ agent, cause, why }, n) => {
  const said = why && (cause === 'quota' || !CAUSES[cause]) ? (n ? `（${why}）` : ` (${why})`) : '';
  return `${agent}${n ? '' : ' '}${n && /^[a-z]/i.test(causeWords(cause, n)) ? ' ' : ''}${causeWords(cause, n)}${said}`;
};

const left = event =>
  [
    ['marks', 'place that two versions changed', 'places that two versions changed', '处两边都改过'],
    ['types', 'type error', 'type errors', '个类型错误'],
    ['tests', 'failing test', 'failing tests', '个测试没过'],
    ['habits', 'line against the rules', 'lines against the rules', '处不合规矩'],
    ['ledger', 'open entry', 'open entries', '件事没有着落']
  ].filter(([name]) => event[name] > 0);

const EVENTS = {
  stage: ({ stage }) => [STAGE_WORDS[stage][0], STAGE_WORDS[stage][1]],
  installing: ({ what }) => [`Installing ${what}`, `正在安装 ${what}`],
  'no-agent': ({ name, why, version }) =>
    why === 'old'
      ? [
          `${name} ${version} is too old to be kept inside a folder. Update it.`,
          `${name} ${version} 太旧，不能把它限制在文件夹里工作，请更新。`
        ]
      : [`${name} is not on this computer.`, `这台电脑上没有 ${name}。`],
  'signed-out': ({ agent, remedy, others = [] }) =>
    others.length
      ? [
          `${others.join(' and ')} ${others.length === 1 ? 'writes' : 'write'} the game. ${agent} takes no part: nobody is signed in to its command line.`,
          `由 ${others.join('、')} 来写。${agent} 这次不参加，因为它的命令行还没有登录。`
        ]
      : [
          `Nobody is signed in to the command line of ${agent}. Run this once in a terminal, and the work goes on by itself: ${remedy}`,
          `${agent} 的命令行还没有登录。在终端运行一次下面的命令，登录后会自动接着做：${remedy}`
        ],
  studied: ({ does, ran, skins, skinsSeen }) => [
    `The original does ${does} things. ${ran} of them ran while it was played, and ${skinsSeen} of ${skins} interfaces were seen.`,
    `原作一共做 ${does} 件事，自动游玩时走到了 ${ran} 件，${skins} 份界面里看到了 ${skinsSeen} 份。`
  ],
  scouted: ({ gained, failures }) => [
    `New steps reached ${many(Math.max(gained, 0), 'more thing')}${failures ? `, and ${many(failures, 'of them stopped', 'of them stopped')}` : ''}.`,
    `新的步骤脚本又走到了 ${Math.max(gained, 0)} 件事${failures ? `，其中 ${failures} 处中途停下` : ''}。`
  ],
  planned: ({ pieces, walks }) => [
    `The work is in ${many(pieces, 'piece')}, and ${many(walks, 'comparison')} will follow.`,
    `要写的分成 ${pieces} 块，之后要做 ${walks} 组对照。`
  ],
  begins: () => ['begins', '开始'],
  checked: event =>
    event.open
      ? [
          `turn ${event.turn}: ${left(event)
            .map(([name, one, more]) => many(event[name], one, more))
            .join(', ')} left`,
          `第 ${event.turn} 轮：还有 ${left(event)
            .map(([name, , , zh]) => `${event[name]} ${zh}`)
            .join('，')}`
        ]
      : [`turn ${event.turn}: every check passed`, `第 ${event.turn} 轮：各项检查都通过了`],
  judged: ({ grave, findings }) =>
    findings
      ? [
          `Another agent compared it with the original: ${many(findings, 'finding')}, ${grave} of them grave`,
          `另一个 Agent 对照原代码，提出 ${findings} 处，其中 ${grave} 处要紧`
        ]
      : ['Another agent compared it with the original and found nothing', '另一个 Agent 对照了原代码，没有发现问题'],
  collides: () => ['collides with what others wrote, and is settled now', '和别处的改动撞上了，正在理顺'],
  written: ({ turns }) => [`is part of the game after ${many(turns, 'turn')}`, `用了 ${turns} 轮，已经并入游戏`],
  played: ({ open, same, different, missing }) =>
    open
      ? [
          `both games played: ${same} screens agree, ${different} differ, ${missing} were not reached`,
          `新旧各玩一遍：${same} 幅画面一致，${different} 幅不同，${missing} 幅没走到`
        ]
      : [`both games played: all ${same} screens agree`, `新旧各玩一遍：${same} 幅画面全部一致`],
  slow: ({ ways }) => [
    `This computer draws slowly. ${ways} ${ways === 1 ? 'way gets' : 'ways get'} more time.`,
    `这台电脑画得有点慢，有 ${ways} 条走法没玩完，多留些时间再走一遍`
  ],
  agrees: () => ['looks and sounds like the original', '看起来、听起来都和原作一致'],
  aside: () => ['is set aside. The others go on.', '先放下，其余的继续。'],
  anew: () => ['An agent begins on it afresh', '换一个新的会话重新来'],
  'other-agent': ({ agent, was, cause }) => [
    `${agent} takes over: ${hindrance({ agent: was, cause }, 0)}`,
    `由 ${agent} 接手：${hindrance({ agent: was, cause }, 1)}`
  ],
  waits: event =>
    event.cause === 'signed-out' && event.remedy
      ? EVENTS['signed-out'](event)
      : event.cause === 'sandbox' && event.remedy
        ? [
            `The sandbox of ${event.agent} does not start on this computer. Stop here, and run the same command again with ${event.remedy}. It goes on from here.`,
            `${event.agent} 的沙箱在这台电脑上启动不了。请先停下，再加上 ${event.remedy} 运行同一条命令，会从这里接着做。`
          ]
        : [
            `${hindrance(event, 0)}. It goes on by itself in ${many(event.minutes, 'minute')}.`,
            `${hindrance(event, 1)}，${event.minutes} 分钟后自动继续。`
          ],
  'by-hand': () => ['Changes that you made in the project were taken in', '已收下你在工程里做的改动'],
  question: ({ text }) => [`Asks you: ${text}`, `想问你：${text}`],
  decision: ({ text }) => [`Decided: ${text}`, `已决定：${text}`],
  note: ({ text }) => [`You: ${text}`, `你：${text}`],
  accepted: ({ text }) => [`You took “${text}” as it is`, `你确认“${text}”就这样`],
  wish: ({ text }) => [`You want it changed: ${text}`, `你想改：${text}`],
  paused: () => ['Paused. What runs now ends first.', '已暂停，正在进行的这一步做完就停。'],
  continued: () => ['Goes on', '继续'],
  stopped: () => ['Stopped. The same command goes on from here.', '已停下。再运行同一条命令就从这里继续。'],
  failed: ({ message }) => [`Failed: ${message}`, `出错了：${message}`],
  finished: () => ['Finished. Every way through the game agrees with the original.', '完成。每条走法都和原作一致。'],
  'needs-you': ({ aside }) => [
    `${many(aside, 'piece')} could not be finished without you. The rest is done.`,
    `有 ${aside} 处需要你看一下，其余都做完了。`
  ]
};

/** One event as a sentence. */
export const wordsOf = (event, chinese) => (EVENTS[event.code]?.(event) ?? [event.code, event.code])[chinese ? 1 : 0];
