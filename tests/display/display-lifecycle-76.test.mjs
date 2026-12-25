// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, DisplayObjectContainer, Sprite } from '@egret/engine';
import { getDisplayLifecycleStats, observeDisplay, setSortableChildren, setZIndex } from '@egret/engine/display';
import { createUiRoot } from '@egret/engine/ui';
import { host } from '../helpers/engine.mjs';

const code = expected => error => error?.code === expected;
const kinds = ['attached', 'detached', 'addedToStage', 'removedFromStage', 'disposed'];
const record = (node, rows) =>
  observeDisplay(node, Object.fromEntries(kinds.map(key => [key, event => rows.push(event)])));
async function engineFor(t, diagnostics = []) {
  const engine = await createEngine({ host: host().adapter, onDiagnostic: d => diagnostics.push(d) });
  t.after(() => engine.dispose());
  return engine;
}

test('L01 commits one parent edge and ordered subtree membership without altering ownership', async t => {
  const { stage } = await engineFor(t);
  const a = stage.addChild(new DisplayObjectContainer());
  const b = stage.addChild(new DisplayObjectContainer());
  const root = new DisplayObjectContainer();
  const first = new Sprite();
  const second = new Sprite();
  const nested = new Sprite();
  const names = new Map([
    [root, 'root'],
    [first, 'one'],
    [second, 'two'],
    [nested, 'inner']
  ]);
  const rows = [];
  for (const node of names.keys()) record(node, rows);
  function take(...expected) {
    assert.deepEqual(
      rows.map(r => names.get(r.node) + '.' + r.kind),
      expected
    );
    assert.ok(rows.every(Object.isFrozen));
    return rows.splice(0);
  }
  root.addChild(first);
  first.addChild(nested);
  root.addChildAt(second, 1);
  take('one.attached', 'inner.attached', 'two.attached');
  a.addChildAt(root, 0);
  const entered = take(
    'root.attached',
    'root.addedToStage',
    'one.addedToStage',
    'inner.addedToStage',
    'two.addedToStage'
  );
  assert.ok(entered.every(e => e.oldStage === undefined && e.newStage === stage && e.commit === entered[0].commit));
  assert.equal(entered[2].oldParent, root);
  assert.equal(entered[2].newParent, root);
  setSortableChildren(root, true);
  setZIndex(first, 4);
  root.setChildIndex(first, 1);
  root.addChildAt(first, 0);
  a.addChild(root);
  take();
  b.addChildAt(root, 0);
  const moved = take('root.detached', 'root.attached');
  assert.ok(moved.every(e => e.oldParent === a && e.newParent === b && e.oldStage === stage && e.newStage === stage));
  assert.ok(moved[0].commit > entered[0].commit);
  assert.equal(moved[0].commit, moved[1].commit);
  b.removeChild(root);
  const left = take(
    'inner.removedFromStage',
    'one.removedFromStage',
    'two.removedFromStage',
    'root.removedFromStage',
    'root.detached'
  );
  assert.ok(left.every(e => e.oldStage === stage && e.newStage === undefined));
  a.addChild(root);
  take('root.attached', 'root.addedToStage', 'one.addedToStage', 'inner.addedToStage', 'two.addedToStage');
  const counts = [];
  observeDisplay(first, { detached: () => counts.push(root.numChildren) });
  root.removeChildren();
  const removed = take(
    'inner.removedFromStage',
    'one.removedFromStage',
    'one.detached',
    'two.removedFromStage',
    'two.detached'
  );
  assert.deepEqual(counts, [0]);
  assert.ok(removed.every(e => e.reason === 'removeChildren' && e.commit === removed[0].commit));
  first.dispose();
  second.dispose();
});

