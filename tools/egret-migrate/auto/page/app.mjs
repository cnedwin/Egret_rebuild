// SPDX-License-Identifier: Apache-2.0
/**
 * The workbench of a migration, in the browser. It shows the two games and not the machinery: what is played or written
 * at this moment, every screen of the game as it comes over, and the few things that wait for a person.
 */
import {
  broughtOver,
  exceptions,
  isPiece,
  isNews,
  isOnWayOf,
  isRight,
  nameOfJob,
  nameOfScreen,
  nameOfWay,
  onlyWaits,
  outcomeOf,
  outdatedIn,
  RUN_WORDS,
  STAGE_PLANS,
  STAGE_WORDS,
  STATUS_WORDS,
  tally,
  toGo,
  whyAside,
  withoutStop,
  wordsOf
} from './words.mjs';

const $ = id => document.getElementById(id),
  remember = (name, value) => {
    // A private window keeps nothing.
    try {
      return value === undefined ? localStorage.getItem(name) : localStorage.setItem(name, value);
    } catch {
      return null;
    }
  },
  /** How much of the river each stage takes. It tells where the bird is, and not how long a stage lasts. */
  COURSE = { tools: 5, study: 17, scout: 14, rewrite: 12, write: 42, 'hand-over': 10 },
  ACTIVE = ['writing', 'checking', 'judged', 'joining', 'queued', 'playing', 'mending'];

let run,
  events = [],
  gone = false,
  /** Whether this page only shows a migration that nothing works on now. */
  look = false,
  /** The command that goes on with it. */
  again = '',
  /** What was pressed here and is still under way, or was the last thing. */
  stopping = false,
  left = false,
  whole = false,
  allDecided = false,
  /** When somebody pressed “Stop” last. */
  stopAsked = 0,
  tab = 'all',
  chinese = (remember('migrate-language') ?? navigator.language).startsWith('zh');
const now = new Map(),
  say = (en, zh) => (chinese ? zh : en),
  of = pair => (pair ?? ['', ''])[chinese ? 1 : 0],
  file = name => `/files/${name.split('/').map(encodeURIComponent).join('/')}`,
  comma = list => list.join(say(', ', '、'));

/** An element with its class and what is in it. Text is always text, never markup. */
function put(tag, kind, inside = [], more = {}) {
  const one = document.createElement(tag);
  if (kind) one.className = kind;
  one.append(...[inside].flat(3).filter(part => part !== undefined && part !== null && part !== ''));
  for (const [name, value] of Object.entries(more)) name in one ? (one[name] = value) : one.setAttribute(name, value);
  return one;
}
const text = (node, words) => node.textContent !== words && (node.textContent = words);
let told;
/** Says for a moment that something has arrived. */
function received(words) {
  const line = $('unsent');
  clearTimeout(told);
  text(line, words);
  line.classList.add('got');
  line.hidden = false;
  told = setTimeout(() => (line.hidden = true), 6000);
}
const act = async (what, more = {}) => {
  const answer = await fetch('/do', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ act: what, ...more })
    }).catch(() => ({ ok: false })),
    unsent = $('unsent');
  // Whatever was pressed, one line says that nothing came of it. A picture that is open lies above everything else.
  unsent.hidden = answer.ok;
  if (!answer.ok) {
    clearTimeout(told);
    unsent.classList.remove('got');
    text(
      unsent,
      answer.status === 413
        ? say('This is too long and was not sent. Say it in several parts.', '太长了，没有送出去。请分几次说。')
        : say(
            'It did not arrive. See whether the migration still runs, and try again.',
            '没有送到。看看迁移程序还在不在运行，再试一次。'
          )
    );
    ($('viewer').open ? $('viewer') : document.body).append(unsent);
  }
  return answer;
};
/**
 * Fills `box` with an element for each of `items`. One that is there already is not touched: taken out and put back it
 * would lose the focus, what is being typed into it, and every movement that it is in.
 */
function fill(box, items) {
  const keys = new Set(items.map(one => one.key)),
    known = new Map([...box.children].map(one => [one.dataset.key, one]));
  for (const one of [...box.children]) if (!keys.has(one.dataset.key)) one.remove();
  items.forEach(({ key, make, update }, at) => {
    const one = known.get(key) ?? make();
    one.dataset.key = key;
    if (box.children[at] !== one) box.insertBefore(one, box.children[at] ?? null);
    update?.(one);
  });
}

/* Time */

function span(milliseconds) {
  const seconds = Math.max(0, Math.round(milliseconds / 1000)),
    minutes = Math.round(seconds / 60);
  if (seconds < 60) return say(`${seconds} s`, `${seconds} 秒`);
  if (minutes < 60) return say(`${minutes} min`, `${minutes} 分钟`);
  return say(
    `${Math.floor(minutes / 60)} h ${minutes % 60} min`,
    `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`
  );
}
/** How much of something is probably done that tells nothing of itself. It slows down and never quite arrives. */
const guess = (spent, expected) => {
  const share = spent / Math.max(1, expected);
  return share < 0.75 ? share : 1 - 0.25 * Math.exp((0.75 - share) / 0.6);
};
/** How far a job is, from 0 to 1: by what it says, by the lines that are there, or by the time it usually takes. */
function partOf(job) {
  const live = now.get(job.id);
  if (job.status === 'playing' && live?.part !== undefined) return live.part;
  // Where nobody works, time brings nothing further.
  const byTime = isIdle() ? 0 : guess(Date.now() - (job.since ?? Date.now()), job.expect ?? 60_000);
  if (job.status !== 'writing') return byTime;
  return Math.max(byTime * 0.9, Math.min(0.94, (0.9 * (job.written ?? 0)) / Math.max(40, job.lines)));
}
/** How far each job was when it was drawn last, within the turn or the play that it is in. */
const furthest = new Map();
/**
 * How much of a job is behind it, from 0 to 1. Each turn, look and play takes its share of what was left, as nobody
 * knows how many there will be, so this never goes back.
 */
function progressOf(job) {
  const { turns = 0, looks = 0, confirms = 0, plays = 0 } = job,
    steps = turns + (isPiece(job) ? looks + confirms : plays),
    after = count => (count ? 1 - 0.4 * 0.62 ** (count - 1) : 0),
    known = furthest.get(job.id),
    before = known?.steps === steps ? known.part : 0,
    // The short steps between two long ones bring nothing further.
    part = ['checking', 'joining', 'queued', 'waiting'].includes(job.status) ? before : Math.max(before, partOf(job));
  furthest.set(job.id, { steps, part });
  return after(steps) + (after(steps + 1) - after(steps)) * part;
}
function setPart(bar, part) {
  bar.style.setProperty('--part', part.toFixed(4));
  bar.setAttribute('aria-valuenow', Math.round(part * 100));
}
const meter = (part, kind = '') => {
  const bar = put('span', `meter ${kind}`, put('i'), { role: 'progressbar' });
  setPart(bar, part);
  return bar;
};

/* What is going on */

const /** Whether somebody works on it now, and hears what is said here. */
  isLive = () => run.status === 'running' && !gone && !look && !stopping,
  /** Whether nobody works on it, whatever its pieces say of themselves. */
  isIdle = () => run.status !== 'running' || gone || look,
  /** Whether somebody has closed the work for today. A page that only shows it finds that of an earlier day. */
  isLeft = () => left || (run.leaving && !look),
  canAct = () => !gone && !look && !stopping && !isLeft() && ['running', 'finished', 'needs you'].includes(run.status),
  /** Whether a click on “Stop” is the second one. */
  isSure = () => Date.now() - stopAsked < 5000,
  /** What stands there as running although nobody works on it was cut off. */
  statusNow = () => (run.status === 'running' && (look || (stopping && gone)) ? 'stopped' : run.status),
  activeJobs = () => run.jobs.filter(job => ACTIVE.includes(job.status)),
  /** How much of the tools has arrived, while they are fetched. */
  fetched = () => now.get('tools')?.all && now.get('tools'),
  stageNow = () => run.stages.find(one => one.status === 'running'),
  screensOf = way => Object.entries(run.screens ?? {}).filter(([, one]) => one.way === way),
  isWrong = one => one.status === 'different' || one.status === 'missing' || Boolean(one.elsewhere),
  isClose = one => one.status === 'close' && !one.elsewhere,
  isMeant = one => one.status === 'explained' && !one.elsewhere,
  closeOnes = () => Object.values(run.screens ?? {}).filter(isClose);

const weight = job => (isPiece(job) ? 40 + job.lines : 60);
function writtenPart() {
  const partIn = job => {
      if (['done', 'aside'].includes(job.status)) return 1;
      return ACTIVE.includes(job.status) || job.behind ? progressOf(job) * 0.95 : 0;
    },
    all = run.jobs.reduce((sum, job) => sum + weight(job), 0),
    done = run.jobs.reduce((sum, job) => sum + weight(job) * partIn(job), 0);
  return all ? done / all : 0;
}
const jobName = (job, most) => nameOfJob(job, chinese, most);
const screenName = key => nameOfScreen(run.screens, key, chinese, run.ways ?? {});
/** Words with room before letters of another script: “正在重写 HomeScene”. */
const joined = (words, more) =>
  /^[\w“「]/.test(more) && /[\u4e00-\u9fff]$/.test(words) ? `${words} ${more}` : `${words}${more}`;

