// SPDX-License-Identifier: Apache-2.0
// The second uniform block of a view, `frameExt` in WGSL: what motion, weather and indirect light need beyond the
// frame block that every draw reads. Bound only by pipelines with an extension, and written only for views that have
// one, so a scene without them uploads what it always has.
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { World3DError } from '../../rendering/world3d/core3D.js';
import { mat4Invert } from '../../rendering/world3d/math3D.js';
import type { Scene3D } from '../../rendering/world3d/Object3D.js';
import { MotionHistory3D } from './sceneOutputs3D.js';
import type { PreviousFrame3D } from './velocity3D.js';

/** Floats in the block. */
export const FRAME_EXT_FLOATS_3D = 160;
/** Offsets in floats. Matrices are of the camera without jitter and follow OpenGL clip conventions, as `frame`'s do. */
export const FRAME_EXT_OFFSETS_3D = Object.freeze({
  viewProjection: 0,
  previousViewProjection: 16,
  inverseViewProjection: 32,
  /** In clip space: this frame's x and y, the last frame's x and y. */
  jitter: 48,
  /** Width and height the scene is drawn at, then those of the output. */
  size: 52,
  /** Seconds, the last frame's seconds, number of the frame, seconds between the two. */
  time: 56,
  /** Wetness, snow, rain, gustiness; each 0 to 1. */
  weather: 60,
  /** Where the wind blows to, x and z of a unit vector; its speed in meters a second; phase of the gusts in radians. */
  wind: 64,
  /** The last frame's wind. */
  previousWind: 68,
  /** Second-order spherical harmonics of the sky's light, nine vec4f. The probe lighting writes them. */
  skyIrradiance: 72,
  /** Eight vec4f that lay out the light probes. The probe lighting writes them. */
  probeGrid: 108,
  /** Five vec4f nobody has yet. Whoever takes one says so here and in the struct. */
  spare: 140
} as const);

/** The type of `frameExt`. */
export const FRAME_EXT_STRUCT_WGSL_3D = /* wgsl */ `
struct FrameExt {
    viewProjection: mat4x4f,           // without jitter, as the next two
    previousViewProjection: mat4x4f,
    inverseViewProjection: mat4x4f,
    jitter: vec4f,                     // clip space: this frame's xy, the last frame's xy
    size: vec4f,                       // width and height of the scene, then of the output
    time: vec4f,                       // seconds, the last frame's seconds, frame number, seconds between them
    weather: vec4f,                    // wetness, snow, rain, gustiness
    wind: vec4f,                       // direction x and z, meters a second, phase of the gusts
    previousWind: vec4f,
    skyIrradiance: array<vec4f, 9>,
    probeGrid: array<vec4f, 8>,
    spare: array<vec4f, 5>,
}`;
/** Declares `frameExt` and the other bindings a view's extended group has besides the default ones. */
export const FRAME_EXT_WGSL_3D = /* wgsl */ `${FRAME_EXT_STRUCT_WGSL_3D}
@group(0) @binding(9) var<uniform> frameExt: FrameExt;
`;
/** What a color module has besides; a depth pass does not bind them. */
export const FRAME_EXT_COLOR_WGSL_3D = /* wgsl */ `@group(0) @binding(10) var<storage, read> probeData: array<vec4f>;
@group(0) @binding(11) var reflectionProbes: texture_cube_array<f32>;
@group(0) @binding(12) var<storage, read> previousData: array<vec4f>;
`;

/** Gusts pass about every five seconds. The phase is a plain multiple of the time, so the same time gives the same gust. */
export const GUST_RADIANS_A_SECOND_3D = 1.25;
/** The most the renderer's own clock moves between two views, so a game that rested does not leap. */
const LONGEST_STEP = 0.25;

/** What a view was drawn with. */
interface ViewMoment3D {
  readonly viewProjection: Float32Array;
  readonly wind: Float32Array;
  readonly jitter: Float32Array;
  seconds: number;
}
/** What one view remembers from frame to frame. */
export class ViewHistory3D {
  now = moment();
  last = moment();
  frames = 0;
  readonly motion = new MotionHistory3D();
  /** The bones, instances and the like that the last frame was drawn with, while the view writes its movement. */
  previous: PreviousFrame3D | undefined;
}
const moment = (): ViewMoment3D => ({
  viewProjection: new Float32Array(16),
  wind: new Float32Array(4),
  jitter: new Float32Array(2),
  seconds: 0
});

/**
 * Fills the block. Only the views of pictures that follow one another move their history on; in a mirror, or a target
 * the game draws for itself, the last frame is this one, so nothing there appears to have moved.
 */
export class FrameExtWriter3D {
  readonly data = new Float32Array(FRAME_EXT_FLOATS_3D);
  readonly #still: ViewMoment3D = moment();
  readonly #inverse = new Float32Array(16);
  #clock = 0;
  #read: number | undefined;

  #seconds(scene: Scene3D): number {
    if (scene.time !== undefined) {
      if (!Number.isFinite(scene.time))
        throw new World3DError('WORLD3D_INPUT_INVALID', 'scene.time must be seconds or undefined, not ' + scene.time);
      return scene.time;
    }
    const read = performance.now();
    if (this.#read !== undefined) this.#clock += Math.min(Math.max((read - this.#read) / 1000, 0), LONGEST_STEP);
    this.#read = read;
    return this.#clock;
  }
  #moment(into: ViewMoment3D, scene: Scene3D, camera: Camera3D, jitter: ArrayLike<number>): void {
    const { weather } = scene,
      { wind } = into;
    into.viewProjection.set(camera.viewProjectionMatrix);
    into.seconds = this.#seconds(scene);
    into.jitter.set(jitter);
    wind[0] = weather ? weather.windDirection[0] : 1;
    wind[1] = weather ? weather.windDirection[1] : 0;
    wind[2] = weather?.windStrength ?? 0;
    wind[3] = into.seconds * GUST_RADIANS_A_SECOND_3D;
  }
  /**
   * Write everything the renderer knows of a view; what others own starts at 0. Once for each view. `size` is that of
   * the scene and then of the output.
   */
  write(
    scene: Scene3D,
    camera: Camera3D,
    history: ViewHistory3D | undefined,
    size: ArrayLike<number>,
    jitter: ArrayLike<number>
  ): void {
    const { data } = this,
      F = FRAME_EXT_OFFSETS_3D;
    let now = this.#still,
      last = now,
      frames = 0;
    if (history) {
      now = history.last;
      last = history.now;
      history.now = now;
      history.last = last;
      frames = history.frames++;
      if (frames === 0) last = now;
    }
    this.#moment(now, scene, camera, jitter);
    data.fill(0);
    data.set(now.viewProjection, F.viewProjection);
    data.set(last.viewProjection, F.previousViewProjection);
    if (mat4Invert(this.#inverse, now.viewProjection)) data.set(this.#inverse, F.inverseViewProjection);
    data.set(now.jitter, F.jitter);
    data.set(last.jitter, F.jitter + 2);
    data.set(size, F.size);
    data[F.time] = now.seconds;
    data[F.time + 1] = last.seconds;
    data[F.time + 2] = frames;
    data[F.time + 3] = Math.max(now.seconds - last.seconds, 0);
    const { weather } = scene;
    if (weather) {
      data[F.weather] = weather.wetness;
      data[F.weather + 1] = weather.snow;
      data[F.weather + 2] = weather.rain;
      data[F.weather + 3] = weather.gustiness;
    }
    data.set(now.wind, F.wind);
    data.set(last.wind, F.previousWind);
  }
}
