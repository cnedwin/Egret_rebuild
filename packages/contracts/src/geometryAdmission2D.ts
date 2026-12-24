// First-party Apache-2.0 implementation. Native admission follows the existing
// first-party ImageData2D pattern. The textured and shared geometry modules both
// admit their arrays here; each keeps its own fields, shape and accounting.

/** Which geometry is being admitted; it begins every refusal message. */
export type GeometrySubject2D = 'Textured geometry' | 'Shared geometry';
/** How a canonical component is checked: positions any finite value, units within 0 to 1. */
export type GeometryComponentKind2D = 'position' | 'uv' | 'unit' | 'index';
/** Whether floating components are kept as given or rounded to single precision. */
export type GeometryPrecision2D = 'exact' | 'single';

type FloatTag = 'Float32Array' | 'Float64Array';
type IndexTag = 'Uint16Array' | 'Uint32Array';
/** The intrinsic brand of an admitted array. */
export type GeometryPayloadTag2D = FloatTag | IndexTag;
/** A branded typed array admitted by `floatBrand` or `indexBrand`. */
export type GeometryPayload2D =
  | Float32Array<ArrayBuffer>
  | Float64Array<ArrayBuffer>
  | Uint16Array<ArrayBuffer>
  | Uint32Array<ArrayBuffer>;

// Capture normal-realm intrinsics before descriptor callbacks can replace them.
// Admission and copying do not read instance properties, iterators or species.
const Bytes = Uint8Array;
const Floats = Float32Array;
const Words16 = Uint16Array;
const Words32 = Uint32Array;
const Numbers = Array;
const Registry = WeakMap;
const bindCall = Function.prototype.bind.bind(Function.prototype.call);
const freeze = Object.freeze;
const defineProperty = Object.defineProperty;
const getPrototypeOf = Object.getPrototypeOf;
const setPrototypeOf = Object.setPrototypeOf;
const arrayPrototype = Numbers.prototype;
const objectPrototype = Object.prototype;
const TypeFault = TypeError;
const RangeFault = RangeError;
const finite = Number.isFinite;
const integer = Number.isInteger;
const safeInteger = Number.isSafeInteger;
const fround = Math.fround;
const abs = Math.abs;
const typedArrayPrototype = Object.getPrototypeOf(Bytes.prototype);
const readTag = bindCall(Object.getOwnPropertyDescriptor(typedArrayPrototype, Symbol.toStringTag)!.get!) as (
  value: unknown
) => unknown;
const readBuffer = bindCall(Object.getOwnPropertyDescriptor(typedArrayPrototype, 'buffer')!.get!) as (
  value: unknown
) => ArrayBuffer;
const readByteOffset = bindCall(Object.getOwnPropertyDescriptor(typedArrayPrototype, 'byteOffset')!.get!) as (
  value: unknown
) => number;
const readByteLength = bindCall(Object.getOwnPropertyDescriptor(typedArrayPrototype, 'byteLength')!.get!) as (
  value: unknown
) => number;
const subarrayFloat = bindCall(Floats.prototype.subarray) as (
  source: Float32Array<ArrayBuffer>,
  begin: number,
  end: number
) => Float32Array<ArrayBuffer>;
const setTyped = bindCall(typedArrayPrototype.set) as (
  target: Float32Array | Uint16Array,
  source: GeometryPayload2D,
  offset?: number
) => void;
const includesWord = bindCall(typedArrayPrototype.includes) as (source: Uint32Array, word: number) => boolean;
const readArrayBufferByteLength = bindCall(
  Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!
) as (value: ArrayBuffer) => number;
const resizableGetter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'resizable')?.get;
const readResizable = resizableGetter ? (bindCall(resizableGetter) as (value: ArrayBuffer) => boolean) : undefined;
const detachedGetter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'detached')?.get;
const readDetached = detachedGetter ? (bindCall(detachedGetter) as (value: ArrayBuffer) => boolean) : undefined;
const hasWeak = bindCall(WeakMap.prototype.has) as (map: WeakMap<object, unknown>, key: object) => boolean;
const getWeak = bindCall(WeakMap.prototype.get) as <V>(map: WeakMap<object, V>, key: object) => V | undefined;
const setWeak = bindCall(WeakMap.prototype.set) as <V>(map: WeakMap<object, V>, key: object, value: V) => unknown;

