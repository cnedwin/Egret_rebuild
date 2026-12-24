// SPDX-License-Identifier: Apache-2.0
// The parts of the classic renderer bridge that decide which pixels a device fills, checked without a device.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  columnOf,
  createCutter,
  deviceOf,
  drawnBy,
  PLACES,
  rowOf
} from '../../tools/egret-migrate/classic/device-cuts.mjs';
import { areaBands, edgesOfCanvas, pixelBands } from '../../tools/egret-migrate/classic/canvas-edges.mjs';
import { clipSoftly, clipTo, createDrawList } from '../../tools/egret-migrate/classic/draw-list.mjs';
import { createLook, createPace, createPatience } from '../../tools/egret-migrate/classic/pace.mjs';
import { createPages, layOut, roomOf } from '../../tools/egret-migrate/classic/pages.mjs';
import { createImages, createPagePainter, createPixelSource } from '../../tools/egret-migrate/classic/pictures.mjs';
import { sameDescription } from '../../tools/egret-migrate/classic/parts.mjs';
import { cellsOf, onlyColour, repeatsOf } from '../../tools/egret-migrate/classic/repeats.mjs';
import { drawAsClassic, forgetClassic, versionOf } from '../../tools/egret-migrate/classic/node-version.mjs';
import { createReadback } from '../../tools/egret-migrate/classic/readback.mjs';
import { createRecovery } from '../../tools/egret-migrate/classic/recovery.mjs';
import { createRootPass } from '../../tools/egret-migrate/classic/root-pass.mjs';
import { createScene } from '../../tools/egret-migrate/classic/scene.mjs';
import { createStills } from '../../tools/egret-migrate/classic/stills.mjs';
import { createTints } from '../../tools/egret-migrate/classic/tints.mjs';

