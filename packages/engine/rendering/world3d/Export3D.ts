// SPDX-License-Identifier: Apache-2.0
// Writes a model as a binary glTF (.glb): a mesh made in code saved once and loaded fast after, opened in Blender to be
// touched up, or handed to another tool. What loadGltf3D reads is what is written: geometry with its material groups,
// materials with their textures, skins, morph targets, the clips given beside the model, instances, cameras, lights,
// and the node tree in the pose it has now. What a .glb has no place for is told to `onLoss`, never dropped unsaid.
import { AnimationClip3D } from './Animation3D.js';
import type { AnimationTrack3D } from './Animation3D.js';
import { SkinnedInstancedMesh3D } from './AnimationTexture3D.js';
import { BatchedMesh3D, FatLine3D } from './Batch3D.js';
import { Camera3D } from './Camera3D.js';
import { Geometry3D, createIndexArray3D, glbCornerCount3D } from './Geometry3D.js';
import type { Attribute3D } from './Geometry3D.js';
import { GlbMaterials3D, glbCalled, glbListed } from './GlbMaterials3D.js';
import type { GlbImageSource3D, GlbLoss3D, LoseGlb3D } from './GlbMaterials3D.js';
import { GLB_INDICES, GLB_VERTICES, GlbWriter3D, glbInvalid } from './GlbWriter3D.js';
import type { GlbEntry3D } from './GlbWriter3D.js';
import { GpuParticles3D } from './GpuParticles3D.js';
import { ContactShadows3D, Lod3D, ScreenLayer3D } from './helpers3D.js';
import { Light3D } from './Light3D.js';
import type { Material3D } from './Material3D.js';
import { mat4Compose, mat4Decompose, mat4Multiply } from './math3D.js';
import { MassInstances3D } from './MassInstances3D.js';
import { InstancedMesh3D, Mesh3D, activeInstances3D } from './Mesh3D.js';
import { DEFAULT_MORPH_INFLUENCES_3D } from './morphInfluences3D.js';
import { Object3D, Scene3D } from './Object3D.js';
import { ParticleEmitter3D } from './Particles3D.js';
import { crc32Of3D } from './Png3D.js';
import { tangentPieces3D, wholeTangents3D } from './tangentSide3D.js';
import type { TangentPiece3D } from './tangentSide3D.js';
import { Trail3D } from './Trail3D.js';
import { VolumetricFog3D } from './VolumetricFog3D.js';

export type { GlbLoss3D } from './GlbMaterials3D.js';

/** How a model is written: its name, its clips, the pictures of its textures, and who hears what was left out. */
export interface GlbExportOptions3D {
  /** The name of the root node; that of the object, or 'model', unless given. */
  readonly name?: string;
  /**
   * The clips to write with the model, such as those of `loadGltf3D` or of a rig: an object does not know its clips.
   * A track moves the first node of its `targetName` in the model, as a mixer on it would.
   */
  readonly animations?: readonly AnimationClip3D[];
  /**
   * The picture of a texture, asked for once per picture: the bytes of a PNG, JPEG or KTX2 file, or RGBA pixels, as
   * `getImageData` of a canvas returns them, which are written as a PNG. Its first row is the first row of
   * `texture.source`. Answer `undefined` to leave a texture to the engine, which writes pixels made in code and files
   * kept by `keepImageBytes`, but cannot read an ImageBitmap. The answer is used at once: prepare it beforehand.
   */
  readonly image?: GlbImageSource3D;
  /** Hears of everything of the model that the file does not hold, or holds in another form. */
  readonly onLoss?: (loss: GlbLoss3D) => void;
}

/** What the engine makes anew for every picture, so that a file would hold only one moment of it. */
const EFFECTS = [
  [ParticleEmitter3D, 'particles'],
  [GpuParticles3D, 'particles'],
  [ContactShadows3D, 'contact shadows'],
  [SkinnedInstancedMesh3D, 'a crowd moved by an animation texture'],
  [Trail3D, 'a trail'],
  [FatLine3D, 'a wide line'],
  [VolumetricFog3D, 'volumetric fog'],
  [ScreenLayer3D, 'a layer over the screen']
] as const;

/** Vertex data by the engine's name: its name in a glTF and how many numbers a vertex may have. */
const ATTRIBUTES: Readonly<Record<string, readonly [semantic: string, sizes: readonly number[]]>> = {
  position: ['POSITION', [3]],
  normal: ['NORMAL', [3]],
  tangent: ['TANGENT', [4]],
  uv: ['TEXCOORD_0', [2]],
  uv1: ['TEXCOORD_1', [2]],
  color: ['COLOR_0', [3, 4]],
  joints: ['JOINTS_0', [4]],
  weights: ['WEIGHTS_0', [4]]
};
const PATHS = { position: 'translation', quaternion: 'rotation', scale: 'scale', weights: 'weights' } as const;
const INTERPOLATIONS = { step: 'STEP', linear: 'LINEAR', cubic: 'CUBICSPLINE' } as const;
const VECTORS = { 2: 'VEC2', 3: 'VEC3', 4: 'VEC4' } as const;
/** How far the square of a unit vector's length may be from one before the vector is made one long. */
const UNIT_ERROR = 0.002;

/** The attribute's values as floats, normalized integers turned into 0 to 1 (or -1 to 1). */
function floats(attribute: Attribute3D): Float32Array {
  const { data, normalized } = attribute;
  if (data instanceof Float32Array) return data;
  const out = new Float32Array(data.length);
  let scale = 1;
  if (normalized) {
    if (data instanceof Uint8Array) scale = 1 / 255;
    else if (data instanceof Uint16Array) scale = 1 / 65535;
    else if (data instanceof Int8Array) scale = 1 / 127;
    else if (data instanceof Int16Array) scale = 1 / 32767;
  }
  // The least integer lies one step below -1 and means -1.
  for (let i = 0; i < data.length; i++) out[i] = normalized ? Math.max(data[i]! * scale, -1) : data[i]!;
  return out;
}

