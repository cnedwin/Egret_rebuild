// SPDX-License-Identifier: Apache-2.0
// The page of a migration, and the commands around it: what the page says of a run, what it lets somebody do, what the
// terminal does when a port is taken or its window goes, and `guard`, which leaves the project as it was. The page runs
// on a few elements of our own here, and Egret Wing and the browser are stand-ins.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lastLines, runGuard } from '../../tools/egret-migrate/auto/command.mjs';
import { guardProject } from '../../tools/egret-migrate/auto/guard.mjs';
import { calledAs, quotedPlace } from '../../tools/egret-migrate/auto/say.mjs';
import { serveRun } from '../../tools/egret-migrate/auto/server.mjs';
import { createTurns } from '../../tools/egret-migrate/auto/turns.mjs';
import { startWing } from '../../tools/egret-migrate/auto/wing.mjs';
import { outcomeOf, wordsOf } from '../../tools/egret-migrate/auto/words.mjs';
import { rm } from '../../tools/egret-migrate/files.mjs';

const AUTO = new URL('../../tools/egret-migrate/auto/', import.meta.url),
  BIN = fileURLToPath(new URL('../bin.mjs', AUTO)),
  posix = process.platform !== 'win32',
  pause = milliseconds => new Promise(done => setTimeout(done, milliseconds));

function put(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
}
function folder(t, files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-page-')));
  t.after(() => rm(dir));
  put(dir, files);
  return dir;
}

/* The page */

/** As much of an element as the page uses. It counts how often it was taken out, which costs it focus and typing. */
class Element {
  childNodes = [];
  dataset = {};
  className = '';
  taken = 0;
  style = { setProperty() {} };
  classList = {
    toggle: (name, on) => {
      const all = new Set(this.className.split(' ').filter(Boolean));
      if (on ?? !all.has(name)) all.add(name);
      else all.delete(name);
      this.className = [...all].join(' ');
    },
    add: name => this.classList.toggle(name, true),
    remove: name => this.classList.toggle(name, false),
    contains: name => this.className.split(' ').includes(name)
  };
  constructor(tagName) {
    this.tagName = tagName.toUpperCase();
  }
  get textContent() {
    return this.childNodes.map(one => one.textContent ?? one).join('');
  }
  set textContent(text) {
    this.replaceChildren(text);
  }
  get children() {
    return this.childNodes.filter(one => one instanceof Element);
  }
  append(...all) {
    for (const one of all) this.insertBefore(one, null);
  }
  prepend(one) {
    this.insertBefore(one, this.childNodes[0]);
  }
  insertBefore(one, before) {
    if (one instanceof Element) {
      one.remove();
      one.parentNode = this;
    }
    const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    this.childNodes.splice(at, 0, one instanceof Element ? one : String(one));
  }
  replaceChildren(...all) {
    for (const one of this.children) one.remove();
    this.childNodes = [];
    this.append(...all);
  }
  remove() {
    if (!this.parentNode) return;
    this.taken++;
    this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1);
    this.parentNode = undefined;
  }
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
  focus() {}
  scrollIntoView() {}
  setAttribute(name, value) {
    this[name] = value;
  }
  removeAttribute(name) {
    delete this[name];
  }
  *[Symbol.iterator]() {
    for (const one of this.children) {
      yield one;
      yield* one;
    }
  }
  querySelectorAll(selector) {
    const [last, ...before] = selector.split(' ').reverse(),
      fits = (one, name) =>
        name.startsWith('.')
          ? name
              .slice(1)
              .split('.')
              .every(part => one.classList.contains(part))
          : one.tagName === name.toUpperCase();
    return [...this].filter(one => {
      if (!fits(one, last)) return false;
      return before.every(name => {
        for (let up = one.parentNode; up; up = up.parentNode) if (fits(up, name)) return true;
        return false;
      });
    });
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

function documentOf(html) {
  const root = new Element('html'),
    byId = new Map();
  let at = root;
  for (const [, end, tag, attributes, closed] of html
    .replace(/<svg[\s\S]*?<\/svg>/g, '')
    .matchAll(/<(\/?)([a-z][a-z0-9]*)([^>]*?)(\/?)>/g)) {
    if (end) {
      while (at !== root && at.tagName !== tag.toUpperCase()) at = at.parentNode;
      at = at.parentNode ?? root;
      continue;
    }
    if (['html', 'meta', 'link', 'script', 'title'].includes(tag)) continue;
    const one = new Element(tag),
      named = name => new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1];
    one.className = named('class') ?? '';
    one.hidden = /\bhidden\b/.test(attributes);
    if (named('id')) byId.set(named('id'), one);
    if (named('name')) at.elements = { [named('name')]: one };
    at.append(one);
    if (!closed && !['img', 'input'].includes(tag)) at = one;
  }
  return {
    documentElement: root,
    body: new Element('body'),
    createElement: tag => new Element(tag),
    getElementById: id => byId.get(id),
    querySelector: selector => root.querySelector(selector)
  };
}

/** Opens the page as a browser would, and gives what it shows after each message. `answer` is what the server tells it. */
async function openPage(
  t,
  language = 'zh-CN',
  { page = 'index.html', code = 'app.mjs', answer = [], browser = {} } = {}
) {
  const dir = folder(t);
  for (const [from, to] of [
    [`page/${code}`, code],
    ['words.mjs', 'words.mjs']
  ])
    fs.copyFileSync(new URL(from, AUTO), path.join(dir, to));
  const document = documentOf(fs.readFileSync(new URL(`page/${page}`, AUTO), 'utf8')),
    asked = [],
    heard = {},
    kept = {},
    place = { hash: '' };
  let stream;
  const own = {
      document,
      navigator: { language },
      window: browser,
      localStorage: { getItem: name => kept[name] ?? null, setItem: (name, value) => (kept[name] = value) },
      location: place,
      addEventListener: (name, act) => (heard[name] = act),
      setInterval() {},
      requestAnimationFrame() {},
      Image: class {},
      EventSource: class {
        static CLOSED = 2;
        readyState = 0;
        constructor() {
          stream = this;
        }
      },
      async fetch(_address, { body } = {}) {
        if (body) asked.push(JSON.parse(body));
        return { ok: true, json: async () => answer };
      },
      ...browser
    },
    before = Object.fromEntries(
      Object.keys(own).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
    );
  for (const [name, value] of Object.entries(own))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => {
    for (const [name, descriptor] of Object.entries(before))
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
  });
  await import(pathToFileURL(path.join(dir, code)).href);
  return {
    asked,
    document,
    /** Follows a link within the page. */
    goTo(hash) {
      place.hash = hash;
      heard.hashchange();
    },
    of: id => document.getElementById(id),
    async show(message) {
      stream.onmessage({ data: JSON.stringify(message) });
      await pause(160);
    },
    /** Clicks anywhere on the page. */
    press: () => heard.pointerdown({ target: document.body }),
    /** The program behind the page answers no more. */
    async lose() {
      stream.onerror();
      await pause(160);
    }
  };
}
/** What the page gets to go on with a migration. */
const AGAIN = "egret-migrate auto --run '/games/boats-migration'";
/** The button with these words. */
const button = (box, words) => box.querySelectorAll('button').find(one => one.textContent === words);

const HOUR = 3_600_000,
  piece = (id, status, more = {}) => ({
    ...{ id, kind: 'feature', names: [id], files: [], lines: 400, screens: [], status, turns: 1, ...more }
  }),
  runOf = (status, jobs, more = {}) => ({
    ...{ title: 'Game', engine: '7.6.0', status, jobs, agents: [{ name: 'One' }], questions: [], screens: {} },
    stages: ['tools', 'study', 'scout', 'rewrite', 'write', 'hand-over'].map(id => ({
      id,
      status:
        status !== 'running' || !['write', 'hand-over'].includes(id) ? 'done' : id === 'write' ? 'running' : 'waiting'
    })),
    ...more
  });

test('the page tells how long it takes yet, whatever is done at this moment', async t => {
  const page = await openPage(t),
    yesterday = Date.now() - 24 * HOUR,
    jobs = [piece('a', 'done', { began: yesterday, ended: yesterday + HOUR }), piece('b', 'waiting')];
  const events = [{ n: 1, at: '2026-01-01T13:05:00', code: 'continued' }],
    says = async job => {
      await page.show({ run: runOf('running', [jobs[0], job]) });
      return page.of('headline').textContent;
    };
  await page.show({ run: runOf('running', jobs), events });
  assert.equal(page.of('story').querySelector('time').textContent, '13:05', 'short enough for its column');
  assert.equal(page.of('headline').textContent, '进行中。', 'nobody has reckoned yet');
  await page.show({ live: { stage: 'write', left: 3700 } });
  assert.equal(page.of('headline').textContent, '进行中。大约还要一个小时。');
  assert.match(
    await says(piece('b', 'writing', { names: ['Home'] })),
    /^正在重写 Home。写好 1 \/ 2 块.*大约还要一个小时。$/
  );
  assert.match(
    await says(piece('b', 'judged', { names: ['Home'] })),
    /^正在拿原作核对 Home。写好 1 \/ 2 块.*大约还要一个小时。$/
  );
  assert.match(await says(piece('b', 'checking', { kind: 'common' })), /^正在拿原作核对各处都要用的部分。/);
  page.of('language').onclick();
  assert.match(page.of('headline').textContent, / About an hour to go\.$/);
  page.of('language').onclick();
});

