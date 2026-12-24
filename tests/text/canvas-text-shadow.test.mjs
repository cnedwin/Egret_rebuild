// SPDX-License-Identifier: Apache-2.0
// A text shadow through the public cache, a genuine Engine and the Canvas provider over test-owned Canvas doubles: the
// ink and raster it adds, the canvas state it is painted with at two densities, its key, and what is refused. These
// doubles are CPU boundary controls; their bytes are neither glyph nor native pixels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { release, errorIs } from './text-raster-public-helpers.mjs';
import { realm, factory, setup, wcRequest } from './canvas-text-provider-double-helpers.mjs';

const SHADOW = Object.freeze({ color: 0x102030, alpha: 0.5, offsetX: 3, offsetY: 4, blur: 2 });

test('TS01 a shadow widens the ink and the raster by its offset and three deviations of its blur, the same at any density', async t => {
  const native = realm(t),
    provider = (await factory())();
  assert.equal(provider.supportsShadow, true);
  // Without a shadow: ink -1..7 by 16..22, a raster of 12 by 10.
  for (const [density, raster, away, bytes] of [
    [1, [-3, 14, 18, 17], 34, 1224],
    [2, [-4, 30, 32, 30], 48, 3840]
  ]) {
    const base = await setup(t, provider),
      result = await base.cache.acquire(wcRequest({ density, shadow: SHADOW }));
    assert.deepEqual(result.metrics.inkBounds, { x: -1, y: 16, width: 14, height: 13 }, 'the shadow ends at 7 + 3 + 3');
    assert.equal(result.metrics.lines[0].advance, 8, 'the advance is the text alone');
    const placement = result.metrics.raster;
    assert.deepEqual([placement.pixelLeft, placement.pixelTop, placement.width, placement.height], raster);
    assert.equal(base.state.rasterContexts[0].reservedImageBytes, bytes, 'the bytes charged hold the shadow');
    const [shadowPass, glyphs] = native.fills.slice(-2);
    // The shadow pass draws the glyphs a raster away and throws their shadow back, scaled by the density.
    assert.deepEqual(
      [
        shadowPass.state.shadowColor,
        shadowPass.state.shadowBlur,
        shadowPass.state.shadowOffsetX,
        shadowPass.state.shadowOffsetY
      ],
      ['#102030', 2 * density, 3 * density + away, 4 * density]
    );
    assert.deepEqual(shadowPass.transform, [density, 0, 0, density, -raster[0] - away, -raster[1]]);
    // Then the glyphs, with no shadow of their own, where they belong.
    assert.deepEqual(
      [glyphs.state.shadowColor, glyphs.state.shadowBlur, glyphs.state.shadowOffsetX, glyphs.state.shadowOffsetY],
      ['rgba(0, 0, 0, 0)', 0, 0, 0]
    );
    assert.deepEqual(glyphs.transform, [density, 0, 0, density, -raster[0], -raster[1]]);
    assert.deepEqual([glyphs.state.globalAlpha, glyphs.state.globalCompositeOperation], [1, 'source-over']);
    // Between them the opaque shadow is made half transparent, over the whole raster and nothing else.
    const id = shadowPass.canvas.id,
      ops = native.events.filter(event => event[1] === id && (event[0] === 'fill' || event[0] === 'fillRect'));
    assert.deepEqual(
      ops.map(event => (event[0] === 'fill' ? 'fill' : event.slice(2))),
      ['fill', [0, 0, raster[2], raster[3], 'destination-in', 0.5], 'fill']
    );
    release(result);
    await base.cache.whenIdle();
  }
});

test('TS02 a shadow is part of the key: equal shadows share a raster, any change makes another, and alpha 0 is none', async t => {
  realm(t);
  const provider = (await factory())(),
    base = await setup(t, provider);
  const plain = await base.cache.acquire(wcRequest()),
    shadowed = await base.cache.acquire(wcRequest({ shadow: SHADOW })),
    again = await base.cache.acquire(wcRequest({ shadow: { ...SHADOW } }));
  assert.notEqual(shadowed.lease.value, plain.lease.value);
  assert.equal(again.lease.value, shadowed.lease.value);
  const held = [plain, shadowed, again];
  for (const change of [{ color: 0x102031 }, { alpha: 0.6 }, { offsetX: 2 }, { offsetY: 5 }, { blur: 3 }]) {
    const other = await base.cache.acquire(wcRequest({ shadow: { ...SHADOW, ...change } }));
    assert.notEqual(other.lease.value, shadowed.lease.value, JSON.stringify(change));
    held.push(other);
  }
  // Omitted fields are their defaults, and a shadow that cannot be seen keys as no shadow.
  const defaults = await base.cache.acquire(wcRequest({ shadow: { color: 0x102030 } })),
    full = await base.cache.acquire(
      wcRequest({ shadow: { color: 0x102030, alpha: 1, offsetX: 0, offsetY: 0, blur: 0 } })
    ),
    unseen = await base.cache.acquire(wcRequest({ shadow: { ...SHADOW, alpha: 0 } }));
  assert.equal(full.lease.value, defaults.lease.value);
  assert.equal(unseen.lease.value, plain.lease.value);
  assert.deepEqual(unseen.metrics.inkBounds, plain.metrics.inkBounds);
  for (const value of [...held, defaults, full, unseen]) release(value);
  await base.cache.whenIdle();
  assert.equal(base.cache.getStatus().activeCallerLeases, 0);
});

