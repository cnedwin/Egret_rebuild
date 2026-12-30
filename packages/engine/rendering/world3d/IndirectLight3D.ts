// SPDX-License-Identifier: Apache-2.0
// The indirect light of a scene: its light probes and reflection probes together, kept in step with the sky and the
// sun. It works out numbers only; a renderer copies the ones that changed to the graphics card.
import { World3DError } from './core3D.js';
import { cubeFaceDirection3D } from './cubeFace3D.js';
import { HdrCubeTexture3D, halfToFloat3D } from './EnvironmentMap3D.js';
import type { Light3D } from './Light3D.js';
import { LIGHT_PROBES3D_LIMITS, LightProbeVolume3D, PROBE_FLOATS_3D, type ProbeSun3D } from './LightProbes3D.js';
import { srgbToLinear } from './math3D.js';
import type { Scene3D } from './Object3D.js';
import type { ReflectionProbe3D } from './ReflectionProbe3D.js';
import { SKY_LIGHT_TERMS_3D, SkyLight3D, addRadianceSample3D } from './SkyLight3D.js';
import { isHalfFloatPixels3D, isTexturePixels3D, type CubeTexture3D } from './Texture3D.js';

const VOLUME_FLOATS = 16,
  SKY_NUMBERS = SKY_LIGHT_TERMS_3D * 4,
  MAX_SUNS = 4;
/** Probes lit for the first picture, a few milliseconds of work. */
const FIRST_PROBES = 32768;
/** Frames a volume or a picture takes to come in once it is ready. */
export const APPEAR_FRAMES_3D = 20;

const skies = new WeakMap<CubeTexture3D, { version: number; light: SkyLight3D | undefined }>();
/** The light of a cube texture as nine terms, or undefined when the engine does not hold its pixels. */
export function lightOfCubeTexture3D(texture: CubeTexture3D): SkyLight3D | undefined {
  if (texture instanceof HdrCubeTexture3D) return texture.light;
  const known = skies.get(texture);
  if (known && known.version === texture.version) return known.light;
  let light: SkyLight3D | undefined;
  if (texture.faces.every(face => isTexturePixels3D(face) || isHalfFloatPixels3D(face))) {
    light = new SkyLight3D();
    const direction: [number, number, number] = [0, 0, 0],
      sum = new Float64Array(light.coefficients.length);
    texture.faces.forEach((face, index) => {
      if (!isTexturePixels3D(face) && !isHalfFloatPixels3D(face)) return;
      // A large face is read at every few texels: nine terms hold nothing finer.
      const { width, data } = face,
        stride = Math.max(Math.floor(width / 32), 1),
        edge = Math.floor(width / stride);
      const value = (o: number): number =>
        data instanceof Uint16Array
          ? halfToFloat3D(data[o]!)
          : texture.colorSpace === 'srgb'
            ? srgbToLinear(data[o]! / 255)
            : data[o]! / 255;
      for (let y = 0; y < edge; y++)
        for (let x = 0; x < edge; x++) {
          const s = ((x + 0.5) / edge) * 2 - 1,
            t = ((y + 0.5) / edge) * 2 - 1,
            o = ((y * stride + (stride >> 1)) * width + x * stride + (stride >> 1)) * 4;
          cubeFaceDirection3D(index, s, t, direction);
          const length = Math.hypot(...direction);
          addRadianceSample3D(
            sum,
            direction[0] / length,
            direction[1] / length,
            direction[2] / length,
            value(o),
            value(o + 1),
            value(o + 2),
            1 / ((1 + s * s + t * t) ** 1.5 * edge * edge * Math.PI)
          );
        }
    });
    light.coefficients.set(sum);
  }
  skies.set(texture, { version: texture.version, light });
  return light;
}

interface Appearing {
  /** 0 to 1. */
  shown: number;
  /** True once every probe has been lit. */
  ready: boolean;
  version: number;
}

/** The distant light of a scene as a renderer gathered it for a view; a render list is one. */
export interface DistantLights3D {
  readonly ambient: ArrayLike<number>;
  readonly hemisphereSky: ArrayLike<number>;
  readonly hemisphereGround: ArrayLike<number>;
  readonly directionalLights: readonly Light3D[];
}