/**
 * `values` with the first `parts` numbers of every `size` made a vector of length one where they are not, as a glTF
 * demands of normals, tangents and rotations; `fallback` where there is no direction at all. The array itself when
 * nothing needs it.
 */
function unit(values: Float32Array, size: number, parts: number, fallback: readonly number[]): Float32Array {
  let out = values;
  for (let i = 0; i < values.length; i += size) {
    let square = 0;
    for (let c = 0; c < parts; c++) square += values[i + c]! ** 2;
    if (Math.abs(square - 1) <= UNIT_ERROR || !Number.isFinite(square)) continue;
    if (out === values) out = values.slice();
    const length = Math.sqrt(square);
    for (let c = 0; c < parts; c++) out[i + c] = length > 1e-12 ? values[i + c]! / length : fallback[c]!;
  }
  return out;
}

/**
 * The keys of a curve of rotations with every value made one long and its tangents divided by the same, and whether the
 * values were equally long: the engine makes what it reads off a curve one long, so the curve is then the same one.
 */
function unitCurve(values: Float32Array): [values: Float32Array, even: boolean] {
  let out = values,
    least = Infinity,
    most = 0;
  for (let i = 0; i < values.length; i += 12) {
    const length = Math.hypot(values[i + 4]!, values[i + 5]!, values[i + 6]!, values[i + 7]!);
    least = Math.min(least, length);
    most = Math.max(most, length);
    if (Math.abs(length * length - 1) <= UNIT_ERROR || !Number.isFinite(length)) continue;
    if (out === values) out = values.slice();
    if (length > 1e-12) for (let c = i; c < i + 12; c++) out[c] = values[c]! / length;
    else out[i + 7] = 1;
  }
  return [out, out === values || most - least <= UNIT_ERROR * most];
}

/**
 * Writes the matrix of an instance into `out`. Where it is flattened to nothing along one axis, that axis is made up as
 * the one across the other two, without which the turn could not be told, and its number is returned; -1 otherwise.
 */
function upright(out: Float32Array, matrix: Float32Array): number {
  out.set(matrix);
  for (let axis = 0; axis < 3; axis++) {
    const at = axis * 4;
    if (matrix[at] !== 0 || matrix[at + 1] !== 0 || matrix[at + 2] !== 0) continue;
    const a = ((axis + 1) % 3) * 4,
      b = ((axis + 2) % 3) * 4;
    for (let c = 0; c < 3; c++) {
      const d = (c + 1) % 3,
        e = (c + 2) % 3;
      out[at + c] = matrix[a + d]! * matrix[b + e]! - matrix[a + e]! * matrix[b + d]!;
    }
    return axis;
  }
  return -1;
}

/** What a clip does to one node, as it is written. */
interface Channel {
  readonly node: number;
  readonly path: AnimationTrack3D['path'];
  readonly interpolation: AnimationTrack3D['interpolation'];
  times: Float32Array;
  values: Float32Array;
}

class GlbExporter3D {
  readonly out = new GlbWriter3D();
  readonly #lose: LoseGlb3D;
  readonly #materials: GlbMaterials3D;
  /** The number of every object that has a node, in the order the nodes are written. */
  readonly #nodes = new Map<Object3D, number>();
  readonly #meshes = new Map<string, number>();
  readonly #vertices = new Map<string, number>();
  readonly #influences = new Map<string, Record<string, number>>();
  /** Whether tangents have a vertex of no length, by their numbers. */
  readonly #gapped = new Map<ArrayLike<number>, boolean>();
  readonly #targets = new Map<string, GlbEntry3D[]>();
  readonly #indices = new Map<string, number>();
  /** The accessors that stand for a first set of texture coordinates a geometry does not have, by its vertices. */
  readonly #blanks = new Map<number, number>();
  readonly #skins = new Map<string, number>();
  readonly #keys = new Map<string, { readonly values: Float32Array; readonly index: number }[]>();
  readonly #ids = new Map<object, number>();
  readonly #said = new Set<string>();
  readonly #hidden: string[] = [];
  /** How many nodes have each setting that only the engine knows. */
  readonly #settings = new Map<string, number>();

