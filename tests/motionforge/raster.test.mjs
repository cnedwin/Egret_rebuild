// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  alphaBBox,
  alphaComposite,
  alphaMask,
  cloneRaster,
  countMask,
  createMask,
  createRaster,
  crop,
  dilate,
  equalVisible,
  erode,
  fillPolygon,
  fillRect,
  floodFill,
  maskAnd,
  maskBBox,
  maskNot,
  maskOr,
  pasteMasked,
  resize,
  thumbnail
} from '../../tools/motionforge/lib/raster.mjs';

/** Deterministic pseudo-random bytes (a 32-bit linear congruential generator). */
function generator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 24;
  };
}

function solid(width, height, rgba) {
  const raster = createRaster(width, height);
  for (let k = 0; k < raster.data.length; k += 4) raster.data.set(rgba, k);
  return raster;
}

function noise(width, height, seed) {
  const next = generator(seed);
  const raster = createRaster(width, height);
  for (let k = 0; k < raster.data.length; k++) raster.data[k] = next();
  return raster;
}

function pixel(raster, x, y) {
  const k = (y * raster.width + x) * 4;
  return [...raster.data.subarray(k, k + 4)];
}

/** A mask from rows of '#' (set) and '.' (clear). */
function grid(rows) {
  const mask = createMask(rows[0].length, rows.length);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) mask.data[y * mask.width + x] = row[x] === '#' ? 1 : 0;
  });
  return mask;
}

function rowsOf(mask) {
  const rows = [];
  for (let y = 0; y < mask.height; y++) {
    let row = '';
    for (let x = 0; x < mask.width; x++) row += mask.data[y * mask.width + x] ? '#' : '.';
    rows.push(row);
  }
  return rows;
}

describe('construction and size guards', () => {
  it('creates zeroed images of the requested size', () => {
    const raster = createRaster(3, 2);
    assert.equal(raster.data.length, 24);
    assert.ok(raster.data.every(v => v === 0));
    assert.equal(createMask(5, 4).data.length, 20);
  });

  it('refuses sides that are not integers from 1 to 16384', () => {
    for (const [w, h] of [
      [0, 1],
      [1, 0],
      [16385, 1],
      [2.5, 2],
      [-1, 3],
      [Number.NaN, 1]
    ]) {
      assert.throws(() => createRaster(w, h), RangeError);
      assert.throws(() => createMask(w, h), RangeError);
    }
    assert.throws(() => createRaster('4', 4), TypeError);
    assert.doesNotThrow(() => createMask(16384, 1));
  });

  it('clones independently and validates image shapes', () => {
    const raster = solid(2, 2, [1, 2, 3, 4]);
    const copy = cloneRaster(raster);
    copy.data[0] = 99;
    assert.equal(raster.data[0], 1);
    assert.throws(() => cloneRaster({ width: 2, height: 2, data: new Uint8Array(5) }), RangeError);
    assert.throws(() => cloneRaster({ width: 2, height: 2, data: [0, 0, 0, 0] }), TypeError);
    assert.throws(() => alphaBBox(createMask(2, 2)), RangeError);
  });
});

describe('crop', () => {
  it('copies the box inside the source', () => {
    const source = noise(6, 5, 1);
    const part = crop(source, 1, 2, 4, 5);
    assert.equal(part.width, 3);
    assert.equal(part.height, 3);
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 3; x++) assert.deepEqual(pixel(part, x, y), pixel(source, x + 1, y + 2));
    }
  });

  it('returns transparent pixels outside the source', () => {
    const source = solid(4, 4, [10, 20, 30, 255]);
    const part = crop(source, -2, 3, 3, 6);
    assert.equal(part.width, 5);
    assert.equal(part.height, 3);
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 5; x++) {
        const inside = x >= 2 && y === 0;
        assert.deepEqual(pixel(part, x, y), inside ? [10, 20, 30, 255] : [0, 0, 0, 0]);
      }
    }
    assert.ok(crop(source, 10, 10, 12, 11).data.every(v => v === 0));
  });

  it('crops masks and refuses empty boxes', () => {
    const mask = grid(['#..', '.#.', '..#']);
    assert.deepEqual(rowsOf(crop(mask, 1, 1, 4, 3)), ['#..', '.#.']);
    assert.throws(() => crop(mask, 2, 0, 2, 1), RangeError);
    assert.throws(() => crop(mask, 0, 0, 1.5, 1), RangeError);
  });
});

