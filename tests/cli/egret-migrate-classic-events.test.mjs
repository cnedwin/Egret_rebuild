// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import * as sdk from '@egret/engine';
import { createLegacyBindings } from '../../tools/egret-migrate/legacy-web.mjs';

async function fixture(t) {
  const engine = await sdk.createEngine({
    host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} }
  });
  t.after(() => engine.dispose());
  const scope = engine.createScope();
  const game = {
    engine,
    scope,
    stage: engine.stage,
    pointer: { events: { tap: sdk.createEventType('tap', { bubbles: true }) } }
  };
  const canvas = new EventTarget();
  const bindings = createLegacyBindings(
    sdk,
    game,
    {
      canvas,
      width: 320,
      height: 180,
      projectId: 'p_events',
      resources: { configUrl: 'r/config.json', root: 'r/', resources: [], groups: [] }
    },
    { storage: () => ({}), now: () => 0 }
  );
  const { egret, RES } = bindings.api;
  const stage = egret.MainContext.instance.stage;
  await bindings.mount(new egret.Sprite());
  return { engine, scope, canvas, egret, RES, stage };
}

function reordered(api) {
  const parent = new api.DisplayObjectContainer();
  const first = parent.addChild(new api.Sprite());
  parent.addChild(new api.Sprite());
  parent.addChild(new api.Sprite());
  return [200, 0, -1, 1.5].map(index => {
    parent.setChildIndex(first, index);
    return parent.getChildIndex(first);
  });
}
test('classic out-of-range child indices bring an attached child to the front', async t => {
  const { egret } = await fixture(t);
  assert.deepEqual(reordered(egret), [2, 0, 2, 1]);
});
function classicSize(api, Base) {
  const node = new Base();
  const sizes = [];
  const read = () => sizes.push([node.width, node.height, node.scaleX, node.scaleY]);
  read();
  node.width = 203;
  node.height = 82;
  read();
  const child = new api.Sprite();
  child.graphics.beginFill(0xff7700);
  child.graphics.drawRect(0, 0, 20, 13);
  child.graphics.endFill();
  node.addChild(child);
  read();
  node.scaleX = -2;
  node.scaleY = 3;
  node.width = 81;
  node.height = 40;
  read();
  node.width = NaN;
  node.height = NaN;
  read();
  return sizes;
}

test('classic containers preserve explicit layout sizes before and after drawing without changing scale', async t => {
  const { egret } = await fixture(t);
  const expected = [
    [0, 0, 1, 1],
    [203, 82, 1, 1],
    [203, 82, 1, 1],
    [81, 40, -2, 3],
    [20, 13, -2, 3]
  ];
  for (const Base of [egret.DisplayObjectContainer, egret.Sprite]) assert.deepEqual(classicSize(egret, Base), expected);
});

function transfer(C, stage) {
  const records = [];
  const [left, right, child, leaf] = ['left', 'right', 'child', 'leaf'].map(name => {
    const node = new C();
    node.name = name;
    return node;
  });
  stage.addChild(left);
  stage.addChild(right);
  child.addChild(leaf);
  const capture = event =>
    records.push([
      event.type,
      event.target.name,
      event.currentTarget.name,
      event.eventPhase,
      child.parent?.name,
      child.stage === stage
    ]);
  for (const node of [left, right, child, leaf]) {
    for (const type of ['added', 'removed', 'addedToStage', 'removedFromStage'])
      node.addEventListener(type, capture, null);
  }
  for (const node of [left, right])
    for (const type of ['added', 'removed']) node.addEventListener(type, capture, null, true);
  left.addChild(child);
  left.addChild(child);
  right.addChildAt(child, 0);
  right.removeChildAt(0);
  return records;
}