const hourOf = at => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** The time of day, and the day too once it is over. */
function clockOf(at) {
  const day = new Date(at);
  return day.toDateString() === new Date().toDateString()
    ? hourOf(at)
    : `${say(`${day.toLocaleString('en', { month: 'short' })} ${day.getDate()},`, `${day.getMonth() + 1} 月 ${day.getDate()} 日`)} ${hourOf(at)}`;
}

/** Where the bird is, from 0 to 1. What was set aside keeps it from the other bank. */
function course() {
  const all = run.jobs.reduce((sum, job) => sum + weight(job), 0),
    aside = run.jobs.reduce((sum, job) => sum + (job.status === 'aside' ? weight(job) : 0), 0);
  let sum = 0;
  for (const { id, status, began } of run.stages) {
    const isLacking = id === 'write' && aside && status === 'done';
    if (isLacking) sum += COURSE[id] * (1 - aside / all);
    else if (status === 'done' || status === 'skipped') sum += COURSE[id];
    else if (status === 'running')
      sum += COURSE[id] * (id === 'write' ? writtenPart() : (now.get(id)?.part ?? guess(Date.now() - began, 120_000)));
    if (isLacking || status === 'running' || status === 'failed') break;
  }
  return Math.min(1, sum / 100);
}
function timeLeft() {
  const { left } = now.get('write') ?? {};
  if (stageNow()?.id !== 'write' || left === undefined) return '';
  const words = toGo(left, chinese);
  return say(` ${words[0].toUpperCase()}${words.slice(1)}.`, `${words}。`);
}

/** Whether something is otherwise by now because its owner asked for it. */
const hasWishes = () => run.jobs.some(job => job.asked && job.met && !job.back);
function headline() {
  const { waiting, paused } = run,
    status = statusNow();
  if (gone && status === 'running')
    return say(
      'The migration has stopped answering. Run the same command to go on.',
      '和迁移程序断开了。再运行同一条命令就能接着走。'
    );
  if (status === 'failed') {
    const stage = run.stages.find(one => one.status === 'failed');
    return stage
      ? say(`It stopped at “${STAGE_WORDS[stage.id][0]}”.`, `停在「${STAGE_WORDS[stage.id][1]}」这一步了。`)
      : say('It stopped here.', '停在这里了。');
  }
  if (status === 'stopped') {
    const soFar = tally(run.jobs, chinese);
    return say(
      `Stopped${soFar && `, with ${soFar}`}. What is done is kept, and so is what is half written. The same command goes on from here.`,
      `已经停下${soFar && `，${soFar}`}。做好的、写到一半的都留着，再运行同一条命令就接着走。`
    );
  }
  if (status === 'planned') return say('The plan is made. Nothing is written yet.', '计划排好了，还没有动笔。');
  if (status === 'finished') {
    const { same, ...rest } = outcomeOf(run),
      [en, zh] = exceptions(rest);
    return say(
      `It is across. ${[`${same} screens agree with the original`, ...en].join(', ')}.`,
      `到了。${[`${same} 幅画面和原作一致`, ...zh].join('，')}。`
    );
  }
  if (status === 'needs you') return of(broughtOver(outcomeOf(run)));
  if (stopping) return say('Stopping. What is there is put away first.', '正在停下，先把做好的收起来。');
  if (paused)
    return say('Resting, because you asked. What runs now still ends.', '按你的意思歇着。手上这一步做完就停。');
  if (waiting) {
    // The words are those of the beginning, but the time is what is left of it.
    const minutes = waiting.minutes - (Date.now() - waiting.since) / 60_000;
    return wordsOf({ code: 'waits', ...waiting, minutes: Math.max(0.02, minutes) }, chinese);
  }
  const stage = stageNow()?.id;
  if (stage === 'tools')
    return fetched()
      ? say(
          'Fetching the tools. Only the first time takes this long.',
          '正在下载要用的工具。只有第一次要等，以后就不用了。'
        )
      : say('Getting the tools ready.', '正在准备要用的工具。');
  if (stage === 'study')
    return say('Playing the original by itself, to see all that is in it.', '正在自己玩原作，看看里面都有什么。');
  if (stage === 'scout')
    return say(
      'Playing did not show everything. An AI looks in the code for how to get to the rest.',
      '刚才没玩到的地方，正让 AI 对着代码找怎么走过去。'
    );
  if (stage === 'rewrite')
    return say('Carrying pictures, sounds and interfaces over.', '正在把图片、声音和界面搬过去。');
  if (stage === 'hand-over') return say('Writing down how to go on with the game.', '正在写怎样继续做这款游戏。');
  const jobs = activeJobs(),
    pieces = jobs.filter(isPiece),
    writing = pieces.filter(job => job.status === 'writing'),
    soFar = tally(run.jobs, chinese),
    namesOf = list => comma(list.flatMap(job => job.names.slice(0, 3)).slice(0, 4)),
    isShared = list => list.every(job => job.kind === 'common');
  if (writing.length)
    return (
      (isShared(writing)
        ? say('Writing first what all screens share.', '先写各处都要用的部分。')
        : say(`Writing ${namesOf(writing)} anew.`, `${joined('正在重写', namesOf(writing))}。`)) +
      say(` ${soFar}.`, `${soFar}。`) +
      timeLeft()
    );
  if (pieces.length)
    return (
      (isShared(pieces)
        ? say('Checking what all screens share against the original.', '正在拿原作核对各处都要用的部分。')
        : say(`Checking ${namesOf(pieces)} against the original.`, `${joined('正在拿原作核对', namesOf(pieces))}。`)) +
      say(` ${soFar}.`, `${soFar}。`) +
      timeLeft()
    );
  const mending = jobs.filter(job => job.status === 'mending');
  if (mending.length)
    return (
      (mending.every(job => job.asked)
        ? say(
            'Changing what you asked for. After that it looks through all screens once more.',
            '正在照你说的改，改好以后还会把全部画面再核对一遍。'
          )
        : hasWishes()
          ? say(
              'Looking through all screens once more. What you asked for stays, and the rest is made like the original.',
              '正在把全部画面再核对一遍：你要的改动会留着，别的改得和原作一样。'
            )
          : say('Mending what differs.', '正在修正和原作不一样的地方。')) +
      say(` ${soFar}.`, `${soFar}。`) +
      timeLeft()
    );
  if (jobs.some(job => job.status === 'playing'))
    return (
      say(`Both games are played with the same steps. ${soFar}.`, `新旧两边正在照同样的步骤玩。${soFar}。`) + timeLeft()
    );
  return `${of(RUN_WORDS[status])}${say('.', '。')}${timeLeft()}`;
}

/* Somebody who does something else meanwhile */

const canNote = () => 'Notification' in window && Notification.permission === 'granted',
  /** Whether somebody wants to be called, and whether this page can. After it was loaded anew it takes a click first. */
  wantsCall = () => remember('migrate-call') === 'yes',
  isToCall = () => wantsCall() && (canNote() || Boolean(bell));
/** Rings where the browser lets no page show a message. Only a click lets a page make a sound. */
let bell;
const makeBell = () => (bell ??= 'AudioContext' in window ? new AudioContext() : undefined);
function ring() {
  [660, 880].forEach((tone, n) => {
    const at = bell.currentTime + n * 0.25,
      sound = bell.createOscillator(),
      volume = bell.createGain();
    sound.frequency.value = tone;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.2, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.6);
    sound.connect(volume).connect(bell.destination);
    sound.start(at);
    sound.stop(at + 0.7);
  });
}
/** What is worth calling somebody for, as it was when the page looked last. */
let toldOf;
function call() {
  const waits = run.jobs.filter(job => job.status === 'aside').length + run.questions.filter(one => !one.answer).length,
    before = toldOf;
  toldOf = { status: run.status, waits };
  if (!before || !isToCall()) return;
  const ended = before.status === 'running' && !['running', 'stopped'].includes(run.status);
  // The first thing that waits is enough. It goes on without an answer, so there is no hurry with the others.
  if (!ended && !(document.hidden && !before.waits && waits)) return;
  if (!canNote()) return ring();
  const note = new Notification(run.title ?? 'Egret Migrate', {
    body: ended
      ? headline()
      : say('Something for you to look at. It goes on meanwhile.', '有一处想请你看一眼，其余的照样在做。'),
    tag: 'egret-migrate'
  });
  note.onclick = () => {
    window.focus();
    note.close();
  };
}

/* The river */

/** What the game was made with. A migration that was begun by an earlier tool moves Egret 5. */
const fromName = n => (run.origin?.name ?? ['Egret 5', '白鹭 5'])[n];

