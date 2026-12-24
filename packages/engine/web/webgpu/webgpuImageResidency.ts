// SPDX-License-Identifier: Apache-2.0
import type { CompressedImageData2D, ImageData2D } from '@egret/contracts';
import type { OwnedWebGPUTexture } from './webgpuLifetime.js';

/** The format of a page texture: the format of its source, with sRGB codes, or its bytes as they are for data. */
export type ImageResidencyFormat =
  | 'rgba8unorm'
  | 'rgba8unorm-srgb'
  | 'astc-4x4-unorm-srgb'
  | 'bc7-rgba-unorm-srgb'
  | 'etc2-rgba8unorm-srgb';
/**
 * The texture format of a shared page for each source format. Each is sRGB, so the GPU decodes what the page holds,
 * premultiplied sRGB codes or blocks of them, into linear light as the shaders read it.
 */
const SHARED_PAGE_FORMATS: {
  readonly [Format in (ImageData2D | CompressedImageData2D)['format']]: ImageResidencyFormat;
} = {
  rgba8unorm: 'rgba8unorm-srgb',
  'astc-4x4': 'astc-4x4-unorm-srgb',
  bc7: 'bc7-rgba-unorm-srgb',
  'etc2-rgba8': 'etc2-rgba8unorm-srgb'
};

/** The texture of one page and what draws it. The residence of the Host holds how long it is kept. */
export interface WebGPUPage {
  readonly format: ImageResidencyFormat;
  readonly resource: OwnedWebGPUTexture;
  view: GPUTextureView | undefined;
  /** What the frame that wrote it was told of its errors, held only while other frames draw it before that frame ends. */
  validation?: Promise<void>;
}
/** The texture format a shared Host keeps a page of this source in. */
export function sharedWebGPUPageFormat(
  image: ImageData2D | CompressedImageData2D,
  encoding: 'page' | 'data' = 'page'
): ImageResidencyFormat {
  if (encoding === 'data' && image.format === 'rgba8unorm') return 'rgba8unorm';
  return SHARED_PAGE_FORMATS[image.format];
}