describe('alpha mask and bounding boxes', () => {
  it('reports null for empty images and the whole image when full', () => {
    assert.equal(alphaBBox(createRaster(4, 3)), null);
    assert.equal(maskBBox(createMask(4, 3)), null);
    assert.deepEqual(alphaBBox(solid(4, 3, [0, 0, 0, 1])), [0, 0, 4, 3]);
    assert.deepEqual(maskBBox(grid(['###', '###'])), [0, 0, 3, 2]);
  });

  it('bounds scattered pixels with exclusive right and bottom', () => {
    const raster = createRaster(8, 6);
    raster.data[(1 * 8 + 5) * 4 + 3] = 7;
    raster.data[(4 * 8 + 2) * 4 + 3] = 255;
    raster.data[(2 * 8 + 3) * 4] = 255;
    assert.deepEqual(alphaBBox(raster), [2, 1, 6, 5]);
    assert.deepEqual(maskBBox(grid(['....', '..#.', '.#..', '....'])), [1, 1, 3, 3]);
  });

  it('thresholds alpha', () => {
    const raster = createRaster(4, 1);
    [0, 1, 127, 128].forEach((a, i) => {
      raster.data[i * 4 + 3] = a;
    });
    assert.deepEqual([...alphaMask(raster).data], [0, 1, 1, 1]);
    assert.deepEqual([...alphaMask(raster, 128).data], [0, 0, 0, 1]);
    assert.deepEqual([...alphaMask(raster, 0).data], [1, 1, 1, 1]);
  });
});

