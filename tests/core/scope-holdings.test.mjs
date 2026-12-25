// SPDX-License-Identifier: Apache-2.0
// What a Scope holds, through the public entries alone. Ownership is permanent; holding ends when a value ends, when
// the scope forgets it or when the scope closes. Retention is read as `scope.size`, never from the garbage collector.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  Bitmap,
  DisplayObjectContainer,
  EgretError,
  Mesh2D,
  NineSliceBitmap,
  Scope,
  Shape,
  Sprite,
  after,
  animate,
  createAssetRef,
  createAssetType,
  createEngine,
  createEventType,
  createImageData2D,
  createTexture,
  createTexturedGeometry2D,
  createTimer,
  isTexture
} from '@egret/engine';
import { cacheAsBitmap, createRenderTexture2D } from '@egret/engine/display';
import { host } from '../helpers/engine.mjs';
import { literalProvider } from '../text/text-raster-public-helpers.mjs';

const code = expected => error => error instanceof EgretError && error.code === expected;

/** One Engine for a test, with its diagnostics and a clock that the test advances in exact binary steps. */
async function withEngine(run) {
  const diagnostics = [];
  const engine = await createEngine({ host: host().adapter, onDiagnostic: diagnostic => diagnostics.push(diagnostic) });
  let source = 0;
  engine.advanceTime(source);
  const clock = {
    /** Advances game time by whole steps of 1/8 second, and gives back what the ticks threw. */
    advance(seconds) {
      const failures = [];
      for (let step = 0; step < Math.round(seconds * 8); step++) {
        source += 0.125;
        try {
          engine.advanceTime(source);
        } catch (error) {
          failures.push(error);
        }
      }
      return failures;
    }
  };
  try {
    await run({ engine, clock, diagnostics });
  } finally {
    await engine.dispose();
  }
}

let textures = 0;
/** A texture type whose provider reports each disposal to `onDispose`. */
function textureType(engine, onDispose = () => {}) {
  const type = createAssetType('scope-holdings-texture-' + ++textures, isTexture);
  engine.assets.register(type, {
    async load() {
      return createTexture(createImageData2D({ width: 8, height: 8, pixels: new Uint8Array(256).fill(255) }));
    },
    dispose(texture) {
      onDispose(texture);
      texture.dispose();
    }
  });
  let made = 0;
  return () => engine.assets.acquire(createAssetRef(type, 'texture-' + ++made));
}

/** A sprite that writes every call of its `dispose` to a trace, also the calls that find it disposed already. */
function traced(trace, label, during) {
  class Traced extends Sprite {
    dispose() {
      trace.push(label);
      during?.();
      super.dispose();
    }
  }
  return new Traced();
}

test('SH01 size counts the values a scope holds, each once, and is zero when it has closed', () =>
  withEngine(({ engine }) => {
    const scope = engine.createScope();
    const trace = [];
    const first = { dispose: () => trace.push('first') },
      second = { release: () => trace.push('second') };
    assert.equal(scope.size, 0);
    scope.use(first);
    assert.equal(scope.size, 1);
    scope.use(first);
    assert.equal(scope.size, 1);
    scope.use(second);
    assert.equal(scope.size, 2);
    // A refused value is not held.
    const other = engine.createScope();
    assert.throws(() => other.use(first), code('OWNERSHIP_CONFLICT'));
    assert.equal(other.size, 0);
    scope.dispose();
    assert.deepEqual(trace, ['second', 'first']);
    assert.equal(scope.size, 0);
    // A late value is cleaned at once and never held.
    assert.throws(() => scope.use({ dispose: () => trace.push('late') }), code('SCOPE_CLOSED'));
    assert.deepEqual(trace, ['second', 'first', 'late']);
    assert.equal(scope.size, 0);
  }));

test('SH02 a display object leaves its scope when it is disposed, and stays owned', () =>
  withEngine(({ engine }) => {
    const scope = engine.createScope(),
      other = engine.createScope();
    const trace = [];
    const sprite = scope.use(traced(trace, 'sprite'));
    assert.equal(scope.size, 1);
    sprite.dispose();
    assert.equal(scope.size, 0);
    sprite.dispose();
    assert.equal(scope.size, 0);
    // The scope that accepted it still owns it: it is returned, not held again, and no other scope may take it.
    assert.equal(scope.use(sprite), sprite);
    assert.equal(scope.size, 0);
    assert.throws(() => other.use(sprite), code('OWNERSHIP_CONFLICT'));
    assert.equal(other.size, 0);
    scope.dispose();
    // Closing does not call a value that has left.
    assert.deepEqual(trace, ['sprite', 'sprite']);
  }));

test('SH03 a display object has left before a callback of its own disposal runs', () =>
  withEngine(({ engine }) => {
    const scope = engine.createScope();
    const sprite = scope.use(new Sprite());
    const seen = [];
    // The listener's signal is removed while the node is disposed: the application's code runs there.
    const signal = {
      aborted: false,
      reason: undefined,
      addEventListener() {},
      removeEventListener() {
        seen.push(scope.size);
      }
    };
    sprite.on(createEventType('scope-holdings-listener'), () => {}, { signal });
    assert.equal(scope.size, 1);
    sprite.dispose();
    assert.deepEqual(seen, [0]);
  }));

test('SH04 an asset lease leaves its scope when it is released, before its provider disposes the value', () =>
  withEngine(async ({ engine }) => {
    const scope = engine.createScope(),
      other = engine.createScope();
    const seen = [];
    const acquire = textureType(engine, () => seen.push(scope.size));
    const lease = scope.use(await acquire());
    assert.equal(scope.size, 1);
    lease.release();
    assert.equal(scope.size, 0);
    assert.deepEqual(seen, [0]);
    lease.release();
    assert.equal(scope.size, 0);
    assert.equal(scope.use(lease), lease);
    assert.equal(scope.size, 0);
    assert.throws(() => other.use(lease), code('OWNERSHIP_CONFLICT'));
  }));

test('SH05 leases that their manager revokes leave their scope', () =>
  withEngine(async ({ engine }) => {
    const scope = engine.createScope();
    const acquire = textureType(engine);
    const leases = [];
    for (let index = 0; index < 4; index++) leases.push(scope.use(await acquire()));
    assert.equal(scope.size, 4);
    engine.assets.dispose();
    assert.equal(scope.size, 0);
    for (const lease of leases) assert.throws(() => lease.value, code('ASSET_LEASE_RELEASED'));
  }));