test('L02 no publication on failed validation, wrong engine, preview, cancellation or stale ticket', async t => {
  const engine = await engineFor(t);
  const other = await engineFor(t);
  const scope = engine.createScope();
  const target = engine.stage.addChild(scope.use(new DisplayObjectContainer()));
  const old = target.addChild(scope.use(new Sprite()));
  const candidate = scope.use(new Sprite());
  const rows = [];
  record(old, rows);
  record(candidate, rows);
  assert.throws(() => other.stage.addChild(old), code('ENGINE_MISMATCH'));
  assert.throws(() => target.addChildAt(candidate, 18), code('INVALID_INDEX'));
  assert.throws(() => old.addChild(target), code('DISPLAY_CYCLE'));
  assert.throws(() => engine.stage.removeChild(old), code('NOT_A_CHILD'));
  const prepare = () => engine.prepareDisplaySubtree(scope, target, candidate);
  const preview = prepare();
  engine.capturePreparedDisplaySharedFrame(preview, { width: 100, height: 100 });
  preview.dispose();
  assert.throws(() => preview.commit(), code('DISPLAY_SUBTREE_RETIRED'));
  const stale = prepare();
  candidate.x++;
  assert.throws(() => stale.commit(), code('DISPLAY_SUBTREE_STALE'));
  assert.deepEqual(rows, []);
  const ticket = prepare();
  const seen = [];
  observeDisplay(old, {
    removedFromStage() {
      seen.push(target.getChildAt(0), old.parent);
      try {
        ticket.commit();
      } catch (error) {
        seen.push(error.code);
      }
    }
  });
  ticket.commit();
  assert.deepEqual(seen, [candidate, undefined, 'DISPLAY_SUBTREE_RETIRED']);
  assert.deepEqual(
    rows.map(e => e.kind),
    ['removedFromStage', 'detached', 'attached', 'addedToStage']
  );
  assert.ok(rows.every(e => e.reason === 'prepared' && e.commit === rows[0].commit));
});

test('L02 UI observers see a committed, unlocked revision, including replacement and teardown', async t => {
  const diagnostics = [];
  const engine = await engineFor(t, diagnostics);
  const rows = [];
  const states = [];
  const source = {
    revision: 1,
    prepare({ scope }) {
      const content = scope.use(new Sprite());
      const child = content.addChild(scope.use(new Sprite()));
      const n = this.revision;
      for (const [node, label] of [
        [content, 'content'],
        [child, 'child']
      ]) {
        observeDisplay(node, {
          addedToStage() {
            rows.push([n, label, 'in']);
            states.push(root.snapshot().committedRevision);
            // This operation must not be rejected as a reentrant commit.
            if (n === 1 && label === 'content') root.setViewport({ width: 99, height: 100 }, 1);
          },
          removedFromStage() {
            rows.push([n, label, 'out']);
          },
          disposed() {
            rows.push([n, label, 'end']);
          }
        });
      }
      return { content, measuredHeight: 10 };
    }
  };
  const tree = () => ({ id: 'label', kind: 'leaf', content: source });
  const root = createUiRoot({
    engine,
    scope: engine.createScope(),
    id: 'panel',
    viewport: { width: 100, height: 100 },
    density: 1,
    tree: tree()
  });
  const prepare = async () => {
    for (let i = 0; i < 8; i++) {
      const token = await root.prepare();
      if (token.status !== 'pending') return token;
    }
    assert.fail('UI preparation never reached a publishable state');
  };
  const first = await prepare();
  assert.deepEqual(rows, []);
  root.commit(first);
  assert.deepEqual(rows, [
    [1, 'content', 'in'],
    [1, 'child', 'in']
  ]);
  assert.equal(states[0], root.snapshot().committedRevision);
  source.revision++;
  root.setTree(tree());
  const next = await prepare();
  assert.equal(rows.length, 2);
  root.commit(next);
  assert.deepEqual(rows.filter(r => r[2] !== 'end').slice(2), [
    [1, 'child', 'out'],
    [1, 'content', 'out'],
    [2, 'content', 'in'],
    [2, 'child', 'in']
  ]);
  assert.ok(states[2] > states[0]);
  root.dispose();
  assert.equal(rows.filter(r => r[2] === 'end').length, 4);
  assert.equal(rows.filter(r => r[2] === 'out').length, 4);
  assert.deepEqual(
    diagnostics.filter(d => d.code.startsWith('DISPLAY_OBSERVER')),
    []
  );
});