function drawRiver() {
  const going = isLive() && !run.paused && !run.waiting,
    at = course();
  text($('title'), run.title ?? say(`${fromName(0)} to Egret 7`, `${fromName(1)} 到白鹭 7`));
  text($('headline'), headline());
  document.title = `${run.title ?? 'Egret Migrate'} · ${of(RUN_WORDS[statusNow()])}`;
  document.body.classList.toggle('going', going);
  $('bird').classList.toggle('still', !going);
  $('bird').classList.toggle('far', at > 0.5);
  $('bird').style.left = `${at * 100}%`;
  $('pause').hidden = $('stop').hidden = !isLive();
  text($('pause'), run.paused ? say('Go on', '继续') : say('Pause', '歇一下'));
  text($('stop'), isSure() ? say('Click again to stop', '再点一次就停') : say('Stop', '停下'));
  $('pause').title = run.paused
    ? say('It goes on where it rested', '从歇着的地方接着做')
    : say(
        'What runs now still ends, and then it rests until you click “Go on”. Nothing is lost.',
        '手上这一步做完就歇着，点“继续”再接着做，什么都不会丢。'
      );
  $('stop').title = say(
    'Ends the command in the terminal. What is done is kept, and the same command goes on from here.',
    '结束终端里的那条命令。做好的都留着，以后再运行同一条命令就接着做。'
  );
  text($('language'), say('中文', 'English'));
  $('call').hidden = !isLive();
  text(
    $('call'),
    isToCall()
      ? canNote()
        ? say('You will be told', '到时会叫你')
        : say('It will ring', '到时会响一声')
      : wantsCall()
        ? say('Click here, or it cannot ring', '点一下，到时才会响')
        : say('Notify me', '做完叫我')
  );
  $('wait').hidden = !run.waiting || !isLive();
  if (run.waiting) {
    const left = run.waiting.since + run.waiting.minutes * 60_000 - Date.now();
    text($('wait'), say(`goes on in ${span(left)}`, `${span(left)}后继续`));
  }
  let sum = 0;
  const stones = run.stages.map(({ id, status }) => {
    const at = sum + COURSE[id] / 2;
    sum += COURSE[id];
    return { at, status, words: of(STAGE_WORDS[id]) };
  });
  const key = JSON.stringify(stones);
  if ($('stones').dataset.key === key) return;
  $('stones').dataset.key = key;
  $('stones').replaceChildren(
    ...stones.map(({ at, status, words }) => {
      const stone = put('li', status, words, status === 'running' ? { 'aria-current': 'step' } : {});
      stone.style.left = `${at}%`;
      return stone;
    })
  );
}

/* The two games side by side */

/** Shows a picture without a gap: the last one stays until the next one is there. */
function show(img, address) {
  if (img.dataset.next === address) return;
  img.dataset.next = address;
  const next = new Image();
  next.onload = () => {
    if (img.dataset.next !== address) return;
    img.src = address;
    const { naturalWidth: width, naturalHeight: height } = next;
    if (width && height) document.documentElement.style.setProperty('--shape', `${width} / ${height}`);
  };
  next.src = address;
}
function caption(figure, title, words = '') {
  const box = figure.querySelector('figcaption'),
    [name, more] = box.children.length ? box.children : [put('b'), put('span')];
  if (!name.parentNode) box.append(name, ' ', more);
  text(name, title);
  text(more, words);
}
/** What was pressed last, in both games. */
function press(words) {
  const chip = $('press');
  if (chip.dataset.words === words) return;
  chip.dataset.words = words;
  chip.replaceChildren(...(words ? [put('small', '', say('Pressed', '按下')), words] : []));
  chip.classList.remove('fresh');
  void chip.offsetWidth;
  chip.classList.add('fresh');
}
/** Shows where a finger went down, on the picture of a game. */
function touch(figure, at) {
  const [number, x, y] = at ?? [];
  if (number === undefined || figure.dataset.touch === String(number)) return;
  figure.dataset.touch = number;
  const spot = put('i', 'touch');
  Object.assign(spot.style, { left: `${x * 100}%`, top: `${y * 100}%` });
  figure.querySelector('.glass').append(spot);
  setTimeout(() => spot.remove(), 900);
}
/** What stands between both games. Its parts stay, so that the bar moves on instead of jumping. */
function middle({ title = '', part, done = false, from = '', to = '', counts = [] } = {}) {
  const box = $('act');
  if (!box.children.length) box.append(put('b'), meter(0), put('div', 'under', [put('span'), put('span')]), put('ul'));
  const [name, bar, under, list] = box.children;
  text(name, title);
  bar.hidden = part === undefined;
  bar.classList.toggle('done', done);
  setPart(bar, part ?? 0);
  under.hidden = !from && !to;
  text(under.children[0], from);
  text(under.children[1], to);
  fill(
    list,
    counts.map(([words, value]) => ({
      key: words,
      make: () => put('li', '', [words, put('strong')]),
      update: one => text(one.querySelector('strong'), String(value))
    }))
  );
}
const percent = part => `${Math.round(part * 100)}%`;

/** Every stage in a line of its own: what it does, how long it lasts, and how far the one is that runs. */
function drawAhead() {
  const box = $('ahead'),
    [title, words, about, list] = box.children;
  text(title, say('What it does now, all by itself', '接下来它会自己做完这几步'));
  text(
    words,
    say(
      'Nobody has to watch. Leave the computer on and the window of the terminal open. This page may be closed.',
      '不用守着。电脑别关，运行命令的那个窗口也别关；这个网页关掉没关系。'
    )
  );
  // The steps stand there all the same. Who does them says so only while somebody does.
  title.hidden = words.hidden = !isLive();
  const { source, out } = run.options ?? {},
    folderOf = place => place?.split(/[\\/]/).at(-1),
    writers = comma(run.agents.map(one => one.name));
  about.hidden = !source || !out;
  text(
    about,
    say(
      `The old game: ${folderOf(source)}. It is only read. The new one goes beside it, as ${folderOf(out)}${writers ? `, written by ${writers} on this computer` : ''}.`,
      `旧工程：${folderOf(source)}，只看不改。新工程会放在它旁边：${folderOf(out)}${writers ? `，由这台电脑上的 ${writers} 来写` : ''}。`
    )
  );
  fill(
    list,
    run.stages.map(({ id }) => ({
      key: id,
      make: () => put('li', '', [put('b'), put('span'), put('p'), meter(0), put('small')]),
      update(one) {
        const { status, began } = run.stages.find(other => other.id === id),
          [name, long, does, bar, far] = one.children,
          { here, all, left } = (id === 'tools' && fetched()) || {},
          part = all ? Math.min(0.97, here / all) : guess(Date.now() - began, id === 'tools' ? 20_000 : 300_000);
        one.className = status;
        text(name, of(STAGE_WORDS[id]));
        text(long, status === 'done' ? say('done', '好了') : of(STAGE_PLANS[id].takes));
        text(does, of(STAGE_PLANS[id].does));
        bar.hidden = far.hidden = status !== 'running' || isIdle();
        setPart(bar, part);
        text(
          far,
          all
            ? say(`${Math.min(here, all)} of about ${all} MB`, `${Math.min(here, all)} MB / 共约 ${all} MB`) +
                (left ? say(', ', '，') + toGo(left, chinese) : '')
            : ''
        );
      }
    }))
  );
}

let turn = 0;
function drawTheatre() {
  const [left, right] = [$('left'), $('right')],
    oldGame = say(`${fromName(0)}, the original`, `${fromName(1)} 原作`),
    newGame = say(`Egret ${run.engine}, written anew`, `白鹭 ${run.engine} 新作`),
    stage = stageNow(),
    isStill = isIdle(),
    playing = !isStill && run.jobs.find(job => job.status === 'playing' && now.get(job.id)?.old),
    writing = isStill
      ? []
      : run.jobs.filter(job => isPiece(job) && ['writing', 'checking', 'judged'].includes(job.status)),
    screens = Object.values(run.screens ?? {});
  right.classList.remove('drawing', 'empty');
  // Two empty frames tell nobody anything. Until there is a picture, what is to come stands there.
  const isBefore = !screens.length && !run.jobs.length && !now.get('study')?.old;
  $('theatre').hidden = isBefore;
  $('ahead').hidden = !isBefore;
  if (isBefore) return drawAhead();

  if (playing && !run.waiting) {
    const live = now.get(playing.id);
    show(left.querySelector('img'), `${file('live/old.jpg')}?${live.old}`);
    if (live.new) show(right.querySelector('.drawn'), `${file('live/new.jpg')}?${live.new}`);
    else right.classList.add('empty');
    touch(left, live.touchOld);
    touch(right, live.touchNew);
    caption(left, oldGame);
    caption(right, newGame);
    press(live.did ?? '');
    middle({
      title: say('Both get the same presses', '两边按下同一个地方'),
      part: partOf(playing),
      from: jobName(playing, 3),
      to: percent(partOf(playing))
    });
    return undefined;
  }
  if (!isStill && stage && ['study', 'scout'].includes(stage.id) && !run.waiting) {
    const live = now.get('study') ?? {};
    if (live.old) show(left.querySelector('img'), `${file('live/old.jpg')}?${live.old}`);
    else if (screens.length) show(left.querySelector('img'), file(screens[turn % screens.length].old));
    right.classList.add('empty');
    touch(left, live.touchOld);
    caption(left, oldGame);
    caption(right, newGame, say('waits for its turn', '等看完原作再动笔'));
    press(live.did ?? '');
    middle({
      title:
        stage.id === 'study'
          ? say('Pressing whatever can be pressed', '能按的都按一遍')
          : say('Looking for what was not reached', '找还没走到的地方'),
      part: live.part ?? guess(Date.now() - stage.began, 300_000),
      counts: [
        ...(live.seen ? [[say('Screens so far', '已经看到的画面'), live.seen]] : []),
        ...(run.study
          ? [[say('Of what it can do, seen so far', '它会做的事，已经见到'), `${run.study.ran} / ${run.study.does}`]]
          : [])
      ]
    });
    return undefined;
  }
  press('');
  if (writing.length && !run.waiting) {
    // Each piece stays for a while. With another one every moment the picture would seem to go back.
    const job = writing[Math.floor(turn / 4) % writing.length],
      own = job.screens ?? [],
      // What every screen uses is none of its own, so it colours none.
      screen = run.screens?.[own[turn % own.length]] ?? screens[turn % Math.max(1, screens.length)],
      part = progressOf(job),
      drawn = own.length ? part : 0;
    if (screen) {
      const old = file(screen.old);
      show(left.querySelector('img'), old);
      show(right.querySelector('.plan'), old);
      show(right.querySelector('.drawn'), old);
      right.classList.add('drawing');
      right.style.setProperty('--drawn', percent(drawn));
    }
    caption(left, oldGame);
    caption(
      right,
      newGame,
      own.length
        ? say(
            'for now a picture of the original, which gets its colours as the code grows',
            '先用原作的画面占着，代码写到多少就上多少颜色'
          )
        : say('first what all screens share', '先写各处都要用的部分，画面还没开始')
    );
    middle({ title: jobName(job), part, from: of(STATUS_WORDS[job.status]), to: percent(part) });
    return undefined;
  }
  // Nothing moves, so the screens that are across go by one after another.
  const across = screens.filter(one => one.new && isRight(one)),
    all = across.length ? across : screens,
    one = all[turn % Math.max(1, all.length)];
  if (one?.old) show(left.querySelector('img'), file(one.old));
  if (one?.new) show(right.querySelector('.drawn'), file(one.new));
  else right.classList.add('empty');
  caption(left, oldGame);
  caption(
    right,
    newGame,
    one?.new ? '' : say('Its pictures come once both games are compared', '写好以后新旧对照时，这里才有画面')
  );
  if (run.waiting && isLive()) {
    const all = run.waiting.minutes * 60_000,
      spent = Math.min(all, Date.now() - run.waiting.since);
    return middle({
      title: say('Resting for a while', '先歇一会儿'),
      part: spent / all,
      from: say('It goes on by itself', '到点自动继续'),
      to: span(all - spent)
    });
  }
  return middle(
    across.length
      ? {
          title: say(`${across.length} screens are across`, `${across.length} 幅画面已经过来`),
          part: across.length / screens.length,
          done: true
        }
      : run.jobs.length
        ? { title: tally(run.jobs, chinese), part: writtenPart() }
        : {}
  );
}

