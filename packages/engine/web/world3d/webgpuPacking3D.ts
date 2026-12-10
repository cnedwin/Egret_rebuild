// SPDX-License-Identifier: Apache-2.0
// CPU packing for WebGPU World3D vertex buffers and the object morph block.
import type { Attribute3D, Geometry3D, MorphTarget3D } from '../../rendering/world3d/Geometry3D.js';
import type { Mesh3D } from '../../rendering/world3d/Mesh3D.js';
import { SkinnedInstancedMesh3D } from '../../rendering/world3d/AnimationTexture3D.js';
import { MAX_MORPH_INFLUENCES_WGSL_3D } from './wgsl3D.js';
import type { ShaderFeatures3D } from './wgsl3D.js';

// ---- vertex streams ----------------------------------------------------------------------------------------------
// Reserve positions, skin and instances first. The remaining slots of at most four buffers separate frequently
// changed attributes. All passes keep the same shader locations, even on a device that needs one packed surface.

/** One attribute in the records of an interleaved stream. */
export interface StreamSlot3D {
  /** The geometry attribute it holds. */
  readonly name: string;
  readonly location: number;
  /** Where it starts in a record, in 4-byte words. */
  readonly offset: number;
  readonly components: 2 | 3 | 4;
  /** Unsigned integers rather than floats. */
  readonly integer: boolean;
}
/** The records of an interleaved vertex stream: its slots, the 4-byte words of a record, and a key naming both. */
export interface StreamLayout3D {
  readonly slots: readonly StreamSlot3D[];
  readonly words: number;
  readonly key: string;
}
/** The records of an instance stream: a matrix, then the color and the baked animation when the mesh has them. */
export interface InstanceLayout3D {
  /** 4-byte words of a record. */
  readonly words: number;
  /** Where the color starts, in words, and its components; it takes four words either way. */
  readonly color: { readonly offset: number; readonly components: 3 | 4 } | undefined;
  /** Where the twelve words of baked animation start. */
  readonly animation: number | undefined;
  readonly key: string;
}
/** The buffers a draw binds, in slot order. */
export type VertexStream3D = 'position' | number | 'skin' | 'instance';
/** What a pipeline reads: its buffers in slot order, their layouts, its attribute count and a key naming all of it. */
export interface VertexInputs3D {
  readonly streams: readonly VertexStream3D[];
  readonly buffers: GPUVertexBufferLayout[];
  readonly attributes: number;
  /** Each buffer and the attributes it gives, as "surface (normal, uv)". */
  readonly description: string;
  readonly key: string;
}

/** The surface attributes in record order, with their shader locations and components. */
const SURFACE_SLOTS = [
  ['normal', 1, 3],
  ['uv', 2, 2],
  ['tangent', 3, 4],
  ['color', 4, 4],
  ['uv1', 7, 2]
] as const;
const FLOAT_FORMATS = { 2: 'float32x2', 3: 'float32x3', 4: 'float32x4' } as const;

function streamLayout(slots: readonly StreamSlot3D[], words: number): StreamLayout3D {
  return {
    slots,
    words,
    key: slots.map(slot => slot.name + slot.components + '@' + slot.offset).join(',') + '/' + words
  };
}
/** A changed dynamic hint can regroup a surface even when the geometry still has the same attributes. */
export function surfaceHints3D(geometry: Geometry3D): number {
  let mask = 0;
  for (const [name, location] of SURFACE_SLOTS) if (geometry.getAttribute(name)?.dynamic) mask |= 1 << location;
  return mask;
}