describe('alphaComposite', () => {
  it('copies the source unchanged over fully transparent pixels', () => {
    const src = noise(16, 16, 2);
    const dst = solid(16, 16, [12, 34, 56, 0]);
    alphaComposite(dst, src, 0, 0);
    for (let k = 0; k < src.data.length; k += 4) {
      const expected = src.data[k + 3] === 0 ? [12, 34, 56, 0] : [...src.data.subarray(k, k + 4)];
      assert.deepEqual([...dst.data.subarray(k, k + 4)], expected);
    }
  });

  it('replaces the destination exactly with opaque source pixels and keeps it under alpha 0', () => {
    const dst = noise(4, 4, 3);
    const before = cloneRaster(dst);
    const src = createRaster(4, 4);
    for (let k = 0; k < 64; k += 8) src.data.set([k, 255 - k, 7, 255], k);
    for (let k = 4; k < 64; k += 8) src.data.set([200, 100, 50, 0], k);
    alphaComposite(dst, src);
    for (let k = 0; k < 64; k += 4) {
      const expected = k % 8 === 0 ? [k, 255 - k, 7, 255] : [...before.data.subarray(k, k + 4)];
      assert.deepEqual([...dst.data.subarray(k, k + 4)], expected);
    }
  });

  it('blends partial alphas to the nearest level', () => {
    const over = solid(1, 1, [0, 0, 255, 255]);
    alphaComposite(over, solid(1, 1, [255, 0, 0, 128]));
    assert.deepEqual(pixel(over, 0, 0), [128, 0, 127, 255]);
    const both = solid(1, 1, [0, 0, 255, 128]);
    alphaComposite(both, solid(1, 1, [255, 0, 0, 128]));
    assert.deepEqual(pixel(both, 0, 0), [170, 0, 85, 192]);
  });

  it('stays within half a level of the exact formula for every alpha pair', () => {
    const next = generator(4);
    for (let sa = 1; sa < 255; sa += 3) {
      for (let da = 1; da < 256; da += 5) {
        const s = [next(), next(), next()];
        const d = [next(), next(), next()];
        const dst = solid(1, 1, [...d, da]);
        alphaComposite(dst, solid(1, 1, [...s, sa]));
        const fs = sa / 255;
        const fd = da / 255;
        const outA = fs + fd * (1 - fs);
        assert.ok(Math.abs(dst.data[3] - outA * 255) <= 0.5 + 1e-9);
        for (let c = 0; c < 3; c++) {
          const exact = (s[c] * fs + d[c] * fd * (1 - fs)) / outA;
          assert.ok(Math.abs(dst.data[c] - exact) <= 0.5 + 1e-9, `sa=${sa} da=${da} channel ${c}`);
        }
      }
    }
  });

  it('clips the source at the destination edges', () => {
    const dst = createRaster(4, 4);
    const src = noise(3, 3, 5);
    for (let k = 3; k < src.data.length; k += 4) src.data[k] = 255;
    alphaComposite(dst, src, -1, 2);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const inside = x <= 1 && y >= 2;
        assert.deepEqual(pixel(dst, x, y), inside ? pixel(src, x + 1, y - 2) : [0, 0, 0, 0]);
      }
    }
    assert.doesNotThrow(() => alphaComposite(dst, src, 100, -100));
  });

  it('rebuilds an image exactly from parts cut by pixel ownership', () => {
    const original = noise(12, 10, 6);
    const owner = createMask(12, 10);
    const next = generator(7);
    for (let i = 0; i < owner.data.length; i++) owner.data[i] = next() % 3;
    const rebuilt = createRaster(12, 10);
    for (let part = 0; part < 3; part++) {
      const mask = createMask(12, 10);
      for (let i = 0; i < mask.data.length; i++) mask.data[i] = owner.data[i] === part ? 1 : 0;
      const box = maskBBox(mask);
      const layer = pasteMasked(createRaster(12, 10), original, mask);
      alphaComposite(rebuilt, crop(layer, box[0], box[1], box[2], box[3]), box[0], box[1]);
    }
    assert.ok(equalVisible(rebuilt, original));
  });
});

describe('resize', () => {
  it('keeps a constant image constant, translucent ones included', () => {
    const colour = [30, 60, 90, 200];
    const source = solid(13, 9, colour);
    for (const [w, h] of [
      [5, 4],
      [31, 17],
      [13, 20],
      [6, 9],
      [1, 1]
    ]) {
      const out = resize(source, w, h);
      assert.equal(out.width, w);
      assert.equal(out.height, h);
      for (let k = 0; k < out.data.length; k += 4) assert.deepEqual([...out.data.subarray(k, k + 4)], colour);
    }
  });

  it('leaves no dark fringe around an opaque square on transparent black', () => {
    const source = createRaster(32, 32);
    for (let y = 8; y < 24; y++) for (let x = 8; x < 24; x++) source.data.set([255, 0, 0, 255], (y * 32 + x) * 4);
    for (const [w, h] of [
      [11, 11],
      [7, 5],
      [50, 41]
    ]) {
      const out = resize(source, w, h);
      let partial = 0;
      for (let k = 0; k < out.data.length; k += 4) {
        const a = out.data[k + 3];
        if (a === 0) continue;
        if (a < 255) partial++;
        assert.deepEqual([...out.data.subarray(k, k + 3)], [255, 0, 0], `${w}×${h} pixel ${k / 4}`);
      }
      assert.ok(partial > 0, 'edges are antialiased');
    }
  });

  it('follows a linear ramp when shrinking', () => {
    const source = createRaster(256, 2);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 256; x++) source.data.set([x, x, x, 255], (y * 256 + x) * 4);
    const out = resize(source, 64, 1);
    for (let i = 4; i < 60; i++) assert.ok(Math.abs(out.data[i * 4] - (4 * i + 1.5)) <= 1, `column ${i}`);
  });

  it('is deterministic and copies when the size is unchanged', () => {
    const source = noise(37, 23, 8);
    assert.deepEqual(resize(source, 19, 41).data, resize(source, 19, 41).data);
    assert.deepEqual(resize(source, 37, 23).data, source.data);
    assert.throws(() => resize(source, 0, 5), RangeError);
  });

  it('makes thumbnails that keep the aspect ratio and never enlarge', () => {
    const wide = noise(40, 10, 9);
    const small = thumbnail(wide, 16);
    assert.deepEqual([small.width, small.height], [16, 4]);
    const tall = thumbnail(noise(3, 200, 10), 50);
    assert.deepEqual([tall.width, tall.height], [1, 50]);
    const kept = thumbnail(wide, 64);
    assert.deepEqual([kept.width, kept.height], [40, 10]);
    assert.deepEqual(kept.data, wide.data);
    assert.notEqual(kept.data, wide.data);
  });
});