/** Numbers that are the same in each run. */
function numbers(seed) {
  let state = seed;
  return () => (state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
}

/**
 * Whether a device fills the pixel whose middle is at X, Y, all in places. A middle on a left or a bottom side is
 * inside, one on a right or a top side is not, so that triangles side by side fill each pixel once.
 */
function fills(triangle, X, Y) {
  const [a, b, c] = triangle,
    area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  if (area === 0) return false;
  const around = area > 0 ? [a, b, c] : [a, c, b];
  return around.every(([px, py], i) => {
    const [qx, qy] = around[(i + 1) % 3],
      side = (qx - px) * (Y - py) - (qy - py) * (X - px);
    return side > 0 || (side === 0 && (qy < py || (qy === py && qx < px)));
  });
}

test('a cut leaves every pixel inside or outside of an outline as it was', () => {
  const random = numbers(12345),
    cutter = createCutter();
  let left = 0,
    seen = 0;
  for (let n = 0; n < 6000; n++) {
    const clip = { x0: Math.floor(random() * 20), y0: Math.floor(random() * 20) };
    clip.x1 = clip.x0 + 1 + Math.floor(random() * (40 - clip.x0));
    clip.y1 = clip.y0 + 1 + Math.floor(random() * (40 - clip.y0));
    // Corners in the middle or on the edge of a pixel are where a side meets the middle of many others.
    const step = n % 3 === 0 ? 32 : 1,
      place = () => Math.round(((random() * 90 - 25) * PLACES) / step) * step,
      triangle = [0, 1, 2].map(() => [place(), place()]);
    const count = cutter.cut(
      3,
      triangle.map(([x]) => x),
      triangle.map(([, y]) => y),
      clip
    );
    const rest = Array.from({ length: count }, (_, i) => [cutter.x[i], cutter.y[i]]);
    for (const [x, y] of rest) {
      assert.ok(Number.isInteger(x) && Number.isInteger(y));
      assert.ok(x >= clip.x0 * PLACES && x <= clip.x1 * PLACES && y >= clip.y0 * PLACES && y <= clip.y1 * PLACES);
    }
    if (count > 0) left++;
    for (let y = clip.y0; y < clip.y1; y++)
      for (let x = clip.x0; x < clip.x1; x++) {
        const X = x * PLACES + PLACES / 2,
          Y = y * PLACES + PLACES / 2;
        let times = 0;
        for (let i = 0; i < cutter.order.length; i += 3)
          if (
            fills(
              [0, 1, 2].map(k => rest[cutter.order[i + k]]),
              X,
              Y
            )
          )
            times++;
        if (times !== (fills(triangle, X, Y) ? 1 : 0))
          assert.fail(JSON.stringify({ triangle, clip, rest, pixel: [x, y], times }));
        seen++;
      }
  }
  assert.ok(left > 3000, `Only ${left} outlines reached into their clip.`);
  assert.ok(seen > 1_000_000);
});

test('a cut leaves the pixels along a long side of a large outline as they were', () => {
  const random = numbers(777),
    cutter = createCutter();
  let bent = 0,
    seen = 0;
  for (let n = 0; n < 1500; n++) {
    const [wide, high] = [
        [720, 1280],
        [1280, 720],
        [960, 640],
        [180, 90]
      ][n % 4],
      clip = { x0: 0, y0: 0, x1: wide, y1: high },
      place = size => Math.round((random() * 2.4 - 0.7) * size * PLACES),
      triangle = [0, 1, 2].map(() => [place(wide), place(high)]);
    // Half of them are as thin as a rope.
    if (n % 2 === 0) triangle[2] = triangle[1].map(at => at + Math.round((random() * 30 - 15) * PLACES));
    const count = cutter.cut(
      3,
      triangle.map(([x]) => x),
      triangle.map(([, y]) => y),
      clip
    );
    if (count === 0) continue;
    const rest = Array.from({ length: count }, (_, i) => [cutter.x[i], cutter.y[i]]),
      parts = [];
    for (let i = 0; i < cutter.order.length; i += 3) parts.push([0, 1, 2].map(k => rest[cutter.order[i + k]]));
    if (count > 7) bent++;
    for (let y = 0; y < high; y++) {
      const Y = y * PLACES + PLACES / 2,
        near = new Set();
      // Which pixels are inside changes only where a side passes the row.
      for (const outline of [triangle, ...parts])
        for (let i = 0; i < 3; i++) {
          const [px, py] = outline[i],
            [qx, qy] = outline[(i + 1) % 3];
          if (py === qy || Y < Math.min(py, qy) || Y > Math.max(py, qy)) continue;
          const x = Math.floor((px + ((Y - py) * (qx - px)) / (qy - py)) / PLACES);
          for (let k = x - 2; k <= x + 2; k++) if (k >= 0 && k < wide) near.add(k);
        }
      for (const x of near) {
        const X = x * PLACES + PLACES / 2,
          times = parts.filter(part => fills(part, X, Y)).length;
        if (times !== (fills(triangle, X, Y) ? 1 : 0))
          assert.fail(JSON.stringify({ n, triangle, clip, rest, order: cutter.order, pixel: [x, y], times }));
        seen++;
      }
    }
  }
  assert.ok(bent > 20, `Only ${bent} outlines were bent.`);
  assert.ok(seen > 1_000_000);
});

test('corners go to the places where the classic shader and the device put them', () => {
  // Whole pixels stay where they are on every stage, however single precision rounds the way there.
  for (const half of [360, 640, 195, 206, 541.5, 779])
    for (let at = 0; at <= 2 * half; at += 7) {
      assert.equal(columnOf(at, half), at * PLACES);
      assert.equal(rowOf(at, half), at * PLACES);
    }
  assert.equal(columnOf(10.5, 640), 10.5 * PLACES);
  // Rows count from the bottom, so a half place goes the other way than it does across.
  const half = 640,
    between = 100 + 0.5 / PLACES;
  assert.ok(Math.abs(columnOf(between, half) - between * PLACES) <= 0.5);
  assert.ok(Math.abs(rowOf(between, half) - between * PLACES) <= 0.5);
});

test('a corner next to the middle between two places goes where an Apple device has it', () => {
  // Read from an M4 Pro: the shader of the classic renderer drew an edge that is almost level, and the pixels under it
  // tell where its end was. With products rounded to the nearest number each of these would be one place off.
  const across = [
      [1440, 35.560508728027344, 9104],
      [3116, 360.57220458984375, 92307],
      [720, 632.5409545898438, 161930],
      [1170, 59.57221221923828, 15251],
      [2668, 1942.5174560546875, 497284],
      [1080, 27.52536964416504, 7047],
      [1125, 41.53316879272461, 10633],
      [1179, 44.57221603393555, 11411],
      [1290, 43.544883728027344, 11148],
      [2796, 2766.525146484375, 708230]
    ],
    down = [
      [1440, 1082.314453125, 277073],
      [1440, 1003.548828125, 256908],
      [3116, 294.51385498046875, 75396],
      [1280, 117.51765441894531, 30085],
      [2532, 147.52943420410156, 37768],
      [2668, 2603.556640625, 666510],
      [2001, 295.5411071777344, 75659],
      [1920, 247.52157592773438, 63366],
      [2556, 84.5528793334961, 21646],
      [2796, 2663.564453125, 681872]
    ];
  // Chrome and Safari name the device only by the extension, and Firefox gives it at once.
  const named = (renderer, unmasked) => ({
    ...{ RENDERER: 1, getParameter: name => (name === 1 ? renderer : unmasked) },
    getExtension: () => (unmasked === undefined ? null : { UNMASKED_RENDERER_WEBGL: 2 })
  });
  try {
    for (const gl of [
      named('WebKit WebGL', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)'),
      named('Apple M1, or similar')
    ]) {
      drawnBy(deviceOf(gl));
      for (const [size, at, place] of across) assert.equal(columnOf(at, size / 2), place, `${at} of ${size} across`);
      for (const [size, at, place] of down) assert.equal(rowOf(at, size / 2), place, `${at} of ${size} down`);
    }
    // No other device was measured. There the nearest number counts, which is one place away from each of these.
    for (const gl of [named('WebKit WebGL', 'ANGLE (NVIDIA, Direct3D11)'), named('WebKit WebGL'), named(null)]) {
      drawnBy(deviceOf(gl));
      for (const [size, at, place] of across) assert.equal(Math.abs(columnOf(at, size / 2) - place), 1);
      for (const [size, at, place] of down) assert.equal(Math.abs(rowOf(at, size / 2) - place), 1);
    }
  } finally {
    drawnBy('');
  }
});

test('an image that is not turned fades only where it ends itself', () => {
  assert.deepEqual(pixelBands(2, 6, true, true), [[2, 6, 1]]);
  // The first pixel whose middle is past the edge starts; the last one ends after its middle.
  assert.deepEqual(pixelBands(2.5, 6.5, false, false), [[3, 7, 1]]);
  assert.deepEqual(pixelBands(2.25, 6, true, true), [
    [2, 3, 0.75],
    [3, 6, 1]
  ]);
  assert.deepEqual(pixelBands(2, 6.75, true, true), [
    [2, 6, 1],
    [6, 7, 0.75]
  ]);
  assert.deepEqual(pixelBands(2.25, 6.75, false, true), [
    [2, 6, 1],
    [6, 7, 0.75]
  ]);
  assert.deepEqual(pixelBands(4.6, 5.4, true, true), []);
  const [[from, to, cover]] = pixelBands(4.25, 4.75, true, true);
  assert.deepEqual([from, to], [4, 5]);
  assert.equal(cover, 0.75);
});

test('an image in WebKit covers a part of the pixels on both sides of its edges', () => {
  assert.deepEqual(areaBands(8.25, 16.25, true, true), [
    [8, 9, 0.75],
    [9, 16, 1],
    [16, 17, 0.25]
  ]);
  assert.deepEqual(areaBands(8, 16, true, true), [[8, 16, 1]]);
  assert.deepEqual(areaBands(7.9999999, 16.0000001, true, true), [[8, 16, 1]]);
  assert.deepEqual(areaBands(10.25, 10.75, true, true), [[10, 11, 0.5]]);
  // An end that does not fade is cut as everywhere else.
  assert.deepEqual(areaBands(8.5, 16.5, false, false), pixelBands(8.5, 16.5, false, false));
  assert.deepEqual(areaBands(8.5, 16.5, true, false), [
    [8, 9, 0.5],
    [9, 17, 1]
  ]);
});

test('one image between two pixels tells how a browser draws the edges on a canvas', () => {
  const kindOf = (left, right) =>
    edgesOfCanvas(() => ({
      getContext: () => ({
        fillRect() {},
        drawImage() {},
        getImageData: () => ({ data: [left, 255, 255, 255, right].flatMap(alpha => [0, 0, 0, alpha]) })
      })
    }));
  assert.equal(kindOf(191, 0), 'card');
  assert.equal(kindOf(255, 0), 'sharp');
  assert.equal(kindOf(191, 64), 'area');
  assert.equal(
    edgesOfCanvas(() => ({ getContext: () => null })),
    'sharp'
  );
});

test('a soft clip covers as much of each pixel as lies inside of it', () => {
  const whole = { x0: 0, y0: 0, x1: 100, y1: 100 };
  assert.equal(clipSoftly(whole, 10, 10, 20, 20).bands, undefined);
  const clip = clipSoftly(whole, 10.25, 10, 20.5, 12.5),
    shown = clip.bands.reduce((sum, { x0, y0, x1, y1, cover }) => sum + (x1 - x0) * (y1 - y0) * cover, 0);
  assert.equal(shown, 10.25 * 2.5);
  assert.deepEqual([clip.x0, clip.y0, clip.x1, clip.y1], [10, 10, 21, 13]);
  // A clip in it goes by the edge it was given and not by the pixels it drew.
  const inner = clipSoftly(clip, 0, 0, 20.25, 100);
  assert.deepEqual([inner.edge.x0, inner.edge.x1], [10.25, 20.25]);
  assert.deepEqual(clipTo(whole, -5, 20, 50, 200), { x0: 0, y0: 20, x1: 50, y1: 100, shape: undefined });
});

test('what a cut picture reads is what the whole picture reads at the same pixels', () => {
  const list = createDrawList(),
    paint = { blend: 0, alpha: 1, tint: 0xffffff },
    picture = {},
    clip = { x0: 13, y0: 5, x1: 40, y1: 31 };
  // Turned by some angle, 64 by 48 texels.
  const at = (s, t) => [20 + 50 * s - 14 * t, 3 + 9 * s + 37 * t, 64 * s, 48 * t],
    corners = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
  const read = (points, indices, x, y) => {
    for (let i = 0; i < indices.length; i += 3) {
      const [p, q, r] = [0, 1, 2].map(k => points.slice(indices[i + k] * 4, indices[i + k] * 4 + 4));
      const area = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
      if (area === 0) continue;
      const b = ((x - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (y - p[1])) / area,
        c = ((q[0] - p[0]) * (y - p[1]) - (x - p[0]) * (q[1] - p[1])) / area;
      if (b >= -1e-6 && c >= -1e-6 && b + c <= 1 + 1e-6)
        return [2, 3].map(k => p[k] + (q[k] - p[k]) * b + (r[k] - p[k]) * c);
    }
  };
  const drawn = bounds => {
    list.reset(100, 100);
    const [a, b, c, d] = corners;
    list.quad(
      picture,
      paint,
      true,
      bounds,
      ...[a, b, c, d].flatMap(([x, y]) => [x, y]),
      ...[a, b, c, d].flatMap(([, , u, v]) => [u, v])
    );
    const [draw] = list.draws;
    return [
      Array.from(list.points.slice(0, list.vertexCount * 4)),
      Array.from(list.indices.slice(draw.index, draw.index + draw.indices))
    ];
  };
  const whole = drawn({ x0: 0, y0: 0, x1: 100, y1: 100 }),
    part = drawn(clip);
  let compared = 0;
  for (let y = clip.y0; y < clip.y1; y++)
    for (let x = clip.x0; x < clip.x1; x++) {
      const one = read(...whole, x + 0.5, y + 0.5),
        other = read(...part, x + 0.5, y + 0.5);
      if (!one || !other) continue;
      compared++;
      for (const k of [0, 1]) assert.ok(Math.abs(one[k] - other[k]) < 0.02, `${x},${y}: ${one} ${other}`);
    }
  assert.ok(compared > 400);
  assert.equal(read(...part, clip.x0 - 0.5, 20), undefined);
});

test('what has no place or no corner is not drawn, and the rest of the frame is', () => {
  const list = createDrawList(),
    paint = { blend: 'normal', alpha: 1, tint: 0xffffff },
    clip = { x0: 0, y0: 0, x1: 100, y1: 100 },
    texels = [0, 0, 8, 0, 8, 8, 0, 8],
    box = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1],
    square = [0, 0, 0, 0, 40, 0, 8, 0, 40, 40, 8, 8, 0, 40, 0, 8],
    mesh = (corners, order, cover) =>
      list.mesh({}, paint, true, clip, corners, Math.min(corners.length / 4, 4), order, cover);
  list.reset(100, 100);
  for (const bad of [NaN, Infinity, -Infinity]) {
    list.quad({}, paint, true, clip, ...box(bad, 10, 50, 50), ...texels);
    list.quad({}, paint, true, clip, ...box(10, 10, 50, 50), ...texels.with(2, bad));
    mesh(square.with(4, bad), [0, 1, 2]);
  }
  assert.equal(list.vertexCount, 0);
  list.quad({}, paint, true, clip, ...box(10, 10, 50, 50), ...texels);
  // A triangle that lacks a corner is left out, and so is one with a corner that is not there.
  mesh(square, [0, 1, 2, 0, 2]);
  // Past the last corner lies what an earlier mesh left there.
  mesh([...square, ...square], [0, 1, 7, 0, 2, 3]);
  assert.deepEqual(
    list.draws.slice(0, list.length).map(draw => draw.indices),
    [6, 3, 3]
  );
  assert.ok(list.points.subarray(0, list.vertexCount * 4).every(Number.isFinite));
  // Rounding at a clip does not take a cover past its ends.
  list.reset(100, 100);
  const random = numbers(99);
  for (let i = 0; i < 400; i++) {
    const corners = [0, 1, 2].flatMap(() => [random() * 160 - 30, random() * 160 - 30, 0, 0]);
    mesh(corners, [0, 1, 2], [0, 1, i % 2]);
  }
  assert.ok(list.covers.subarray(0, list.vertexCount).every(cover => cover >= 0 && cover <= 1));
});

/** As much of the classic modules as a walk over plain images needs. */
function classicStage(alphas) {
  const names = ['BitmapNode', 'TextNode', 'GraphicsNode', 'GroupNode', 'MeshNode', 'NormalBitmapNode'],
    sys = { DisplayList: { $canvasScaleX: 1, $canvasScaleY: 1 } };
  names.forEach((name, i) => {
    sys[name] = class {
      type = i + 1;
    };
  });
  const box = { sourceX: 0, sourceY: 0, sourceW: 8, sourceH: 8, drawX: 0, drawY: 0, drawW: 8, drawH: 8 },
    children = alphas.map((alpha, i) => ({
      ...{ $alpha: alpha, $x: 10 * i, $y: 0, $anchorOffsetX: 0, $anchorOffsetY: 0, $renderMode: 0 },
      $renderNode: Object.assign(new sys.NormalBitmapNode(), box, {
        image: { source: {} },
        imageWidth: 8,
        imageHeight: 8
      })
    }));
  return { egret: { sys }, stage: { $children: children } };
}

test('an alpha past its ends looks as each release of the classic renderer shows it', () => {
  const alphas = [0.5, 1.5, -0.25, NaN, 1],
    walk = inBytes => {
      const { egret, stage } = classicStage(alphas),
        list = createDrawList(),
        picture = { left: 0, top: 0, width: 8, height: 8 },
        source = { width: 8, height: 8, pieces: () => [picture], cover: () => picture },
        given = [],
        classic = {
          ofNodes: items => {
            given.push(...items.map(item => item.alpha));
            return undefined;
          }
        },
        images = { sourceOf: () => source };
      const draw = createRootPass({ egret, list, images, nodes: {}, classic, heavy: new Set(), inBytes });
      draw(stage, { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }, 100, 100);
      return { given, drawn: list.draws.slice(0, list.length).map(({ alpha, blend }) => [alpha, blend]) };
    };
  // Where the alpha is a number, the shader takes it as it is. The project's own renderer draws what is out of range.
  assert.deepEqual(walk(false), {
    given: [1.5, -0.25, NaN],
    drawn: [
      [0.5, 'normal'],
      [1, 'normal']
    ]
  });
  // As a byte it ends at 1, starts over below 0, and what is no number leaves only the colour, which is added.
  assert.deepEqual(walk(true), {
    given: [-0.25],
    drawn: [
      [0.5, 'normal'],
      [1.5, 'normal'],
      [1, 'add-accumulate'],
      [1, 'normal']
    ]
  });
});

test('the parts of a figure blend as their object does until one of them blends in its own way', () => {
  const { egret } = classicStage([]),
    { sys } = egret,
    unit = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
  sys.numberToBlendMode = index => ['normal', 'add', 'erase'][index];
  const part = more =>
    Object.assign(new sys.BitmapNode(), { drawData: [0, 0, 8, 8, 0, 0, 8, 8], alpha: 1, image: { source: {} } }, more);
  const figure = (...parts) => ({
    ...{ $alpha: 1, $x: 0, $y: 0, $anchorOffsetX: 0, $anchorOffsetY: 0, $renderMode: 3, $blendMode: 1 },
    $renderNode: Object.assign(new sys.GroupNode(), { drawData: parts })
  });
  const blends = (object, painted) => {
    const list = createDrawList(),
      piece = { left: 0, top: 0, width: 8, height: 8 },
      source = { ...piece, pieces: () => [piece], cover: () => piece, part: () => undefined },
      given = [],
      quad = list.quad;
    list.quad = (picture, paint, ...rest) => (given.push(paint.blend), quad(picture, paint, ...rest));
    const draw = createRootPass({
      ...{ egret, list, images: { sourceOf: () => source }, nodes: {}, classic: {}, heavy: new Set() },
      ...(painted ? { still: () => undefined, canvas: 'sharp' } : { inBytes: true })
    });
    draw({ $children: [object] }, unit, 100, 100);
    return given;
  };
  // A part whose picture is not loaded, or that shows nothing now, changes nothing for the ones after it.
  const usual = [part({ blendMode: 1, image: null }), part(), part({ blendMode: 1 }), part()];
  for (const painted of [false, true])
    assert.deepEqual(blends(figure(...usual), painted), ['add-accumulate', 'add-accumulate', 'normal']);
  // A canvas saves and restores its state around a matrix, a device does not.
  const moved = [part({ blendMode: 2, matrix: unit }), part()];
  assert.deepEqual(blends(figure(...moved), false), ['erase', 'normal']);
  assert.deepEqual(blends(figure(...moved), true), ['erase', 'add-accumulate']);
  const group = Object.assign(new sys.GroupNode(), { drawData: [part({ blendMode: 2 })], matrix: unit });
  assert.deepEqual(blends(figure(group, part()), false), ['erase', 'normal']);
  assert.deepEqual(blends(figure(group, part()), true), ['erase', 'add-accumulate']);
});

test('a stage of a part of a pixel more than its canvas is drawn as much smaller', () => {
  const { egret, stage } = classicStage([1, 1, 1]),
    [image, scrolled, filtered] = stage.$children,
    picture = { left: 0, top: 0, width: 8, height: 8 },
    asked = [],
    source = { width: 8, height: 8, pieces: (...rest) => (asked.push(rest), [picture]), cover: () => picture },
    unit = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
  Object.assign(image, { $x: 191.5, $y: 91.5 });
  Object.assign(scrolled, { $x: 100.75, $y: 50.75, $renderMode: 4 });
  scrolled.$scrollRect = { x: 0, y: 0, width: 4, height: 4, isEmpty: () => false };
  Object.assign(filtered, { $renderMode: 2, $getOriginalBounds: () => ({ width: 8, height: 8 }) });
  const given = [],
    classic = { ofObject: part => (given.push(part), { source, left: 150, top: 60 }) },
    boxes = (...size) => {
      const list = createDrawList(),
        kinds = [];
      asked.length = given.length = 0;
      createRootPass({ egret, list, images: { sourceOf: () => source }, nodes: {}, classic, heavy: new Set() })(
        stage,
        unit,
        ...size
      );
      const all = [];
      for (const { vertex, vertices, smooth } of list.draws.slice(0, list.length)) {
        kinds.push(smooth);
        for (let k = vertex; k < vertex + vertices; k += 4) {
          const corners = [0, 1, 2, 3].map(i => list.points.subarray((k + i) * 4, (k + i) * 4 + 2)),
            across = corners.map(([x]) => x),
            down = corners.map(([, y]) => y);
          all.push([Math.min(...across), Math.min(...down), Math.max(...across), Math.max(...down)]);
        }
      }
      return { all, kinds };
    };
  // Its last corner is at the end of the canvas. All else moves by as much of its place as the canvas lacks.
  const placed = (at, size, whole) => Math.round((at * whole * 256) / size) / 256,
    { all, kinds } = boxes(199, 99, 199.5, 99.5);
  assert.deepEqual(all[0], [placed(191.5, 199.5, 199), placed(91.5, 99.5, 99), 199, 99]);
  // A scissor box is in pixels from the lower left, whatever the shader does: 100.75 is cut to 100, and 99.5 - 54.75 to
  // 44, on 99 rows.
  assert.deepEqual(all[1], [placed(100.75, 199.5, 199), 51, 104, 55]);
  // What the classic renderer drew for the stage is on the canvas already. It is shown as it is.
  assert.deepEqual(all[2], [150, 60, 158, 68]);
  assert.deepEqual(kinds, [true, false]);
  assert.deepEqual([given[0].tx, given[0].ty, given[0].a], [0, 0, 1]);
  // Whatever of the image the canvas shows is asked for, up to its last column.
  assert.ok(asked[0][6] >= 8 && asked[0][7] >= 8, String(asked[0]));
  // On a canvas of its own size nothing moves, and an image on whole pixels is read as it is.
  image.$x = 191;
  image.$y = 91;
  const same = boxes(199, 99);
  assert.deepEqual(same.all[0], [191, 91, 199, 99]);
  assert.deepEqual(same.kinds, [false, true, false]);
});

test('lines and fillings that are added to the stage are added one by one', () => {
  class TextNode {
    type = 1;
  }
  class GraphicsNode {
    type = 2;
  }
  const used = [],
    context = { globalCompositeOperation: 'source-over', setTransform() {} },
    renderer = { renderGraphics: (_, on) => used.push([on.globalCompositeOperation, on.globalAlpha]) },
    pages = { frame: 1, forget() {} },
    stage = { width: 100, height: 100 },
    still = createStills({ egret: { sys: { TextNode, GraphicsNode } }, renderer, pages, stage }),
    shape = paths =>
      Object.assign(new GraphicsNode(), {
        ...{ x: 0, y: 0, width: 20, height: 20, dirtyRender: false },
        drawData: Array.from({ length: paths }, () => ({ type: 1, lineWidth: 1 }))
      }),
    draw = (node, alpha, adding) => {
      const made = still(node, 1, 0, 0, 1, 10, 10, alpha, 0, 0, adding);
      context.globalCompositeOperation = 'source-over';
      made.source.pictures[0].board.paint(context, 0, 0);
      return [...used.pop(), made.alpha];
    };
  const node = shape(2);
  assert.deepEqual(draw(node, 1, false), ['source-over', 1, 1]);
  assert.deepEqual(draw(node, 1, true), ['lighter', 1, 1]);
  assert.deepEqual(draw(node, 0.5, true), ['lighter', 0.5, 1]);
  assert.deepEqual(draw(node, 0.5, false), ['source-over', 0.5, 1]);
  // One filling alone adds the same either way, and its picture serves any alpha.
  assert.deepEqual(draw(shape(1), 0.5, true), ['source-over', 1, 0.5]);
});

/** What a scene takes of Egret 7. `made` is told of every geometry. */
const meshes = made => ({
  createSharedMaterial2D: settings => settings,
  createSharedGeometry2D: made,
  Mesh2D: class {
    visible = true;
    setContent() {}
    clear() {}
  }
});

test('a scene tells whether a frame looks other than the last one', () => {
  const list = createDrawList(),
    scene = createScene(
      meshes(() => ({})),
      { addChild() {} }
    ),
    pictures = [0, 1].map(() => ({ x: 1, y: 1, page: { lease: {}, width: 16, height: 16 } })),
    show = (...draws) => {
      list.reset(100, 100);
      for (const { picture = pictures[0], blend = 'normal', alpha = 1, smooth = true, left = 10 } of draws)
        list.quad(
          picture,
          { blend, alpha, tint: 0xffffff },
          smooth,
          { x0: 0, y0: 0, x1: 100, y1: 100 },
          ...[left, 10, left + 10, 10, left + 10, 20, left, 20],
          ...[0, 0, 8, 0, 8, 8, 0, 8]
        );
      return scene.show(list);
    };
  const other = { picture: pictures[1] };
  for (const frame of [
    [{}, other],
    [{ left: 11 }, other],
    [{ alpha: 0.5 }, other],
    [{ blend: 'add' }, other],
    [{ smooth: false }, other],
    [{}],
    [],
    [other]
  ])
    assert.deepEqual([show(...frame), show(...frame)], [true, false], JSON.stringify(frame));
  // A picture that was painted anew has another page.
  pictures[1].page = { lease: {}, width: 16, height: 16 };
  assert.equal(show(other), true);
});

test('Egret 7 gets an alpha as the classic renderer gives it to the device', () => {
  let colours;
  const sdk = meshes(({ lightColors }) => (colours = lightColors.slice()));
  const alphas = [0.5, 1.5, -1, NaN],
    picture = { x: 1, y: 1, page: { lease: {}, width: 16, height: 16 } },
    given = inBytes => {
      const list = createDrawList();
      list.reset(100, 100);
      for (const alpha of alphas)
        list.quad(
          picture,
          { blend: 'normal', alpha, tint: 0xffffff },
          true,
          { x0: 0, y0: 0, x1: 100, y1: 100 },
          ...[10, 10, 20, 10, 20, 20, 10, 20],
          ...[0, 0, 8, 0, 8, 8, 0, 8]
        );
      createScene(sdk, { addChild() {} }, { inBytes }).show(list);
      return alphas.map((_, i) => colours[i * 16 + 3]);
    };
  assert.deepEqual(given(true), [Math.fround(127 / 255), 1, 0, 0]);
  assert.deepEqual(given(false), [0.5, 1, 0, 0]);
});

/** Canvases that hold pixels and copy them whole, which is all that halving an image takes. */
function pixelCanvas(width, height) {
  const canvas = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  const context = {
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: () => ({ data: canvas.data.slice() }),
    putImageData: image => canvas.data.set(image.data),
    drawImage(from, dx, dy) {
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const at = ((y - dy) * from.width + x - dx) * 4;
          if (x >= dx && y >= dy && x - dx < from.width && y - dy < from.height)
            canvas.data.set(from.data.subarray(at, at + 4), (y * width + x) * 4);
        }
    }
  };
  return Object.assign(canvas, { getContext: () => context });
}