/** What parts of the probe buffer changed in the last update, for the renderer to copy. */
export interface IndirectChanges3D {
  /** True when volumes came, went or were baked again: copy everything. */
  all: boolean;
  /** `count` runs of probes that were lit anew: volume, first probe and probe count, three numbers each. */
  readonly runs: Int32Array;
  count: number;
}

/**
 * Light probes and reflection probes that light a scene. Set it as `scene.indirectLight`. The sky is taken from the
 * scene's environment, ambient and hemisphere lights, the sun from its directional lights; when they change the
 * probes follow over a few frames. The WebGPU renderer draws with it. WebGL2 keeps the scene's plain ambient light and
 * says `indirectLight: 'unavailable'` in `renderer.info.features`.
 */
export class IndirectLight3D {
  /** Volumes in the order they are used: where two overlap, the first covers the second. Put fine ones first. */
  readonly volumes: LightProbeVolume3D[] = [];
  readonly reflectionProbes: ReflectionProbe3D[] = [];
  /**
   * Set it false to draw with the scene's plain ambient light, and true again when you like: what was baked and taken
   * is kept, and no shader is compiled. Take the light out of the scene to give back its memory as well.
   */
  enabled = true;
  /** Set this to light the probes with something other than the scene's own sky. */
  skyLight: SkyLight3D | undefined;
  /** The most probes lit anew in one frame. 4,096 take about half a millisecond. */
  probesPerFrame = 4096;
  /**
   * Sides of reflection pictures drawn in one frame. Each draws the scene once more from its probe, and a picture has
   * six. A loading screen can give it more.
   */
  facesPerFrame = 1;
  /**
   * Edge of a side of a reflection picture in texels: 16, 32, 64, 128, 256 or 512. A picture of 128 takes a megabyte on the
   * graphics card and every doubling four times as much. Changing it has all pictures taken again.
   */
  pictureSize = 128;

  /** The sky of the last update. */
  readonly sky = new SkyLight3D();
  /**
   * False when the scene's environment is a picture the browser holds, whose light the engine cannot read. The probes
   * are then lit by the other lights only; make the environment with `createHdrCubeTexture3D`, or set `skyLight`.
   */
  skyKnown = true;
  /** Reflection pictures that the renderer which drew last has still to take. */
  picturesLeft = 0;
  /** @internal */
  readonly changes: IndirectChanges3D = {
    all: true,
    runs: new Int32Array(LIGHT_PROBES3D_LIMITS.maxVolumes * 3),
    count: 0
  };
  /** Counts updates; and the last of them that changed any light. A renderer that missed one copies everything. @internal */
  updates = 0;
  /** @internal */
  changedAt = 0;
  /** Counts probes lit, and says whether some have still to follow the last change of the sky or a sun. @internal */
  lit = 0;
  /** @internal */
  get following(): boolean {
    return this.#left > 0;
  }
  /** Goes up when volumes come, go or are baked again, which makes reflection pictures out of date. @internal */
  arrangement = 0;
  /** The volumes' table as it lies at the start of the buffer. @internal */
  readonly table = new Float32Array(LIGHT_PROBES3D_LIMITS.maxVolumes * VOLUME_FLOATS);
  /** How much of the sky's light the environment gives, 0 to 1: the part a material's `environmentIntensity` scales. @internal */
  environmentShare = 0;