test('TS03 a shadow that is not sound, or one a provider does not paint, is refused before any Canvas work', async t => {
  const native = realm(t),
    provider = (await factory())(),
    base = await setup(t, provider);
  for (const shadow of [
    null,
    1,
    {},
    { color: -1 },
    { color: 0x1000000 },
    { color: 1.5 },
    { color: 0, alpha: 1.5 },
    { color: 0, alpha: '1' },
    { color: 0, offsetX: 513 },
    { color: 0, offsetY: Number.NaN },
    { color: 0, blur: -1 },
    { color: 0, blur: 129 }
  ])
    await assert.rejects(
      base.cache.acquire(wcRequest({ shadow })),
      errorIs('TEXT_REQUEST_INVALID'),
      JSON.stringify(shadow)
    );
  assert.equal(native.canvases.length, 0);
  // A provider that does not say it paints shadows is given none.
  const plain = await setup(
    t,
    provider,
    {},
    {
      decorate: wrapper => {
        delete wrapper.supportsShadow;
      }
    }
  );
  await assert.rejects(plain.cache.acquire(wcRequest({ shadow: SHADOW })), errorIs('TEXT_REQUEST_INVALID'));
  const none = await plain.cache.acquire(wcRequest({ shadow: { ...SHADOW, alpha: 0 } }));
  assert.equal(none.kind, 'image', 'one that cannot be seen is no shadow, and needs no support');
  release(none);
});

test('TS04 a text field keeps the shadow it was given, and its metrics hold it', async t => {
  realm(t);
  const provider = (await factory())(),
    base = await setup(t, provider);
  base.field.setRequest(wcRequest({ shadow: { color: 0, offsetX: -2, offsetY: -2 } }));
  const metrics = await base.field.prepare();
  // Ink -1..7 by -4..2 about the baseline 20, with a sharp shadow two units up and to the left.
  assert.deepEqual(metrics.inkBounds, { x: -3, y: 14, width: 10, height: 8 });
  assert.deepEqual(base.state.requests.at(-1).shadow, { color: 0, alpha: 1, offsetX: -2, offsetY: -2, blur: 0 });
  assert.ok(Object.isFrozen(base.state.requests.at(-1).shadow));
  base.scope.dispose();
  await base.cache.whenIdle();
});

test('TS05 a stroke and a shadow of any size are painted on a canvas that keeps its numbers in single precision', async t => {
  const single = new Set(['shadowBlur', 'shadowOffsetX', 'shadowOffsetY', 'lineWidth']);
  let wrong = 0;
  const native = realm(t),
    strokes = [];
  Object.assign(native.Context.prototype, {
    strokeStyle: '#000000',
    lineJoin: 'miter',
    strokeText() {
      strokes.push(this.lineWidth);
    }
  });
  // What Chromium and Firefox do: a number comes back as the nearest one of single precision.
  for (const key of single)
    Object.defineProperty(native.Context.prototype, key, {
      configurable: true,
      get() {
        return this.values[key] ?? 1;
      },
      set(value) {
        this.values[key] = Math.fround(value) + (value === 0 ? 0 : wrong);
      }
    });
  const provider = (await factory())(),
    base = await setup(t, provider),
    shadow = { color: 0x102030, alpha: 0.35, offsetX: 1.1, offsetY: 2.3, blur: 3.7 };
  for (const density of [1, 1.7, 2.3]) {
    const result = await base.cache.acquire(wcRequest({ density, strokeWidth: 3.72, strokeColor: 0x22aa44, shadow }));
    assert.equal(strokes.at(-1), Math.fround(7.44), `density ${density}`);
    release(result);
  }
  // A canvas that keeps something else still does not do what is asked of it.
  wrong = 0.01;
  await assert.rejects(base.cache.acquire(wcRequest({ density: 3, shadow })), errorIs('TEXT_RASTER_FAILED'));
  await base.cache.whenIdle();
  assert.equal(base.cache.getStatus().activeCallerLeases, 0);
});