  constructor(options: GlbExportOptions3D) {
    const { onLoss } = options;
    this.#lose = (kind, name, message) => {
      // Meshes that share a geometry or a material meet the same loss; it is told once.
      if (this.#said.has(message)) return;
      this.#said.add(message);
      onLoss?.(Object.freeze({ kind, name, message }));
    };
    this.#materials = new GlbMaterials3D(this.out, this.#lose, options.image);
  }
  #id(object: object): number {
    let id = this.#ids.get(object);
    if (id === undefined) this.#ids.set(object, (id = this.#ids.size));
    return id;
  }

  // ---- geometry ------------------------------------------------------------------
  /** An attribute a glTF can hold for each vertex, or undefined, telling why when there is one it cannot. */
  #usable(geometry: Geometry3D, name: string): Attribute3D | undefined {
    const attribute = geometry.getAttribute(name),
      sizes = ATTRIBUTES[name]![1];
    if (attribute === undefined) return undefined;
    if (sizes.includes(attribute.itemSize) && attribute.count === geometry.vertexCount) return attribute;
    this.#lose(
      'attribute',
      geometry.name,
      'The vertex data ' +
        name +
        ' of ' +
        glbCalled('geometry', geometry.name, true) +
        ' was left out: a .glb needs ' +
        sizes.join(' or ') +
        ' numbers for each of ' +
        geometry.vertexCount +
        ' vertices, and it has ' +
        attribute.itemSize +
        ' for each of ' +
        attribute.count +
        '.'
    );
    return undefined;
  }
  /**
   * The accessor of an attribute, written once however many geometries share it. Tangents that are `turned` have the
   * other handedness. Those with a vertex of no length are made whole for the `geometry` that has them.
   */
  #vertex(name: string, attribute: Attribute3D, turned = false, geometry?: Geometry3D): number {
    const gaps = geometry !== undefined && this.#gaps(attribute),
      key = [name, this.#id(attribute), turned, gaps && this.#id(geometry)].join(':');
    let index = this.#vertices.get(key);
    if (index !== undefined) return index;
    let values = floats(attribute);
    if (name === 'normal') values = unit(values, 3, 3, [0, 1, 0]);
    else if (name === 'tangent') {
      if (gaps) values = wholeTangents3D(values, floats(geometry.getAttribute('normal')!), geometry.index?.data);
      values = unit(values, 4, 3, [1, 0, 0]);
      // The fourth number is a side, -1 or 1, and nothing between.
      if (values.some((value, i) => i % 4 === 3 && Math.abs(value) !== 1 && Number.isFinite(value)))
        values = values.map((value, i) => (i % 4 === 3 ? (value < 0 ? -1 : 1) : value));
      if (turned) values = values.map((value, i) => (i % 4 === 3 ? -value : value));
    }
    index = this.out.accessor(values, VECTORS[attribute.itemSize as 2 | 3 | 4], name + ' data', {
      target: GLB_VERTICES,
      bounds: name === 'position'
    });
    this.#vertices.set(key, index);
    return index;
  }
  /** Whether tangents have a vertex of no length: a file has no word for that. */
  #gaps({ data }: Attribute3D): boolean {
    let gaps = this.#gapped.get(data);
    if (gaps === undefined) {
      gaps = false;
      for (let i = 0; i < data.length && !gaps; i += 4) gaps = data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 0;
      this.#gapped.set(data, gaps);
    }
    return gaps;
  }
  /** Which bones, of a skeleton of `bones`, move each vertex and by how much. */
  #influence(geometry: Geometry3D, bones: number): Record<string, number> {
    const key = this.#id(geometry) + ':' + bones,
      known = this.#influences.get(key);
    if (known !== undefined) return known;
    const joints = geometry.getAttribute('joints')!.data,
      shares = floats(geometry.getAttribute('weights')!).slice(),
      numbers = bones <= 256 ? new Uint8Array(shares.length) : new Uint16Array(shares.length),
      exists = (joint: number): boolean => Number.isInteger(joint) && joint >= 0 && joint < bones;
    let scaled = false;
    for (let i = 0; i < shares.length; i += 4) {
      let sum = 0;
      for (let c = i; c < i + 4; c++) {
        const joint = joints[c]!;
        if (!Number.isFinite(shares[c]!)) throw glbInvalid('weights data');
        if (shares[c]! < 0) {
          shares[c] = 0;
          scaled = true;
        }
        sum += shares[c]!;
        // A bone that does not move the vertex may have any number, and is written as 0; one that does must exist.
        if (shares[c] === 0) continue;
        if (!exists(joint)) throw glbInvalid('joints data: there is no bone ' + joint);
        // A glTF names a bone once for each vertex: what is given to it twice is added up.
        let slot = i;
        while (slot < c && (numbers[slot] !== joint || shares[slot] === 0)) slot++;
        numbers[slot] = joint;
        if (slot < c) {
          shares[slot]! += shares[c]!;
          shares[c] = 0;
        }
      }
      if (Math.abs(sum - 1) <= 1e-6) continue;
      if (Math.abs(sum - 1) > 0.005) scaled = true;
      if (sum > 0) for (let c = i; c < i + 4; c++) shares[c] = shares[c]! / sum;
      else {
        shares[i] = 1;
        if (exists(joints[i]!)) numbers[i] = joints[i]!;
      }
    }
    if (scaled)
      this.#lose(
        'skin',
        geometry.name,
        'The weights of ' +
          glbCalled('geometry', geometry.name, true) +
          ' do not add up to 1 at every vertex. They were scaled so that they do, as a .glb needs.'
      );
    const written = {
      JOINTS_0: this.out.accessor(numbers, 'VEC4', 'joints data', { target: GLB_VERTICES }),
      WEIGHTS_0: this.out.accessor(shares, 'VEC4', 'weights data', { target: GLB_VERTICES })
    };
    this.#influences.set(key, written);
    return written;
  }
  /** The morph targets of a geometry; without their normals when it is drawn with flat faces. */
  #morphs(geometry: Geometry3D, normals: boolean): GlbEntry3D[] {
    const key = this.#id(geometry) + ':' + normals;
    let targets = this.#targets.get(key);
    if (targets === undefined) {
      const add = (values: Float32Array | undefined): number | undefined =>
        values && this.out.accessor(values, 'VEC3', 'morph target data', { target: GLB_VERTICES, bounds: true });
      const { vertexCount } = geometry;
      targets = geometry.morphTargets.map(target => {
        // Positions may have been replaced by more or fewer after the targets were made for them.
        const made = (target.position ?? target.normal)?.length,
          fits = made === undefined || made === vertexCount * 3;
        if (!fits)
          this.#lose(
            'morph',
            target.name,
            glbCalled('morph target', target.name) +
              ' of ' +
              glbCalled('geometry', geometry.name, true) +
              ' was written so that it moves nothing: it was made for ' +
              made / 3 +
              ' vertices, and the geometry has ' +
              vertexCount +
              '.'
          );
        // Positions that do not move are written as zeros, which take no bytes: a target must move something, and some
        // readers take the vertices themselves for the steps of a target that names only normals.
        return {
          POSITION: (fits ? add(target.position) : undefined) ?? this.out.zeros(vertexCount, 'VEC3'),
          NORMAL: fits && normals ? add(target.normal) : undefined
        };
      });
      this.#targets.set(key, targets);
    }
    return targets;
  }
  /** The accessor of `count` corners from `start`, or of those of them that `piece` lists. */
  #index(geometry: Geometry3D, start: number, count: number, piece?: TangentPiece3D): number {
    const corners = piece?.corners,
      key = [this.#id(geometry), start, count, corners && piece?.key].join(':');
    let index = this.#indices.get(key);
    if (index !== undefined) return index;
    const data = geometry.index?.data,
      vertices = geometry.vertexCount,
      values = createIndexArray3D(vertices, corners?.length ?? count);
    for (let i = 0; i < values.length; i++) {
      const at = start + (corners ? corners[i]! : i),
        vertex = data ? data[at]! : at;
      // Positions may have been replaced by fewer after the index was checked.
      if (vertex >= vertices) throw glbInvalid('index out of range');
      values[i] = vertex;
    }
    index = this.out.accessor(values, 'SCALAR', 'index', { target: GLB_INDICES });
    this.#indices.set(key, index);
    return index;
  }
  /** Whether the tangents of a geometry can stand in a file. Without normals, which ask for flat faces, they mean nothing. */
  #keeps(geometry: Geometry3D, material: Material3D | null): boolean {
    return (
      !material?.flatShading &&
      this.#usable(geometry, 'normal') !== undefined &&
      this.#usable(geometry, 'tangent') !== undefined
    );
  }
  #attributes(
    geometry: Geometry3D,
    material: Material3D | null,
    bones: number,
    tangents: boolean
  ): Record<string, number> {
    const written: Record<string, number> = {},
      called = glbCalled('geometry', geometry.name, true),
      write = (name: string): void => {
        const attribute = this.#usable(geometry, name);
        if (attribute) written[ATTRIBUTES[name]![0]] = this.#vertex(name, attribute);
      };
    write('position');
    // A glTF without normals is drawn with flat faces, which is how it says that a material asks for them.
    if (!material?.flatShading) {
      write('normal');
      // Tangents say which way the green of a normal map points, so they are written for the material.
      if (tangents)
        written.TANGENT = this.#vertex(
          'tangent',
          geometry.getAttribute('tangent')!,
          material?.normalMap !== undefined && material.invertNormalMapY,
          geometry
        );
    }
    write('uv');
    write('uv1');
    // Sets of coordinates are numbered from 0 without a gap: before a second one alone stands a first that says nothing.
    if (written.TEXCOORD_1 !== undefined && written.TEXCOORD_0 === undefined) {
      const { vertexCount } = geometry;
      if (!this.#blanks.has(vertexCount)) this.#blanks.set(vertexCount, this.out.zeros(vertexCount, 'VEC2'));
      written.TEXCOORD_0 = this.#blanks.get(vertexCount)!;
    }
    if (material === null || material.vertexColors) write('color');
    else if (geometry.getAttribute('color') !== undefined)
      this.#lose(
        'attribute',
        geometry.name,
        'The vertex colours of ' +
          called +
          ' were left out: ' +
          glbCalled('material', material.name, true) +
          ' does not draw them (vertexColors), and every reader of a .glb would.'
      );
    if (bones > 0) Object.assign(written, this.#influence(geometry, bones));
    const others = [...geometry.attributes.keys()].filter(name => !Object.hasOwn(ATTRIBUTES, name));
    if (others.length > 0)
      this.#lose(
        'attribute',
        geometry.name,
        'Vertex data of ' + called + ' that no material of a .glb reads was left out: ' + glbListed(others) + '.'
      );
    return written;
  }
  /**
   * The mesh of a geometry as `mesh` draws it, or, without a mesh, with the plain material that shows its vertex
   * colours; `bones` counts the bones of the skin it is written with. Undefined when it cannot be written.
   */
  mesh(geometry: Geometry3D, mesh: Mesh3D | undefined, name: string, bones: number): number | undefined {
    const lose = (why: string): undefined => {
      this.#lose('mesh', name, glbCalled('mesh', name) + ' was left out: ' + why);
      return undefined;
    };
    if (geometry.topology !== 'triangles')
      return lose('it draws ' + (geometry.topology === 'points' ? 'points' : 'lines') + ', not triangles.');
    const position = geometry.getAttribute('position');
    if (position === undefined || position.itemSize !== 3 || position.count === 0)
      return lose('it has no vertices with three numbers for a position.');
    // Groups choose among a list of materials. A mesh with one material is drawn whole, whatever its groups say.
    const list = mesh === undefined ? [null] : Array.isArray(mesh.material) ? mesh.material : [mesh.material],
      grouped = geometry.groups.length > 0 && (mesh === undefined || Array.isArray(mesh.material)),
      ranges = grouped ? geometry.groups : [{ start: 0, count: Infinity, materialIndex: 0 }],
      primitives: GlbEntry3D[] = [];
    for (const range of ranges) {
      const material = list[range.materialIndex] ?? list[0],
        start = Math.max(0, Math.trunc(range.start)),
        count = Math.trunc(Math.min(range.count, glbCornerCount3D(geometry) - start) / 3) * 3;
      if (material === undefined) throw glbInvalid('material');
      if (!(count > 0)) continue;
      const kept = this.#keeps(geometry, material),
        // A file cannot say of one primitive that some of its triangles do without the tangents of the others, or that
        // the green of a normal map points two ways.
        pieces =
          material?.normalMap === undefined ? [undefined] : tangentPieces3D(geometry, start, count, kept, material.map);
      for (const piece of pieces) {
        const attributes = this.#attributes(geometry, material, bones, piece?.tangents ?? kept),
          turn = piece?.turn;
        if (turn?.red)
          this.#lose(
            'attribute',
            geometry.name,
            'The tangents of ' +
              glbCalled('geometry', geometry.name, true) +
              ' were left out, as its faces are flat. They kept the relief of a normal map as it was on a base map ' +
              'repeated by a negative number, which now turns it from left to right.'
          );
        primitives.push({
          attributes,
          indices: this.#index(geometry, start, count, piece),
          material: this.#materials.index(
            material,
            attributes.TEXCOORD_0 !== undefined && attributes.TEXCOORD_0 !== this.#blanks.get(geometry.vertexCount),
            attributes.TEXCOORD_1 !== undefined,
            // A file without tangents points the green of a normal map against growing v. The engine points it as the
            // material says, or as tangents do that the file leaves out.
            turn !== undefined && material?.invertNormalMapY === turn.green
          ),
          mode: 4,
          ...(geometry.morphTargets.length > 0
            ? { targets: this.#morphs(geometry, attributes.NORMAL !== undefined) }
            : {})
        });
      }
    }
    if (primitives.length === 0) return lose('it has no triangles.');
    const key = JSON.stringify([primitives, geometry.name]);
    let index = this.#meshes.get(key);
    if (index === undefined) {
      const names = geometry.morphTargets.map(target => target.name);
      index =
        this.out.meshes.push({
          name: geometry.name || undefined,
          primitives,
          ...(names.length > 0 ? { weights: this.#weights(geometry, mesh), extras: { targetNames: names } } : {})
        }) - 1;
      this.#meshes.set(key, index);
    }
    return index;
  }
  /** How far each morph target of a mesh is taken now. */
  #weights(geometry: Geometry3D, mesh: Mesh3D | undefined): number[] {
    return geometry.morphTargets.map((_, i) => {
      const weight = mesh?.morphWeights[i] ?? 0;
      if (!Number.isFinite(weight)) throw glbInvalid('morph weights');
      return weight;
    });
  }

  // ---- skins and instances -------------------------------------------------------
  /** Tells that a geometry with bones to follow is written without any. */
  boneless(geometry: Geometry3D, what: string, name: string): void {
    if (geometry.getAttribute('joints') !== undefined || geometry.getAttribute('weights') !== undefined)
      this.#lose(
        'skin',
        name,
        'The joints and weights of ' + glbCalled(what, name, true) + ' were left out: no skeleton moves it.'
      );
  }
  #skin(mesh: Mesh3D): number | undefined {
    const { skeleton, geometry } = mesh;
    if (skeleton === undefined) {
      this.boneless(geometry, 'mesh', mesh.name);
      return undefined;
    }
    const lose = (why: string): undefined => {
      this.#lose('skin', mesh.name, glbCalled('mesh', mesh.name) + ' was written without its skeleton: ' + why);
      return undefined;
    };
    if (mesh.isInstanced) return lose('a .glb has no instances of a mesh that bones move.');
    if (this.#usable(geometry, 'joints') === undefined || this.#usable(geometry, 'weights') === undefined)
      return lose('its vertices do not say which bones move them.');
    const joints = skeleton.bones.map(bone => this.#nodes.get(bone)),
      outside = joints.filter(joint => joint === undefined).length;
    if (joints.length === 0) return lose('the skeleton has no bones.');
    if (outside > 0)
      return lose(
        outside +
          ' of its ' +
          joints.length +
          ' bones are not in the model. Write the object that holds both the mesh and its bones.'
      );
    if (new Set(joints).size < joints.length) return lose('the skeleton names a bone twice.');
    const key = this.#id(skeleton) + ':' + mesh.bindMatrix.join();
    let index = this.#skins.get(key);
    if (index === undefined) {
      // A glTF has no bind matrix for the mesh; it goes into that of each bone.
      const matrices = new Float32Array(joints.length * 16);
      for (let at = 0; at < matrices.length; at += 16) {
        const matrix = matrices.subarray(at, at + 16);
        mat4Multiply(matrix, skeleton.inverseBindMatrices.subarray(at, at + 16), mesh.bindMatrix);
        matrix[3] = matrix[7] = matrix[11] = 0;
        matrix[15] = 1;
      }
      index =
        this.out.skins.push({
          joints,
          inverseBindMatrices: this.out.accessor(matrices, 'MAT4', 'inverse bind matrices')
        }) - 1;
      this.#skins.set(key, index);
    }
    return index;
  }
  /** Where each instance of a mesh stands, and its colour. */
  #instances(mesh: InstancedMesh3D, count: number): GlbEntry3D {
    const places = new Float32Array(count * 3),
      turns = new Float32Array(count * 4),
      sizes = new Float32Array(count * 3),
      whole = new Float32Array(16),
      back = new Float32Array(16);
    let skewed = 0;
    for (let i = 0; i < count; i++) {
      const matrix = mesh.instanceMatrices.subarray(i * 16, i * 16 + 16),
        place = places.subarray(i * 3, i * 3 + 3),
        turn = turns.subarray(i * 4, i * 4 + 4),
        size = sizes.subarray(i * 3, i * 3 + 3);
      const flat = upright(whole, matrix);
      mat4Decompose(whole, place, turn, size);
      if (flat >= 0) size[flat] = 0;
      // An instance shrunk to nothing, as a game hides one, has no turn.
      turn.set(unit(turn, 4, 4, [0, 0, 0, 1]));
      mat4Compose(back, place, turn, size);
      const reach = 1e-3 * Math.max(Math.abs(size[0]!), Math.abs(size[1]!), Math.abs(size[2]!));
      if (back.some((value, c) => c < 12 && Math.abs(value - matrix[c]!) > reach)) skewed++;
    }
    if (skewed > 0)
      this.#lose(
        'mesh',
        mesh.name,
        'Of the ' +
          count +
          ' instances of ' +
          glbCalled('mesh', mesh.name, true) +
          ', ' +
          skewed +
          ' are skewed. A .glb holds a place, a turn and a size for each, so they were written without the skew.'
      );
    const add = (values: Float32Array, type: 'VEC3' | 'VEC4'): number =>
        this.out.accessor(values, type, 'instance data'),
      colors = mesh.instanceColors?.subarray(0, count * mesh.instanceColorSize);
    this.out.use('EXT_mesh_gpu_instancing');
    return {
      attributes: {
        TRANSLATION: add(places, 'VEC3'),
        ROTATION: turns.some((value, i) => value !== (i % 4 === 3 ? 1 : 0)) ? add(turns, 'VEC4') : undefined,
        SCALE: sizes.some(value => value !== 1) ? add(sizes, 'VEC3') : undefined,
        _COLOR_0: colors && add(colors, VECTORS[mesh.instanceColorSize])
      }
    };
  }

  // ---- nodes ---------------------------------------------------------------------
  /** The children written under an object: of a group of levels only the nearest, for a glTF would show them all. */
  #children(object: Object3D): readonly Object3D[] {
    if (!(object instanceof Lod3D) || object.levels.length < 2) return object.children;
    const far = new Set(object.levels.slice(1).map(level => level.object));
    this.#lose(
      'node',
      object.name,
      glbCalled('group of levels', object.name) +
        ' was written with its nearest level only. A .glb would show the other ' +
        far.size +
        ' at once with it; write each as a file of its own.'
    );
    return object.children.filter(child => !far.has(child));
  }
  #number(object: Object3D): void {
    this.#nodes.set(object, this.#nodes.size);
    for (const child of this.#children(object)) this.#number(child);
  }
  #camera(camera: Camera3D): number | undefined {
    const { near, far, aspect, zoom } = camera,
      perspective = camera.projectionKind === 'perspective',
      // Half the height it sees: at a distance of one, or, without perspective, at any.
      half = (perspective ? Math.tan((camera.fov * Math.PI) / 360) : camera.orthographicHeight / 2) / zoom,
      lens = perspective
        ? { yfov: 2 * Math.atan(half), aspectRatio: aspect, znear: near, zfar: far }
        : { xmag: half * aspect, ymag: half, znear: near, zfar: far };
    if (
      camera.customProjection !== undefined ||
      !Object.values(lens).every(Number.isFinite) ||
      !(half > 0 && aspect > 0 && far > near && (perspective ? near > 0 && camera.fov < 180 : near >= 0))
    ) {
      this.#lose(
        'node',
        camera.name,
        'What ' +
          glbCalled('camera', camera.name, true) +
          ' sees was left out: ' +
          (camera.customProjection !== undefined
            ? 'it has a projection of its own.'
            : 'a .glb cannot hold its angle, height or range.')
      );
      return undefined;
    }
    return (
      this.out.cameras.push({
        name: camera.name || undefined,
        type: camera.projectionKind,
        [camera.projectionKind]: lens
      }) - 1
    );
  }
  #light(light: Light3D): number | undefined {
    const type = light.lightType;
    if (type === 'ambient' || type === 'hemisphere') {
      this.#lose(
        'node',
        light.name,
        glbCalled('light', light.name) +
          ' was left out: it shines from every side (' +
          type +
          '), as no light of a .glb.'
      );
      return undefined;
    }
    if (![...light.color, light.intensity, light.range, light.angle, light.penumbra].every(Number.isFinite))
      throw glbInvalid('light values');
    // A colour holds 0 to 1; what is brighter goes into the intensity. The inner cone must be inside the outer.
    const brightest = Math.max(1, ...light.color),
      outer = Math.min(Math.PI / 2, Math.max(1e-3, light.angle)),
      inner = outer * Math.min(0.9999, Math.max(0, 1 - light.penumbra));
    this.out.use('KHR_lights_punctual');
    return (
      this.out.lights.push({
        name: light.name || undefined,
        type,
        color: Array.from(light.color, value => Math.max(0, value) / brightest),
        intensity: Math.max(0, light.intensity) * brightest,
        range: type !== 'directional' && light.range > 0 ? light.range : undefined,
        spot: type === 'spot' ? { innerConeAngle: inner, outerConeAngle: outer } : undefined
      }) - 1
    );
  }
  /** Writes what a mesh node draws into its entry. */
  #drawn(object: Mesh3D, entry: GlbEntry3D, extensions: Record<string, GlbEntry3D>): void {
    const called = glbCalled('mesh', object.name),
      effect = EFFECTS.find(([type]) => object instanceof type);
    if (effect !== undefined) {
      this.#lose(
        'mesh',
        object.name,
        called + ' was left out: it is ' + effect[1] + ', which the engine makes anew for every picture.'
      );
      return;
    }
    if (object instanceof MassInstances3D) {
      this.#lose(
        'mesh',
        object.name,
        called + ' was left out: a .glb has no instances that change their level of detail with the distance.'
      );
      return;
    }
    if (object instanceof BatchedMesh3D) object.flush();
    const instances = object instanceof InstancedMesh3D ? activeInstances3D(object) : 1;
    if (instances === 0) {
      this.#lose('mesh', object.name, called + ' was left out: it has no instances.');
      return;
    }
    const geometry = object.geometry,
      skin = this.#skin(object),
      mesh = this.mesh(geometry, object, object.name, skin === undefined ? 0 : object.skeleton!.bones.length);
    if (mesh === undefined) return;
    entry.mesh = mesh;
    entry.skin = skin;
    if (geometry.morphTargets.length > 0) {
      const weights = this.#weights(geometry, object);
      if (String(weights) !== String(this.out.meshes[mesh]!.weights)) entry.weights = weights;
    }
    if (object instanceof InstancedMesh3D) extensions.EXT_mesh_gpu_instancing = this.#instances(object, instances);
  }
  #node(object: Object3D): GlbEntry3D {
    const entry: GlbEntry3D = { name: object.name || undefined },
      extensions: Record<string, GlbEntry3D> = {},
      turn = unit(object.quaternion, 4, 4, [0, 0, 0, 1]);
    if (![...object.position, ...turn, ...object.scale].every(Number.isFinite))
      throw glbInvalid('place of ' + glbCalled('node', object.name, true));
    if (object.position.some(value => value !== 0)) entry.translation = Array.from(object.position);
    if (turn.some((value, i) => value !== (i === 3 ? 1 : 0))) entry.rotation = Array.from(turn);
    if (object.scale.some(value => value !== 1)) entry.scale = Array.from(object.scale);
    if (object instanceof Mesh3D) this.#drawn(object, entry, extensions);
    else if (object instanceof Camera3D) entry.camera = this.#camera(object);
    else if (object instanceof Light3D) {
      const light = this.#light(object);
      if (light !== undefined) extensions.KHR_lights_punctual = { light };
    } else if (object instanceof Scene3D) this.#surroundings(object);
    if (Object.keys(extensions).length > 0) entry.extensions = extensions;
    const children = this.#children(object).map(child => this.#nodes.get(child)!);
    if (children.length > 0) entry.children = children;
    this.#note(object);
    return entry;
  }
  #surroundings(scene: Scene3D): void {
    const left: string[] = [];
    if (scene.background !== undefined) left.push('its background');
    if (scene.environment !== undefined) left.push('its environment light');
    if (scene.fog !== undefined) left.push('its fog');
    if (scene.overrideMaterial !== undefined) left.push('the one material that stands for all');
    if (scene.clippingPlanes.length > 0) left.push('its clipping planes');
    if (left.length > 0)
      this.#lose(
        'node',
        scene.name,
        glbCalled('scene', scene.name) + ' was written without ' + glbListed(left) + ', which a .glb has no field for.'
      );
  }
  /** Counts what a node is told that only the engine understands. */
  #note(object: Object3D): void {
    const mesh = object instanceof Mesh3D,
      count = (when: boolean, what: string): void => {
        if (when) this.#settings.set(what, (this.#settings.get(what) ?? 0) + 1);
      };
    if (!object.visible) this.#hidden.push(object.name === '' ? 'one without a name' : '"' + object.name + '"');
    count(mesh && !object.castShadow, 'casting no shadow');
    count(mesh && !object.receiveShadow, 'taking no shadow');
    count(object instanceof Light3D && object.castShadow, 'shadows of a light');
    count(object.renderOrder !== 0, 'drawing order');
    count(object.layers !== 1, 'layers');
    count(object.cullDistance !== Infinity, 'the distance it is drawn to');
    count(mesh && !object.pickable, 'not being picked');
    count(
      mesh && object.maxMorphInfluences !== DEFAULT_MORPH_INFLUENCES_3D,
      'how many morph targets are blended at once'
    );
    count(Object.keys(object.userData).length > 0, 'userData');
  }
  /** Writes an object and everything under it as the one scene of the file. */
  tree(root: Object3D): void {
    this.#number(root);
    for (const object of this.#nodes.keys()) this.out.nodes.push(this.#node(object));
    if (this.#hidden.length > 0) {
      const shown = this.#hidden.slice(0, 8),
        more = this.#hidden.length - shown.length;
      if (more > 0) shown.push(more + ' more');
      this.#lose(
        'node',
        '',
        'Nodes that are hidden in the engine show in a .glb, which has no hidden nodes: ' + glbListed(shown) + '.'
      );
    }
    if (this.#settings.size > 0)
      this.#lose(
        'node',
        '',
        'Settings of nodes that only the engine has were left out: ' +
          glbListed([...this.#settings].map(([what, nodes]) => what + ' (' + nodes + ')')) +
          '.'
      );
  }

  // ---- clips ---------------------------------------------------------------------
  /** The accessor of keys or times, one for all tracks that have the same. */
  #data(values: Float32Array, type: 'SCALAR' | 'VEC3' | 'VEC4', bounds: boolean): number {
    const sum = crc32Of3D(new Uint8Array(values.buffer, values.byteOffset, values.byteLength)),
      key = type + ':' + bounds + ':' + values.length + ':' + sum;
    let same = this.#keys.get(key);
    if (same === undefined) this.#keys.set(key, (same = []));
    const found = same.find(entry => entry.values.every((value, i) => value === values[i]));
    if (found !== undefined) return found.index;
    const index = this.out.accessor(values, type, 'animation data', { bounds });
    same.push({ values, index });
    return index;
  }
  /** The keys of a track of morph weights, with as many numbers for each as its mesh has targets. */
  #morphKeys(track: AnimationTrack3D, mesh: Mesh3D): Float32Array {
    const count = mesh.geometry.morphTargets.length,
      { size, values } = track;
    if (size === count) return values;
    const parts = values.length / size,
      cubic = track.interpolation === 'cubic',
      out = new Float32Array(parts * count);
    for (let part = 0; part < parts; part++)
      for (let i = 0; i < count; i++)
        // A target the track does not name stays where it is; the tangents of a curve that stays are zero.
        out[part * count + i] =
          i < size ? values[part * size + i]! : !cubic || part % 3 === 1 ? (mesh.morphWeights[i] ?? 0) : 0;
    return out;
  }
  clips(root: Object3D | undefined, clips: readonly AnimationClip3D[]): void {
    // A mixer takes the first node of a name, in the order traverse() meets them.
    const byName = new Map<string, Object3D>();
    root?.traverse(object => {
      if (!byName.has(object.name)) byName.set(object.name, object);
    });
    for (const clip of clips) this.#clip(clip, byName);
  }
  #clip(clip: AnimationClip3D, byName: ReadonlyMap<string, Object3D>): void {
    const called = glbCalled('clip', clip.name),
      lose = (message: string): void => this.#lose('animation', clip.name, called + ' ' + message),
      channels: Channel[] = [],
      taken = new Set<string>(),
      missing = new Set<string>();
    for (const track of clip.tracks) {
      const object = byName.get(track.targetName),
        node = object && this.#nodes.get(object);
      if (object === undefined || node === undefined) {
        missing.add(track.targetName);
        continue;
      }
      const what = 'the ' + PATHS[track.path] + ' of "' + track.targetName + '"',
        key = node + ':' + track.path;
      if (taken.has(key)) {
        lose('moves ' + what + ' with more than one track. Only the first was written.');
        continue;
      }
      const { times, path } = track;
      let { values, interpolation } = track;
      if (path === 'weights') {
        const targets = object instanceof Mesh3D ? object.geometry.morphTargets.length : 0;
        if (targets === 0 || this.out.nodes[node]!.mesh === undefined) {
          lose('was written without ' + what + ', which has no morph targets in the file.');
          continue;
        }
        if (track.size > targets)
          lose('moves ' + track.size + ' morph targets of "' + track.targetName + '", which has ' + targets + '.');
        values = this.#morphKeys(track, object as Mesh3D);
      } else if (path === 'quaternion' && interpolation === 'cubic') {
        const [curve, even] = unitCurve(values);
        values = curve;
        if (!even)
          lose(
            'turns "' +
              track.targetName +
              '" by rotations of different lengths. A .glb holds them one long, so between its keys it turns a little ' +
              'differently.'
          );
      } else if (path === 'quaternion') values = unit(values, 4, 4, [0, 0, 0, 1]);
      if (interpolation === 'cubic' && times.length === 1) {
        // A curve needs two keys. One key is one value, whatever its tangents.
        const size = values.length / 3;
        values = values.slice(size, size * 2);
        interpolation = 'linear';
      }
      taken.add(key);
      channels.push({ node, path, interpolation, times, values });
    }
    if (missing.size > 0) {
      const names = [...missing].slice(0, 8).map(name => '"' + name + '"');
      if (missing.size > names.length) names.push(missing.size - names.length + ' more');
      lose(
        (channels.length > 0 ? 'was written without its tracks for ' : 'was left out: it moves ') +
          glbListed(names) +
          ', and the file has no node of ' +
          (missing.size > 1 ? 'those names.' : 'that name.')
      );
    } else if (clip.tracks.length === 0) lose('was left out: it has no tracks.');
    if (channels.length === 0) return;
    this.#fit(clip, channels, lose);
    this.out.animations.push({
      name: clip.name || undefined,
      samplers: channels.map(({ path, interpolation, times, values }) => ({
        input: this.#data(times, 'SCALAR', true),
        interpolation: INTERPOLATIONS[interpolation],
        output: this.#data(values, path === 'weights' ? 'SCALAR' : path === 'quaternion' ? 'VEC4' : 'VEC3', false)
      })),
      channels: channels.map(({ node, path }, sampler) => ({ sampler, target: { node, path: PATHS[path] } }))
    });
  }
  /** A glTF's clip is as long as its keys: one that holds its last pose for a while gets a key at its end. */
  #fit(clip: AnimationClip3D, channels: readonly Channel[], lose: (message: string) => void): void {
    const last = channels.reduce((most, { times }) => Math.max(most, times[times.length - 1]!), 0),
      end = Math.fround(clip.duration);
    if (end < last) {
      lose('ends after ' + clip.duration + ' s, before its last key. In a .glb it plays all its keys, ' + last + ' s.');
      return;
    }
    if (end === last) return;
    const channel = channels.reduce((least, other) => (other.times.length < least.times.length ? other : least)),
      { times, values } = channel,
      cubic = channel.interpolation === 'cubic',
      stride = values.length / times.length,
      size = cubic ? stride / 3 : stride,
      middle = cubic ? size : 0,
      held = new Float32Array(values.length + stride);
    held.set(values);
    // On a curve the tangents at both ends of the added stretch are zero, so that the value stays through it.
    if (cubic) held.fill(0, values.length - size, values.length);
    held.copyWithin(values.length + middle, values.length - stride + middle, values.length - stride + middle + size);
    channel.values = held;
    channel.times = new Float32Array(times.length + 1);
    channel.times.set(times);
    channel.times[times.length] = end;
  }
}