describe('mask morphology', () => {
  it('dilates a single pixel into a square window', () => {
    const dot = grid(['.......', '.......', '.......', '...#...', '.......', '.......', '.......']);
    assert.deepEqual(rowsOf(dilate(dot, 3)), [
      '.......',
      '.......',
      '..###..',
      '..###..',
      '..###..',
      '.......',
      '.......'
    ]);
    assert.deepEqual(rowsOf(dilate(dot, 5)), [
      '.......',
      '.#####.',
      '.#####.',
      '.#####.',
      '.#####.',
      '.#####.',
      '.......'
    ]);
    assert.deepEqual(rowsOf(dilate(dot, 1)), rowsOf(dot));
    assert.deepEqual(rowsOf(dilate(grid(['#..', '...', '...']), 3)), ['##.', '##.', '...']);
  });

  it('erodes with pixels outside the image counted as 0', () => {
    const block = grid(['.......', '.#####.', '.#####.', '.#####.', '.#####.', '.#####.', '.......']);
    assert.deepEqual(rowsOf(erode(block, 3)), [
      '.......',
      '.......',
      '..###..',
      '..###..',
      '..###..',
      '.......',
      '.......'
    ]);
    assert.deepEqual(rowsOf(erode(block, 5)), [
      '.......',
      '.......',
      '.......',
      '...#...',
      '.......',
      '.......',
      '.......'
    ]);
    assert.deepEqual(rowsOf(erode(grid(['#####', '#####', '#####', '#####']), 3)), [
      '.....',
      '.###.',
      '.###.',
      '.....'
    ]);
  });

  it('opens away a one-pixel spur', () => {
    const shape = grid(['........', '.#####..', '.#####..', '.######.', '.#####..', '.#####..', '........']);
    const opened = dilate(erode(shape, 3), 3);
    assert.deepEqual(rowsOf(opened), [
      '........',
      '.#####..',
      '.#####..',
      '.#####..',
      '.#####..',
      '.#####..',
      '........'
    ]);
  });

  it('refuses even and non-integer window sizes', () => {
    const mask = createMask(3, 3);
    assert.throws(() => dilate(mask, 2), RangeError);
    assert.throws(() => erode(mask, 0), RangeError);
    assert.throws(() => erode(mask, 3.5), RangeError);
  });
});

