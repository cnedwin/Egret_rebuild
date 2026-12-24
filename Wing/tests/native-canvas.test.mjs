// SPDX-License-Identifier: Apache-2.0
// The canvas of a native game draws what the canvas of a page does. The values here are those of the specification, and
// of Chromium where it leaves them open.
import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import { bytesOf } from '../server/native-codec.mjs';
import { encodePng } from '../server/native-png.mjs';
import { createSurface, Path2D } from '../server/native-surface.mjs';

/** A canvas with its pen, its alphas as rows, the colour of a pixel, and how many pixels it covers in all. */
function canvas(width, height, ...more) {
  const surface = createSurface(undefined, width, height, ...more),
    pen = surface.getContext('2d'),
    pixel = (x, y) => [...surface.data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)],
    alpha = (x, y) => pixel(x, y)[3],
    alphas = () => Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => alpha(x, y)));
  return {
    surface,
    pen,
    pixel,
    alpha,
    alphas,
    area: () =>
      alphas()
        .flat()
        .reduce((sum, value) => sum + value / 255, 0)
  };
}
const near = (value, wanted, by = 1) => assert.ok(Math.abs(value - wanted) <= by, `${value} is not ${wanted}`);
const nearly = (values, wanted, by = 1) => values.forEach((value, i) => near(value, wanted[i], by));

test('a shape covers each pixel as far as it reaches into it', () => {
  const { pen, alphas, area } = canvas(6, 4);
  pen.fillRect(0.5, 1, 2, 1.25);
  assert.deepEqual(alphas(), [
    [0, 0, 0, 0, 0, 0],
    [128, 255, 128, 0, 0, 0],
    [32, 64, 32, 0, 0, 0],
    [0, 0, 0, 0, 0, 0]
  ]);
  // A side that is given the other way round is the same box.
  const same = canvas(6, 4);
  same.pen.fillRect(2.5, 2.25, -2, -1.25);
  assert.deepEqual(same.alphas(), alphas());
  pen.reset();
  pen.beginPath();
  pen.moveTo(0, 0);
  pen.lineTo(6, 0);
  pen.lineTo(0, 4);
  pen.fill();
  near(area(), 12, 0.05);
  const disc = canvas(40, 40);
  disc.pen.arc(20, 20, 15, 0, 7);
  disc.pen.fill();
  near(disc.area(), Math.PI * 225, 2);
  assert.equal(disc.alpha(20, 20), 255);
  disc.pen.arc(20, 20, 10, 0, 7);
  disc.pen.clearRect(0, 0, 40, 40);
  disc.pen.fill('evenodd');
  near(disc.area(), Math.PI * 125, 2);
  assert.equal(disc.alpha(20, 20), 0);
  disc.pen.fill();
  assert.equal(disc.alpha(20, 20), 255);
  // What lies beside the canvas is no trouble, and what is no number draws nothing.
  const wide = canvas(4, 4);
  wide.pen.fillRect(-1e6, 1, 2e6, 1);
  wide.pen.fillRect(NaN, 0, 4, 4);
  assert.deepEqual(
    wide.alphas().map(row => row[3]),
    [0, 255, 0, 0]
  );
});

test('a line has the width, the ends, the corners and the dashes that it is told', () => {
  const lines = draw => {
    const made = canvas(20, 12);
    made.pen.lineWidth = 4;
    draw(made.pen);
    made.pen.stroke();
    return made;
  };
  const line = pen => {
    pen.moveTo(5, 6);
    pen.lineTo(15, 6);
  };
  const flat = lines(line);
  assert.equal(flat.area(), 40);
  assert.deepEqual([flat.alpha(4, 5), flat.alpha(5, 4), flat.alpha(14, 7), flat.alpha(15, 5)], [0, 255, 255, 0]);
  const capped = kind =>
    lines(pen => {
      pen.lineCap = kind;
      line(pen);
    });
  assert.equal(capped('square').area(), 56);
  near(capped('round').area(), 40 + Math.PI * 4, 0.3);
  const corner = (join, limit = 10) =>
    lines(pen => {
      pen.lineJoin = join;
      pen.miterLimit = limit;
      pen.moveTo(4, 10);
      pen.lineTo(4, 4);
      pen.lineTo(14, 4);
    });
  assert.deepEqual(
    [corner('miter').alpha(2, 2), corner('miter', 1).alpha(2, 2), corner('bevel').alpha(2, 2)],
    [255, 0, 0]
  );
  near(corner('miter').area(), 64, 0.1);
  near(corner('bevel').area(), 62, 0.1);
  near(corner('round').area(), 60 + Math.PI, 0.2);
  const dashed = lines(pen => {
    pen.setLineDash([3, 2]);
    pen.lineDashOffset = 1;
    line(pen);
  });
  assert.deepEqual(
    dashed
      .alphas()[5]
      .slice(5, 15)
      .map(value => value / 255),
    [1, 1, 0, 0, 1, 1, 1, 0, 0, 1]
  );
  assert.deepEqual(dashed.pen.getLineDash(), [3, 2]);
  dashed.pen.setLineDash([1, 2, 3]);
  assert.deepEqual(dashed.pen.getLineDash(), [1, 2, 3, 1, 2, 3]);
  // Points are where the canvas was when they were set, and the line is as wide as it makes it when it is drawn.
  const scaled = lines(pen => {
    line(pen);
    pen.scale(1, 0.5);
  });
  assert.equal(scaled.area(), 20);
  // Two parts of a line that lie over each other cover once.
  const over = lines(pen => {
    pen.globalAlpha = 0.5;
    line(pen);
    line(pen);
  });
  near(over.alpha(10, 6), 128);
  const box = canvas(8, 8);
  box.pen.lineWidth = 2;
  box.pen.strokeRect(2, 2, 4, 4);
  assert.equal(box.area(), 32);
});

