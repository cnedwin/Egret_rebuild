// SPDX-License-Identifier: Apache-2.0
// The JSON form of a cutscene: its types, and a strict reader that names the track and the key a mistake is in and
// compiles the rest to flat arrays for Cutscene3D.ts. Times are seconds from the start of the cutscene, lengths are
// world units, angles are radians except the camera's `fov`, which is in degrees as on Camera3D.
import { World3DError } from './core3D.js';
import { EASE_NAMES_3D } from './cutsceneCurves3D.js';
import type { CompiledCurve3D, CompiledSpan3D } from './cutsceneCurves3D.js';
import { FACE_SHAPES_3D, faceShapeIndex3D } from './Face3D.js';
import type { FacePose3D, FaceShape3D } from './Face3D.js';
import { quatFromEuler, quatNormalize } from './math3D.js';

/** What `format` says in a cutscene document. */
export const CUTSCENE_FORMAT_3D = 'egret-cutscene';
/** The version of the document this engine reads. */
export const CUTSCENE_VERSION_3D = 1;
/** The longest cutscene in seconds, and the most tracks, cues in one track, and keys in one curve. */
export const CUTSCENE3D_LIMITS = Object.freeze({
  maxDuration: 36000,
  maxTracks: 256,
  maxCues: 16384,
  maxKeys: 262144
} as const);

/**
 * How a value goes from its key to the next: evenly, not until the next key, softly at both ends, starting slowly,
 * ending slowly, or along a smooth line through the keys (which rests at the first and last of them).
 */
export type CutsceneEase3D = 'linear' | 'step' | 'smooth' | 'in' | 'out' | 'spline';
/** A value at a time. */
export interface CutsceneKey3D<T> {
  readonly time: number;
  readonly value: T;
  readonly ease?: CutsceneEase3D;
}
/** A value that stays, or keys in order of time. */
export type CutsceneCurve3D<T> = T | readonly CutsceneKey3D<T>[];
/** Three numbers. */
export type CutsceneVector3D = readonly [number, number, number];
/** A place that follows an object: its world position plus an offset along the world's axes. */
export interface CutsceneFollow3D {
  readonly object: string;
  readonly offset?: CutsceneVector3D;
}
/** Handheld camera movement that is the same every time it plays. */
export interface CutsceneShake3D {
  /** A whole number; two shots with different ones do not move alike. Default 1. */
  readonly seed?: number;
  /** Largest turn in radians; default 0.008. */
  readonly turn?: number;
  /** Largest shift in world units; default 0.01. */
  readonly shift?: number;
  /** Swings a second; default 0.7. */
  readonly frequency?: number;
}
/** One shot: it lasts until the next one, which takes over at once. The values of two shots are never mixed. */
export interface CutsceneShot3D {
  readonly name?: string;
  readonly time: number;
  /** Where the camera is, in the world, or measured from the object `from` names. */
  readonly position: CutsceneCurve3D<CutsceneVector3D>;
  readonly from?: string;
  /** What the camera looks at: a point, or an object it follows. Give this, `rotation` or `quaternion`. */
  readonly lookAt?: CutsceneCurve3D<CutsceneVector3D> | CutsceneFollow3D;
  readonly rotation?: CutsceneCurve3D<CutsceneVector3D>;
  readonly quaternion?: CutsceneCurve3D<readonly [number, number, number, number]>;
  /** Tilt about the view direction, in radians. */
  readonly roll?: CutsceneCurve3D<number>;
  /** Vertical field of view in degrees; or give `focalLength`, in millimeters of a 24 mm high frame. */
  readonly fov?: CutsceneCurve3D<number>;
  readonly focalLength?: CutsceneCurve3D<number>;
  /** What is sharp: a distance from the camera, or an object. Needs the player's `lens`. */
  readonly focus?: CutsceneCurve3D<number> | CutsceneFollow3D;
  /** The f-number, such as 1.8 for a very soft background or 11 for a sharp one; default 2.8. */
  readonly aperture?: CutsceneCurve3D<number>;
  readonly shake?: CutsceneShake3D;
}
interface Track {
  /** Used in error messages. */
  readonly name?: string;
}
/** The camera: at most one track of a cutscene. Before the first shot the game's own view stays. */
export interface CutsceneCameraTrack3D extends Track {
  readonly type: 'camera';
  readonly shots: readonly CutsceneShot3D[];
  /** Seconds to move from the game's view into the first shot, and from the last one back. */
  readonly blendIn?: number;
  readonly blendOut?: number;
}
/** One stretch of a clip on an actor. It fades in over what the actor does under it. */
export interface CutsceneClip3D {
  readonly clip: string;
  readonly time: number;
  readonly duration: number;
  /** Where in the clip it starts, in seconds. */
  readonly offset?: number;
  readonly speed?: number;
  /** True by default; false holds the last frame. */
  readonly loop?: boolean;
  readonly fadeIn?: number;
  readonly fadeOut?: number;
  readonly weight?: number;
}
/** What an actor does. Later clips, and later tracks of the same actor, play over earlier ones. */
export interface CutsceneAnimationTrack3D extends Track {
  readonly type: 'animation';
  readonly actor: string;
  /** Names of nodes: the track moves only these and what is below them. */
  readonly mask?: readonly string[];
  readonly clips: readonly CutsceneClip3D[];
}
/** An expression held for a while: a name from `poses`, or shapes. */
export interface CutscenePose3D {
  readonly pose: string | FacePose3D;
  readonly time: number;
  readonly duration: number;
  readonly fadeIn?: number;
  readonly fadeOut?: number;
  readonly weight?: number;
}
/**
 * One layer of a face. Tracks of one layer add up, so every spoken line can have a mouth track of its own. `idle` is
 * the layer that blinks by itself and takes only a `weight`, in one track.
 */