/** Refuses a descriptor that is not an object. */
export function requireGeometryDescriptor(input: unknown, subject: GeometrySubject2D): asserts input is object {
  if (typeof input !== 'object' || input === null) throw new TypeFault(`${subject} descriptor must be an object`);
}
/** Reads one descriptor field once; a throwing getter becomes a refusal carrying its cause. */
export function readGeometryField(source: object, key: string, subject: GeometrySubject2D): unknown {
  try {
    return (source as Record<string, unknown>)[key];
  } catch (cause) {
    throw new TypeFault(`${subject} descriptor read failed`, { cause });
  }
}
/** The intrinsic brand of a float field; any other value is refused. */
export function floatBrand(value: unknown, subject: GeometrySubject2D): FloatTag {
  const tag = readTag(value);
  if (tag !== 'Float32Array' && tag !== 'Float64Array') throw new TypeFault(`${subject} array brand is unsupported`);
  return tag;
}
/** The intrinsic brand of an index field; any other value is refused. */
export function indexBrand(value: unknown, subject: GeometrySubject2D): IndexTag {
  const tag = readTag(value);
  if (tag !== 'Uint16Array' && tag !== 'Uint32Array') throw new TypeFault(`${subject} array brand is unsupported`);
  return tag;
}
/** The element count of a branded field, read through intrinsic getters; unsupported backings are refused. */
export function elementLength(value: unknown, tag: GeometryPayloadTag2D, subject: GeometrySubject2D): number {
  const backing = readBuffer(value);
  // This captured getter rejects SharedArrayBuffer, including cross realm.
  // Native intrinsic faults escape intact rather than becoming policy errors.
  readArrayBufferByteLength(backing);
  if (readResizable && readResizable(backing)) throw new TypeFault(`${subject} backing is unsupported`);
  if (readDetached) {
    if (readDetached(backing)) throw new TypeFault(`${subject} backing is unsupported`);
  } else {
    // Reuse the established zero-length attachment check for older realms.
    new Bytes(backing, 0, 0);
  }
  readByteOffset(value);
  const byteLength = readByteLength(value);
  const elementBytes = tag === 'Float64Array' ? 8 : tag === 'Uint16Array' ? 2 : 4;
  return byteLength / elementBytes;
}
/** Whether the counts describe an empty mesh or a list of whole triangles. */
export function triangleListShape(vertexCount: number, indexCount: number): boolean {
  return (
    safeInteger(vertexCount) &&
    safeInteger(indexCount) &&
    ((vertexCount === 0 && indexCount === 0) || (vertexCount >= 3 && indexCount >= 3 && indexCount % 3 === 0))
  );
}
/** Refuses counts or accounting beyond what one geometry may hold. */
export function requireGeometryCapacity(
  vertexCount: number,
  indexCount: number,
  logicalByteLength: number,
  subject: GeometrySubject2D
): void {
  if (vertexCount > 65536 || indexCount > 196608 || !safeInteger(logicalByteLength) || logicalByteLength > 4980736) {
    throw new RangeFault(`${subject} capacity exceeded`);
  }
}
/** Casts a branded, non-detached, non-resizable TypedArray for direct trap-free indexed reads. */
export function copyPayload(source: unknown, _tag: GeometryPayloadTag2D, _length: number): GeometryPayload2D {
  return source as GeometryPayload2D;
}
/** Checks every component of a copy and returns them as a frozen array of own elements. */
export function canonicalComponents(
  source: GeometryPayload2D,
  length: number,
  kind: GeometryComponentKind2D,
  vertexCount: number,
  precision: GeometryPrecision2D,
  subject: GeometrySubject2D
): readonly number[] {
  if (length === 0) return freeze([]);
  // Keep V8 packed elements when Array.prototype -> Object.prototype -> null is intact.
  // Checking `index in arrayPrototype` on that ordinary chain invokes no accessors or traps,
  // and defines an own property directly if an indexed prototype property ever exists.
  const cleanChain = getPrototypeOf(arrayPrototype) === objectPrototype && getPrototypeOf(objectPrototype) === null;
  const output: number[] = cleanChain ? new Numbers<number>(length) : [];
  if (!cleanChain) setPrototypeOf(output, null);
  for (let index = 0; index < length; index++) {
    const value = source[index]!;
    if (
      !finite(value) ||
      (kind === 'unit' && (value < 0 || value > 1)) ||
      (kind === 'index' && (!integer(value) || value < 0 || value >= vertexCount))
    ) {
      throw new RangeFault(`${subject} numeric range is invalid`);
    }
    // Single-precision payloads are f32-roundtrip Numbers. This is a declared
    // canonical input representation, not a GPU interpolation error bound.
    const rounded = precision === 'single' && kind !== 'index' ? fround(value) : value;
    if (!finite(rounded) || (kind === 'uv' && abs(rounded) > 1048576)) {
      throw new RangeFault(`${subject} numeric range is invalid`);
    }
    // Equality with zero converts both signed zeros to positive zero.
    const normalized = rounded === 0 ? 0 : rounded;
    if (cleanChain && index in arrayPrototype) {
      defineProperty(output, index, {
        __proto__: null,
        value: normalized,
        writable: true,
        enumerable: true,
        configurable: true
      } as PropertyDescriptor);
    } else {
      output[index] = normalized;
    }
  }
  if (!cleanChain) setPrototypeOf(output, arrayPrototype);
  return freeze(output);
}