test('an image that is drawn small is read from a halved copy, of the whole or of the part that is drawn', () => {
  const image = Object.assign(pixelCanvas(64, 32), { naturalWidth: 64, naturalHeight: 32 });
  for (let i = 0; i < image.data.length; i += 4) image.data.set([(i / 4) % 64, 0, 0, 255], i);
  const images = createImages({ frame: 1, forget() {} }, { live: true, createCanvas: pixelCanvas }),
    source = images.sourceOf({ source: image });
  assert.equal(source.fitting(1, 1), source);
  // One draw at more than half of its size keeps the image as it is, also for smaller draws after it.
  assert.equal(source.fitting(0.4, 0.4), source);
  const fresh = images.sourceOf({ source: image }),
    half = fresh.fitting(0.4, 0.4);
  assert.deepEqual([half.width, half.height], [32, 16]);
  assert.equal(fresh.fitting(0.3, 0.45), half);
  const quarter = images.sourceOf({ source: image }).fitting(0.25, 0.1);
  assert.deepEqual([quarter.width, quarter.height], [16, 8]);
  // Without the graphics card each part is halved alone, whatever was drawn before.
  assert.equal(source.part(8, 4, 16, 8, 0.75, 0.75), undefined);
  assert.equal(source.part(56, 4, 16, 8, 0.25, 0.25), undefined);
  assert.equal(source.part(8.5, 4, 16, 8, 0.25, 0.25), undefined);
  const part = source.part(8, 4, 16, 8, 0.5, 0.5);
  assert.deepEqual([part.width, part.height], [8, 4]);
  // Two columns of the image lie in one of the copy.
  assert.deepEqual(
    [0, 1, 7].map(x => part.image.data[x * 4]),
    [8.5, 10.5, 22.5].map(value => new Uint8ClampedArray([value])[0])
  );
  assert.equal(source.part(8, 4, 16, 8, 0.45, 0.45), part);
  assert.deepEqual(
    [4, 2],
    Object.values((({ width, height }) => ({ width, height }))(source.part(8, 4, 16, 8, 0.25, 0.2)))
  );
});