export interface CutsceneFaceTrack3D extends Track {
  readonly type: 'face';
  readonly face: string;
  readonly layer: string;
  readonly weight?: CutsceneCurve3D<number>;
  readonly cues?: readonly CutscenePose3D[];
  /** Many shapes over shared times, as the lip-sync tool writes them. */
  readonly curves?: {
    readonly times: readonly number[];
    readonly shapes: { readonly [shape in FaceShape3D]?: readonly number[] };
  };
}
/** Moves, turns, scales, shows and hides an object, in the space of its parent. */
export interface CutsceneObjectTrack3D extends Track {
  readonly type: 'object';
  readonly object: string;
  readonly position?: CutsceneCurve3D<CutsceneVector3D>;
  readonly rotation?: CutsceneCurve3D<CutsceneVector3D>;
  readonly quaternion?: CutsceneCurve3D<readonly [number, number, number, number]>;
  readonly scale?: CutsceneCurve3D<CutsceneVector3D>;
  readonly visible?: boolean | readonly { readonly time: number; readonly value: boolean }[];
  /** Leave the object as the cutscene ends with it, also when the cutscene is skipped. */
  readonly keep?: boolean;
}
/** Effects such as particles, each on for a while. */
export interface CutsceneEffectTrack3D extends Track {
  readonly type: 'effect';
  readonly cues: readonly { readonly effect: string; readonly time: number; readonly duration: number }[];
}
/** A sound to play. */
export interface CutsceneSound3D {
  readonly sound: string;
  readonly time: number;
  readonly duration: number;
  /** Where in the sound it starts, in seconds. */
  readonly offset?: number;
  readonly volume?: number;
}
/** Sounds, which the application plays. */
export interface CutsceneSoundTrack3D extends Track {
  readonly type: 'sound';
  readonly cues: readonly CutsceneSound3D[];
}
/** A line of text on screen for a while. */
export interface CutsceneSubtitle3D {
  readonly text: string;
  readonly time: number;
  readonly duration: number;
  readonly speaker?: string;
  /** A key to look a translation up by. */
  readonly id?: string;
}
/** Lines of text, one at a time, which the application draws. */
export interface CutsceneSubtitleTrack3D extends Track {
  readonly type: 'subtitle';
  readonly cues: readonly CutsceneSubtitle3D[];
}
/** Something for the game to do at a moment. */
export interface CutsceneEvent3D {
  readonly name: string;
  readonly time: number;
  /** Anything JSON holds. */
  readonly data?: unknown;
  /** True for what must happen even if its moment is jumped over or skipped, such as receiving an item. */
  readonly catchUp?: boolean;
}
/** Moments the game is told of. */
export interface CutsceneEventTrack3D extends Track {
  readonly type: 'event';
  readonly events: readonly CutsceneEvent3D[];
}
/** Any track of a cutscene. */
export type CutsceneTrack3D =
  | CutsceneCameraTrack3D
  | CutsceneAnimationTrack3D
  | CutsceneFaceTrack3D
  | CutsceneObjectTrack3D
  | CutsceneEffectTrack3D
  | CutsceneSoundTrack3D
  | CutsceneSubtitleTrack3D
  | CutsceneEventTrack3D;
/** A cutscene as written in JSON. */
export interface CutsceneDocument3D {
  readonly format: 'egret-cutscene';
  readonly version: 1;
  readonly name?: string;
  /** Length in seconds; nothing may lie past it. */
  readonly duration: number;
  /** Expressions by name, for the face tracks. */
  readonly poses?: Readonly<Record<string, FacePose3D>>;
  readonly tracks: readonly CutsceneTrack3D[];
}