/** Under each phone, a way to play that game by hand, once it is there. It opens in a tab of its own. */
function drawPlay() {
  for (const [id, name, isThere, words] of [
    ['left', 'old', Boolean(run.study), say('Play the original', '玩一玩原作')],
    ['right', 'new', ['finished', 'needs you'].includes(run.status), say('Play the new game', '玩一玩新游戏')]
  ]) {
    // It could be played already, and is being changed now.
    const isBusy = !isThere && name === 'new' && Boolean(run.report) && isLive();
    let link = $(id).querySelector('.play');
    if (!link)
      $(id).append((link = put('a', 'play', [], { href: `/play#${name}`, target: '_blank', rel: 'noopener' })));
    link.hidden = !(isThere || isBusy) || gone;
    link.classList.toggle('busy', isBusy);
    if (isBusy) link.removeAttribute('href');
    else link.setAttribute('href', `/play#${name}`);
    text(link, isBusy ? say('Being changed. Then it can be played again', '正在改，改好就能再玩') : words);
  }
}

/* Who works on what */

const ACTS = {
  reads: ['reading', '在读'],
  writes: ['writing', '在写'],
  searches: ['looking for', '在找'],
  seeks: ['looking through the code', '在查代码'],
  runs: ['running a command', '在跑一条命令'],
  says: ['', ''],
  thinks: ['thinking', '在想']
};
const nameOf = place => (/^[\w@./\\-]+\.\w+$/.test(place ?? '') ? place.split(/[\\/]/).at(-1) : place);
/** Whoever has the job in hand. The code is looked at by another one than the one who wrote it. */
const agentOf = job => {
  const all = run.agents.length,
    number = (job.agent ?? 0) + (job.status === 'judged' && all > 1 ? 1 : 0);
  return ['queued', 'playing', 'joining', 'checking'].includes(job.status)
    ? ''
    : (run.agents[number % all]?.name ?? '');
};
/** What is done on a job at this moment. An agent that has not been heard for a while thinks: files are read at once. */
function doingOn(job) {
  const { act, what, did = '', lines, at = Date.now() } = now.get(job.id) ?? {},
    quiet = Date.now() - at;
  if (!act || act === 'plays') return did;
  if (act === 'thinks' || (act !== 'runs' && quiet > 15_000))
    return [of(ACTS.thinks), quiet > 60_000 ? say(`for ${span(quiet)}`, `，已经 ${span(quiet)}`) : '']
      .filter(Boolean)
      .join(say(' ', ''));
  if (act === 'searches' && !what) return of(ACTS.seeks);
  // The command itself is for programmers, who point at it.
  if (act === 'runs') return of(ACTS.runs);
  // An answer for the tool is not for people.
  if (act === 'says' && /^[[{`]/.test(what)) return say('writing down what it found', '在写核对的结果');
  // It ends its turn with that, as the tool runs everything for it. To others it sounds like a failure.
  if (act === 'says' && /(?:不能|无法|没法|没有)运行|(?:can(?:no|')t|could not|unable to) run/i.test(what))
    return say('done with this step, to be checked now', '这一步写完了，交给工具检查');
  return [of(ACTS[act]), nameOf(what), lines > 9 ? say(`line ${lines}`, `第 ${lines} 行`) : '']
    .filter(Boolean)
    .join(' ');
}
function dressDesk(desk, job) {
  const spent = Date.now() - (job.since ?? Date.now()),
    expected = job.expect ?? 60_000,
    doing = doingOn(job),
    [from, to] = desk.querySelectorAll('.under span');
  text(desk.querySelector('h3'), jobName(job));
  text(desk.querySelector('em'), of(STATUS_WORDS[job.status]));
  text(desk.querySelector('p span'), run.waiting?.jobs?.includes(job.id) ? say('rests until then', '先歇着') : doing);
  const { act, what = '' } = now.get(job.id) ?? {};
  desk.querySelector('p').title = act === 'runs' ? what : '';
  desk.querySelector('.meter').hidden = desk.querySelector('.under').hidden = job.status === 'queued';
  setPart(desk.querySelector('.meter'), progressOf(job));
  text(
    from,
    [
      agentOf(job),
      job.status === 'writing' && job.written ? say(`${job.written} lines so far`, `已有 ${job.written} 行`) : ''
    ]
      .filter(Boolean)
      .join(say(', ', '，'))
  );
  text(
    to,
    // Nobody minds some seconds.
    spent > expected * 1.3 && spent > expected + 60_000
      ? say(`${span(spent)}, longer than usual`, `已经 ${span(spent)}，比平常久`)
      : say(`${span(spent)} of about ${span(expected)}`, `已经 ${span(spent)}，一般 ${span(expected)}`)
  );
}
function drawDesks() {
  const jobs = isIdle() ? [] : activeJobs();
  $('desks').hidden = !jobs.length;
  fill(
    $('desks'),
    jobs.map(job => ({
      key: job.id,
      make: () =>
        put('div', 'desk', [
          put('h3'),
          put('p', '', [put('em'), ' ', put('span')]),
          meter(0),
          put('div', 'under', [put('span'), put('span')])
        ]),
      update: desk => dressDesk(desk, job)
    }))
  );
}

/* What waits for a person */

/** What the agents say of a job in their own words. */
const quoteOf = job =>
  job?.reasons?.length
    ? [put('blockquote', '', [put('small', '', say('The AI says', 'AI 的原话')), job.reasons[0]])]
    : [];

/** Why a run could not go on, by its code. The message itself is shown with it. */
const FAILURES = {
  AUTO_ORIGINAL: [
    'The old game hardly runs by itself, so there is nothing to compare with. It may wait for a server, a saved game or a parameter.',
    '原作自己几乎跑不起来，没有东西可以对照。它可能在等服务器、存档或网址参数。'
  ],
  AUTO_AGENT: [
    'No AI on this computer can write the game.',
    '这台电脑上没有能写游戏的 AI。装好 Claude Code、Codex 或 WorkBuddy 的命令行就行。'
  ],
  AUTO_INSTALL: ['A tool could not be installed.', '有个工具没装上。'],
  AUTO_ENGINE: ['The engine could not be fetched.', '新引擎没有下载下来，多半是网络的问题。'],
  AUTO_WING: ['Egret Wing did not start or refused something.', 'Egret Wing 没有启动，或者拒绝了请求。'],
  AUTO_GIT: ['Git could not do its part.', 'Git 没能完成这一步。']
};

/** What somebody typed and did not send yet, by what it is about: a field may be made anew while they write. */
const drafts = new Map(),
  typing = (tag, about, words) =>
    put(tag, '', [], {
      ...{ placeholder: words, 'aria-label': words, value: drafts.get(about) ?? '' },
      oninput() {
        drafts.set(about, this.value);
      }
    });
/** A field and its button. What is typed goes away with the entry once it has arrived. */
function field(about, words, title, send) {
  const input = typing('input', about, words);
  input.onkeydown = event => {
    // Enter also ends a word of an input method.
    if (event.key === 'Enter' && !event.isComposing) input.parentNode.querySelector('button').click();
  };
  return put('div', 'do', [
    input,
    put('button', '', title, {
      type: 'button',
      async onclick() {
        const { ok } = await send(input.value);
        if (ok) {
          drafts.delete(about);
          return this.closest('li').remove();
        }
        input.focus();
        return undefined;
      }
    })
  ]);
}
const button = (words, onclick, kind = '') => put('button', kind, words, { type: 'button', onclick });

const askedEntry = one =>
  put('li', '', [
    put('p', '', one.text),
    ...(canAct()
      ? [
          field(`question ${one.index}`, say('Your answer', '你的回答'), say('Answer', '回答'), async words => {
            const answer = await act('answer', { question: one.index, text: words });
            if (answer.ok) received(say('Got it. The AI does as you say.', '收到，AI 会照你说的办。'));
            return answer;
          }),
          put('p', 'message', say('Without an answer it stays as in the original.', '不回答也行，那就和原作一样。'))
        ]
      : [])
  ]);
function asideEntry(job) {
  const wrong = Object.entries(run.screens ?? {}).find(([, one]) => isWrong(one) && isOnWayOf(job, one));
  return put('li', '', [
    put('b', '', jobName(job)),
    put('p', '', whyAside(job, run, chinese)),
    ...quoteOf(job),
    ...(wrong ? [button(say('Look at the pictures', '看画面'), () => openViewer(wrong[0]), 'quiet')] : []),
    ...(canAct()
      ? [
          field(job.id, say('What to do (optional)', '告诉 AI 怎么办，不写也行'), say('Try again', '再试一次'), words =>
            act('again', { job: job.id, text: words })
          )
        ]
      : [])
  ]);
}
/** Whether the program in the terminal still waits for somebody to settle what is in its way. */
const canRetry = () => Boolean(run.failure?.stays) && !gone && !look;
const failedEntry = ({ code, message = '', chinese: zh }) =>
  put('li', '', [
    ...(FAILURES[code] && !(chinese && zh) ? [put('p', '', of(FAILURES[code]))] : []),
    put('p', FAILURES[code] && !(chinese && zh) ? 'message' : '', (chinese && zh) || message),
    ...(canRetry()
      ? [
          put('p', '', say('Once that is settled, it goes on from here.', '解决以后点一下，会从这里接着做。')),
          put(
            'div',
            'do',
            button(say('Try again', '再试一次'), async event => {
              event.target.disabled = true;
              event.target.disabled = (await act('retry')).ok;
            })
          )
        ]
      : [
          put(
            'p',
            '',
            say(
              'Once that is settled, run the same command again. It goes on from here.',
              '解决以后再运行同一条命令，会从这里接着做。'
            )
          ),
          ...againEntry()
        ])
  ]);
/** The command that goes on from here, to be taken over into a terminal. */
const againEntry = () =>
  again
    ? [
        put('pre', 'again', again),
        button(
          say('Copy it', '复制'),
          async ({ target }) => {
            await navigator.clipboard.writeText(again);
            target.textContent = say('Copied', '复制好了');
          },
          'quiet'
        )
      ]
    : [];
/** What there is to do at the end, in the last entry. */
function lastWords() {
  if (isLeft())
    return look
      ? say('This page may be closed.', '这个网页可以关掉了。')
      : say(
          'This page may be closed. To change something later, run this in a terminal:',
          '这个网页可以关掉了。以后想接着改，在终端里运行：'
        );
  if (statusNow() === 'stopped' && !look)
    return say(
      'All that was done is kept. To go on from here, run the command of before once more in a terminal, or this one, which does the same. This page then goes on by itself:',
      '做好的都留着。想接着做，在终端里再运行原来那条命令，或者下面这一条，两条都行，这个网页会自己接上：'
    );
  if (gone)
    return say(
      'The program in the terminal does not answer any more. To go on, run the command of before once more there, or this one. This page then goes on by itself:',
      '和终端里的程序断开了。想接着做，在终端里再运行原来那条命令，或者下面这一条，两条都行，这个网页会自己接上：'
    );
  if (look)
    return say(
      'This page only shows it. To go on or to change something, run this in a terminal:',
      '这里只能看。想接着做，或者想改什么，在终端里运行：'
    );
  return Object.values(run.screens ?? {}).some(one => isRight(one) || isWrong(one))
    ? say(
        'To have something changed, write it in the line at the bottom. For one screen, open it below and say it there.',
        '还想改什么，写在网页最下面那一行；只改某一幅画面，就在下面点开它，在那里说。'
      )
    : say(
        'Nothing could be compared yet, so there is nothing to look through.',
        '还没有画面能对照，暂时没什么可看的。'
      );
}
/** What was asked for and is done, the last first. Not everything that somebody says asks for a change. */
const wishesDone = () =>
  run.jobs
    .filter(job => job.asked && job.status === 'done' && (job.met || !job.maybe))
    .slice(-3)
    .reverse();
const wishLine = ({ asked, answer = '', met: isMet, look: place, screen = place }) =>
  put('p', 'wish', [
    `“${withoutStop(asked)}”${isMet ? say(' is done. ', '改好了。') : say(' needed no change. ', '看过了，不用改。')}${answer}`,
    ...(run.screens?.[screen] ? [button(say('Look at it', '看一眼'), () => openViewer(screen), 'quiet')] : [])
  ]);
const lastEntry = () =>
  put('li', '', [
    ...wishesDone().map(wishLine),
    put('p', '', lastWords()),
    ...(isIdle() && !canAct() && !(look && isLeft()) ? againEntry() : []),
    ...(closeOnes().length
      ? [
          button(
            say(
              `Look at the ${closeOnes().length} with a small difference`,
              `看看有很小不同的那 ${closeOnes().length} 幅`
            ),
            () => {
              tab = 'close';
              draw();
              document.querySelector('.album').scrollIntoView({ behavior: 'smooth' });
            },
            'quiet'
          )
        ]
      : []),
    ...(gone || isLeft() || (statusNow() === 'stopped' && !look)
      ? []
      : [
          put('div', 'do', [
            ...(run.report
              ? [button(say('Read the report', '看结果'), () => open(file(run.report), '_blank', 'noopener'))]
              : []),
            ...(run.report && run.web
              ? [
                  button(
                    say('Put it on my web site', '放到网上'),
                    () => open(`${file(run.report)}#web`, '_blank', 'noopener'),
                    'quiet'
                  )
                ]
              : []),
            Object.assign(
              button(say('That is all', '收工'), async () => {
                const { ok } = await act('leave');
                if (ok) left = true;
                draw();
              }),
              {
                title: say(
                  'Ends this page and the command in the terminal. All that was made stays.',
                  '关掉这个网页和终端里的命令。做好的都留着。'
                )
              }
            )
          ])
        ])
  ]);