const RECTANGLE = [1, 2, 2, 2, 2];
const rectangle = (x, y, w, h, more) => ({
  type: 1,
  $commands: RECTANGLE,
  $data: [x, y, x + w, y, x + w, y + h, x, y + h, x, y],
  fillColor: 0x102030,
  fillAlpha: 0.5,
  ...more
});
const same = { kx: 1, ky: 1, dx: 0, dy: 0 };

test('a plain shape as large as the screen takes one pixel, and one with an uneven last row does not', () => {
  const screen = [rectangle(0, 0, 720, 1280)];
  assert.deepEqual(repeatsOf(screen, same, 720, 1280), {
    across: [{ from: 0, to: 720, flat: true }],
    down: [{ from: 0, to: 1280, flat: true }]
  });
  assert.equal(onlyColour(screen), 'rgba(16,32,48,0.5)');
  assert.equal(onlyColour([...screen, ...screen]), undefined);
  // 640 by 1.5 units: the second row is covered in part.
  assert.deepEqual(repeatsOf([rectangle(0, 0, 640, 1.5)], same, 640, 2), {
    across: [{ from: 0, to: 640, flat: true }],
    down: [{ from: 0, to: 2, flat: false }]
  });
  assert.equal(repeatsOf([{ ...rectangle(0, 0, 720, 1280), type: 9 }], same, 720, 1280), undefined);
});