test('L03 reentry queues the next batch, cancellation is immediate, errors do not undo the edit', async t => {
  const diagnostics = [];
  const { stage } = await engineFor(t, diagnostics);
  const leaf = new Sprite();
  const seen = [];
  const controller = new AbortController();
  observeDisplay(leaf, {
    attached(event) {
      seen.push('first');
      controller.abort();
      observeDisplay(leaf, {
        addedToStage() {
          seen.push('too early');
        },
        detached() {
          seen.push('next');
        }
      });
      stage.removeChild(leaf);
      seen.push(event.newParent === stage && leaf.parent === undefined ? 'committed' : 'stale');
      throw new Error('bad observer');
    },
    addedToStage() {
      seen.push('in');
    },
    removedFromStage() {
      seen.push('out');
    }
  });
  const cancel = observeDisplay(
    leaf,
    {
      attached() {
        seen.push('cancelled');
      }
    },
    { signal: controller.signal }
  );
  stage.addChild(leaf);
  cancel();
  cancel();
  assert.deepEqual(seen, ['first', 'committed', 'in', 'out', 'next']);
  assert.equal(leaf.parent, undefined);
  assert.equal(diagnostics.filter(d => d.code === 'DISPLAY_OBSERVER_FAILED').length, 1);
  assert.equal(getDisplayLifecycleStats().pending, 0);
  leaf.dispose();
});

test('L03 a long chain yields safely, keeps event order and cannot recurse without bound', async t => {
  const diagnostics = [];
  const { stage } = await engineFor(t, diagnostics);
  const leaf = new Sprite();
  let visits = 0;
  const off = observeDisplay(leaf, {
    attached() {
      visits++;
      stage.removeChild(leaf);
    },
    detached() {
      visits++;
      stage.addChild(leaf);
    }
  });
  stage.addChild(leaf);
  assert.ok(visits > 0 && visits < 4096);
  assert.ok(getDisplayLifecycleStats().pending > 0);
  for (let i = 0; i < 80 && getDisplayLifecycleStats().pending; i++) await Promise.resolve();
  off();
  assert.ok(visits >= 4096 && visits < 5000);
  assert.ok(diagnostics.some(d => d.code === 'DISPLAY_OBSERVER_LIMIT'));
  assert.equal(getDisplayLifecycleStats().pending, 0);
  leaf.dispose();
});

test('L03 a hostile thrown value cannot interrupt later observers or terminal cleanup', () => {
  const node = new Sprite();
  const bad = Proxy.revocable({}, {});
  bad.revoke();
  let released = 0,
    done = 0;
  const signal = {
    aborted: false,
    addEventListener() {},
    removeEventListener() {
      released++;
    }
  };
  const before = getDisplayLifecycleStats();
  const stop = observeDisplay(
    node,
    {
      disposed() {
        throw bad.proxy;
      }
    },
    { signal }
  );
  observeDisplay(
    node,
    {
      disposed() {
        done++;
      }
    },
    { signal }
  );
  node.dispose();
  stop();
  assert.equal(done, 1);
  assert.equal(released, 2);
  assert.equal(getDisplayLifecycleStats().errors, before.errors + 1);
  assert.equal(getDisplayLifecycleStats().pending, 0);
});

test('L03 terminal feedback is bounded without dropping pending disposal or cleanup', async () => {
  let visits = 0,
    releases = 0,
    attempts = 0,
    retired = 0;
  const before = getDisplayLifecycleStats();
  const signal = {
    aborted: false,
    addEventListener() {},
    removeEventListener() {
      releases++;
    }
  };
  const handlers = {
    disposed() {
      visits++;
      if (visits >= 4500) return;
      const next = new Sprite();
      try {
        attempts++;
        observeDisplay(next, handlers, { signal });
      } finally {
        next.dispose();
        if (next.isDisposed) retired++;
      }
    }
  };
  const first = new Sprite();
  observeDisplay(first, handlers, { signal });
  first.dispose();
  for (let i = 0; i < 80 && getDisplayLifecycleStats().pending; i++) await Promise.resolve();
  assert.ok(visits >= 4096 && visits < 4500);
  assert.equal(attempts, retired);
  assert.equal(releases, visits);
  assert.equal(getDisplayLifecycleStats().errors, before.errors + 1);
  assert.equal(getDisplayLifecycleStats().pending, 0);
});

