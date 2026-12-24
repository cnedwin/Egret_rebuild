// SPDX-License-Identifier: Apache-2.0
// The image of a mask, the band that smooths an edge, and the geometry of a drawing are worked out in ways that take few
// steps, for the native players that do not compile scripts. Here each is held to the plain way of working it out: every
// sample asked about every triangle, every side and place told by a text of its numbers. They must agree to the last bit.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as egret from '@egret/engine';
import { host } from '../helpers/engine.mjs';

/** Whole numbers below a bound, the same ones in every run. */
function random(seed) {
  let state = seed >>> 0;
  return bound => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * bound);
  };
}
async function withStage(run) {
  const engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope();
  try {
    await run({
      stage: engine.stage,
      node: () => scope.use(new egret.Sprite()),
      frame: () => engine.captureSharedFrame({ width: 512, height: 512 })
    });
  } finally {
    scope.dispose();
    await engine.dispose();
  }
}
/** The one mesh that a frame draws of a node, while nothing else is on the stage. */
function geometryOf({ stage, frame }, node) {
  stage.addChild(node);
  const { geometries } = frame();
  stage.removeChild(node);
  assert.equal(geometries.length, 1);
  return geometries[0];
}

const SAMPLES = 4;
/** The top-left rule: a sample exactly on a side belongs to the triangle on one side of it only. */
function owns(fromX, fromY, toX, toY, area) {
  const dx = toX - fromX,
    dy = toY - fromY,
    sign = area > 0 ? 1 : -1;
  return sign * dy < 0 || (dy === 0 && sign * dx > 0);
}
/** The alpha of each pixel of a mask, with each of its samples asked about each triangle that is near it. */
function plainAlpha({ positions, lightColors, indices }, { x: left, y: top, width, height }, columns, rows) {
  const across = columns * SAMPLES,
    down = rows * SAMPLES,
    sx = across / width,
    sy = down / height,
    cover = new Float32Array(across * down);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]],
      [ax, bx, cx] = [a, b, c].map(i => (positions[2 * i] - left) * sx),
      [ay, by, cy] = [a, b, c].map(i => (positions[2 * i + 1] - top) * sy),
      area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (area === 0) continue;
    for (
      let y = Math.max(0, Math.floor(Math.min(ay, by, cy)));
      y <= Math.min(down - 1, Math.ceil(Math.max(ay, by, cy)));
      y++
    )
      for (
        let x = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
        x <= Math.min(across - 1, Math.ceil(Math.max(ax, bx, cx)));
        x++
      ) {
        const px = x + 0.5,
          py = y + 0.5,
          wa = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area,
          wb = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area,
          wc = 1 - wa - wb;
        if (wa < 0 || wb < 0 || wc < 0) continue;
        if (wa === 0 && !owns(bx, by, cx, cy, area)) continue;
        if (wb === 0 && !owns(cx, cy, ax, ay, area)) continue;
        if (wc === 0 && !owns(ax, ay, bx, by, area)) continue;
        const mixed = wa * lightColors[4 * a + 3] + wb * lightColors[4 * b + 3] + wc * lightColors[4 * c + 3],
          at = y * across + x;
        cover[at] = cover[at] + Math.max(0, Math.min(1, mixed)) * (1 - cover[at]);
      }
  }
  const alpha = new Uint8Array(columns * rows);
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      let sum = 0;
      for (let j = 0; j < SAMPLES; j++)
        for (let i = 0; i < SAMPLES; i++) sum += cover[(row * SAMPLES + j) * across + column * SAMPLES + i];
      alpha[row * columns + column] = Math.round((255 * sum) / (SAMPLES * SAMPLES));
    }
  return alpha;
}
const alphas = [1, 1, 1, 0.5, 0.25];
/** Shapes of many kinds: slivers, sides along the rows and columns of samples, holes, curves, lines, and fading edges. */
const drawings = {
  'triangles that lie over one another': (g, pick) => {
    for (let i = 0; i < 6; i++) {
      g.beginFill(pick(0xffffff), alphas[pick(5)]).moveTo(pick(320) / 8, pick(320) / 8);
      g.lineTo(pick(320) / 8, pick(320) / 8)
        .lineTo(pick(320) / 8, pick(320) / 8)
        .endFill();
    }
  },
  slivers: (g, pick) => {
    for (let i = 0; i < 6; i++) {
      const y = pick(40);
      g.beginFill(0, alphas[pick(5)])
        .moveTo(0, y)
        .lineTo(40, y + pick(5) / 1024)
        .lineTo(40, y + 1 / 256 + pick(9) / 8)
        .endFill();
    }
  },
  'sides along the samples': (g, pick) => {
    const [x, y, w, h] = [pick(80) / 8, pick(80) / 8, 1 + pick(80) / 8, 1 + pick(80) / 8];
    g.beginFill(0)
      .moveTo(x, y)
      .lineTo(x + w, y)
      .lineTo(x + w, y + h)
      .lineTo(x + w / 2, y + h / 2)
      .lineTo(x, y + h)
      .endFill();
    g.beginFill(0, 0.5).moveTo(0, 0).lineTo(20, 20).lineTo(0, 20).endFill();
  },
  'a ring': (g, pick) =>
    g
      .beginFill(0, alphas[pick(5)])
      .drawCircle(20, 20, 18)
      .drawCircle(20 + pick(8), 20, 7)
      .endFill(),
  'a thick line': (g, pick) => {
    g.lineStyle(1 + pick(60) / 10, 0, alphas[pick(5)]).moveTo(5, 5);
    for (let i = 0; i < 5; i++) g.lineTo(pick(400) / 10, pick(400) / 10);
  },
  'a smoothed edge': (g, pick) => {
    g.smoothing = 1 + pick(3) / 2;
    g.beginFill(0)
      .drawRoundRect(4, 4, 20 + pick(20), 16 + pick(20), 12)
      .endFill();
  },
  'a gradient of alphas': (g, pick) => {
    const stops = [0, 0.25 + pick(4) / 8, 1].map(offset => ({ offset, color: 0, alpha: pick(5) / 4 }));
    g.beginLinearGradientFill(0, 0, 30, pick(30), stops).drawCircle(16, 16, 15).endFill();
  }
};