  readonly #placed: (LightProbeVolume3D | undefined)[] = [];
  readonly #volumeState = new WeakMap<LightProbeVolume3D, Appearing>();
  readonly #suns: { direction: Float32Array; color: Float32Array }[] = Array.from({ length: MAX_SUNS }, () => ({
    direction: new Float32Array(3),
    color: new Float32Array(3)
  }));
  readonly #active: ProbeSun3D[] = [];
  /** The sky and suns the probes were last lit by. */
  readonly #lit = new Float32Array(SKY_NUMBERS + MAX_SUNS * 6);
  readonly #now = new Float32Array(SKY_NUMBERS + MAX_SUNS * 6);
  /** Probes still to be lit in this round, and where it goes on. */
  #left = 0;
  #volume = 0;
  #probe = 0;

  /** Probes of all volumes, baked or not. */
  get probeCount(): number {
    let count = 0;
    for (const volume of this.volumes) count += volume.probeCount;
    return count;
  }
  /** False while a volume that was just baked waits for its first light. @internal */
  get settled(): boolean {
    for (const volume of this.volumes) if (volume.baked && !this.#volumeState.get(volume)?.ready) return false;
    return true;
  }

  /**
   * Bring the probes in step with the scene. The renderer calls this once a frame with the lights it draws with.
   * @internal
   */
  update(scene: Scene3D, lights: DistantLights3D): void {
    const { changes } = this;
    this.updates++;
    changes.all = false;
    changes.count = 0;
    this.gather(scene, lights);
    this.place();
    this.relight();
    this.writeTable();
    if (changes.all || changes.count > 0) this.changedAt = this.updates;
  }

  private gather(scene: Scene3D, lights: DistantLights3D): void {
    const { sky } = this,
      environment = scene.environment;
    sky.clear();
    this.#active.length = 0;
    this.skyKnown = true;
    this.environmentShare = 0;
    if (environment && !environment.isDisposed) {
      const light = this.skyLight ?? lightOfCubeTexture3D(environment);
      if (light) sky.add(light, this.skyLight ? 1 : scene.environmentIntensity);
      else this.skyKnown = false;
    } else if (this.skyLight) sky.copy(this.skyLight);
    const fromEnvironment = luminance(sky.coefficients);
    if (!this.skyLight) {
      const { ambient, hemisphereSky, hemisphereGround } = lights;
      sky.addAmbient(ambient[0]!, ambient[1]!, ambient[2]!).addHemisphere(hemisphereSky, hemisphereGround);
    }
    if (environment && !environment.isDisposed && fromEnvironment > 0)
      this.environmentShare = Math.min(fromEnvironment / luminance(sky.coefficients), 1);
    const { directionalLights } = lights;
    for (let i = 0; i < directionalLights.length; i++) {
      const { color, intensity, matrixWorld: m } = directionalLights[i]!,
        sun = this.#suns[this.#active.length],
        length = Math.hypot(m[8]!, m[9]!, m[10]!);
      if (!sun || !(length > 0)) continue;
      // A light shines along its own -Z, so its +Z points back toward it.
      for (let a = 0; a < 3; a++) {
        sun.direction[a] = m[8 + a]! / length;
        sun.color[a] = color[a]! * intensity;
      }
      this.#active.push(sun);
    }
  }

  /** Give each volume its place in the buffer, and notice volumes that came, went or were baked again. */
  private place(): void {
    if (this.volumes.length > LIGHT_PROBES3D_LIMITS.maxVolumes)
      throw new World3DError(
        'WORLD3D_BUDGET',
        `indirect light: ${this.volumes.length} volumes, but a scene has at most ${LIGHT_PROBES3D_LIMITS.maxVolumes} volumes; take out those far from the camera`
      );
    const count = this.probeCount;
    if (count > LIGHT_PROBES3D_LIMITS.maxProbes)
      throw new World3DError(
        'WORLD3D_BUDGET',
        `indirect light: its volumes hold ${count} probes, more than ${LIGHT_PROBES3D_LIMITS.maxProbes}; space them wider or take out those far from the camera`
      );
    let changed = this.#placed.length !== this.volumes.length;
    for (let i = 0; i < this.volumes.length; i++) {
      const volume = this.volumes[i]!;
      let state = this.#volumeState.get(volume);
      // What was baked before the first picture is there from the start.
      if (!state)
        this.#volumeState.set(
          volume,
          (state = { shown: this.updates === 1 && volume.baked ? 1 : 0, ready: false, version: -1 })
        );
      if (this.#placed[i] !== volume) changed = true;
      if (state.version === volume.version) continue;
      state.version = volume.version;
      state.ready = false;
      changed = true;
    }
    if (!changed) return;
    this.#placed.length = this.volumes.length;
    for (let i = 0; i < this.volumes.length; i++) this.#placed[i] = this.volumes[i];
    this.changes.all = true;
    this.arrangement++;
    this.#left = count;
    this.#volume = this.#probe = 0;
  }

  /** Light some probes anew when the sky or the sun has changed, going round so that a moving sun reaches all. */
  private relight(): void {
    const now = this.#now;
    now.fill(0);
    now.set(this.sky.coefficients);
    for (let i = 0; i < this.#active.length; i++) {
      now.set(this.#active[i]!.direction, SKY_NUMBERS + i * 6);
      now.set(this.#active[i]!.color, SKY_NUMBERS + 3 + i * 6);
    }
    // A change too small to see is left alone, so that a still sky costs nothing. The sky and each sun are measured by
    // their own brightness: under a sun, a change that shows in a dim sky's light would pass for none.
    const lit = this.#lit;
    let changed = differs(now, lit, 0, SKY_NUMBERS);
    for (let at = SKY_NUMBERS; at < now.length; at += 6)
      changed ||= differs(now, lit, at, 3) || differs(now, lit, at + 3, 3);
    if (changed) {
      lit.set(now);
      this.#left = this.probeCount;
      this.changedAt = this.updates;
    }
    // The first picture is not to show rooms without their light.
    let budget = Math.max(Math.floor(this.probesPerFrame) || 1, this.updates === 1 ? FIRST_PROBES : 1);
    const { runs } = this.changes;
    while (this.#left > 0 && budget > 0 && this.changes.count < LIGHT_PROBES3D_LIMITS.maxVolumes) {
      const volume = this.volumes[this.#volume];
      if (!volume) {
        this.#volume = this.#probe = 0;
        continue;
      }
      const count = Math.min(budget, this.#left, volume.probeCount - this.#probe);
      volume.relight(this.sky, this.#active, this.#probe, count);
      const run = this.changes.count++ * 3;
      runs[run] = this.#volume;
      runs[run + 1] = this.#probe;
      runs[run + 2] = count;
      budget -= count;
      this.lit += count;
      this.#left -= count;
      this.#probe += count;
      if (this.#probe >= volume.probeCount) {
        if (volume.baked) this.#volumeState.get(volume)!.ready = true;
        this.#volume = (this.#volume + 1) % this.volumes.length;
        this.#probe = 0;
      }
    }
  }

  private writeTable(): void {
    const { table } = this;
    let first = 0;
    for (let i = 0; i < this.volumes.length; i++) {
      const volume = this.volumes[i]!,
        state = this.#volumeState.get(volume)!;
      if (state.ready) state.shown = Math.min(state.shown + 1 / APPEAR_FRAMES_3D, 1);
      volume.writeTable(table, i * VOLUME_FLOATS, first);
      table[i * VOLUME_FLOATS + 11]! *= volume.isDisposed ? 0 : state.shown;
      first += volume.probeCount;
    }
  }

  /** How bright the light around a place is, from the probes there or else the open sky. @internal */
  brightnessAt(position: ArrayLike<number>): number {
    let light = 0,
      inside = 0;
    for (const volume of this.volumes) {
      const share = volume.isDisposed ? 0 : (1 - inside) * volume.sampleMean(around, position, this.sky);
      light += share * luminance(around);
      inside += share;
      if (inside > 0.999) break;
    }
    if (inside < 1) {
      let open = luminance(this.sky.coefficients);
      for (const sun of this.#active) open += luminance(sun.color) * 0.25;
      light += (1 - inside) * open;
    }
    return light;
  }
}
const around = new Float64Array(3);
/** Whether `count` numbers from `from` on changed by more than a 500th of the largest of them. */
function differs(now: Float32Array, before: Float32Array, from: number, count: number): boolean {
  let largest = 0,
    difference = 0;
  for (let i = from; i < from + count; i++) {
    largest = Math.max(largest, Math.abs(now[i]!), Math.abs(before[i]!));
    difference = Math.max(difference, Math.abs(now[i]! - before[i]!));
  }
  return difference > largest * 0.002;
}
function luminance(color: ArrayLike<number>): number {
  return color[0]! * 0.2126 + color[1]! * 0.7152 + color[2]! * 0.0722;
}

/** Whether a scene is to be drawn with light probes or reflection probes. */
export function usesIndirectLight3D(scene: Scene3D): boolean {
  const light = scene.indirectLight;
  return light !== undefined && light.enabled && (light.volumes.length > 0 || light.reflectionProbes.length > 0);
}
