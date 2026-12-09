// SPDX-License-Identifier: Apache-2.0
import { decodeSRGBByte } from '@egret/contracts';
import { DisplayObjectContainer, EgretError, Mesh2D } from '@egret/runtime';
import { createTexturedGeometry2D } from '@egret/contracts';
import type {
  ParticleBurstSite,
  ParticleEmitter,
  ParticleEmitterOptions,
  ParticleRange,
  ParticleShape,
  ParticleSnapshot,
  ParticleView
} from './particleTypes.js';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const linear = decodeSRGBByte;
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
type Pair = readonly [number, number];
function range(value: unknown, otherwise: Pair, least = -Infinity): Pair {
  if (value === undefined) return otherwise;
  const pair =
    typeof value === 'number'
      ? ([value, value] as const)
      : Array.isArray(value) && value.length === 2
        ? ([value[0], value[1]] as const)
        : undefined;
  if (pair === undefined || !finite(pair[0]) || !finite(pair[1]) || pair[0] > pair[1] || pair[0] < least)
    throw new EgretError('PARTICLE_OPTIONS_INVALID');
  return pair as Pair;
}
const colour = (value: unknown, otherwise: number): number => {
  if (value === undefined) return otherwise;
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > 0xffffff)
    throw new EgretError('PARTICLE_OPTIONS_INVALID');
  return value as number;
};
const unit = (value: unknown, otherwise: number): number => {
  if (value === undefined) return otherwise;
  if (!finite(value) || value < 0 || value > 1) throw new EgretError('PARTICLE_OPTIONS_INVALID');
  return value;
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const channel = (rgb: number, shift: number): number => ((rgb >> shift) & 255) / 255;

/** A stream of particles over one texture, drawn as one mesh that is built again each update. */
export function createParticleEmitter(options: ParticleEmitterOptions): ParticleEmitter {
  if (!record(options)) throw new EgretError('PARTICLE_OPTIONS_INVALID');
  const o = options;
  const maxParticles = o.maxParticles ?? 512,
    rate = o.rate ?? 50,
    drag = o.drag ?? 0,
    seed0 = o.seed ?? 1,
    running0 = o.running ?? true,
    duration = o.duration,
    align = o.alignToDirection ?? false;
  if (
    typeof align !== 'boolean' ||
    !Number.isSafeInteger(maxParticles) ||
    maxParticles < 1 ||
    maxParticles > 16384 ||
    !finite(rate) ||
    rate < 0 ||
    !finite(drag) ||
    drag < 0 ||
    !Number.isSafeInteger(seed0) ||
    typeof running0 !== 'boolean' ||
    (duration !== undefined && (!finite(duration) || duration <= 0))
  )
    throw new EgretError('PARTICLE_OPTIONS_INVALID');
  const lifetime = range(o.lifetime, [1, 1], Number.MIN_VALUE),
    speed = range(o.speed, [100, 100]),
    angle = range(o.angle, [0, 360]);
  const startScale = range(o.startScale, [1, 1], 0),
    endScale = range(o.endScale, [1, 1], 0),
    rotation0 = range(o.rotation, [0, 0]),
    spin = range(o.spin, [0, 0]);
  const startAlpha = unit(o.startAlpha, 1),
    endAlpha = unit(o.endAlpha, 0),
    startColor = colour(o.startColor, 0xffffff),
    endColor = colour(o.endColor, 0xffffff);
  const gravity = o.gravity ?? { x: 0, y: 0 };
  if (!record(gravity) || !finite(gravity.x) || !finite(gravity.y)) throw new EgretError('PARTICLE_OPTIONS_INVALID');
  const size = o.size ?? 8,
    width = typeof size === 'number' ? size : record(size) ? size.width : NaN,
    height = typeof size === 'number' ? size : record(size) ? size.height : NaN;
  if (!finite(width) || !finite(height) || width <= 0 || height <= 0) throw new EgretError('PARTICLE_OPTIONS_INVALID');
  const shape: ParticleShape = o.shape ?? { kind: 'point' };
  if (
    !record(shape) ||
    !(
      shape.kind === 'point' ||
      (shape.kind === 'rectangle' &&
        finite(shape.width) &&
        finite(shape.height) &&
        shape.width >= 0 &&
        shape.height >= 0) ||
      (shape.kind === 'circle' &&
        finite(shape.radius) &&
        shape.radius >= 0 &&
        (shape.edge === undefined || typeof shape.edge === 'boolean'))
    )
  )
    throw new EgretError('PARTICLE_OPTIONS_INVALID');
  const lease = o.texture;

  // A particle is a row of these columns: place, speed, age, life, and what it was born with.
  const STRIDE = 12,
    X = 0,
    Y = 1,
    VX = 2,
    VY = 3,
    AGE = 4,
    LIFE = 5,
    S0 = 6,
    S1 = 7,
    R0 = 8,
    SPIN = 9;
  const data = new Float64Array(maxParticles * STRIDE);
  let alive = 0,
    born = 0,
    refused = 0,
    time = 0,
    debt = 0,
    running = running0,
    closed = false,
    x = 0,
    y = 0;
  // Where the emitter was at the end of the last update: an update lays what it emits along the way from there to
  // where the emitter is now. Until an update has run since it was made, started or cleared, there is no way yet.
  let fromX = 0,
    fromY = 0,
    traced = false;
  let state = seed0 | 0 || 1;
  /** A seeded generator: the same seed, the same particles. */
  const random = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = (pair: Pair): number => (pair[0] === pair[1] ? pair[0] : mix(pair[0], pair[1], random()));

  const display = new DisplayObjectContainer();
  if (o.blendMode !== undefined) {
    try {
      display.blendMode = o.blendMode;
    } catch {
      throw new EgretError('PARTICLE_OPTIONS_INVALID');
    }
  }
  let mesh: Mesh2D | undefined;
  /**
   * Moves the particle in the row at `at` on by `seconds`: what accelerates it changes its speed first, drag takes its
   * share, and it moves at the speed it then has. `damp` is `Math.exp(-drag * seconds)`, worked out once for a step
   * that many particles share. Every motion goes through here, whether a whole update or the rest of one after a
   * particle's birth, so a force added to the acceleration applies to both.
   */
  function advance(at: number, seconds: number, damp: number): void {
    const ax = gravity.x,
      ay = gravity.y;
    data[at + VX] = (data[at + VX]! + ax * seconds) * damp;
    data[at + VY] = (data[at + VY]! + ay * seconds) * damp;
    data[at + X]! += data[at + VX]! * seconds;
    data[at + Y]! += data[at + VY]! * seconds;
  }
  /**
   * Makes one particle around (`bx`, `by`), already `age` seconds old: it is aged and moved for that time, and one
   * whose life is shorter is born and has died by now. Particles beyond the most alive are refused before they draw
   * any random numbers, as they always were.
   */
  function emit(bx: number, by: number, age: number): void {
    if (alive >= maxParticles) {
      refused++;
      return;
    }
    let px = bx,
      py = by;
    if (shape.kind === 'rectangle') {
      px += (random() - 0.5) * shape.width;
      py += (random() - 0.5) * shape.height;
    } else if (shape.kind === 'circle') {
      // Even over the area of the circle, or on its edge alone.
      const a = random() * Math.PI * 2,
        r = shape.edge === true ? shape.radius : shape.radius * Math.sqrt(random());
      px += Math.cos(a) * r;
      py += Math.sin(a) * r;
    }
    const degrees = pick(angle),
      direction = (degrees * Math.PI) / 180,
      v = pick(speed),
      at = alive * STRIDE;
    data[at + X] = px;
    data[at + Y] = py;
    data[at + VX] = Math.cos(direction) * v;
    data[at + VY] = Math.sin(direction) * v;
    data[at + AGE] = age;
    data[at + LIFE] = pick(lifetime);
    data[at + S0] = pick(startScale);
    data[at + S1] = pick(endScale);
    // Aligned, the turn picked is an offset from the way it sets off; the picks stay in the same order either way.
    const offset = pick(rotation0);
    data[at + R0] = align ? degrees + (v < 0 ? 180 : 0) + offset : offset;
    data[at + SPIN] = pick(spin);
    born++;
    // Its row stays free when its life is over before the end of the step it was born in.
    if (age >= data[at + LIFE]!) return;
    if (age > 0) advance(at, age, Math.exp(-drag * age));
    alive++;
  }
  function spawn(count: number): void {
    for (let n = 0; n < count; n++) emit(x, y, 0);
  }
  /**
   * Emits what falls due in an update of `seconds`, of which the first `span` emit: the k-th particle of the step is
   * due when what is owed reaches k, `(k - owed) / rate` into the step. It is born then, where the emitter was then on
   * its straight way through the step, and is as old at the end of the step as the time left of it. The moments follow
   * from the rate and the time alone, so the same seed gives the same particles in the same order at any frame rate.
   */
  function emitOver(seconds: number, span: number, owed: number, count: number): void {
    const dx = traced ? x - fromX : 0,
      dy = traced ? y - fromY : 0;
    for (let k = 1; k <= count; k++) {
      const age = seconds - Math.min(span, Math.max(0, (k - owed) / rate)),
        // Measured back from where the emitter is now, so that one due at the end is born exactly there.
        back = seconds > 0 ? age / seconds : 0;
      emit(x - dx * back, y - dy * back, age);
    }
  }
  function view(at: number): ParticleView {
    const t = Math.min(1, data[at + AGE]! / data[at + LIFE]!);
    const r = mix(channel(startColor, 16), channel(endColor, 16), t),
      g = mix(channel(startColor, 8), channel(endColor, 8), t),
      b = mix(channel(startColor, 0), channel(endColor, 0), t);
    return Object.freeze({
      x: data[at + X]!,
      y: data[at + Y]!,
      vx: data[at + VX]!,
      vy: data[at + VY]!,
      age: t,
      scale: mix(data[at + S0]!, data[at + S1]!, t),
      alpha: mix(startAlpha, endAlpha, t),
      color: (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255),
      rotation: data[at + R0]! + data[at + SPIN]! * data[at + AGE]!
    });
  }
  // What the mesh is built from, kept from one update to the next. They grow, doubling up to the most particles, when
  // more are alive than they hold; texture coordinates and triangles are the same for every quad and are written once.
  // The views handed to the geometry are made again only when the count of particles drawn changes.
  let held = 0,
    positions = new Float64Array(0),
    uvs = new Float64Array(0),
    lightColors = new Float64Array(0),
    indices = new Uint32Array(0),
    viewed = -1,
    views = { positions, uvs, lightColors, indices };
  function hold(count: number): void {
    if (count <= held) return;
    const size = Math.min(maxParticles, Math.max(count, held * 2, 16));
    positions = new Float64Array(size * 8);
    uvs = new Float64Array(size * 8);
    lightColors = new Float64Array(size * 16);
    indices = new Uint32Array(size * 6);
    for (let i = 0; i < size; i++) {
      const u = i * 8,
        v = i * 4,
        t = i * 6;
      // The corners in order: (0, 0), (1, 0), (1, 1), (0, 1); two triangles, 0 1 2 and 0 2 3.
      uvs[u + 2] = uvs[u + 4] = uvs[u + 5] = uvs[u + 7] = 1;
      indices[t] = indices[t + 3] = v;
      indices[t + 1] = v + 1;
      indices[t + 2] = indices[t + 4] = v + 2;
      indices[t + 5] = v + 3;
    }
    held = size;
    viewed = -1;
  }
  // The tints a particle is born and dies with, each channel from 0 to 1.
  const r0 = channel(startColor, 16),
    g0 = channel(startColor, 8),
    b0 = channel(startColor, 0),
    r1 = channel(endColor, 16),
    g1 = channel(endColor, 8),
    b1 = channel(endColor, 0);
  /** The mesh is built again from the particles alive; with none it is hidden and keeps what it had. */
  function draw(): void {
    if (alive === 0) {
      if (mesh !== undefined) mesh.visible = false;
      return;
    }
    hold(alive);
    for (let i = 0; i < alive; i++) {
      // The values `particles()` reports, read from the row without making a view of it.
      const at = i * STRIDE,
        age = data[at + AGE]!,
        t = Math.min(1, age / data[at + LIFE]!),
        scale = mix(data[at + S0]!, data[at + S1]!, t),
        hw = (width * scale) / 2,
        hh = (height * scale) / 2,
        a = ((data[at + R0]! + data[at + SPIN]! * age) * Math.PI) / 180,
        cos = Math.cos(a),
        sin = Math.sin(a),
        px = data[at + X]!,
        py = data[at + Y]!,
        o = i * 8;
      // The corners (-hw, -hh), (hw, -hh), (hw, hh) and (-hw, hh), turned about the place.
      positions[o] = px + -hw * cos - -hh * sin;
      positions[o + 1] = py + -hw * sin + -hh * cos;
      positions[o + 2] = px + hw * cos - -hh * sin;
      positions[o + 3] = py + hw * sin + -hh * cos;
      positions[o + 4] = px + hw * cos - hh * sin;
      positions[o + 5] = py + hw * sin + hh * cos;
      positions[o + 6] = px + -hw * cos - hh * sin;
      positions[o + 7] = py + -hw * sin + hh * cos;
      // The colour as it is seen, in the linear light the renderer multiplies a texture by, so that white shows as the colour given.
      const r = linear(Math.round(mix(r0, r1, t) * 255)),
        g = linear(Math.round(mix(g0, g1, t) * 255)),
        b = linear(Math.round(mix(b0, b1, t) * 255)),
        alpha = mix(startAlpha, endAlpha, t);
      for (let k = i * 16, end = k + 16; k < end; k += 4) {
        lightColors[k] = r;
        lightColors[k + 1] = g;
        lightColors[k + 2] = b;
        lightColors[k + 3] = alpha;
      }
    }
    if (viewed !== alive) {
      views = {
        positions: positions.subarray(0, alive * 8),
        uvs: uvs.subarray(0, alive * 8),
        lightColors: lightColors.subarray(0, alive * 16),
        indices: indices.subarray(0, alive * 6)
      };
      viewed = alive;
    }
    // The geometry copies what it is given, so these arrays are written again at the next update.
    const geometry = createTexturedGeometry2D(views);
    if (mesh === undefined) {
      mesh = new Mesh2D(lease, geometry);
      display.addChild(mesh);
    } else {
      mesh.setContent(lease, geometry);
      mesh.visible = true;
    }
  }
  const open = (): void => {
    if (closed) throw new EgretError('PARTICLE_CLOSED');
  };
  function place(value: unknown): number {
    if (!finite(value)) throw new EgretError('PARTICLE_OPTIONS_INVALID');
    return value;
  }

  return Object.freeze({
    get state(): 'active' | 'closed' {
      return closed ? 'closed' : 'active';
    },
    display,
    get x(): number {
      return x;
    },
    set x(value: number) {
      x = place(value);
    },
    get y(): number {
      return y;
    },
    set y(value: number) {
      y = place(value);
    },
    get running(): boolean {
      return running;
    },
    get alive(): number {
      return alive;
    },
    start(): void {
      open();
      // A start sets out from where the emitter is at the next update, not from where it was last updated.
      if (!running) traced = false;
      running = true;
    },
    stop(): void {
      running = false;
    },
    burst(count: number): void {
      if (!Number.isSafeInteger(count) || count < 0) throw new EgretError('PARTICLE_OPTIONS_INVALID');
      open();
      spawn(count);
      draw();
    },
    burstAtMany(sites: readonly ParticleBurstSite[]): void {
      // Validate and snapshot every site before changing the position, RNG or mesh.
      if (!Array.isArray(sites)) throw new EgretError('PARTICLE_OPTIONS_INVALID');
      const length = sites.length;
      if (!Number.isSafeInteger(length) || length < 0 || length > 16384)
        throw new EgretError('PARTICLE_OPTIONS_INVALID');
      const plan: ParticleBurstSite[] = [];
      let total = 0;
      for (let i = 0; i < length; i++) {
        const site: unknown = sites[i];
        if (!record(site)) throw new EgretError('PARTICLE_OPTIONS_INVALID');
        const { x, y, count } = site;
        if (!finite(x) || !finite(y) || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0)
          throw new EgretError('PARTICLE_OPTIONS_INVALID');
        total += count;
        if (total > 1048576) throw new EgretError('PARTICLE_OPTIONS_INVALID');
        plan.push({ x, y, count });
      }
      open();
      if (plan.length === 0) return;
      for (const site of plan) {
        x = site.x;
        y = site.y;
        spawn(site.count);
      }
      draw();
    },
    clear(): void {
      open();
      alive = 0;
      debt = 0;
      traced = false;
      draw();
    },
    update(seconds: number): void {
      if (!finite(seconds) || seconds < 0) throw new EgretError('PARTICLE_OPTIONS_INVALID');
      open();
      const damp = Math.exp(-drag * seconds);
      // Age and move what is alive; a particle that dies takes the place of the last one.
      for (let i = 0; i < alive; ) {
        const at = i * STRIDE;
        data[at + AGE]! += seconds;
        if (data[at + AGE]! >= data[at + LIFE]!) {
          alive--;
          data.copyWithin(at, alive * STRIDE, alive * STRIDE + STRIDE);
          continue;
        }
        advance(at, seconds, damp);
        i++;
      }
      if (running) {
        // The time left of a run that has a duration is all that is emitted for.
        const span = duration === undefined ? seconds : Math.max(0, Math.min(seconds, duration - time)),
          owed = debt;
        debt += rate * span;
        // A sum of steps that should reach a whole particle may fall short of it by the last bit of a float.
        const count = Math.floor(debt + 1e-9);
        debt = Math.max(0, debt - count);
        emitOver(seconds, span, owed, count);
        if (duration !== undefined && time + seconds >= duration) running = false;
      }
      fromX = x;
      fromY = y;
      traced = true;
      time += seconds;
      draw();
    },
    particles(): readonly ParticleView[] {
      return Object.freeze(Array.from({ length: alive }, (_, i) => view(i * STRIDE)));
    },
    snapshot(): ParticleSnapshot {
      return Object.freeze({ alive, born, refused, running, time });
    },
    dispose(): void {
      if (closed) return;
      closed = true;
      running = false;
      alive = 0;
      const failures: unknown[] = [];
      try {
        mesh?.dispose();
      } catch (cause) {
        failures.push(cause);
      }
      try {
        display.dispose();
      } catch (cause) {
        failures.push(cause);
      }
      mesh = undefined;
      if (failures.length > 0)
        throw new EgretError('PARTICLE_CLEANUP_FAILED', { cause: failures[0], cleanupErrors: failures.slice(1) });
    }
  });
}