test('SH06 forget gives up a living value without cleaning it, and its scope may hold it again', () =>
  withEngine(({ engine }) => {
    const scope = engine.createScope(),
      other = engine.createScope();
    const trace = [];
    const first = { dispose: () => trace.push('first') },
      second = { dispose: () => trace.push('second') };
    scope.use(first);
    scope.use(second);
    assert.equal(scope.forget(first), true);
    assert.equal(scope.size, 1);
    assert.deepEqual(trace, []);
    // Holding ends once for each acceptance.
    assert.equal(scope.forget(first), false);
    assert.equal(scope.size, 1);
    // Ownership did not end with it.
    assert.throws(() => other.use(first), code('OWNERSHIP_CONFLICT'));
    assert.equal(other.forget(first), false);
    // Held again, it is the newest acquisition.
    assert.equal(scope.use(first), first);
    assert.equal(scope.size, 2);
    scope.dispose();
    assert.deepEqual(trace, ['first', 'second']);
  }));

test('SH07 forget refuses what it does not hold, display objects, leases and a closed scope, and never throws', () =>
  withEngine(async ({ engine }) => {
    const scope = engine.createScope(),
      other = engine.createScope();
    let cleaned = 0;
    const value = { dispose: () => cleaned++ },
      foreign = other.use({ dispose: () => cleaned++ });
    const sprite = scope.use(new Sprite()),
      lease = scope.use(await textureType(engine)());
    scope.use(value);
    assert.equal(scope.size, 3);
    assert.equal(scope.forget(sprite), false);
    assert.equal(scope.forget(lease), false);
    assert.equal(scope.forget(foreign), false);
    assert.equal(scope.forget({ dispose() {} }), false);
    for (const odd of [undefined, null, 0, 'value', Symbol('value'), () => {}]) assert.equal(scope.forget(odd), false);
    assert.equal(scope.size, 3);
    assert.equal(other.size, 1);
    assert.equal(sprite.isDisposed, false);
    assert.equal(lease.value.isDisposed, false);
    scope.dispose();
    assert.equal(cleaned, 1);
    assert.equal(sprite.isDisposed, true);
    // A closed scope holds nothing to give up.
    assert.equal(scope.forget(value), false);
    assert.equal(scope.forget(sprite), false);
    assert.equal(cleaned, 1);
    // The intrinsic members are a getter and a method of the class.
    assert.equal(typeof Object.getOwnPropertyDescriptor(Scope.prototype, 'size').get, 'function');
    assert.equal(typeof Scope.prototype.forget, 'function');
  }));

test('SH08 a value that left is not cleaned at closing; the rest is cleaned newest first, each once', () =>
  withEngine(({ engine }) => {
    const scope = engine.createScope();
    const trace = [];
    const values = ['a', 'b', 'c', 'd', 'e'].map(label => ({ label, dispose: () => trace.push(label) }));
    const sprite = traced(trace, 'sprite');
    for (const value of values.slice(0, 3)) scope.use(value);
    scope.use(sprite);
    for (const value of values.slice(3)) scope.use(value);
    assert.equal(scope.size, 6);
    sprite.dispose();
    assert.equal(scope.forget(values[1]), true);
    assert.equal(scope.size, 4);
    scope.dispose();
    assert.deepEqual(trace, ['sprite', 'e', 'd', 'c', 'a']);
    assert.equal(scope.size, 0);
  }));

test('SH09 a container and its children are each disposed once, whichever was given first', () =>
  withEngine(({ engine }) => {
    for (const parentFirst of [true, false]) {
      const scope = engine.createScope();
      const trace = [];
      const parent = traced(trace, 'parent'),
        first = traced(trace, 'first'),
        second = traced(trace, 'second');
      if (parentFirst) scope.use(parent);
      scope.use(first);
      scope.use(second);
      if (!parentFirst) scope.use(parent);
      parent.addChild(first);
      parent.addChild(second);
      assert.equal(scope.size, 3);
      scope.dispose();
      // Children given after their container are the newer values. A container given last disposes its children
      // itself, in child order, and the pass then finds that they have left.
      assert.deepEqual(trace, parentFirst ? ['second', 'first', 'parent'] : ['parent', 'first', 'second']);
      assert.ok(parent.isDisposed && first.isDisposed && second.isDisposed);
    }
  }));

test('SH10 children leave their scope when their container is disposed before the scope closes', () =>
  withEngine(({ engine }) => {
    const scope = engine.createScope();
    const trace = [];
    const parent = scope.use(traced(trace, 'parent')),
      child = scope.use(traced(trace, 'child')),
      grandchild = scope.use(traced(trace, 'grandchild'));
    parent.addChild(child);
    child.addChild(grandchild);
    assert.equal(scope.size, 3);
    parent.dispose();
    assert.equal(scope.size, 0);
    scope.dispose();
    assert.deepEqual(trace, ['parent', 'child', 'grandchild']);
  }));

test('SH11 a value that disposes an older and a newer value in its own cleanup leaves nothing to clean twice', () =>
  withEngine(({ engine }) => {
    // At closing the newer value is cleaned first; the actor then ends the older one, which the pass skips.
    const closing = engine.createScope();
    const trace = [];
    const older = traced(trace, 'older'),
      newer = traced(trace, 'newer');
    const actor = traced(trace, 'actor', () => {
      older.dispose();
      newer.dispose();
    });
    closing.use(older);
    closing.use(actor);
    closing.use(newer);
    closing.dispose();
    assert.deepEqual(trace, ['newer', 'actor', 'older', 'newer']);

    // Disposed by the application instead, the actor ends all three and the scope then has nothing to clean.
    const open = engine.createScope();
    trace.length = 0;
    const before = traced(trace, 'before'),
      behind = traced(trace, 'behind');
    const middle = traced(trace, 'middle', () => {
      before.dispose();
      behind.dispose();
    });
    open.use(before);
    open.use(middle);
    open.use(behind);
    middle.dispose();
    assert.equal(open.size, 0);
    open.dispose();
    assert.deepEqual(trace, ['middle', 'before', 'behind']);
  }));

