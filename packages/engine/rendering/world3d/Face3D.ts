// SPDX-License-Identifier: Apache-2.0
// Facial expression on morph targets: the 52 shape names most face rigs and capture tools share, layers of them
// (expression, mouth, blinking, gaze) mixed without leaving 0 to 1, and a mapping onto the targets a model has.
// What a face shows is a function of its layers and its time alone, so a cutscene may jump to any moment.
import { World3DError, requireFinite3D } from './core3D.js';
import { hash3D, smooth3D } from './cutsceneCurves3D.js';
import { Mesh3D } from './Mesh3D.js';
import { MAX_MORPH_INFLUENCES_3D } from './morphInfluences3D.js';
import type { Object3D } from './Object3D.js';

/** The names of the 52 face shapes, in the order `FaceLayer3D.values` holds them. Left and right are the character's. */
export const FACE_SHAPES_3D = Object.freeze([
  'eyeBlinkLeft',
  'eyeLookDownLeft',
  'eyeLookInLeft',
  'eyeLookOutLeft',
  'eyeLookUpLeft',
  'eyeSquintLeft',
  'eyeWideLeft',
  'eyeBlinkRight',
  'eyeLookDownRight',
  'eyeLookInRight',
  'eyeLookOutRight',
  'eyeLookUpRight',
  'eyeSquintRight',
  'eyeWideRight',
  'jawForward',
  'jawLeft',
  'jawRight',
  'jawOpen',
  'mouthClose',
  'mouthFunnel',
  'mouthPucker',
  'mouthLeft',
  'mouthRight',
  'mouthSmileLeft',
  'mouthSmileRight',
  'mouthFrownLeft',
  'mouthFrownRight',
  'mouthDimpleLeft',
  'mouthDimpleRight',
  'mouthStretchLeft',
  'mouthStretchRight',
  'mouthRollLower',
  'mouthRollUpper',
  'mouthShrugLower',
  'mouthShrugUpper',
  'mouthPressLeft',
  'mouthPressRight',
  'mouthLowerDownLeft',
  'mouthLowerDownRight',
  'mouthUpperUpLeft',
  'mouthUpperUpRight',
  'browDownLeft',
  'browDownRight',
  'browInnerUp',
  'browOuterUpLeft',
  'browOuterUpRight',
  'cheekPuff',
  'cheekSquintLeft',
  'cheekSquintRight',
  'noseSneerLeft',
  'noseSneerRight',
  'tongueOut'
] as const);
/** One of the 52 face shapes. */
export type FaceShape3D = (typeof FACE_SHAPES_3D)[number];
/** Some face shapes and how far each is taken, 0 to 1. */
export type FacePose3D = { readonly [shape in FaceShape3D]?: number };

/**
 * `maxInfluences`: how many morph targets of one mesh the renderers blend at once unless the mesh sets
 * `maxMorphInfluences`; they leave out the weakest beyond that. `maxLayers`: the layers of one face.
 */
export const FACE3D_LIMITS = Object.freeze({ maxInfluences: 8, maxLayers: 16 } as const);

const COUNT = FACE_SHAPES_3D.length;
const indexOf = new Map<string, number>(FACE_SHAPES_3D.map((name, index) => [name, index]));
/** The place of a shape in `FACE_SHAPES_3D`, or undefined for a name that is not one. */
export function faceShapeIndex3D(name: string): number | undefined {
  return indexOf.get(name);
}
const at = (name: FaceShape3D): number => indexOf.get(name)!;
const BLINK = [at('eyeBlinkLeft'), at('eyeBlinkRight')] as const,
  WIDE = [at('eyeWideLeft'), at('eyeWideRight')] as const,
  SQUINT = [at('eyeSquintLeft'), at('eyeSquintRight')] as const,
  LOOK_UP = [at('eyeLookUpLeft'), at('eyeLookUpRight')] as const,
  LOOK_DOWN = [at('eyeLookDownLeft'), at('eyeLookDownRight')] as const,
  // Eyes turned to the character's left, then to the right.
  LOOK_LEFT = [at('eyeLookOutLeft'), at('eyeLookInRight')] as const,
  LOOK_RIGHT = [at('eyeLookInLeft'), at('eyeLookOutRight')] as const,
  FUNNEL = at('mouthFunnel'),
  PUCKER = at('mouthPucker'),
  JAW_OPEN = at('jawOpen'),
  CLOSE = at('mouthClose'),
  // Lips cannot be drawn wide and rounded at once.
  WIDENED = (
    [
      'mouthSmileLeft',
      'mouthSmileRight',
      'mouthStretchLeft',
      'mouthStretchRight',
      'mouthDimpleLeft',
      'mouthDimpleRight'
    ] as const
  ).map(at);