test('whoever waits for the tools the first time sees how much of them has come', async t => {
  const page = await openPage(t),
    say = () => page.of('headline').textContent,
    stages = [{ id: 'tools', status: 'running' }, ...runOf('running', []).stages.slice(1)];
  await page.show({
    ...{ run: runOf('running', [], { stages }), events: [], now: [{ stage: 'tools', here: 75, all: 300 }] }
  });
  const ahead = page.of('ahead'),
    bar = () => ahead.querySelector('.meter')['aria-valuenow'];
  assert.equal(say(), '正在下载要用的工具。只有第一次要等，以后就不用了。');
  assert.equal(bar(), 25);
  assert.match(ahead.textContent, /75 MB \/ 共约 300 MB/);
  await page.show({ live: { stage: 'tools', here: 100, all: 300, left: 240 } });
  assert.match(ahead.textContent, /100 MB \/ 共约 300 MB，大约还要 4 分钟/);
  // The bar never says that it is there before it is.
  await page.show({ live: { stage: 'tools', here: 320, all: 300 } });
  assert.equal(bar(), 97);
  await page.show({ live: { stage: 'tools' } });
  assert.equal(say(), '正在准备要用的工具。');
  assert.doesNotMatch(ahead.textContent, /\d MB \//);
});

test('until there is a picture, the page tells what is to come and how long it takes', async t => {
  const page = await openPage(t),
    [ahead, theatre] = ['ahead', 'theatre'].map(page.of),
    at = (id, more = {}) =>
      runOf('running', [], {
        stages: runOf('running', []).stages.map(one => ({
          ...{ id: one.id, status: one.id === id ? 'running' : one.id === 'tools' ? 'done' : 'waiting' }
        })),
        ...more
      }),
    rows = () =>
      ahead.querySelectorAll('li').map(one => [one.className, ...one.children.slice(0, 2).map(of => of.textContent)]);
  await page.show({ run: at('study'), events: [] });
  assert.deepEqual([ahead.hidden, theatre.hidden], [false, true]);
  assert.equal(page.of('title').textContent, 'Game');
  assert.match(ahead.textContent, /^接下来它会自己做完这几步不用守着。/);
  assert.deepEqual(rows().slice(0, 3), [
    ['done', '准备工具', '好了'],
    ['running', '研究原作', '1 到 15 分钟'],
    ['waiting', '找漏掉的地方', '一般几分钟，漏得少就跳过']
  ]);
  assert.equal(rows().length, 6);
  // Once the old game is seen, it stands there itself.
  await page.show({ live: { stage: 'study', old: 1 } });
  assert.deepEqual([ahead.hidden, theatre.hidden], [true, false]);
});

test('the page promises to go on by itself only while it does', async t => {
  const page = await openPage(t),
    ahead = page.of('ahead'),
    /** Whether it promises. What the steps are stands there all the same. */
    promises = () => {
      assert.deepEqual([ahead.hidden, ahead.querySelectorAll('li').length], [false, 6]);
      const [title, words] = ahead.children;
      assert.equal(title.hidden, words.hidden);
      return !title.hidden;
    },
    running = { run: runOf('running', []), events: [], look: false };
  await page.show(running);
  assert.equal(promises(), true);
  await page.lose();
  assert.equal(promises(), false, 'nobody is there any more');
  const failure = { code: 'AUTO_INSTALL', message: 'npm cannot be reached.', stays: true };
  for (const [message, about] of [
    [{ run: runOf('failed', [], { failure }) }, 'something stopped it'],
    [{ run: runOf('stopped', []) }, 'somebody did'],
    [{ ...running, look: true }, 'this page only shows it']
  ]) {
    await page.show(message);
    assert.equal(promises(), false, about);
    await page.show(running);
    assert.equal(promises(), true);
  }
  for (let click = 0; click < 2; click++) await page.of('stop').onclick();
  assert.equal(promises(), false, 'it is being stopped');
});

test('what stopped it is told once, and it tries again on the page as long as somebody waits there', async t => {
  const page = await openPage(t),
    inbox = page.of('inbox'),
    chinese = '连不上 npm。请看看网络通不通。\nnpm 的原话：network aborted',
    run = runOf('failed', [], {
      stages: [{ id: 'tools', status: 'failed' }, ...runOf('failed', []).stages.slice(1)],
      failure: { code: 'AUTO_INSTALL', message: 'npm cannot be reached.', chinese, stays: true }
    });
  await page.show({ run, events: [{ n: 1, at: '2026-01-01T00:00:00Z', code: 'failed', chinese }] });
  assert.equal(page.of('ahead').hidden, false);
  assert.match(inbox.textContent, /做不下去了连不上 npm。.*\nnpm 的原话：network aborted解决以后点一下/);
  assert.match(page.of('story').textContent, /出错了：连不上 npm。请看看网络通不通。$/);
  button(inbox, '再试一次').onclick({ target: button(inbox, '再试一次') });
  await pause(20);
  assert.deepEqual(page.asked, [{ act: 'retry' }]);
  assert.equal(button(inbox, '再试一次').disabled, true, 'once is enough');
  // It works again, and the earlier trouble is gone.
  await page.show({ run: runOf('running', [], { failure: undefined }), events: [] });
  assert.equal(inbox.hidden, true);
  // In a script nobody waits, and once the program has ended nobody does either.
  for (const failure of [{ ...run.failure, stays: undefined }, run.failure]) {
    await page.show({ run: { ...run, failure }, events: [] });
    if (failure.stays) await page.lose();
    assert.equal(button(inbox, '再试一次'), undefined);
    assert.match(inbox.textContent, /解决以后再运行同一条命令/);
  }
});

test('the page says at the end what agrees, what is meant and what nobody compared', async t => {
  const page = await openPage(t),
    screens = Object.fromEntries(
      ['same', 'same', 'close', 'explained', 'old'].map((status, n) => [`w: ${n}`, { way: 'w', status, old: 'x.png' }])
    ),
    say = () => page.of('headline').textContent;
  await page.show({ run: runOf('finished', [piece('a', 'done')], { screens }), events: [] });
  assert.equal(say(), '到了。2 幅画面和原作一致，1 幅画面有很小的不同，1 幅画面有意和原作不同，1 幅画面没有对照过。');
  const aside = n => piece(`p${n}`, 'aside', { why: 'Type errors (3):' });
  await page.show({ run: runOf('needs you', [aside(1), aside(2)]) });
  assert.match(say(), /^这次没有做成：2 处全都放下了/);
  await page.show({ run: runOf('needs you', [aside(1), piece('a', 'done'), piece('b', 'done'), piece('c', 'done')]) });
  assert.equal(say(), '有 1 处需要你看一下，其余都做完了。');
});

test('what waits for the owner is counted alike at the top, beside it and in the terminal', async t => {
  const page = await openPage(t),
    run = runOf(
      'needs you',
      [
        piece('a', 'aside', { why: 'Type errors (3):' }),
        // It begins by itself once the other one is written.
        piece('b', 'aside', { why: 'It needs a, which is not written.' }),
        ...['c', 'd', 'e', 'f'].map(id => piece(id, 'done')),
        { ...{ kind: 'walk', id: 'way-w', names: ['w'], lines: 0, turns: 0 }, status: 'done' }
      ],
      {
        questions: [
          { job: 'c', text: 'Which address?' },
          { text: 'And the font?', answer: 'Any' }
        ]
      }
    ),
    { questions, jobs } = run,
    aside = jobs.filter(one => one.status === 'aside'),
    all = '有 2 处需要你看一下，还有 1 处要等它们，其余都做完了。';
  await page.show({ run, events: [] });
  assert.equal(page.of('headline').textContent, all);
  assert.equal(page.of('asks').textContent, '有 2 处想请你看一眼');
  assert.match(page.of('inbox').textContent, /另外有 1 处，要等上面的写好才能开始。/);
  assert.equal(wordsOf({ code: 'needs-you', ...outcomeOf(run) }, true), all);
  const report = { status: 'needs you', project: '/games/boats-egret7', run: '/games/x', questions, aside },
    [last] = lastLines('auto', report, { chinese: true, stay: false, isPerson: true });
  assert.match(last, /\n报告里有 2 处想请你看一眼。\n/);
});

test('what somebody types stays while other things turn up, and one cause is told once', async t => {
  const page = await openPage(t),
    question = text => ({ text, job: 'a' }),
    first = [question('Keep the daily reward?')],
    jobs = [piece('common', 'waiting'), piece('a', 'waiting')];
  await page.show({ run: runOf('running', jobs, { questions: first }), events: [] });
  const [input] = page.of('inbox').querySelectorAll('input');
  input.value = 'Yes, at mid';
  const { taken } = input.parentNode.parentNode,
    aside = [
      piece('common', 'aside', { why: 'Type errors (3):', reasons: ['The old filter has no counterpart.'] }),
      piece('a', 'aside', { why: 'It needs common, which is not written.' })
    ];
  await page.show({ run: runOf('running', aside, { questions: [...first, question('And the shop?')] }) });
  const fields = page.of('inbox').querySelectorAll('input');
  assert.equal(fields[0], input);
  assert.equal(input.parentNode.parentNode.taken, taken, 'the field was never taken out');
  assert.equal(fields.length, 3, 'two questions and the piece that others wait for');
  assert.match(page.of('inbox').textContent, /代码里还有写错的地方.*AI 的原话The old filter has no counterpart\./);
  assert.match(page.of('inbox').textContent, /另外有 1 处，要等上面的写好才能开始/);
  await page
    .of('inbox')
    .querySelector('button')
    .onclick.call(input.parentNode.querySelector('button'))
    .catch(() => {});
  assert.deepEqual(page.asked, [{ act: 'answer', question: 0, text: 'Yes, at mid' }]);
  assert.equal(page.of('unsent').textContent, '收到，AI 会照你说的办。');
});

test('what was typed is still there after the connection broke', async t => {
  const page = await openPage(t),
    run = runOf('running', [piece('a', 'waiting')], { questions: [{ text: 'Keep it?', job: 'a' }] }),
    input = () => page.of('inbox').querySelector('input');
  await page.show({ run, events: [] });
  input().value = 'At mid';
  input().oninput();
  await page.lose();
  assert.equal(input(), null);
  await page.show({ run });
  assert.equal(input().value, 'At mid');
  let sent = 0;
  input().parentNode.querySelector('button').click = () => sent++;
  input().onkeydown({ key: 'Enter', isComposing: true });
  assert.equal(sent, 0, 'an input method takes this one');
  input().onkeydown({ key: 'Enter' });
  assert.equal(sent, 1);
});

test('a wish for a screen outlives another look at the pictures, and what is meant is shown as meant', async t => {
  const page = await openPage(t),
    screen = { way: 'w', status: 'different', old: 'o.png', new: 'n.png' },
    run = runOf('needs you', [piece('a', 'done')], { screens: { 'w: shop': screen, 'w: home': { ...screen } } }),
    viewer = page.of('viewer'),
    area = () => viewer.querySelector('textarea');
  await page.show({ run, events: [] });
  page.of('strips').querySelector('button').onclick();
  area().value = 'Larger stars';
  area().oninput();
  button(viewer, '来回闪').onclick();
  assert.equal(area().value, 'Larger stars');
  viewer.querySelector('.on').onclick();
  assert.equal(area().value, '');
  viewer.querySelector('.back').onclick();
  assert.equal(area().value, 'Larger stars');
  await button(viewer, '就这样，不用改').onclick();
  assert.deepEqual(page.asked, [{ act: 'accept', screen: 'w: shop', text: 'Larger stars' }]);
  run.screens['w: shop'].status = 'explained';
  await page.show({ run });
  assert.match(viewer.querySelector('.panel').textContent, /^有意和原作不同.*记下了，算有意的。$/);
  assert.equal(button(viewer, '就这样，不用改'), undefined);
  assert.equal(area().value, '');
});

test('whoever ends the work on the page is told that it has ended', async t => {
  const page = await openPage(t),
    run = runOf('needs you', [piece('a', 'aside', { why: 'Type errors (3):' })]),
    inbox = page.of('inbox');
  await page.show({ run, events: [], again: AGAIN });
  // Nothing was compared, so nobody is sent to look at the screens.
  assert.match(inbox.textContent, /还没有画面能对照/);
  await page.lose();
  assert.match(
    inbox.textContent,
    /代码里还有写错的地方.*和终端里的程序断开了.*这个网页会自己接上：egret-migrate auto --run /
  );
  assert.equal(inbox.querySelector('pre').textContent, AGAIN);
  await page.show({ run });
  await button(inbox, '收工').onclick();
  for (const next of [() => page.show({ run: { ...run, leaving: true } }), page.lose]) {
    assert.match(inbox.textContent, /^收工了这个网页可以关掉了。以后想接着改，在终端里运行：egret-migrate auto --run /);
    await next();
  }
  assert.match(inbox.textContent, /^收工了/);
});

test('a page that was told to stop says so, and shows nobody at work once it has', async t => {
  let copied;
  const clipboard = { writeText: async text => (copied = text) },
    page = await openPage(t, 'zh-CN', { browser: { navigator: { language: 'zh-CN', clipboard } } }),
    jobs = [piece('a', 'writing', { since: 1 })],
    way = { kind: 'walk', names: ['w'], taps: ['Shop'], status: 'playing', id: 'way-w', lines: 0, turns: 0, since: 1 },
    run = runOf('running', [...jobs, way], { screens: { 'w: 1': { way: 'w', status: 'old', old: 'o.png' } } });
  await page.show({ run, events: [], again: AGAIN });
  // It lies beside other buttons, so one click only asks.
  await page.of('stop').onclick();
  assert.equal(page.of('stop').textContent, '再点一次就停');
  assert.doesNotMatch(page.of('headline').textContent, /停下/);
  await page.of('stop').onclick();
  assert.match(page.of('headline').textContent, /^正在停下/);
  assert.ok(page.of('stop').hidden && page.of('pause').hidden && !page.of('desks').hidden);
  assert.equal(page.of('inbox').hidden, true);
  await page.show({ run: { ...run, status: 'stopped' } });
  assert.match(page.of('headline').textContent, /^已经停下/);
  // Nobody has to look for the command in the terminal.
  for (const next of [page.lose, () => {}]) {
    assert.match(
      page.of('inbox').textContent,
      /^已停下做好的都留着。想接着做，在终端里再运行原来那条命令，或者下面这一条.*：egret-migrate auto --run /
    );
    await next();
  }
  assert.equal(button(page.of('inbox'), '收工'), undefined);
  const copy = button(page.of('inbox'), '复制');
  await copy.onclick({ target: copy });
  assert.deepEqual([copied, copy.textContent], [AGAIN, '复制好了']);
  assert.equal(page.of('desks').hidden, true);
  assert.match(page.of('strips').textContent, /还没对照/);
  button(page.of('tabs'), '代码写到哪了').onclick();
  assert.match(page.of('pieces').textContent, /写了一部分/);
  assert.equal(page.of('pieces').querySelector('.meter')['aria-valuenow'], 0, 'time alone writes nothing');
});

test('ways and screens go by names that people understand, before anything is written and later', async t => {
  const page = await openPage(t),
    screen = (way, label, more) => [
      `${way}: ${label}`,
      { way, name: `${way}: ${label}`, status: 'old', old: 'o.png', ...more }
    ],
    screens = Object.fromEntries([
      screen('05-more', 'home-scene', { after: '' }),
      screen('05-more', 'home-scene-changed-2', { after: '商店' }),
      screen('06-more-2', 'map-scene', { after: '出发' }),
      screen('x-lost', 'result')
    ]),
    ways = {
      '05-more': { taps: [] },
      '06-more-2': { taps: ['开始', '出发', '返回'], marks: ['出发', '返回'] },
      'x-lost': { about: '输掉的一局', taps: ['出发'] }
    },
    run = runOf('running', [], { screens, ways, study: { does: 9, ran: 8 } }),
    names = () =>
      page
        .of('strips')
        .querySelectorAll('h3')
        .map(one => one.textContent);
  await page.show({ run, events: [] });
  assert.deepEqual(names(), ['第 5 条走法等着', '按 出发 → 返回等着', '输掉的一局等着']);
  const titles = page
    .of('strips')
    .querySelectorAll('button')
    .map(one => one.title);
  assert.deepEqual(titles, ['刚打开的样子', '按下“商店”以后', '按下“出发”以后', '“输掉的一局”的第 1 幅']);
  // Why something was set aside names the screen in the same words.
  const why = 'different: 05-more: home-scene-changed-2';
  await page.show({ run: { ...run, status: 'needs you', jobs: [piece('a', 'aside', { why })] } });
  assert.match(page.of('inbox').textContent, /按下“商店”以后，画面和原作还对不上/);
});

test('whoever watches a desk sees what is done there, and that somebody thinks when nothing is heard', async t => {
  const page = await openPage(t),
    says = async live => {
      await page.show({ live: { job: 'a', at: Date.now(), ...live } });
      return page.of('desks').querySelector('p').textContent;
    };
  await page.show({ run: runOf('running', [piece('a', 'writing', { since: Date.now() })]), events: [] });
  assert.equal(
    await says({ act: 'writes', what: 'src/scene/HomeScene.ts', lines: 120 }),
    '正在写 在写 HomeScene.ts 第 120 行'
  );
  assert.equal(await says({ act: 'searches', what: '' }), '正在写 在查代码');
  assert.equal(await says({ act: 'searches', what: 'skin-ui.md' }), '正在写 在找 skin-ui.md');
  assert.equal(await says({ act: 'thinks', what: '**Planning**' }), '正在写 在想');
  assert.equal(await says({ act: 'reads', what: 'a.ts', at: Date.now() - 150_000 }), '正在写 在想，已经 3 分钟');
  // A command may take its time.
  assert.equal(await says({ act: 'runs', what: 'npm test', at: Date.now() - 150_000 }), '正在写 在跑一条命令');
  assert.equal(page.of('desks').querySelector('p').title, 'npm test', 'for whoever points at it');
  await says({ act: 'reads', what: 'a.ts' });
  assert.equal(page.of('desks').querySelector('p').title, '');
  // Some seconds more than usual alarm nobody.
  const lasts = async (seconds, expect) => {
    const way = { ...piece('a', 'playing'), kind: 'walk', since: Date.now() - seconds * 1000, expect: expect * 1000 };
    await page.show({ run: runOf('running', [way]) });
    return page.of('desks').querySelectorAll('.under span')[1].textContent;
  };
  assert.doesNotMatch(await lasts(24, 8), /比平常久/);
  assert.match(await lasts(300, 60), /比平常久/);
});

test('only what has no agent to go on with rests, and the others are shown at work', async t => {
  const page = await openPage(t),
    run = runOf(
      'running',
      ['a', 'b', 'c'].map(id => piece(id, 'writing', { since: Date.now() })),
      { agents: [{ name: 'One' }, { name: 'Two' }], usage: {} }
    );
  let isBack = false,
    seen;
  const agents = [
      { name: 'One', kind: 'module', run: () => (isBack ? {} : { failure: 'fetch failed', cause: 'network' }) },
      { name: 'Two', kind: 'module', run: () => ({}) }
    ],
    { turn } = createTurns(
      { run, note() {}, change: act => act() },
      {
        agents,
        // It is over once every piece has come as far as it does.
        async rest() {
          await new Promise(setImmediate);
          seen = structuredClone(run);
          isBack = true;
        }
      }
    );
  await Promise.all(['a', 'b', 'c'].map((job, n) => turn({ job, prompt: '', agent: n === 2 ? 1 : 0 })));
  await page.show({ run: seen, events: [], now: [{ job: 'c', act: 'writes', what: 'src/c.ts', lines: 120 }] });
  assert.deepEqual(
    page
      .of('desks')
      .querySelectorAll('p')
      .map(one => one.textContent),
    ['正在写 先歇着', '正在写 先歇着', '正在写 在写 c.ts 第 120 行']
  );
});

test('whoever opens a screen reads right away what differs on it, and programmers can read more', async t => {
  const answer = {
      plain: [['“Shop” is missing', '上方少了文字“Shop”']],
      notes: [['words missing: "Shop" at 20,30', '缺文字："Shop"，在 20,30']]
    },
    page = await openPage(t, 'zh-CN', { answer }),
    one = (label, status) => [
      `w: ${label}`,
      { way: 'w', status, old: 'o.png', new: 'n.png', mark: 'm.png', report: 'reviews/w-1', job: 'way-w' }
    ],
    way = { kind: 'walk', names: ['w'], marks: ['Shop'], status: 'done', id: 'way-w', lines: 0, turns: 0 },
    run = runOf('running', [way], {
      screens: Object.fromEntries([one('shop', 'different'), one('home', 'explained'), one('map', 'same')]),
      ways: { w: { taps: ['Start', 'Shop'], marks: ['Shop'] } }
    }),
    viewer = page.of('viewer');
  await page.show({ run, events: [] });
  // Outside it says no more than inside: some of it is otherwise, and meant so.
  const title = page.of('strips').querySelector('h3');
  assert.equal(title.textContent, '按 Shop没问题，其中 1 幅有意和原作不同');
  assert.equal(title.title, 'Start → Shop');
  page.of('strips').querySelector('button').onclick();
  await pause(20);
  assert.match(
    viewer.querySelector('.panel').textContent,
    /^和原作还不一样上方少了文字“Shop”细节，给懂代码的人看缺文字/
  );
  assert.deepEqual([viewer.querySelector('.plain').hidden, viewer.querySelector('details').hidden], [false, false]);
  button(viewer, '标出不同').onclick();
  assert.equal(viewer.querySelectorAll('.tag')[1].textContent, '红的地方不一样，蓝的只是自己会动');
  // A click inside must open what it is meant to open. Answered with `false`, it opens nothing.
  assert.notEqual(viewer.onclick({ target: viewer.querySelector('summary') }), false);
  assert.equal(viewer.open, true);
  viewer.querySelector('.on').onclick();
  assert.ok(button(viewer, '标出不同'));
  viewer.querySelector('.on').onclick();
  assert.equal(button(viewer, '标出不同'), undefined, 'there is nothing to mark');
  viewer.onclick({ target: viewer });
  assert.equal(viewer.open, false);
});

test('what waits because of another window leads to the pictures from there', async t => {
  const page = await openPage(t),
    way = { kind: 'walk', names: ['02'], marks: ['Shop'], status: 'done', id: 'way-02', lines: 0, turns: 0 },
    picture = { old: 'o.png', new: 'n.png' },
    elsewhere = { ...{ status: 'different', view: '720x1560' }, old: 'long-old.png', new: 'long-new.png' },
    screens = {
      // Wrong as well, but on none of the ways that were taken again.
      '01: home': { way: '01', status: 'different', ...picture },
      '02: shop': { way: '02', status: 'same', job: 'way-02', ...picture },
      '02: map': { way: '02', status: 'same', job: 'way-02', ...picture, elsewhere }
    },
    show = async more => {
      const aside = { ...way, id: `window-${more.names}`, status: 'aside', why: 'different: 02: map', ...more };
      await page.show({ run: runOf('needs you', [way, aside], { screens }), events: [] });
      return button(page.of('inbox'), '看画面');
    },
    viewer = page.of('viewer');
  for (const window of [
    { names: ['720x1560'], view: '720x1560', steps: ['02.mjs'] },
    { names: ['720x1280'], whole: true, steps: [], all: ['02.mjs'] }
  ]) {
    (await show(window)).onclick();
    assert.deepEqual(
      ['.one', '.two'].map(name => viewer.querySelector(name).src),
      ['/files/long-old.png', '/files/long-new.png']
    );
    assert.match(viewer.querySelector('.panel').textContent, /^和原作还不一样.*换成 720×1560 的屏幕时/);
    viewer.close();
  }
  assert.equal(await show({ names: ['390x844'], view: '390x844', steps: ['03.mjs'] }), undefined);
  // The way agreed in its own window, and says nevertheless that it is not right yet.
  assert.equal(page.of('strips').querySelectorAll('h3')[1].textContent, '按 Shop有 1 幅还不一样');
});

test('what was decided for the owner stands together, and can be taken back', async t => {
  const page = await openPage(t),
    decided = page.of('decided'),
    decisions = [
      ...['The back key closes windows.', 'A broken save begins anew.', 'c', 'd'].map(text => ({ job: 'a', text })),
      // What somebody asked for themselves, and what holds no longer, is no decision of anybody else.
      { job: 'a', text: 'The boat is blue, as you asked.', yours: true },
      { job: 'a', text: 'The river has no fish yet.', hidden: true }
    ],
    run = runOf('running', [piece('a', 'done'), piece('b', 'writing')], { decisions }),
    lines = () => decided.querySelectorAll('li').map(one => one.textContent);
  await page.show({ run: { ...run, decisions: [] }, events: [] });
  assert.equal(decided.hidden, true);
  assert.equal(page.of('asks').hidden, true);
  await page.show({ run });
  assert.deepEqual(lines(), ['d照原作的来', 'c照原作的来', 'A broken save begins anew.照原作的来']);
  button(decided, '全部 4 处').onclick();
  await decided.querySelectorAll('li').at(-1).querySelector('button').onclick();
  assert.deepEqual(page.asked.at(-1), { act: 'undo', decision: 0 });
  decisions[0].undone = true;
  await page.show({ run });
  assert.equal(lines().at(-1), 'The back key closes windows. 已经让它照原作的来');
  // What waits for a person may lie further down than one sees at first.
  await page.show({ run: { ...run, questions: [{ job: 'a', text: 'Which address?' }] } });
  assert.deepEqual([page.of('asks').hidden, page.of('asks').textContent], [false, '有 1 处想请你看一眼']);
});

test('whoever left for something else is called, with a sound where the browser shows no messages', async t => {
  const rung = [],
    shown = [],
    part = { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} } },
    AudioContext = class {
      currentTime = 0;
      createGain = () => ({ ...part, connect() {} });
      createOscillator = () => ({ frequency: {}, connect: next => next, start: at => rung.push(at), stop() {} });
    },
    Notification = class {
      static permission = 'denied';
      static async requestPermission() {
        return this.permission;
      }
      constructor(title, { body }) {
        shown.push([title, body]);
      }
    },
    jobs = [piece('a', 'writing')];
  const page = await openPage(t, 'zh-CN', { browser: { AudioContext, Notification } }),
    call = page.of('call');
  await page.show({ run: runOf('running', jobs), events: [] });
  // The button is there whatever the browser allows, and says what will happen.
  assert.deepEqual([call.hidden, call.textContent], [false, '做完叫我']);
  await call.onclick();
  assert.equal(call.textContent, '到时会响一声');
  await page.show({ run: runOf('finished', [piece('a', 'done')]) });
  assert.deepEqual([rung.length, shown.length], [2, 0]);

  Notification.permission = 'granted';
  await page.show({ run: runOf('running', jobs) });
  assert.equal(call.textContent, '到时会叫你');
  await page.show({ run: runOf('finished', [piece('a', 'done')], { title: 'Boats' }) });
  assert.deepEqual([rung.length, shown.map(([title]) => title)], [2, ['Boats']]);
  await page.show({ run: runOf('running', jobs) });
  await call.onclick();
  assert.equal(call.textContent, '做完叫我');
});

