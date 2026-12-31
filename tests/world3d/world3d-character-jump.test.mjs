// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCharacterMotor3D, createPhysicsWorld3D } from '@egret/engine/world3d';

function fall(options, moving = false) {
  const world = createPhysicsWorld3D();
  const floor = moving
    ? world
        .createBody({ type: 'kinematic', shape: { type: 'box', halfExtents: [2, 0.1, 2] }, position: [0, -0.1, 0] })
        .setLinearVelocity(1, 0.5, 0)
    : world.createBody({ shape: { type: 'plane' } });
  const motor = createCharacterMotor3D(world, { position: [0, 1.55, 0], ...options });
  function step(jump = false) {
    world.step(1 / 60);
    motor.update(1 / 60, 0, 0, jump);
    return motor.jumped;
  }
  return { motor, floor, step };
}

test('an early tap is spent exactly once on landing, only inside the requested window', () => {
  const reference = fall();
  let landing = 0;
  while (!reference.motor.isGrounded && landing++ < 60) reference.step();
  assert.ok(landing > 7 && landing <= 60);
  for (const [options, early, expected] of [
    [{}, 1, false],
    [{ jumpBufferTime: 0 }, 1, false],
    [{ jumpBufferTime: 0.1 }, 7, false],
    [{ jumpBufferTime: 0.1 }, 6, true],
    [{ jumpBufferTime: 0.1, coyoteTime: 0 }, 3, true],
    [{ jumpBufferTime: 2 }, 1, true]
  ]) {
    const { motor, step } = fall(options);
    assert.equal(motor.jumpBufferTime, options.jumpBufferTime ?? 0);
    for (let i = 1; i <= landing; i++) assert.equal(step(i === landing + 1 - early), false);
    assert.equal(motor.isGrounded, true);
    assert.equal(step(), expected);
    for (let i = 0; i < 100; i++) assert.equal(step(), false);
    assert.ok(motor.isGrounded);
  }
});

test('held input stays a level by default and becomes a rising edge with buffering', () => {
  for (const buffered of [true, false]) {
    const { step, motor } = fall({ jumpBufferTime: buffered ? 0.1 : 0 });
    motor.teleport(0, 0.92, 0);
    let count = 0;
    for (let i = 0; i < 100; i++) if (step(true)) count++;
    assert.equal(count, buffered ? 1 : 2);
    if (buffered) {
      step();
      assert.ok(step(true));
    }
  }
});

test('teleport and disabling clear an outstanding press without inventing another', () => {
  for (const teleport of [true, false]) {
    const { motor, step } = fall({ jumpBufferTime: 0.6 });
    assert.equal(step(true), false);
    if (teleport) motor.teleport(0, 0.92, 0);
    else {
      motor.jumpBufferTime = 0;
      motor.jumpBufferTime = 0.6;
    }
    for (let i = 0; i < 30; i++) assert.equal(step(true), false);
    assert.ok(motor.isGrounded);
    step(false);
    assert.ok(step(true));
  }
  const { motor } = fall({ jumpBufferTime: 0.1 });
  for (const value of [-0.01, Infinity, NaN]) {
    assert.throws(() => fall({ jumpBufferTime: value }), /jumpBufferTime/);
    assert.throws(() => (motor.jumpBufferTime = value), /jumpBufferTime/);
    assert.equal(motor.jumpBufferTime, 0.1);
  }
});

test('the queued jump inherits the lift just like a fresh press on the first supported step', () => {
  const queued = fall({ jumpBufferTime: 0.1 }, true),
    fresh = fall({}, true);
  for (let i = 0; i < 60; i++) {
    const onLift = fresh.motor.groundBody === fresh.floor && fresh.motor.isGrounded;
    const a = queued.step(i === 16),
      b = fresh.step(onLift);
    assert.equal(a, b);
    if (b) {
      assert.deepEqual(queued.motor.position, fresh.motor.position);
      assert.deepEqual(queued.motor.velocity, fresh.motor.velocity);
      assert.equal(queued.motor.velocity[1], 5.5);
      return;
    }
  }
  assert.fail('the lift never launched the character');
});