describe('floodFill', () => {
  it('fills outside a closed ring without reaching inside', () => {
    const grey = createMask(9, 9);
    for (let i = 2; i <= 6; i++) {
      grey.data[2 * 9 + i] = 255;
      grey.data[6 * 9 + i] = 255;
      grey.data[i * 9 + 2] = 255;
      grey.data[i * 9 + 6] = 255;
    }
    assert.equal(floodFill(grey, 0, 0, 128), 81 - 16 - 9);
    for (let y = 0; y < 9; y++) {
      for (let x = 0; x < 9; x++) {
        const ring = (x >= 2 && x <= 6 && (y === 2 || y === 6)) || (y >= 2 && y <= 6 && (x === 2 || x === 6));
        const inside = x > 2 && x < 6 && y > 2 && y < 6;
        assert.equal(grey.data[y * 9 + x], ring ? 255 : inside ? 0 : 128, `(${x}, ${y})`);
      }
    }
  });

  it('is blocked by a ring whose pixels touch only diagonally', () => {
    const grey = createMask(9, 9);
    for (let y = 0; y < 9; y++) {
      for (let x = 0; x < 9; x++) if (Math.abs(x - 4) + Math.abs(y - 4) === 3) grey.data[y * 9 + x] = 1;
    }
    assert.equal(floodFill(grey, 4, 4, 9), 13);
    assert.equal(grey.data[0], 0);
    assert.equal(floodFill(grey, 0, 0, 9), 81 - 12 - 13);
  });

  it('changes nothing when the seed already holds the value and checks the seed', () => {
    const grey = createMask(3, 3);
    assert.equal(floodFill(grey, 1, 1, 0), 0);
    assert.throws(() => floodFill(grey, 3, 0, 1), RangeError);
    assert.throws(() => floodFill(grey, 0, 0, 256), RangeError);
  });

  it('fills a large open area without recursion', () => {
    const grey = createMask(1024, 512);
    assert.equal(floodFill(grey, 511, 300, 1), 1024 * 512);
  });
});

describe('polygon and rectangle fill', () => {
  it('fills a rectangle given as a polygon like fillRect with inclusive corners', () => {
    const polygon = fillPolygon(createMask(10, 8), [
      [2, 1],
      [6, 1],
      [6, 4],
      [2, 4]
    ]);
    const rect = fillRect(createMask(10, 8), 2, 1, 7, 5);
    assert.deepEqual(polygon.data, rect.data);
    assert.equal(countMask(rect), 20);
    const reversed = fillPolygon(createMask(10, 8), [
      [2, 4],
      [6, 4],
      [6, 1],
      [2, 1]
    ]);
    assert.deepEqual(reversed.data, rect.data);
  });

  it('fills a right triangle including its hypotenuse', () => {
    const mask = fillPolygon(createMask(10, 10), [
      [0, 0],
      [8, 0],
      [0, 8]
    ]);
    for (let y = 0; y < 10; y++) {
      for (let x = 0; x < 10; x++) assert.equal(mask.data[y * 10 + x], x + y <= 8 ? 1 : 0, `(${x}, ${y})`);
    }
    assert.equal(countMask(mask), 45);
  });

  it('fills self-intersecting polygons by the non-zero rule', () => {
    const star = [
      [10, 1],
      [15, 17],
      [1, 7],
      [19, 7],
      [5, 17]
    ];
    const mask = fillPolygon(createMask(21, 21), star);
    assert.equal(mask.data[10 * 21 + 10], 1, 'the doubly wound centre is filled');
    assert.equal(mask.data[0], 0);
    // Independent check: centres with non-zero winding are set; centres far from every edge with zero winding are not.
    const winding = (px, py) => {
      let total = 0;
      for (let i = 0; i < star.length; i++) {
        const [ax, ay] = star[i];
        const [bx, by] = star[(i + 1) % star.length];
        const side = (bx - ax) * (py - ay) - (px - ax) * (by - ay);
        if (ay <= py && by > py && side > 0) total++;
        else if (by <= py && ay > py && side < 0) total--;
      }
      return total;
    };
    const distance = (px, py) => {
      let best = Infinity;
      for (let i = 0; i < star.length; i++) {
        const [ax, ay] = star[i];
        const [bx, by] = star[(i + 1) % star.length];
        const along = ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2);
        const t = Math.max(0, Math.min(1, along));
        best = Math.min(best, Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay)));
      }
      return best;
    };
    for (let y = 0; y < 21; y++) {
      for (let x = 0; x < 21; x++) {
        if (winding(x, y) !== 0) assert.equal(mask.data[y * 21 + x], 1, `inside (${x}, ${y})`);
        else if (distance(x, y) > 0.75) assert.equal(mask.data[y * 21 + x], 0, `outside (${x}, ${y})`);
      }
    }
  });

  it('gives the same pixels whatever the point order or starting point', () => {
    const next = generator(11);
    for (let trial = 0; trial < 60; trial++) {
      const n = 3 + (next() % 7);
      const points = [];
      for (let i = 0; i < n; i++) {
        const x = (next() / 255) * 40 - 5;
        const y = (next() / 255) * 30 - 5;
        points.push(trial % 2 ? [Math.round(x), Math.round(y)] : [x, y]);
      }
      const forward = fillPolygon(createMask(32, 24), points);
      const backward = fillPolygon(createMask(32, 24), [...points].reverse());
      const rotated = fillPolygon(createMask(32, 24), [...points.slice(2), ...points.slice(0, 2)]);
      assert.deepEqual(backward.data, forward.data, `trial ${trial} reversed`);
      assert.deepEqual(rotated.data, forward.data, `trial ${trial} rotated`);
    }
  });

  it('clips polygons and rectangles to the image', () => {
    const mask = fillPolygon(createMask(6, 6), [
      [-50, -50],
      [3, -50],
      [3, 2],
      [-50, 2]
    ]);
    assert.deepEqual(mask.data, fillRect(createMask(6, 6), 0, 0, 4, 3).data);
    const rect = fillRect(createMask(4, 4), -9, 2, 99, 99, 7);
    assert.deepEqual(rowsOf(rect), ['....', '....', '####', '####']);
    assert.equal(rect.data[15], 7);
    assert.equal(countMask(fillRect(createMask(4, 4), 3, 3, 3, 9)), 0);
  });

  it('handles single points, segments and malformed input', () => {
    assert.deepEqual(rowsOf(fillPolygon(createMask(3, 3), [[1, 1]])), ['...', '.#.', '...']);
    assert.deepEqual(
      rowsOf(
        fillPolygon(createMask(5, 3), [
          [0, 0],
          [4, 2]
        ])
      ),
      ['#....', '.##..', '...##']
    );
    assert.throws(() => fillPolygon(createMask(3, 3), [[0, 0], [1]]), TypeError);
    assert.throws(
      () =>
        fillPolygon(createMask(3, 3), [
          [0, 0],
          [1, Number.POSITIVE_INFINITY]
        ]),
      RangeError
    );
    assert.throws(() => fillPolygon(createMask(3, 3), 'nope'), TypeError);
  });
});