// Break caught: fill a sample that a side only passes by, miss one on a side that the triangle owns, or mix alphas anew.
test('GR01 the image of a mask is what asking every sample about every triangle gives', () =>
  withStage(async stage => {
    let pixels = 0,
      partial = 0;
    for (const [name, draw] of Object.entries(drawings))
      for (let seed = 1; seed <= 12; seed++) {
        const mask = stage.node(),
          group = stage.node();
        draw(mask.graphics, random(seed));
        const geometry = geometryOf(stage, mask);
        group.graphics.beginFill(0xff0000).drawRect(0, 0, 50, 50).endFill();
        group.renderEffect = { shapeMask: mask };
        stage.stage.addChild(group);
        const { commands, pages } = stage.frame(),
          { effect } = commands.find(command => command.reason === 'effect-enter'),
          image = pages[effect.maskPageIndex].source,
          expected = plainAlpha(geometry, effect.maskRect, image.width, image.height),
          actual = egret.copyImageData2DPixels(image);
        stage.stage.removeChild(group);
        for (let i = 0; i < expected.length; i++) {
          const at = `${name} ${seed}, pixel ${i % image.width},${Math.floor(i / image.width)}`;
          if (actual[4 * i + 3] !== expected[i]) assert.fail(`${at}: ${actual[4 * i + 3]} is not ${expected[i]}`);
          if (actual[4 * i] !== 255 || actual[4 * i + 1] !== 255 || actual[4 * i + 2] !== 255)
            assert.fail(`${at} is not white`);
          if (expected[i] > 0 && expected[i] < 255) partial++;
        }
        pixels += expected.length;
      }
    assert.ok(pixels > 100_000 && partial > 10_000, `${pixels} pixels, ${partial} of them covered in part`);
  }));

/** A drawing with the band of `width` around it, with sides and places told by texts, as arrays of single precision. */
function plainBand({ positions, lightColors, uvs, indices }, width) {
  const [P, colors, U, I] = [positions, lightColors, uvs, indices].map(list => [...list]),
    last = I.length,
    places = new Map(),
    sides = new Map(),
    sums = new Map(),
    outer = new Map();
  const same = v => {
    const key = P[2 * v] + ',' + P[2 * v + 1];
    if (!places.has(key)) places.set(key, v);
    return places.get(key);
  };
  for (let i = 0; i < last; i += 3) {
    const t = [same(I[i]), same(I[i + 1]), same(I[i + 2])];
    for (let k = 0; k < 3; k++) {
      const [u, v, w] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]],
        key = Math.min(u, v) + ':' + Math.max(u, v);
      if (sides.has(key)) {
        sides.get(key).times++;
        continue;
      }
      const dx = P[2 * v] - P[2 * u],
        dy = P[2 * v + 1] - P[2 * u + 1],
        length = Math.hypot(dx, dy);
      let [nx, ny] = [dy / length, -dx / length];
      if (nx * (P[2 * w] - P[2 * u]) + ny * (P[2 * w + 1] - P[2 * u + 1]) > 0) [nx, ny] = [-nx, -ny];
      sides.set(key, { u, v, nx, ny, times: 1 });
    }
  }
  const edges = [...sides.values()].filter(side => side.times === 1);
  for (const { u, v, nx, ny } of edges)
    for (const at of [u, v]) {
      const sum = sums.get(at);
      if (sum === undefined) sums.set(at, [nx, ny, nx, ny]);
      else {
        sum[0] += nx;
        sum[1] += ny;
      }
    }
  for (const [at, [sumX, sumY, firstX, firstY]] of sums) {
    const length = Math.hypot(sumX, sumY),
      [nx, ny] = length < 1e-6 ? [firstX, firstY] : [sumX / length, sumY / length],
      reach = width / Math.max(0.5, nx * firstX + ny * firstY);
    outer.set(at, P.length / 2);
    P.push(P[2 * at] + nx * reach, P[2 * at + 1] + ny * reach);
    colors.push(...colors.slice(4 * at, 4 * at + 3), 0);
    U.push(0.5, 0.5);
  }
  for (const { u, v } of edges) I.push(u, v, outer.get(v), u, outer.get(v), outer.get(u));
  return {
    positions: Float32Array.from(P),
    lightColors: Float32Array.from(colors),
    uvs: Float32Array.from(U),
    indices: Uint16Array.from(I)
  };
}