test('SH12 forget from inside another cleanup takes a value out of the closing pass', () =>
  withEngine(({ engine }) => {
    const scope = engine.createScope();
    const trace = [];
    const older = { dispose: () => trace.push('older') };
    // A value of the application that reports its own end: its dispose gives itself up.
    const reporting = {
      dispose() {
        trace.push('reporting:' + scope.forget(this));
      }
    };
    const newer = {
      dispose() {
        trace.push('newer:' + scope.state + ':' + scope.forget(older));
      }
    };
    scope.use(older);
    scope.use(reporting);
    scope.use(newer);
    scope.dispose();
    assert.deepEqual(trace, ['newer:closing:true', 'reporting:true']);
    assert.equal(scope.size, 0);
    assert.equal(scope.forget(older), false);
  }));

test('SH13 a value disposed by an abort listener has left before the closing pass', () =>
  withEngine(({ engine }) => {
    const scope = engine.createScope();
    const trace = [];
    const sprite = scope.use(traced(trace, 'sprite')),
      kept = scope.use(traced(trace, 'kept'));
    scope.signal.addEventListener('abort', () => {
      trace.push('abort:' + scope.size);
      sprite.dispose();
      trace.push('left:' + scope.size);
    });
    scope.dispose();
    assert.deepEqual(trace, ['abort:2', 'sprite', 'left:1', 'kept']);
    assert.ok(kept.isDisposed);
  }));

test('SH14 a cleanup that throws does not keep its value, and the other values are still cleaned', () =>
  withEngine(({ engine, diagnostics }) => {
    const scope = engine.createScope();
    const trace = [];
    const failure = new Error('cleanup failure');
    scope.use({ dispose: () => trace.push('first') });
    scope.use({
      dispose() {
        trace.push('failing');
        throw failure;
      }
    });
    scope.use({ release: () => trace.push('last') });
    scope.dispose();
    assert.deepEqual(trace, ['last', 'failing', 'first']);
    assert.equal(scope.size, 0);
    assert.deepEqual(
      diagnostics.filter(diagnostic => diagnostic.code === 'SCOPE_CLEANUP_FAILED').map(diagnostic => diagnostic.cause),
      [failure]
    );
  }));

test('SH15 while a scope closes, size counts the values it has still to clean, the one being cleaned included', () =>
  withEngine(({ engine }) => {
    const scope = engine.createScope();
    const seen = [];
    for (const label of ['a', 'b', 'c']) scope.use({ dispose: () => seen.push(label + ':' + scope.size) });
    scope.dispose();
    assert.deepEqual(seen, ['c:3', 'b:2', 'a:1']);
    assert.equal(scope.size, 0);
  }));

// The kinds of value an application gives to a scope itself, with every way each can end. `end` ends one value;
// `endAll` ends every value made, where the way is one act (a container disposed, a manager closed). `alsoEnds`
// counts the prepared values that the way ends as well.
const GIVEN_KINDS = [
  {
    kind: 'Sprite',
    make: ({ scope }) => scope.use(new Sprite()),
    ways: { dispose: { end: value => value.dispose() } }
  },
  { kind: 'Shape', make: ({ scope }) => scope.use(new Shape()), ways: { dispose: { end: value => value.dispose() } } },
  {
    kind: 'DisplayObjectContainer',
    make: ({ scope }) => scope.use(new DisplayObjectContainer()),
    ways: { dispose: { end: value => value.dispose() } }
  },
  {
    kind: 'child of a container',
    // The container belongs to the same scope: a container disposes only the children of its own owner.
    prepare: ({ scope }) => ({ parent: scope.use(new Sprite()) }),
    make: ({ scope, parent }) => parent.addChild(scope.use(new Sprite())),
    ways: {
      dispose: { end: value => value.dispose() },
      'its container is disposed': { endAll: ({ parent }) => parent.dispose(), alsoEnds: 1 },
      'its container is removed and disposed': {
        endAll({ engine, parent }) {
          engine.stage.addChild(parent);
          engine.stage.removeChild(parent);
          parent.dispose();
        },
        alsoEnds: 1
      }
    }
  },
  {
    kind: 'Bitmap',
    prepare: async ({ scope, acquire }) => ({ lease: scope.use(await acquire()) }),
    make: ({ scope, lease }) => scope.use(new Bitmap(lease)),
    ways: { dispose: { end: value => value.dispose() } }
  },
  {
    kind: 'NineSliceBitmap',
    prepare: async ({ scope, acquire }) => ({ lease: scope.use(await acquire()) }),
    make: ({ scope, lease }) =>
      scope.use(
        new NineSliceBitmap(lease, { width: 12, height: 16, insets: { left: 2, top: 2, right: 2, bottom: 2 } })
      ),
    ways: { dispose: { end: value => value.dispose() } }
  },
  {
    kind: 'Mesh2D',
    prepare: async ({ scope, acquire }) => ({
      lease: scope.use(await acquire()),
      geometry: createTexturedGeometry2D({
        positions: new Float64Array([0, 0, 8, 0, 0, 8]),
        uvs: new Float64Array([0, 0, 1, 0, 0, 1]),
        lightColors: new Float64Array(12).fill(1),
        indices: new Uint16Array([0, 1, 2])
      })
    }),
    make: ({ scope, lease, geometry }) => scope.use(new Mesh2D(lease, geometry)),
    ways: { dispose: { end: value => value.dispose() } }
  },
  {
    kind: 'AssetLease',
    make: async ({ scope, acquire }) => scope.use(await acquire()),
    ways: {
      release: { end: value => value.release() },
      'its manager is closed': { endAll: ({ engine }) => engine.assets.dispose() }
    }
  },
  {
    kind: 'a value of the application that reports its end',
    make({ scope }) {
      const value = {
        ended: false,
        dispose() {
          if (this.ended) return;
          this.ended = true;
          scope.forget(this);
        }
      };
      return scope.use(value);
    },
    ways: { dispose: { end: value => value.dispose() }, forget: { end: (value, { scope }) => scope.forget(value) } }
  }
];

// A paragraph provider that is never asked for a picture: a paragraph without a request prepares nothing.
const PARAGRAPH_PROVIDER = Object.freeze({
  identity: 'unit.scope-holdings.v1',
  async prepare() {
    throw new Error('no paragraph is prepared in these cases');
  }
});