/** Prefer dynamic slots, then color and normal. The last available stream always holds everything left. */
export function surfaceLayouts3D(geometry: Geometry3D, available: number, hints: number): StreamLayout3D[] {
  const remaining = SURFACE_SLOTS.filter(([name]) => geometry.getAttribute(name));
  const layouts: StreamLayout3D[] = [];
  const group = (items: typeof remaining): void => {
    const slots: StreamSlot3D[] = [];
    let words = 0;
    for (const [name, location, size] of items) {
      const components = name === 'color' && geometry.getAttribute(name)!.itemSize === 3 ? 3 : size;
      slots.push({ name, location, offset: words, components, integer: false });
      words += components;
    }
    layouts.push(streamLayout(slots, words));
  };
  while (remaining.length > 1 && layouts.length + 1 < available) {
    let selected = remaining.findIndex(([, location]) => (hints & (1 << location)) !== 0);
    if (selected < 0) selected = remaining.findIndex(([name]) => name === 'color');
    if (selected < 0) selected = remaining.findIndex(([name]) => name === 'normal');
    if (selected < 0) break;
    group(remaining.splice(selected, 1));
  }
  if (remaining.length) group(remaining);
  return layouts;
}
const SKIN_LAYOUT = streamLayout(
  [
    { name: 'joints', location: 5, offset: 0, components: 4, integer: true },
    { name: 'weights', location: 6, offset: 4, components: 4, integer: false }
  ],
  8
);
/** The skin stream of a geometry with both joints and weights, or undefined. */
export function skinLayout3D(geometry: Geometry3D): StreamLayout3D | undefined {
  return geometry.getAttribute('joints') && geometry.getAttribute('weights') ? SKIN_LAYOUT : undefined;
}
const INSTANCE_LAYOUTS = new Map<string, InstanceLayout3D>();
for (const colorSize of [0, 3, 4] as const)
  for (const animated of [false, true]) {
    const key = colorSize + (animated ? 'a' : '');
    const color = colorSize === 0 ? undefined : { offset: 16, components: colorSize };
    INSTANCE_LAYOUTS.set(key, {
      words: 16 + (color ? 4 : 0) + (animated ? 12 : 0),
      color,
      animation: animated ? 16 + (color ? 4 : 0) : undefined,
      key
    });
  }
/** The instance stream of a mesh whose instances have `colorSize` color components (0 for none) and maybe baked animation. */
export function instanceLayout3D(colorSize: 0 | 3 | 4, animated: boolean): InstanceLayout3D {
  return INSTANCE_LAYOUTS.get(colorSize + (animated ? 'a' : ''))!;
}

/**
 * The vertex buffers a pipeline with these features reads from streams of these layouts: the positions, then the
 * surface streams whose slots the features read, the skin stream for skinning and baked instances, and
 * the instance stream for instancing. Each buffer lists only the attributes the features read, at their place in the
 * record.
 */
export function vertexInputs3D(
  features: ShaderFeatures3D,
  surfaces: readonly StreamLayout3D[],
  skin: StreamLayout3D | undefined,
  instance: InstanceLayout3D | undefined
): VertexInputs3D {
  const streams: VertexStream3D[] = ['position'],
    buffers: GPUVertexBufferLayout[] = [
      { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }
    ],
    described = ['position (position)'];
  let attributes = 1;
  const read: Readonly<Record<string, boolean>> = {
    normal: features.normal,
    uv: features.uv,
    tangent: features.tangent,
    color: features.vertexColor,
    uv1: features.uv1
  };
  for (let i = 0; i < surfaces.length; i++) {
    const surface = surfaces[i]!;
    const surfaceSlots = surface.slots.filter(slot => read[slot.name] === true);
    if (!surfaceSlots.length) continue;
    streams.push(i);
    buffers.push({
      arrayStride: surface.words * 4,
      attributes: surfaceSlots.map(slot => ({
        shaderLocation: slot.location,
        offset: slot.offset * 4,
        format: FLOAT_FORMATS[slot.components]
      }))
    });
    attributes += surfaceSlots.length;
    described.push('surface (' + surfaceSlots.map(slot => slot.name).join(', ') + ')');
  }
  if (skin && (features.skinning || features.skinInstancing === true)) {
    streams.push('skin');
    buffers.push({
      arrayStride: skin.words * 4,
      attributes: skin.slots.map(slot => ({
        shaderLocation: slot.location,
        offset: slot.offset * 4,
        format: slot.integer ? 'uint32x4' : FLOAT_FORMATS[slot.components]
      }))
    });
    attributes += skin.slots.length;
    described.push('skin (' + skin.slots.map(slot => slot.name).join(', ') + ')');
  }
  if (instance && features.instancing) {
    const given: GPUVertexAttribute[] = [0, 1, 2, 3].map(column => ({
        shaderLocation: 8 + column,
        offset: column * 16,
        format: 'float32x4'
      })),
      names = ['matrix'];
    if (features.instanceColor && instance.color) {
      given.push({
        shaderLocation: 12,
        offset: instance.color.offset * 4,
        format: FLOAT_FORMATS[instance.color.components]
      });
      names.push('color');
    }
    if (features.skinInstancing === true && instance.animation !== undefined) {
      for (let part = 0; part < 3; part++)
        given.push({ shaderLocation: 13 + part, offset: (instance.animation + part * 4) * 4, format: 'float32x4' });
      names.push('animation');
    }
    streams.push('instance');
    buffers.push({ arrayStride: instance.words * 4, stepMode: 'instance', attributes: given });
    attributes += given.length;
    described.push('instance (' + names.join(', ') + ')');
  }
  const key = buffers
    .map(
      buffer =>
        buffer.arrayStride +
        (buffer.stepMode === 'instance' ? 'i' : '') +
        ':' +
        [...buffer.attributes].map(a => a.shaderLocation + '@' + a.offset + a.format).join(',')
    )
    .join('|');
  return { streams, buffers, attributes, description: described.join(', '), key };
}