test('paths take the calls of a page and the texts of SVG', () => {
  const drawn = path => {
    const made = canvas(30, 30);
    made.pen.fill(path);
    return made;
  };
  const alike = (one, other) => {
    const [a, b] = [drawn(one).alphas().flat(), drawn(other).alphas().flat()];
    assert.ok(a.some(value => value > 0));
    a.forEach((value, i) => near(value, b[i], 3));
  };
  const box = new Path2D();
  box.rect(4, 4, 10, 6);
  alike(box, new Path2D('M4 4h10v6h-10z'));
  alike(box, new Path2D('m4,4 10,0 0,6 -10,0Z'));
  const round = new Path2D();
  round.roundRect(3, 3, 20, 14, [4, 8]);
  alike(round, new Path2D('M7 3H15A8 8 0 0 1 23 11V13A4 4 0 0 1 19 17H11A8 8 0 0 1 3 9V7A4 4 0 0 1 7 3Z'));
  const curve = new Path2D();
  curve.moveTo(2, 2);
  curve.bezierCurveTo(10, 0, 20, 10, 12, 20);
  curve.bezierCurveTo(4, 30, 2, 20, 2, 12);
  alike(curve, new Path2D('M2 2C10 0 20 10 12 20S2 20 2 12'));
  const bent = new Path2D();
  bent.moveTo(2, 10);
  bent.quadraticCurveTo(8, 0, 14, 10);
  bent.quadraticCurveTo(20, 20, 26, 10);
  alike(bent, new Path2D('M2 10Q8 0 14 10T26 10'));
  // A shape leaves nothing behind for the next one.
  assert.deepEqual(drawn(bent).surface.data, drawn(bent).surface.data);
  // What stands after a mistake is left out.
  alike(new Path2D('M4 4h10v6h-10z what'), box);
  const turned = new Path2D();
  turned.addPath(box, { a: 0, b: 1, c: -1, d: 0, e: 20, f: 0 });
  assert.deepEqual([drawn(turned).alpha(15, 10), drawn(turned).alpha(5, 5)], [255, 0]);
  const corner = new Path2D();
  corner.moveTo(5, 25);
  corner.arcTo(5, 5, 25, 5, 8);
  corner.lineTo(25, 5);
  corner.lineTo(25, 25);
  near(drawn(corner).area(), 400 - (64 - Math.PI * 16), 0.5);
  const { pen } = canvas(30, 30);
  assert.deepEqual([pen.isPointInPath(round, 3.5, 3.5), pen.isPointInPath(round, 12, 10)], [false, true]);
  pen.lineWidth = 2;
  assert.deepEqual([pen.isPointInStroke(box, 4.5, 7), pen.isPointInStroke(box, 8, 7)], [true, false]);
  assert.throws(() => pen.arc(5, 5, -1, 0, 1), { name: 'IndexSizeError' });
  assert.throws(() => pen.roundRect(0, 0, 4, 4, [-1]), RangeError);
});