/** Blinking and small eye movements that run by themselves. */
export interface FaceIdleOptions3D {
  /** A whole number: two faces with different ones do not blink together. Default 1. */
  readonly seed?: number;
  /** Mean seconds from one blink to the next; default 4. */
  readonly blinkEvery?: number;
  /** How far the eyes wander, 0 to 1 of their full turn; default 0.12. 0 keeps them still. */
  readonly gaze?: number;
}
/** How a face finds the morph targets it moves. */
export interface FaceOptions3D {
  /**
   * The model's own target for a shape: a name, or several names with a share each. A shape left out is matched by
   * name, ignoring case, punctuation, a `model.` prefix and the `_L`/`_R` way of writing a side; a model with one
   * target for both sides, such as `mouthSmile`, takes half of it from each.
   */
  readonly map?: { readonly [shape in FaceShape3D]?: string | Readonly<Record<string, number>> };
  /** Blinking and eye movement: on by default; false leaves the layer out. */
  readonly idle?: FaceIdleOptions3D | false;
}

/** One layer of a face: how far it takes each shape, and how much the layer counts. */
export class FaceLayer3D {
  /** 0 leaves the layer out, 1 counts it in full. */
  weight = 1;
  /** One number for each name of `FACE_SHAPES_3D`. Values are held to 0 to 1 when the layers are mixed. */
  readonly values = new Float32Array(COUNT);
  constructor(readonly name: string) {}
  /** Show this pose and nothing else on the layer. */
  set(pose: FacePose3D): this {
    for (const shape in pose)
      if (!indexOf.has(shape))
        throw new World3DError('WORLD3D_INPUT_INVALID', '"' + shape + '" is not one of the 52 face shapes');
    this.values.fill(0);
    for (const shape in pose)
      this.values[indexOf.get(shape)!] = requireFinite3D(pose[shape as FaceShape3D], 'face shape ' + shape);
    return this;
  }
  /** Take every shape of the layer to 0. */
  clear(): this {
    this.values.fill(0);
    return this;
  }
}

/** One mesh of a face: which of its targets each shape moves, as three parallel lists. */
interface FaceMesh {
  readonly mesh: Mesh3D;
  readonly shapes: Uint8Array;
  readonly targets: Uint16Array;
  readonly shares: Float32Array;
  /** The targets some shape moves, each once, and their weights this frame. */
  readonly moved: Uint16Array;
  readonly weights: Float32Array;
  /** One place for each target of the geometry; 1 where a shape moves it. */
  readonly ours: Uint8Array;
}

/** `mouthSmile_L`, `Face.mouthSmileLeft` and `mouth_smile_left` are all `mouthsmileleft`. */
function plainName(name: string): string {
  return name
    .slice(name.lastIndexOf('.') + 1)
    .replace(/[_\- ]L$/i, 'Left')
    .replace(/[_\- ]R$/i, 'Right')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
}
const unsided = (name: string): string => name.replace(/(Left|Right)$/, '');

const ranked = new Float64Array(MAX_MORPH_INFLUENCES_3D + 1);
const clampUnit = (value: number): number => (value > 0 ? (value < 1 ? value : 1) : 0);

/**
 * Mixes the layers of a face and moves the morph targets of its meshes. Layers add up without passing 1: two layers
 * that both half close an eye close it by three quarters. Shapes that contradict each other give way: a closed eye is
 * not also wide, rounded lips are not also stretched, and lips close no further than the jaw opened.
 */