describe('mask algebra, pasting and visible equality', () => {
  it('combines and counts masks', () => {
    const a = grid(['##..', '##..']);
    const b = grid(['.##.', '.##.']);
    assert.deepEqual(rowsOf(maskAnd(a, b)), ['.#..', '.#..']);
    assert.deepEqual(rowsOf(maskOr(a, b)), ['###.', '###.']);
    assert.deepEqual(rowsOf(maskNot(a)), ['..##', '..##']);
    assert.equal(countMask(a), 4);
    assert.throws(() => maskAnd(a, createMask(3, 2)), RangeError);
  });

  it('pastes pixels where the mask is set', () => {
    const dst = solid(3, 1, [1, 1, 1, 1]);
    const src = solid(3, 1, [9, 8, 7, 6]);
    pasteMasked(dst, src, grid(['#.#']));
    assert.deepEqual([...dst.data], [9, 8, 7, 6, 1, 1, 1, 1, 9, 8, 7, 6]);
    assert.throws(() => pasteMasked(dst, src, createMask(2, 1)), RangeError);
  });

  it('compares alpha everywhere and colour only where visible', () => {
    const a = solid(2, 1, [5, 5, 5, 0]);
    const b = solid(2, 1, [9, 9, 9, 0]);
    assert.ok(equalVisible(a, b));
    b.data[3] = 1;
    assert.ok(!equalVisible(a, b));
    a.data[3] = 1;
    assert.ok(!equalVisible(a, b));
    a.data.set([9, 9, 9], 0);
    assert.ok(equalVisible(a, b));
    assert.ok(!equalVisible(a, createRaster(1, 2)));
  });
});