test('gradients and patterns paint where the canvas is when they are used', () => {
  const across = canvas(11, 2),
    { pen } = across,
    way = pen.createLinearGradient(0.5, 0, 10.5, 0);
  way.addColorStop(1, 'rgba(0, 0, 200, .5)');
  way.addColorStop(0, '#c80000');
  pen.fillStyle = way;
  assert.equal(pen.fillStyle, way);
  pen.fillRect(0, 0, 11, 1);
  nearly(across.pixel(0, 0), [200, 0, 0, 255]);
  nearly(across.pixel(5, 0), [100, 0, 100, 191], 2);
  nearly(across.pixel(10, 0), [0, 0, 200, 128]);
  assert.throws(() => way.addColorStop(2, 'red'), { name: 'IndexSizeError' });
  assert.throws(() => way.addColorStop(0, 'reddish'), { name: 'SyntaxError' });
  const around = canvas(21, 21),
    glow = around.pen.createRadialGradient(0, 0, 0, 0, 0, 10);
  glow.addColorStop(0, 'white');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  around.pen.fillStyle = glow;
  around.pen.translate(10.5, 10.5);
  around.pen.fillRect(-10.5, -10.5, 21, 21);
  near(around.alpha(10, 10), 255);
  near(around.alpha(15, 10), 128, 2);
  assert.equal(around.alpha(0, 0), 0);
  const turn = canvas(9, 9),
    wheel = turn.pen.createConicGradient(0, 4.5, 4.5);
  wheel.addColorStop(0, '#000');
  wheel.addColorStop(1, '#fff');
  turn.pen.fillStyle = wheel;
  turn.pen.fillRect(0, 0, 9, 9);
  assert.deepEqual(
    [turn.pixel(4, 8)[0], turn.pixel(0, 4)[0], turn.pixel(4, 0)[0]].map(value => Math.round(value / 64)),
    [1, 2, 3]
  );
  const tile = canvas(2, 2);
  tile.pen.fillStyle = 'red';
  tile.pen.fillRect(0, 0, 1, 1);
  const tiled = canvas(6, 4);
  tiled.pen.fillStyle = tiled.pen.createPattern(tile.surface, 'repeat');
  tiled.pen.translate(1, 0);
  tiled.pen.fillRect(-1, 0, 6, 4);
  assert.deepEqual(tiled.alphas()[2], [0, 255, 0, 255, 0, 255]);
  assert.equal(tiled.alpha(1, 1), 0);
  tiled.pen.reset();
  tiled.pen.fillStyle = tiled.pen.createPattern(tile.surface, 'repeat-x');
  tiled.pen.fillRect(0, 0, 6, 4);
  assert.deepEqual(
    [tiled.alphas()[0], tiled.alphas()[2]],
    [
      [255, 0, 255, 0, 255, 0],
      [0, 0, 0, 0, 0, 0]
    ]
  );
  assert.throws(() => pen.createPattern(tile.surface, 'twice'), { name: 'SyntaxError' });
});

test('a picture is drawn whole or in part, smoothly or dot by dot', () => {
  const from = canvas(4, 2);
  for (const [i, color] of ['#f00', '#0f0', '#00f', '#fff'].entries()) {
    from.pen.fillStyle = color;
    from.pen.fillRect(i, 0, 1, 2);
  }
  const to = canvas(8, 4),
    row = () =>
      Array.from({ length: 8 }, (_, x) =>
        to
          .pixel(x, 1)
          .slice(0, 3)
          .map(value => Math.round(value / 85))
          .join('')
      );
  to.pen.imageSmoothingEnabled = false;
  to.pen.drawImage(from.surface, 0, 0, 8, 4);
  assert.deepEqual(row(), ['300', '300', '030', '030', '003', '003', '333', '333']);
  to.pen.imageSmoothingEnabled = true;
  to.pen.drawImage(from.surface, 0, 0, 8, 4);
  nearly(to.pixel(1, 1), [191, 64, 0, 255]);
  nearly(to.pixel(0, 1), [255, 0, 0, 255]);
  to.pen.clearRect(0, 0, 8, 4);
  // A part, turned over, and one that is partly beside the picture.
  to.pen.scale(-1, 1);
  to.pen.drawImage(from.surface, 1, 0, 2, 1, -4, 0, 2, 1);
  assert.deepEqual(
    [to.pixel(2, 0), to.pixel(3, 0)],
    [
      [0, 0, 255, 255],
      [0, 255, 0, 255]
    ]
  );
  to.pen.reset();
  to.pen.drawImage(from.surface, -2, 0, 4, 2, 0, 0, 4, 2);
  assert.deepEqual(
    to.alphas()[0].map(value => value / 255),
    [0, 0, 1, 1, 0, 0, 0, 0]
  );
  // It may be the canvas itself.
  to.pen.drawImage(to.surface, 2, 0);
  nearly(to.pixel(4, 0), [255, 0, 0, 255]);
  // Made smaller it is a sample of the picture, and its mean where the best quality is asked for.
  const small = canvas(1, 1);
  small.pen.imageSmoothingQuality = 'high';
  small.pen.drawImage(from.surface, 0, 0, 1, 1);
  nearly(small.pixel(0, 0), [128, 128, 128, 255], 2);
  // A picture that has not come yet is nothing. Something else is a mistake.
  small.pen.drawImage({ naturalWidth: 0, naturalHeight: 0, width: 4, height: 4 }, 0, 0);
  assert.throws(() => small.pen.drawImage({ width: 4, height: 4 }, 0, 0), { name: 'InvalidStateError' });
  const pixels = to.pen.createImageData(2, 1);
  pixels.data.set([1, 2, 3, 4, 5, 6, 7, 8]);
  to.pen.putImageData(pixels, 7, 3);
  to.pen.putImageData(pixels, 0, 3, 1, 0, 1, 1);
  assert.deepEqual(
    [to.pixel(7, 3), to.pixel(0, 3), to.pixel(1, 3)],
    [
      [1, 2, 3, 4],
      [0, 0, 0, 0],
      [5, 6, 7, 8]
    ]
  );
  assert.deepEqual([...to.pen.getImageData(9, 3, -2, 1).data], [1, 2, 3, 4, 0, 0, 0, 0]);
  assert.throws(() => to.pen.getImageData(0, 0, 0, 1), { name: 'IndexSizeError' });
});

