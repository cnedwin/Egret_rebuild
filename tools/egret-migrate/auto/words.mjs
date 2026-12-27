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
  'signed-out': ['works only after somebody has signed in', '要先登录一次才能用'],
  sandbox: ['cannot start its sandbox', '的沙箱启动不了'],
  disk: ['has no room left on the disk', '没有磁盘空间了']
};
/** So many minutes, in words. A short wait has no more than seconds. */
const minuteWords = (minutes, n) => {
  const seconds = Math.max(1, Math.round(minutes * 60)),
    whole = Math.round(minutes);
  if (seconds < 60) return n ? `${seconds} 秒` : many(seconds, 'second');
  if (whole < 90) return n ? `${whole} 分钟` : many(whole, 'minute');
  return n ? `${Math.round(minutes / 6) / 10} 小时` : `${Math.round(minutes / 6) / 10} hours`;
};
const causeWords = (cause, n) => (CAUSES[cause] ?? ['cannot work at the moment', '暂时不能工作'])[n];

/** What hinders an agent, and what it said of that itself, such as the time from which it can go on. */
const hindrance = ({ agent, cause, why }, n) => {
  const said = why && (cause === 'quota' || !CAUSES[cause]) ? (n ? `（${why}）` : ` (${why})`) : '';
  return `${agent} ${causeWords(cause, n)}${said}`;
};

const left = event =>
  [
    ['marks', 'place that two versions changed', 'places that two versions changed', '处两边都改过'],
    ['types', 'type error', 'type errors', '个类型错误'],
    ['tests', 'failing test', 'failing tests', '个测试没过'],
    ['habits', 'line against the rules', 'lines against the rules', '处不合规矩'],
    ['ledger', 'open entry', 'open entries', '件事没有着落']
  ].filter(([name]) => event[name] > 0);

/** The screens that do not simply agree with the original, in both languages. */
export function exceptions({ explained, unseen }) {
  const list = [
    explained && [
      `${many(explained, 'screen')} ${explained === 1 ? 'differs' : 'differ'} on purpose`,
      `${explained} 幅画面有意和原作不同`
    ],
    unseen && [
      `${many(unseen, 'screen')} ${unseen === 1 ? 'was' : 'were'} never compared`,
      `${unseen} 幅画面没有对照过`
    ]
  ].filter(Boolean);
  return [list.map(([en]) => en), list.map(([, zh]) => zh)];
}
/** How much of the game is done when some of it was set aside: `aside` of `all`. */
export function broughtOver({ aside, all }) {
  if (!aside) return ['Something is left for you to look at.', '还有几处需要你看一下。'];
  if (aside >= all)
    return [
      `This did not work out: all ${all} parts were set aside. The page and report.md say why.`,
      `这次没有做成：${all} 处全都放下了。原因写在网页和 report.md 里。`
    ];
  if (aside > all / 3)
    return [
      `Part of it is done: ${all - aside} of ${all}. The other ${aside} need you to look at them.`,
      `做成了一部分：${all} 处里完成了 ${all - aside} 处，另外 ${aside} 处需要你看一下。`
    ];
  return [
    `${many(aside, 'part')} could not be finished without you. The rest is done.`,
    `有 ${aside} 处需要你看一下，其余都做完了。`
  ];
}

