// SPDX-License-Identifier: Apache-2.0
// The indirect light of a scene: its light probes and reflection probes together, kept in step with the sky and the
// sun. It works out numbers only; a renderer copies the ones that changed to the graphics card.
import { World3DError } from './core3D.js';
import { cubeFaceDirection3D } from './cubeFace3D.js';
import { HdrCubeTexture3D } from './EnvironmentMap3D.js';
import { Light3D } from './Light3D.js';
import { LIGHT_PROBES3D_LIMITS, LightProbeVolume3D, PROBE_FLOATS_3D, type ProbeSun3D } from './LightProbes3D.js';
import { srgbToLinear } from './math3D.js';
import type { Scene3D } from './Object3D.js';
import {
  REFLECTION_PROBES3D_LIMITS,
  REFLECTION_PROBE_FLOATS_3D,
  ReflectionProbe3D,
  compareReflectionProbes3D
} from './ReflectionProbe3D.js';
import { SkyLight3D, addRadianceSample3D } from './SkyLight3D.js';
import { isTexturePixels3D, type CubeTexture3D } from './Texture3D.js';

const VOLUME_FLOATS = 16,
  MAX_SUNS = 4;
/** Numbers before the first probe in the buffer a shader reads: the volumes' table, then the reflection probes'. */
export const INDIRECT_TABLE_FLOATS_3D =
  LIGHT_PROBES3D_LIMITS.maxVolumes * VOLUME_FLOATS + REFLECTION_PROBES3D_LIMITS.maxProbes * REFLECTION_PROBE_FLOATS_3D;
/** Seconds a volume or a picture takes to come in once it is ready. */
const APPEAR = 0.3;