/**
 * The model as the bytes of a .glb file: a geometry alone (with a plain material that shows its vertex colours), or an
 * object and everything under it, with its textures, skins and morph targets, and the clips in `animations`. The file
 * looks as the engine draws the model now; `onLoss` hears of what a .glb cannot hold.
 */
export function exportGlb3D(source: Geometry3D | Object3D, options: GlbExportOptions3D = {}): Uint8Array {
  if (!(source instanceof Geometry3D) && !(source instanceof Object3D)) throw glbInvalid('source');
  if (options === null || typeof options !== 'object') throw glbInvalid('options');
  const { name, animations = [], image, onLoss } = options;
  if (name !== undefined && typeof name !== 'string') throw glbInvalid('name');
  if (!Array.isArray(animations) || !animations.every(clip => clip instanceof AnimationClip3D))
    throw glbInvalid('animations');
  if (image !== undefined && typeof image !== 'function') throw glbInvalid('image');
  if (onLoss !== undefined && typeof onLoss !== 'function') throw glbInvalid('onLoss');
  const model = new GlbExporter3D(options),
    nodes = model.out.nodes;
  if (source instanceof Geometry3D) {
    const mesh = model.mesh(source, undefined, source.name, 0);
    if (mesh === undefined) throw glbInvalid('geometry');
    model.boneless(source, 'geometry', source.name);
    nodes.push({ name: name ?? 'model', mesh });
    model.clips(undefined, animations);
  } else {
    model.tree(source);
    nodes[0]!.name = name ?? (source.name || 'model');
    model.clips(source, animations);
  }
  return model.out.finish();
}