// ---- the compiled form -----------------------------------------------------
export interface CompiledFollow3D {
  readonly object: string;
  readonly offset: CutsceneVector3D;
}
export interface CompiledShot3D {
  readonly start: number;
  readonly position: CompiledCurve3D;
  readonly from: string | undefined;
  readonly lookAt: CompiledCurve3D | undefined;
  readonly lookAtObject: CompiledFollow3D | undefined;
  /** Quaternions, or Euler angles when `size` is 3. */
  readonly rotation: CompiledCurve3D | undefined;
  readonly roll: CompiledCurve3D | undefined;
  readonly fov: CompiledCurve3D | undefined;
  readonly focalLength: CompiledCurve3D | undefined;
  readonly focus: CompiledCurve3D | undefined;
  readonly focusObject: CompiledFollow3D | undefined;
  readonly aperture: CompiledCurve3D | undefined;
  readonly shake: { seed: number; turn: number; shift: number; frequency: number } | undefined;
}
export interface CompiledCamera3D {
  readonly shots: readonly CompiledShot3D[];
  readonly blendIn: number;
  readonly blendOut: number;
}
export interface CompiledClip3D extends CompiledSpan3D {
  readonly clip: string;
  readonly offset: number;
  readonly speed: number;
  readonly loop: boolean;
  readonly weight: number;
  /** Where the clip was named, for the message when the actor has no such clip. */
  readonly where: string;
}
export interface CompiledAnimation3D {
  readonly actor: string;
  readonly mask: readonly string[] | undefined;
  readonly clips: readonly CompiledClip3D[];
  readonly where: string;
}
export interface CompiledFace3D {
  readonly face: string;
  readonly layer: string;
  readonly weight: CompiledCurve3D;
  readonly cues: readonly (CompiledSpan3D & {
    readonly weight: number;
    readonly shapes: Uint8Array;
    readonly values: Float32Array;
  })[];
  readonly curves:
    | {
        readonly shapes: Uint8Array;
        readonly curve: CompiledCurve3D;
        /** Nothing is shown before the first key and after the last. */
        readonly quiet: boolean;
      }
    | undefined;
}
export interface CompiledObject3D {
  readonly object: string;
  readonly position: CompiledCurve3D | undefined;
  readonly rotation: CompiledCurve3D | undefined;
  readonly scale: CompiledCurve3D | undefined;
  readonly visible: CompiledCurve3D | undefined;
  readonly keep: boolean;
}
type Timed<T> = T & { readonly start: number; readonly end: number };
export interface CompiledCutscene3D {
  readonly camera: CompiledCamera3D | undefined;
  readonly animations: readonly CompiledAnimation3D[];
  readonly faces: readonly CompiledFace3D[];
  readonly objects: readonly CompiledObject3D[];
  readonly effects: readonly Timed<{ readonly effect: string; readonly until: number }>[];
  readonly sounds: readonly Timed<{ readonly cue: CutsceneSound3D }>[];
  /** One list for each subtitle track. */
  readonly subtitles: readonly (readonly Timed<{ readonly cue: CutsceneSubtitle3D; readonly until: number }>[])[];
  readonly events: readonly CutsceneEvent3D[];
}

const compiled = new WeakMap<Cutscene3D, CompiledCutscene3D>();
/** What a parsed cutscene was compiled to. */
export function compiledCutscene3D(cutscene: Cutscene3D): CompiledCutscene3D {
  const found = compiled.get(cutscene);
  if (!found) throw new World3DError('WORLD3D_INPUT_INVALID', 'cutscene: make it with parseCutscene3D');
  return found;
}

/** A checked cutscene. It holds no state, so one of them serves any number of players. */
export class Cutscene3D {
  readonly name: string;
  /** Seconds. */
  readonly duration: number;
  /** @internal Made by parseCutscene3D. */
  constructor(name: string, duration: number, content: CompiledCutscene3D) {
    this.name = name;
    this.duration = duration;
    compiled.set(this, content);
    Object.freeze(this);
  }
}

// ---- the reader ------------------------------------------------------------
type Json = Record<string, unknown>;
/** The sum of a time and a duration misses the time that follows it by a rounding error: 1.1 + 2.2 is not 3.3. */
const ROUNDING = 1e-6;
/** Past this, positions and matrices leave what 32-bit numbers hold, and a picture would be made of NaN. */
const LARGEST = 1e15;
function fail(where: string, problem: string, code: 'WORLD3D_INPUT_INVALID' | 'WORLD3D_BUDGET'): never {
  throw new World3DError(code, 'cutscene ' + where + ': ' + problem);
}
const invalid = (where: string, problem: string): never => fail(where, problem, 'WORLD3D_INPUT_INVALID');
function shown(value: unknown): string {
  if (value === undefined) return 'nothing';
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    // Not JSON: named by its type.
  }
  text ??= typeof value;
  return text.length > 60 ? text.slice(0, 57) + '...' : text;
}