// Break caught: take two places for one, give a corner the sides of another, or put the band's corners in another order.
test('GR02 the band around a drawing is what telling its sides and places by their numbers gives', () =>
  withStage(async stage => {
    let corners = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const pick = random(seed),
        width = [0.5, 1, 2, 3][seed % 4],
        count = 3 + pick(12),
        points = [];
      // Around a middle in order, so that no side crosses another; on eighths, which single precision has exactly.
      for (let i = 0; i < count; i++) {
        const turn = (2 * Math.PI * i) / count,
          far = 20 + pick(60);
        points.push(Math.round(8 * (100 + far * Math.cos(turn))) / 8, Math.round(8 * (100 + far * Math.sin(turn))) / 8);
      }
      if (seed % 2) points.reverse();
      const draw = smoothing => {
        const node = stage.node();
        node.graphics.smoothing = smoothing;
        node.graphics.beginFill(0x336699, alphas[pick(5)]).moveTo(points[0], points[1]);
        for (let i = 2; i < points.length; i += 2) node.graphics.lineTo(points[i], points[i + 1]);
        node.graphics.endFill();
        return node;
      };
      const plain = geometryOf(stage, draw(0)),
        smoothed = geometryOf(stage, draw(width)),
        same =
          plain.lightColors[3] === smoothed.lightColors[3]
            ? plain
            : { ...plain, lightColors: smoothed.lightColors.slice(0, 4 * plain.vertexCount) },
        expected = plainBand(same, width);
      for (const name of ['positions', 'lightColors', 'uvs', 'indices'])
        assert.deepEqual([...smoothed[name]], [...expected[name]], `${name} of drawing ${seed}`);
      corners += smoothed.vertexCount - plain.vertexCount;
    }
    assert.ok(corners > 300, `${corners} corners of bands`);
  }));

// Break caught: keep one geometry for two drawings because the few numbers that a key is mixed from are the same.
test('GR03 drawings that differ in one number have geometries of their own, and the same drawing has one', () =>
  withStage(async stage => {
    const base = Array.from({ length: 24 }, (_, i) => 16 + i),
      draw = change => {
        const node = stage.node();
        // Triangles apart, so that each number of the drawing belongs to one corner alone.
        for (let i = 0; i < base.length; i++) {
          const at = change === undefined ? -1 : change.at,
            size = base[i] + (at === i ? change.by : 0);
          node.graphics
            .beginFill(change?.color !== undefined && at === i ? change.color : 0x102030)
            .moveTo(8 * i, 0)
            .lineTo(8 * i + 6, 0)
            .lineTo(8 * i, size)
            .endFill();
        }
        return node;
      };
    const first = geometryOf(stage, draw());
    assert.equal(geometryOf(stage, draw()), first, 'the same drawing has the same geometry');
    for (let at = 0; at < base.length; at++) {
      const taller = geometryOf(stage, draw({ at, by: 1 / 4096 }));
      assert.equal(taller.positions[2 * (3 * at + 2) + 1], base[at] + 1 / 4096);
      const other = geometryOf(stage, draw({ at, by: 0, color: 0xffffff }));
      assert.deepEqual([...other.lightColors.slice(12 * at, 12 * at + 4)], [1, 1, 1, 1]);
      if (at > 0) assert.deepEqual(other.lightColors.slice(0, 4), first.lightColors.slice(0, 4));
      assert.deepEqual(geometryOf(stage, draw()).positions, first.positions, 'and the first drawing is still itself');
    }
  }));

// Break caught: tell a place by the one number that is mixed from its two, which here is the same for two places.
test('GR04 two places that one number is mixed from alike are still two corners', () =>
  withStage(async stage => {
    const mix = 1.618033988749895;
    let found = 0;
    for (let y = 8; y < 60; y++) {
      const x = 100 - mix * y;
      if (x + mix * y !== 100) continue;
      found++;
      const node = stage.node();
      node.graphics.smoothing = 1;
      node.graphics.beginFill(0).moveTo(100, 0).lineTo(x, y).lineTo(100, y).endFill();
      const smoothed = geometryOf(stage, node);
      assert.equal(smoothed.vertexCount, 6, 'three corners, and one outside of each');
      assert.equal(smoothed.triangleCount, 7, 'one triangle, and two for each of its sides');
    }
    assert.ok(found > 5, `${found} pairs of such places`);
  }));
