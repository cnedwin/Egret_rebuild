// SPDX-License-Identifier: Apache-2.0
// The rulers that judge a picture gathered from many frames: what they count as flicker, as a trail and as lost detail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareFrames, createFlickerRuler, createTrailRuler } from '../../examples/open-world/kit/steadiness.mjs';

const WIDTH = 16,
  HEIGHT = 8;
/** A grey picture from a brightness for each pixel. */
const picture = level => {
  const out = new Uint8Array(WIDTH * HEIGHT * 4);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    out.fill(level(i % WIDTH, Math.floor(i / WIDTH)), i * 4, i * 4 + 3);
    out[i * 4 + 3] = 255;
  }
  return out;
};
const near = (value, wanted, message) => assert.ok(Math.abs(value - wanted) < 0.01, `${message}: ${value}`);

test('TA01 flicker is the change between frames that the reference does not have', () => {
  const still = createFlickerRuler(WIDTH, HEIGHT);
  for (const level of [100, 110, 100]) still.add(picture(x => (x < 8 ? level : 100)));
  near(still.result().mean, 5, 'half the pixels change by 10');
  near(still.result().worst, 10, 'the worst pixel');
  assert.equal(still.result().pairs, 2);

  const moving = createFlickerRuler(WIDTH, HEIGHT);
  for (const level of [100, 140, 90])
    moving.add(
      picture(() => level + 5),
      picture(() => level)
    );
  near(moving.result().mean, 0, 'a scene that changes as it should is steady');
});

test('TA02 flicker of squares leaves out what only moves within one', () => {
  const pixels = createFlickerRuler(WIDTH, HEIGHT),
    squares = createFlickerRuler(WIDTH, HEIGHT, 4);
  for (const at of [0, 1, 2]) {
    const line = picture(x => (x % 4 === at ? 200 : 100));
    pixels.add(line);
    squares.add(line);
  }
  assert.ok(pixels.result().mean > 40);
  near(squares.result().mean, 0, 'the line stays in its square');
  assert.equal(squares.result().each.length, 8);
});

test('TA03 a trail is what is wrong where the moving thing has just been', () => {
  const empty = picture(() => 100),
    thing = at => picture(x => (x === at ? 220 : 100)),
    clean = createTrailRuler(WIDTH, HEIGHT, empty, 3),
    dirty = createTrailRuler(WIDTH, HEIGHT, empty, 3);
  for (let at = 0; at < 8; at++) {
    clean.add(thing(at), thing(at));
    // One frame later a third of the thing is still seen, and something far away is wrong too, which is no trail.
    dirty.add(
      picture(x => (x === at ? 220 : x === at - 1 ? 140 : x === 15 ? 0 : 100)),
      thing(at)
    );
  }
  near(clean.result().mean, 0, 'no trail');
  assert.ok(clean.result().pixels > 0);
  const { byAge, mean } = dirty.result();
  near(byAge[0], 40, 'one frame after');
  near(byAge[1], 0, 'two frames after');
  assert.ok(mean > 10 && mean < 20, String(mean));

  // The thing's soft rim shows a little of it still: whatever is wrong there is not a trail.
  const rim = createTrailRuler(WIDTH, HEIGHT, empty, 1);
  for (let at = 0; at < 8; at++)
    rim.add(
      picture(x => (x === at ? 220 : x === at - 1 ? 160 : 100)),
      picture(x => (x === at ? 220 : x === at - 1 ? 103 : 100))
    );
  assert.equal(rim.result().mean, 0);
});

test('TA04 comparing frames tells blur from noise', () => {
  const sharp = picture(x => (x % 2 ? 150 : 100)),
    soft = picture(x => (x % 2 ? 135 : 115)),
    same = compareFrames(sharp, sharp, WIDTH, HEIGHT);
  near(same.error, 0, 'equal');
  near(same.detail, 1, 'all detail');
  const blurred = compareFrames(soft, sharp, WIDTH, HEIGHT);
  near(blurred.error, 15, 'error');
  near(blurred.detail, 0.4, '20 of 50 steps of contrast are left');
  const half = compareFrames(
    picture((x, y) => (y < 4 ? 0 : x % 2 ? 150 : 100)),
    sharp,
    WIDTH,
    HEIGHT,
    (x, y) => y >= 4
  );
  near(half.error, 0, 'only the masked pixels count');
});