test('round corners stay, and the plain middle between them is kept once', () => {
  const [w, h, r] = [700, 600, 24];
  const round = {
    type: 1,
    fillColor: 0,
    fillAlpha: 1,
    $commands: [1, 2, 3, 2, 3, 2, 3, 2, 3],
    $data: [
      ...[r, 0, w - r, 0, w, 0, w, r],
      ...[w, h - r, w, h, w - r, h],
      ...[r, h, 0, h, 0, h - r],
      ...[0, r, 0, 0, r, 0]
    ]
  };
  const repeats = repeatsOf([round], same, w, h);
  for (const parts of [repeats.across, repeats.down]) {
    assert.deepEqual(
      parts.map(({ flat }) => flat),
      [false, true, false]
    );
    // The corner and the pixel next to it, which a linear read takes in.
    assert.ok(parts[1].from > r && parts[1].from <= r + 3);
    assert.equal(parts[0].from, 0);
  }
  const cells = cellsOf(repeats, 2048);
  assert.equal(cells.length, 9);
  assert.equal(
    cells.reduce((sum, { across, down }) => sum + across * down, 0),
    w * h
  );
  assert.ok(cells.reduce((sum, { width, height }) => sum + width * height, 0) < 4000);
});

test('pictures share pages without touching, and one that stands apart has a page of its own', () => {
  const random = numbers(7),
    boxes = Array.from({ length: 400 }, () => ({
      w: 3 + Math.floor(random() * 300),
      h: 3 + Math.floor(random() * 90)
    }));
  boxes.push({ w: 40, h: 40, apart: true }, { w: 3000, h: 20 }, { w: 1500, h: 1500 });
  const pages = layOut(boxes);
  for (const box of boxes) {
    const page = pages[box.page];
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= page.width && box.y + box.h <= page.height);
  }
  for (const box of boxes.slice(400)) {
    assert.deepEqual(pages[box.page], { width: box.w, height: box.h });
    assert.equal(boxes.filter(one => one.page === box.page).length, 1);
  }
  for (const [i, one] of boxes.entries())
    for (const other of boxes.slice(i + 1))
      assert.ok(
        one.page !== other.page ||
          one.x + one.w <= other.x ||
          other.x + other.w <= one.x ||
          one.y + one.h <= other.y ||
          other.y + other.h <= one.y
      );
});

test('a change of a node reaches both renderers, whichever reads it first', () => {
  const node = { dirtyRender: true, $texture: {} };
  /** Has the classic renderer draw the node, which clears the flag if anything shows. Returns what the flag told it. */
  const classic = (shows = true) =>
    drawAsClassic(node, () => {
      const told = node.dirtyRender;
      if (shows) node.dirtyRender = false;
      return told;
    });
  assert.equal(versionOf(node), 1);
  assert.equal(node.dirtyRender, false);
  assert.equal(versionOf(node), 1);
  assert.equal(classic(), true);
  assert.equal(classic(), false);
  node.dirtyRender = true;
  assert.equal(versionOf(node), 2);
  // It leaves the flag on what has nothing to draw. That is no change, and a filter over it is not drawn again for it.
  assert.equal(classic(false), true);
  assert.equal(node.dirtyRender, false);
  assert.equal(versionOf(node), 2);
  assert.equal(classic(), true);
  // Once its textures are lost it draws everything again.
  node.$texture = {};
  forgetClassic();
  assert.equal(classic(), true);
  assert.equal(node.$texture, null);
  assert.equal(versionOf(node), 2);
});

/** As much of the classic renderer as its recovery touches, on a device that only remembers what it was given. */
function classicOnDevice() {
  let hashes = 0;
  const bound = new Map(),
    drawn = [],
    indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
  let orders = [];
  const gl = {
    ARRAY_BUFFER: 'vertices',
    ELEMENT_ARRAY_BUFFER: 'indices',
    TEXTURE_2D: 'texture',
    away: false,
    createBuffer: () => ({}),
    make: () => (gl.away ? null : {}),
    bindBuffer: (target, buffer) => bound.set(target, buffer),
    bindTexture: (target, texture) => bound.set(target, texture),
    bufferData: (target, data) => (bound.get(target).data = data),
    pixelStorei: (name, value) => assert.equal(value, false),
    texSubImage2D: (target, level, x, y, width, height, format, type, pixels) =>
      Object.assign(bound.get(target), { width, height, pixels })
  };
  class WebGLRenderTarget {
    constructor(name) {
      this.name = name;
      this.hashCode = ++hashes;
    }
    initFrameBuffer() {
      if (this.frameBuffer) return;
      this.texture = gl.make();
      this.frameBuffer = gl.make();
    }
  }
  class DisplayList {
    static create(root) {
      return Object.assign(new DisplayList(), { root, hashCode: ++hashes });
    }
  }
  const context = {
    context: gl,
    surface: new EventTarget(),
    indexBuffer: gl.createBuffer(),
    vao: { clear() {} },
    drawCmdManager: {
      clear: () => (orders = []),
      pushActivateBuffer: buffer => orders.push({ buffer })
    },
    returns: 0,
    initWebGL() {
      context.surface.addEventListener('webglcontextrestored', () => {
        assert.ok(++context.returns <= 100, 'Each return is handled again and again.');
        context.initWebGL();
      });
    },
    setGlobalCompositeOperation: blend => orders.push({ blend }),
    drawImage: image => orders.push({ image }),
    $drawWebGL() {
      for (const { buffer, image } of orders.splice(0))
        if (image) drawn.push([image, context.active, bound.get('indices').data]);
        else if (buffer) {
          context.active = buffer;
          // Only here does the classic renderer give the device the indices all its images use.
          if (!context.bindIndices) gl.bufferData('indices', indices);
          context.bindIndices = true;
        }
    }
  };
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, context.indexBuffer);
  context.initWebGL();
  return { gl, context, drawn, indices, egret: { sys: { DisplayList }, web: { WebGLRenderTarget } } };
}