// Break caught: whoever had asked to be called and opened the page anew was called by nobody, as a browser plays nothing
// on a page that no one has clicked on yet.
test('a page that was opened anew says that it needs one click before it can call', async t => {
  let made = 0;
  const AudioContext = class {
      constructor() {
        made++;
      }
    },
    localStorage = { getItem: name => (name === 'migrate-call' ? 'yes' : null), setItem() {} },
    page = await openPage(t, 'zh-CN', { browser: { AudioContext, localStorage } }),
    run = runOf('running', [piece('a', 'writing')]);
  await page.show({ run, events: [] });
  assert.equal(page.of('call').textContent, '点一下，到时才会响');
  page.press();
  await page.show({ run });
  assert.deepEqual([made, page.of('call').textContent], [1, '到时会响一声']);
});

test('what another agent found can be read by whoever wants to know', async t => {
  const page = await openPage(t),
    event = { code: 'judged', at: '2026-01-01T13:05:00', job: 'a', findings: 1, grave: 1 };
  await page.show({
    run: runOf('running', [piece('a', 'writing', { names: ['Shop'] })]),
    events: [
      { ...event, n: 1, seen: ['The price is never red.'] },
      { ...event, n: 2, findings: 0, grave: 0, still: 0, seen: [] }
    ]
  });
  const [second, first] = page.of('story').querySelectorAll('li');
  assert.match(second.textContent, /Shop：又核对了一遍：上次挑出的都改好了$/);
  assert.equal(second.querySelector('details'), null);
  assert.equal(first.querySelector('details').textContent, '挑出了哪些The price is never red.');
});

