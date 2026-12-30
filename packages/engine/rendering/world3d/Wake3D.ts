// SPDX-License-Identifier: Apache-2.0
// A boat deposits independent foam fronts into moving water. Each remembers its
// own direction, so a change of course never bends a front already in the water.
import { World3DError, requireCount3D, requireFinite3D, requirePositive3D } from './core3D.js';
import { Attribute3D, Geometry3D } from './Geometry3D.js';
import { createUnlitMaterial3D, type ColorInput3D, type Material3D } from './Material3D.js';
import { Mesh3D } from './Mesh3D.js';

/** One hull's contact with water at the end of a step. */
export interface WakeContact3D {
  /** World position of the bow, in metres. */
  readonly x: number;
  readonly z: number;
  /** World velocity of the bow, in metres per second. */
  readonly velocityX: number;
  readonly velocityZ: number;
  /** Zero out of water, one at full contact. */
  readonly immersion: number;
}

/** A bounded history of bow waves and circular ripples. */
export interface WakeOptions3D {
  /** Maximum number of fronts, including ripples. Default 96, range 1–512. */
  readonly capacity?: number;
  /** Beam of the hull in metres. Default 2. */
  readonly width?: number;
  /** Lifetime of each front in seconds. Default 5. */
  readonly lifetime?: number;
  /** World height of the water in metres. Defaults to a flat surface at y = 0. */
  readonly heightAt?: (x: number, z: number) => number;
  /** Tint of the foam. */
  readonly color?: ColorInput3D;
}

// A bow uses the same strip topology as a closed circular ripple. The middle
// row carries its crest. Both outer rows fade to zero to soften the overlap.
const STEPS = 12;
const VERTICES = (STEPS + 1) * 3;
const INDICES = STEPS * 12;
const FOAM = [0, 0.56, 1, 0.32, 0.12, 0.25, 0.34, 0.25, 0.12, 0.32, 1, 0.56, 0];
const RING_X = Float32Array.from(FOAM, (_, i) => Math.cos(((i % STEPS) * 2 * Math.PI) / STEPS));
const RING_Z = Float32Array.from(FOAM, (_, i) => Math.sin(((i % STEPS) * 2 * Math.PI) / STEPS));
// x, z, direction x/z (both zero for a ripple), age, initial strength, spreading speed.
const STRIDE = 7;

function unit(value: number, name: string): number {
  requireFinite3D(value, name);
  if (value < 0 || value > 1) throw new World3DError('WORLD3D_INPUT_INVALID', name);
  return value;
}

// Leave headroom in a Float32 position for a velocity times a lifetime.
function metric(value: number, name: string): number {
  requireFinite3D(value, name);
  if (Math.abs(value) > 1e18) throw new World3DError('WORLD3D_INPUT_INVALID', name);
  return value;
}

/**
 * Add this mesh to the scene root at identity. Supply a single hull's contact
 * once per simulation step, after updating the water. Positions are in world
 * space. The mesh draws a layer of foam above the surface, without changing
 * the underlying water height or applying forces to the hull.
 */
export class Wake3D extends Mesh3D {
  readonly capacity: number;
  readonly width: number;
  readonly lifetime: number;
  readonly #heightAt: WakeOptions3D['heightAt'];
  readonly #foam: Material3D;
  readonly #positions: Attribute3D;
  readonly #colors: Attribute3D;
  readonly #history: Float64Array;
  #first = 0;
  #count = 0;
  #emitting = false;
  #lastX = 0;
  #lastZ = 0;
  #carry = 0;