/** The factories of custom 2D shaders, and a shader that they share. */
async function shaderFactories() {
  const { createShader2D, createShaderFilter2D, createShaderMaterial2D } = await import('@egret/engine/shader2d');
  const shader = createShader2D({
    name: 'same',
    fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color; }'
  });
  return { createShaderFilter2D, createShaderMaterial2D, shader };
}

// List 1 of the completeness check below: the factories that take a scope and whose values leave it when they end,
// by the name the check gives each, with every way their values can end. `settle` runs after every value was asked
// to end, for the ways that end with the clock; `finish` runs after the scope closed.
const LEAVES_WHEN_IT_ENDS = {
  'engine/renderTexture2D#createRenderTexture2D': {
    async withEngine(run) {
      const { pressureWebGL2 } = await import('../fixtures/texture-pressure.mjs');
      await pressureWebGL2({}, ({ engine, diagnostics }) => run({ engine, diagnostics }));
    },
    make: ({ engine, scope }) => createRenderTexture2D(engine, scope),
    ways: { dispose: { end: value => value.dispose() }, display: { end: value => value.display.dispose() } }
  },
  'engine/bitmapCache2D#cacheAsBitmap': {
    prepare: ({ engine }) => ({ inputs: engine.createScope() }),
    make: ({ engine, scope, inputs }) => cacheAsBitmap(engine, scope, inputs.use(new Sprite())),
    ways: { dispose: { end: value => value.dispose() } }
  },
  'engine/time/gameClockTypes#GameClock.onTick': {
    make: ({ engine, scope }) => engine.clock.onTick(scope, () => undefined),
    ways: { dispose: { end: value => value.dispose() } }
  },
  'engine/core/Engine#Engine.createTween': {
    make: ({ engine, scope }, options = {}) =>
      engine.createTween(scope, { from: 0, to: 1, durationSeconds: 0.25, onUpdate: () => undefined, ...options }),
    ways: {
      'dispose before it starts': { end: value => value.dispose() },
      'stop before it starts': { end: value => value.stop() },
      'dispose while it runs': { start: value => value.start(), end: value => value.dispose() },
      'stop while it is paused': {
        start(value) {
          value.start();
          value.pause();
        },
        end: value => value.stop()
      },
      'it completes': {
        start: value => value.start(),
        settle: ({ clock }) => assert.deepEqual(clock.advance(0.5), [])
      },
      'its update fails': {
        options: {
          onUpdate() {
            throw new Error('update failure');
          }
        },
        start: value => value.start(),
        // The clock stops a tick at the first failure, so each tick ends one tween.
        settle: ({ clock }) => assert.equal(clock.advance(16).length, 64)
      },
      'its completion fails': {
        options: {
          onComplete() {
            throw new Error('completion failure');
          }
        },
        start: value => value.start(),
        settle: ({ clock }) => assert.equal(clock.advance(16).length, 64)
      }
    }
  },
  'engine/time/timer#createTimer': {
    make: ({ engine, scope }) => createTimer(engine, scope, 0.125, 2),
    ways: {
      'stop while it runs': { start: value => value.start(), end: value => value.stop() },
      'reset while it runs': { start: value => value.start(), end: value => value.reset() },
      'it completes': {
        start: value => value.start(),
        settle: ({ clock }) => assert.deepEqual(clock.advance(0.5), [])
      },
      'it is restarted, then completes': {
        start: value => value.start().stop().start(),
        settle: ({ clock }) => assert.deepEqual(clock.advance(0.5), [])
      }
    }
  },
  'engine/time/timer#after': {
    make: ({ engine, scope }) => after(engine, scope, 0.125, () => {}),
    ways: {
      cancel: { end: value => value.cancel() },
      'it fires': { settle: ({ clock }) => assert.deepEqual(clock.advance(0.5), []) }
    }
  },
  'engine/time/motion#animate': {
    make: ({ engine, scope }) => animate(engine, scope, { x: 0 }).to({ x: 1 }, 0.125).wait(0.125).to({ x: 0 }, 0.125),
    ways: {
      'stop while it runs': { start: value => value.start(), end: value => value.stop() },
      'stop while it is paused': {
        start(value) {
          value.start();
          value.pause();
        },
        end: value => value.stop()
      },
      'it finishes': { start: value => value.start(), settle: ({ clock }) => assert.deepEqual(clock.advance(1), []) }
    }
  },
  'engine/text/textField#createTextField': {
    async prepare({ engine }) {
      const text = await import('@egret/engine/text');
      return {
        createTextField: text.createTextField,
        cache: text.createTextRasterCache(engine.assets, { provider: literalProvider().provider })
      };
    },
    make: ({ engine, scope, createTextField, cache }) => createTextField(engine, scope, cache),
    ways: { dispose: { end: value => value.dispose() } },
    finish: ({ cache }) => cache.dispose()
  },
  'engine/web/gestures#createGestures': {
    async prepare({ engine }) {
      const { createPointerInput } = await import('@egret/engine/input');
      const { createGestures } = await import('@egret/engine/web/gestures');
      const inputs = engine.createScope(),
        target = inputs.use(new Sprite());
      return { createGestures, target, input: createPointerInput({ engine, scope: inputs, width: 100, height: 100 }) };
    },
    make: ({ engine, scope, createGestures, target, input }) =>
      createGestures({ engine, scope, input, target, onHold: () => undefined }),
    ways: { dispose: { end: value => value.dispose() } }
  },
  'engine/web/gestures#createDragAndDrop': {
    async prepare({ engine }) {
      const { createPointerInput } = await import('@egret/engine/input');
      const { createDragAndDrop } = await import('@egret/engine/web/gestures');
      const inputs = engine.createScope(),
        layer = inputs.use(new Sprite());
      return {
        createDragAndDrop,
        layer,
        input: createPointerInput({ engine, scope: inputs, width: 100, height: 100 })
      };
    },
    make: ({ engine, scope, createDragAndDrop, layer, input }) => createDragAndDrop({ engine, scope, input, layer }),
    ways: { dispose: { end: value => value.dispose() } }
  },
  'engine/web/shader2d/shaderMaterial2D#createShaderMaterial2D': {
    prepare: () => shaderFactories(),
    make: ({ scope, createShaderMaterial2D, shader }) => createShaderMaterial2D(scope, { shader }),
    ways: { dispose: { end: value => value.dispose() } }
  },
  'engine/web/shader2d/shaderMaterial2D#createShaderFilter2D': {
    prepare: () => shaderFactories(),
    make: ({ scope, createShaderFilter2D, shader }) => createShaderFilter2D(scope, { shader }),
    ways: { dispose: { end: value => value.dispose() } }
  },
  'engine/paragraph#createParagraph': {
    async prepare({ engine }) {
      const paragraph = await import('@egret/engine/paragraph');
      return {
        createParagraph: paragraph.createParagraph,
        cache: paragraph.createParagraphCache(engine.assets, { provider: PARAGRAPH_PROVIDER })
      };
    },
    make: ({ engine, scope, createParagraph, cache }) => createParagraph(engine, scope, cache),
    ways: { dispose: { end: value => value.dispose() } },
    finish: ({ cache }) => cache.dispose()
  }
};

