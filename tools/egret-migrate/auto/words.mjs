// SPDX-License-Identifier: Apache-2.0
/**
 * What the migration says of itself, in English and in Chinese. The terminal and the page both take their words from
 * here, and the page loads this file by itself, so it imports nothing.
 */
const many = (count, one, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;

export const STAGE_WORDS = {
  tools: ['Tools', '准备工具'],
  study: ['Study the original', '研究原作'],
  scout: ['Look for the rest', '找漏掉的地方'],
  rewrite: ['Begin the project', '建立新工程'],
  write: ['Write and compare', '重写与对照'],
  'hand-over': ['Hand over', '交付']
};

/** What each stage does and how long it lasts, for somebody who sees all of this for the first time. */
export const STAGE_PLANS = {
  tools: {
    does: ['Fetches the tools, about 300 MB. Only the first time.', '下载要用的工具，约 300 MB。只有第一次要下。'],
    takes: ['some minutes', '几分钟']
  },
  study: {
    does: [
      'Opens the old game by itself, presses whatever can be pressed and keeps every screen that it sees.',
      '自己打开原来的游戏，把能按的都按一遍，记下看到的每一幅画面。'
    ],
    takes: ['1 to 15 minutes', '1 到 15 分钟']
  },
  scout: {
    does: [
      'An AI reads the code for what was not reached, and finds a way there.',
      '让 AI 对着代码看还有哪里没走到，再想办法走过去。'
    ],
    takes: ['some minutes, or skipped when little is missing', '一般几分钟，漏得少就跳过']
  },
  rewrite: {
    does: [
      'Begins a project of Egret 7 with the pictures, sounds, texts and interfaces of the old one.',
      '建一个白鹭 7 的新工程，把图片、声音、文字和界面搬过去。'
    ],
    takes: ['a minute or two', '一两分钟']
  },
  write: {
    does: [
      'The AI writes the game anew, piece by piece. Then both games are played with the same steps, and what differs is mended.',
      'AI 一块一块地重写，再让新旧两个游戏照同样的步骤玩，哪里不一样就改到一样。'
    ],
    takes: [
      'the longest: an hour for a small game, many hours for a large one',
      '最久：小游戏约一小时，大游戏要好多个小时'
    ]
  },
  'hand-over': {
    does: [
      'Writes down how to go on with the game. You can play it at once, and ask for changes.',
      '写好说明。这时就能当场试玩，还想改什么也可以接着提。'
    ],
    takes: ['a minute', '一分钟']
  }
};

export const STATUS_WORDS = {
  waiting: ['Waiting', '等待'],
  writing: ['Being written', '正在写'],
  checking: ['Being checked', '正在检查'],
  judged: ['Read by another AI', '另一个 AI 在核对'],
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

/** What a second look at a piece brought. It begins with what the first one had found. */
const lookedAgain = (findings, still) => {
  const fresh = findings - still;
  return [
    `Compared once more: ${still ? `${many(still, 'thing')} found before ${still === 1 ? 'is' : 'are'} still so` : 'all that was found before is mended'}${fresh ? `, and ${many(fresh, 'more', 'more')} came up. The second look goes deeper, so most of it is what seldom happens` : ''}${findings ? '. It goes on mending, and you need not do anything' : ''}`,
    `又核对了一遍：${still ? `上次挑出的还有 ${still} 处没改好` : '上次挑出的都改好了'}${fresh ? `，另外找到 ${fresh} 处。第二遍看得更细，多半是很少见的情形` : ''}${findings ? '。这就去改，你不用管' : ''}`
  ];
};
/** Whether what the last look had found is mended. */
const lookedLast = (findings, still) =>
  still
    ? [
        `Looked once more at the ${many(findings, 'thing')} found last: ${still} ${still === 1 ? 'is' : 'are'} still so. It goes on mending`,
        `回头看了上次挑出的 ${findings} 处：还有 ${still} 处没改好，接着改`
      ]
    : [
        `Looked once more at the ${many(findings, 'thing')} found last: all of it is mended`,
        `回头看了上次挑出的 ${findings} 处，都改好了`
      ];

/** Whether a job writes a part of the game. The others play both games on a way through them. */
export const isPiece = job => job.kind !== 'walk';

/** What people call a way through the game: what its author says of it, what is pressed on it, or its number. */
export function nameOfWay({ name = '', about, taps, marks, nth }, chinese) {
  if (about) return about;
  if (marks?.length) return `${marks.join(' → ')}${nth ? (chinese ? `（第 ${nth} 条）` : ` (${nth})`) : ''}`;
  if (taps?.length) return `${taps.slice(0, 4).join(' → ')}${taps.length > 4 ? ' …' : ''}`;
  const number = Number(/^(\d+)-/.exec(name)?.[1]);
  return number ? (chinese ? `第 ${number} 条走法` : `Way ${number}`) : name;
}

/** As much of a text as fits into so many columns. A Chinese character takes two of them. */
function shorten(text, columns) {
  let width = 0,
    kept = '';
  for (const one of text) {
    width += /[\u2e80-\uffef]/.test(one) ? 2 : 1;
    if (width > columns) return `${kept.trimEnd()}…`;
    kept += one;
  }
  return kept;
}

/** What somebody said, without the stop at its end, for a sentence that goes on behind it. */
export const withoutStop = text =>
  String(text)
    .trim()
    .replace(/[\s.。．;；,，]+$/, '');

/** The owner of the game reads what the agents say to each other of “the owner”. */
export const toOwner = text =>
  String(text)
    .replace(/游戏的?主人/g, '你')
    .replace(/按您的/g, '按你的')
    .replace(/主人(?=要求|要的|想要|说|决定|的要求|的意思)/g, '你');

/** What people call a job: the files that are written, what a way is about, or the window of a comparison. */
export function nameOfJob(job, chinese, most = 4) {
  const say = (en, zh) => (chinese ? zh : en);
  // Whoever reads line after line about the same wish needs no more than its beginning.
  if (job.asked) return most > 2 ? withoutStop(job.asked) : `“${shorten(withoutStop(job.asked), 30)}”`;
  if (isPiece(job)) {
    const some = job.names.slice(0, most).join(say(', ', '、')),
      all = job.names.length,
      names = all > most ? say(`${some} and ${all - most} more`, `${some} 等 ${all} 个`) : some;
    return job.kind === 'common' ? say(`What all screens share (${names})`, `各处都要用的部分（${names}）`) : names;
  }
  if (job.view) {
    const size = job.view.replace('x', '×'),
      [width, height] = job.view.split('x').map(Number);
    if (job.turned)
      return say(
        `In a longer window that is turned while the game runs (${size})`,
        `先${height > width ? '横着打开再竖' : '竖着打开再横'}过来的屏幕（${size}）`
      );
    return job.density > 1
      ? say(`On the screen of a phone (${size})`, `换成手机屏幕（${size}）`)
      : say(`In a longer window (${size})`, `换成更长的屏幕（${size}）`);
  }
  if (job.whole) return say('All ways once more', '全部走法再走一遍');
  return nameOfWay({ ...job, name: job.names[0] }, chinese);
}

/** A name such as `home-with-dot`. Whoever wrote the steps knows what it means, and nobody else does. */
const isCodeName = name => /^[\w.-]+$/.test(name);
/**
 * What people call a screen: what was pressed to come to it, or the name that somebody gave its picture. Those that the
 * tool found by itself, and those with names of the code, are counted. With `ways` the way is named that they lie on.
 */
export function nameOfScreen(screens = {}, key, chinese, ways) {
  const say = (en, zh) => (chinese ? zh : en),
    { way = '', after } = screens[key] ?? {};
  if (after) return say(`After “${after}”`, `按下“${after}”以后`);
  if (after === '') return say('As the game opens', '刚打开的样子');
  const name = key.replace(`${way}: `, '').replace(/^.*: /, '');
  if (!way || (after === undefined && !isCodeName(name))) return name;
  const nth =
      Object.keys(screens)
        .filter(one => screens[one].way === way)
        .indexOf(key) + 1,
    whole = ways && nameOfWay({ ...ways[way], name: way }, chinese);
  return whole
    ? say(`Picture ${nth} of “${whole}”`, `“${whole}”的第 ${nth} 幅`)
    : say(`Picture ${nth}`, `第 ${nth} 幅`);
}

/** Whether a screen lies on a way that this comparison goes. One in another window has the size of it for a name. */
export const isOnWayOf = (job, { way }) =>
  job.view || job.whole ? [...(job.steps ?? []), ...(job.all ?? [])].includes(`${way}.mjs`) : way === job.names?.[0];
/** Whether a screen of the album is as it should be, in every window that it was seen in. */
export const isRight = one => ['same', 'close', 'explained'].includes(one.status) && !one.elsewhere;

/**
 * What its owner has changed in the game since all of it was compared, as when that was and the version before it. The
 * pictures and the numbers of the screens show nothing of that.
 */
export function outdatedIn({ outdated, jobs = [] }) {
  const last = Math.max(0, ...jobs.filter(one => one.whole && one.status === 'done').map(one => one.since ?? 0));
  return outdated && last && last < outdated.since ? { version: outdated.version, last } : undefined;
}

/** What became of the screens and the work, for the end of a run. */
export function outcomeOf({ screens = {}, jobs, account, questions = [] }) {
  const seen = Object.values(screens),
    explained = seen.filter(one => one.status === 'explained' && !one.elsewhere).length,
    unseen = seen.filter(one => one.status === 'old').length,
    // Right enough to go on from, and still for the owner to look at.
    close = seen.filter(one => one.status === 'close' && !one.elsewhere).length,
    wrong = seen.length - unseen - seen.filter(isRight).length,
    open = jobs.filter(one => one.status === 'aside'),
    aside = open.length,
    // What only waits for another one that was set aside begins by itself once that is settled.
    waits = open.filter(job => onlyWaits(job, open)).length,
    asks = aside - waits + questions.filter(one => !one.answer).length;
  return {
    ...{ asks, waits, explained, close, wrong, unseen, aside, all: jobs.length },
    same: seen.filter(isRight).length - explained - close,
    // What an owner asked for later is no way that was compared.
    blind: jobs.length > 0 && !jobs.some(one => one.kind === 'walk' && !one.asked),
    because: account?.because
  };
}

/** What steps looked for, as a player would call it. They write it as JSON: words, or what a thing is known by. */
function lookedFor(what) {
  let asked = what;
  try {
    asked = JSON.parse(what);
  } catch {}
  const { text = asked, has = text, picture, name, id } = typeof asked === 'object' && asked ? asked : {},
    words = typeof has === 'string' ? has : typeof text === 'string' ? text : undefined;
  if (words === undefined && picture !== undefined) return [`the picture ${picture}`, `图片 ${picture}`];
  const said = `“${words ?? name ?? id ?? what}”`;
  return [said, said];
}
/** Why steps came no further, by what the tool noted of it. */
const STOPS = [
  [
    /Nothing on the stage shows (.+?)\.(?= \||$)/,
    what => [`${lookedFor(what)[0]} is nowhere on the screen`, `画面上找不到${lookedFor(what)[1]}`]
  ],
  [
    /([{"].*) lies behind /,
    what => [`something lies over ${lookedFor(what)[0]}`, `${lookedFor(what)[1]}被别的东西挡住，点不到`]
  ],
  [
    /The stage still shows (.+?)\.(?= \||$)/,
    what => [`${lookedFor(what)[0]} does not go away`, `${lookedFor(what)[1]}一直没有消失`]
  ],
  [/The time ran out/, () => ['the time ran out first', '时间用完了，还没有走完']],
  [/The page no longer answered/, () => ['the game hangs', '游戏卡住不动了']],
  [/The game did not start: (.+?)(?= \||$)/, why => [`the game does not start: ${why}`, `游戏没有启动起来：${why}`]],
  [/page\.goto: /, () => ['the page does not open', '网页没有打开']],
  [/They took no picture/, () => ['its steps take no picture', '步骤里没有拍下任何画面']]
];
/** Why a way through the game ended early, in both languages. `line` is what the comparison says of it. */
export function whyStopped(line) {
  for (const [pattern, words] of STOPS) {
    const found = pattern.exec(line);
    if (found) return words(found[1]);
  }
  const [first] = line.replace(/^(?:\w*Error: )?/, '').split(' | ');
  return [`something went wrong: ${first}`, `中途出错：${first}`];
}

/** What a job lacks that waits for another one, and what a window says that has no way to show yet. */
const LACKS = /^It needs (\S+),/;
export const NO_WAY = 'No way through the game agrees with the original yet.';
/** Whether a job of those that were set `aside` only waits for others of them. It begins by itself once they are settled. */
export const onlyWaits = ({ why = '' }, aside) =>
  aside.some(one => (why === NO_WAY ? one.why !== NO_WAY : one.id === LACKS.exec(why)?.[1]));
/** Why something was set aside, from what the tool noted of it. */
const REASONS = [
  [
    /^different: (.+)$/,
    screen => [`${screen(0)}: it does not look like the original yet`, `${screen(1)}，画面和原作还对不上`]
  ],
  [/^missing: (.+)$/, screen => [`${screen(0)}: the new game did not get there`, `${screen(1)}，新游戏没能走到`]],
  [
    /^stopped: (.+)$/,
    (_, line) => {
      const [en, zh] = whyStopped(line);
      return [`The new game stops halfway: ${en}`, `新游戏走到一半停住了：${zh}`];
    }
  ],
  [/^error: /, () => ['The new game reports an error', '新游戏运行时报错']],
  [/^sound: (\S+)/, (_, one) => [`The sound “${one}” is not as in the original`, `声音「${one}」和原作不一样`]],
  [/steps stop in the original/i, () => ['These steps no longer work in the original', '这条走法在原作里也走不通了']],
  [/^Type errors/, () => ['There are still mistakes in its code', '代码里还有写错的地方没改好']],
  [/^Tests that fail/, () => ['Some of its tests still fail', '还有测试没有通过']],
  [/^Open in /, () => ['Some things of the original are not done yet', '原作会做的事，还有几件没做完']],
  [LACKS, (_, id, job) => [`It waits for ${job(id, 0)}`, `要等 ${job(id, 1)} 先写好`]],
  [/^the owner asks: (.+)$/, (_, asked) => [`Not done as you asked yet: ${asked}`, `你要的还没有改成：${asked}`]],
  [/^No turn changed anything/, () => ['The AI changed nothing', 'AI 试了几次，都没有动手改']],
  [
    /^No way through the game agrees/,
    () => ['No way agrees with the original yet', '还没有一条走法和原作一致，这一步没法开始']
  ],
  [/^Against the rules/, () => ['Its code does not keep to the rules yet', '代码里还有不合规矩的写法没改好']],
  [
    /^(?:These files still hold both|What you wrote and what others|Someone else changed or deleted)/,
    () => ['It still collides with what others wrote', '和别处的改动撞在一起，还没有理顺']
  ],
  [/^ledger: /, () => ['Some things of the original are not done yet', '原作会做的事，还有几件没做完']],
  [/^value: (.+)$/, (_, name) => [`The value “${name}” is not as in the original`, `数值「${name}」和原作不一样`]],
  [/^shader: (.+)$/, (_, name) => [`The effect “${name}” is not drawn alike`, `特效「${name}」和原作画得不一样`]]
];
export function whyAside({ why = '', reasons }, { screens, jobs, ways }, chinese) {
  const lines = why.split('\n').filter(line => line && !reasons?.includes(line)),
    jobName = (id, n) => {
      const lacking = jobs.find(one => one.id === id);
      return lacking ? nameOfJob(lacking, n === 1, 2) : id;
    };
  for (const line of lines)
    for (const [pattern, words] of REASONS) {
      const found = pattern.exec(line);
      if (found) return words(n => nameOfScreen(screens, found[1], n === 1, ways), found[1], jobName)[chinese ? 1 : 0];
    }
  if (!lines.length && reasons?.length)
    return chinese ? 'AI 试过了，说没办法做得一样' : 'The AI sees no way to make it the same';
  const [first = ''] = lines;
  const words = first.length > 160 ? `${first.slice(0, 160)}…` : first;
  return chinese && words && !/[\u4e00-\u9fff]/.test(words) ? `没有改好。工具记下的原话：${words}` : words;
}

/** Whether an event is worth a line. What agrees is told once, and that a way is played stands above both games. */
export const isNews = ({ code, open, job = '' }) =>
  !(code === 'played' && !open) && !(code === 'begins' && /^(?:way|window)-/.test(job));

/** How long something takes, as people say it: nobody needs the minute of what takes hours. */
export function roughly(seconds, chinese) {
  const say = (en, zh) => (chinese ? zh : en),
    minutes = seconds / 60;
  if (minutes < 2) return say('a minute or two', '一两分钟');
  if (minutes < 10) return say(`${Math.round(minutes)} minutes`, `${Math.round(minutes)} 分钟`);
  if (minutes < 57.5) return say(`${Math.round(minutes / 5) * 5} minutes`, `${Math.round(minutes / 5) * 5} 分钟`);
  const tens = Math.round(minutes / 10) * 10 - 60;
  // Up to two hours somebody still sees it move from one look to the next.
  if (tens > 0 && tens < 60 && tens !== 30) return say(`an hour and ${tens} minutes`, `1 小时 ${tens} 分钟`);
  if (minutes >= 300) return say(`${Math.round(minutes / 60)} hours`, `${Math.round(minutes / 60)} 个小时`);
  const halves = Math.max(2, Math.round(minutes / 30)),
    hours = Math.floor(halves / 2),
    count = ['', '一', '两', '三', '四', '五'][hours];
  return halves % 2
    ? say(hours === 1 ? 'an hour and a half' : `${hours} and a half hours`, `${count}个半小时`)
    : say(hours === 1 ? 'an hour' : `${hours} hours`, `${count}个小时`);
}
/** How long it takes yet. */
export const toGo = (seconds, chinese) =>
  chinese
    ? `${seconds < 120 ? '还要' : '大约还要'}${joined(roughly(seconds, true))}`
    : `${seconds < 120 ? '' : 'about '}${roughly(seconds, false)} to go`;
/** Digits have room before them. */
const joined = words => (/^\d/.test(words) ? ` ${words}` : words);

/** How much is written and compared so far, as in “3 of 22 pieces”. Nothing before the work is divided. */
export function tally(jobs, chinese) {
  const count = list => [list.filter(one => one.status === 'done').length, list.length],
    [written, pieces] = count(jobs.filter(isPiece)),
    [compared, walks] = count(jobs.filter(one => !isPiece(one)));
  if (!pieces) return '';
  return chinese
    ? `写好 ${written} / ${pieces} 块，对照好 ${compared} / ${walks} 组`
    : `${written} of ${pieces} pieces written, ${compared} of ${walks} comparisons done`;
}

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

/** Why npm brought nothing, in both languages, and what somebody can do about it. */
export function installTrouble({ trouble, what, folder }) {
  const TROUBLES = {
    missing: [
      `npm cannot fetch ${what ?? 'one of the tools'} at the moment. A version that came out just now takes some minutes, and the registry of a company may be behind.`,
      `npm 上暂时下载不到 ${what ?? '其中一个工具'}。刚发布的版本要过几分钟才能下载，公司自己的 npm 源也可能还没更新。`
    ],
    network: [
      'npm cannot be reached. Look at the network and the proxy.',
      '连不上 npm。请看看网络通不通，代理开着的话设置对不对。'
    ],
    full: [
      `The disk is full. The tools need about 1 GB in ${folder}.`,
      `磁盘满了。这些工具要装在 ${folder}，请先腾出大约 1 GB。`
    ],
    denied: [`Nothing may be written to ${folder}.`, `没有权限往 ${folder} 里写东西。`]
  };
  return TROUBLES[trouble] ?? ['npm could not install the tools.', 'npm 没能装好要用的工具。'];
}

const left = event =>
  [
    ['marks', 'place that two versions changed', 'places that two versions changed', '处两边都改过'],
    ['types', 'mistake in the code', 'mistakes in the code', '处代码写错'],
    ['tests', 'failing test', 'failing tests', '个测试没过'],
    ['habits', 'line against the rules', 'lines against the rules', '处写法不合规范'],
    ['ledger', 'thing of the original not done yet', 'things of the original not done yet', '件原作会做的事还没做']
  ].filter(([name]) => event[name] > 0);

/** What the history of the new project says of each version, to whoever has the game. */
const VERSIONS = {
  begun: ({ title, engine }) => [`Begin ${title} in Egret ${engine}`, `用白鹭 ${engine} 开始重做 ${title}`],
  written: ({ names }) => [`Write ${names.join(', ')} anew`, `重写好了 ${names.join('、')}`],
  'in-part': ({ names: [name] }) => [`${name}, in part`, `${name} 写好了一部分`],
  asked: ({ asked }) => [`As asked: ${asked.slice(0, 100)}`, `照你说的改：${asked.slice(0, 100)}`],
  settled: () => ['Settle what the last look at the whole game showed', '改好最后一遍对照时看到的不同'],
  mended: ({ name }) => [`Mend what differs: ${name}`, `改好和原作不一样的地方：${name}`],
  'by-hand': () => ['Changes made by hand', '你自己改过的地方'],
  ways: () => ['More ways through the game', '多加了几条走法'],
  'hand-over': () => ['Say how to go on with the game', '写明怎样接着做这款游戏']
};
export const versionOf = (what, chinese, more = {}) => VERSIONS[what](more)[chinese ? 1 : 0];
/** The same for a job that mended something. */
export const mendedOf = (job, chinese) =>
  versionOf(job.asked ? 'asked' : job.whole ? 'settled' : 'mended', chinese, {
    ...job,
    name: nameOfJob(job, chinese, 2)
  });

/** The screens that do not simply agree with the original, in both languages: `because` says what most of them show. */
export function exceptions({ explained, close, wrong, unseen, because }) {
  const list = [
    close && [
      `${many(close, 'screen')} ${close === 1 ? 'shows' : 'show'} a small difference`,
      `${close} 幅画面有很小的不同`
    ],
    explained && [
      `${many(explained, 'screen')} ${explained === 1 ? 'differs' : 'differ'} on purpose${because ? ` (${because})` : ''}`,
      `${explained} 幅画面有意和原作不同${because ? `（${because}）` : ''}`
    ],
    wrong && [
      `${many(wrong, 'screen')} ${wrong === 1 ? 'does' : 'do'} not look like the original yet`,
      `${wrong} 幅还和原作不一样`
    ],
    unseen && [
      `${many(unseen, 'screen')} ${unseen === 1 ? 'was' : 'were'} never compared`,
      `${unseen} 幅画面没有对照过`
    ]
  ].filter(Boolean);
  return [list.map(([en]) => en), list.map(([, zh]) => zh)];
}
/** So many things need their owner, and so many more only wait for those. */
const forYou = (asks, waits) =>
  `${many(asks, 'thing')} ${asks === 1 ? 'needs' : 'need'} you to look at ${asks === 1 ? 'it' : 'them'}${
    waits ? `, and ${waits} more ${waits === 1 ? 'waits' : 'wait'} for ${asks === 1 ? 'it' : 'them'}` : ''
  }`;
/** How much of the game is done when some of it was set aside: `aside` of `all`. */
export function broughtOver({ aside, all, blind, asks = aside, waits = 0 }) {
  if (blind && !aside)
    return [
      'All of it is written, but nothing was compared: no way through the game plays to its end in the original. Write one, and give it with --steps.',
      '都写好了，但新旧两边一幅画面都没有对照过：在原作里没有一条走法能走完。请写一条，用 --steps 给它。'
    ];
  if (!aside) return ['Something is left for you to look at.', '还有几处需要你看一下。'];
  if (aside >= all)
    return [
      `This did not work out: all ${all} parts were set aside. The page and the report say why.`,
      `这次没有做成：${all} 处全都放下了。原因写在网页和结果报告里。`
    ];
  if (aside > all / 3)
    return [
      `Part of it is done: ${all - aside} of ${all}. ${forYou(asks, waits)}.`,
      `做成了一部分：${all} 处里完成了 ${all - aside} 处，另外 ${asks} 处需要你看一下${waits ? `，还有 ${waits} 处要等它们` : ''}。`
    ];
  return [
    `${forYou(asks, waits)}. The rest is done.`,
    `有 ${asks} 处需要你看一下${waits ? `，还有 ${waits} 处要等它们` : ''}，其余都做完了。`
  ];
}

const EVENTS = {
  stage: ({ stage, minutes }) =>
    minutes
      ? [
          `${STAGE_WORDS[stage][0]}: it plays the game by itself. A small one takes a minute or two, and any at most ${many(minutes, 'minute')}`,
          `${STAGE_WORDS[stage][1]}：先自己玩一遍。小游戏一两分钟就够，最多 ${minutes} 分钟`
        ]
      : STAGE_WORDS[stage],
  restored: () => [
    'What was known last could not be read, as after a power cut. It goes on from the copy of a minute before.',
    '最后一次记录读不出来了，可能是断过电。现在用大约一分钟前的备份接着做。'
  ],
  installing: ({ what, size }) =>
    size
      ? [
          `Only this first time, tools are fetched: about ${size} MB. That takes some minutes, or longer on a slow line. When the line breaks, it goes on by itself.`,
          `第一次用，先下载要用的工具，约 ${size} MB。网络好的话要几分钟，慢的话会久一些；中途断了会自己接着下。以后不用再下。`
        ]
      : [`Installing ${what}`, `正在安装 ${what}`],
  'install-again': event => [
    `${installTrouble(event)[0]} It tries again by itself in ${minuteWords(event.minutes, 0)}. Nothing is fetched twice.`,
    `${installTrouble(event)[1]}${minuteWords(event.minutes, 1)}后自动再试，已经下好的不用重下。`
  ],
  'no-agent': ({ name, why, version }) =>
    why === 'old'
      ? [
          `${name} ${version} is too old to be kept inside a folder. Update it.`,
          `${name} ${version} 太旧，不能把它限制在文件夹里工作，请更新。`
        ]
      : why === 'servers'
        ? [
            `${name} ${version} does not say which of your MCP servers it starts, so they cannot be kept off. It does not take part this time.`,
            `读不出 ${name} ${version} 会启动你的哪些 MCP 服务器，没法把它们关掉，所以这次不用它。`
          ]
        : [`${name} is not on this computer.`, `这台电脑上没有 ${name}。`],
  writers({ agents, own, small, kinds = [] }) {
    const [price, cost] = small
      ? ['one small wish takes a dollar or two', '改一个小要求一般要一两美元']
      : [
          'even a small game takes some dozens of dollars, and a large one many times that',
          '小游戏也要几十美元，大游戏还要多好多倍'
        ];
    return [
      `${agents.join(' and ')} ${agents.length === 1 ? 'writes' : 'write'} the game${own ? `, on your own account. A subscription pays with its allowance. Whoever pays by use should know that ${price}` : ''}.${kinds.length ? ` To have only one of them, stop with Ctrl+C and add --agent ${kinds.join(' or --agent ')} to the command.` : ''}`,
      `由 ${agents.join(' 和 ')} 来写${own ? `，用你自己的账号。包月的账号只占额度；按量付费的要留意：${cost}` : ''}。${kinds.length ? `只想用其中一个，就按 Ctrl+C 停下，在命令后面加上 --agent ${kinds.join(' 或 --agent ')} 再运行。` : ''}`
    ];
  },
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
    `By its code the original does ${does} things. ${ran} of them were seen while it was played, and ${skinsSeen} of ${skins} interfaces. The others are written after the code as well.`,
    `照代码数，原作一共会做 ${does} 件事，玩的时候见到了 ${ran} 件；界面有 ${skins} 份，见到了 ${skinsSeen} 份。没见到的也会照着代码写。`
  ],
  'scout-late': () => [
    'The work is divided already, so nobody looks for more ways now. Write one yourself and add it with --steps.',
    '活已经分好了，现在不再去找漏掉的地方。可以自己写一条走法，用 --steps 加进来。'
  ],
  scouted: ({ gained, failures }) => [
    `${gained > 0 ? `New ways reached ${many(gained, 'more thing')}` : 'New ways reached nothing more'}${failures ? `, and ${failures} of them stopped halfway` : ''}.`,
    `${gained > 0 ? `AI 想出了新的走法，又见到了原作会做的 ${gained} 件事` : 'AI 又找了一遍，没有见到新的东西'}${failures ? `，有 ${failures} 条没走通` : ''}。`
  ],
  planned: ({ pieces, walks, seconds, work }) => [
    `The work is in ${many(pieces, 'piece')}, and ${many(walks, 'comparison')} will follow.${seconds ? ` That takes about ${roughly(seconds, false)} in all.` : ''}${work ? ` It uses about as much of your allowance as one agent that writes code for ${roughly(work, false)} without a break.` : ''}`,
    `要写的分成 ${pieces} 块，之后要做 ${walks} 组对照${seconds ? `，一共大约要${joined(roughly(seconds, true))}` : ''}。${work ? `要用的额度，大约相当于让一个 AI 连续写${joined(roughly(work, true))}代码。` : ''}`
  ],
  begins: () => ['begins', '开始'],
  checked: event =>
    event.open
      ? [
          `turn ${event.turn}: the checks found ${left(event)
            .map(([name, one, more]) => many(event[name], one, more))
            .join(', ')}. It goes on mending`,
          `第 ${event.turn} 轮：检查出 ${left(event)
            .map(([name, , , zh]) => `${event[name]} ${zh}`)
            .join('，')}，接着改`
        ]
      : [`turn ${event.turn}: every check passed`, `第 ${event.turn} 轮：各项检查都通过了`],
  judged: ({ grave, findings, still }) =>
    still !== undefined
      ? lookedAgain(findings, still)
      : findings
        ? [
            `Another AI compared it with the original and found ${many(findings, 'difference')}${grave ? `, which ${findings === 1 ? 'is' : 'are'} mended now. You need not do anything` : ' that nobody would notice'}`,
            `另一个 AI 拿原代码核对，挑出 ${findings} 处不一样${grave ? '，这就改好，你不用管' : '，玩家都看不出来'}`
          ]
        : ['Another AI compared it with the original and found nothing', '另一个 AI 拿原代码核对，没有挑出问题'],
  'steps-added': ({ names }) => [
    `New ways through the game, to be compared too: ${names.join(', ')}`,
    `新加的走法，也会参加对照：${names.join('、')}`
  ],
  'looks-again': () => [
    'The game changed after the last look at all of it, so every way is played once more.',
    '游戏在最后一遍对照之后又改过，所以全部走法再走一遍'
  ],
  'wing-again': () => ['Egret Wing had ended, and was started again.', 'Egret Wing 中途退出了，已经重新启动'],
  confirmed: ({ findings, still }) => lookedLast(findings, still),
  'checks-told': () => [
    'Reads once more what you will be told, against the game as it is now. That takes some minutes',
    '写报告之前，把要告诉你的话对着现在的游戏再核对一遍，要几分钟'
  ],
  'told-checked': ({ gone, mended, left }) => [
    `What you will be told is checked.${gone ? ` ${many(gone, 'line')} held no longer and ${gone === 1 ? 'is' : 'are'} left out.` : ''}${mended ? ` ${many(mended, 'thing')} found before ${mended === 1 ? 'is' : 'are'} mended.` : ''}${left ? ` ${left} ${left === 1 ? 'is' : 'are'} not, and the report tells of ${left === 1 ? 'it' : 'them'}.` : ''}`,
    `要告诉你的话核对完了。${gone ? `有 ${gone} 条现在已经不是那样，去掉了。` : ''}${mended ? `以前挑出的毛病，${mended} 处已经改好。` : ''}${left ? `还有 ${left} 处没改好，报告里写着。` : ''}`
  ],
  'not-checked': () => [
    'No AI gave an answer to go by just now, so what you are told stands as it was written along the way. The next run checks it',
    '现在没有 AI 能给出可用的回答，要告诉你的话先照当时写的列出来，下次运行时再核对'
  ],
  'not-judged': () => [
    'No other AI gave an answer when it was to be compared with the original. The games will show it.',
    '另一个 AI 没有给出核对结果，留到新旧对照时再看'
  ],
  unchanged: ({ turn }) => [`turn ${turn}: nothing was changed`, `第 ${turn} 轮：没有改动`],
  stands: () => [
    'Not even the original gets past its first screen in a window that lies on its side first. Both are compared once more in one that is never turned',
    '窗口先放倒、再转正时，原作自己也过不了第一屏。改用一直正着的窗口再对照一遍'
  ],
  'stands-back': ({ by: [en, zh] }) => [
    `Found what is being mended on another way already (${en}). It is played again once that is done`,
    `碰到的毛病，“${zh}”那边正在改，等那边改好了再玩一遍`
  ],
  'left-out': ({ ways }) => [
    `${many(ways, 'way')} cannot be played to the end in this window, not even in the original, and ${ways === 1 ? 'is' : 'are'} left out`,
    `有 ${ways} 条走法在这个窗口里连原作也走不完，跳过`
  ],
  'other-sources': ({ names }) => [
    `The build that was played was made from other sources in ${many(names.length, 'place')}: ${names.join(', ')}. Where it differs from the code, what was seen counts.`,
    `拿来试玩的网页版有 ${names.length} 份脚本和现在的源码对不上：${names.join('、')}。两边不一样的地方，以玩到的为准。`
  ],
  scrambled: () => [
    'The code of the build that was played is scrambled, so nothing tells which parts of it ran. The AI goes by the sources, and by what was seen',
    '拿来试玩的网页版混淆过代码，看不出哪些功能走到过。AI 会照着源码和玩到的画面来做'
  ],
  'files-absent': ({ names }) => {
    const few = names.slice(0, 5),
      rest = names.length - few.length;
    return [
      `The game asked for ${many(names.length, 'file')} that its folder does not have: ${few.join(', ')}${rest ? ` and ${rest} more` : ''}. If something is missing from its pictures, build the original again and begin anew.`,
      `玩原作时，有 ${names.length} 个文件在它的文件夹里找不到：${few.join('、')}${rest ? ` 等` : ''}。如果画面上因此缺了东西，请把原作重新构建一次，再从头来。`
    ];
  },
  'ways-dropped': ({ count }) => [
    `It found more ways than can be compared, and left out the ${count === 1 ? 'one' : count} that showed the least.`,
    `找到的走法太多，去掉了内容最少的 ${count} 条。`
  ],
  'stops-early': ({ names, given = [] }) => [
    `${many(names.length, 'way')} ${names.length === 1 ? 'stops' : 'stop'} halfway in the original itself, and ${names.length === 1 ? 'is' : 'are'} left out${given.length ? `. You gave ${given.join(', ')}` : ''}.`,
    `有 ${names.length} 条走法在原作里自己就走不完，已经去掉${given.length ? `，其中有你给的 ${given.join('、')}` : ''}。`
  ],
  collides: () => ['collides with what others wrote, and is settled now', '和别处的改动撞上了，正在理顺'],
  written: ({ turns }) => [`is part of the game after ${many(turns, 'turn')}`, `用了 ${turns} 轮，已经并入游戏`],
  played: ({ open, same, close = 0, meant = 0, different, missing }) => {
    if (!open) return ['both games played, and nothing differs', '新旧各玩一遍，没有发现不同'];
    const more = [
      close && [`${close} nearly agree`, `${close} 幅有很小的不同`],
      meant && [`${meant} differ on purpose`, `${meant} 幅有意不同`],
      different && [`${different} differ`, `${different} 幅不同`],
      missing && [`the new game did not get to ${missing}`, `${missing} 幅新游戏还没走到`]
    ].filter(Boolean);
    return [
      `both games played: ${[`${many(same, 'screen')} agree`, ...more.map(([en]) => en)].join(', ')}`,
      `新旧各玩一遍：${[`${same} 幅画面一致`, ...more.map(([, zh]) => zh)].join('，')}`
    ];
  },
  slow: ({ ways }) => [
    `This computer draws slowly. ${ways} ${ways === 1 ? 'way gets' : 'ways get'} more time.`,
    `这台电脑画得有点慢，有 ${ways} 条走法没玩完，多留些时间再走一遍`
  ],
  mended: ({ text, only }) => {
    const [en, zh] = {
      steps: ['the game is right, only the steps that play it were changed', '游戏没有毛病，调整的是试玩的步骤'],
      notes: ['the game stays as it is, and why is noted', '游戏不用改，原因记下来了']
    }[only] ?? ['mended', '改好了'];
    return text
      ? [`${en}: ${text}`, `${zh}：${text}`]
      : [`${en}. Both games are played once more`, `${zh}，两边再玩一遍看看`];
  },
  agrees: ({ same, close, meant }) => {
    const more = [
        close && [`${close} nearly agree`, `${close} 幅有很小的不同`],
        meant && [`${meant} differ on purpose`, `${meant} 幅有意不同`]
      ].filter(Boolean),
      but = more.length
        ? [`, ${more.map(([en]) => en).join(', ')}`, `，另有 ${more.map(([, zh]) => zh).join('，')}`]
        : ['', ''];
    return same
      ? [
          `${many(same, 'screen')} and all sounds are like the original${but[0]}`,
          `${same} 幅画面和声音都和原作一致${but[1]}`
        ]
      : [`is like the original${but[0]}`, `和原作一致${but[1]}`];
  },
  met: () => ['is now as you asked', '已照你说的改好'],
  'as-it-is': () => ['needed no change', '看过了，不用改'],
  aside: () => ['is set aside. The others go on.', '先放下，其余的继续。'],
  anew: ({ agent }) =>
    agent
      ? [`Nothing came of it so far, so ${agent} tries another way`, `前几次没改出来，换 ${agent} 用别的办法再试`]
      : ['Nothing came of it so far. It tries another way', '前几次没改出来，换个办法再试'],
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
  'moved-aside': ({ folder }) => [
    `The new project was not finished last time and is made again. What was there is in ${folder} now. Delete it when there is nothing of yours in it.`,
    `上次新工程只建到一半，这次重新建。原来那份挪到了 ${folder}，里面没有你的东西就可以删掉。`
  ],
  'browser-again': event => [
    `The browser could not be fetched. It tries again by itself in ${minuteWords(event.minutes, 0)}.`,
    `浏览器没有下载下来。${minuteWords(event.minutes, 1)}后自动再试。`
  ],
  'no-web': ({ message, chinese }) => [
    `The folder for a web server could not be made: ${message}`,
    `能放到网上的文件夹没有做出来：${chinese ?? message}`
  ],
  'by-hand': () => ['Changes that you made in the project were taken in', '已收下你在工程里做的改动'],
  question: ({ text }) => [`Asks you: ${text}`, `想问你：${text}`],
  decision: ({ text }) => [`Decided: ${text}`, `已决定：${text}`],
  note: ({ text }) => [`You: ${text}`, `你：${text}`],
  accepted: ({ text }) => [`You took “${text}” as it is`, `你确认“${text}”就这样`],
  wish: ({ text }) => [`You want it changed: ${text}`, `你想改：${text}`],
  paused: () => ['Paused. What runs now ends first.', '已暂停，正在进行的这一步做完就停。'],
  continued: () => ['Goes on', '继续'],
  stopped: () => [
    'Stopped. What is done is kept. The same command goes on from here.',
    '已停下，做好的都留着。再运行同一条命令就从这里继续。'
  ],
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

/** Some files by their names, and how many there are where that is too many of them. */
export const namesOf = (files, most, chinese) =>
  `${files.slice(0, most).join(chinese ? '、' : ', ')}${
    files.length > most ? (chinese ? `等 ${files.length} 个文件` : ` and ${files.length - most} more`) : ''
  }`;
/** What somebody has to know whose change did not show: nobody can tell from outside whether any way led to it. */
export const notShown = (files, chinese, most = 3) =>
  chinese
    ? `这次改过 ${namesOf(files, most, true)}。要么玩家看不出来，要么没有一条走法走到那里：请自己点到那里看一眼。`
    : `This has changed: ${namesOf(files, most, false)}. Either a player cannot see it, or none of the ways leads there. Go there yourself and have a look.`;