test('L03 invalid observer registration and cancellation rollback never leave callbacks behind', () => {
  const leaf = new Sprite();
  const group = new Sprite();
  const controller = new AbortController();
  const calls = [];
  const handlers = {
    attached() {
      calls.push(1);
    }
  };
  controller.abort();
  observeDisplay(leaf, handlers, { signal: controller.signal });
  assert.throws(
    () =>
      observeDisplay(leaf, handlers, {
        signal: {
          aborted: false,
          addEventListener() {
            throw new Error('register');
          },
          removeEventListener() {}
        }
      }),
    code('EVENT_SUBSCRIPTION_FAILED')
  );
  assert.throws(() => observeDisplay(leaf, {}), code('DISPLAY_OBSERVER_INVALID'));
  assert.throws(() => observeDisplay({}, handlers), code('INVALID_DISPLAY_OBJECT'));
  assert.throws(() => observeDisplay(leaf, { detached: 1 }), code('DISPLAY_OBSERVER_INVALID'));
  group.addChild(leaf);
  assert.deepEqual(calls, []);
  group.dispose();
  assert.throws(() => observeDisplay(leaf, handlers), code('OBJECT_DISPOSED'));
});

test('L04 parent disposal ends ownership once and reports the live foreign subtree leaving intact', async t => {
  const engine = await engineFor(t);
  const scope = engine.createScope();
  const foreign = engine.createScope();
  const parent = engine.stage.addChild(scope.use(new Sprite()));
  const local = parent.addChild(new Sprite());
  const other = parent.addChild(foreign.use(new Sprite()));
  const descendant = other.addChild(new Sprite());
  const snapshots = [];
  const rows = [];
  for (const node of [parent, local, other, descendant]) record(node, rows);
  observeDisplay(parent, {
    disposed() {
      snapshots.push([scope.state, parent.numChildren, local.isDisposed, other.parent, other.isDisposed]);
    }
  });
  scope.dispose();
  parent.dispose();
  const kindsOf = node => rows.filter(e => e.node === node).map(e => e.kind);
  assert.deepEqual(snapshots, [['closed', 0, true, undefined, false]]);
  assert.deepEqual(kindsOf(parent), ['removedFromStage', 'detached', 'disposed']);
  assert.deepEqual(kindsOf(local), ['removedFromStage', 'detached', 'disposed']);
  assert.deepEqual(kindsOf(other), ['removedFromStage', 'detached']);
  assert.deepEqual(kindsOf(descendant), ['removedFromStage']);
  assert.equal(descendant.parent, other);
  foreign.dispose();
  assert.deepEqual(kindsOf(other), ['removedFromStage', 'detached', 'disposed']);
  assert.deepEqual(kindsOf(descendant), ['removedFromStage', 'detached', 'disposed']);
});

test('L04 engine closure retires stage membership and cancellation hooks exactly once', async t => {
  const engine = await engineFor(t);
  const p = engine.stage.addChild(new Sprite());
  const q = p.addChild(new Sprite());
  const rows = [];
  let releases = 0;
  const signal = {
    aborted: false,
    addEventListener() {},
    removeEventListener() {
      releases++;
    }
  };
  const off = observeDisplay(
    q,
    {
      disposed() {
        rows.push('done');
      }
    },
    { signal }
  );
  observeDisplay(p, {
    removedFromStage() {
      rows.push('p');
    }
  });
  observeDisplay(q, {
    removedFromStage() {
      rows.push('q');
    }
  });
  await engine.dispose();
  await engine.dispose();
  off();
  assert.deepEqual(rows, ['q', 'p', 'done']);
  assert.equal(releases, 1);
  assert.equal(getDisplayLifecycleStats().pending, 0);
});
