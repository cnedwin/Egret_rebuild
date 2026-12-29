// SPDX-License-Identifier: Apache-2.0
// The browser half of the game kit, driven by stand-in event targets: keys,
// mouse buttons, gamepads, focus loss, touch sticks and buttons, and storage.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createInputActions, createSaveStore } from '@egret/engine/kit';
import {
  bindBrowserInputActions,
  browserSaveStorage,
  createTouchButton,
  createTouchStick
} from '@egret/engine/web/kit';

class Target {
  listeners = new Map();
  addEventListener(type, handler) {
    (this.listeners.get(type) ?? this.listeners.set(type, new Set()).get(type)).add(handler);
  }
  removeEventListener(type, handler) {
    this.listeners.get(type)?.delete(handler);
  }
  fire(type, fields = {}) {
    const event = {
      type,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      ...fields
    };
    for (const handler of [...(this.listeners.get(type) ?? [])]) handler(event);
    return event;
  }
  get count() {
    let n = 0;
    for (const set of this.listeners.values()) n += set.size;
    return n;
  }
}

function element() {
  const node = new Target();
  Object.assign(node, {
    children: [],
    style: {},
    dataset: {},
    hidden: false,
    ownerDocument: {
      createElement: () => {
        const child = element();
        return child;
      }
    },
    appendChild(child) {
      this.children.push(child);
      child.parent = this;
    },
    remove() {
      this.removed = true;
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }),
    setPointerCapture() {}
  });
  return node;
}

const MAP = {
  jump: { bindings: ['Key:Space', 'Pad:a', 'Touch:jump'] },
  fire: { bindings: ['Mouse:0'] },
  move: {
    kind: 'vector',
    up: ['Key:KeyW'],
    down: ['Key:KeyS'],
    left: ['Key:KeyA'],
    right: ['Key:KeyD'],
    sticks: ['Pad:leftStick', 'Touch:stick']
  }
};

test('GB01 keys and mouse buttons drive actions; bound keys do not scroll the page; typing is left alone', () => {
  const saved = { window: globalThis.window, document: globalThis.document };
  const win = new Target();
  globalThis.addEventListener = win.addEventListener.bind(win);
  globalThis.removeEventListener = win.removeEventListener.bind(win);
  try {
    const keys = new Target(),
      canvas = new Target();
    const actions = createInputActions(MAP);
    const binding = bindBrowserInputActions(actions, { keyTarget: keys, pointerTarget: canvas, gamepads: false });
    const space = keys.fire('keydown', { code: 'Space', target: {} });
    assert.equal(actions.pressed('jump'), true);
    assert.equal(space.defaultPrevented, true);
    const free = keys.fire('keydown', { code: 'KeyZ', target: {} });
    assert.equal(free.defaultPrevented, false, 'an unbound key is passed on');
    keys.fire('keyup', { code: 'Space' });
    assert.equal(actions.pressed('jump'), false);
    keys.fire('keydown', { code: 'Space', target: { tagName: 'INPUT' } });
    assert.equal(actions.pressed('jump'), false, 'typing in a field is not a jump');
    canvas.fire('pointerdown', { button: 0, pointerType: 'mouse' });
    assert.equal(actions.pressed('fire'), true);
    win.fire('pointerup', { button: 0, pointerType: 'mouse' });
    assert.equal(actions.pressed('fire'), false);
    keys.fire('keydown', { code: 'KeyD', target: {} });
    win.fire('blur');
    assert.deepEqual(actions.vector('move'), { x: 0, y: 0 }, 'losing focus lets every key go');
    binding.dispose();
    assert.equal(keys.count + canvas.count, 0);
  } finally {
    delete globalThis.addEventListener;
    delete globalThis.removeEventListener;
    Object.assign(globalThis, saved);
  }
});