test('whoever asks for something after all is done can say it there, and hears when it is done', async t => {
  const page = await openPage(t),
    [inbox, talk] = ['inbox', 'talk'].map(page.of),
    screens = { 'w: home': { way: 'w', after: '', status: 'explained', old: 'o.png', new: 'n.png' } },
    wish = { kind: 'walk', names: ['w'], units: [], turns: 1, lines: 0, asked: '按钮改成「出航」', screen: 'w: home' },
    show = (jobs, status = 'finished') =>
      page.show({ run: runOf(status, [piece('a', 'done'), ...jobs], { screens, report: 'report.html' }), events: [] });
  await show([]);
  assert.equal(talk.hidden, false);
  assert.equal(talk.elements.text.placeholder, '还想改什么？写在这里，马上就动手');
  assert.match(inbox.textContent, /^都写好了.*还想改什么，写在网页最下面那一行/);
  talk.elements.text.value = '按钮改成「出航」';
  await talk.onsubmit({ preventDefault() {}, target: talk });
  assert.deepEqual(page.asked.at(-1), { act: 'note', text: '按钮改成「出航」' });
  // It works again, and the line below is for a word in between.
  await show([{ ...wish, id: 'wish-1', status: 'writing' }], 'running');
  assert.match(talk.elements.text.placeholder, /^收到。/);
  await show([
    { ...wish, id: 'wish-1', status: 'done', met: true },
    { ...wish, id: 'wish-2', status: 'done', asked: '字大一点？', maybe: true, screen: undefined }
  ]);
  assert.match(
    inbox.textContent,
    /^照你说的改好了“按钮改成「出航」”改好了。看一眼可以|^照你说的改好了“按钮改成「出航」”改好了。看一眼还想/
  );
  assert.doesNotMatch(inbox.textContent, /字大一点/, 'a word that asked for nothing is no wish');
  button(inbox, '看一眼').onclick();
  assert.equal(page.of('viewer').open, true);
  await show([{ ...wish, id: 'wish-1', status: 'done' }]);
  assert.match(inbox.textContent, /^都写好了“按钮改成「出航」”看过了，不用改。/);
  // Break caught: a fault was mended after a won round alone, and all that its owner read was that it was done.
  const answer = '打赢和打输都能看到结算窗了。平板上没有试过。';
  await show([{ ...wish, id: 'wish-1', status: 'done', met: true, answer }]);
  assert.match(inbox.textContent, /改好了。打赢和打输都能看到结算窗了。平板上没有试过。看一眼/);
  await show([{ ...wish, id: 'wish-3', status: 'mending' }], 'running');
  assert.match(page.of('headline').textContent, /^正在照你说的改，改好以后还会把全部画面再核对一遍。/);
  await show([{ ...wish, id: 'wish-3', status: 'writing' }], 'running');
  assert.match(talk.elements.text.placeholder, /^有话对写代码的 AI 说/);
});