// List 2: the functions and methods that take a scope and register nothing that can end before it.
const ENDS_ONLY_WITH_ITS_SCOPE = {
  'engine/ui/textEditorTypes#UiTextEditor.prepare':
    'a leaf callback the UI calls with its own context; the editor registers through createUiTextEditor (list 3)',
  'engine/ui/types#UiLeafContent.prepare':
    'a callback the application writes; it receives a scope and is not a factory',
  'engine/ui/types#UiLeafContent.onAttach':
    'a callback the application writes; it receives a scope and is not a factory',
  'engine/ui/types#VirtualDataSource.bind':
    'a callback the application writes; it receives a scope and is not a factory',
  'engine/web/skin/ui#createSkinUi':
    'an interface lasts as long as its game: it registers one watch of the clock, which looks at the size of the screen',
  'engine/web/skin/ui#SkinUi.constructor': 'what createSkinUi calls',
  'engine/web/play/BrowserPlay#PlayOptions.setup':
    'a callback the application writes; it receives the game and its scope',
  'engine/web/play/BrowserPlay#PlayOptions.update':
    'a callback the application writes; it receives the game and its scope',
  'engine/web/play/BrowserPlay#PlayOptions.arrange':
    'a callback the application writes; it receives the game and its scope',
  'engine/web/world3d/BrowserPlay3D#Play3DAttachedOptions.world':
    'a callback the application writes; it receives the game and its scope',
  'runtime/ui/displayCommit#UiDisplayOperations.validateContent': 'reads the owner of the content and registers nothing'
};