function pool(egret) {
  const { Event, EventDispatcher } = egret;
  class Other extends Event {
    clean() {
      super.clean();
      this.extra = null;
    }
  }
  const dispatcher = new EventDispatcher();
  dispatcher.addEventListener(
    'before',
    e => {
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    null
  );
  const first = Event.create(Other, 'before', true, true);
  first.extra = {};
  first.data = {};
  const sent = dispatcher.dispatchEvent(first);
  const canceled = first.isDefaultPrevented();
  Event.release(first);
  const other = Event.create(Event, 'second');
  const second = Event.create(Other, 'after');
  const result = [
    sent,
    canceled,
    first === second,
    other !== first,
    second.type,
    second.bubbles,
    second.cancelable,
    second.isDefaultPrevented(),
    second.data == null,
    second.target == null,
    second.currentTarget == null,
    second.extra === null,
    second.eventPhase
  ];
  Event.release(other);
  Event.release(second);
  return result;
}

const expectedPool = [false, true, true, true, 'after', false, false, false, true, true, true, true, 2];

test('classic Event helpers reuse per class, reset cancellation, and release even if dispatch throws', async t => {
  const { egret } = await fixture(t);
  const { Event } = egret;
  assert.deepEqual(pool(egret), expectedPool);
  const payload = { score: 7 };
  let seen;
  const failure = new Error('stop');
  assert.throws(
    () =>
      Event.dispatchEvent(
        {
          dispatchEvent(event) {
            seen = event;
            assert.equal(event.data, payload);
            throw failure;
          }
        },
        'before',
        true,
        payload
      ),
    error => error === failure
  );
  assert.equal(seen.data, null);
  const reused = Event.create(Event, 'again');
  assert.equal(reused, seen);
  const receiver = new egret.EventDispatcher();
  receiver.addEventListener(
    'again',
    event => assert.throws(() => Event.release(event), { code: 'LEGACY_WEB_EVENT_POOL' }),
    null
  );
  receiver.dispatchEvent(reused);
  Event.release(reused);
  assert.throws(() => Event.release(reused), { code: 'LEGACY_WEB_EVENT_POOL' });
  assert.throws(() => receiver.dispatchEvent(reused), { code: 'LEGACY_WEB_EVENT_POOL' });
  const root = new egret.Sprite(),
    child = new egret.Sprite(),
    trace = [];
  root.addChild(child);
  root.addEventListener('score', e => trace.push([e.data, e.target === child, e.currentTarget === root]), null);
  assert.equal(Event.dispatchEvent(child, 'score', true, payload), true);
  assert.deepEqual(trace, [[payload, true, true]]);
});

test('parent changes notify old and new ancestors after admitted transfers and preserve sibling order on failure', async t => {
  const { egret, stage } = await fixture(t);
  const { Event, Sprite } = egret;
  assert.deepEqual(
    [Event.ADDED, Event.REMOVED, Event.RENDER, Event.ENDED, Event.LEAVE_STAGE],
    ['added', 'removed', 'render', 'ended', 'leaveStage']
  );
  const steps = transfer(egret.DisplayObjectContainer, stage);
  assert.deepEqual(
    steps.map(([type, target, node]) => type + ':' + target + '@' + node),
    [
      'added:child@left',
      'added:child@child',
      'added:child@left',
      'addedToStage:child@child',
      'addedToStage:leaf@leaf',
      'removed:child@left',
      'removed:child@child',
      'removed:child@left',
      'removedFromStage:child@child',
      'removedFromStage:leaf@leaf',
      'added:child@right',
      'added:child@child',
      'added:child@right',
      'addedToStage:child@child',
      'addedToStage:leaf@leaf',
      'removed:child@right',
      'removed:child@child',
      'removed:child@right',
      'removedFromStage:child@child',
      'removedFromStage:leaf@leaf'
    ]
  );
  const old = new Sprite(),
    next = new Sprite(),
    a = new Sprite(),
    b = new Sprite(),
    seen = [];
  old.addChild(a);
  old.addChild(b);
  old.addEventListener('removed', e => seen.push(e.target), null);
  assert.throws(() => next.addChildAt(a, 5));
  assert.equal(a.parent, old);
  assert.equal(old.getChildIndex(b), 1);
  assert.deepEqual(seen, []);
  old.removeChildren();
  assert.deepEqual(seen, [b, a]);
});

test('an unrelated nested edit cannot expose the destination during a removal callback', async t => {
  const { egret, stage } = await fixture(t);
  const [old, next, child, sibling] = Array.from({ length: 4 }, () => new egret.Sprite());
  stage.addChild(old);
  stage.addChild(next);
  old.addChild(child);
  old.addChild(sibling);
  const records = [];
  child.addEventListener(
    'removed',
    e => {
      records.push(e.target.parent === old);
      old.removeChild(sibling);
      records.push(e.target.parent === old);
    },
    null
  );
  old.addEventListener(
    'removed',
    e => {
      if (e.target === child) records.push(e.target.parent === old);
    },
    null
  );
  next.addChild(child);
  assert.equal(child.parent, next);
  assert.deepEqual(records, [true, true, true]);
});

test('stage invalidation coalesces before enterFrame, leaveStage follows canvas exits, disposal unsubscribes', async t => {
  const { egret, stage, canvas, engine, scope } = await fixture(t);
  const detached = new egret.Sprite();
  const log = [];
  const render = e => {
    log.push(e.type);
    stage.invalidate();
  };
  detached.addEventListener('render', render, null);
  detached.addEventListener('enterFrame', e => log.push(e.type), null);
  stage.addEventListener('leaveStage', e => log.push(e.type), null);
  engine.advanceTime(0);
  log.length = 0;
  stage.invalidate();
  stage.invalidate();
  engine.advanceTime(0.016);
  engine.advanceTime(0.032);
  canvas.dispatchEvent(new Event('pointerleave'));
  assert.deepEqual(log, ['render', 'enterFrame', 'enterFrame', 'leaveStage']);
  detached.removeEventListener('render', render, null);
  stage.invalidate();
  engine.advanceTime(0.048);
  scope.dispose();
  canvas.dispatchEvent(new Event('pointerleave'));
  engine.advanceTime(0.064);
  assert.deepEqual(log.slice(4), ['enterFrame']);
});

test('RES.loadConfig notifies once on failed admission, still rejects, and permits retry', async t => {
  const { RES } = await fixture(t);
  const seen = [];
  assert.equal(RES.ResourceEvent.CONFIG_LOAD_ERROR, 'configLoadError');
  for (const type of ['configLoadError', 'configComplete']) RES.addEventListener(type, e => seen.push(e.type), null);
  const rejected = RES.loadConfig('r/other.json', 'r/');
  assert.deepEqual(seen, []);
  await assert.rejects(rejected, { code: 'LEGACY_WEB_CONFIG_UNSUPPORTED' });
  await RES.loadConfig('r/config.json', 'r/');
  assert.deepEqual(seen, ['configLoadError', 'configComplete']);
});

test('the supplied Egret 5 SDK agrees on lifecycle routes and pool state', {
  skip: !process.env.EGRET_LEGACY_MODULES && 'Supply trusted Egret 5 SDK modules.'
}, async t => {
  const ctx = vm.createContext({ console });
  vm.runInContext('window=this;self=this;', ctx);
  const file = path.join(process.env.EGRET_LEGACY_MODULES, 'egret/egret.js');
  new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file }).runInContext(ctx);
  const old = ctx.egret;
  const { egret, stage } = await fixture(t);
  assert.deepEqual(pool(old), expectedPool);
  assert.deepEqual(reordered(egret), reordered(old));
  for (const key of ['DisplayObjectContainer', 'Sprite'])
    assert.deepEqual(classicSize(egret, egret[key]), classicSize(old, old[key]));
  if (process.env.EGRET_MIGRATE_REFERENCE_527 === process.env.EGRET_LEGACY_MODULES) {
    // 5.2.7 loses the static helper's data argument. Its documented payload is retained by the adapter.
    const payload = api => {
      const receiver = new api.EventDispatcher();
      let result;
      receiver.addEventListener(
        'sample',
        event => {
          result = event.data;
        },
        null
      );
      api.Event.dispatchEvent(receiver, 'sample', false, 72);
      return result;
    };
    assert.equal(payload(old) == null, true);
    assert.equal(payload(egret), 72);
  }
  assert.deepEqual(
    transfer(egret.DisplayObjectContainer, stage),
    transfer(old.DisplayObjectContainer, new old.Stage())
  );
});