test('a page that only shows a migration offers nothing that nobody would do', async t => {
  let copied;
  const clipboard = { writeText: async text => (copied = text) },
    page = await openPage(t, 'zh-CN', { browser: { navigator: { language: 'zh-CN', clipboard } } }),
    run = runOf('needs you', [piece('a', 'aside', { why: 'Type errors (3):' })], {
      ...{ report: 'report.md', decisions: [{ job: 'a', text: '按返回键会关掉窗口。' }] }
    }),
    decided = page.of('decided'),
    buttons = () =>
      page
        .of('inbox')
        .querySelectorAll('button')
        .map(one => one.textContent);
  await page.show({ run, events: [], look: false });
  assert.deepEqual(buttons(), ['再试一次', '看结果', '收工']);
  assert.match(decided.textContent, /不想要的，点一下就照原作的来。按返回键会关掉窗口。照原作的来/);
  await page.show({ run, look: true, again: AGAIN });
  assert.deepEqual(buttons(), ['复制', '看结果', '收工']);
  assert.match(decided.textContent, /这些地方会和原作不太一样。按返回键会关掉窗口。/);
  assert.doesNotMatch(decided.textContent, /照原作的来/);
  assert.match(
    page.of('inbox').textContent,
    /这里只能看。想接着做，或者想改什么，在终端里运行：egret-migrate auto --run /
  );
  // A run that was cut off still stands there as running.
  await page.show({ run: runOf('running', [piece('a', 'writing')]), look: true });
  assert.ok(page.of('pause').hidden && page.of('stop').hidden && page.of('desks').hidden);
  assert.match(page.of('headline').textContent, /已经停下/);
  // Whoever wants something changed has to know how, and cannot type it where nobody reads it.
  const talk = page.of('talk');
  assert.deepEqual([talk.hidden, talk.elements.text.disabled], [false, true]);
  assert.match(talk.elements.text.placeholder, /^这里只能看。想改什么，点右边复制命令/);
  await talk.onsubmit({ preventDefault() {}, target: talk });
  assert.deepEqual([copied, page.asked], [AGAIN, []]);
});

test('the page tells in plain words what was not compared as it should have been', async t => {
  const page = await openPage(t),
    way = { kind: 'walk', names: ['02-shop'], taps: ['Shop', 'Buy'], status: 'done', id: 'way-02', lines: 0, turns: 0 },
    phone = { ...way, id: 'window-phone', names: ['390x844'], view: '390x844', density: 3, leftOut: ['02-shop.mjs'] },
    shaders = [
      { name: 'glow', status: 'different' },
      { name: 'fog', status: 'not compared' }
    ],
    told = () =>
      page
        .of('known')
        .querySelectorAll('li')
        .map(one => one.textContent);
  await page.show({
    run: runOf(
      'running',
      [piece('Home', 'done', { unread: true }), piece('Shop', 'judged', { unread: true }), way, phone],
      { shaders }
    ),
    events: []
  });
  assert.deepEqual(told(), [
    '没有别的 AI 核对过这些代码，对不对只看新旧两边的对照：Home',
    '换成手机屏幕（390×844）时，有 1 条走法连原作也走不完，就跳过了：Shop → Buy',
    '画面特效 glow 画出来和原作不一样。',
    '画面特效 fog 没能对照。'
  ]);
  await page.show({ run: runOf('running', [way]) });
  assert.equal(page.of('known').hidden, true);
});

/* What the terminal says and counts */

test('the end is told as it is, with or without the numbers', () => {
  const both = event => [wordsOf(event), wordsOf(event, true)];
  for (const event of [{ code: 'finished' }, { code: 'needs-you' }, { code: 'needs-you', aside: 2 }])
    for (const words of both(event)) assert.doesNotMatch(words, /undefined|NaN/);
  assert.match(both({ code: 'finished', explained: 2, unseen: 3 })[1], /2 幅画面有意和原作不同，3 幅画面没有对照过/);
  assert.match(both({ code: 'needs-you', aside: 18, all: 18, unseen: 9 })[1], /^这次没有做成/);
  assert.match(both({ code: 'needs-you', aside: 9, all: 18 })[1], /完成了 9 处，另外 9 处/);
  const waits = { code: 'waits', agent: 'Codex', cause: 'network' };
  assert.deepEqual(both({ ...waits, minutes: 0.5 }), [
    'Codex cannot reach its service. It goes on by itself in 30 seconds.',
    'Codex 连不上它的服务，30 秒后自动继续。'
  ]);
  // The page stays open after the end, and somebody has to know how to leave.
  const last = (status, chinese, stay) => lastLines('auto', { status }, { chinese, stay, isPerson: false });
  assert.deepEqual(last('finished', true, false), []);
  assert.match(last('finished', true, true)[0], /网页还开着。按 Ctrl\+C，.*收工/);
  assert.match(last('needs you', false, true)[0], /still open\. Press Ctrl\+C/);
  assert.doesNotMatch(last('needs you', true, true)[0], /做完/, 'nothing was');
  assert.deepEqual(last('stopped', true, true), [], 'its page goes with it');
});

/* The server */

function stateOf(dir, run = { jobs: [] }) {
  const listeners = new Set();
  return {
    ...{ folder: dir, run, recent: () => [], now: () => [] },
    listen(one) {
      listeners.add(one);
      return () => listeners.delete(one);
    },
    tell: message => listeners.forEach(one => one(message))
  };
}
/** Asks the server like the browser that has the key. */
async function visit(url) {
  const { origin } = new URL(url),
    page = await fetch(url),
    headers = { cookie: page.headers.get('set-cookie').split(';')[0] };
  return {
    headers,
    get: address => fetch(origin + address, { headers }),
    /** Where a game can be played. The browser would go there by itself. */
    async placeOf(name) {
      return (await fetch(`${origin}/play/${name}`, { headers, redirect: 'manual' })).headers.get('location');
    },
    act: (act, more = {}) => fetch(`${origin}/do`, { method: 'POST', headers, body: JSON.stringify({ act, ...more }) })
  };
}

test('a picture that cannot be read ends its answer and nothing else', async t => {
  const dir = folder(t, { 'reviews/a.png/x': '', 'reviews/b.png': 'picture' }),
    server = await serveRun(stateOf(dir), { act() {} });
  t.after(() => server.close());
  const { get } = await visit(server.url);
  // A folder is there, but it cannot be read as a file.
  await assert.rejects(get('/files/reviews/a.png').then(one => one.text()));
  assert.equal(await (await get('/files/reviews/b.png')).text(), 'picture');
});

test('what differs on a screen is told in plain words, and to programmers in theirs', async t => {
  const word = { kind: 'missing', words: 'Shop', at: [20, 30], object: '#title "Shop"', status: 'different' },
    screen = { name: 'w: shop', status: 'different', words: [word], regions: [] },
    dir = folder(t, { 'reviews/w-1/review.json': { view: '640x1136@1', screens: { list: [screen] } } }),
    screens = { 'w: shop': { report: 'reviews/w-1' }, 'w: map': { report: 'reviews/w-1' }, 'w: end': {} },
    server = await serveRun(stateOf(dir, { jobs: [], screens }), { act() {} });
  t.after(() => server.close());
  const { get } = await visit(server.url),
    notes = async key => (await get(`/notes?screen=${encodeURIComponent(key)}`)).json();
  assert.deepEqual(await notes('w: shop'), {
    plain: [['“Shop” is missing at the top left', '左上角少了文字“Shop”']],
    notes: [['words missing: "Shop" at 20,30 (#title)', '缺文字："Shop"，在 20,30（#title）']]
  });
  for (const key of ['w: map', 'w: end', 'w: gone']) assert.deepEqual(await notes(key), { plain: [], notes: [] });
});

test('a picture that the page wants no more is closed', async t => {
  const dir = folder(t, { 'reviews/large.png': 'x'.repeat(20_000_000) }),
    server = await serveRun(stateOf(dir), { act() {} }),
    { createReadStream } = fs,
    opened = [];
  t.after(() => server.close());
  t.mock.method(fs, 'createReadStream', (...all) => {
    opened.push(createReadStream(...all));
    return opened.at(-1);
  });
  const { headers } = await visit(server.url),
    request = http.get(`${new URL(server.url).origin}/files/reviews/large.png`, { headers });
  await once(request, 'response');
  request.on('error', () => {}).destroy();
  for (let turn = 0; turn < 100 && !opened[0].closed; turn++) await pause(20);
  assert.equal(opened[0].closed, true);
});

test('a port that is taken moves the page to another one', async t => {
  const other = http.createServer().listen(0, '127.0.0.1');
  await once(other, 'listening');
  t.after(() => other.close());
  const { port } = other.address(),
    server = await serveRun(stateOf(folder(t)), { port, act() {} });
  t.after(() => server.close());
  assert.equal(server.moved, true);
  assert.notEqual(Number(new URL(server.url).port), port);
  await visit(server.url);
});