test('chorded mouse buttons keep independent action edges inside and outside the bound target', t => {
  const win = new Target(),
    canvas = new Target();
  for (const key of ['addEventListener', 'removeEventListener']) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: win[key].bind(win) });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  const actions = createInputActions({
    attack: { bindings: ['Mouse:0'] },
    guard: { bindings: ['Mouse:2'] },
    aim: { bindings: ['Mouse:1'] }
  });
  const binding = bindBrowserInputActions(actions, { keyTarget: win, pointerTarget: canvas, gamepads: false });
  const edges = [];
  actions.subscribe((name, held) => edges.push([name, held]));
  const pointer = (type, button, buttons, inside = true, pointerType = 'mouse') => {
    if (inside) canvas.fire(type, { button, buttons, pointerType });
    win.fire(type, { button, buttons, pointerType });
  };
  pointer('pointerdown', 0, 1);
  actions.endFrame();
  pointer('pointermove', 2, 3);
  assert.ok(actions.justPressed('guard') && actions.pressed('attack'));
  actions.endFrame();
  pointer('pointermove', -1, 3);
  assert.equal(actions.lastPressed, undefined);
  pointer('pointermove', 0, 2, false);
  assert.ok(actions.justReleased('attack') && actions.pressed('guard'));
  pointer('pointermove', 1, 6);
  assert.ok(actions.justPressed('aim'));
  pointer('pointermove', 2, 4);
  pointer('pointerup', 1, 0, false);
  assert.deepEqual(edges, [
    ['attack', true],
    ['guard', true],
    ['attack', false],
    ['aim', true],
    ['guard', false],
    ['aim', false]
  ]);

  pointer('pointerdown', 0, 1, false);
  pointer('pointermove', -1, 1);
  pointer('pointermove', 2, 3, false);
  pointer('pointermove', 0, 1, true, 'touch');
  assert.equal(edges.length, 6, 'hover, touch and presses outside the target do not start actions');
  binding.dispose();
  assert.equal(win.count + canvas.count, 0);
});

test('GB02 gamepads are read on poll, by standard name and by number, and let go when released', () => {
  const pads = [{ connected: true, mapping: 'standard', buttons: [{ pressed: true, value: 1 }], axes: [0.8, 0, 0, 0] }];
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
  try {
    const actions = createInputActions({ ...MAP, zero: { bindings: ['Pad:0'] } });
    const binding = bindBrowserInputActions(actions, { keyTarget: new Target() });
    binding.poll();
    assert.equal(actions.pressed('jump'), true);
    assert.equal(actions.pressed('zero'), true);
    assert.ok(actions.vector('move').x > 0.7);
    pads[0] = { connected: true, mapping: 'standard', buttons: [{ pressed: false, value: 0 }], axes: [0.05, 0, 0, 0] };
    binding.poll();
    assert.equal(actions.pressed('jump'), false);
    assert.deepEqual(actions.vector('move'), { x: 0, y: 0 });
    binding.dispose();
  } finally {
    if (nav) Object.defineProperty(globalThis, 'navigator', nav);
  }
});

test('GB03 a touch stick appears under the finger in its zone and follows it', () => {
  const area = element();
  const actions = createInputActions(MAP);
  const stick = createTouchStick(area, actions, { radius: 50 });
  const [base] = stick.elements;
  assert.equal(base.hidden, true);
  area.fire('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 600, clientY: 200 });
  assert.equal(base.hidden, true, 'the right half is not the stick zone');
  area.fire('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 100, clientY: 300 });
  assert.equal(base.hidden, false);
  area.fire('pointermove', { pointerId: 2, clientX: 200, clientY: 300 });
  const v = actions.vector('move');
  assert.ok(v.x > 0.99 && Math.abs(v.y) < 1e-9, 'pushed past the radius is full tilt');
  area.fire('pointerup', { pointerId: 2 });
  assert.equal(base.hidden, true);
  assert.deepEqual(actions.vector('move'), { x: 0, y: 0 });
  stick.dispose();
  assert.equal(area.count, 0);
  assert.equal(base.removed, true);
});

test('GB04 a touch button holds its binding while any finger is on it', () => {
  const button = element();
  const actions = createInputActions(MAP);
  const control = createTouchButton(button, actions, 'Touch:jump');
  button.fire('pointerdown', { pointerId: 1 });
  button.fire('pointerdown', { pointerId: 2 });
  assert.equal(actions.pressed('jump'), true);
  assert.equal('pressed' in button.dataset, true);
  button.fire('pointerup', { pointerId: 1 });
  assert.equal(actions.pressed('jump'), true);
  button.fire('pointercancel', { pointerId: 2 });
  assert.equal(actions.pressed('jump'), false);
  control.dispose();
  assert.equal(button.count, 0);
});

test('GB05 browser storage falls back to memory where the page has none', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    get() {
      throw new Error('SecurityError');
    },
    configurable: true
  });
  try {
    const storage = browserSaveStorage();
    assert.equal(storage.persistent, false);
    storage.setItem('a', '1');
    assert.equal(storage.getItem('a'), '1');
    storage.removeItem('a');
    assert.equal(storage.getItem('a'), null);
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
    else delete globalThis.localStorage;
  }
});