function record(value: unknown, where: string, fields: readonly string[]): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return invalid(where, 'must be an object, not ' + shown(value));
  for (const key of Object.keys(value))
    if (!fields.includes(key))
      invalid(where, 'has no field "' + key + '"; it takes ' + fields.map(field => '"' + field + '"').join(', '));
  return value as Json;
}
function list(value: unknown, where: string, max: number, least = 1): readonly unknown[] {
  if (!Array.isArray(value)) return invalid(where, 'must be a list, not ' + shown(value));
  if (value.length < least) invalid(where, 'must not be empty');
  if (value.length > max) fail(where, 'has ' + value.length + ' entries, more than ' + max, 'WORLD3D_BUDGET');
  return value;
}
function number(value: unknown, where: string, min = -Infinity, max = Infinity): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    return invalid(where, 'must be a number, not ' + shown(value));
  if (Math.abs(value) > LARGEST) invalid(where, 'is ' + value + '; numbers go up to ' + LARGEST);
  if (value < min || value > max)
    invalid(where, 'is ' + value + (value < min ? '; the least is ' + min : '; the most is ' + max));
  return value;
}
function whole(value: unknown, fallback: number, where: string): number {
  const given = optional(value, fallback, where);
  if (!Number.isSafeInteger(given)) invalid(where, 'is ' + given + '; it must be a whole number');
  return given;
}
function optional(value: unknown, fallback: number, where: string, min = -Infinity, max = Infinity): number {
  return value === undefined ? fallback : number(value, where, min, max);
}
function text(value: unknown, where: string): string {
  if (typeof value !== 'string' || value.length === 0)
    return invalid(where, 'must be text that is not empty, not ' + shown(value));
  return value;
}
function flag(value: unknown, fallback: boolean, where: string): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') return invalid(where, 'must be true or false, not ' + shown(value));
  return value;
}
function vector(value: unknown, where: string): CutsceneVector3D {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(part => Number.isFinite(part)))
    return invalid(where, 'must be three numbers, not ' + shown(value));
  return [number(value[0], where + '[0]'), number(value[1], where + '[1]'), number(value[2], where + '[2]')];
}

interface CurveRules {
  readonly min?: number;
  readonly max?: number;
  readonly turn?: boolean;
  readonly flags?: boolean;
}

/** The reader of one document; `end` is its duration. */
class Reader {
  constructor(readonly end: number) {}

  time(value: unknown, where: string, after = 0, what = 'the one before it'): number {
    const time = number(value, where);
    if (time < 0) invalid(where, 'is ' + time + '; times start at 0');
    if (time < after) invalid(where, 'is ' + time + ', earlier than ' + what + ' at ' + after);
    if (time > this.end) invalid(where, 'is ' + time + ', past the end of the cutscene at ' + this.end);
    return time;
  }
  span(cue: Json, where: string): CompiledSpan3D {
    const start = this.time(cue['time'], where + '.time'),
      duration = number(cue['duration'], where + '.duration'),
      end = start + duration,
      reaches = Math.abs(end - this.end) <= ROUNDING;
    if (duration <= 0) invalid(where + '.duration', 'is ' + duration + '; it must be more than 0');
    if (end > this.end && !reaches) invalid(where, 'ends at ' + end + ', past the end of the cutscene at ' + this.end);
    const fadeIn = optional(cue['fadeIn'], 0, where + '.fadeIn', 0),
      fadeOut = optional(cue['fadeOut'], 0, where + '.fadeOut', 0);
    if (fadeIn + fadeOut > duration + ROUNDING)
      invalid(where, 'fades for ' + (fadeIn + fadeOut) + ' s but lasts only ' + duration + ' s');
    return { start, end, until: reaches ? Infinity : end, fadeIn, fadeOut };
  }