test('a page that is open goes on with the next run of the same migration', async t => {
  const dir = folder(t),
    first = await serveRun(stateOf(dir, { jobs: [], turn: 1 }), { act() {} }),
    { headers } = await visit(first.url),
    { port, key } = first,
    heard = async server => {
      // Each in a connection of its own: the port is the same later, and the server another one.
      const request = http.get(`${new URL(server.url).origin}/live`, { headers, agent: false }),
        [response] = await once(request, 'response');
      t.after(() => request.destroy());
      return { response, next: async () => JSON.parse(String((await once(response, 'data'))[0]).slice(6)).run.turn };
    },
    page = await heard(first);
  assert.equal(await page.next(), 1);
  assert.equal(first.isWatched(), true);
  // The same program goes on, after somebody settled what had stopped it.
  first.follow(stateOf(dir, { jobs: [], turn: 2 }));
  assert.equal(await page.next(), 2);
  first.close();
  await once(page.response, 'close');
  // The same command runs again: whoever has the page open needs no other address.
  const second = await serveRun(stateOf(dir, { jobs: [], turn: 3 }), { port, key, act() {} });
  t.after(() => second.close());
  assert.deepEqual([second.moved, second.url], [false, first.url]);
  assert.equal(second.isWatched(), false);
  assert.equal(await (await heard(second)).next(), 3);
});

test('the page is told the command that goes on with its migration from any folder', async t => {
  const dir = path.join(folder(t), 'my boats-migration'),
    server = await serveRun(stateOf(dir), { act() {} });
  t.after(() => server.close());
  const { headers } = await visit(server.url),
    request = http.get(`${new URL(server.url).origin}/live`, { headers }),
    [response] = await once(request, 'response');
  t.after(() => request.destroy());
  const { again } = JSON.parse(String((await once(response, 'data'))[0]).slice(6));
  assert.equal(again, `${calledAs()} auto --run ${quotedPlace(dir)}`);
});

test('a page that reads nothing gets the last state later, and not all of them', async t => {
  let written = 0;
  const run = {
      jobs: [],
      number: 0,
      text: 'x'.repeat(2_000_000),
      toJSON: () => (written++, { ...run, toJSON: undefined })
    },
    state = stateOf(folder(t), run),
    server = await serveRun(state, { act() {} });
  t.after(() => server.close());
  const { headers } = await visit(server.url),
    request = http.get(`${new URL(server.url).origin}/live`, { headers }),
    [response] = await once(request, 'response');
  t.after(() => request.destroy());
  for (; run.number < 100; run.number++) state.tell({ run });
  assert.ok(written < 5, `${written} of 100 were laid up`);
  let text = '';
  for await (const part of response) if ((text += part).includes('"number":100')) break;
  assert.ok(text.length < 10_000_000);
});

/* Both games in the hands of somebody */

test('a game is played by hand once it is there, and only by whoever has the page', async t => {
  const dir = folder(t, {
      'study/original/web/index.html': 'old',
      'study/original/web/egret.web.js': 'renderer',
      'pages/index.html': 'new',
      'pages/manifest.webmanifest': '{}'
    }),
    run = { ...runOf('running', []), title: 'Boats', study: { place: 'study', view: [640, 960] } };
  run.options = { query: ['seed=7'] };
  const server = await serveRun(stateOf(dir, run), { act() {} });
  t.after(() => server.close());
  const { get, placeOf } = await visit(server.url),
    about = async () => (await get('/play/about')).json();
  assert.equal((await get('/play')).status, 200);
  assert.deepEqual(await about(), {
    ...{ title: 'Boats', engine: '7.6.0', from: ['Egret 5', '白鹭 5'], view: [640, 960] },
    games: ['old']
  });
  // The new game is not there before all of it is.
  assert.equal((await get('/play/new')).status, 404);
  assert.equal((await get('/play/other')).status, 404);
  run.status = 'finished';
  assert.deepEqual((await about()).games, ['old', 'new']);
  const [old, now] = [await placeOf('old'), await placeOf('new')];
  assert.equal(await placeOf('old'), old, 'the same one is not served twice');
  // Each has an address of its own: its code cannot reach the page, and neither can see what the other one saved.
  assert.equal(new Set([server.url, old, now].map(one => new URL(one).origin)).size, 3);
  assert.equal(new URL(now).searchParams.get('seed'), '7');
  const first = await fetch(now, { redirect: 'manual' }),
    cookie = first.headers.get('set-cookie');
  assert.equal(await first.text(), 'new');
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  // It is as cut off from the network as while both were compared.
  assert.match(first.headers.get('content-security-policy'), /^default-src 'self'/);
  const bare = place => fetch(new URL(place, now));
  assert.equal((await bare('/')).status, 403);
  assert.equal((await bare('/?play-key=wrong')).status, 403);
  assert.equal((await bare('/manifest.webmanifest')).status, 200, 'a browser asks for it without a cookie');
  const ask = place => fetch(new URL(place, now), { headers: { cookie: cookie.split(';')[0] } });
  assert.equal((await ask('/')).status, 200);
  // Some games ask for a picture by its content. No file can have such a name.
  for (const name of [`${'iVBORw0KGgo'.repeat(40)}.png`, 'a%00.png']) assert.equal((await ask(`/${name}`)).status, 404);
  // A file that is there but cannot be read ends its own answer.
  t.mock.method(fs, 'createReadStream', () => new Readable({ read: () => {} }).destroy(new Error('EIO')), { times: 1 });
  await assert.rejects(ask('/').then(one => one.text()));
  assert.equal(await (await ask('/')).text(), 'new');
  server.close();
  await assert.rejects(pause(50).then(() => fetch(now)));
});

test('a game that may reach the network does so in the hands of somebody too', async t => {
  const dir = folder(t, { 'web/index.html': 'old' }),
    run = { ...runOf('stopped', []), options: { old: path.join(dir, 'web'), online: true } },
    server = await serveRun(stateOf(dir, run), { act() {} });
  t.after(() => server.close());
  const game = await fetch(await (await visit(server.url)).placeOf('old'));
  assert.equal(await game.text(), 'old');
  assert.equal(game.headers.get('content-security-policy'), null);
});

test('the page leads to a game as soon as it can be played', async t => {
  const page = await openPage(t),
    link = id => page.of(id).querySelector('.play');
  await page.show({ run: runOf('running', [piece('a', 'writing')]), events: [] });
  assert.deepEqual([link('left').hidden, link('right').hidden], [true, true]);
  await page.show({ run: runOf('running', [piece('a', 'writing')], { study: { place: 'study' } }) });
  assert.deepEqual([link('left').hidden, link('right').hidden], [false, true]);
  await page.show({ run: runOf('finished', [piece('a', 'done')], { study: { place: 'study' } }) });
  assert.deepEqual(
    [link('right').hidden, link('right').textContent, link('right').href],
    [...[false, '玩一玩新游戏'], '/play#new']
  );
  await page.lose();
  assert.equal(link('right').hidden, true, 'nobody serves it any more');
});

// Break caught: a wish was being done, and the way to play the new game was gone without a word.
test('a game that is being changed says when it can be played again', async t => {
  const page = await openPage(t),
    link = () => page.of('right').querySelector('.play'),
    more = { study: { place: 'study' }, report: 'report.html' },
    wish = { kind: 'walk', id: 'wish-1', names: ['wish-1'], asked: 'A blue boat', lines: 0, turns: 0 };
  await page.show({ run: runOf('running', [piece('a', 'done'), { ...wish, status: 'mending' }], more), events: [] });
  assert.deepEqual([link().hidden, link().textContent, link().href], [false, '正在改，改好就能再玩', undefined]);
  await page.show({ run: runOf('finished', [piece('a', 'done'), { ...wish, status: 'done', met: true }], more) });
  assert.deepEqual([link().hidden, link().textContent, link().href], [false, '玩一玩新游戏', '/play#new']);
});

test('a bar goes on and never back, however many turns a job takes', async t => {
  const page = await openPage(t),
    MINUTE = 60_000,
    seen = [];
  await page.show({ run: runOf('running', [piece('b', 'waiting')]), events: [] });
  for (const [status, since, more] of [
    ['writing', 1, { turns: 0 }],
    ['writing', 6, { turns: 0 }],
    ['checking', 0, { turns: 1 }],
    ['judged', 0, { turns: 1 }],
    ['judged', 5, { turns: 1 }],
    ['writing', 0, { turns: 1, looks: 1 }],
    ['writing', 30, { turns: 1, looks: 1 }],
    ['checking', 0, { turns: 2, looks: 1 }],
    ['joining', 0, { turns: 2, looks: 2, confirms: 1 }]
  ]) {
    const job = piece('a', status, { looks: 0, ...more, since: Date.now() - since * MINUTE, expect: 10 * MINUTE });
    await page.show({ run: runOf('running', [job, piece('b', 'waiting')]) });
    seen.push(page.of('desks').querySelector('.meter')['aria-valuenow']);
  }
  assert.deepEqual(
    seen,
    seen.toSorted((one, other) => one - other)
  );
  assert.ok(seen[0] < seen[1] && seen[3] < seen[4] && seen.at(-1) < 100, seen.join(', '));
});

// Break caught: 48 of 535 screens had a small difference, and nobody could find them among the others.
test('a way that waits for what is mended elsewhere keeps what it had, and is not told as one that nobody played', async t => {
  const page = await openPage(t),
    way = { ...piece('w', 'playing'), kind: 'walk', names: ['01'], steps: ['01.mjs'], turns: 0, plays: 0 },
    screens = { '01: shop': { way: '01', name: '01: shop', status: 'different', old: 'o.png', new: 'n.png' } },
    show = async more => {
      await page.show({ run: runOf('running', [{ ...way, ...more }], { screens }), events: [] });
      return [page.of('bird').style.left, page.of('strips').querySelector('h3').textContent];
    };
  const [there, words] = await show({ status: 'queued', plays: 1 });
  assert.match(words, /排队等着对照$/);
  assert.deepEqual(await show({ status: 'waiting', plays: 1, behind: 'v' }), [
    there,
    words.replace('排队等着对照', '等别处改好再对照')
  ]);
  // One that was never played has nothing yet.
  assert.notEqual((await show({ status: 'waiting' }))[0], there);
});

