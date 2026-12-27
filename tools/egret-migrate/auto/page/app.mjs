// SPDX-License-Identifier: Apache-2.0
/**
 * The workbench of a migration, in the browser. It shows the two games and not the machinery: what is played or written
 * at this moment, every screen of the game as it comes over, and the few things that wait for a person.
 */
import { RUN_WORDS, STAGE_WORDS, STATUS_WORDS, wordsOf } from './words.mjs';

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
  GOOD = ['same', 'close', 'explained'],
  ACTIVE = ['writing', 'checking', 'judged', 'joining', 'queued', 'playing', 'mending'];

let run,
  events = [],
  gone = false,
  whole = false,
  tab = 'all',
  chinese = (remember('migrate-language') ?? navigator.language).startsWith('zh');
const now = new Map(),
  say = (en, zh) => (chinese ? zh : en),
  of = pair => (pair ?? ['', ''])[chinese ? 1 : 0],
  file = name => `/files/${name.split('/').map(encodeURIComponent).join('/')}`,
  isPiece = job => job.kind !== 'walk',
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
const act = (what, more = {}) =>
  fetch('/do', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ act: what, ...more })
  });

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
  const byTime = guess(Date.now() - (job.since ?? Date.now()), job.expect ?? 60_000);
  if (job.status !== 'writing') return byTime;
  return Math.max(byTime * 0.9, Math.min(0.94, (0.9 * (job.written ?? 0)) / Math.max(40, job.lines)));
}
const meter = (part, kind = '') => {
  const fill = put('span', `meter ${kind}`, put('i'), { role: 'progressbar' });
  fill.style.setProperty('--part', part.toFixed(4));
  return fill;
};

/* What is going on */

const activeJobs = () => run.jobs.filter(job => ACTIVE.includes(job.status)),
  stageNow = () => run.stages.find(one => one.status === 'running'),
  screensOf = way => Object.entries(run.screens ?? {}).filter(([, one]) => one.way === way),
  isRight = one => GOOD.includes(one.status) && !one.elsewhere,
  isWrong = one => one.status === 'different' || one.status === 'missing' || Boolean(one.elsewhere);

const weight = job => (isPiece(job) ? 40 + job.lines : 60);
function writtenPart() {
  const all = run.jobs.reduce((sum, job) => sum + weight(job), 0),
    done = run.jobs.reduce(
      (sum, job) =>
        sum +
        weight(job) *
          (['done', 'aside'].includes(job.status) ? 1 : ACTIVE.includes(job.status) ? partOf(job) * 0.6 : 0),
      0
    );
  return all ? done / all : 0;
}
/** Words with room before letters of another script: “正在重写 HomeScene”. */
const joined = (words, more) =>
  /^[\w“「]/.test(more) && /[\u4e00-\u9fff]$/.test(words) ? `${words} ${more}` : `${words}${more}`;

/** Where the bird is, from 0 to 1. */
function course() {
  let sum = 0;
  for (const { id, status, began } of run.stages) {
    if (status === 'done' || status === 'skipped') sum += COURSE[id];
    else if (status === 'running')
      sum += COURSE[id] * (id === 'write' ? writtenPart() : (now.get(id)?.part ?? guess(Date.now() - began, 120_000)));
    if (status === 'running' || status === 'failed') break;
  }
  return Math.min(1, sum / 100);
}
function timeLeft() {
  const part = writtenPart(),
    first = Math.min(...run.jobs.filter(job => job.began).map(job => job.began));
  if (stageNow()?.id !== 'write' || part < 0.06 || !Number.isFinite(first)) return '';
  const left = ((Date.now() - first) * (1 - part)) / part;
  return say(` About ${span(left)} to go.`, `大约还要 ${span(left)}。`);
}