test('the classic renderer goes on where it was once its device is back', () => {
  const { gl, context, drawn, indices, egret } = classicOnDevice(),
    recovery = createRecovery({ egret }),
    shown = { bytes: new Uint8Array(4 * 2 * 2).map((_, i) => i), width: 2, height: 2 };
  const target = name => new egret.web.WebGLRenderTarget(name),
    stage = target('stage'),
    photo = target('photo'),
    card = {},
    plain = {},
    image = { hashCode: -1, webGLTexture: {} };
  photo.initFrameBuffer();
  for (const one of [card, plain]) one.$displayList = egret.sys.DisplayList.create(one);
  plain.$displayList = null;
  recovery.uploading(image);
  recovery.watch(context, one => (one === photo ? shown : undefined));
  context.currentBuffer = stage;
  context.drawCmdManager.pushActivateBuffer(stage);
  context.drawImage('first');
  context.$drawWebGL();
  assert.deepEqual(drawn.splice(0), [['first', stage, indices]]);

  const lost = new Event('webglcontextlost', { cancelable: true });
  context.surface.dispatchEvent(lost);
  assert.equal(lost.defaultPrevented, true, 'The browser gives a device back only to a page that asks for it.');
  gl.away = true;
  const late = target('late');
  late.initFrameBuffer();
  assert.equal(late.frameBuffer, null);
  context.drawImage('from before');
  gl.away = false;
  context.surface.dispatchEvent(new Event('webglcontextrestored'));

  // The stage was the buffer in use all the time. What is drawn next needs it and the indices on the new device.
  context.drawImage('from after');
  context.$drawWebGL();
  assert.deepEqual(drawn, [['from after', stage, indices]]);
  assert.equal(image.webGLTexture, null);
  assert.equal(stage.frameBuffer, undefined);
  assert.ok(late.frameBuffer);
  assert.equal(late.texture.pixels, undefined);
  assert.deepEqual([...photo.texture.pixels], [...shown.bytes]);
  assert.equal(card.$cacheDirty, true);
  assert.equal(plain.$cacheDirty, undefined);

  // A phone may take the device away each time the page goes to the background.
  for (let i = 0; i < 9; i++) {
    context.surface.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    context.surface.dispatchEvent(new Event('webglcontextrestored'));
  }
  assert.equal(context.returns, 10);
  assert.equal(Object.hasOwn(context.surface, 'addEventListener'), false);
  context.drawImage('after ten times');
  context.$drawWebGL();
  assert.deepEqual(drawn.at(-1), ['after ten times', stage, indices]);
});

test('what was read from a device that went away is read again', () => {
  const gl = { away: false, getParameter() {}, bindFramebuffer() {}, readPixels() {}, isContextLost: () => gl.away },
    readback = createReadback({ context: gl });
  const read = () => {
    const into = {};
    readback.whole({}, 2, 2, into);
    readback.finish();
    assert.equal(into.bytes.length, 16);
    return into;
  };
  const before = read();
  gl.away = true;
  assert.equal(read().lost, true);
  gl.away = false;
  const last = read();
  assert.equal(last.lost, undefined);
  // The page hears of it only after the frame that already read nothing but zeros.
  readback.doubt();
  assert.equal(last.lost, true);
  assert.equal(before.lost, undefined);
});

/** Pages whose pictures are only counted: nothing is painted. */
function pagesOnly(sdk) {
  const made = [];
  return {
    made,
    pages: createPages({
      paint: page => page,
      lease: (width, height, page) => {
        made.push(page);
        return Promise.resolve({ release: () => (page.released = true) });
      },
      copy: () => undefined,
      onTrouble: cause => assert.fail(cause),
      room: () => roomOf(sdk)
    })
  };
}
/** A dialog on a phone of 2532 by 1170 pixels: what the pictures of one frame take, with the pixels around them. */
const DIALOG = [
  ...Array(7).fill([1024, 1024]),
  ...[
    [791, 1024],
    [1024, 420],
    [1024, 420],
    [1024, 420],
    [1024, 409],
    [1024, 409],
    [1024, 380],
    [1024, 380]
  ],
  ...Array(6).fill([648, 552]),
  ...[
    [791, 409],
    [566, 459],
    [966, 194],
    [434, 322],
    [474, 286],
    [765, 176],
    [360, 360],
    [356, 356],
    [328, 328]
  ],
  ...[
    [627, 148],
    [750, 118],
    [258, 258],
    [263, 208],
    [52, 1024],
    [454, 78],
    [498, 70]
  ],
  ...Array.from({ length: 150 }, (_, i) => [24 + ((i * 37) % 90), 18 + ((i * 23) % 40)])
];

test('small pictures fill what the large ones of earlier pages leave', () => {
  const area = list => list.reduce((sum, { w, h, width = w, height = h }) => sum + width * height, 0),
    boxes = DIALOG.map(([w, h]) => ({ w, h }));
  const wasted = area(layOut(boxes)) / area(boxes) - 1;
  assert.ok(wasted < 0.02, `${(wasted * 100).toFixed(1)} percent of the pages are empty`);
});

const MIB = 1024 * 1024;
const bytesOf = pictures =>
  [...new Set(pictures.map(({ page }) => page))].reduce((sum, { width, height }) => sum + width * height * 4, 0);

test('what is drawn once keeps no more than its own pixels, and those until they are on a page', () => {
  // A device whose pixels are the number of their place on the sheet.
  const number = new Uint8Array(4),
    gl = {
      ...{ getParameter() {}, createTexture: () => ({}), createFramebuffer: () => ({}), isContextLost: () => false },
      ...{ bindTexture() {}, bindFramebuffer() {}, texImage2D() {}, texParameteri() {}, framebufferTexture2D() {} },
      copyTexSubImage2D() {},
      readPixels(_x, _y, width, height, _format, _type, bytes) {
        for (let i = 0; i < width * height; i++) {
          new DataView(number.buffer).setUint32(0, i);
          bytes.set(number, i * 4);
        }
      }
    },
    readback = createReadback({ context: gl }),
    sources = [createPixelSource(3, 2), createPixelSource(2, 3, true), createPixelSource(1500, 1)];
  for (const { width, height, pixels } of sources.slice(0, 2)) readback.copy(0, 0, width, height, pixels);
  readback.finish();
  const places = pixels =>
    Array.from({ length: pixels.bytes.length / 4 }, (_, i) => new DataView(pixels.bytes.buffer).getUint32(i * 4));
  // Both were on one sheet of five by three.
  assert.deepEqual(places(sources[0].pixels), [0, 1, 2, 5, 6, 7]);
  assert.deepEqual(places(sources[1].pixels), [3, 4, 8, 9, 13, 14]);
  readback.copy(0, 0, 1500, 1, sources[2].pixels);
  readback.finish();
  const paint = createPagePainter(() => assert.fail('no canvas is needed'), {}, true),
    show = picture => paint({ width: picture.width + 2, height: picture.height + 2 }, [picture]);
  const held = ({ pixels }) => pixels.bytes !== undefined;
  for (const { pictures } of sources.slice(0, 2)) for (const one of pictures) show(Object.assign(one, { x: 1, y: 1 }));
  // A render target is filled again from its pixels after the device was away, and goes back to a page from them.
  assert.deepEqual(sources.map(held), [false, true, true]);
  assert.notEqual(sources[1].pictures[0].pixels, undefined);
  // One that is cut into pieces is held until the last of them is on a page.
  const [left, right] = sources[2].pictures;
  show(Object.assign(left, { x: 1, y: 1 }));
  assert.equal(held(sources[2]), true);
  show(Object.assign(right, { x: 1, y: 1 }));
  assert.equal(held(sources[2]), false);
});

test('pages that hold more than a frame may read are joined, also when they are almost full', async () => {
  const { pages } = pagesOnly(),
    picture = (width, height) => ({ width, height }),
    show = async pictures => {
      pages.begin();
      await Promise.all(pages.place(pictures).map(page => page.ready));
      pages.sweep();
    };
  // Twelve pages of which seven eighths are still in use: 68 MiB for 60 MiB of pictures.
  const kept = [],
    gone = [];
  for (let i = 0; i < 12; i++) {
    const large = picture(1000, 1300),
      small = picture(140, 1300);
    pages.begin();
    await Promise.all(pages.place([large, small]).map(page => page.ready));
    assert.equal(large.page, small.page);
    kept.push(large);
    gone.push(small);
  }
  for (const one of gone) pages.forget(one);
  assert.ok(bytesOf(kept) > 64 * MIB);
  assert.equal(pages.crowded(kept), true);
  const { painted } = pages;
  await show(kept);
  assert.ok(bytesOf(kept) < 62 * MIB, `${bytesOf(kept) / MIB} MiB`);
  // What moves from page to page is not painted again.
  assert.equal(pages.painted, painted);
  const places = kept.map(({ page }) => page);
  await show(kept);
  assert.deepEqual(
    kept.map(({ page }) => page),
    places
  );
});