test('screens with a small difference, and those that are meant so, can be looked through by themselves', async t => {
  const page = await openPage(t),
    screen = (way, status) => [`${way}: ${status}`, { way, after: status, status, old: 'o.png', new: 'n.png' }],
    walk = (name, marks) => ({
      kind: 'walk',
      id: `way-${name}`,
      names: [name],
      marks,
      status: 'done',
      lines: 0,
      turns: 0
    }),
    screens = Object.fromEntries([
      ...['same', 'close', 'explained'].map(status => screen('w', status)),
      screen('v', 'same')
    ]),
    run = runOf('finished', [piece('a', 'done'), walk('w', ['Shop', 'Buy']), walk('v', ['Map'])], {
      ...{ screens, report: 'report.html' }
    }),
    frames = () =>
      page
        .of('strips')
        .querySelectorAll('button')
        .map(one => [one.title, one.querySelector('.mark').textContent]),
    tabs = () =>
      page
        .of('tabs')
        .querySelectorAll('button')
        .map(one => one.textContent);
  await page.show({ run, events: [] });
  assert.deepEqual(tabs(), ['全部', '很小的不同 1', '有意不同 1', '代码写到哪了']);
  assert.deepEqual(frames(), [
    ['按下“same”以后', '✓'],
    ['按下“close”以后', '≈'],
    // What is meant to differ and what agrees looked the same here.
    ['按下“explained”以后', '≠'],
    ['按下“same”以后', '✓']
  ]);
  assert.match(page.of('strips').querySelector('h3').textContent, /^按 Shop → Buy/);
  assert.match(
    page.of('album-count').textContent,
    /标着 ≈ 的有很小的不同。标着 ≠ 的是有意和原作不同。每一排是一种玩法/
  );
  button(page.of('tabs'), '有意不同 1').onclick();
  assert.deepEqual(frames(), [['按下“explained”以后', '≠']]);
  // Whoever is told of them at the end gets there with one click.
  button(page.of('inbox'), '看看有很小不同的那 1 幅').onclick();
  assert.deepEqual(frames(), [['按下“close”以后', '≈']]);
});

test('whoever changed the game after it was compared is told of which day the pictures are', async t => {
  const page = await openPage(t),
    last = new Date(2026, 0, 2, 9, 3).getTime(),
    whole = { ...{ kind: 'walk', id: 'window-last', whole: true, names: ['640x960'], status: 'done' }, since: last },
    screens = { 'w: home': { way: 'w', after: '', status: 'same', old: 'o.png', new: 'n.png' } },
    says = async outdated => {
      const jobs = [piece('a', 'done'), { ...whole, lines: 0, turns: 0 }];
      await page.show({ run: runOf('finished', jobs, { screens, report: 'report.html', outdated }), events: [] });
      return page.of('album-old').hidden || page.of('album-old').textContent;
    };
  assert.equal(await says(), true);
  assert.equal(
    await says({ since: last + HOUR, version: 'abc' }),
    '你后来自己改过游戏。这里的图和数字，还是 1 月 2 日 09:03 全部对照时的样子。'
  );
  assert.equal(await says({ since: last - HOUR, version: 'abc' }), true, 'it was compared again since');
});

// Break caught: the edge between both pictures lay in their middle, across the only thing that had changed.
test('two pictures laid over each other show whole what differs, and long words are sent by one key', async t => {
  const page = await openPage(t, 'zh-CN', { answer: { plain: [], notes: [] } }),
    way = { kind: 'walk', names: ['w'], marks: ['Shop'], status: 'done', id: 'way-w', lines: 0, turns: 0 },
    one = (name, more) => [`w: ${name}`, { way: 'w', status: 'different', old: 'o.png', new: 'n.png', ...more }],
    screens = Object.fromEntries([
      one('home', { edge: 0.21 }),
      one('shop', { edge: 0.4, elsewhere: { old: 'o2.png', new: 'n2.png', view: '720x1560', edge: 0.7 } }),
      one('map', {})
    ]),
    viewer = page.of('viewer'),
    pair = viewer.querySelector('.pair');
  await page.show({ run: runOf('running', [way], { screens }), events: [] });
  page.of('strips').querySelector('button').onclick();
  const edges = [pair.dataset.at];
  for (const _ of [1, 2]) {
    viewer.querySelector('.on').onclick();
    edges.push(pair.dataset.at);
  }
  assert.deepEqual(edges, [0.21, 0.7, 0.5]);
  await pause(20);

  const talk = page.of('talk'),
    field = talk.elements.text,
    press = more => {
      let isKept = true;
      field.onkeydown({ key: 'Enter', preventDefault: () => (isKept = false), ...more });
      return isKept;
    };
  let sent = 0;
  talk.requestSubmit = () => sent++;
  // The same key ends a word that is put together from its sounds, and begins a line together with Shift.
  assert.deepEqual([{ isComposing: true }, { keyCode: 229 }, { shiftKey: true }, { key: 'a' }].map(press), [
    ...[true, true, true, true]
  ]);
  assert.deepEqual([press(), sent], [false, 1]);
  field.scrollHeight = 66;
  field.oninput();
  assert.equal(field.style.height, '68px');
});

test('one game or both are on the page, and one that is played goes on when the other comes', async t => {
  const from = ['Cocos Creator 3.8', 'Cocos Creator 3.8'],
    answer = { title: 'Boats', engine: '7.6.0', from, view: [640, 960], games: ['old', 'new'] },
    page = await openPage(t, 'zh-CN', { ...{ page: 'play.html', code: 'play.mjs' }, answer }),
    shown = () => page.of('games').children.map(one => one.id),
    frame = id =>
      page
        .of('games')
        .children.find(one => one.id === id)
        .querySelector('iframe');
  assert.deepEqual(shown(), ['new']);
  assert.equal(page.of('hint').hidden, true);
  const played = frame('new');
  assert.equal(played.src, '/play/new');
  page.goTo('#both');
  assert.deepEqual(shown(), ['old', 'new']);
  assert.equal(page.of('hint').hidden, false);
  assert.deepEqual([frame('new') === played, played.parentNode.taken], [true, 0], 'it was not opened anew');
  page.goTo('#old');
  assert.deepEqual(shown(), ['old']);
  assert.deepEqual(
    page.of('tabs').children.map(one => [one.textContent, one.ariaSelected]),
    [
      ['Cocos Creator 3.8 原作', 'true'],
      ['白鹭 7.6.0 新作', 'false'],
      ['并排', 'false']
    ]
  );
});

/* `--show`, and a window that goes away */

const SHOWN = { schemaVersion: 1, ...runOf('finished', [piece('a', 'done')]), options: { language: 'en', out: 'x' } };
/** Starts `auto --show`, in a terminal or for another program, and gives the address that it tells. */
async function showRun(t, dir, { isTerminal = false } = {}) {
  const node = isTerminal ? ['--import', 'data:text/javascript,process.stderr.isTTY = true'] : [],
    command = [...node, BIN, 'auto', '--show', '--no-open', '--run', dir],
    child = spawn(process.execPath, command, { stdio: 'pipe' }),
    ended = once(child, 'exit');
  t.after(() => child.kill('SIGKILL'));
  let told = '';
  child.stderr.setEncoding('utf8').on('data', part => (told += part));
  for (let turn = 0; turn < 200 && !/Ctrl\+C|Its page is/.test(told); turn++) await pause(50);
  return { child, ended, told: () => told, url: /http:\S+/.exec(told)?.[0] };
}

test('--show changes nothing, says so, and ends on the page', async t => {
  const run = { ...SHOWN, status: 'needs you', jobs: [piece('a', 'aside', { why: 'x' })] },
    dir = folder(t, { 'run.json': run }),
    { ended, told, url } = await showRun(t, dir),
    { act } = await visit(url);
  assert.match(told(), /only shows it.*without --show/);
  // The same command may go on with it in the meantime.
  assert.equal(fs.existsSync(path.join(dir, 'running.json')), false);
  assert.equal((await act('again', { job: 'a' })).status, 400);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'run.json'), 'utf8')).jobs[0].status, 'aside');
  assert.equal((await act('leave')).status, 200);
  await ended;
});

test('--show of a finished migration says once more where everything is', async t => {
  const dir = folder(t, { 'run.json': { ...SHOWN, report: 'report.html' } }),
    { ended, told, url } = await showRun(t, dir, { isTerminal: true }),
    { act } = await visit(url);
  // The terminal in which it was made is long closed.
  assert.match(told(), /report\.html[^]*egret\/wing[^]*--note[^]*This only shows it\./);
  assert.equal((await act('leave')).status, 200);
  await ended;
});

test('--show of a migration that runs names the page that it has', async t => {
  const dir = folder(t, {
      'run.json': { ...SHOWN, status: 'running' },
      'page.json': { url: 'http://127.0.0.1:1/?key=k' }
    }),
    code = `const { openState } = await import(${JSON.stringify(new URL('state.mjs', AUTO).href)});
      openState(${JSON.stringify(dir)}); console.log('open'); setInterval(() => {}, 1000);`,
    holder = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => holder.kill('SIGKILL'));
  await once(holder.stdout, 'data');
  const { ended, url } = await showRun(t, dir);
  assert.equal(url, 'http://127.0.0.1:1/?key=k');
  await ended;
});

test('a terminal whose window goes away takes the command with it', { skip: !posix }, async t => {
  const { child, ended } = await showRun(t, folder(t, { 'run.json': SHOWN }));
  child.stdout.destroy();
  child.stderr.destroy();
  child.kill('SIGHUP');
  assert.deepEqual(await ended, [0, null]);
});

test('words that nobody can read any more end no command', { skip: !posix }, async t => {
  for (const name of ['stdout', 'stderr']) {
    const code = `const { onEnds } = await import(${JSON.stringify(new URL('command.mjs', AUTO).href)});
        onEnds(() => { process.${name}.write('stopped'); setTimeout(() => process.exit(7), 200); });
        console.log('ready'); setInterval(() => {}, 1000);`,
      child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: 'pipe' }),
      ended = once(child, 'exit');
    t.after(() => child.kill('SIGKILL'));
    await once(child.stdout, 'data');
    child[name].destroy();
    child.kill('SIGHUP');
    assert.deepEqual(await ended, [7, null], name);
  }
});

test('a window that closes and says so twice does not cut short what is put in order', { skip: !posix }, async t => {
  const heard = async signal => {
    const code = `const { onEnds } = await import(${JSON.stringify(new URL('command.mjs', AUTO).href)});
        let times = 0;
        onEnds(() => { times++; setTimeout(() => process.exit(times), 400); });
        console.log('ready'); setInterval(() => {}, 1000);`,
      child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'ignore'] }),
      ended = once(child, 'exit');
    t.after(() => child.kill('SIGKILL'));
    await once(child.stdout, 'data');
    child.kill(signal);
    await pause(100);
    child.kill(signal);
    return (await ended)[0];
  };
  assert.deepEqual(await Promise.all(['SIGHUP', 'SIGINT'].map(heard)), [1, 2]);
});