  constructor(options: WakeOptions3D = {}) {
    const capacity = requireCount3D(options.capacity ?? 96, 'capacity', 512),
      width = metric(requirePositive3D(options.width ?? 2, 'width'), 'width'),
      lifetime = metric(requirePositive3D(options.lifetime ?? 5, 'lifetime'), 'lifetime');
    if (capacity < 1 || Math.fround(width) === 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'capacity or width');
    if (options.heightAt !== undefined && typeof options.heightAt !== 'function')
      throw new World3DError('WORLD3D_INPUT_INVALID', 'heightAt');

    const geometry = new Geometry3D(),
      positions = new Attribute3D(new Float32Array(capacity * VERTICES * 3), 3),
      colors = new Attribute3D(new Float32Array(capacity * VERTICES * 4).fill(1), 4),
      indices = new Uint16Array(capacity * INDICES);
    for (let i = 0, at = 0; i < capacity; i++) {
      for (let column = 0; column < STEPS; column++) {
        for (let row = 0; row < 2; row++) {
          const a = i * VERTICES + column * 3 + row;
          indices[at++] = a;
          indices[at++] = a + 1;
          indices[at++] = a + 3;
          indices[at++] = a + 1;
          indices[at++] = a + 4;
          indices[at++] = a + 3;
        }
      }
    }
    positions.dynamic = colors.dynamic = true;
    geometry.setAttribute('position', positions).setAttribute('color', colors).setIndex(indices);
    geometry.addGroup(0, 0);
    const foam = createUnlitMaterial3D({
      color: options.color ?? 0xe5f9ff,
      alphaMode: 'blend',
      depthWrite: false,
      side: 'double',
      vertexColors: true
    });
    // One material group limits the draw to the live prefix of the index buffer.
    super(geometry, [foam]);
    this.name = 'wake';
    this.castShadow = this.receiveShadow = this.pickable = false;
    this.frustumCulled = false;
    this.renderOrder = 1;
    this.width = width;
    this.lifetime = lifetime;
    this.capacity = capacity;
    this.#heightAt = options.heightAt;
    this.#history = new Float64Array(capacity * STRIDE);
    this.#positions = positions;
    this.#colors = colors;
    this.#foam = foam;
  }

  /** Live fronts, from boat motion and explicit ripples together. */
  get count(): number {
    return this.#count;
  }