// List 3: the factories whose values can end before their scope and are still held until it closes, because their
// files belong to a later change. Each row names the file and the function where the value becomes terminal; that
// function calls `scope.forget(value)` through the captured intrinsic, and the row then moves to list 1.
const PENDING_MIGRATION = {
  'engine/animation/sequenceController#createSequenceController': {
    file: 'packages/engine/src/animation/sequenceController.ts',
    retire: 'retire (the player and the handle registered at createController)'
  },
  'engine/animation/sequenceResetSlot#createSequenceResetSlot': {
    file: 'packages/engine/src/animation/sequenceResetSlot.ts',
    retire: 'release (the slot, and each successor bitmap of a reset)'
  },
  'engine/content/contentTypes#ContentLoader.load': {
    file: 'packages/engine/src/content/contentLoader.ts',
    retire: 'retire (the content group)'
  },
  'engine/content/fontContentTypes#FontContentLoader.load': {
    file: 'packages/engine/src/content/fontContentLoader.ts',
    retire: 'the font content group terminal path (registered in load)'
  },
  'engine/core/Engine#Engine.captureBitmapBindings': {
    file: 'packages/engine/src/assets/bitmapBindingTicket.ts',
    retire: 'dispose (the ticket record)'
  },
  'engine/core/Engine#Engine.createAssetGroup': {
    file: 'packages/engine/src/assets/assetGroup.ts',
    retire: 'terminate'
  },
  'engine/core/Engine#Engine.createBitmapResourceSlot': {
    file: 'packages/engine/src/assets/bitmapResourceSlot.ts',
    retire: 'retire'
  },
  'engine/core/Engine#Engine.createManifestGroup': {
    file: 'packages/engine/src/assets/manifestAssetGroup.ts',
    retire: 'terminate'
  },
  'engine/core/Engine#Engine.createSequencePlayback': {
    file: 'packages/engine/src/sequence/sequencePlayback.ts',
    retire: 'retire (the player and the handle)'
  },
  'engine/core/Engine#Engine.prepareDisplaySubtree': {
    file: 'packages/engine/src/core/displaySubtreeTicket.ts',
    retire: 'the ticket dispose and consumption (registered in prepare)'
  },
  'engine/core/Engine#Engine.watchDisplayRevision': {
    file: 'packages/engine/src/core/Engine.ts',
    retire: 'the display revision watch dispose (registered in watchDisplayRevision)'
  },
  'engine/input/bitmapButton#createBitmapButton': {
    file: 'packages/engine/src/input/bitmapButton.ts',
    retire: 'retire (the sheet, the display and the facade)'
  },
  'engine/input/hoverInput#createHoverInput': { file: 'packages/engine/src/input/hoverInput.ts', retire: 'retire' },
  'engine/input/keyboardInput#createKeyboardInput': {
    file: 'packages/engine/src/input/keyboardInput.ts',
    retire: 'retire'
  },
  'engine/input/pointerInput#createPointerInput': {
    file: 'packages/engine/src/input/pointerInput.ts',
    retire: 'retire'
  },
  'engine/web/input/MouseInput#createMouseInput': {
    file: 'packages/engine/src/input/mouseInput.ts',
    retire: 'retire'
  },
  'engine/web/input/BrowserHoverInput#createBrowserHoverInput': {
    file: 'packages/engine/src/input/hoverInput.ts',
    retire: 'retire (through createHoverInput)'
  },
  'engine/web/input/BrowserKeyboardInput#createBrowserKeyboardInput': {
    file: 'packages/engine/src/input/keyboardInput.ts',
    retire: 'retire (through createKeyboardInput)'
  },
  'engine/web/input/BrowserPointerInput#createBrowserPointerInput': {
    file: 'packages/engine/src/input/pointerInput.ts',
    retire: 'retire (through createPointerInput)'
  },
  'engine/ui/uiRoot#createUiRoot': {
    file: 'packages/engine/src/ui/uiRoot.ts',
    retire: 'the root dispose (registered in createUiRoot), and the layers of ui/layers.ts'
  },
  'engine/ui/textEditor#createUiTextEditor': {
    file: 'packages/engine/src/ui/textEditor.ts',
    retire: 'the editor dispose and its binding wrapper'
  },
  'engine/ui/gameViewScroll#createPlayViewScrolls': {
    file: 'packages/engine/src/ui/gameViewScroll.ts',
    retire: 'registers through the UI and input factories it calls; moves with them'
  },
  'engine/ui/gameViewSession#createPlayViewSession': {
    file: 'packages/engine/src/ui/gameViewSession.ts',
    retire: 'registers through the UI and input factories it calls; moves with them'
  },
  'engine/web/game/BrowserGame#BrowserGame.createLabel': {
    file: 'packages/engine/web/game/browserGameLabels.ts',
    retire: "the label's display dispose (registered in createLabel)"
  },
  'engine/web/game/BrowserGame#BrowserGame.createAtlasLabel': {
    file: 'packages/engine/web/game/browserGameLabels.ts',
    retire: "the label's display dispose (registered in createAtlasLabel)"
  },
  'engine/web/game/BrowserGame#BrowserGame.createGlyphFont': {
    file: 'packages/engine/web/game/browserGameGlyphFont.ts',
    retire: 'the glyph font dispose and its painted leases'
  },
  'engine/web/game/BrowserGame#BrowserGame.createParagraphLabel': {
    file: 'packages/engine/web/game/browserGameParagraph.ts',
    retire: "the paragraph label's dispose"
  },
  'engine/web/paragraph/CanvasKitFontSetProvider#CanvasKitFontSetProvider.load': {
    file: 'packages/engine/src/content/fontContentLoader.ts',
    retire: 'registers through FontContentLoader.load; moves with it'
  },
  'engine/web/paragraph/editorFonts#BrowserEditorFontProvider.load': {
    file: 'packages/engine/web/paragraph/editorFonts.ts',
    retire: 'retire and finish (the owner registration of load)'
  },
  'engine/web/paragraph/editorFonts#EditorParagraphFontLoader.load': {
    file: 'packages/engine/web/paragraph/editorFonts.ts',
    retire: 'retire and finish (the owner registration of load)'
  },
  'engine/web/paragraph/editorFonts#createBrowserEditorFontProvider': {
    file: 'packages/engine/web/paragraph/editorFonts.ts',
    retire: 'the provider dispose (registered with its owner scope)'
  },
  'engine/web/world3d/World3DView#createWorld3DView': {
    file: 'packages/engine/web/world3d/World3DView.ts',
    retire: 'dispose (the view registers itself in its constructor)'
  },
  'engine/web/world3d/World3DView#World3DView.constructor': {
    file: 'packages/engine/web/world3d/World3DView.ts',
    retire: 'dispose (the view registers itself in its constructor)'
  },
  'runtime/ui/displayCommit#UiDisplayOperations.createWrapper': {
    file: 'packages/runtime/src/ui/displayCommit.ts',
    retire: 'the managed wrapper cleanup of ui/managedState.ts'
  },
  'spine/display#createSpineDisplay': { file: 'packages/spine/src/display.ts', retire: 'the display dispose' },
  'spine/instance#createSpineInstance': {
    file: 'packages/spine/src/loader.ts',
    retire: 'unown (the instance registration of the loader)'
  },
  'spine/loader#createSpineContentLoader': {
    file: 'packages/spine/src/loader.ts',
    retire: 'the content group terminal path and unown'
  },
  'spine/types#SpineContentLoader.load': {
    file: 'packages/spine/src/loader.ts',
    retire: 'the content group terminal path'
  },
  'spine/web#createManifestSpineContentLoader': {
    file: 'packages/spine/src/loader.ts',
    retire: 'the content group terminal path and unown'
  },
  'spine/resetSlot#createSpineResetSlot': { file: 'packages/spine/src/resetSlot.ts', retire: 'the slot release' }
};

const COUNT = 64;
/** Reads the count, makes 64 values, ends each in one way, and requires the count to be the first reading again. */
async function countCase(row, wayName, way) {
  await (row.withEngine ?? withEngine)(async ({ engine, clock, diagnostics }) => {
    const scope = engine.createScope();
    const context = { engine, scope, clock, acquire: textureType(engine) };
    Object.assign(context, await row.prepare?.(context));
    const first = scope.size;
    const values = [];
    for (let index = 0; index < COUNT; index++) values.push(await row.make(context, way.options));
    for (const value of values) way.start?.(value, context);
    assert.ok(scope.size >= first + COUNT, wayName + ': the scope lost a value that still lives');
    for (const value of values) way.end?.(value, context);
    way.endAll?.(context);
    way.settle?.(context);
    const expected = first - (way.alsoEnds ?? 0);
    assert.equal(scope.size, expected, wayName + ': the scope still holds values that ended');
    // Ending again, or closing, finds nothing more to do.
    for (const value of values) way.end?.(value, context);
    assert.equal(scope.size, expected);
    scope.dispose();
    assert.equal(scope.size, 0);
    await row.finish?.(context);
    assert.deepEqual(
      diagnostics.filter(diagnostic => diagnostic.code.startsWith('SCOPE_')),
      []
    );
  });
}

for (const row of GIVEN_KINDS)
  for (const [wayName, way] of Object.entries(row.ways))
    test('SH20 count: ' + row.kind + ' leaves its scope: ' + wayName, () => countCase(row, wayName, way));
for (const [key, row] of Object.entries(LEAVES_WHEN_IT_ENDS))
  for (const [wayName, way] of Object.entries(row.ways))
    test('SH21 count: what ' + key + ' makes leaves its scope: ' + wayName, () => countCase(row, wayName, way));