/* Egret Wing and `guard` */

/** A Wing that writes into the manifest of a project what the real one does. `hang` is what it never answers. */
const WING = `import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const home = process.env.EGRET_WING_HOME,
  port = Number(process.argv.find(one => one.startsWith('--port=')).slice(7));
fs.writeFileSync(path.join(home, 'pid'), String(process.pid));
let folder;
// One empty page, index.html.
const name = Buffer.from('index.html'), ZIP = Buffer.alloc(30 + 10 + 46 + 10 + 22);
ZIP.writeUInt32LE(0x04034b50, 0); ZIP.writeUInt16LE(10, 26); name.copy(ZIP, 30);
ZIP.writeUInt32LE(0x02014b50, 40); ZIP.writeUInt16LE(10, 68); name.copy(ZIP, 86);
ZIP.writeUInt32LE(0x06054b50, 96); ZIP.writeUInt16LE(1, 104); ZIP.writeUInt16LE(1, 106);
ZIP.writeUInt32LE(56, 108); ZIP.writeUInt32LE(40, 112);
http.createServer(async (request, response) => {
  let body = '';
  for await (const part of request) body += part;
  if (request.url.endsWith('/quit')) process.exit(0);
  if (request.url.endsWith('/source.zip')) {
    fs.appendFileSync(path.join(home, 'exports'), folder + '\\n');
    if (process.env.WING_HANGS) return;
    return response.end(ZIP);
  }
  const { folderPath, engine } = body ? JSON.parse(body) : {};
  folder = folderPath ?? folder;
  if (engine) {
    const file = path.join(folder, 'wing.project.json');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file)), engine, updatedAt: 'now' }));
    fs.writeFileSync(path.join(folder, 'tsconfig.json'), '{ "compilerOptions": {} }');
  }
  response.end(JSON.stringify({ state: 'ready', engine: { choice: engine } }));
}).listen(port, '127.0.0.1');
`;
/** A Playwright whose browser starts, and which writes down how it is asked for a window before it gives up. */
const PLAYWRIGHT = `import fs from 'node:fs';
export const chromium = { launch: async () => ({
  version: () => '1', close: async () => {}, on() {}, contexts: () => [],
  async newContext(options) {
    fs.writeFileSync(new URL('window.json', import.meta.url), JSON.stringify(options));
    throw new Error('No window here.');
  }
}) };
`;
const MANIFEST = '{ "id": "game",\n  "engineVersion": "7.6.0" }';

function guarded(t) {
  const dir = folder(t, {
      ...{ 'wing.mjs': WING, 'playwright.mjs': PLAYWRIGHT, 'engine.mjs': '', 'esbuild.js': '' },
      ...{ 'ts/package.json': { name: 'typescript', version: '5.9.3' }, 'ts/typescript.js': '' },
      ...{
        'game/wing.project.json': MANIFEST,
        'game/tsconfig.json': '{}',
        'game/design/steps/01.mjs': 'export default async game => game.step(1);\n'
      },
      'tmp/keep': ''
    }),
    at = name => path.join(dir, name),
    git = (...args) => execFileSync('git', args, { cwd: at('game'), encoding: 'utf8' });
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.name=x', '-c', 'user.email=x@localhost', 'commit', '-qm', 'Begin');
  return {
    ...{ at, git },
    options: {
      ...{ project: at('game'), wing: at('wing.mjs'), playwright: at('playwright.mjs'), engine: at('engine.mjs') },
      ...{ esbuild: at('esbuild.js'), typescript: at('ts/typescript.js') }
    },
    /** That nothing of the check is left, and the project is as it was. */
    isClean() {
      assert.equal(fs.readFileSync(at('game/wing.project.json'), 'utf8'), MANIFEST);
      assert.equal(git('status', '--porcelain'), '');
      assert.equal(git('worktree', 'list').trim().split('\n').length, 1);
    }
  };
}

test('a Wing that is gone says so', { skip: !posix }, async t => {
  const dir = folder(t, { 'wing.mjs': WING }),
    wing = await startWing({ bin: path.join(dir, 'wing.mjs'), home: path.join(dir, 'home') });
  t.after(() => wing.stop());
  assert.equal(wing.ended, false);
  await fetch(`http://127.0.0.1:${wing.port}/quit`).catch(() => {});
  for (let turn = 0; turn < 100 && !wing.ended; turn++) await pause(20);
  assert.equal(wing.ended, true);
});

test('a list of engines that did not arrive is asked for again', { skip: !posix }, async t => {
  // As Wing does it: it answers all the same, says why it has no list, and then knows of no release.
  const once = `let isFirst = true;
http.createServer(async (request, response) => {
  if (request.url.includes('/engines?')) return response.end(JSON.stringify({ list: { error: process.env.WING_LACKS } }));
  if (request.url.endsWith('/engine') && isFirst) {
    isFirst = false;
    response.statusCode = 404;
    return response.end(JSON.stringify({ code: 'ENGINE_UNKNOWN', error: 'It is not on the list.' }));
  }`,
    dir = folder(t, {
      'wing.mjs': WING.replace('http.createServer(async (request, response) => {', once),
      'game/wing.project.json': '{ "id": "boats" }'
    }),
    open = async why => {
      process.env.WING_LACKS = why;
      const wing = await startWing({ bin: path.join(dir, 'wing.mjs'), home: path.join(dir, 'home') });
      t.after(() => wing.stop());
      return wing.open(path.join(dir, 'game'), '7.6.0');
    };
  t.after(() => delete process.env.WING_LACKS);
  assert.equal(await open('npm: offline'), 'boats');
  await assert.rejects(open(''), { code: 'AUTO_WING', message: 'It is not on the list.' });
});

test('a Wing that does not come up is not left running', async t => {
  const dir = folder(t, {
      'wing.mjs': `import fs from 'node:fs'; fs.writeFileSync('pid', String(process.pid)); setInterval(() => {}, 1000);`
    }),
    home = path.join(dir, 'home'),
    stopping = new AbortController(),
    begun = startWing({ bin: path.join(dir, 'wing.mjs'), home, signal: stopping.signal });
  begun.catch(() => {});
  let pid;
  for (let turn = 0; turn < 200 && !pid; turn++) {
    await pause(20);
    pid = fs.existsSync(path.join(home, 'pid')) && Number(fs.readFileSync(path.join(home, 'pid'), 'utf8'));
  }
  t.after(() => {
    try {
      process.kill(pid);
    } catch {
      // It is gone, as it should be.
    }
  });
  stopping.abort(new Error('stopped'));
  await assert.rejects(begun, /stopped/);
  const isThere = () => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  for (let turn = 0; turn < 100 && isThere(); turn++) await pause(20);
  assert.equal(isThere(), false);
});

test('guard looks at its options before it plays anything', async t => {
  const { at, options } = guarded(t);
  for (const [name, value] of Object.entries({ density: '9', seconds: 'abc', backend: 'canvas', view: 'large' }))
    await assert.rejects(runGuard({ ...options, [name]: value }), { code: 'MIGRATE_ARGUMENTS' }, name);
  fs.mkdirSync(at('report'));
  const told = [];
  await assert.rejects(guardProject({ ...options, out: at('report') }, { tell: line => told.push(line) }), {
    code: 'REVIEW_OUTPUT'
  });
  assert.deepEqual(told, []);
});

test('guard leaves the project as it was, and names its report', async t => {
  const { at, options, isClean } = guarded(t),
    told = [],
    before = process.env.EGRET_MIGRATE_HOME;
  process.env.EGRET_MIGRATE_HOME = at('home');
  t.after(() =>
    before === undefined ? delete process.env.EGRET_MIGRATE_HOME : (process.env.EGRET_MIGRATE_HOME = before)
  );
  await guardProject({ ...options, density: 2 }, { tell: line => told.push(line) }).catch(() => {});
  assert.equal(fs.readFileSync(at('home/wing/exports'), 'utf8').trim().split('\n').length, 2, told.join('\n'));
  assert.match(told[0], /^The report goes to .*egret-guard-\d+$/);
  isClean();
  // Whoever changes the project while both games play keeps what they changed. And the browser takes no text for a
  // number.
  const changed = `${MANIFEST}\n`,
    write = `fs.writeFileSync(${JSON.stringify(at('game/wing.project.json'))}, ${JSON.stringify(changed)});`;
  put(at('.'), { 'changes.mjs': PLAYWRIGHT.replace('throw', `${write} throw`) });
  await runGuard({ ...options, playwright: at('changes.mjs'), density: '2' }).catch(() => {});
  assert.equal(JSON.parse(fs.readFileSync(at('window.json'), 'utf8')).deviceScaleFactor, 2);
  assert.equal(fs.readFileSync(at('game/wing.project.json'), 'utf8'), changed);
});

test('guard that is stopped halfway leaves nothing behind', { skip: !posix }, async t => {
  const { at, options, isClean } = guarded(t),
    code = `const { runGuard } = await import(${JSON.stringify(new URL('command.mjs', AUTO).href)});
      await runGuard(${JSON.stringify({ ...options, density: '2' })});`,
    child = spawn(process.execPath, ['--input-type=module', '-e', code], {
      env: { ...process.env, EGRET_MIGRATE_HOME: at('home'), TMPDIR: at('tmp'), WING_HANGS: '1' },
      stdio: 'ignore'
    }),
    ended = once(child, 'exit');
  t.after(() => child.kill('SIGKILL'));
  for (let turn = 0; turn < 400 && !fs.existsSync(at('home/wing/exports')); turn++) await pause(50);
  child.kill('SIGINT');
  assert.deepEqual(await ended, [130, null]);
  isClean();
  assert.deepEqual(
    fs.readdirSync(at('tmp')).filter(one => /egret/.test(one)),
    []
  );
  const pid = Number(fs.readFileSync(at('home/wing/pid'), 'utf8'));
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
});