/** So many things that wait are shown at first. What was shown once stays: somebody may be typing there. */
const FEW = 3,
  met = new Set();
let every = false;
function drawInbox() {
  const aside = isLeft() ? [] : run.jobs.filter(job => job.status === 'aside'),
    // What only waits for another one that was set aside gets no entry of its own.
    waits = aside.filter(job => onlyWaits(job, aside)),
    things = [
      ...run.questions
        .map((one, index) => ({ ...one, index }))
        .filter(one => !one.answer && !isLeft())
        .map(one => ({ id: `question ${one.index}`, make: () => askedEntry(one) })),
      ...aside
        .filter(job => !waits.includes(job))
        .map(job => ({ id: job.id, more: [job.why, job.reasons], make: () => asideEntry(job) }))
    ],
    hasFailed = run.status === 'failed' && run.failure,
    hasLast = !hasFailed && (look || gone || isLeft() || ['stopped', 'finished', 'needs you'].includes(statusNow()));
  for (const id of met) if (!things.some(one => one.id === id)) met.delete(id);
  for (const { id } of things) if (met.size < FEW || every) met.add(id);
  const some = things.filter(({ id }) => met.has(id)),
    entry = (key, make) => ({ key: JSON.stringify([key, chinese, canAct()]), make }),
    left = things.length - some.length;
  $('inbox').hidden = !things.length && !hasLast && !hasFailed;
  // It may lie further down than one sees at first.
  $('asks').hidden = !things.length && !hasFailed;
  text(
    $('asks'),
    hasFailed
      ? say('What to do', '看看怎么办')
      : say(
          things.length === 1 ? '1 thing for you to look at' : `${things.length} things for you to look at`,
          `有 ${things.length} 处想请你看一眼`
        )
  );
  $('inbox').classList.toggle('calm', !things.length && !hasFailed);
  text(
    $('inbox').querySelector('h2'),
    hasFailed
      ? say('It cannot go on', '做不下去了')
      : things.length
        ? say('For you to look at', '想请你看一眼')
        : isLeft()
          ? say('That is all', '收工了')
          : gone && statusNow() === 'running'
            ? say('Cut off', '断开了')
            : statusNow() === 'stopped' && !look
              ? of(RUN_WORDS.stopped)
              : run.status === 'finished'
                ? wishesDone().some(job => job.met)
                  ? say('Done as you asked', '照你说的改好了')
                  : say('All of it is written', '都写好了')
                : look
                  ? say('Only to look at', '只看不动')
                  : of(RUN_WORDS[run.status])
  );
  fill($('inbox').querySelector('ol'), [
    ...(hasFailed ? [entry(['failed', run.failure.message, canRetry()], () => failedEntry(run.failure))] : []),
    ...some.map(({ id, more, make }) => entry([id, more], make)),
    ...(left
      ? [
          entry(['more', left], () =>
            put(
              'li',
              '',
              button(
                say(`Show ${left} more`, `还有 ${left} 处，都列出来`),
                () => {
                  every = true;
                  drawInbox();
                },
                'quiet'
              )
            )
          )
        ]
      : []),
    ...(waits.length
      ? [
          entry(['waits', waits.length], () =>
            put(
              'li',
              '',
              put(
                'p',
                '',
                say(
                  `${waits.length} more can only begin once these are written.`,
                  `另外有 ${waits.length} 处，要等上面的写好才能开始。`
                )
              )
            )
          )
        ]
      : []),
    ...(hasLast
      ? [
          entry(
            [
              'last',
              run.report,
              lastWords(),
              closeOnes().length,
              wishesDone().map(job => [job.id, job.met, job.answer])
            ],
            lastEntry
          )
        ]
      : [])
  ]);
}