function headline() {
  const { status, waiting, paused, failure } = run,
    screens = Object.values(run.screens ?? {}),
    right = screens.filter(isRight).length;
  if (gone && status === 'running')
    return say(
      'The migration has stopped answering. Run the same command to go on.',
      '和迁移程序断开了。再运行同一条命令就能接着走。'
    );
  if (status === 'failed')
    return say(`It stopped here: ${failure?.message ?? ''}`, `停在这里了：${failure?.message ?? ''}`);
  if (status === 'stopped')
    return say('Stopped. The same command goes on from here.', '已经停下。再运行同一条命令，就从这里接着走。');
  if (status === 'planned') return say('The plan is made. Nothing is written yet.', '计划排好了，还没有动笔。');
  if (status === 'finished')
    return say(`It is across. All ${right} screens agree with the original.`, `到了。${right} 幅画面都和原作一致。`);
  if (status === 'needs you')
    return say('Most of it is across. A few things wait for you.', '大部分已经过来了，还有几处等你看一眼。');
  if (paused)
    return say('Resting, because you asked. What runs now still ends.', '按你的意思歇着。手上这一步做完就停。');
  if (waiting) return wordsOf({ code: 'waits', ...waiting }, chinese);
  const stage = stageNow()?.id;
  if (stage === 'tools') return say('Getting the tools ready.', '正在准备要用的工具。');
  if (stage === 'study')
    return say('Playing the original by itself, to see all that is in it.', '正在自己玩原作，看看里面都有什么。');
  if (stage === 'scout')
    return say('Looking for ways to what was not reached yet.', '正在找路，去那些还没走到的地方。');
  if (stage === 'rewrite')
    return say('Carrying pictures, sounds and interfaces over.', '正在把图片、声音和界面搬过去。');
  if (stage === 'hand-over') return say('Writing down how to go on with the game.', '正在写怎样继续做这款游戏。');
  const jobs = activeJobs(),
    writing = jobs.filter(job => isPiece(job) && job.status === 'writing').flatMap(job => job.names.slice(0, 3));
  if (writing.length)
    return say(`Writing ${comma(writing)} anew.`, `${joined('正在重写', comma(writing))}。`) + timeLeft();
  if (jobs.some(job => job.status === 'mending'))
    return say('Mending what differs.', '正在修正和原作不一样的地方。') + timeLeft();
  if (jobs.some(job => job.status === 'playing'))
    return say('Both games are played with the same steps.', '新旧两边正在照同样的步骤玩。') + timeLeft();
  return of(RUN_WORDS[status]) + timeLeft();
}

/* Somebody who does something else meanwhile */

const canCall = () => 'Notification' in window && Notification.permission !== 'denied',
  isToCall = () => canCall() && Notification.permission === 'granted' && remember('migrate-call') === 'yes';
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