test('GB07 with skipPrevented a key a focused control already took presses no action; without it, it does', () => {
  const win = new Target();
  globalThis.addEventListener = win.addEventListener.bind(win);
  globalThis.removeEventListener = win.removeEventListener.bind(win);
  try {
    // The keyboard input of the canvas prevents a key a focused button took before the event reaches the window.
    const taken = fields => ({ ...fields, target: {}, defaultPrevented: true });
    const skipping = createInputActions(MAP),
      plain = createInputActions(MAP);
    const keys = new Target();
    const a = bindBrowserInputActions(skipping, { keyTarget: keys, gamepads: false, skipPrevented: true });
    const b = bindBrowserInputActions(plain, { keyTarget: keys, gamepads: false });
    keys.fire('keydown', taken({ code: 'Space' }));
    assert.equal(skipping.pressed('jump'), false, 'the focused button had Space');
    assert.equal(plain.pressed('jump'), true, 'off by default');
    keys.fire('keyup', { code: 'Space' });
    keys.fire('keydown', { code: 'Space', target: {} });
    assert.equal(skipping.pressed('jump'), true, 'a key nothing took still presses');
    a.dispose();
    b.dispose();
    assert.throws(
      () => bindBrowserInputActions(skipping, { keyTarget: keys, skipPrevented: 'yes' }),
      error => error.code === 'INPUT_ACTIONS_INVALID'
    );
  } finally {
    delete globalThis.addEventListener;
    delete globalThis.removeEventListener;
  }
});

// Like GB05, replace the page port only during synchronous calls and never touch the machine's saves.
function withStorage(port, check) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: port, configurable: true });
  try {
    check();
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
}

test('browser saves read and migrate at quota, report failed writes, and retry without losing the original', () => {
  const original = ' { "version":1, "data":{"level":8,"name":"阿雪"} } ';
  const entries = new Map([
    ['run', original],
    ['__egret_probe__', 'player data']
  ]);
  const quota = new DOMException('test storage full', 'QuotaExceededError');
  let full = true;
  const writes = [];
  withStorage(
    {
      getItem: key => entries.get(key) ?? null,
      setItem(key, value) {
        writes.push(key);
        if (full) throw quota;
        entries.set(key, value);
      },
      removeItem: key => entries.delete(key)
    },
    () => {
      const problems = [];
      const open = storage =>
        createSaveStore({
          key: 'run',
          version: 2,
          storage,
          defaults: () => ({ stage: 0 }),
          migrations: { 1: old => ({ stage: old.level, name: old.name }) },
          onProblem: p => problems.push(p)
        });
      const storage = browserSaveStorage();
      assert.equal(storage.getItem('run'), original);
      assert.equal(storage.persistent, true, 'backed by localStorage even when full');
      assert.deepEqual(writes, [], 'opening storage never writes a probe');
      const run = open(storage);
      assert.equal(run.loadedVersion, 1);
      assert.deepEqual(run.data, { stage: 8, name: '阿雪' });
      assert.equal(problems.length, 1);
      assert.equal(problems[0].kind, 'write-failed');
      assert.equal(problems[0].cause, quota);
      assert.equal(run.save(), false);
      assert.throws(
        () => storage.setItem('run', 'bad'),
        error => error === quota
      );
      assert.equal(entries.get('run'), original);
      assert.equal(open(browserSaveStorage()).data.stage, 8);
      assert.equal(entries.get('run'), original);
      full = false;
      assert.equal(run.save(), true);
      const migrated = entries.get('run');
      assert.equal(open(browserSaveStorage()).loadedVersion, 2);
      assert.equal(entries.get('__egret_probe__'), 'player data');
      full = true;
      assert.equal(
        run.update(data => {
          data.stage++;
        }),
        false
      );
      assert.equal(problems.at(-1).cause, quota);
      assert.equal(entries.get('run'), migrated);
      assert.equal(open(browserSaveStorage()).data.stage, 8);
      full = false;
      assert.equal(run.save(), true);
      assert.equal(open(browserSaveStorage()).data.stage, 9);
      storage.removeItem('run');
      assert.deepEqual([...entries], [['__egret_probe__', 'player data']]);
    }
  );
});