/** Immutable typed backing owned inside the shared geometry module; never handed out by reference. */
export interface SharedGeometrySlab2D {
  readonly vertexCount: number;
  readonly floats: Float32Array<ArrayBuffer>;
  readonly indices: Uint16Array<ArrayBuffer>;
}

/** Caller-provided scratch destination for trap-free typed copies of an owned shared geometry. */
export interface SharedGeometryCopyTarget2D {
  readonly positions?: Float32Array;
  readonly uvs?: Float32Array;
  readonly lightColors?: Float32Array;
  readonly darkColors?: Float32Array;
  readonly indices?: Uint16Array;
}

/** Whether every element of a stream is within bounds that are numbers of single precision too. NaN never is. */
function isWithin(source: GeometryPayload2D, from: number, to: number, least: number, most: number): boolean {
  let i = from;
  // Four at a time: where scripts are not compiled, the steps of the loop would take as long as the comparisons.
  for (const end = to - 3; i < end; i += 4) {
    const a = source[i]!,
      b = source[i + 1]!,
      c = source[i + 2]!,
      d = source[i + 3]!;
    if (!(a >= least && a <= most && b >= least && b <= most && c >= least && c <= most && d >= least && d <= most))
      return false;
  }
  for (; i < to; i++) {
    const value = source[i]!;
    if (!(value >= least && value <= most)) return false;
  }
  return true;
}

/**
 * Validates and packs all five shared geometry streams into V8 nursery-friendly typed arrays. The engine's own copy of
 * a typed array rounds to single precision as `Math.fround` does, so the streams are copied whole and then checked. All
 * refusals are one and the same, and nothing that was copied before one leaves here.
 */
export function admitSharedGeometrySlab2D(
  positionsSource: GeometryPayload2D,
  uvsSource: GeometryPayload2D,
  lightColorsSource: GeometryPayload2D,
  darkColorsSource: GeometryPayload2D,
  indicesSource: GeometryPayload2D,
  vertexCount: number,
  indexCount: number,
  subject: GeometrySubject2D
): SharedGeometrySlab2D {
  const floats = new Floats(11 * vertexCount);
  const indices = new Words16(indexCount);
  const uvBase = 2 * vertexCount;
  const lightBase = 4 * vertexCount;
  const darkBase = 8 * vertexCount;
  setTyped(floats, positionsSource);
  setTyped(floats, uvsSource, uvBase);
  setTyped(floats, lightColorsSource, lightBase);
  setTyped(floats, darkColorsSource, darkBase);
  // No single precision number is beyond these bounds but the infinities. Colours are checked before they are rounded.
  if (
    !isWithin(floats, 0, uvBase, -3.4028234663852886e38, 3.4028234663852886e38) ||
    !isWithin(floats, uvBase, lightBase, -1048576, 1048576) ||
    !isWithin(lightColorsSource, 0, 4 * vertexCount, 0, 1) ||
    !isWithin(darkColorsSource, 0, 3 * vertexCount, 0, 1) ||
    !isWithin(indicesSource, 0, indexCount, 0, vertexCount - 1)
  ) {
    throw new RangeFault(`${subject} numeric range is invalid`);
  }
  // `value + 0` makes a negative zero, the one number of these bits, a positive one.
  if (includesWord(new Words32(readBuffer(floats)), 0x80000000)) {
    for (let i = 0; i < 11 * vertexCount; i++) floats[i] = floats[i]! + 0;
  }
  setTyped(indices, indicesSource);
  return { vertexCount, floats, indices };
}