test('SH30 the audit loops, as counts: a scope does not grow with what has ended', () =>
  withEngine(async ({ engine, clock }) => {
    // One delayed call a frame for a minute of frames.
    const delays = engine.createScope();
    let fired = 0,
      afterFirst;
    for (let frame = 0; frame < 3600; frame++) {
      after(engine, delays, 0.125, () => fired++);
      assert.deepEqual(clock.advance(0.125), []);
      afterFirst ??= delays.size;
    }
    assert.equal(fired, 3600);
    assert.equal(delays.size, afterFirst);
    assert.equal(delays.size, 0);

    // A looping motion for 2,000 game seconds: one tween a step.
    const moving = engine.createScope();
    const box = { x: 0 };
    const motion = animate(engine, moving, box).to({ x: 10 }, 0.125).to({ x: 0 }, 0.125).loop().start();
    assert.deepEqual(clock.advance(0.25), []);
    const afterCycle = moving.size;
    assert.deepEqual(clock.advance(2000), []);
    assert.equal(motion.state, 'running');
    assert.equal(moving.size, afterCycle);
    // The step that runs now: its tween and that tween's clock subscription.
    assert.equal(afterCycle, 2);
    motion.stop();
    assert.equal(moving.size, 0);

    // 10,000 sprites used and disposed.
    const sprites = engine.createScope();
    for (let index = 0; index < 10000; index++) {
      const sprite = sprites.use(new Sprite());
      sprite.graphics.beginFill(0xff0000, 1).drawRect(0, 0, 10, 10);
      sprite.dispose();
      if (index === 0) assert.equal(sprites.size, 0);
    }
    assert.equal(sprites.size, 0);

    // 1,000 leases made and released.
    const leases = engine.createScope();
    const acquire = textureType(engine);
    for (let index = 0; index < 1000; index++) {
      const lease = leases.use(await acquire());
      lease.release();
      if (index === 0) assert.equal(leases.size, 0);
    }
    assert.equal(leases.size, 0);
  }));

// The completeness check reads the built declarations of every public entry of the five packages. It lists each
// exported function, method, constructor and function-valued member that takes a Scope, directly or as a member of
// an options type, by `<package>/<declaration file>#<Container>.<member>` or `#<function>`.
const ROOT = path.resolve(import.meta.dirname, '../..');
const PACKAGES = ['contracts', 'runtime', 'engine', 'project', 'spine'];

/** The declaration text without its comments, which may hold braces and parentheses. */
function withoutComments(text) {
  let out = '',
    index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '"' || char === "'" || char === '`') {
      const end = text.indexOf(char, index + 1);
      out += text.slice(index, end + 1);
      index = end + 1;
    } else if (text.startsWith('/*', index)) index = text.indexOf('*/', index + 2) + 2;
    else if (text.startsWith('//', index)) {
      const end = text.indexOf('\n', index);
      index = end < 0 ? text.length : end;
    } else {
      out += char;
      index++;
    }
  }
  return out;
}

/** The index of the bracket that closes the one at `start`. */
function closing(text, start, open, close) {
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === open) depth++;
    else if (text[index] === close && --depth === 0) return index;
  }
  throw new Error('unbalanced declaration text');
}