test('what is there already and what comes over it are mixed as a page mixes them', () => {
  const mixed = (operation, paint = 'rgba(200, 100, 0, .5)') => {
    const { pen, pixel } = canvas(3, 1);
    pen.fillStyle = 'rgb(50, 100, 150)';
    pen.fillRect(0, 0, 2, 1);
    pen.globalCompositeOperation = operation;
    pen.fillStyle = paint;
    pen.fillRect(1, 0, 2, 1);
    return [pixel(0, 0), pixel(1, 0), pixel(2, 0)];
  };
  const under = [50, 100, 150, 255],
    none = [0, 0, 0, 0],
    alone = [200, 100, 0, 128];
  for (const [operation, ...wanted] of [
    ['source-over', under, [125, 100, 75, 255], alone],
    ['destination-over', under, under, alone],
    ['source-in', none, alone, none],
    ['source-out', none, none, alone],
    ['source-atop', under, [125, 100, 75, 255], none],
    ['destination-in', none, [50, 100, 150, 128], none],
    ['destination-out', under, [50, 100, 150, 128], none],
    ['xor', under, [50, 100, 150, 128], alone],
    ['copy', none, alone, alone],
    ['lighter', under, [150, 150, 150, 255], alone]
  ])
    mixed(operation).forEach((pixel, i) => nearly(pixel, wanted[i], 2));
  for (const [operation, wanted] of [
    ['multiply', [39, 39, 0]],
    ['screen', [211, 161, 150]],
    ['darken', [50, 100, 0]],
    ['lighten', [200, 100, 150]],
    ['difference', [150, 0, 150]],
    ['exclusion', [172, 122, 150]],
    ['overlay', [78, 78, 45]],
    ['hard-light', [167, 78, 0]]
  ])
    nearly(mixed(operation, 'rgb(200, 100, 0)')[1], [...wanted, 255], 2);
  const { pen } = canvas(1, 1);
  pen.globalCompositeOperation = 'plus';
  assert.equal(pen.globalCompositeOperation, 'source-over');
  assert.throws(() => (pen.globalCompositeOperation = 'hue'), { name: 'NotSupportedError', message: /"hue"/ });
});