  /** A constant or keys. `size` numbers a key; 0 stands for one bare number. */
  curve(value: unknown, where: string, size: number, rules: CurveRules = {}): CompiledCurve3D {
    const keyed = Array.isArray(value) && typeof value[0] === 'object' && value[0] !== null,
      keys = keyed ? list(value, where, CUTSCENE3D_LIMITS.maxKeys) : [value],
      parts = size || 1,
      times = new Float64Array(keys.length),
      values = new Float64Array(keys.length * parts),
      eases = new Uint8Array(keys.length);
    for (let i = 0; i < keys.length; i++) {
      let one = keys[i],
        at = where;
      if (keyed) {
        at = where + '[' + i + ']';
        const key = record(one, at, rules.flags ? ['time', 'value'] : ['time', 'value', 'ease']);
        times[i] = this.time(key['time'], at + '.time', i > 0 ? times[i - 1]! : 0, 'key ' + (i - 1));
        if (i > 0 && times[i] === times[i - 1])
          invalid(at + '.time', 'is ' + times[i] + ', the same as key ' + (i - 1));
        const ease = key['ease'] === undefined ? 0 : EASE_NAMES_3D.indexOf(key['ease'] as CutsceneEase3D);
        if (ease < 0)
          invalid(at + '.ease', 'must be one of ' + EASE_NAMES_3D.join(', ') + ', not ' + shown(key['ease']));
        eases[i] = rules.flags ? 1 : ease;
        one = key['value'];
        at += '.value';
      }
      if (rules.flags) values[i] = flag(one, false, at) ? 1 : 0;
      else if (size === 0) values[i] = number(one, at, rules.min, rules.max);
      else {
        if (!Array.isArray(one) || one.length !== size || !one.every(part => Number.isFinite(part)))
          invalid(at, 'must be ' + size + ' numbers, not ' + shown(one));
        for (let part = 0; part < size; part++)
          values[i * size + part] = number((one as number[])[part], at + '[' + part + ']');
        if (rules.turn && size === 4) this.straighten(values, i, at);
      }
    }
    return { size: parts, turn: rules.turn === true && size === 4, times, values, eases, hint: 0 };
  }
  /** Unit length, and on the side of the key before it, so that a spline takes the short way round. */
  private straighten(values: Float64Array, key: number, where: string): void {
    const turn = values.subarray(key * 4, key * 4 + 4);
    if (Math.hypot(turn[0]!, turn[1]!, turn[2]!, turn[3]!) < 1e-6) invalid(where, 'is no rotation: all four are 0');
    quatNormalize(turn, turn);
    if (key === 0) return;
    let dot = 0;
    for (let i = 0; i < 4; i++) dot += turn[i]! * values[key * 4 - 4 + i]!;
    if (dot < 0) for (let i = 0; i < 4; i++) turn[i] = -turn[i]!;
  }
  maybe(value: unknown, where: string, size: number, rules?: CurveRules): CompiledCurve3D | undefined {
    return value === undefined ? undefined : this.curve(value, where, size, rules);
  }
  rotation(from: Json, where: string): CompiledCurve3D | undefined {
    if (from['rotation'] !== undefined && from['quaternion'] !== undefined)
      invalid(where, 'has both "rotation" and "quaternion"; give one');
    return (
      this.maybe(from['rotation'], where + '.rotation', 3, { turn: true }) ??
      this.maybe(from['quaternion'], where + '.quaternion', 4, { turn: true })
    );
  }
  follow(value: unknown, where: string): CompiledFollow3D | undefined {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
    const follow = record(value, where, ['object', 'offset']);
    return {
      object: text(follow['object'], where + '.object'),
      offset: follow['offset'] === undefined ? [0, 0, 0] : vector(follow['offset'], where + '.offset')
    };
  }

  camera(track: Json, where: string): CompiledCamera3D {
    const shots: CompiledShot3D[] = [];
    list(track['shots'], where + '.shots', CUTSCENE3D_LIMITS.maxCues).forEach((entry, i) => {
      const at = where + '.shots[' + i + ']',
        shot = record(entry, at, [
          'name',
          'time',
          'position',
          'from',
          'lookAt',
          'rotation',
          'quaternion',
          'roll',
          'fov',
          'focalLength',
          'focus',
          'aperture',
          'shake'
        ]);
      const start = this.time(shot['time'], at + '.time', shots[i - 1]?.start ?? 0, 'shot ' + (i - 1));
      if (i > 0 && start === shots[i - 1]!.start)
        invalid(at + '.time', 'is ' + start + ', the same as shot ' + (i - 1));
      if (shot['position'] === undefined) invalid(at, 'needs a "position"');
      const rotation = this.rotation(shot, at);
      if ((shot['lookAt'] !== undefined) === (rotation !== undefined))
        invalid(at, rotation ? 'has both "lookAt" and a rotation; give one' : 'needs a "lookAt", or a "rotation"');
      if (shot['fov'] !== undefined && shot['focalLength'] !== undefined)
        invalid(at, 'has both "fov" and "focalLength"; give one');
      if (shot['aperture'] !== undefined && shot['focus'] === undefined)
        invalid(at, 'has an "aperture" but no "focus" to be sharp at');
      const lookAtObject = this.follow(shot['lookAt'], at + '.lookAt'),
        focusObject = this.follow(shot['focus'], at + '.focus');
      let shake: CompiledShot3D['shake'];
      if (shot['shake'] !== undefined) {
        const from = record(shot['shake'], at + '.shake', ['seed', 'turn', 'shift', 'frequency']);
        shake = {
          seed: whole(from['seed'], 1, at + '.shake.seed'),
          turn: optional(from['turn'], 0.008, at + '.shake.turn', 0, 1),
          shift: optional(from['shift'], 0.01, at + '.shake.shift', 0),
          frequency: optional(from['frequency'], 0.7, at + '.shake.frequency', 0, 30)
        };
      }
      if (shot['name'] !== undefined) text(shot['name'], at + '.name');
      shots.push({
        start,
        position: this.curve(shot['position'], at + '.position', 3),
        from: shot['from'] === undefined ? undefined : text(shot['from'], at + '.from'),
        lookAt: lookAtObject ? undefined : this.maybe(shot['lookAt'], at + '.lookAt', 3),
        lookAtObject,
        rotation,
        roll: this.maybe(shot['roll'], at + '.roll', 0),
        fov: this.maybe(shot['fov'], at + '.fov', 0, { min: 1, max: 170 }),
        focalLength: this.maybe(shot['focalLength'], at + '.focalLength', 0, { min: 2, max: 2000 }),
        focus: focusObject ? undefined : this.maybe(shot['focus'], at + '.focus', 0, { min: 0.01 }),
        focusObject,
        aperture: this.maybe(shot['aperture'], at + '.aperture', 0, { min: 0.5, max: 64 }),
        shake
      });
    });
    const blendIn = optional(track['blendIn'], 0, where + '.blendIn', 0),
      blendOut = optional(track['blendOut'], 0, where + '.blendOut', 0);
    if (shots[0]!.start + blendIn + blendOut > this.end)
      invalid(where, 'blends for ' + (blendIn + blendOut) + ' s, longer than its shots last');
    return { shots, blendIn, blendOut };
  }

