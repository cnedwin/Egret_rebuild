// SPDX-License-Identifier: Apache-2.0
// The character motion example without a browser: a lap of its walk, with every part of the pose stack at work.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { WALK, createWalker, stepMarks } from '../../examples/open-world/motion/walker.mjs';

const BALL = [0, -0.075, 0.13];
const at = (node, offset = [0, 0, 0]) => W.vec3TransformMat4([0, 0, 0], offset, node.matrixWorld);
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('the walker goes round once without sliding, holds its weapon and keeps hair and cloth off its body', () => {
  const walker = createWalker(W, { cloth: {} }, { triangles: 4000 }),
    { object, springs, colliders, chains } = walker,
    bones = walker.figure.bones,
    light = new W.Object3D(),
    marks = stepMarks(),
    frames = Math.round(WALK.strides * WALK.seconds * 60);
  assert.equal(frames, 504, 'a lap is a whole number of frames');
  walker.look.target = light;
  const find = joint => object.getObjectByName(joint);
  let slip = 0,
    miss = 0,
    deepest = 1,
    seen = 0;
  const planted = {},
    trodden = new Set();
  for (let frame = 1; frame <= frames; frame++) {
    const t = frame / 60;
    light.setPosition(1.5 + 3 * Math.sin(t), 1.7, 3 * Math.cos(t));
    if (frame % 200 === 100) walker.hit.reset().play();
    walker.update(1 / 60);
    object.updateWorldMatrices();
    miss = Math.max(miss, apart(at(walker.grip), at(bones.handL)));

    for (const [side, late] of [
      ['L', 0],
      ['R', 0.5]
    ]) {
      const strides = t / WALK.seconds - late,
        phase = strides - Math.floor(strides),
        ball = at(bones['foot' + side], BALL);
      // Between the end of the heel's roll and the toe leaving, the ball of the foot stands still.
      if (phase < 0.12 || phase > 0.58) delete planted[side];
      else {
        planted[side] ??= ball;
        slip = Math.max(slip, apart(planted[side], ball));
        marks.forEach((mark, i) => Math.hypot(ball[0] - mark.at[0], ball[2] - mark.at[2]) < 0.002 && trodden.add(i));
      }
    }

    // The first frame takes the body from its rest pose into the middle of a stride at once.
    if (frame === 1) continue;
    const cores = colliders.map(c => [at(find(c.joint), c.start), at(find(c.joint), c.end ?? c.start)]);
    let link = 0;
    for (const chain of chains) {
      const joints = [];
      for (let bone = find(chain.root.name); bone; bone = bone.children.find(child => child instanceof W.Bone3D))
        joints.push(bone);
      for (let i = 0; i < joints.length; i++, link++) {
        // Coat and short hair grow out of the body, and only the loose chains start outside everything.
        if (/^(coat|hair)/.test(chain.root.name)) continue;
        // As the pose shows it: the far end of a link is the next joint. Only the last one has none to look at.
        const p = joints[i + 1] ? at(joints[i + 1]) : springs.points.subarray(link * 3, link * 3 + 3);
        for (const collider of chain.colliders) {
          const [a, b] = cores[colliders.indexOf(collider)],
            d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
            size = d[0] ** 2 + d[1] ** 2 + d[2] ** 2,
            along = size && Math.min(1, Math.max(0, d.reduce((sum, v, k) => sum + v * (p[k] - a[k]), 0) / size));
          deepest = Math.min(
            deepest,
            apart(
              p,
              a.map((v, k) => v + d[k] * along)
            ) - collider.radius
          );
          seen++;
        }
      }
    }
    assert.equal(link, springs.linkCount);
  }
  assert.ok(apart(object.position, [0, 0, 0]) < 1e-4, `back at the start: ${object.position}`);
  assert.ok(Math.abs(object.quaternion[1]) < 1e-4, 'facing as at the start');
  assert.ok(slip < 0.0015, `a planted foot slid ${slip}`);
  assert.equal(trodden.size, marks.length, 'every mark was trodden on');
  assert.ok(miss < 1e-5, `the hand left the weapon by ${miss}`);
  assert.ok(seen > 0 && deepest > 0, `a chain was ${-deepest} inside the body`);
});