  /**
   * Advance by nonnegative seconds. Flow is a uniform world velocity in metres
   * per second. Omit the hull to let its wake drift and fade on its own.
   */
  update(deltaSeconds: number, contact?: WakeContact3D, flowX = 0, flowZ = 0): void {
    this.#check();
    const dt = requireFinite3D(deltaSeconds, 'deltaSeconds');
    if (dt < 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'deltaSeconds');
    metric(flowX, 'flowX');
    metric(flowZ, 'flowZ');
    if (contact !== undefined) {
      if (!contact) throw new World3DError('WORLD3D_INPUT_INVALID', 'contact');
      metric(contact.x, 'x');
      metric(contact.z, 'z');
      metric(contact.velocityX, 'velocityX');
      metric(contact.velocityZ, 'velocityZ');
      unit(contact.immersion, 'immersion');
    }
    if (dt === 0) return;

    if (dt >= this.lifetime) this.clear();
    const data = this.#history;
    for (let i = 0; i < this.#count; i++) {
      const at = ((this.#first + i) % this.capacity) * STRIDE;
      data[at] = data[at]! + flowX * dt;
      data[at + 1] = data[at + 1]! + flowZ * dt;
      data[at + 4] = data[at + 4]! + dt;
    }
    while (this.#count && data[this.#first * STRIDE + 4]! >= this.lifetime) {
      this.#first = (this.#first + 1) % this.capacity;
      this.#count--;
    }

    if (contact && contact.immersion > 0) this.#emit(contact, dt, flowX, flowZ);
    else this.#emitting = false;
    this.#draw();
  }

  /** Disturb the surface at a world position. Strength is between zero and one. */
  ripple(x: number, z: number, strength = 1): void {
    this.#check();
    metric(x, 'x');
    metric(z, 'z');
    if (!unit(strength, 'strength')) return;
    this.#push(x, z, 0, 0, 0, strength, 1.2);
    this.#draw();
  }

  /** Forget all fronts and pending travel, for example when teleporting. */
  clear(): void {
    this.#emitting = false;
    this.#count = this.#first = 0;
    this.#range();
  }

  /** Retire the owned mesh resources. */
  dispose(): void {
    this.clear();
    try {
      this.geometry.dispose();
    } finally {
      this.#foam.dispose();
    }
  }

  #check(): void {
    if (this.geometry.isDisposed || this.#foam.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'wake');
  }

  #emit(contact: WakeContact3D, dt: number, flowX: number, flowZ: number): void {
    const { x, z, velocityX, velocityZ, immersion } = contact;
    if (
      this.#emitting &&
      Math.hypot(x - this.#lastX, z - this.#lastZ) > Math.hypot(velocityX, velocityZ) * dt + 4 * this.width
    )
      this.clear();
    const vx = velocityX - flowX,
      vz = velocityZ - flowZ,
      speed = Math.hypot(vx, vz);
    if (!speed) {
      this.#emitting = false;
      return;
    }
    const dx = vx / speed,
      dz = vz / speed,
      strength = immersion * (speed / (speed + 1.5)),
      spread = Math.min(speed * 0.28, 3),
      spacing = this.width * 0.35;
    if (!this.#emitting) {
      this.#push(x, z, dx, dz, 0, strength, spread);
      this.#carry = 0;
    } else {
      // Walk back from this step's endpoint in the water frame. Even after
      // a long step, only the last capacity fronts can survive.
      // Snap the last few rounding bits at a whole spacing. Repeating a
      // partition of the same journey at 24 or 60 Hz must emit the last front.
      const steps = (this.#carry + speed * dt) / spacing,
        whole = Math.floor(steps + 1e-12),
        fresh = Math.min(this.capacity, whole);
      this.#carry = Math.max(0, steps - whole) * spacing;
      for (let i = fresh - 1; i >= 0; i--) {
        const distance = this.#carry + i * spacing;
        this.#push(x - dx * distance, z - dz * distance, dx, dz, distance / speed, strength, spread);
      }
    }
    this.#lastX = x;
    this.#lastZ = z;
    this.#emitting = true;
  }

  #push(x: number, z: number, dx: number, dz: number, age: number, strength: number, spread: number): void {
    if (this.#count === this.capacity) {
      this.#first = (this.#first + 1) % this.capacity;
      this.#count--;
    }
    const data = this.#history,
      at = ((this.#first + this.#count++) % this.capacity) * STRIDE;
    data[at] = x;
    data[at + 1] = z;
    data[at + 2] = dx;
    data[at + 3] = dz;
    data[at + 4] = age;
    data[at + 5] = strength;
    data[at + 6] = spread;
  }

  #range(): void {
    const count = this.#count * INDICES;
    if (this.geometry.groups[0]?.count !== count) this.geometry.clearGroups().addGroup(0, count);
  }

  #draw(): void {
    this.#range();
    if (!this.#count) return;
    try {
      this.#writeVertices();
    } catch (error) {
      // A height sampler can fail for a newly unloaded region. Never expose
      // an incomplete strip to the next render pass.
      this.clear();
      throw error;
    }
  }

  #writeVertices(): void {
    const data = this.#history,
      positions = this.#positions.data as Float32Array,
      colors = this.#colors.data as Float32Array;
    for (let i = 0, vertex = 0; i < this.#count; i++) {
      const at = ((this.#first + i) % this.capacity) * STRIDE,
        x = data[at]!,
        z = data[at + 1]!,
        dx = data[at + 2]!,
        dz = data[at + 3]!,
        ring = dx === 0 && dz === 0,
        age = data[at + 4]!,
        life = 1 - age / this.lifetime,
        opacity = data[at + 5]! * life * life,
        radius = this.width * (ring ? 0.16 : 0.6) + data[at + 6]! * age;
      for (let column = 0; column <= STEPS; column++) {
        const side = (2 * column) / STEPS - 1;
        for (let row = -1; row <= 1; row++, vertex++) {
          const distance = radius + row * this.width * 0.1,
            back = this.width * (row * 0.38 - Math.abs(side) * 0.4),
            px = x + (ring ? RING_X[column]! * distance : dx * back - dz * side * radius),
            pz = z + (ring ? RING_Z[column]! * distance : dz * back + dx * side * radius),
            height = this.#heightAt ? this.#heightAt(px, pz) : 0;
          positions[vertex * 3] = px;
          positions[vertex * 3 + 1] = metric(height, 'heightAt') + 0.018;
          positions[vertex * 3 + 2] = pz;
          colors[vertex * 4 + 3] = row === 0 ? opacity * (ring ? 0.7 : FOAM[column]!) : 0;
        }
      }
    }
    this.#positions.touch();
    this.#colors.touch();
    this.geometry.invalidateBounds();
  }
}

/** Make a world-space wake to add directly to a scene. */
export function createWake3D(options: WakeOptions3D = {}): Wake3D {
  return new Wake3D(options);
}