  animation(track: Json, where: string): CompiledAnimation3D {
    const clips: CompiledClip3D[] = [];
    list(track['clips'], where + '.clips', CUTSCENE3D_LIMITS.maxCues).forEach((entry, i) => {
      const at = where + '.clips[' + i + ']',
        clip = record(entry, at, [
          'clip',
          'time',
          'duration',
          'offset',
          'speed',
          'loop',
          'fadeIn',
          'fadeOut',
          'weight'
        ]);
      const span = this.span(clip, at);
      if (i > 0 && span.start < clips[i - 1]!.start)
        invalid(at + '.time', 'is ' + span.start + ', earlier than clip ' + (i - 1) + ' at ' + clips[i - 1]!.start);
      clips.push({
        ...span,
        clip: text(clip['clip'], at + '.clip'),
        offset: optional(clip['offset'], 0, at + '.offset', 0),
        speed: optional(clip['speed'], 1, at + '.speed', 0),
        loop: flag(clip['loop'], true, at + '.loop'),
        weight: optional(clip['weight'], 1, at + '.weight', 0, 1),
        where: at
      });
    });
    const mask = track['mask'];
    return {
      actor: text(track['actor'], where + '.actor'),
      mask:
        mask === undefined
          ? undefined
          : list(mask, where + '.mask', CUTSCENE3D_LIMITS.maxCues).map((name, i) =>
              text(name, where + '.mask[' + i + ']')
            ),
      clips,
      where
    };
  }

  /** The shapes of a pose and how far each is taken. */
  pose(value: unknown, where: string): { shapes: Uint8Array; values: Float32Array } {
    const names = Object.keys(record(value, where, FACE_SHAPES_3D));
    return {
      shapes: Uint8Array.from(names, name => faceShapeIndex3D(name)!),
      values: Float32Array.from(names, name => number((value as Json)[name], where + '.' + name, 0, 1))
    };
  }
  face(track: Json, where: string, poses: ReadonlyMap<string, ReturnType<Reader['pose']>>): CompiledFace3D {
    const layer = text(track['layer'], where + '.layer'),
      plays = track['cues'] !== undefined || track['curves'] !== undefined;
    if (layer === 'idle' && plays)
      invalid(where, 'is the "idle" layer, which moves by itself and takes only a "weight"');
    if (layer !== 'idle' && !plays) invalid(where, 'needs "cues" or "curves"');
    const cues = (
      track['cues'] === undefined ? [] : list(track['cues'], where + '.cues', CUTSCENE3D_LIMITS.maxCues)
    ).map((entry, i) => {
      const at = where + '.cues[' + i + ']',
        cue = record(entry, at, ['pose', 'time', 'duration', 'fadeIn', 'fadeOut', 'weight']),
        named = cue['pose'];
      const pose = typeof named === 'string' ? poses.get(named) : this.pose(named, at + '.pose');
      if (!pose) return invalid(at + '.pose', 'names "' + named + '", which "poses" does not have');
      return { ...this.span(cue, at), ...pose, weight: optional(cue['weight'], 1, at + '.weight', 0, 1) };
    });
    let curves: CompiledFace3D['curves'];
    if (track['curves'] !== undefined) {
      const at = where + '.curves',
        from = record(track['curves'], at, ['times', 'shapes']),
        given = list(from['times'], at + '.times', CUTSCENE3D_LIMITS.maxKeys),
        times = new Float64Array(given.length);
      times.forEach((_, i) => {
        const key = at + '.times[' + i + ']';
        times[i] = this.time(given[i], key, i > 0 ? times[i - 1]! : 0, 'key ' + (i - 1));
        if (i > 0 && times[i] === times[i - 1]) invalid(key, 'is ' + times[i] + ', the same as key ' + (i - 1));
      });
      const columns = record(from['shapes'], at + '.shapes', FACE_SHAPES_3D),
        names = Object.keys(columns),
        values = new Float64Array(times.length * names.length);
      if (names.length === 0) invalid(at + '.shapes', 'must not be empty');
      names.forEach((name, part) => {
        const key = at + '.shapes.' + name,
          column = list(columns[name], key, CUTSCENE3D_LIMITS.maxKeys);
        if (column.length !== times.length)
          invalid(key, 'has ' + column.length + ' values for ' + times.length + ' times');
        for (let i = 0; i < times.length; i++)
          values[i * names.length + part] = number(column[i], key + '[' + i + ']', 0, 1);
      });
      curves = {
        shapes: Uint8Array.from(names, name => faceShapeIndex3D(name)!),
        curve: { size: names.length, turn: false, times, values, eases: new Uint8Array(times.length), hint: 0 },
        quiet: names.every((_, part) => values[part] === 0 && values[values.length - names.length + part] === 0)
      };
    }
    return {
      face: text(track['face'], where + '.face'),
      layer,
      weight: this.curve(track['weight'] ?? 1, where + '.weight', 0, { min: 0, max: 1 }),
      cues,
      curves
    };
  }