test('a transient read failure on the save key cannot turn defaults into a replacement save', () => {
  const denied = new DOMException('key temporarily unavailable', 'SecurityError');
  const original = ' { "version": 1, "data": { "best": 5000 } } ';
  for (const guard of [false, true]) {
    const entries = new Map([['run', original]]);
    let blocked = true;
    withStorage(
      {
        getItem(key) {
          if (blocked && key !== '__egret_probe__') throw denied;
          return entries.get(key) ?? null;
        },
        setItem: (key, value) => entries.set(key, value),
        removeItem: key => entries.delete(key)
      },
      () => {
        const problems = [];
        const open = key =>
          createSaveStore({
            key,
            guard,
            version: 1,
            defaults: () => ({ best: 0 }),
            storage: browserSaveStorage(),
            onProblem: problem => problems.push(problem)
          });
        const run = open('run');
        const blank = open('new');
        assert.equal(problems[0].kind, 'unreadable');
        assert.equal(run.save(), false);
        assert.equal(problems.at(-1).cause, denied);
        blocked = false;
        assert.equal(
          run.update(data => {
            data.best = 1;
          }),
          false
        );
        assert.equal(problems.at(-1).cause.code, 'SAVE_STORE_CONFLICT');
        assert.equal(run.save(), false);
        assert.deepEqual([...entries], [['run', original]]);
        assert.equal(open('run').data.best, 5000);
        assert.equal(blank.save({ best: 1 }), true);
        assert.equal(open('new').data.best, 1);
      }
    );
  }
});

test('a failed first recovery write does not let a retry clobber a newly available save', () => {
  const original = '{"version":1,"data":{"stage":99}}';
  const problems = [];
  let blocked = true,
    full = true,
    slot = null;
  const storage = {
    getItem() {
      if (blocked) throw new DOMException('temporarily blocked', 'SecurityError');
      return slot;
    },
    setItem(key, value) {
      if (full) throw new DOMException('full', 'QuotaExceededError');
      slot = value;
    },
    removeItem() {
      slot = null;
    }
  };
  const open = () =>
    createSaveStore({
      key: 'recovery',
      storage,
      version: 1,
      defaults: () => ({ stage: 0 }),
      onProblem: p => problems.push(p)
    });
  const game = open();
  assert.equal(problems[0].kind, 'unreadable');
  blocked = false;
  assert.equal(game.save(), false);
  assert.equal(problems.at(-1).cause.name, 'QuotaExceededError');
  full = false;
  slot = original;
  assert.equal(game.save(), false);
  assert.equal(problems.at(-1).cause.code, 'SAVE_STORE_CONFLICT');
  assert.equal(slot, original);
  assert.equal(open().data.stage, 99);
});

test('denied browser reads use isolated memory without writing to the inaccessible store', () => {
  const denied = new DOMException('test read blocked', 'SecurityError');
  const writes = [];
  withStorage(
    {
      getItem() {
        throw denied;
      },
      setItem: key => writes.push(key),
      removeItem: key => writes.push(key)
    },
    () => {
      const storage = browserSaveStorage();
      assert.equal(storage.persistent, false);
      storage.setItem('run', 'temporary');
      assert.equal(storage.getItem('run'), 'temporary');
      assert.equal(browserSaveStorage().getItem('run'), null);
      storage.removeItem('run');
      assert.deepEqual(writes, []);
    }
  );
});