/**
 * Copy `size` 4-byte words an item of `source`, `count` items, to word `offset` of records of `words` words. Floats
 * are copied as their bits, so this one loop serves every stream and its element accesses stay of one kind.
 */
function copyWords(
  target: Uint32Array,
  words: number,
  offset: number,
  source: Uint32Array,
  size: number,
  count: number
): void {
  let record = offset,
    read = 0;
  if (size === 2)
    for (let i = 0; i < count; i++, record += words, read += 2) {
      target[record] = source[read]!;
      target[record + 1] = source[read + 1]!;
    }
  else if (size === 3)
    for (let i = 0; i < count; i++, record += words, read += 3) {
      target[record] = source[read]!;
      target[record + 1] = source[read + 1]!;
      target[record + 2] = source[read + 2]!;
    }
  else if (size === 4)
    for (let i = 0; i < count; i++, record += words, read += 4) {
      target[record] = source[read]!;
      target[record + 1] = source[read + 1]!;
      target[record + 2] = source[read + 2]!;
      target[record + 3] = source[read + 3]!;
    }
  else
    for (let i = 0; i < count; i++, record += words, read += size)
      for (let c = 0; c < size; c++) target[record + c] = source[read + c]!;
}
const wordsOf = (data: Float32Array | Uint32Array): Uint32Array =>
  data instanceof Uint32Array ? data : new Uint32Array(data.buffer, data.byteOffset, data.length);

/**
 * Write `attribute` into its slot of `vertexCount` records of `words` 4-byte words, as floats or, for an integer slot,
 * unsigned integers. Integer data in a float slot is mapped as convertVertexAttribute3D maps it. Components the
 * attribute lacks, and records past its last vertex, read as WebGL2 reads a missing component: 0, and 1 for the fourth.
 */
export function packStreamSlot3D(
  floats: Float32Array,
  integers: Uint32Array,
  words: number,
  slot: StreamSlot3D,
  attribute: Attribute3D,
  vertexCount: number
): void {
  const data = attribute.data,
    size = attribute.itemSize,
    components = slot.components,
    target = slot.integer ? integers : floats;
  const count = Math.min(vertexCount, Math.floor(data.length / size)),
    copied = Math.min(size, components);
  if (copied === size && (slot.integer ? data instanceof Uint32Array : data instanceof Float32Array))
    // The common case: whole items of the slot's own type, copied as they are.
    copyWords(integers, words, slot.offset, wordsOf(data as Float32Array | Uint32Array), size, count);
  else {
    const max =
      slot.integer || !attribute.normalized || data instanceof Float32Array
        ? 0
        : data instanceof Int8Array
          ? 127
          : data instanceof Int16Array
            ? 32767
            : data instanceof Uint8Array
              ? 255
              : data instanceof Uint16Array
                ? 65535
                : 4294967295;
    const signed = data instanceof Int8Array || data instanceof Int16Array;
    for (let v = 0, record = slot.offset, source = 0; v < count; v++, record += words, source += size)
      for (let c = 0; c < copied; c++)
        target[record + c] =
          max === 0 ? data[source + c]! : signed ? Math.max(data[source + c]! / max, -1) : data[source + c]! / max;
  }
  if (copied < components)
    for (let v = 0, at = slot.offset; v < count; v++, at += words)
      for (let c = copied; c < components; c++) target[at + c] = c === 3 ? 1 : 0;
  for (let v = count, at = slot.offset + count * words; v < vertexCount; v++, at += words)
    for (let c = 0; c < components; c++) target[at + c] = c === 3 ? 1 : 0;
}