test('from Egret 7.5.0 on a frame may read more than 64 MiB, and its pages stay where they are', async () => {
  const pictures = Array.from({ length: 12 }, () => ({ width: 1500, height: 1500 })),
    drawn = async sdk => {
      const { pages, made } = pagesOnly(sdk);
      for (let i = 1; i <= 12; i++) {
        pictures.forEach(one => (one.page = i === 1 ? undefined : one.page));
        pages.begin();
        await Promise.all(pages.place(pictures.slice(0, i)).map(page => page.ready));
      }
      return [pages.crowded(pictures), made.length];
    };
  assert.equal((await drawn({ IMAGE_LIMITS_2D: { maxSourcePixels: 4194304 } }))[0], true);
  assert.deepEqual(await drawn({ IMAGE_LIMITS_2D: { maxSourcePixels: 16777216 } }), [false, 12]);
});

test('a frame that fills almost all the engine takes is drawn, in whatever order its pictures came', async () => {
  for (const frames of [1, 3, 7, 10, 20]) {
    const { pages } = pagesOnly(),
      pictures = DIALOG.map(([w, h], i) => ({ width: w - 2, height: h - 2, passing: i % 5 === 0 }));
    // Two more megabytes than the dialog has, which leaves two for what stays empty.
    pictures.push({ width: 1022, height: 510 });
    for (let i = 1; i <= frames; i++) {
      pages.begin();
      await Promise.all(pages.place(pictures.filter((_, k) => k % frames < i)).map(page => page.ready));
      pages.sweep();
    }
    assert.equal(pages.crowded(pictures), false, `${bytesOf(pictures) / MIB} MiB after ${frames} frames`);
    assert.ok(pictures.every(({ page }) => page.lease !== undefined));
  }
});

test('the pixels of a render target stay on their page while nobody draws them', async () => {
  const { pages } = pagesOnly(),
    [passing, target] = [false, true].map(kept => {
      const { pictures, pixels } = createPixelSource(40, 40, kept);
      pixels.bytes = new Uint8Array(40 * 40 * 4);
      return pictures;
    });
  for (const pictures of [[...passing, ...target], ...Array(12).fill([])]) {
    pages.begin();
    await Promise.all(pages.place(pictures).map(page => page.ready));
    pages.sweep();
  }
  assert.deepEqual([passing[0].page, target[0].page?.width], [undefined, 42]);
});

test('a page of what moves goes soon after the last of it was drawn', async () => {
  const { pages } = pagesOnly(),
    frame = async pictures => {
      pages.begin();
      await Promise.all(pages.place(pictures).map(page => page.ready));
      pages.sweep();
    },
    image = { width: 60, height: 60 },
    texts = Array.from({ length: 30 }, () => ({ width: 100, height: 40, passing: true }));
  // In each frame one of the texts is drawn for the last time, and all of them move.
  for (let i = 0; i < texts.length; i++) {
    for (const text of texts.slice(i)) {
      pages.forget(text);
      text.gone = false;
    }
    await frame([image, ...texts.slice(i)]);
    assert.ok(pages.status().pages <= 13, `${pages.status().pages} pages`);
  }
  for (let i = 0; i < 12; i++) await frame([]);
  assert.equal(pages.status().pages, 1);
  assert.notEqual(image.page, undefined);
  assert.equal(texts.at(-1).page, undefined);
});

test('another game gets every picture anew', async () => {
  const { made, pages } = pagesOnly(),
    pictures = [30, 20, 10].map(size => ({ width: size, height: size })),
    frame = async () => {
      pages.begin();
      await Promise.all(pages.place(pictures).map(page => page.ready));
      pages.sweep();
    };
  await frame();
  await frame();
  assert.equal(made.length, 1);
  pages.clear();
  assert.deepEqual([made[0].released, pages.status().pages, pages.status().bytes], [true, 0, 0]);
  await frame();
  assert.equal(made.length, 2);
  assert.ok(pictures.every(({ page }) => page === made[1] && page.lease !== undefined));
});

test('pixels that were read back keep their colour under any alpha', () => {
  const width = 5,
    height = 2,
    rows = [
      [
        [255, 0, 10, 255],
        [0, 0, 0, 0],
        [64, 32, 0, 128],
        [1, 1, 1, 1],
        [200, 99, 50, 200]
      ],
      [
        [254, 200, 128, 254],
        [30, 60, 90, 90],
        [0, 0, 0, 255],
        [5, 0, 0, 10],
        [255, 255, 255, 255]
      ]
    ],
    source = createPixelSource(width, height),
    [picture] = source.pictures;
  // The classic renderer gives premultiplied rows from the bottom up.
  source.pixels.bytes = new Uint8Array(rows.toReversed().flat(2));
  Object.assign(picture, { x: 1, y: 1 });
  const page = { width: width + 2, height: height + 2 },
    bytes = createPagePainter(() => assert.fail('no canvas is needed'), page, true)(page, [picture]),
    at = (x, y) => [...bytes.subarray((y * page.width + x) * 4, (y * page.width + x) * 4 + 4)];
  assert.deepEqual(
    [0, 1, 2, 3, 4].map(x => at(x + 1, 1)),
    [
      [255, 0, 10, 255],
      [0, 0, 0, 0],
      [128, 64, 0, 128],
      [255, 255, 255, 1],
      [255, 126, 64, 200]
    ]
  );
  assert.deepEqual(at(1, 2), [255, 201, 129, 254]);
  assert.deepEqual(at(2, 2), [85, 170, 255, 90]);
  assert.deepEqual(at(4, 2), [128, 0, 0, 10]);
  // The pixel around a picture repeats its edge.
  assert.deepEqual([at(0, 0), at(6, 3), at(1, 3)], [rows[0][0], rows[1][4], at(1, 2)]);
});

/** Draws pictures with tints, frame by frame, and gives what each frame draws for them. */
function tinting() {
  const pages = createPages({
      paint: createPagePainter(() => assert.fail('no canvas is needed'), {}, true),
      lease: async (_width, _height, bytes) => ({ bytes, release() {} }),
      copy: ({ bytes }) => bytes,
      onTrouble: assert.fail
    }),
    tints = createTints(pages),
    list = createDrawList(tints),
    clip = { x0: 0, y0: 0, x1: 100, y1: 100 };
  const frame = async (...draws) => {
    pages.begin();
    list.reset(100, 100);
    for (const [picture, tint] of draws)
      list.quad(
        picture,
        { blend: 'normal', alpha: 1, tint },
        true,
        clip,
        9,
        9,
        19,
        9,
        19,
        19,
        9,
        19,
        0,
        0,
        2,
        0,
        2,
        1,
        0,
        1
      );
    const drawn = Array.from({ length: list.length }, (_, i) => ({ ...list.draws[i] }));
    await Promise.all(pages.place([...new Set(drawn.map(({ picture }) => picture))]).map(page => page.ready));
    tints.sweep();
    pages.sweep();
    return drawn;
  };
  return {
    pages,
    frame,
    async frames(count, ...draws) {
      for (let i = 1; i < count; i++) await frame(...draws);
      return frame(...draws);
    }
  };
}

const target = (width, height, texels = Array(width * height).fill([200, 100, 50, 255])) => {
  const { pictures, pixels } = createPixelSource(width, height, true);
  pixels.bytes = new Uint8Array(texels.flat());
  return pictures[0];
};