const EVENTS = {
  stage: ({ stage, minutes }) =>
    minutes
      ? [
          `${STAGE_WORDS[stage][0]}: it plays the game by itself, for ${many(minutes, 'minute')} at most`,
          `${STAGE_WORDS[stage][1]}：先自己玩一遍，最多 ${minutes} 分钟`
        ]
      : STAGE_WORDS[stage],
  restored: () => [
    'What was known last could not be read, as after a power cut. It goes on from the copy of a minute before.',
    '最后一次记录读不出来了，可能是断过电。现在用大约一分钟前的备份接着做。'
  ],
  installing: ({ what, size }) =>
    size
      ? [
          `Only this first time, tools are fetched. They take about ${size} MB, and some minutes: ${what}`,
          `第一次用，先下载要用的工具，约 ${size} MB，要几分钟，以后不用再下：${what}`
        ]
      : [`Installing ${what}`, `正在安装 ${what}`],
  'no-agent': ({ name, why, version }) =>
    why === 'old'
      ? [
          `${name} ${version} is too old to be kept inside a folder. Update it.`,
          `${name} ${version} 太旧，不能把它限制在文件夹里工作，请更新。`
        ]
      : [`${name} is not on this computer.`, `这台电脑上没有 ${name}。`],
  writers: ({ agents, own }) => [
    `${agents.join(' and ')} ${agents.length === 1 ? 'writes' : 'write'} the game${own ? ', on your own account' : ''}.`,
    `由 ${agents.join(' 和 ')} 来写${own ? '，用你自己的额度' : ''}。`
  ],
  'signed-out': ({ agent, remedy, others = [] }) =>
    others.length
      ? [
          `${agent} can join in from the next run on. Run this once in a terminal and do what it asks: ${remedy}`,
          `${agent} 也可以一起来写：在终端里运行一次下面的命令，照它说的做完，下次就会用上：${remedy}`
        ]
      : [
          `${agent} cannot begin yet. Run this once in another terminal and do what it asks. The work here goes on by itself: ${remedy}`,
          `${agent} 还不能开始。另开一个终端，运行一次下面的命令，照它说的做完，这里会自动接着做：${remedy}`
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
  'steps-added': ({ names }) => [
    `New ways through the game, to be compared too: ${names.join(', ')}`,
    `新加的走法，也会参加对照：${names.join('、')}`
  ],
  'looks-again': () => [
    'The game changed after the last look at all of it, so every way is played once more.',
    '游戏在最后一遍对照之后又改过，所以全部走法再走一遍'
  ],
  'wing-again': () => ['Egret Wing had ended, and was started again.', 'Egret Wing 中途退出了，已经重新启动'],
  'not-judged': () => [
    'No other agent gave an answer when it was to be compared with the original. The games will show it.',
    '另一个 Agent 没有给出核对结果，留到新旧对照时再看'
  ],
  unchanged: ({ turn }) => [`turn ${turn}: nothing was changed`, `第 ${turn} 轮：没有改动`],
  'left-out': ({ ways }) => [
    `${many(ways, 'way')} cannot be played to the end in this window, not even in the original, and ${ways === 1 ? 'is' : 'are'} left out`,
    `有 ${ways} 条走法在这个窗口里连原作也走不完，跳过`
  ],
  'ways-dropped': ({ count }) => [
    `It found more ways than can be compared, and left out the ${count === 1 ? 'one' : count} that showed the least.`,
    `找到的走法太多，去掉了内容最少的 ${count} 条。`
  ],
  'stops-early': ({ names }) => [
    `These ways stop in the original itself, and are left out: ${names.join(', ')}`,
    `这些走法在原作里自己就走不完，已经去掉：${names.join('、')}`
  ],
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
  met: () => ['is now as you asked', '已照你说的改好'],
  'as-it-is': () => ['needed no change', '看过了，不用改'],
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
            `${hindrance(event, 0)}. It goes on by itself in ${minuteWords(event.minutes, 0)}.`,
            `${hindrance(event, 1)}，${minuteWords(event.minutes, 1)}后自动继续。`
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
  failed: ({ message, chinese }) => [`Failed: ${message}`, `出错了：${chinese ?? message}`],
  finished: event => {
    const but = exceptions(event);
    return but[0].length
      ? [
          `Finished. The new game was compared with the original: ${but[0].join(', ')}, and all the others agree.`,
          `完成，新旧两边对照过了：${but[1].join('，')}，其余都和原作一致。`
        ]
      : ['Finished. All that was compared agrees with the original.', '完成。对照过的画面都和原作一致。'];
  },
  'needs-you': event => {
    const { aside, all } = event,
      [en, zh] = broughtOver(event),
      { unseen } = event;
    return [
      `${en}${unseen && aside < all ? ` ${many(unseen, 'screen')} ${unseen === 1 ? 'was' : 'were'} never compared.` : ''}`,
      `${zh}${unseen && aside < all ? `另有 ${unseen} 幅画面没有对照过。` : ''}`
    ];
  }
};

/** One event as a sentence. */
export const wordsOf = (event, chinese) => (EVENTS[event.code]?.(event) ?? [event.code, event.code])[chinese ? 1 : 0];