  object(track: Json, where: string): CompiledObject3D {
    const position = this.maybe(track['position'], where + '.position', 3),
      rotation = this.rotation(track, where),
      scale = this.maybe(track['scale'], where + '.scale', 3),
      visible = this.maybe(track['visible'], where + '.visible', 0, { flags: true });
    if (!position && !rotation && !scale && !visible)
      invalid(where, 'changes nothing: give a "position", "rotation", "quaternion", "scale" or "visible"');
    return {
      object: text(track['object'], where + '.object'),
      position,
      rotation,
      scale,
      visible,
      keep: flag(track['keep'], false, where + '.keep')
    };
  }
}

const TRACK_FIELDS: Readonly<Record<CutsceneTrack3D['type'], readonly string[]>> = {
  camera: ['shots', 'blendIn', 'blendOut'],
  animation: ['actor', 'mask', 'clips'],
  face: ['face', 'layer', 'weight', 'cues', 'curves'],
  object: ['object', 'position', 'rotation', 'quaternion', 'scale', 'visible', 'keep'],
  effect: ['cues'],
  sound: ['cues'],
  subtitle: ['cues'],
  event: ['events']
};

/**
 * Check a cutscene document, given as an object or as JSON text, and make it ready to play. A mistake is refused with
 * the track, the cue or key, and what is wrong with it, such as `cutscene tracks[2] (camera "main").shots[1].time: is
 * 3, earlier than shot 0 at 4`.
 */