// A full origin can still accept a shorter replacement. Never use the primary slot to make room
// for a migration until its unread original has somewhere safe to go.
function withFullSave({ guard = true, backup = false, unread, valid = false }, check) {
  const original = ' ' + JSON.stringify({ version: 1, data: { score: 77, history: Array(64).fill(4) } }) + ' ';
  const entries = new Map([['run', valid ? '{"version":2,"data":{"score":12}}' : original]]);
  if (backup) entries.set('run.bak', '{"version":1,"data":{"score":0}}');
  if (unread !== undefined) entries.set('run.unread', unread === true ? original : unread);
  const quota = new DOMException('full', 'QuotaExceededError');
  const denied = new DOMException('read only', 'SecurityError');
  const problems = [],
    writes = [];
  const policy = { full: true, readOnly: false, refuseMain: false };
  withStorage(
    {
      getItem: key => entries.get(key) ?? null,
      setItem(key, value) {
        writes.push(key);
        if (policy.readOnly || (policy.refuseMain && key === 'run')) throw denied;
        if (policy.full && value.length > (entries.get(key)?.length ?? 0)) throw quota;
        entries.set(key, value);
      },
      removeItem(key) {
        if (policy.readOnly) throw denied;
        entries.delete(key);
      }
    },
    () => {
      const open = () =>
        createSaveStore({
          key: 'run',
          version: 2,
          guard,
          storage: browserSaveStorage(),
          defaults: () => ({ score: 0 }),
          migrations: {
            1: data => {
              if (data.history) throw new Error('History needs a newer migration');
              return { score: data.score };
            }
          },
          onProblem: problem => problems.push(problem)
        });
      check({ open, entries, original, policy, quota, denied, writes, problems });
    }
  );
}

test('quota cannot turn automatic migration of an older backup into loss of the primary save', () => {
  withFullSave({ backup: true }, ({ open, entries, original, policy, quota, writes, problems }) => {
    const before = [...entries];
    const store = open();
    assert.deepEqual([...entries], before);
    assert.deepEqual(writes, ['run.unread']);
    assert.deepEqual(
      problems.map(p => p.kind),
      ['migration-failed', 'write-failed']
    );
    assert.equal(problems.at(-1).cause, quota);
    assert.equal(store.loadedVersion, 1);
    assert.deepEqual(store.data, { score: 0 });
    assert.equal(
      store.update(data => {
        data.score++;
      }),
      false
    );
    assert.equal(store.data.score, 1, 'retry the accepted change without paying twice');
    assert.equal(problems.at(-1).cause, quota);
    assert.deepEqual([...entries], before);
    policy.full = false;
    assert.equal(store.save(), true);
    assert.equal(entries.get('run.unread'), original);
    assert.equal(entries.get('run.bak'), before[1][1]);
    assert.deepEqual(writes.slice(-2), ['run.unread', 'run']);
    assert.equal(open().data.score, 1);
  });
});

test('a failed aside copy protects the original and detects conflicts even without guard', () => {
  for (const guard of [false, true]) {
    withFullSave({ guard, unread: 'prior' }, ({ open, entries, policy, problems }) => {
      const before = [...entries],
        store = open();
      assert.equal(store.save(), false);
      assert.equal(store.import('{"version":2,"data":{"score":3}}'), false);
      assert.equal(store.reset(), false);
      assert.deepEqual([...entries], before);
      policy.full = false;
      const newer = '{"version":2,"data":{"score":99}}';
      entries.set('run', newer);
      assert.equal(store.save(), false);
      assert.equal(problems.at(-1).cause.code, 'SAVE_STORE_CONFLICT');
      assert.equal(entries.get('run'), newer);
      assert.equal(entries.get('run.unread'), 'prior');
      assert.equal(open().data.score, 99);
    });
  }
});

test('an identical aside copy needs no extra write and a failed remove keeps recovery active', () => {
  withFullSave({ unread: true, backup: true }, ({ open, entries, original, writes }) => {
    open();
    assert.deepEqual(writes, ['run']);
    assert.equal(entries.get('run.unread'), original);
    assert.equal(JSON.parse(entries.get('run')).version, 2);
  });
  withFullSave({ unread: 'prior', backup: true }, ({ open, entries, policy, denied, problems }) => {
    policy.readOnly = true;
    const before = [...entries],
      store = open();
    assert.equal(problems.at(-1).cause, denied);
    store.remove();
    assert.equal(problems.at(-1).cause, denied);
    policy.readOnly = false;
    assert.equal(store.save(), false);
    assert.deepEqual([...entries], before);
    store.remove();
    assert.deepEqual([...entries], [['run.unread', 'prior']]);
    policy.full = false;
    assert.equal(store.save({ score: 2 }), true);
    assert.equal(open().data.score, 2);
  });
});