function drawRiver() {
  const going = run.status === 'running' && !run.paused && !run.waiting && !gone;
  text($('title'), run.title ?? say('Egret 5 to Egret 7', '白鹭 5 到白鹭 7'));
  text($('headline'), headline());
  document.title = `${run.title ?? 'Egret Migrate'} · ${of(RUN_WORDS[run.status])}`;
  document.body.classList.toggle('going', going);
  $('bird').classList.toggle('still', !going);
  $('bird').style.left = `${course() * 100}%`;
  $('pause').hidden = $('stop').hidden = run.status !== 'running' || gone;
  text($('pause'), run.paused ? say('Go on', '继续') : say('Pause', '歇一下'));
  text($('stop'), say('Stop', '停下'));
  text($('language'), say('中文', 'English'));
  $('call').hidden = !canCall() || run.status !== 'running' || gone;
  text($('call'), isToCall() ? say('You will be told', '到时会叫你') : say('Tell me when it is done', '做完叫我'));
  $('wait').hidden = !run.waiting;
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
const caption = (figure, title, words = '') =>
  figure.querySelector('figcaption').replaceChildren(put('b', '', title), words ? ` ${words}` : '');
function press(words) {
  const chip = $('press');
  if (chip.textContent === words) return;
  chip.textContent = words;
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
const count = (title, value) => put('li', '', [title, put('strong', '', String(value))]);

let turn = 0;
function drawTheatre() {
  const [left, right] = [$('left'), $('right')],
    oldGame = say('Egret 5, the original', '白鹭 5 原作'),
    newGame = say(`Egret ${run.engine}, written anew`, `白鹭 ${run.engine} 新作`),
    middle = parts => $('act').replaceChildren(...[parts].flat().filter(Boolean)),
    stage = stageNow(),
    playing = run.jobs.find(job => job.status === 'playing' && now.get(job.id)?.old),
    writing = run.jobs.filter(job => ['writing', 'checking', 'judged'].includes(job.status) && job.screens?.length);
  right.classList.remove('drawing', 'empty');
  $('theatre').hidden = !stage && !Object.keys(run.screens ?? {}).length;

  if (run.waiting) {
    const whole = run.waiting.minutes * 60_000,
      spent = Date.now() - run.waiting.since,
      one = Object.values(run.screens ?? {})[0];
    if (one?.old && !left.querySelector('img').src) show(left.querySelector('img'), file(one.old));
    press('');
    middle([
      put('b', '', say('Resting for a while', '先歇一会儿')),
      meter(Math.min(1, spent / whole)),
      put('div', 'under', [say('It goes on by itself', '到点自动继续'), put('span', '', span(whole - spent))])
    ]);
    caption(left, oldGame);
    caption(right, newGame);
    if (!right.querySelector('.drawn').src) right.classList.add('empty');
    return;
  }
  if (playing) {
    const live = now.get(playing.id),
      way = playing.taps?.length ? playing.taps : playing.names;
    show(left.querySelector('img'), `${file('live/old.jpg')}?${live.old}`);
    if (live.new) show(right.querySelector('.drawn'), `${file('live/new.jpg')}?${live.new}`);
    else right.classList.add('empty');
    touch(left, live.touchOld);
    touch(right, live.touchNew);
    caption(left, oldGame);
    caption(right, newGame);
    press(live.did ?? '');
    middle([
      put('b', '', say('Both get the same presses', '两边按下同一个地方')),
      meter(partOf(playing)),
      put('div', 'under', [comma(way.slice(0, 4)), put('span', '', `${Math.round(partOf(playing) * 100)}%`)])
    ]);
    return;
  }
  if (stage && ['study', 'scout'].includes(stage.id)) {
    const live = now.get('study') ?? {};
    if (live.old) show(left.querySelector('img'), `${file('live/old.jpg')}?${live.old}`);
    right.classList.add('empty');
    touch(left, live.touchOld);
    caption(left, oldGame);
    caption(right, newGame, say('waits for its turn', '等看完原作再动笔'));
    press(live.did ?? '');
    middle([
      put(
        'b',
        '',
        stage.id === 'study'
          ? say('Pressing whatever can be pressed', '能按的都按一遍')
          : say('Trying the new ways', '试走新找到的路')
      ),
      meter(live.part ?? guess(Date.now() - stage.began, 300_000)),
      put('ul', '', [
        ...(live.seen ? [count(say('Screens so far', '已经看到的画面'), live.seen)] : []),
        ...(run.study ? [count(say('Things that ran', '走到的事'), `${run.study.ran} / ${run.study.does}`)] : [])
      ])
    ]);
    return;
  }
  press('');
  if (writing.length) {
    const job = writing[turn % writing.length],
      screen = run.screens[job.screens[turn % job.screens.length]],
      part = partOf(job);
    if (screen) {
      const old = file(screen.old);
      show(left.querySelector('img'), old);
      show(right.querySelector('.plan'), old);
      show(right.querySelector('.drawn'), old);
      right.classList.add('drawing');
      right.style.setProperty(
        '--drawn',
        `${Math.round((job.status === 'writing' ? part * 0.9 : 0.9 + part * 0.1) * 100)}%`
      );
    }
    caption(left, oldGame);
    caption(right, newGame, say('being drawn after it', '照着它重做中'));
    middle([
      put(
        'b',
        '',
        job.names.slice(0, 4).map(name => put('span', 'line', name))
      ),
      put('div', 'under', [of(STATUS_WORDS[job.status]), put('span', '', `${Math.round(part * 100)}%`)])
    ]);
    return;
  }
  // Nothing moves, so the screens that are across go by one after another.
  const across = Object.values(run.screens ?? {}).filter(one => one.new && isRight(one)),
    all = across.length ? across : Object.values(run.screens ?? {}),
    one = all[turn % Math.max(1, all.length)];
  if (one?.old) show(left.querySelector('img'), file(one.old));
  if (one?.new) show(right.querySelector('.drawn'), file(one.new));
  else right.classList.add('empty');
  caption(left, oldGame);
  caption(right, newGame, one?.new ? '' : say('not begun', '还没有开始'));
  middle(
    across.length
      ? [put('b', '', say(`${across.length} screens are across`, `${across.length} 幅画面已经过来`)), meter(1, 'done')]
      : []
  );
}

/* Who works on what */

const ACTS = {
  reads: ['reading', '在读'],
  writes: ['writing', '在写'],
  searches: ['looking for', '在找'],
  runs: ['running', '在运行'],
  says: ['', ''],
  thinks: ['thinking', '在想']
};
const nameOf = place => (/^[\w@./\\-]+\.\w+$/.test(place ?? '') ? place.split(/[\\/]/).at(-1) : place);
function drawDesks() {
  const jobs = activeJobs(),
    known = new Map([...$('desks').children].map(one => [one.dataset.job, one]));
  $('desks').hidden = !jobs.length;
  $('desks').replaceChildren(
    ...jobs.map(job => {
      let desk = known.get(job.id);
      if (!desk) {
        desk = put('div', 'desk', [put('h3'), put('p'), meter(0), put('div', 'under', [put('span'), put('span')])]);
        desk.dataset.job = job.id;
      }
      const live = now.get(job.id),
        spent = Date.now() - (job.since ?? Date.now()),
        about = isPiece(job)
          ? comma(job.names.slice(0, 4))
          : (job.asked ?? comma((job.taps?.length ? job.taps : job.names).slice(0, 5))),
        doing =
          live && live.act !== 'plays'
            ? [of(ACTS[live.act]), nameOf(live.what)].filter(Boolean).join(' ')
            : (live?.did ?? '');
      text(desk.querySelector('h3'), `${of(STATUS_WORDS[job.status])} ${about}`);
      text(desk.querySelector('p'), doing);
      desk.querySelector('.meter').hidden = desk.querySelector('.under').hidden = job.status === 'queued';
      desk.querySelector('.meter').style.setProperty('--part', partOf(job).toFixed(4));
      const [from, to] = desk.querySelectorAll('.under span');
      text(
        from,
        job.status === 'writing' && job.written
          ? say(`${job.written} lines`, `已有 ${job.written} 行`)
          : (run.agents[(job.agent ?? 0) % Math.max(1, run.agents.length)]?.name ?? '')
      );
      text(
        to,
        say(
          `${span(spent)} of about ${span(job.expect ?? 60_000)}`,
          `已 ${span(spent)}，一般 ${span(job.expect ?? 60_000)}`
        )
      );
      return desk;
    })
  );
}

/* What waits for a person */

/** Why something was set aside, in words for somebody who does not program. */
const REASONS = [
  [/^different: (?:.*: )?(.+)$/, one => [`“${one}” does not look like the original yet`, `「${one}」和原作还对不上`]],
  [/^missing: (?:.*: )?(.+)$/, one => [`The new game did not get to “${one}”`, `新游戏没能走到「${one}」`]],
  [/^stopped: /, () => ['The new game stops halfway', '新游戏走到一半停住了']],
  [/^error: /, () => ['The new game reports an error', '新游戏运行时报错']],
  [/^sound: (\S+)/, one => [`The sound “${one}” is not as in the original`, `声音「${one}」和原作不一样`]],
  [/steps stop in the original/i, () => ['These steps no longer work in the original', '这条走法在原作里也走不通了']],
  [/^Type errors/, () => ['There are still type errors in it', '代码里还有类型错误没有改好']],
  [/^Tests that fail/, () => ['Some of its tests still fail', '还有测试没有通过']],
  [/^Open in /, () => ['Some things of the original have no place yet', '原作里还有几件事没有着落']],
  [/^It needs (\S+),/, one => [`It waits for ${one}`, `要等 ${one} 先写好`]]
];
const reasonOf = job => {
  const [first = ''] = (job.why ?? '').split('\n').filter(Boolean);
  for (const [pattern, words] of REASONS) {
    const found = pattern.exec(first);
    if (found) return of(words(found[1]));
  }
  return first.length > 160 ? `${first.slice(0, 160)}…` : first;
};
function drawInbox() {
  const aside = run.jobs.filter(job => job.status === 'aside'),
    questions = run.questions.map((one, index) => ({ ...one, index })).filter(one => !one.answer),
    over = ['finished', 'needs you'].includes(run.status) && !run.leaving && !gone,
    key = JSON.stringify([aside.map(job => [job.id, job.why]), questions, over, chinese]);
  if ($('inbox').dataset.key === key) return;
  $('inbox').dataset.key = key;
  $('inbox').hidden = !aside.length && !questions.length && !over;
  const field = (words, title, send) => {
    const input = put('input', '', [], { placeholder: words, 'aria-label': words });
    return put('div', 'do', [
      input,
      put('button', '', title, {
        type: 'button',
        async onclick() {
          const { ok } = await send(input.value);
          if (ok) this.closest('li').remove();
        }
      })
    ]);
  };
  $('inbox').replaceChildren(
    put(
      'h2',
      '',
      aside.length || questions.length ? say('For you to look at', '想请你看一眼') : say('All across', '都过来了')
    ),
    put('ol', '', [
      ...aside.map(job => {
        const wrong = screensOf(job.names[0]).find(([, one]) => isWrong(one));
        return put('li', '', [
          put('b', '', isPiece(job) ? comma(job.names) : comma((job.taps?.length ? job.taps : job.names).slice(0, 5))),
          put('p', '', reasonOf(job)),
          ...(wrong
            ? [
                put('button', 'quiet', say('Look at the pictures', '看画面'), {
                  type: 'button',
                  onclick: () => openViewer(wrong[0])
                })
              ]
            : []),
          field(
            say('What should the agent do? May stay empty', '告诉 Agent 怎么办，不写也行'),
            say('Try again', '再试一次'),
            words => act('again', { job: job.id, text: words })
          )
        ]);
      }),
      ...questions.map(one =>
        put('li', '', [
          put('p', '', one.text),
          field(say('Your answer', '你的回答'), say('Answer', '回答'), words =>
            act('answer', { question: one.index, text: words })
          )
        ])
      ),
      ...(over
        ? [
            put('li', '', [
              put(
                'p',
                '',
                say(
                  'Look through the screens below. Whatever should be another way, say so there.',
                  '可以在下面逐幅看看，哪里想改就在那里说。'
                )
              ),
              put('div', 'do', [
                ...(run.report
                  ? [
                      put('button', '', say('Read the report', '看结果'), {
                        type: 'button',
                        onclick: () => open(file(run.report), '_blank', 'noopener')
                      })
                    ]
                  : []),
                put('button', '', say('That is all', '收工'), { type: 'button', onclick: () => act('leave') })
              ])
            ])
          ]
        : [])
    ])
  );
}

function drawStory() {
  const few = events
      .filter(one => one.code !== 'begins')
      .slice(whole ? -200 : -7)
      .reverse(),
    key = `${few[0]?.n} ${few.length} ${chinese}`;
  if ($('story').dataset.key === key) return;
  $('story').dataset.key = key;
  text($('story-title'), say('So far', '一路上'));
  text($('more'), whole ? say('Show less', '收起') : say('Show all', '看全部'));
  $('more').hidden = events.length <= 7;
  $('story').replaceChildren(
    ...few.map(event => {
      const job = run.jobs.find(one => one.id === event.job),
        about =
          job &&
          (isPiece(job) ? comma(job.names.slice(0, 2)) : comma((job.taps?.length ? job.taps : job.names).slice(0, 3)));
      return put('li', '', [
        put('time', '', new Date(event.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
        put('span', '', [about ? `${about}${say(': ', '：')}` : '', wordsOf(event, chinese)])
      ]);
    })
  );
}

/* The album */

const wayWords = job => {
  if (!job) return say('waits', '等着');
  if (job.status === 'done') return say('agrees with the original', '和原作一致');
  if (job.status === 'aside') return say('waits for you', '等你看');
  if (ACTIVE.includes(job.status)) return of(STATUS_WORDS[job.status]);
  return say('not compared yet', '还没对照');
};
function frame(key, one) {
  const kind = isWrong(one) ? 'wrong' : isRight(one) ? 'right' : '',
    picture = kind === '' ? one.old : (one.elsewhere?.new ?? one.new ?? one.old),
    label = key.slice(one.way.length + 2);
  return put(
    'button',
    `frame ${kind}`,
    [
      picture && put('img', '', [], { src: file(picture), alt: label, loading: 'lazy' }),
      put('span', 'mark', kind === 'wrong' ? '!' : '✓', { 'aria-hidden': 'true' })
    ],
    { type: 'button', title: label, onclick: () => openViewer(key) }
  );
}
function drawAlbum() {
  const all = Object.entries(run.screens ?? {}),
    right = all.filter(([, one]) => isRight(one)).length,
    wrong = all.filter(([, one]) => isWrong(one)).length,
    ways = [...new Set(all.map(([, one]) => one.way))];
  const found = !all.length && (now.get('study')?.seen ?? 0);
  document.querySelector('.album').hidden = !all.length && !run.jobs.length && !found;
  if (found) return drawFound(found);
  text($('album-title'), say('Every screen of the game', '游戏的每一幅画面'));
  text(
    $('album-count'),
    say(
      `${right} of ${all.length} are across${wrong ? `, ${wrong} differ` : ''}. In grey: the original, still to come.`,
      `${all.length} 幅里 ${right} 幅已经过来${wrong ? `，${wrong} 幅还不一样` : ''}。灰的是原作，还没轮到。`
    )
  );
  const tabs = [
    ['all', say('All', '全部')],
    ['wrong', say(`Differ ${wrong}`, `不一样 ${wrong}`)],
    ['code', say('Code', '代码')]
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
  const known = new Map([...$('strips').children].map(one => [one.dataset.way, one]));
  $('strips').replaceChildren(
    ...ways.flatMap(way => {
      const job = run.jobs.find(one => one.kind === 'walk' && !one.view && one.names[0] === way),
        screens = screensOf(way).filter(([, one]) => tab !== 'wrong' || isWrong(one)),
        key = JSON.stringify([screens, job?.status, job?.taps, chinese]);
      if (!screens.length) return [];
      const old = known.get(way);
      if (old?.dataset.key === key) return [old];
      const strip = put('div', `strip ${job && ACTIVE.includes(job.status) ? 'now' : ''}`, [
        put('h3', '', [
          ...(job?.taps?.length ? job.taps : [way]).slice(0, 8).map(one => put('span', '', one)),
          put('em', '', wayWords(job))
        ]),
        put(
          'div',
          'frames',
          screens.map(([name, one]) => frame(name, one))
        )
      ]);
      Object.assign(strip.dataset, { way, key });
      return [strip];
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
  let row = $('strips').querySelector('.found');
  if (!row) $('strips').replaceChildren((row = put('div', 'frames found')));
  for (let number = row.children.length + 1; number <= many; number++)
    row.append(put('span', 'frame right', put('img', '', [], { src: file(`live/seen-${number}.jpg`), alt: '' })));
}
function drawPieces() {
  $('pieces').replaceChildren(
    ...run.jobs
      .filter(isPiece)
      .map(job =>
        put('div', 'piece', [
          put('h3', '', comma(job.names)),
          put(
            'p',
            '',
            `${of(STATUS_WORDS[job.status])}${say(', ', '，')}${say(`${job.files.length} old files, ${job.lines} lines`, `${job.files.length} 个旧文件，${job.lines} 行`)}${job.turns ? say(`, ${job.turns} turns`, `，用了 ${job.turns} 轮`) : ''}`
          ),
          meter(
            job.status === 'done' ? 1 : job.status === 'waiting' ? 0 : partOf(job),
            job.status === 'done' ? 'done' : ''
          )
        ])
      )
  );
}

/* One screen, looked at closely */

let looked,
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
    .filter(([, one]) => tab !== 'wrong' || isWrong(one))
    .map(([name]) => name);
  looked = key;
  if (!$('viewer').open) $('viewer').showModal();
  drawViewer();
}
async function drawViewer() {
  const box = $('viewer'),
    screen = run.screens[looked],
    pictures = screen.elsewhere ?? screen,
    pair = box.querySelector('.pair'),
    [one, two] = ['.one', '.two'].map(name => box.querySelector(name)),
    modes = MODES.filter(([id]) => (id === 'mark' ? pictures.mark : pictures.new));
  if (!modes.some(([id]) => id === mode)) mode = 'wipe';
  text(box.querySelector('h2'), looked.slice(screen.way.length + 2));
  box.querySelector('.close').textContent = say('Close', '关上');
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
    area = put('textarea', '', [], {
      placeholder: say('For example: the button should be larger', '比如：按钮再大一点，位置往下挪')
    }),
    answer = put('p'),
    send = async (what, words) => {
      const { ok } = await act(what, { screen: looked, text: area.value });
      answer.textContent = ok
        ? words
        : say('That did not arrive. Is anything written there?', '没有送到。是不是还没写内容？');
      if (ok) area.value = '';
    },
    canAct = run.status === 'running' || (['finished', 'needs you'].includes(run.status) && !gone);
  const panel = box.querySelector('.panel');
  panel.replaceChildren(
    put(
      'p',
      `verdict ${right ? 'good' : wrong ? 'bad' : ''}`,
      screen.status === 'explained'
        ? say('Different on purpose', '有意和原作不同')
        : right
          ? say('Like the original', '和原作一致')
          : wrong
            ? say('Not like the original yet', '和原作还不一样')
            : say('The original. The new one is still to come', '这是原作，新的还没做到这里')
    ),
    ...(screen.elsewhere
      ? [put('p', '', say(`In a window of ${screen.elsewhere.view}`, `在 ${screen.elsewhere.view} 的窗口里`))]
      : []),
    put('details', '', [put('summary', '', say('Details, for programmers', '细节，给懂代码的人看')), put('ul')], {
      hidden: true
    }),
    ...(canAct && (right || wrong)
      ? [
          put('h3', '', say('Should it be another way?', '想让它变个样？')),
          area,
          put('div', 'do', [
            put('button', '', say('Change it so', '照我说的改'), {
              type: 'button',
              onclick: () =>
                send(
                  'change',
                  say(
                    'An agent takes it on. You will see it here when it is done.',
                    '已经交给 Agent，改好会出现在这里。'
                  )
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
  if (!pictures.report) return;
  const asked = looked,
    notes = await fetch(`/notes?screen=${encodeURIComponent(looked)}`).then(
      response => (response.ok ? response.json() : []),
      () => []
    );
  if (asked !== looked || !notes.length) return;
  panel.querySelector('details').hidden = false;
  panel.querySelector('ul').replaceChildren(...notes.slice(0, 14).map(note => put('li', '', of(note))));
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
$('viewer').onclick = event => event.target === $('viewer') && $('viewer').close();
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
  if (!input.dataset.told)
    input.placeholder = say('Anything the agents should know? Say it here', '有什么想跟 Agent 说的，写在这里就行');
  text($('talk').querySelector('button'), say('Send', '告诉它们'));
  $('talk').hidden = run.status !== 'running' || gone;
}
function draw() {
  if (!run) return;
  document.documentElement.lang = chinese ? 'zh-CN' : 'en';
  drawRiver();
  drawTheatre();
  drawDesks();
  drawInbox();
  drawStory();
  drawAlbum();
  drawTalk();
  call();
}
let soon;
const drawSoon = () =>
  (soon ??= setTimeout(() => {
    soon = undefined;
    draw();
  }, 120));

$('pause').onclick = () => act(run.paused ? 'continue' : 'pause');
$('stop').onclick = () => act('stop');
$('call').onclick = async () => {
  const wanted = !isToCall();
  if (wanted && (await Notification.requestPermission()) !== 'granted') return draw();
  remember('migrate-call', wanted ? 'yes' : 'no');
  draw();
};
$('more').onclick = () => {
  whole = !whole;
  $('story').dataset.key = '';
  draw();
};
$('language').onclick = () => {
  chinese = !chinese;
  remember('migrate-language', chinese ? 'zh' : 'en');
  $('talk').elements.text.dataset.told = '';
  draw();
};
$('talk').onsubmit = async event => {
  event.preventDefault();
  const { text: input } = event.target.elements;
  if (!input.value.trim()) return;
  const { ok } = await act('note', { text: input.value });
  if (!ok) return;
  input.value = '';
  input.dataset.told = 'yes';
  input.placeholder = say('Got it. They read it before their next turn', '收到。它们下一轮动手前就会看到');
};

const live = new EventSource('/live');
live.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  gone = false;
  if (message.run) run = message.run;
  if (message.events) events = message.events;
  if (message.event) events.push(message.event);
  for (const one of [...(message.now ?? []), ...(message.live ? [message.live] : [])])
    now.set(one.job ?? one.stage, one);
  drawSoon();
};
live.onerror = () => {
  gone = true;
  drawSoon();
};
setInterval(() => run && (drawRiver(), drawDesks(), run.status === 'running' && drawTheatre()), 1000);
setInterval(() => {
  turn++;
  if (run && run.status !== 'running') drawTheatre();
}, 5000);