test('a canvas goes back to what it was told before, and takes nothing that is no value', () => {
  const { surface, pen, alphas, alpha } = canvas(6, 3);
  pen.save();
  pen.beginPath();
  pen.rect(1, 0, 3, 3);
  pen.clip();
  pen.beginPath();
  pen.rect(2.5, 1, 9, 9);
  pen.clip();
  pen.fillRect(0, 0, 6, 3);
  assert.deepEqual(alphas(), [
    [0, 0, 0, 0, 0, 0],
    [0, 0, 128, 255, 0, 0],
    [0, 0, 128, 255, 0, 0]
  ]);
  pen.restore();
  pen.clearRect(0, 0, 6, 3);
  pen.save();
  pen.rotate(Math.PI / 2);
  pen.translate(1, -2);
  assert.deepEqual(
    Object.values(pen.getTransform()).map(value => Math.round(value)),
    [0, 1, -1, 0, 2, 1]
  );
  pen.fillRect(0, 0, 1, 1);
  assert.deepEqual([alpha(1, 1), alpha(0, 0)], [255, 0]);
  pen.restore();
  pen.restore();
  assert.deepEqual(Object.values(pen.getTransform()), [1, 0, 0, 1, 0, 0]);
  const values = ['fillStyle', 'globalAlpha', 'lineWidth', 'lineCap', 'font', 'textAlign', 'shadowBlur', 'miterLimit'],
    before = values.map(name => pen[name]);
  assert.deepEqual(before, ['#000000', 1, 1, 'butt', '10px sans-serif', 'start', 0, 10]);
  Object.assign(pen, {
    fillStyle: 'nothing',
    globalAlpha: 2,
    lineWidth: -1,
    lineCap: 'flat',
    font: 'big',
    textAlign: 'here'
  });
  Object.assign(pen, { shadowBlur: -1, miterLimit: 0 });
  assert.deepEqual(
    values.map(name => pen[name]),
    before
  );
  for (const [given, told] of [
    ['#ABC', '#aabbcc'],
    ['#11223380', 'rgba(17, 34, 51, 0.502)'],
    ['rgb(1 2 3 / 50%)', 'rgba(1, 2, 3, 0.5)'],
    ['hsl(120, 100%, 25%)', '#008000'],
    ['RebeccaPurple', '#663399'],
    ['transparent', 'rgba(0, 0, 0, 0)']
  ]) {
    pen.fillStyle = given;
    assert.equal(pen.fillStyle, told);
  }
  assert.throws(() => (pen.fillStyle = 'oklch(50% .1 20)'), { name: 'NotSupportedError', message: /#rrggbb/ });
  // A new size empties the canvas and forgets all of it.
  pen.fillRect(0, 0, 6, 3);
  surface.width = 5;
  assert.deepEqual(
    [surface.width, surface.height, pen.fillStyle, surface.data.some(value => value)],
    [5, 3, '#000000', false]
  );
  surface.width = -1;
  surface.height = 'high';
  assert.deepEqual([surface.width, surface.height, surface.toDataURL()], [300, 0, 'data:,']);
  assert.throws(() => (surface.width = 5000), RangeError);
  assert.equal(surface.getContext('webgl2'), null);
  assert.throws(() => surface.toBlob(), { name: 'NotSupportedError' });
});

test('a shadow lies under its shape, and a filter softens it', () => {
  const { pen, pixel, area, surface } = canvas(40, 40);
  pen.shadowColor = 'rgba(0, 0, 255, .5)';
  pen.shadowOffsetX = 10;
  pen.fillStyle = 'red';
  pen.scale(2, 2);
  pen.fillRect(2, 2, 4, 4);
  // The shadow does not take part in what the canvas is scaled by.
  assert.deepEqual(
    [pixel(5, 5), pixel(15, 5), pixel(23, 5)],
    [
      [255, 0, 0, 255],
      [0, 0, 255, 128],
      [0, 0, 0, 0]
    ]
  );
  surface.width = 40;
  pen.shadowColor = 'black';
  pen.shadowBlur = 8;
  pen.shadowOffsetX = 100;
  pen.fillRect(-85, 15, 10, 10);
  near(area(), 100, 2);
  assert.ok(pixel(20, 20)[3] > pixel(14, 20)[3] && pixel(14, 20)[3] > pixel(10, 20)[3] && pixel(10, 20)[3] > 0);
  surface.width = 40;
  pen.filter = 'blur(3px)';
  pen.fillStyle = '#0f0';
  pen.fillRect(15, 15, 10, 10);
  near(area(), 100, 2);
  // Its colour stays as it is where there is little of it left.
  assert.deepEqual(pixel(12, 20).slice(0, 3), [0, 255, 0]);
  near(pixel(15, 20)[3], 127, 8);
});

test('long stretches of pixels that are alike come out as they do one by one', () => {
  const [width, height] = [96, 60],
    ground = pen => {
      pen.fillStyle = '#204060';
      pen.fillRect(0, 0, width, 30);
      pen.fillStyle = 'rgba(250, 120, 30, 0.5)';
      pen.fillRect(10, 10, 70, 40);
    },
    ring = pen => {
      pen.beginPath();
      pen.arc(48, 30, 28.3, 0, 7);
      pen.rect(20.5, 18, 55, 24.25);
    },
    slope = (pen, ...way) => {
      const paint = pen.createLinearGradient(...way);
      paint.addColorStop(0, 'rgba(255, 0, 0, 0.2)');
      paint.addColorStop(1, '#00f');
      return paint;
    },
    draws = {
      disc: pen => pen.fill(),
      ring: pen => pen.fill('evenodd'),
      thin: pen => {
        pen.globalAlpha = 0.3;
        pen.fill();
      },
      down: pen => {
        pen.fillStyle = slope(pen, 0, 0, 0, height);
        pen.fill();
      },
      across: pen => {
        pen.fillStyle = slope(pen, 0, 0, width, 7);
        pen.fill('evenodd');
      },
      under: pen => {
        pen.globalCompositeOperation = 'destination-over';
        pen.fill();
      }
    };
  for (const [name, draw] of Object.entries(draws)) {
    const whole = canvas(width, height),
      strips = canvas(width, height);
    ground(whole.pen);
    ring(whole.pen);
    draw(whole.pen);
    ground(strips.pen);
    // No stretch is longer than three pixels here.
    for (let x = 0; x < width; x += 3) {
      strips.pen.save();
      strips.pen.beginPath();
      strips.pen.rect(x, 0, 3, height);
      strips.pen.clip();
      ring(strips.pen);
      draw(strips.pen);
      strips.pen.restore();
    }
    nearly([...whole.surface.data], [...strips.surface.data]);
    assert.ok(whole.area() > 0, name);
  }

  // A picture whose pixels fall on those of the canvas, beside one that a pattern puts there.
  const picture = canvas(24, 6),
    [copied, painted] = [canvas(40, 12), canvas(40, 12)];
  for (let x = 0; x < 24; x++) {
    picture.pen.fillStyle = `rgba(${x * 10}, 200, ${255 - x * 10}, ${[0, 1, 1, 0.6, 0.25, 1][Math.floor(x / 4)]})`;
    picture.pen.fillRect(x, 0, 1, 6);
  }
  for (const { pen } of [copied, painted]) {
    pen.fillStyle = 'rgba(0, 90, 40, 0.7)';
    pen.fillRect(0, 0, 40, 6);
  }
  copied.pen.drawImage(picture.surface, 7, 2);
  painted.pen.fillStyle = painted.pen.createPattern(picture.surface, 'repeat');
  painted.pen.translate(7, 2);
  painted.pen.fillRect(0, 0, 24, 6);
  nearly([...copied.surface.data], [...painted.surface.data]);
});

test('a soft edge has the curve of its width, however wide it is, and none is lost under its shape', () => {
  // How much of a normal curve lies before a place.
  const before = x => {
      const t = 1 / (1 + (0.3275911 * Math.abs(x)) / Math.SQRT2),
        rest =
          (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
            t *
            Math.exp((-x * x) / 2)) /
          2;
      return x < 0 ? rest : 1 - rest;
    },
    covered = (at, from, to, sigma) => before((to - at) / sigma) - before((from - at) / sigma);
  for (const sigma of [1.5, 4, 11, 24]) {
    const { pen, alpha } = canvas(260, 200);
    pen.shadowColor = '#000';
    pen.shadowBlur = sigma * 2;
    pen.shadowOffsetX = 1000;
    pen.fillRect(80 - 1000, 60, 100, 80);
    for (const [x, y] of [
      [130, 100],
      [80, 100],
      [70, 100],
      [130, 50],
      [180, 140],
      [190, 150],
      [60, 40]
    ])
      near(alpha(x, y), 255 * covered(x + 0.5, 80, 180, sigma) * covered(y + 0.5, 60, 140, sigma), 5);
    const soft = canvas(260, 200);
    soft.pen.filter = `blur(${sigma}px)`;
    soft.pen.fillRect(80, 60, 100, 80);
    for (const [x, y] of [
      [130, 100],
      [80, 100],
      [190, 150]
    ])
      near(soft.alpha(x, y), alpha(x, y), 1);
  }

  // A shape over its shadow, and the same two drawn one after the other.
  for (const color of ['#fff', 'rgba(255, 255, 255, 0.5)']) {
    const [once, twice] = [canvas(120, 90), canvas(120, 90)];
    for (const { pen } of [once, twice]) {
      pen.fillStyle = color;
      pen.shadowColor = 'rgba(200, 20, 90, 0.8)';
      pen.shadowBlur = 14;
      pen.shadowOffsetY = 6;
    }
    const shape = pen => {
      pen.beginPath();
      pen.roundRect(30, 20, 60, 40, 9);
      pen.fill();
    };
    shape(once.pen);
    twice.pen.translate(-500, 0);
    twice.pen.shadowOffsetX = 500;
    shape(twice.pen);
    twice.pen.shadowColor = 'transparent';
    twice.pen.translate(500, 0);
    shape(twice.pen);
    nearly([...once.surface.data], [...twice.surface.data]);
  }
});

test('a soft shadow is as strong as its shape, also where parts of the shape lie over each other', () => {
  const zigzag = pen => {
    for (const x of [45, 55, 65, 75, 85]) pen.lineTo(x, x % 20 === 5 ? 70 : 50);
    pen.bezierCurveTo(90, 40, 100, 40, 105, 70);
  };
  for (const [name, trace, width] of [
    ['a thin line', zigzag, 2],
    ['a line', zigzag, 4],
    ['a wide line', zigzag, 9],
    ['a ball', pen => pen.arc(75, 60, 22, 0, 7)],
    [
      'balls and a box',
      pen => {
        pen.arc(60, 60, 14, 0, 7);
        pen.arc(80, 52, 17, 0, 7);
        pen.rect(60, 55, 32, 19);
      }
    ],
    [
      'a line that crosses itself',
      pen => {
        for (let i = 0; i < 60; i++) pen.lineTo(45 + ((i * 37) % 60), 30 + ((i * 53) % 60));
      }
    ]
  ]) {
    const draw = ({ pen }) => {
        pen.beginPath();
        trace(pen);
        if (width) {
          Object.assign(pen, { lineWidth: width, lineJoin: 'round' });
          pen.stroke();
        } else pen.fill();
      },
      [shape, shade] = [canvas(150, 120), canvas(150, 120)];
    draw(shape);
    // The shape itself is beside the canvas, and all of its shadow is on it.
    Object.assign(shade.pen, { shadowColor: '#000', shadowBlur: 14, shadowOffsetX: 500 });
    shade.pen.translate(-500, 0);
    draw(shade);
    assert.ok(Math.abs(shade.area() / shape.area() - 1) < 0.02, name);
  }
});

test('words are drawn by the player, in the paint and at the place of a page', () => {
  // A font whose letters are as wide as half its size, from .7 of it above their line to .2 of it below.
  const calls = [],
    raster = {
      measureText: runs => runs.map(({ text, size }) => (text.length * size) / 2),
      measureTextInk: runs =>
        runs.map(({ text, size }) => ({
          ...{ width: (text.length * size) / 2, left: 0, right: (text.length * size) / 2 },
          ...{ top: -0.7 * size, bottom: 0.2 * size, ascent: 0.8 * size, descent: 0.2 * size }
        })),
      drawText(width, height, runs) {
        const { surface, pen } = canvas(width, height);
        for (const run of runs) {
          calls.push(run);
          pen.fillStyle = run.color;
          pen.fillRect(
            run.x,
            run.y + 0.1 * run.size,
            Math.min(run.maxWidth, (run.text.length * run.size) / 2),
            0.9 * run.size
          );
        }
        return surface;
      }
    },
    surface = createSurface(raster, 60, 40, ({ data }) => data),
    pen = surface.getContext('2d'),
    boxOf = () => {
      const { data } = surface;
      let [left, top, right, bottom] = [60, 40, 0, 0];
      for (let i = 0; i < 2400; i++)
        if (data[i * 4 + 3] > 127) {
          const [x, y] = [i % 60, Math.floor(i / 60)];
          [left, top, right, bottom] = [
            Math.min(left, x),
            Math.min(top, y),
            Math.max(right, x + 1),
            Math.max(bottom, y + 1)
          ];
        }
      surface.width = 60;
      return [left, top, right, bottom];
    };
  const write = (set, ...where) => {
    Object.assign(pen, { font: 'bold 20px Kai, serif', ...set });
    pen.fillText(...where);
    return boxOf();
  };
  assert.deepEqual(write({}, 'ab', 10, 20), [10, 6, 30, 24]);
  assert.deepEqual([calls[0].weight, calls[0].fontFamily, calls[0].size, calls[0].text], [700, 'Kai, serif', 20, 'ab']);
  assert.deepEqual(write({ textAlign: 'center' }, 'ab', 30, 20), [20, 6, 40, 24]);
  assert.deepEqual(write({ textAlign: 'right', textBaseline: 'top' }, 'ab', 30, 2), [10, 4, 30, 22]);
  assert.deepEqual(write({ textBaseline: 'bottom' }, 'ab', 10, 20), [10, 2, 30, 20]);
  assert.deepEqual(write({ textBaseline: 'middle' }, 'ab', 10, 20), [10, 12, 30, 30]);
  // Scaled words are drawn at the size that they are seen in, and those with less room are squeezed.
  calls.length = 0;
  pen.scale(1.5, 1.5);
  assert.deepEqual(write({}, 'ab', 4, 20), [6, 9, 36, 36]);
  assert.equal(calls[0].size, 30);
  assert.deepEqual(write({}, 'ab', 10, 20, 10)[2], 20);
  pen.translate(30, 20);
  pen.rotate(Math.PI / 2);
  nearly(write({}, 'ab', -10, 0), [26, 10, 44, 30]);
  // Whatever they are painted with is seen through the letters.
  const way = pen.createLinearGradient(0, 0, 60, 0);
  way.addColorStop(0, '#f00');
  way.addColorStop(1, '#00f');
  Object.assign(pen, { font: '20px Kai', fillStyle: way, globalAlpha: 0.5 });
  pen.fillText('ababab', 0, 20);
  nearly([...pen.getImageData(30, 15, 1, 1).data], [128, 0, 127, 128], 3);
  surface.width = 60;
  Object.assign(pen, { font: '20px Kai', strokeStyle: 'lime', lineWidth: 3 });
  calls.length = 0;
  pen.strokeText('a', 10, 20);
  assert.deepEqual([calls[0].strokeWidth, calls[0].strokeColor], [1.5, '#00ff00']);
  const room = pen.measureText('abc');
  assert.equal(room.width, 30);
  assert.deepEqual(
    [room.actualBoundingBoxAscent, room.actualBoundingBoxDescent, room.actualBoundingBoxRight].map(Math.round),
    [14, 4, 30]
  );
  assert.deepEqual([room.fontBoundingBoxAscent, room.fontBoundingBoxDescent].map(Math.round), [16, 4]);
  // The labels of the game say how wide a text is, where there are any.
  const asked = [],
    labelled = createSurface(
      raster,
      60,
      40,
      ({ data }) => data,
      (text, font, locale, baseline) => {
        asked.push([text, font, locale, baseline]);
        return { width: 17, actualBoundingBoxAscent: baseline === 'middle' ? 5 : 14 };
      }
    ).getContext('2d');
  labelled.font = 'italic 600 12pt "Noto Sans"';
  assert.equal(labelled.measureText('abc\ndef').width, 17);
  assert.deepEqual(asked, [['abc def', 'italic 600 16px "Noto Sans"', undefined, undefined]]);
  labelled.textBaseline = 'middle';
  labelled.fillText('ab', 0, 20);
  const { data } = labelled.canvas,
    first = data.findIndex((value, i) => i % 4 === 3 && value > 127);
  assert.equal(Math.floor(first / 240), 20 + 9 - 11);
  assert.throws(() => canvas(9, 9).pen.fillText('a', 0, 5), { name: 'NotSupportedError' });
});

/** The pixels of a PNG, read by the rules of the format. */
function readPng(file) {
  const all = Buffer.from(file),
    data = [];
  assert.equal(all.toString('latin1', 0, 8), '\x89PNG\r\n\x1a\n');
  let [at, width, height] = [8, 0, 0];
  while (at < all.length) {
    const length = all.readUInt32BE(at),
      name = all.toString('latin1', at + 4, at + 8),
      body = all.subarray(at + 8, at + 8 + length);
    assert.equal(all.readUInt32BE(at + 8 + length), zlib.crc32(all.subarray(at + 4, at + 8 + length)));
    if (name === 'IHDR') [width, height] = [body.readUInt32BE(0), body.readUInt32BE(4)];
    if (name === 'IDAT') data.push(body);
    at += 12 + length;
  }
  const rows = zlib.inflateSync(Buffer.concat(data)),
    stride = width * 4,
    pixels = new Uint8Array(stride * height);
  assert.equal(rows.length, (stride + 1) * height);
  for (let y = 0; y < height; y++)
    for (let i = 0; i < stride; i++) {
      const way = rows[y * (stride + 1)],
        before =
          way === 1 ? (i < 4 ? 0 : pixels[y * stride + i - 4]) : way === 2 && y > 0 ? pixels[(y - 1) * stride + i] : 0;
      pixels[y * stride + i] = rows[y * (stride + 1) + 1 + i] + before;
    }
  return { width, height, data: pixels };
}

test('the picture of a canvas is a PNG with the very same pixels', () => {
  const { surface, pen } = canvas(70, 45);
  const way = pen.createLinearGradient(0, 0, 70, 45);
  way.addColorStop(0, 'rgba(250, 40, 10, .2)');
  way.addColorStop(1, '#19e');
  pen.fillStyle = way;
  pen.fillRect(0, 5, 70, 30);
  pen.arc(35, 22, 18, 0, 7);
  pen.fillStyle = 'white';
  pen.fill();
  const url = surface.toDataURL('image/jpeg'),
    [kind, text] = url.split(',');
  assert.equal(kind, 'data:image/png;base64');
  assert.deepEqual(readPng(bytesOf(text)), { width: 70, height: 45, data: Uint8Array.from(surface.data) });
  // Noise has nothing to be told by what came before, and long runs have a lot.
  let seed = 7;
  const noise = Uint8Array.from({ length: 33 * 21 * 4 }, () => (seed = (seed * 48271) % 2147483647) & 255);
  assert.deepEqual(readPng(encodePng({ data: noise, width: 33, height: 21 })).data, noise);
  const plain = new Uint8Array(600 * 300 * 4).fill(77),
    file = encodePng({ data: plain, width: 600, height: 300 });
  assert.ok(file.length < 8000);
  assert.deepEqual(readPng(file).data, plain);
});
