// First-party Apache-2.0 implementation. Native admission follows the existing
// first-party ImageData2D pattern; shared-profile geometry policy is independently authored.
import {
  admitSharedGeometrySlab2D,
  copyPayload,
  createSharedGeometrySlabStore2D,
  defineGeometryCapability2D,
  elementLength,
  floatBrand,
  indexBrand,
  materializeFrozenRange2D,
  readGeometryField,
  requireGeometryCapacity,
  requireGeometryDescriptor,
  triangleListShape
} from './geometryAdmission2D.js';

declare const sharedGeometry2DBrand: unique symbol;

/** A float array of a shared geometry, in single or double precision. */
export type SharedFloatArray2D = Float32Array<ArrayBuffer> | Float64Array<ArrayBuffer>;
/** An index array of a shared geometry, in 16 or 32 bits. */
export type SharedIndexArray2D = Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>;
/** The positions, texture coordinates, light and dark colors and triangle indices of a mesh to share with a renderer. */
export interface SharedGeometryInput2D {
  readonly positions: SharedFloatArray2D;
  readonly uvs: SharedFloatArray2D;
  readonly lightColors: SharedFloatArray2D;
  readonly darkColors: SharedFloatArray2D;
  readonly indices: SharedIndexArray2D;
}
/** Immutable CPU geometry identity; the brand grants no asset or GPU authority. */
export interface SharedGeometry2D {
  readonly [sharedGeometry2DBrand]: true;
  readonly vertexCount: number;
  readonly indexCount: number;
  readonly triangleCount: number;
  readonly logicalByteLength: number;
  readonly positions: readonly number[];
  readonly uvs: readonly number[];
  readonly lightColors: readonly number[];
  readonly darkColors: readonly number[];
  readonly indices: readonly number[];
}

const freeze = Object.freeze;
const RangeFault = RangeError;
const slabs = createSharedGeometrySlabStore2D();
const copyCapability = Symbol.for('egret.contracts.sharedGeometry2D.copy');
const subject = 'Shared geometry';

/** Copies and checks a mesh into a shared geometry that renderers can draw; malformed arrays are refused. */
export function createSharedGeometry2D(input: SharedGeometryInput2D): SharedGeometry2D {
  requireGeometryDescriptor(input, subject);
  // G1: finish all successful ordered reads before examining any field.
  // Local staging makes descriptor reentry independent of this invocation.
  const positionsInput = readGeometryField(input, 'positions', subject);
  const uvsInput = readGeometryField(input, 'uvs', subject);
  const lightColorsInput = readGeometryField(input, 'lightColors', subject);
  const darkColorsInput = readGeometryField(input, 'darkColors', subject);
  const indicesInput = readGeometryField(input, 'indices', subject);
  // G2 must finish for every field before G3 touches the first backing.
  const positionsTag = floatBrand(positionsInput, subject);
  const uvsTag = floatBrand(uvsInput, subject);
  const lightColorsTag = floatBrand(lightColorsInput, subject);
  const darkColorsTag = floatBrand(darkColorsInput, subject);
  const indicesTag = indexBrand(indicesInput, subject);
  const positionsLength = elementLength(positionsInput, positionsTag, subject);
  const uvsLength = elementLength(uvsInput, uvsTag, subject);
  const lightColorsLength = elementLength(lightColorsInput, lightColorsTag, subject);
  const darkColorsLength = elementLength(darkColorsInput, darkColorsTag, subject);
  const indicesLength = elementLength(indicesInput, indicesTag, subject);
  const vertexCount = positionsLength / 2;
  const indexCount = indicesLength;
  // G4: shape outranks capacity; both precede copies and canonical arrays.
  if (
    !triangleListShape(vertexCount, indexCount) ||
    uvsLength !== positionsLength ||
    lightColorsLength !== 4 * vertexCount ||
    darkColorsLength !== 3 * vertexCount
  ) {
    throw new RangeFault('Shared geometry array shape is invalid');
  }
  const logicalByteLength = 88 * vertexCount + 4 * indexCount;
  requireGeometryCapacity(vertexCount, indexCount, logicalByteLength, subject);
  // G5 capacity above precedes all allocations below. G6 completes all five
  // native copies before G7 examines any copied component.
  const positionsCopy = copyPayload(positionsInput, positionsTag, positionsLength);
  const uvsCopy = copyPayload(uvsInput, uvsTag, uvsLength);
  const lightColorsCopy = copyPayload(lightColorsInput, lightColorsTag, lightColorsLength);
  const darkColorsCopy = copyPayload(darkColorsInput, darkColorsTag, darkColorsLength);
  const indicesCopy = copyPayload(indicesInput, indicesTag, indicesLength);
  // Store validated f32-roundtrip components in nursery-allocated typed arrays; materialize frozen JS Arrays lazily.
  const slab = admitSharedGeometrySlab2D(
    positionsCopy,
    positionsTag,
    uvsCopy,
    uvsTag,
    lightColorsCopy,
    lightColorsTag,
    darkColorsCopy,
    darkColorsTag,
    indicesCopy,
    indicesTag,
    vertexCount,
    indexCount,
    subject
  );
  let positions: readonly number[] | undefined;
  let uvs: readonly number[] | undefined;
  let lightColors: readonly number[] | undefined;
  let darkColors: readonly number[] | undefined;
  let indices: readonly number[] | undefined;
  // Logical accounting describes canonical payload units, not physical heap
  // usage or an allocation guarantee. Only the completed frozen value is owned.
  const geometry = freeze({
    vertexCount,
    indexCount,
    triangleCount: indexCount / 3,
    logicalByteLength,
    get positions(): readonly number[] {
      return (positions ??= materializeFrozenRange2D(slab.floats, 0, 2 * vertexCount));
    },
    get uvs(): readonly number[] {
      return (uvs ??= materializeFrozenRange2D(slab.floats, 2 * vertexCount, 2 * vertexCount));
    },
    get lightColors(): readonly number[] {
      return (lightColors ??= materializeFrozenRange2D(slab.floats, 4 * vertexCount, 4 * vertexCount));
    },
    get darkColors(): readonly number[] {
      return (darkColors ??= materializeFrozenRange2D(slab.floats, 8 * vertexCount, 3 * vertexCount));
    },
    get indices(): readonly number[] {
      return (indices ??= materializeFrozenRange2D(slab.indices, 0, indexCount));
    }
  }) as SharedGeometry2D;
  slabs.own(geometry, slab);
  return geometry;
}

export function isSharedGeometry2D(value: unknown): value is SharedGeometry2D {
  return slabs.has(value);
}

defineGeometryCapability2D(createSharedGeometry2D, copyCapability, slabs.copy);
defineGeometryCapability2D(isSharedGeometry2D, copyCapability, slabs.copy);