/** Materializes a frozen canonical JS Array from a range of an already-validated typed geometry stream. */
export function materializeFrozenRange2D(
  source: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>,
  offset: number,
  length: number
): readonly number[] {
  if (length === 0) return freeze([]);
  const cleanChain = getPrototypeOf(arrayPrototype) === objectPrototype && getPrototypeOf(objectPrototype) === null;
  const output: number[] = cleanChain ? new Numbers<number>(length) : [];
  if (!cleanChain) setPrototypeOf(output, null);
  for (let index = 0; index < length; index++) {
    const value = source[offset + index]!;
    if (cleanChain && index in arrayPrototype) {
      defineProperty(output, index, {
        __proto__: null,
        value,
        writable: true,
        enumerable: true,
        configurable: true
      } as PropertyDescriptor);
    } else {
      output[index] = value;
    }
  }
  if (!cleanChain) setPrototypeOf(output, arrayPrototype);
  return freeze(output);
}

/** Defines a non-enumerable symbol capability on a factory or guard function. */
export function defineGeometryCapability2D(target: object, key: symbol, value: unknown): void {
  defineProperty(target, key, {
    __proto__: null,
    value,
    writable: false,
    enumerable: false,
    configurable: false
  } as PropertyDescriptor);
}

/** The set of geometries one factory made, held by identity alone. */
export interface GeometryRegistry2D {
  /** Records a completed, frozen geometry. */
  readonly own: (geometry: object) => void;
  /** Whether a value was recorded, without reading any of its properties. */
  readonly has: (value: unknown) => boolean;
}
/** A new, empty registry; each geometry kind keeps its own. */
export function createGeometryRegistry2D(): GeometryRegistry2D {
  const owned = new Registry<object, true>();
  return freeze({
    own(geometry: object): void {
      setWeak(owned, geometry, true);
    },
    has(value: unknown): boolean {
      // WeakMap identity performs no property read, even on revoked Proxies.
      return typeof value === 'object' && value !== null && hasWeak(owned, value);
    }
  });
}

/** Combined brand registry and private typed-slab store; never exposes internal views. */
export function createSharedGeometrySlabStore2D(): {
  readonly own: (geometry: object, slab: SharedGeometrySlab2D) => void;
  readonly has: (value: unknown) => boolean;
  readonly copy: (geometry: unknown, target: SharedGeometryCopyTarget2D) => boolean;
} {
  const slabs = new Registry<object, SharedGeometrySlab2D>();
  return freeze({
    own(geometry: object, slab: SharedGeometrySlab2D): void {
      setWeak(slabs, geometry, slab);
    },
    has(value: unknown): boolean {
      return typeof value === 'object' && value !== null && hasWeak(slabs, value);
    },
    copy(geometry: unknown, target: SharedGeometryCopyTarget2D): boolean {
      if (typeof geometry !== 'object' || geometry === null) return false;
      const slab = getWeak(slabs, geometry);
      if (!slab) return false;
      const v = slab.vertexCount,
        floats = slab.floats;
      if (target.positions !== undefined) setTyped(target.positions, subarrayFloat(floats, 0, 2 * v));
      if (target.uvs !== undefined) setTyped(target.uvs, subarrayFloat(floats, 2 * v, 4 * v));
      if (target.lightColors !== undefined) setTyped(target.lightColors, subarrayFloat(floats, 4 * v, 8 * v));
      if (target.darkColors !== undefined) setTyped(target.darkColors, subarrayFloat(floats, 8 * v, 11 * v));
      if (target.indices !== undefined) setTyped(target.indices, slab.indices);
      return true;
    }
  });
}
