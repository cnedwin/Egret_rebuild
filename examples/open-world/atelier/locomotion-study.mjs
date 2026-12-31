// SPDX-License-Identifier: Apache-2.0
import { createActorLocomotion } from './locomotion.mjs';

// The motor rides the centre line. Two small ledges and a banked board
// put the boots at different heights without changing the capsule path.
const rise = 0.06;
const grade = 0.38;
function surface(x, z) {
  if (z < 1.5) return { height: x < 0 ? -rise : rise };
  if (z < 4.5) return { height: x * grade, normal: [-grade, 1, 0] };
  return { height: 0 };
}

function course(W, root) {
  function board(x, y, z, width, length, color, angle = 0) {
    const mesh = root.addChild(new W.Mesh3D(W.createBoxGeometry3D(), W.createStandardMaterial3D({ color })));
    const half = 0.16;
    mesh.setScale(width / Math.cos(angle), half * 2, length).setRotation(0, 0, angle);
    mesh.setPosition(x + half * Math.sin(angle), y - half * Math.cos(angle), z);
    mesh.receiveShadow = true;
  }
  board(-0.45, -rise, 0, 0.9, 3, 0x667982);
  board(0.45, rise, 0, 0.9, 3, 0xa3906e);
  board(0, 0, 3, 1.8, 3, 0x779490, Math.atan(grade));
  board(0, 0, 6.5, 1.8, 4, 0x938979);
}

// Pass a fresh play or hero actor. The study owns it and the course.
// Add object to an untransformed scene. Use the same vertical 37 degree
// field of view on both runs. Call step before rendering, until it returns null.
export function createLocomotionStudy(W, actor, { adapt = true } = {}) {
  const object = new W.Object3D();
  course(W, object);
  object.addChild(actor.object);
  const world = W.createPhysicsWorld3D();
  world.createBody({ shape: { type: 'plane' } });
  const motor = W.createCharacterMotor3D(world, { position: [0, 0.91, 0], jumpSpeed: 2.6, jumpBufferTime: 0.1 });
  const driver = adapt ? createActorLocomotion(W, actor, { sample: surface, toe: true }) : null;
  let frame = 0;
  const dt = 1 / 60;
  function step() {
    if (frame >= 400) return null;
    frame++;
    const previous = motor.position[2];
    const wish = frame <= 50 || frame > 260 ? 0 : 1.15 + 1.35 * Math.min(1, Math.max(0, (frame - 130) / 65));
    world.step(dt);
    // The second tap comes just before landing and is released in the air.
    motor.update(dt, 0, wish, frame === 323 || frame === 352);
    const z = motor.position[2];
    const grounded = motor.isGrounded;
    const speed = Math.abs(z - previous) / dt;
    const verticalSpeed = motor.velocity[1];
    const yaw = 1.1 * Math.min(1, Math.max(0, (frame - 275) / 36));
    actor.object.setPosition(0, grounded ? 0 : motor.position[1] - 0.91, z).setRotation(0, yaw, 0);
    if (driver) driver.update(dt, { speed, grounded, verticalSpeed });
    else {
      actor.actions.set(!grounded ? 'jump' : speed === 0 ? 'idle' : speed < 1.475 ? 'walk' : 'run', 0.12);
      actor.update(dt);
    }
    // Two fixed close-ups make the sole clearance and angle legible.
    const close = frame <= 45 || (frame >= 160 && frame <= 190);
    const target = [0, close ? 0.34 : 0.92, z];
    const eye = close ? [-0.49, 0.29, z + 1.35] : [2.55, 1.25, z + 2.6];
    return { frame, eye, target, speed, grounded, verticalSpeed, jumped: motor.jumped };
  }
  return {
    object,
    step,
    dispose() {
      driver?.restore();
      actor.dispose();
      W.disposeSubtree3D(object);
    }
  };
}