/** The members of a braced body or the parameters of a list, split at the top level. */
function topLevel(body) {
  const parts = [];
  let depth = 0,
    current = '';
  for (let index = 0; index < body.length; index++) {
    const char = body[index];
    if ('({[<'.includes(char)) depth++;
    // The '>' of an arrow closes nothing.
    if (')}]'.includes(char) || (char === '>' && body[index - 1] !== '=')) depth--;
    if ((char === ';' || char === ',' || char === '\n') && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

const SCOPE_MEMBER = /^(?:readonly\s+)?[\w$]+\??\s*:\s*Scope(?:\s*\|\s*undefined)?$/;

function scopeTakers() {
  const manifests = new Map(
    PACKAGES.map(name => {
      const dir = path.join(ROOT, 'packages', name);
      return [name, { dir, json: JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) }];
    })
  );
  const typesOf = target => (typeof target === 'string' ? target : target?.types);
  const resolve = (pkg, from, specifier) => {
    if (specifier.startsWith('.'))
      return { pkg, file: path.resolve(path.dirname(from), specifier.replace(/\.js$/, '.d.ts')) };
    if (specifier.startsWith('#')) {
      const { dir, json } = manifests.get(pkg);
      return { pkg, file: path.join(dir, typesOf(json.imports[specifier])) };
    }
    // Another package: its own public entries are read as roots.
    return undefined;
  };
  const files = new Map();
  const load = (pkg, file) => {
    let entry = files.get(file);
    if (entry === undefined) {
      entry = {
        pkg,
        file,
        text: withoutComments(fs.readFileSync(file, 'utf8')),
        requested: new Set(),
        local: new Set()
      };
      files.set(file, entry);
    }
    return entry;
  };
  // Which names of each file are public: everything an entry exports, followed through re-exports.
  const work = [];
  const request = (pkg, file, name) => {
    const entry = load(pkg, file);
    if (entry.requested.has(name) || entry.requested.has('*')) return;
    entry.requested.add(name);
    work.push(entry);
  };
  for (const [pkg, { dir, json }] of manifests)
    for (const target of Object.values(json.exports)) {
      const types = typesOf(target);
      if (typeof types === 'string' && types.endsWith('.d.ts')) request(pkg, path.join(dir, types), '*');
    }
  const bindings = list =>
    list
      .split(',')
      .map(part => part.trim().replace(/^type\s+/, ''))
      .filter(Boolean)
      .map(part => {
        const [original, alias = original] = part.split(/\s+as\s+/);
        return { original, alias };
      });
  while (work.length > 0) {
    const entry = work.pop();
    const { pkg, file, text, requested } = entry;
    const wants = name => requested.has('*') || requested.has(name);
    const imports = new Map();
    for (const match of text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"]([^'"]+)['"]/g))
      for (const { original, alias } of bindings(match[1])) imports.set(alias, { specifier: match[2], original });
    for (const match of text.matchAll(/export\s+\*\s+from\s+['"]([^'"]+)['"]/g)) {
      const target = resolve(pkg, file, match[1]);
      if (target !== undefined) request(target.pkg, target.file, '*');
    }
    for (const match of text.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}(?:\s+from\s+['"]([^'"]+)['"])?/g))
      for (const { original, alias } of bindings(match[1])) {
        if (!wants(alias)) continue;
        const via = match[2] !== undefined ? { specifier: match[2], original } : imports.get(original);
        if (via === undefined) {
          entry.local.add(original);
          continue;
        }
        const target = resolve(pkg, file, via.specifier);
        if (target !== undefined) request(target.pkg, target.file, via.original);
      }
  }
  // Parameter types may be declared in files that export nothing public: read every file the others import.
  for (const pending = [...files.values()]; pending.length > 0; ) {
    const { pkg, file, text } = pending.pop();
    for (const match of text.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      const target = resolve(pkg, file, match[1]);
      if (target !== undefined && !files.has(target.file)) pending.push(load(target.pkg, target.file));
    }
  }
  // Named types with a top-level member of type Scope, also through `extends`; and every declared function.
  const scopeTypes = new Set(),
    bases = [],
    functions = new Map();
  for (const { text } of files.values()) {
    for (const match of text.matchAll(
      /(?:interface\s+([A-Za-z_$][\w$]*)([^{]*)|type\s+([A-Za-z_$][\w$]*)(?:<[^=]*>)?\s*=\s*)\{/g
    )) {
      const open = match.index + match[0].length - 1;
      if (topLevel(text.slice(open + 1, closing(text, open, '{', '}'))).some(member => SCOPE_MEMBER.test(member)))
        scopeTypes.add(match[1] ?? match[3]);
      const extended = /extends\s+(.*)$/s.exec(match[2] ?? '')?.[1];
      if (extended !== undefined)
        bases.push([match[1], [...extended.matchAll(/(?:^|,)\s*(?:Readonly<)?([A-Za-z_$][\w$]*)/g)].map(m => m[1])]);
    }
    for (const match of text.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*(?:<[^(]*>)?\(/g)) {
      const open = match.index + match[0].length - 1;
      functions.set(match[1], text.slice(open + 1, closing(text, open, '(', ')')));
    }
  }
  for (let grew = true; grew; ) {
    grew = false;
    for (const [name, list] of bases)
      if (!scopeTypes.has(name) && list.some(base => scopeTypes.has(base))) {
        scopeTypes.add(name);
        grew = true;
      }
  }
  const takesScope = parameters =>
    topLevel(parameters).some(parameter => {
      const type = parameter
        .slice(parameter.indexOf(':') + 1)
        .trim()
        .replace(/\s*\|\s*undefined$/, '');
      if (type === 'Scope') return true;
      if (type.startsWith('{')) return topLevel(type.slice(1, -1)).some(member => SCOPE_MEMBER.test(member));
      const named = /^(?:Readonly<)?([A-Za-z_$][\w$]*)/.exec(type)?.[1];
      return named !== undefined && scopeTypes.has(named);
    });
  const found = new Set();
  for (const { pkg, file, text, requested, local } of files.values()) {
    if (requested.size === 0 && local.size === 0) continue;
    // Keys use forward slashes on every platform, as the lists do.
    const relative = path
      .relative(path.join(ROOT, 'packages', pkg, 'dist'), file)
      .split(path.sep)
      .join('/');
    const prefix = pkg + '/' + relative.replace(/\.d\.ts$/, '');
    const isPublic = (name, exported) => (requested.has('*') && exported) || requested.has(name) || local.has(name);
    const declaration =
      /(^|\n)(export\s+)?(?:declare\s+)?(?:abstract\s+)?(function|class|interface|type|const|let)\s+([A-Za-z_$][\w$]*)/g;
    let match;
    while ((match = declaration.exec(text)) !== null) {
      const [, , exported, kind, name] = match;
      if (!isPublic(name, exported !== undefined)) continue;
      const after = match.index + match[0].length;
      if (kind === 'function') {
        const open = text.indexOf('(', after);
        if (takesScope(text.slice(open + 1, closing(text, open, '(', ')')))) found.add(prefix + '#' + name);
        continue;
      }
      const brace = text.indexOf('{', after),
        end = text.indexOf(';', after);
      if (kind === 'const' || kind === 'let' || (kind === 'type' && (brace < 0 || end < brace))) {
        const head = text.slice(after, end);
        // A value declared as `typeof` a function takes what that function takes.
        const alias = /^\s*:\s*typeof\s+(?:[\w$]+\.)*([\w$]+)\s*$/.exec(head)?.[1];
        const open = text.indexOf('(', after);
        const parameters =
          alias !== undefined
            ? functions.get(alias)
            : open >= 0 && open < end
              ? text.slice(open + 1, closing(text, open, '(', ')'))
              : undefined;
        if (parameters !== undefined && takesScope(parameters)) found.add(prefix + '#' + name);
        continue;
      }
      const close = closing(text, brace, '{', '}');
      for (const member of topLevel(text.slice(brace + 1, close))) {
        const head =
          /^(?:(?:readonly|static|public|protected|abstract)\s+)*(constructor|new|[A-Za-z_$][\w$]*)?\??\s*(?::\s*)?(?:<[^()]*>\s*)?\(/.exec(
            member
          );
        if (head === null) continue;
        const open = head[0].length - 1;
        if (takesScope(member.slice(open + 1, closing(member, open, '(', ')'))))
          found.add(prefix + '#' + name + '.' + (head[1] ?? '(call)'));
      }
      declaration.lastIndex = close;
    }
  }
  return found;
}

test('SH40 every public function or method that takes a scope is in exactly one of the three lists', () => {
  const lists = { LEAVES_WHEN_IT_ENDS, ENDS_ONLY_WITH_ITS_SCOPE, PENDING_MIGRATION };
  const listed = new Map();
  for (const [list, rows] of Object.entries(lists))
    for (const key of Object.keys(rows)) {
      assert.equal(listed.get(key), undefined, key + ' is in ' + listed.get(key) + ' and in ' + list);
      listed.set(key, list);
    }
  for (const [key, reason] of Object.entries(ENDS_ONLY_WITH_ITS_SCOPE))
    assert.ok(typeof reason === 'string' && reason.length > 0, key + ' needs its reason');
  for (const [key, row] of Object.entries(PENDING_MIGRATION)) {
    assert.ok(fs.existsSync(path.join(ROOT, row.file)), key + ': ' + row.file + ' does not exist');
    assert.ok(typeof row.retire === 'string' && row.retire.length > 0, key + ' needs the function to change');
  }
  const found = scopeTakers();
  // A new factory needs its decision, and a row whose declaration went away is stale.
  assert.deepEqual(
    [...found].filter(key => !listed.has(key)).sort(),
    [],
    'public functions that take a scope and are in no list'
  );
  assert.deepEqual(
    [...listed.keys()].filter(key => !found.has(key)).sort(),
    [],
    'listed names that no public declaration has'
  );
});