/* What was not compared as it should have been */

function drawKnown() {
  const wayName = one => {
      const name = one.replace(/\.mjs$/, ''),
        way = run.jobs.find(job => job.kind === 'walk' && !job.view && job.names[0] === name);
      return way ? jobName(way) : nameOfWay({ ...run.ways?.[name], name }, chinese);
    },
    // While a piece is still being read by another agent, nothing is said of it.
    unread = run.jobs.filter(job => job.unread && job.status === 'done' && isPiece(job)),
    shadersOf = status => (run.shaders ?? []).filter(one => one.status === status).map(one => one.name),
    some = list => {
      const names = comma(list.slice(0, 3));
      return list.length > 3 ? say(`${names} and ${list.length - 3} more`, `${names} 等 ${list.length} 个`) : names;
    },
    [wrong, unseen] = [shadersOf('different'), shadersOf('not compared')],
    told = [
      ...(unread.length
        ? [
            say(
              `Nobody else read the code of ${some(unread.flatMap(job => job.names))}. Only the comparison of the games speaks for it.`,
              `没有别的 AI 核对过这些代码，对不对只看新旧两边的对照：${some(unread.flatMap(job => job.names))}`
            )
          ]
        : []),
      ...run.jobs
        .filter(job => job.leftOut?.length)
        .map(job =>
          say(
            `${jobName(job)}: not even the original gets through ${job.leftOut.length === 1 ? 'this way' : `these ${job.leftOut.length} ways`}, so they were skipped: ${job.leftOut.slice(0, 2).map(wayName).join('; ')}`,
            `${jobName(job)}时，有 ${job.leftOut.length} 条走法连原作也走不完，就跳过了：${job.leftOut.slice(0, 2).map(wayName).join('；')}${job.leftOut.length > 2 ? '……' : ''}`
          )
        ),
      ...(wrong.length
        ? [say(`The effect ${some(wrong)} is drawn differently.`, `画面特效 ${some(wrong)} 画出来和原作不一样。`)]
        : []),
      ...(unseen.length
        ? [say(`The effect ${some(unseen)} could not be compared.`, `画面特效 ${some(unseen)} 没能对照。`)]
        : []),
      ...(run.shaders?.length && !wrong.length && !unseen.length
        ? [
            say(
              `Every effect was compared by itself (${run.shaders.length}), and is drawn alike.`,
              `${run.shaders.length} 个画面特效单独对照过，画得和原作一样。`
            )
          ]
        : [])
    ];
  $('known').hidden = !told.length;
  text($('known').querySelector('h2'), say('Good to know', '有几点先说明'));
  fill(
    $('known').querySelector('ul'),
    told.map(words => ({ key: words, make: () => put('li', '', words) }))
  );
}

/** What the agents decided to do otherwise than the original, the last first, and how to have the original back. */
function drawDecided() {
  const list = (run.decisions ?? [])
      .map((one, index) => ({ ...one, index }))
      // What its owner asked for is no decision of anybody else.
      .filter(one => !one.yours && !one.hidden)
      .reverse(),
    some = allDecided ? list : list.slice(0, 3),
    box = $('decided'),
    more = $('more-decided');
  box.hidden = !list.length;
  text(box.querySelector('h2'), say('Decided for you', '它替你拿的主意'));
  text(
    box.querySelector('p'),
    say(
      'What will not be quite as in the original, and why.',
      `这些地方会和原作不太一样。${canAct() ? '不想要的，点一下就照原作的来。' : ''}`
    )
  );
  fill(
    box.querySelector('ul'),
    some.map(({ index, text: told, words = told, undone }) => ({
      key: `${index} ${undone} ${chinese} ${canAct()} ${words}`,
      make: () =>
        put('li', undone ? 'undone' : '', [
          put('span', '', words),
          ...(undone
            ? [put('small', '', say(' It is taken back.', ' 已经让它照原作的来'))]
            : canAct()
              ? [
                  button(
                    say('As in the original, please', '照原作的来'),
                    () => act('undo', { decision: index }),
                    'quiet'
                  )
                ]
              : [])
        ])
    }))
  );
  more.hidden = list.length <= 3;
  text(more, allDecided ? say('Show less', '收起') : say(`Show all ${list.length}`, `全部 ${list.length} 处`));
  more.onclick = () => {
    allDecided = !allDecided;
    drawDecided();
  };
}

function drawStory() {
  // Beside what waits for a person the past is of less interest.
  const few = $('inbox').hidden || $('inbox').classList.contains('calm') ? 7 : 4,
    last = events
      .filter(one => one.code !== 'begins' && isNews(one))
      .slice(whole ? -200 : -few)
      .reverse();
  text($('story-title'), say('So far', '一路上'));
  text($('more'), whole ? say('Show less', '收起') : say('Show all', '看全部'));
  $('more').hidden = events.length <= few;
  $('story').classList.toggle('whole', whole);
  fill(
    $('story'),
    last.map(event => ({
      key: `${event.n} ${chinese}`,
      make() {
        const job = run.jobs.find(one => one.id === event.job);
        return put('li', '', [
          put('time', '', hourOf(event.at)),
          put('span', '', [
            job ? `${jobName(job, 2)}${say(': ', '：')}` : '',
            // All that is known about a failure stands above, where it can be settled.
            wordsOf(event, chinese).split('\n')[0],
            ...(event.seen?.length
              ? [
                  put('details', '', [
                    put('summary', '', say('What it found', '挑出了哪些')),
                    put(
                      'ul',
                      '',
                      event.seen.map(one => put('li', '', one))
                    )
                  ])
                ]
              : [])
          ])
        ]);
      }
    }))
  );
}

/* The album */

const wayWords = job => {
  if (!job) return say('waits', '等着');
  if (job.status === 'done') {
    // It agreed here, and another look at the same screen did not.
    const wrong = screensOf(job.names[0]).filter(
      ([, one]) => isWrong(one) && (one.elsewhere || one.job !== job.id)
    ).length;
    if (wrong) return say(`${wrong} of it not right yet`, `有 ${wrong} 幅还不一样`);
    const meant = Object.values(run.screens).filter(
      one => one.way === job.names[0] && one.status === 'explained'
    ).length;
    const near = screensOf(job.names[0]).filter(([, one]) => isClose(one)).length,
      but = [
        near && [`${near} with a small difference`, `${near} 幅有很小的不同`],
        meant && [`${meant} different on purpose`, `${meant} 幅有意和原作不同`]
      ].filter(Boolean);
    return but.length
      ? say(
          `as it should be, ${but.map(([en]) => en).join(', ')}`,
          `没问题，其中 ${but.map(([, zh]) => zh).join('，')}`
        )
      : say('agrees with the original', '和原作一致');
  }
  if (job.status === 'aside') return say('waits for you', '等你看');
  if (!isIdle() && ACTIVE.includes(job.status)) return of(STATUS_WORDS[job.status]);
  if (job.behind) return say('waits for what is mended elsewhere', '等别处改好再对照');
  return say('not compared yet', '还没对照');
};
const frame = key =>
  put(
    'button',
    'frame',
    [
      put('img', '', [], { loading: 'lazy', decoding: 'async', alt: '' }),
      put('span', 'mark', '', { 'aria-hidden': 'true' })
    ],
    { type: 'button', onclick: () => openViewer(key) }
  );