test('a picture that keeps its tint is drawn from a copy that has the tint in its pixels', async () => {
  const { pages, frame, frames } = tinting(),
    picture = target(2, 1, [
      [200, 100, 50, 255],
      [128, 64, 0, 128]
    ]),
    at = ({ page, x, y }, column) => [...page.lease.bytes.subarray((y * page.width + x + column) * 4).subarray(0, 4)],
    // Red stays, green is halved and blue is a quarter.
    tint = 0x4080ff;
  for (let i = 0; i < 4; i++)
    assert.deepEqual(await frame([picture, tint]).then(([one]) => [one.picture, one.tint]), [picture, tint]);
  const [{ picture: copy, tint: left }] = await frame([picture, tint]);
  assert.notEqual(copy, picture);
  assert.equal(left, 0xffffff);
  // The pixels around the copy have the tint as well.
  assert.deepEqual(
    [-1, 0, 1].map(column => at(copy, column)),
    [
      [200, 50, 13, 255],
      [200, 50, 13, 255],
      [255, 64, 0, 128]
    ]
  );
  assert.deepEqual(at(picture, 0), [200, 100, 50, 255]);
  // A copy that goes on to another page is not given its tint again.
  const { page } = copy,
    others = [];
  for (let i = 0; i < 40; i++) {
    others.push([target(1, 1), 0xffffff]);
    await frame([picture, tint], ...others);
  }
  assert.notEqual(copy.page, page);
  assert.deepEqual(at(copy, 1), [255, 64, 0, 128]);
  // After a while without it, the picture is drawn from its copy at once.
  await frames(20);
  assert.equal(copy.page, undefined);
  assert.equal((await frame([picture, tint]))[0].picture, copy);
  assert.deepEqual(at(copy, 1), [255, 64, 0, 128]);
  await frames(61);
  assert.deepEqual([copy.gone, picture.tints.size], [true, 0]);
  // The next copy ends with its picture.
  const [{ picture: next }] = await frames(5, [picture, tint]);
  assert.notEqual(next, copy);
  pages.forget(picture);
  assert.deepEqual([next.gone, next.page], [true, undefined]);
});

test('sparks of a few colours share a page, and those of many stay one picture', async () => {
  const { frame, frames } = tinting(),
    spark = target(4, 4),
    colours = [0x111111, 0xffffff, 0x222222];
  await frames(3, ...colours.map(tint => [spark, tint]));
  // One more colour comes in later. All of them are drawn from one page then.
  const all = [...colours, 0x333333].map(tint => [spark, tint]),
    drawn = await frames(9, ...all);
  assert.deepEqual(new Set(drawn.map(({ tint }) => tint)), new Set([0xffffff]));
  assert.equal(new Set(drawn.map(({ picture }) => picture)).size, 4);
  assert.equal(new Set(drawn.map(({ picture }) => picture.page)).size, 1);
  assert.ok(drawn.every(({ picture }) => picture !== spark));
  // Once the colours are gone, the picture itself is drawn again.
  assert.notEqual((await frames(30, [spark, 0xffffff]))[0].picture, spark);
  assert.equal((await frames(40, [spark, 0xffffff]))[0].picture, spark);
  const many = Array.from({ length: 9 }, (_, i) => [spark, 0x111111 * (i + 1)]);
  for (let i = 0; i < 9; i++) assert.ok((await frame(...many)).every(({ picture }) => picture === spark));
});

test('a tint that changes in every frame, and pixels that were read back once, are left to the device', async () => {
  const { pages, frame, frames } = tinting(),
    picture = target(4, 4);
  for (let i = 1; i < 90; i++) assert.equal((await frame([picture, i * 0x010203]))[0].picture, picture);
  assert.ok(picture.tints.size <= 61);
  const { pictures, pixels } = createPixelSource(4, 4);
  pixels.bytes = new Uint8Array(4 * 4 * 4);
  assert.equal((await frames(9, [pictures[0], 0x808080]))[0].picture, pictures[0]);
  assert.deepEqual([pixels.bytes, pictures[0].page.pictures.size], [undefined, 1]);
  assert.equal(pages.status().pages, 2);
});

test('the classic renderer takes over from slow frames that follow each other, not from one long one', () => {
  const pace = createPace(),
    frames = (count, ms, pixels = 0) => {
      for (let i = 0; i < count; i++) pace.took(ms, pixels);
    };
  frames(100, 4);
  pace.took(900, 5e6);
  frames(4, 9);
  assert.equal(pace.resting, false);
  frames(200, 2);
  // A frame that takes a little longer now and then is no reason either.
  for (let i = 0; i < 100; i++) {
    pace.took(14, 1e5);
    pace.took(3, 0);
  }
  assert.equal(pace.resting, false);
  frames(4, 80, 4e6);
  assert.equal(pace.resting, false);
  frames(1, 80, 4e6);
  assert.equal(pace.resting, true);
});

test('a frame may take as long as the frame rate of the game leaves it', () => {
  const rests = (rate, ms) => {
    const pace = createPace(() => rate);
    for (let i = 0; i < 1000; i++) pace.took(ms, 0);
    return pace.resting;
  };
  assert.deepEqual(
    [
      [60, 9.9],
      [60, 11],
      [30, 11],
      [30, 19.9],
      [30, 21],
      // Many frames a second leave no less time, few no more, and a stage that does not say counts as one of 60.
      [120, 9.9],
      [5, 21],
      [undefined, 9.9],
      [undefined, 11]
    ].map(([rate, ms]) => rests(rate, ms)),
    [false, true, false, false, true, false, true, false, true]
  );
});

test('Egret 7 goes on once little changes, and waits longer where it was wrong', () => {
  const pace = createPace(),
    tire = () => {
      for (let i = 0; i < 20 && !pace.resting; i++) pace.took(50, 5e6);
      assert.equal(pace.resting, true);
    },
    /** Frames of the classic renderer until Egret 7 goes on; `changing` are the pixels each look finds. */
    rest = (changing, most = 2000) => {
      for (let frame = 1; frame <= most; frame++) {
        if (pace.due()) pace.looked(1, changing(frame));
        if (!pace.resting) return frame;
      }
      return undefined;
    };
  tire();
  // A look takes two frames, and one that still finds changes is followed by others.
  assert.equal(
    rest(() => 5e6, 200),
    undefined
  );
  assert.ok(rest(() => 1000) <= 31);
  const waits = [];
  for (let i = 0; i < 9; i++) {
    tire();
    waits.push(rest(() => 0, 5000));
  }
  assert.deepEqual(waits, [61, 121, 241, 481, 961, 1921, 3601, 3601, 3601]);
  for (let i = 0; i < 700; i++) pace.took(3, 0);
  tire();
  assert.equal(
    rest(() => 0),
    31
  );
  // Where the walk alone takes too long, the classic renderer keeps the stage.
  tire();
  for (let i = 0; i < 1000; i++) if (pace.due()) pace.looked(6, 0);
  assert.equal(pace.resting, true);
});

test('a look counts what is not as it was in the last one', () => {
  const look = createLook(sameDescription),
    group = {},
    filter = {},
    see = (angle, version) => {
      look.begin();
      assert.equal(look.on, true);
      look.see(group, [filter, angle], 1000);
      look.see(filter, [version], 50);
      return look.end();
    };
  assert.equal(see(1, 1), 1050);
  assert.equal(see(1, 1), 0);
  assert.equal(see(1 + 1e-9, 2), 50);
  assert.equal(see(2, 2), 1000);
  assert.equal(look.on, false);
});

test('a frame that waits for the device is late, and one that is refused or waits for too long is not', () => {
  let ms = 0,
    refusedFrames = 0,
    state = 'ready';
  const patience = createPatience(() => ms),
    game = { getFrameUsage: () => ({ refusedFrames }), host: { getSessionStatus: () => ({ state }) } },
    isLate = (change = () => {}) => {
      const before = patience.refusedOf(game);
      change();
      return patience.isLate(game, before);
    };
  assert.equal(isLate(), true, 'also when nothing is left to be sent');
  ms = 500;
  assert.equal(isLate(), true);
  ms = 700;
  assert.equal(isLate(), false, 'for too long');
  patience.done();
  assert.equal(isLate(), true, 'after a frame that was drawn it waits anew');
  assert.equal(
    isLate(() => refusedFrames++),
    false,
    'too much for a frame'
  );
  assert.equal(isLate(), true);
  state = 'recovering';
  assert.equal(isLate(), false, 'the device is lost');
  // An engine that tells nothing of it.
  assert.equal(createPatience().isLate({ host: {} }, 0), true);
});