/**
 * Copy `width` floats an instance of `source`, for instances `from` to `to`, to word `offset` of the records, whose
 * words `records` views, of `words` words each.
 */
export function packInstanceStream3D(
  records: Uint32Array,
  words: number,
  offset: number,
  source: Float32Array,
  width: number,
  from: number,
  to: number
): void {
  if (to <= from) return;
  copyWords(
    records,
    words,
    from * words + offset,
    new Uint32Array(source.buffer, source.byteOffset + from * width * 4, (to - from) * width),
    width,
    to - from
  );
}

export function convertVertexAttribute3D(name: string, attribute: Attribute3D): Float32Array | Uint32Array {
  const data = attribute.data;
  // Joint indices stay integers; everything else is uploaded as 32-bit floats,
  // which sidesteps the vertex formats WebGPU does not offer.
  if (name === 'joints') return data instanceof Uint32Array ? data : Uint32Array.from(data);
  if (data instanceof Float32Array) return data;
  const out = new Float32Array(data.length);
  if (!attribute.normalized) {
    out.set(data);
    return out;
  }
  const signed = data instanceof Int8Array || data instanceof Int16Array,
    max = signed
      ? data instanceof Int8Array
        ? 127
        : 32767
      : data instanceof Uint8Array
        ? 255
        : data instanceof Uint16Array
          ? 65535
          : 4294967295;
  for (let i = 0; i < data.length; i++) out[i] = signed ? Math.max(data[i]! / max, -1) : data[i]! / max;
  return out;
}

export function packMorphStorage3D(
  targets: readonly MorphTarget3D[],
  channels: number,
  vertexCount: number
): Float32Array {
  const data = new Float32Array(targets.length * channels * vertexCount * 4);
  targets.forEach((target, t) => {
    [target.position, target.normal].slice(0, channels).forEach((source, k) => {
      if (!source) return;
      const base = (t * channels + k) * vertexCount * 4;
      for (let v = 0; v < vertexCount; v++) {
        data[base + v * 4] = source[v * 3]!;
        data[base + v * 4 + 1] = source[v * 3 + 1]!;
        data[base + v * 4 + 2] = source[v * 3 + 2]!;
      }
    });
  });
  return data;
}

export function packWireIndices3D(geometry: Geometry3D): Uint32Array {
  const source = geometry.index?.data,
    triangles = Math.floor(geometry.drawCount / 3),
    lines = new Uint32Array(triangles * 6);
  for (let t = 0; t < triangles; t++) {
    const a = source ? source[t * 3]! : t * 3,
      b = source ? source[t * 3 + 1]! : t * 3 + 1,
      c = source ? source[t * 3 + 2]! : t * 3 + 2;
    lines.set([a, b, b, c, c, a], t * 6);
  }
  return lines;
}

/** The renderer calls this only when its geometry has a morph storage buffer. */
export function writeObjectMorph3D(
  mesh: Mesh3D,
  gpu: { readonly morph: { readonly vertexCount: number; readonly channels: number } | undefined },
  floats: Float32Array,
  ints: Int32Array,
  o: number
): void {
  // Keep the strongest influences; the shader blends at most a fixed number.
  const weights = mesh.morphWeights,
    indices = o + 48,
    values = o + 56;
  let count = 0;
  for (let i = 0; i < weights.length; i++) {
    const weight = weights[i]!;
    if (weight === 0) continue;
    if (count < MAX_MORPH_INFLUENCES_WGSL_3D) {
      ints[indices + count] = i;
      floats[values + count] = weight;
      count++;
      continue;
    }
    let weakest = 0;
    for (let k = 1; k < count; k++)
      if (Math.abs(floats[values + k]!) < Math.abs(floats[values + weakest]!)) weakest = k;
    if (Math.abs(weight) > Math.abs(floats[values + weakest]!)) {
      ints[indices + weakest] = i;
      floats[values + weakest] = weight;
    }
  }
  // Baked instances take their morph weights from the table; the shader only needs to know how many targets to read.
  if (mesh instanceof SkinnedInstancedMesh3D && !mesh.skeleton)
    count = Math.min(MAX_MORPH_INFLUENCES_WGSL_3D, mesh.animations.morphCount, mesh.geometry.morphTargets.length);
  ints[o + 44] = gpu.morph!.vertexCount;
  ints[o + 45] = gpu.morph!.channels;
  ints[o + 46] = count;
  ints[o + 47] = 0;
}
