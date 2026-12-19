// SPDX-License-Identifier: Apache-2.0
// A compressed image as a 2D page holds it: blocks of four by four pixels, sixteen bytes each, in a format the GPU
// samples directly. The colours are those of an Egret page (`egret.alpha8-capped-srgb-pma8/1`): premultiplied by
// alpha in linear light, encoded as sRGB and capped by alpha, so a page drawn from these blocks mixes as a page
// drawn from straight RGBA pixels does.
import { IMAGE_LIMITS_2D } from './ImageData2D.js';

declare const compressedImageData2DBrand: unique symbol;

/** The block formats a compressed 2D image can hold. Each block covers 4 x 4 pixels in 16 bytes. */
export type CompressedImageFormat2D = 'astc-4x4' | 'bc7' | 'etc2-rgba8';

/** The size, format and blocks of a compressed image to copy: rows of blocks from the top, blocks from the left. */
export interface CompressedImageData2DInput {
  /** Width in pixels, a multiple of 4. */
  readonly width: number;
  /** Height in pixels, a multiple of 4. */
  readonly height: number;
  readonly format: CompressedImageFormat2D;
  /** Exactly `(width / 4) * (height / 4) * 16` bytes. */
  readonly blocks: Uint8Array<ArrayBuffer>;
  readonly colorSpace?: 'srgb';
  readonly alphaMode?: 'premultiplied';
  readonly origin?: 'top-left';
}
/** An immutable compressed image. The brand conveys no asset or GPU authority. */
export interface CompressedImageData2D {
  readonly [compressedImageData2DBrand]: true;
  readonly width: number;
  readonly height: number;
  readonly format: CompressedImageFormat2D;
  /** Bytes of one row of blocks: 16 for every 4 pixels of width. */
  readonly bytesPerBlockRow: number;
  readonly byteLength: number;
  readonly colorSpace: 'srgb';
  readonly alphaMode: 'premultiplied';
  readonly origin: 'top-left';
}

// Capture normal-realm intrinsics once, as ImageData2D does: no descriptor callback can replace the copy path.
const Bytes = Uint8Array;
const apply = Reflect.apply;
const freeze = Object.freeze;
const TypeFault = TypeError;
const RangeFault = RangeError;
const safeInteger = Number.isSafeInteger;
const typedArrayPrototype = Object.getPrototypeOf(Bytes.prototype);
const tagGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, Symbol.toStringTag)!.get!;
const bufferGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'buffer')!.get!;
const offsetGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'byteOffset')!.get!;
const lengthGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'byteLength')!.get!;
const bufferLengthGetter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!;
const resizableGetter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'resizable')?.get;
const detachedGetter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'detached')?.get;
const setBytes = typedArrayPrototype.set;
const weakHas = WeakMap.prototype.has;
const weakGet = WeakMap.prototype.get;
const weakSet = WeakMap.prototype.set;
const owned = new WeakMap<object, Uint8Array<ArrayBuffer>>();
const FORMATS: readonly string[] = freeze(['astc-4x4', 'bc7', 'etc2-rgba8']);

function read(source: object, key: string): unknown {
  try {
    return (source as Record<string, unknown>)[key];
  } catch (cause) {
    throw new TypeFault('Compressed image descriptor read failed', { cause });
  }
}
function dimension(value: unknown): number {
  if (typeof value !== 'number') throw new TypeFault('Compressed image dimension must be numeric');
  if (!safeInteger(value) || value <= 0)
    throw new RangeFault('Compressed image dimension must be a positive safe integer');
  if (value % 4 !== 0) throw new RangeFault('Compressed image dimension must be a multiple of 4');
  return value;
}
function literal(value: unknown, expected: string): void {
  if (value !== undefined && value !== expected) throw new TypeFault('Unsupported compressed image metadata');
}
function cloneBytes(source: Uint8Array<ArrayBuffer>, length: number): Uint8Array<ArrayBuffer> {
  const result = new Bytes(length);
  apply(setBytes, result, [source]);
  return result;
}

/** Copies the blocks into an image this module owns; a wrong size, format or byte count is refused. */
export function createCompressedImageData2D(input: CompressedImageData2DInput): CompressedImageData2D {
  if (typeof input !== 'object' || input === null) throw new TypeFault('Compressed image descriptor must be an object');
  // Read every field once, in order, before any check.
  const widthInput = read(input, 'width');
  const heightInput = read(input, 'height');
  const format = read(input, 'format');
  const blocks = read(input, 'blocks');
  const colorSpace = read(input, 'colorSpace');
  const alphaMode = read(input, 'alphaMode');
  const origin = read(input, 'origin');
  const width = dimension(widthInput);
  const height = dimension(heightInput);
  const pixelCount = width * height;
  if (
    width > IMAGE_LIMITS_2D.maxSourceEdge ||
    height > IMAGE_LIMITS_2D.maxSourceEdge ||
    !safeInteger(pixelCount) ||
    pixelCount > IMAGE_LIMITS_2D.maxSourcePixels
  )
    throw new RangeFault('Compressed image capacity exceeded');
  if (typeof format !== 'string' || !FORMATS.includes(format)) throw new TypeFault('Unsupported compressed format');
  literal(colorSpace, 'srgb');
  literal(alphaMode, 'premultiplied');
  literal(origin, 'top-left');
  const bytesPerBlockRow = (width / 4) * 16;
  const byteLength = bytesPerBlockRow * (height / 4);
  if (apply(tagGetter, blocks, []) !== 'Uint8Array')
    throw new TypeFault('Compressed image blocks must be intrinsic Uint8Array');
  const backing = apply(bufferGetter, blocks, []) as ArrayBuffer;
  // The ArrayBuffer getter rejects SharedArrayBuffer, including cross realm.
  apply(bufferLengthGetter, backing, []);
  if (resizableGetter && apply(resizableGetter, backing, []))
    throw new TypeFault('Resizable compressed image backing is unsupported');
  if (detachedGetter) {
    if (apply(detachedGetter, backing, [])) throw new TypeFault('Detached compressed image backing is unsupported');
  } else new Bytes(backing, 0, 0);
  apply(offsetGetter, blocks, []);
  if (apply(lengthGetter, blocks, []) !== byteLength)
    throw new RangeFault('Compressed image blocks must have exact byte length');
  const copy = cloneBytes(blocks as Uint8Array<ArrayBuffer>, byteLength);
  const image = freeze({
    width,
    height,
    format: format as CompressedImageFormat2D,
    bytesPerBlockRow,
    byteLength,
    colorSpace: 'srgb',
    alphaMode: 'premultiplied',
    origin: 'top-left'
  }) as CompressedImageData2D;
  apply(weakSet, owned, [image, copy]);
  return image;
}

/** Whether a value is an image made by `createCompressedImageData2D`, without reading any of its properties. */
export function isCompressedImageData2D(value: unknown): value is CompressedImageData2D {
  return typeof value === 'object' && value !== null && apply(weakHas, owned, [value]);
}
/** A fresh copy of a compressed image's blocks, which the caller owns. */
export function copyCompressedImageData2DBlocks(image: CompressedImageData2D): Uint8Array<ArrayBuffer> {
  if (!isCompressedImageData2D(image)) throw new TypeFault('Compressed image identity is not owned by this module');
  const source = apply(weakGet, owned, [image]) as Uint8Array<ArrayBuffer>;
  return cloneBytes(source, apply(lengthGetter, source, []));
}