const skies = new WeakMap<CubeTexture3D, { version: number; light: SkyLight3D | undefined }>();
/** The light of a cube texture as nine terms, or undefined when the engine does not hold its pixels. */
export function lightOfCubeTexture3D(texture: CubeTexture3D): SkyLight3D | undefined {
  if (texture instanceof HdrCubeTexture3D) return texture.light;
  const known = skies.get(texture);
  if (known && known.version === texture.version) return known.light;
  let light: SkyLight3D | undefined;
  if (texture.faces.every(face => isTexturePixels3D(face))) {
    light = new SkyLight3D();
    const direction: [number, number, number] = [0, 0, 0],
      sum = new Float64Array(light.coefficients.length);
    texture.faces.forEach((face, index) => {
      if (!isTexturePixels3D(face)) return;
      // A large face is read at every few texels: nine terms hold nothing finer.
      const { width, data } = face,
        stride = Math.max(Math.floor(width / 32), 1),
        edge = Math.floor(width / stride);
      const value = (o: number): number =>
        texture.colorSpace === 'srgb' ? srgbToLinear(data[o]! / 255) : data[o]! / 255;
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
  /** True once every probe has been lit, or the picture taken. */
  ready: boolean;
  version: number;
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
 * probes follow over a few frames.
 */
export class IndirectLight3D {
  /** Volumes in the order they are used: where two overlap, the first covers the second. Put fine ones first. */
  readonly volumes: LightProbeVolume3D[] = [];
  readonly reflectionProbes: ReflectionProbe3D[] = [];
  /** Set this to light the probes with something other than the scene's own sky. */
  skyLight: SkyLight3D | undefined;
  /** The most probes lit anew in one frame. 4,096 take about a millisecond. */
  probesPerFrame = 4096;

  /** The sky of the last update. */
  readonly sky = new SkyLight3D();
  /**
   * False when the scene's environment is a picture the browser holds, whose light the engine cannot read. The probes
   * are then lit by the other lights only; make the environment with `createHdrCubeTexture3D`, or set `skyLight`.
   */
  skyKnown = true;
  /** @internal */
  readonly changes: IndirectChanges3D = {
    all: true,
    runs: new Int32Array(LIGHT_PROBES3D_LIMITS.maxVolumes * 3),
    count: 0
  };
  /** Both tables, as they lie at the start of the buffer. @internal */
  readonly tables = new Float32Array(INDIRECT_TABLE_FLOATS_3D);
  /** How many rows of each table are in use. @internal */
  volumeCount = 0;
  reflectionCount = 0;
  /** Reflection probes in the order of their rows. @internal */
  readonly ordered: ReflectionProbe3D[] = [];

  readonly #placed: (LightProbeVolume3D | undefined)[] = [];
  readonly #volumeState = new WeakMap<LightProbeVolume3D, Appearing>();
  readonly #reflectionState = new WeakMap<ReflectionProbe3D, Appearing & { capturedAt: number; picture: number }>();
  readonly #suns: { direction: Float32Array; color: Float32Array }[] = Array.from({ length: MAX_SUNS }, () => ({
    direction: new Float32Array(3),
    color: new Float32Array(3)
  }));
  readonly #active: ProbeSun3D[] = [];
  /** The sky and suns the probes were last lit by. */
  readonly #lit = new Float32Array(9 * 4 + MAX_SUNS * 6);
  readonly #now = new Float32Array(9 * 4 + MAX_SUNS * 6);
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
  /** Numbers the whole buffer takes. */
  get bufferFloats(): number {
    return INDIRECT_TABLE_FLOATS_3D + this.probeCount * PROBE_FLOATS_3D;
  }

  /**
   * Bring the probes in step with the scene. The renderer calls this once a frame with the lights it draws with;
   * `seconds` is the time since the last frame.
   */
  update(scene: Scene3D, lights: readonly Light3D[], seconds: number): void {
    const { changes } = this;
    changes.all = false;
    changes.count = 0;
    this.gather(scene, lights);
    this.place();
    this.relight();
    this.writeTables(seconds);
  }

  private gather(scene: Scene3D, lights: readonly Light3D[]): void {
    const { sky } = this,
      environment = scene.environment;
    sky.clear();
    this.#active.length = 0;
    this.skyKnown = true;
    if (this.skyLight) sky.copy(this.skyLight);
    else if (environment && !environment.isDisposed) {
      const light = lightOfCubeTexture3D(environment);
      if (light) sky.add(light, scene.environmentIntensity);
      else this.skyKnown = false;
    }
    for (let i = 0; i < lights.length; i++) {
      const light = lights[i]!,
        { color, intensity, groundColor } = light;
      if (light.lightType === 'directional') {
        const sun = this.#suns[this.#active.length],
          m = light.matrixWorld,
          length = Math.hypot(m[8]!, m[9]!, m[10]!);
        if (!sun || !(length > 0)) continue;
        // A light shines along its own -Z, so its +Z points back toward it.
        for (let a = 0; a < 3; a++) {
          sun.direction[a] = m[8 + a]! / length;
          sun.color[a] = color[a]! * intensity;
        }
        this.#active.push(sun);
      } else if (!this.skyLight && light.lightType === 'ambient')
        sky.addAmbient(color[0]! * intensity, color[1]! * intensity, color[2]! * intensity);
      else if (!this.skyLight && light.lightType === 'hemisphere') sky.addHemisphere(color, groundColor, intensity);
    }
  }

  /** Give each volume its place in the buffer, and notice volumes that came, went or were baked again. */
  private place(): void {
    if (this.volumes.length > LIGHT_PROBES3D_LIMITS.maxVolumes)
      throw new World3DError('WORLD3D_BUDGET', `indirect light: at most ${LIGHT_PROBES3D_LIMITS.maxVolumes} volumes`);
    if (this.probeCount > LIGHT_PROBES3D_LIMITS.maxProbes)
      throw new World3DError(
        'WORLD3D_BUDGET',
        `indirect light: its volumes hold ${this.probeCount} probes, more than ${LIGHT_PROBES3D_LIMITS.maxProbes}`
      );
    let changed = this.#placed.length !== this.volumes.length;
    for (let i = 0; i < this.volumes.length; i++) {
      const volume = this.volumes[i]!;
      let state = this.#volumeState.get(volume);
      if (!state) this.#volumeState.set(volume, (state = { shown: 0, ready: false, version: -1 }));
      if (this.#placed[i] !== volume || state.version !== volume.version) changed = true;
      state.version = volume.version;
    }
    if (!changed) return;
    this.#placed.length = this.volumes.length;
    for (let i = 0; i < this.volumes.length; i++) this.#placed[i] = this.volumes[i];
    this.changes.all = true;
    this.#left = this.probeCount;
    this.#volume = this.#probe = 0;
  }

  /** Light some probes anew when the sky or the sun has changed, going round so that a moving sun reaches all. */
  private relight(): void {
    const now = this.#now;
    now.fill(0);
    now.set(this.sky.coefficients);
    for (let i = 0; i < this.#active.length; i++) {
      now.set(this.#active[i]!.direction, 36 + i * 6);
      now.set(this.#active[i]!.color, 39 + i * 6);
    }
    let brightest = 0,
      difference = 0;
    for (let i = 0; i < now.length; i++) {
      brightest = Math.max(brightest, Math.abs(now[i]!));
      difference = Math.max(difference, Math.abs(now[i]! - this.#lit[i]!));
    }
    // A change too small to see is left alone, so that a still sky costs nothing.
    if (difference > brightest * 0.002) {
      this.#lit.set(now);
      this.#left = this.probeCount;
    }
    let budget = Math.max(Math.floor(this.probesPerFrame), 1);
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
      this.#left -= count;
      this.#probe += count;
      if (this.#probe >= volume.probeCount) {
        if (volume.baked) this.#volumeState.get(volume)!.ready = true;
        this.#volume = (this.#volume + 1) % this.volumes.length;
        this.#probe = 0;
      }
    }
  }

  private writeTables(seconds: number): void {
    const { tables, ordered } = this,
      step = Math.max(seconds, 0) / APPEAR;
    tables.fill(0);
    let first = 0;
    this.volumeCount = this.volumes.length;
    for (let i = 0; i < this.volumes.length; i++) {
      const volume = this.volumes[i]!,
        state = this.#volumeState.get(volume)!;
      if (state.ready) state.shown = Math.min(state.shown + step, 1);
      volume.writeTable(tables, i * VOLUME_FLOATS, first);
      tables[i * VOLUME_FLOATS + 11]! *= state.shown;
      first += volume.probeCount;
    }
    if (this.reflectionProbes.length > REFLECTION_PROBES3D_LIMITS.maxProbes)
      throw new World3DError(
        'WORLD3D_BUDGET',
        `indirect light: at most ${REFLECTION_PROBES3D_LIMITS.maxProbes} reflection probes`
      );
    let sorted = ordered.length === this.reflectionProbes.length;
    for (let i = 0; sorted && i < ordered.length; i++) sorted = this.reflectionProbes.includes(ordered[i]!);
    if (!sorted) {
      ordered.length = 0;
      ordered.push(...this.reflectionProbes);
      ordered.sort(compareReflectionProbes3D);
    }
    this.reflectionCount = ordered.length;
    const at = LIGHT_PROBES3D_LIMITS.maxVolumes * VOLUME_FLOATS;
    for (let i = 0; i < ordered.length; i++) {
      const probe = ordered[i]!,
        state = this.#reflectionState.get(probe);
      if (!state?.ready) {
        probe.writeTable(tables, at + i * REFLECTION_PROBE_FLOATS_3D, 0, 0, 0);
        continue;
      }
      state.shown = Math.min(state.shown + step, 1);
      const brightness = Math.min(this.brightnessAt(probe.position) / Math.max(state.capturedAt, 1e-4), 8);
      probe.writeTable(tables, at + i * REFLECTION_PROBE_FLOATS_3D, state.picture, state.shown, brightness);
    }
  }

  /** True when a probe's picture is missing or older than its last `touch()`. */
  needsCapture(probe: ReflectionProbe3D): boolean {
    return this.#reflectionState.get(probe)?.version !== probe.version;
  }
  /**
   * Called when a probe's picture was taken: which picture of the array it is. The light around the probe is
   * remembered, and the picture is shown brighter or darker as that light changes.
   */
  captured(probe: ReflectionProbe3D, picture: number, version = probe.version): void {
    const shown = this.#reflectionState.get(probe)?.shown ?? 0;
    this.#reflectionState.set(probe, {
      shown,
      ready: true,
      version,
      picture,
      capturedAt: this.brightnessAt(probe.position)
    });
  }
  /** Forget all pictures, as when the graphics device was lost. */
  forgetCaptures(): void {
    for (const probe of this.reflectionProbes) this.#reflectionState.delete(probe);
  }

  /** How bright the light around a place is, from the probes there or else the open sky. */
  private brightnessAt(position: ArrayLike<number>): number {
    let light = 0,
      inside = 0;
    for (const volume of this.volumes) {
      const share = (1 - inside) * volume.sampleMean(around, position, this.sky);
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
function luminance(color: ArrayLike<number>): number {
  return color[0]! * 0.2126 + color[1]! * 0.7152 + color[2]! * 0.0722;
}