/** Shows how a screen stands now. The element stays, so that the grey picture is seen to turn into a coloured one. */
function dressFrame(node, key, one) {
  const kind = isWrong(one)
      ? 'wrong'
      : isClose(one)
        ? 'right close'
        : isMeant(one)
          ? 'right meant'
          : isRight(one)
            ? 'right'
            : '',
    picture = kind === '' ? one.old : (one.elsewhere?.new ?? one.new ?? one.old),
    img = node.querySelector('img');
  if (node.className !== `frame ${kind}`) node.className = `frame ${kind}`;
  if (picture && img.dataset.of !== picture) {
    img.dataset.of = picture;
    img.src = file(picture);
  }
  img.hidden = !picture;
  img.alt = node.title = screenName(key);
  text(node.querySelector('.mark'), { wrong: '!', 'right close': '≈', 'right meant': '≠' }[kind] ?? '✓');
}
/** Whether the album shows a screen now, by what was chosen above it. */
const isShown = one => ({ wrong: isWrong, close: isClose, meant: isMeant })[tab]?.(one) ?? true;
function drawAlbum() {
  const all = Object.entries(run.screens ?? {}),
    right = all.filter(([, one]) => isRight(one)).length,
    wrong = all.filter(([, one]) => isWrong(one)).length,
    left = all.length - right - wrong,
    [close, meant] = [isClose, isMeant].map(test => all.filter(([, one]) => test(one)).length),
    // Something that its owner wants otherwise shows on other screens too, until that is noted.
    isFresh = wrong && isLive() && hasWishes(),
    ways = [...new Set(all.map(([, one]) => one.way))];
  const found = !all.length && (now.get('study')?.seen ?? 0);
  document.querySelector('.album').hidden = !all.length && !run.jobs.length && !found;
  if (found) return drawFound(found);
  text($('album-title'), say('Every screen of the game', '游戏的每一幅画面'));
  text(
    $('album-count'),
    say(
      `${right} of ${all.length} are across${wrong ? (isFresh ? `. ${wrong} look otherwise now, and it is being checked whether that is what you asked for` : `, ${wrong} differ`) : ''}.${close ? ' ≈ has a small difference.' : ''}${meant ? ' ≠ is different on purpose.' : ''}${left ? ' In grey: the original, not compared yet.' : ''} Each row is one way through the game, from its start. Above it stands some of what is pressed on the way.`,
      `${all.length} 幅里 ${right} 幅已经过来${wrong ? (isFresh ? `，另外 ${wrong} 幅变了样，正在核对是不是你要的改动` : `，${wrong} 幅还不一样`) : ''}。${close ? '标着 ≈ 的有很小的不同。' : ''}${meant ? '标着 ≠ 的是有意和原作不同。' : ''}${left ? '灰的是原作，还没对照。' : ''}每一排是一种玩法，都从打开游戏开始，上面写的是一路上按过的几处。`
    )
  );
  const outdated = !isLive() && outdatedIn(run);
  $('album-old').hidden = !outdated;
  if (outdated)
    text(
      $('album-old'),
      say(
        `You have changed the game yourself since. The pictures and numbers are those of ${clockOf(outdated.last)}, when all of it was compared last.`,
        `你后来自己改过游戏。这里的图和数字，还是 ${clockOf(outdated.last)} 全部对照时的样子。`
      )
    );
  if (!{ wrong, close, meant, all: 1, code: 1 }[tab]) tab = 'all';
  const tabs = [
    ['all', say('All', '全部')],
    ...(wrong ? [['wrong', say(`Differ ${wrong}`, `不一样 ${wrong}`)]] : []),
    ...(close ? [['close', say(`Small differences ${close}`, `很小的不同 ${close}`)]] : []),
    ...(meant ? [['meant', say(`On purpose ${meant}`, `有意不同 ${meant}`)]] : []),
    ['code', say('How far the code is', '代码写到哪了')]
  ];
  const tabKey = JSON.stringify([tabs, tab]);
  if ($('tabs').dataset.key !== tabKey) {
    $('tabs').dataset.key = tabKey;
    $('tabs').replaceChildren(
      ...tabs.map(([id, words]) =>
        put('button', '', words, {
          ...{ type: 'button', role: 'tab', 'aria-selected': String(id === tab) },
          onclick() {
            tab = id;
            draw();
          }
        })
      )
    );
  }
  $('pieces').hidden = tab !== 'code';
  $('strips').hidden = tab === 'code';
  if (tab === 'code') return drawPieces();
  fill(
    $('strips'),
    ways.flatMap(way => {
      const job = run.jobs.find(one => one.kind === 'walk' && !one.view && one.names[0] === way),
        screens = screensOf(way).filter(([, one]) => isShown(one));
      if (!screens.length) return [];
      return {
        key: way,
        make: () => put('div', '', [put('h3'), put('div', 'frames')]),
        update(strip) {
          const [title, frames] = strip.children,
            known = { ...(run.ways?.[way] ?? job), name: way },
            isPressed = !known.about && Boolean(known.marks?.length),
            steps = isPressed ? known.marks : [nameOfWay(known, chinese)],
            words = JSON.stringify([steps, wayWords(job), chinese]);
          strip.className = `strip ${job && !isIdle() && ACTIVE.includes(job.status) ? 'now' : ''}`;
          if (title.dataset.words !== words) {
            title.dataset.words = words;
            title.replaceChildren(
              ...(isPressed ? [say('Press ', '按 ')] : []),
              put('b', '', steps.join(' → ')),
              ...(known.nth && !known.about ? [say(` (${known.nth})`, `（第 ${known.nth} 条）`)] : []),
              put('em', '', wayWords(job))
            );
            // All that is pressed on it, for whoever points at the name.
            title.title = (known.taps ?? []).join(' → ');
          }
          fill(
            frames,
            screens.map(([key, one]) => ({ key, make: () => frame(key), update: node => dressFrame(node, key, one) }))
          );
        }
      };
    })
  );
  return undefined;
}
/** While the original is played for the first time, its screens turn up one after another. */
function drawFound(many) {
  text($('album-title'), say('Found so far', '一路看到的画面'));
  text($('album-count'), '');
  $('tabs').replaceChildren();
  $('tabs').dataset.key = '';
  $('pieces').hidden = true;
  $('strips').hidden = false;
  fill($('strips'), [
    {
      key: 'found so far',
      make: () => put('div', 'frames found'),
      update: row =>
        fill(
          row,
          Array.from({ length: many }, (_, n) => ({
            key: `${n + 1}`,
            make: () => put('span', 'frame right', put('img', '', [], { src: file(`live/seen-${n + 1}.jpg`), alt: '' }))
          }))
        )
    }
  ]);
}
function drawPieces() {
  fill(
    $('pieces'),
    run.jobs.filter(isPiece).map(job => ({
      key: job.id,
      make: () => put('div', 'piece', [put('h3'), put('p'), meter(0)]),
      update(card) {
        const [name, about, bar] = card.children;
        text(name, comma(job.names));
        text(
          about,
          [
            isIdle() && ACTIVE.includes(job.status) ? say('Begun', '写了一部分') : of(STATUS_WORDS[job.status]),
            say(`${job.files.length} old files, ${job.lines} lines`, `${job.files.length} 个旧文件，${job.lines} 行`),
            job.turns ? say(`${job.turns} turns`, `用了 ${job.turns} 轮`) : ''
          ]
            .filter(Boolean)
            .join(say(', ', '，'))
        );
        bar.classList.toggle('done', job.status === 'done');
        setPart(bar, job.status === 'done' ? 1 : !ACTIVE.includes(job.status) ? 0 : partOf(job));
      }
    }))
  );
}

/* One screen, looked at closely */

let looked,
  /** How that screen stood when it was drawn. */
  stood,
  /** What was answered about each screen since this was opened. */
  said = new Map(),
  mode = 'wipe',
  shown = [];