test('failed primary write after recovery still checks the original on the next retry', () => {
  withFullSave({ guard: false }, ({ open, entries, original, policy, denied, problems }) => {
    const store = open();
    policy.full = false;
    policy.refuseMain = true;
    assert.equal(store.save({ score: 5 }), false);
    assert.equal(problems.at(-1).cause, denied);
    assert.equal(entries.get('run'), original);
    assert.equal(entries.get('run.unread'), original);
    policy.refuseMain = false;
    const newer = '{"version":2,"data":{"score":99}}';
    entries.set('run', newer);
    assert.equal(store.save(), false);
    assert.equal(problems.at(-1).cause.code, 'SAVE_STORE_CONFLICT');
    assert.equal(entries.get('run'), newer);
  });
});

test('a guarded write protects unread text first encountered after opening', () => {
  withFullSave({ valid: true }, ({ open, entries, original, policy, quota, problems }) => {
    const store = open();
    entries.set('run', original);
    assert.equal(store.save({ score: 13 }), false);
    assert.equal(problems.at(-1).cause, quota);
    assert.equal(entries.get('run'), original);
    policy.full = false;
    assert.equal(store.save(), true);
    assert.equal(entries.get('run.unread'), original);
    assert.equal(open().data.score, 13);
  });
});

// The same quota rule applies to a good guarded save. Its smaller replacement must not bypass the backup.
test('guard preserves a readable original before writing a smaller automatic migration', () => {
  for (const guard of [true, false]) {
    const original = JSON.stringify({ version: 1, data: { score: 12, extras: 'x'.repeat(128) } });
    const entries = new Map([['run', original]]);
    const quota = new DOMException('full', 'QuotaExceededError'),
      problems = [];
    let full = true;
    const store = createSaveStore({
      key: 'run',
      guard,
      version: 2,
      defaults: () => ({ score: 0 }),
      migrations: { 1: data => ({ score: data.score }) },
      onProblem: problem => problems.push(problem),
      storage: {
        getItem: key => entries.get(key) ?? null,
        setItem(key, value) {
          if (full && value.length > (entries.get(key)?.length ?? 0)) throw quota;
          entries.set(key, value);
        },
        removeItem: key => entries.delete(key)
      }
    });
    assert.equal(store.data.score, 12);
    if (guard) {
      assert.equal(entries.get('run'), original);
      assert.equal(problems.at(-1).cause, quota);
      assert.equal(
        store.update(data => {
          data.score++;
        }),
        false
      );
      assert.equal(store.data.score, 13);
      assert.equal(entries.get('run'), original);
      full = false;
      assert.equal(store.save(), true);
      assert.equal(entries.get('run.bak'), original);
      assert.equal(JSON.parse(entries.get('run')).data.score, 13);
    } else {
      assert.equal(problems.length, 0);
      assert.equal(entries.has('run.bak'), false);
      assert.equal(JSON.parse(entries.get('run')).data.score, 12);
    }
    assert.equal(JSON.parse(entries.get('run')).version, 2);
  }
});

test('a failed guarded backup or merged write retries the local reward once against the latest save', () => {
  for (const failed of ['run.bak', 'run']) {
    const original = '{"version":1,"data":{"score":0}}';
    const entries = new Map([['run', original]]),
      problems = [];
    const quota = new DOMException('full', 'QuotaExceededError');
    let full = false;
    const storage = {
      getItem: key => entries.get(key) ?? null,
      setItem(key, value) {
        if (full && key === failed) throw quota;
        entries.set(key, value);
      },
      removeItem: key => entries.delete(key)
    };
    const open = merge =>
      createSaveStore({
        key: 'run',
        version: 1,
        guard: true,
        storage,
        merge,
        defaults: () => ({ score: 0 }),
        onProblem: problem => problems.push(problem)
      });
    const first = open(),
      second = open((theirs, mine) => {
        mine.score += theirs.score;
        return mine;
      });
    assert.equal(first.save({ score: 10 }), true);
    entries.delete('run.bak');
    full = true;
    assert.equal(
      second.update(data => {
        data.score++;
      }),
      false
    );
    assert.equal(problems.at(-1).cause, quota);
    assert.equal(open().data.score, 10);
    assert.equal(first.save({ score: 20 }), failed !== 'run');
    if (failed === 'run.bak')
      entries.set('run.bak', original); // An identical copy now exists but cannot be rewritten.
    else full = false;
    assert.equal(second.save(), true);
    assert.equal(open().data.score, failed === 'run' ? 11 : 21);
    assert.equal(entries.get('run.bak'), original);
  }
});