export class FacePlayer3D {
  /** Seconds the face has run, which is what its blinking follows. */
  time = 0;
  /** Shapes of the 52 that move nothing on this model. */
  readonly unmatched: readonly FaceShape3D[];
  readonly #layers: FaceLayer3D[] = [];
  readonly #meshes: FaceMesh[] = [];
  readonly #mixed = new Float32Array(COUNT);
  readonly #idle: FaceLayer3D | undefined;
  readonly #seed: number;
  readonly #blinkEvery: number;
  readonly #gaze: number;
  #lost = 0;
  #borrowed:
    | {
        readonly time: number;
        readonly layers: { layer: FaceLayer3D; weight: number; values: Float32Array }[];
        readonly shown: Float32Array[];
      }
    | undefined;

  /** Uses every mesh with matching morph targets at or below `root`. */
  constructor(root: Object3D, options: FaceOptions3D = {}) {
    const idle = options.idle === false ? undefined : (options.idle ?? {});
    this.#seed = requireFinite3D(idle?.seed ?? 1, 'face idle seed');
    this.#blinkEvery = requireFinite3D(idle?.blinkEvery ?? 4, 'face idle blinkEvery');
    if (!Number.isSafeInteger(this.#seed))
      throw new World3DError(
        'WORLD3D_INPUT_INVALID',
        'face idle seed is ' + this.#seed + '; it must be a whole number'
      );
    this.#gaze = clampUnit(requireFinite3D(idle?.gaze ?? 0.12, 'face idle gaze'));
    if (this.#blinkEvery < 1)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'face idle blinkEvery must be 1 second or more');
    const map = options.map ?? {},
      wanted = new Set<string>();
    for (const shape in map) {
      if (!indexOf.has(shape))
        throw new World3DError('WORLD3D_INPUT_INVALID', 'face map: "' + shape + '" is not one of the 52 face shapes');
      const to = map[shape as FaceShape3D]!;
      if (typeof to === 'string') wanted.add(to);
      else
        for (const name in to) {
          requireFinite3D(to[name], 'face map ' + shape + ' "' + name + '"');
          wanted.add(name);
        }
    }
    const matched = new Uint8Array(COUNT),
      found = new Set<string>();
    root.traverse(node => {
      if (node instanceof Mesh3D && node.geometry.morphTargets.length > 0) this.#take(node, map, matched, found);
    });
    for (const name of wanted)
      if (!found.has(name))
        throw new World3DError('WORLD3D_INPUT_INVALID', 'face map: no mesh has a morph target named "' + name + '"');
    if (this.#meshes.length === 0)
      throw new World3DError(
        'WORLD3D_INPUT_INVALID',
        'face: no morph target under "' + root.name + '" matches a face shape; name them in `map`'
      );
    this.unmatched = Object.freeze(FACE_SHAPES_3D.filter((_, i) => matched[i] === 0));
    if (idle) this.#idle = this.layer('idle');
  }

  #take(mesh: Mesh3D, map: NonNullable<FaceOptions3D['map']>, matched: Uint8Array, found: Set<string>): void {
    const names = mesh.geometry.morphTargets.map(target => target.name),
      plain = new Map<string, number>();
    names.forEach((name, i) => {
      found.add(name);
      if (!plain.has(plainName(name))) plain.set(plainName(name), i);
    });
    const shapes: number[] = [],
      targets: number[] = [],
      shares: number[] = [];
    FACE_SHAPES_3D.forEach((shape, i) => {
      const add = (target: number, share: number): void => {
        if (target < 0) return;
        shapes.push(i);
        targets.push(target);
        shares.push(share);
        matched[i] = 1;
      };
      const to = map[shape];
      if (typeof to === 'string') add(names.indexOf(to), 1);
      else if (to) for (const name in to) add(names.indexOf(name), to[name]!);
      else if (plain.has(shape.toLowerCase())) add(plain.get(shape.toLowerCase())!, 1);
      else if (unsided(shape) !== shape) add(plain.get(unsided(shape).toLowerCase()) ?? -1, 0.5);
    });
    if (shapes.length === 0) return;
    const ours = new Uint8Array(names.length),
      moved = Uint16Array.from(new Set(targets));
    for (const target of moved) ours[target] = 1;
    this.#meshes.push({
      mesh,
      shapes: Uint8Array.from(shapes),
      targets: Uint16Array.from(targets),
      shares: Float32Array.from(shares),
      moved,
      weights: new Float32Array(names.length),
      ours
    });
  }

  /** The layer of this name, made at first use. `idle` blinks and moves the eyes by itself; others hold what is set. */
  layer(name: string): FaceLayer3D {
    for (const layer of this.#layers) if (layer.name === name) return layer;
    if (typeof name !== 'string' || name.length === 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'layer name');
    if (this.#layers.length >= FACE3D_LIMITS.maxLayers)
      throw new World3DError(
        'WORLD3D_BUDGET',
        'face: "' +
          name +
          '" is one layer more than the ' +
          FACE3D_LIMITS.maxLayers +
          ' of a face; use a name again, also across cutscenes: a face keeps every layer it was given'
      );
    const layer = new FaceLayer3D(name);
    this.#layers.push(layer);
    return layer;
  }
  /** How far a shape was taken when the face was last shown, all layers together. */
  value(shape: FaceShape3D): number {
    return this.#mixed[indexOf.get(shape) ?? -1] ?? 0;
  }
  /**
   * Targets left out of the last frame, on the mesh that lost most. The renderers blend the strongest targets of a
   * mesh, as many as its `maxMorphInfluences`, 8 unless set; the face fades out the weaker ones before they are cut,
   * so nothing pops. Set it to 32 on the meshes of a face that speaks and smiles at once.
   */
  get leftOut(): number {
    return this.#lost;
  }

  /** Advance the face and show it. Does nothing while a cutscene has the face. */
  update(deltaSeconds: number): void {
    if (this.#borrowed) return;
    this.time += requireFinite3D(deltaSeconds, 'deltaSeconds');
    this.show();
  }
  /** Show the face as its layers and `time` say now. */
  show(): void {
    if (this.#idle && this.#idle.weight > 0) this.#runIdle(this.#idle.values);
    const mixed = this.#mixed;
    mixed.fill(0);
    for (const layer of this.#layers) {
      const weight = clampUnit(layer.weight),
        values = layer.values;
      if (weight === 0) continue;
      for (let i = 0; i < COUNT; i++) {
        const value = values[i]!;
        if (value > 0) mixed[i] = 1 - (1 - mixed[i]!) * (1 - weight * (value < 1 ? value : 1));
      }
    }
    for (let side = 0; side < 2; side++) {
      const open = 1 - mixed[BLINK[side]!]!;
      mixed[WIDE[side]!]! *= open;
      mixed[SQUINT[side]!]! *= open;
    }
    const round = Math.max(mixed[FUNNEL]!, mixed[PUCKER]!);
    if (round > 0) for (let i = 0; i < WIDENED.length; i++) mixed[WIDENED[i]!]! *= 1 - 0.7 * round;
    if (mixed[CLOSE]! > mixed[JAW_OPEN]!) mixed[CLOSE] = mixed[JAW_OPEN]!;
    this.#lost = 0;
    for (let i = 0; i < this.#meshes.length; i++) this.#write(this.#meshes[i]!);
  }

  #write(face: FaceMesh): void {
    const { mesh, shapes, targets, shares, moved, weights, ours } = face,
      mixed = this.#mixed;
    mesh.syncMorphWeights();
    const out = mesh.morphWeights;
    if (out.length !== weights.length) return; // The geometry was replaced by one with other targets.
    weights.fill(0);
    for (let i = 0; i < shapes.length; i++) weights[targets[i]!]! += mixed[shapes[i]!]! * shares[i]!;
    // Targets the application moves itself, such as a build or a scar, keep their places among the strongest.
    let room: number = mesh.maxMorphInfluences,
      active = 0;
    for (let i = 0; i < out.length; i++) if (ours[i] === 0 && out[i] !== 0) room--;
    room = Math.max(0, room);
    ranked.fill(0);
    for (let i = 0; i < moved.length; i++) {
      const target = moved[i]!,
        weight = Math.max(-1, Math.min(1, weights[target]!)),
        size = Math.abs(weight);
      weights[target] = weight;
      if (size > 0) active++;
      let place = room;
      if (size <= ranked[place]!) continue;
      for (; place > 0 && ranked[place - 1]! < size; place--) ranked[place] = ranked[place - 1]!;
      ranked[place] = size;
    }
    // The first target without a place sets the bar. Those just above it are eased down to it, so that one taking
    // another's place is never seen as a jump.
    const bar = ranked[room]!,
      band = Math.min(0.05, bar);
    let shown = 0;
    for (let i = 0; i < moved.length; i++) {
      const target = moved[i]!;
      let weight = weights[target]!;
      if (bar > 0) weight *= clampUnit((Math.abs(weight) - bar) / band);
      out[target] = weight;
      if (weight !== 0) shown++;
    }
    this.#lost = Math.max(this.#lost, active - shown);
  }

  /** Blinks and small eye movements at `time`: each is looked up from its place in a row of equal slots. */
  #runIdle(values: Float32Array): void {
    values.fill(0);
    const seed = this.#seed,
      time = this.time,
      slot = Math.floor(time / this.#blinkEvery),
      into = time - slot * this.#blinkEvery,
      begins = hash3D(slot, seed, 0) * (this.#blinkEvery - 0.75);
    let lid = blinkAt(into - begins);
    // About one blink in six comes as a pair.
    if (hash3D(slot, seed, 1) < 0.17) lid = Math.max(lid, blinkAt(into - begins - 0.32));
    values[BLINK[0]] = values[BLINK[1]] = lid;
    if (this.#gaze === 0) return;
    const every = 1.3,
      step = Math.floor(time / every),
      moved = smooth3D((time - step * every - hash3D(step, seed, 2) * 0.9) / 0.05),
      x = this.#look(step - 1, 3) * (1 - moved) + this.#look(step, 3) * moved,
      y = (this.#look(step - 1, 4) * (1 - moved) + this.#look(step, 4) * moved) * 0.6,
      side = x > 0 ? LOOK_LEFT : LOOK_RIGHT,
      height = y > 0 ? LOOK_UP : LOOK_DOWN;
    values[side[0]] = values[side[1]] = Math.abs(x);
    values[height[0]] = values[height[1]] = Math.abs(y);
  }
  #look(step: number, channel: number): number {
    return (hash3D(step, this.#seed, channel) * 2 - 1) * this.#gaze;
  }

  /** @internal A cutscene takes the face: the layers are put by and emptied. */
  borrow(): void {
    if (this.#borrowed) return;
    this.#borrowed = {
      time: this.time,
      layers: this.#layers.map(layer => ({ layer, weight: layer.weight, values: layer.values.slice() })),
      shown: this.#meshes.map(({ mesh }) => mesh.morphWeights.slice())
    };
    for (const layer of this.#layers) {
      layer.weight = 1;
      layer.values.fill(0);
    }
  }
  /** @internal The layers and targets as they were before `borrow`; layers made since are emptied. */
  giveBack(): void {
    const kept = this.#borrowed;
    if (!kept) return;
    this.#borrowed = undefined;
    this.time = kept.time;
    for (const layer of this.#layers) layer.clear();
    for (const { layer, weight, values } of kept.layers) {
      layer.weight = weight;
      layer.values.set(values);
    }
    this.#meshes.forEach(({ mesh }, i) => {
      if (mesh.morphWeights.length === kept.shown[i]!.length) mesh.morphWeights.set(kept.shown[i]!);
    });
  }
}
/** Lid position `t` seconds into a blink: down in 0.08, held for 0.04, up in 0.16. */
function blinkAt(t: number): number {
  if (t <= 0 || t >= 0.28) return 0;
  return t < 0.08 ? smooth3D(t / 0.08) : t < 0.12 ? 1 : 1 - smooth3D((t - 0.12) / 0.16);
}

/** Makes a face player for the meshes with face morph targets at or below `root`. */
export function createFacePlayer3D(root: Object3D, options: FaceOptions3D = {}): FacePlayer3D {
  return new FacePlayer3D(root, options);
}