const MODES = [
  ['wipe', ['Slide', '拖动对比']],
  ['blink', ['Blink', '来回闪']],
  ['beside', ['Side by side', '并排看']],
  ['mark', ['Where it differs', '标出不同']]
];
function openViewer(key) {
  shown = Object.entries(run.screens)
    .filter(([, one]) => tab === 'code' || isShown(one))
    .map(([name]) => name);
  looked = key;
  layEdge();
  said = new Map();
  if (!$('viewer').open) $('viewer').showModal();
  drawViewer();
}
async function drawViewer() {
  const box = $('viewer'),
    screen = run.screens[looked],
    pictures = screen.elsewhere ?? screen,
    pair = box.querySelector('.pair'),
    [one, two] = ['.one', '.two'].map(name => box.querySelector(name)),
    // On a picture that agrees there would be nothing to mark.
    modes = MODES.filter(([id]) =>
      id === 'mark' ? pictures.mark && (isWrong(screen) || isClose(screen) || isMeant(screen)) : pictures.new
    );
  if (!modes.some(([id]) => id === mode)) mode = 'wipe';
  stood = JSON.stringify(screen);
  text(box.querySelector('h2'), screenName(looked));
  box.querySelector('.close').textContent = say('Close', '关上');
  text(box.querySelector('.tag.old'), say('Original', '原作'));
  text(
    box.querySelector('.tag.new'),
    mode === 'mark'
      ? say('Red is different. Blue only moves by itself', '红的地方不一样，蓝的只是自己会动')
      : say('New', '新作')
  );
  box.querySelector('.back').textContent = '‹';
  box.querySelector('.on').textContent = '›';
  box.querySelector('.back').ariaLabel = say('The one before', '上一幅');
  box.querySelector('.on').ariaLabel = say('The next one', '下一幅');
  one.src = file(pictures.old ?? screen.old);
  two.hidden = !pictures.new;
  if (pictures.new) two.src = file(mode === 'mark' ? pictures.mark : pictures.new);
  pair.className = `pair ${pictures.new ? mode : ''}`;
  box.querySelector('.tabs').replaceChildren(
    ...modes.map(([id, words]) =>
      put('button', '', of(words), {
        ...{ type: 'button', role: 'tab', 'aria-selected': String(id === mode) },
        onclick() {
          mode = id;
          drawViewer();
        }
      })
    )
  );
  requestAnimationFrame(placeHandle);

  const right = isRight(screen),
    wrong = isWrong(screen),
    about = looked,
    isTyping = document.activeElement?.tagName === 'TEXTAREA',
    area = typing('textarea', about, say('For example: the button should be larger', '比如：按钮再大一点，位置往下挪')),
    answer = put('p', '', said.get(about)),
    send = async (what, words) => {
      const { ok } = await act(what, { screen: about, text: area.value });
      if (ok) {
        drafts.delete(about);
        said.set(about, words);
      }
      answer.textContent = ok
        ? words
        : area.value.trim() || what === 'accept'
          ? say('That did not arrive. Is the migration still running?', '没有送到。看看迁移程序还在不在运行。')
          : say('Write down first what you want.', '先写下想要什么样子。');
      if (ok) area.value = '';
    },
    // Who worked on it may have said why it stays as it is.
    worker = run.jobs.find(job => job.id === pictures.job);
  const panel = box.querySelector('.panel');
  panel.replaceChildren(
    put(
      'p',
      `verdict ${right ? 'good' : wrong ? 'bad' : ''}`,
      screen.status === 'explained'
        ? say('Different on purpose', '有意和原作不同')
        : isClose(screen)
          ? say('Like the original, but for a small difference', '和原作几乎一样，只有很小的不同')
          : right
            ? say('Like the original', '和原作一致')
            : wrong
              ? say('Not like the original yet', '和原作还不一样')
              : say('The original. The new one was not compared here yet', '这是原作，新的这里还没有对照')
    ),
    put('ul', 'plain', [], { hidden: true }),
    ...(wrong ? quoteOf(worker) : []),
    ...(screen.elsewhere
      ? [
          put(
            'p',
            '',
            say(
              `On a screen of another size: ${screen.elsewhere.view.replace('x', '×')}`,
              `换成 ${screen.elsewhere.view.replace('x', '×')} 的屏幕时`
            )
          )
        ]
      : []),
    put('details', '', [put('summary', '', say('Details, for programmers', '细节，给懂代码的人看')), put('ul')], {
      hidden: true
    }),
    ...(canAct() && (right || wrong)
      ? [
          put('h3', '', say('Should it be another way?', '想让它变个样？')),
          area,
          put('div', 'do', [
            put('button', '', say('Change it so', '照我说的改'), {
              type: 'button',
              onclick: () =>
                send(
                  'change',
                  say('The AI takes it on. You will see it here when it is done.', '已经交给 AI，改好会出现在这里。')
                )
            }),
            ...(wrong
              ? [
                  put('button', '', say('Leave it as it is', '就这样，不用改'), {
                    type: 'button',
                    onclick: () => send('accept', say('Noted. It counts as meant.', '记下了，算有意的。'))
                  })
                ]
              : [])
          ]),
          answer
        ]
      : [])
  );
  if (isTyping) area.focus();
  if (!pictures.report) return;
  const { plain = [], notes = [] } = await fetch(`/notes?screen=${encodeURIComponent(looked)}`).then(
    response => (response.ok ? response.json() : {}),
    () => ({})
  );
  if (about !== looked) return;
  for (const [list, some] of [
    [panel.querySelector('.plain'), plain],
    [panel.querySelector('details ul'), notes.slice(0, 14)]
  ]) {
    (list.className === 'plain' ? list : panel.querySelector('details')).hidden = !some.length;
    list.replaceChildren(...some.map(note => put('li', '', of(note))));
  }
}
/** Lays the edge between both pictures of another screen beside what differs there. */
function layEdge() {
  const { elsewhere, edge } = run.screens[looked];
  $('viewer').querySelector('.pair').dataset.at = (elsewhere ?? { edge }).edge ?? 0.5;
}
/** Lays the handle over the edge between both pictures. */
function placeHandle(at) {
  const pair = $('viewer').querySelector('.pair'),
    one = pair.querySelector('.one'),
    handle = pair.querySelector('.handle'),
    frame = one.getBoundingClientRect(),
    around = pair.getBoundingClientRect(),
    share = typeof at === 'number' && at <= 1 ? at : Number(pair.dataset.at ?? 0.5);
  if (!frame.width) return;
  pair.dataset.at = share;
  pair.style.setProperty('--at', `${share * 100}%`);
  handle.style.left = `${frame.left - around.left + frame.width * share}px`;
}
function follow({ clientX }) {
  const { left, width } = $('viewer').querySelector('.one').getBoundingClientRect();
  placeHandle(Math.min(1, Math.max(0, (clientX - left) / width)));
}
function go(by) {
  const at = shown.indexOf(looked) + by;
  if (!shown[at]) return;
  looked = shown[at];
  layEdge();
  drawViewer();
}
const canvas = $('viewer').querySelector('.pair');
canvas.onpointerdown = event => {
  if (mode !== 'wipe') return;
  canvas.setPointerCapture(event.pointerId);
  follow(event);
  canvas.onpointermove = follow;
};
canvas.onpointerup = canvas.onpointercancel = () => (canvas.onpointermove = null);
canvas.querySelector('.one').onload = () => placeHandle();
$('viewer').querySelector('.back').onclick = () => go(-1);
$('viewer').querySelector('.on').onclick = () => go(1);
$('viewer').querySelector('.close').onclick = () => $('viewer').close();
// Whoever answers a click with `false` keeps it from doing anything else, such as opening the details.
$('viewer').onclick = event => {
  if (event.target === $('viewer')) $('viewer').close();
};
$('viewer').onkeydown = event => {
  if (event.target.tagName === 'TEXTAREA') return;
  if (event.key === 'ArrowLeft') go(-1);
  if (event.key === 'ArrowRight') go(1);
};
addEventListener('resize', () => $('viewer').open && placeHandle());

/* All of it */

function drawTalk() {
  const { text: input } = $('talk').elements;
  input.placeholder ||= '';
  // Whoever is done and hears of something begins at once, so there is more to see than an answer here.
  if (!isLive()) {
    input.placeholder = say('What else is to be changed?', '还想改什么？写在这里，马上就动手');
    input.dataset.told = '';
  } else if (!input.dataset.told)
    input.placeholder = say('Tell the AI that writes the game something', '有话对写代码的 AI 说，写在这里');
  // Whoever only looks may want to change something all the same, and has to know how.
  const isOnlyLook = look && !gone && !isLeft() && Boolean(again) && run.jobs.length > 0;
  input.disabled = isOnlyLook;
  if (isOnlyLook)
    input.placeholder = say(
      'This page only shows it. To change something, run the command on the right in a terminal',
      '这里只能看。想改什么，点右边复制命令，到终端里运行'
    );
  text($('talk').querySelector('button'), isOnlyLook ? say('Copy the command', '复制命令') : say('Send', '发送'));
  $('talk').hidden = !canAct() && !isOnlyLook;
}
function draw() {
  if (!run) return;
  document.querySelector('main').hidden = document.querySelector('.controls').hidden = false;
  document.documentElement.lang = chinese ? 'zh-CN' : 'en';
  drawRiver();
  drawTheatre();
  drawPlay();
  drawDesks();
  drawInbox();
  drawDecided();
  drawKnown();
  drawStory();
  drawAlbum();
  drawTalk();
  if ($('viewer').open && stood !== JSON.stringify(run.screens?.[looked]))
    if (run.screens?.[looked]) drawViewer();
    else $('viewer').close();
  call();
}
let soon;
const drawSoon = () =>
  (soon ??= setTimeout(() => {
    soon = undefined;
    draw();
  }, 120));

$('pause').onclick = () => act(run.paused ? 'continue' : 'pause');
$('stop').onclick = async () => {
  // It lies beside other buttons, and only the command begins it again.
  if (!isSure()) {
    stopAsked = Date.now();
    return drawRiver();
  }
  stopping = (await act('stop')).ok;
  draw();
};
$('call').onclick = async () => {
  const wanted = !isToCall();
  if (wanted) {
    makeBell();
    if ('Notification' in window && Notification.permission !== 'denied') await Notification.requestPermission();
  }
  remember('migrate-call', wanted ? 'yes' : 'no');
  draw();
};
$('asks').onclick = () => $('inbox').scrollIntoView({ behavior: 'smooth', block: 'center' });
$('more').onclick = () => {
  whole = !whole;
  draw();
};
$('language').onclick = () => {
  chinese = !chinese;
  remember('migrate-language', chinese ? 'zh' : 'en');
  $('talk').elements.text.dataset.told = '';
  draw();
};
const talking = $('talk').elements.text;
/** The field grows with what is written there. */
const growTalk = () => {
  talking.style.height = 'auto';
  talking.style.height = `${talking.scrollHeight + 2}px`;
};
talking.oninput = growTalk;
// While a word is put together from its sounds, the same key only takes the word.
talking.onkeydown = event => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  $('talk').requestSubmit();
};
$('talk').onsubmit = async event => {
  event.preventDefault();
  const { text: input } = event.target.elements;
  if (input.disabled) {
    await navigator.clipboard.writeText(again);
    return received(say('Copied. Paste it into a terminal.', '复制好了，粘贴到终端里运行。'));
  }
  if (!input.value.trim()) return;
  const { ok } = await act('note', { text: input.value });
  if (!ok) return;
  input.value = '';
  growTalk();
  input.dataset.told = 'yes';
  input.placeholder = say(
    'Got it. The AI reads it before its next step, mostly within some minutes',
    '收到。AI 做下一步之前会看到，通常就在几分钟内'
  );
};

function hear({ data }) {
  const message = JSON.parse(data);
  gone = false;
  if (message.run) run = message.run;
  if (message.look !== undefined) look = message.look;
  if (message.again) again = message.again;
  if (message.events) {
    // All of it comes anew. What somebody did before is over.
    events = message.events;
    now.clear();
    if (run.status === 'running' && !look) stopping = left = false;
  }
  if (message.event) events.push(message.event);
  for (const one of [...(message.now ?? []), ...(message.live ? [message.live] : [])])
    now.set(one.job ?? one.stage, one);
  drawSoon();
}
/** Listens, and tries for as long as nobody answers: the same command may go on with the migration at any time. */
function listen() {
  const live = new EventSource('/live');
  live.onmessage = hear;
  live.onerror = () => {
    gone = true;
    drawSoon();
    // Some browsers try again by themselves, and others do not.
    if (live.readyState === EventSource.CLOSED) setTimeout(listen, 3000);
  };
}
text($('headline'), say('Opening …', '正在打开……'));
// A browser lets a page make a sound only after a click. One is enough, wherever it falls.
addEventListener('pointerdown', ({ target }) => target !== $('call') && wantsCall() && !canNote() && makeBell());
listen();
setInterval(() => run && (drawRiver(), drawDesks(), isLive() && drawTheatre()), 1000);
setInterval(() => {
  turn++;
  if (run && !isLive()) drawTheatre();
}, 5000);