export function parseCutscene3D(source: string | CutsceneDocument3D): Cutscene3D {
  let input: unknown = source;
  if (typeof source === 'string') {
    try {
      input = JSON.parse(source);
    } catch (cause) {
      throw new World3DError('WORLD3D_INPUT_INVALID', 'cutscene is not JSON: ' + (cause as Error).message, cause);
    }
  }
  const root = record(input, 'file', ['format', 'version', 'name', 'duration', 'poses', 'tracks']);
  if (root['format'] !== CUTSCENE_FORMAT_3D)
    invalid('format', 'must be "' + CUTSCENE_FORMAT_3D + '", not ' + shown(root['format']));
  if (root['version'] !== CUTSCENE_VERSION_3D)
    invalid('version', 'is ' + shown(root['version']) + '; this engine reads version ' + CUTSCENE_VERSION_3D);
  const duration = number(root['duration'], 'duration');
  if (duration <= 0) invalid('duration', 'is ' + duration + '; it must be more than 0');
  if (duration > CUTSCENE3D_LIMITS.maxDuration)
    fail('duration', 'is ' + duration + ' s; the most is ' + CUTSCENE3D_LIMITS.maxDuration, 'WORLD3D_BUDGET');
  const name = root['name'] === undefined ? '' : text(root['name'], 'name'),
    reader = new Reader(duration),
    poses = new Map<string, ReturnType<Reader['pose']>>();
  if (root['poses'] !== undefined) {
    const given = root['poses'];
    if (typeof given !== 'object' || given === null || Array.isArray(given))
      invalid('poses', 'must be an object, not ' + shown(given));
    for (const [key, value] of Object.entries(given as Json)) poses.set(key, reader.pose(value, 'poses.' + key));
  }

  let camera: CompiledCamera3D | undefined;
  const animations: CompiledAnimation3D[] = [],
    faces: CompiledFace3D[] = [],
    objects: CompiledObject3D[] = [],
    effects: CompiledCutscene3D['effects'][number][] = [],
    sounds: CompiledCutscene3D['sounds'][number][] = [],
    subtitles: CompiledCutscene3D['subtitles'][number][] = [],
    events: CutsceneEvent3D[] = [],
    // What may be driven by one track only, and the track that has it.
    owners = new Map<string, string>();
  const own = (what: string, where: string): void => {
    const owner = owners.get(what);
    if (owner) invalid(where, 'drives ' + what + ', which ' + owner + ' already does');
    owners.set(what, where);
  };

  list(root['tracks'], 'tracks', CUTSCENE3D_LIMITS.maxTracks).forEach((entry, index) => {
    const type = (entry as Json | null)?.['type'] as CutsceneTrack3D['type'],
      fields = typeof type === 'string' && Object.hasOwn(TRACK_FIELDS, type) ? TRACK_FIELDS[type] : undefined;
    let where = 'tracks[' + index + ']';
    if (!fields)
      return invalid(
        where + '.type',
        'must be one of ' + Object.keys(TRACK_FIELDS).join(', ') + ', not ' + shown(type)
      );
    const title = (entry as Json)['name'];
    if (title !== undefined) text(title, where + '.name');
    where += ' (' + type + (title === undefined ? '' : ' "' + title + '"') + ')';
    const track = record(entry, where, ['type', 'name', ...fields]);
    if (type === 'camera') {
      own('the camera', where);
      camera = reader.camera(track, where);
    } else if (type === 'animation') animations.push(reader.animation(track, where));
    else if (type === 'face') {
      const face = reader.face(track, where, poses);
      if (face.layer === 'idle') own('the layer "idle" of the face "' + face.face + '"', where);
      faces.push(face);
    } else if (type === 'object') {
      const object = reader.object(track, where);
      for (const part of ['position', 'rotation', 'scale', 'visible'] as const)
        if (object[part]) own('the ' + part + ' of "' + object.object + '"', where);
      objects.push(object);
    } else if (type === 'event') {
      let before = 0;
      list(track['events'], where + '.events', CUTSCENE3D_LIMITS.maxCues).forEach((value, i) => {
        const at = where + '.events[' + i + ']',
          event = record(value, at, ['name', 'time', 'data', 'catchUp']);
        before = reader.time(event['time'], at + '.time', before, 'event ' + (i - 1));
        events.push(
          Object.freeze({
            name: text(event['name'], at + '.name'),
            time: before,
            catchUp: flag(event['catchUp'], false, at + '.catchUp'),
            ...(event['data'] === undefined ? {} : { data: event['data'] })
          })
        );
      });
    } else {
      const lines: CompiledCutscene3D['subtitles'][number][number][] = [];
      const cueFields =
        type === 'effect'
          ? ['effect', 'time', 'duration']
          : type === 'sound'
            ? ['sound', 'time', 'duration', 'offset', 'volume']
            : ['text', 'time', 'duration', 'speaker', 'id'];
      list(track['cues'], where + '.cues', CUTSCENE3D_LIMITS.maxCues).forEach((value, i) => {
        const at = where + '.cues[' + i + ']',
          cue = record(value, at, cueFields),
          { start, end, until } = reader.span(cue, at);
        if (type === 'effect') {
          const effect = text(cue['effect'], at + '.effect');
          for (const other of effects)
            if (other.effect === effect && start < other.end - ROUNDING && other.start < end - ROUNDING)
              invalid(at, 'shows "' + effect + '" while it is already on from ' + other.start + ' to ' + other.end);
          effects.push({ start, end, until, effect });
        } else if (type === 'sound') {
          const sound: CutsceneSound3D = Object.freeze({
            sound: text(cue['sound'], at + '.sound'),
            time: start,
            duration: cue['duration'] as number,
            offset: optional(cue['offset'], 0, at + '.offset', 0),
            volume: optional(cue['volume'], 1, at + '.volume', 0)
          });
          sounds.push({ start, end, cue: sound });
        } else {
          const last = lines[lines.length - 1];
          if (last && start < last.end - ROUNDING)
            invalid(at + '.time', 'is ' + start + ', before cue ' + (i - 1) + ' ends at ' + last.end);
          const line: CutsceneSubtitle3D = Object.freeze({
            text: text(cue['text'], at + '.text'),
            time: start,
            duration: cue['duration'] as number,
            ...(cue['speaker'] === undefined ? {} : { speaker: text(cue['speaker'], at + '.speaker') }),
            ...(cue['id'] === undefined ? {} : { id: text(cue['id'], at + '.id') })
          });
          lines.push({ start, end, until, cue: line });
        }
      });
      if (type === 'subtitle') subtitles.push(lines);
    }
  });
  // Events of several tracks share one line of time; equal moments keep the order of the document.
  events.sort((a, b) => a.time - b.time);
  return new Cutscene3D(name, duration, { camera, animations, faces, objects, effects, sounds, subtitles, events });
}

const euler = new Float64Array(4);
/** A sampled rotation as a quaternion: angles are converted, quaternions copied. */
export function rotationOf3D(curve: CompiledCurve3D, sample: Float64Array, out: Float64Array): void {
  if (curve.size === 4) for (let i = 0; i < 4; i++) out[i] = sample[i]!;
  else {
    quatFromEuler(euler, sample[0]!, sample[1]!, sample[2]!);
    for (let i = 0; i < 4; i++) out[i] = euler[i]!;
  }
}
