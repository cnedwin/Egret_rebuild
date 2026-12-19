// SPDX-License-Identifier: Apache-2.0
import type { CompressedImageData2D, ImageData2D } from '@egret/contracts';
import type { ProjectionPlan2D } from '../shared/imageProjections2D.js';
import type { OwnedWebGPUTexture } from './webgpuLifetime.js';

/** The format of a page texture: a shared page in its source's format, or a legacy page of plain codes. */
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

// READY metadata never retains an image, frame, projection, record or callback.
export interface ImageResidencyEntry {
  format: ImageResidencyFormat;
  identity: object;
  epoch: object;
  bucket: Map<string, ImageResidencyEntry>;
  cropKey: string;
  bytes: number;
  resource: OwnedWebGPUTexture | undefined;
  view: GPUTextureView | undefined;
  pinCount: number;
  previous: ImageResidencyEntry | undefined;
  next: ImageResidencyEntry | undefined;
  state: 'cold' | 'submitted' | 'ready' | 'detached';
  /** Producer error scopes, held only while an immutable page is lent before its fence. */
  validation?: Promise<void>;
}
export interface ImageResidencyCandidate {
  image: ImageData2D | CompressedImageData2D;
  viewIndex: number;
  entry: ImageResidencyEntry;
  transferred: boolean;
}
// Rectangles have no sampled-page demand and need no synthetic vertex count.
export type ImageResidencyDraw =
  | { readonly kind: 'rect' }
  | {
      readonly kind: 'image' | 'mesh';
      readonly packed: { readonly vertexCount: number };
      readonly viewIndex: number;
    };
export interface ImageResidencyPlan {
  epoch: object;
  revision: object;
  victims: ImageResidencyEntry[];
  bytes: number;
  use: ImageResidencyUse;
}
export interface ImageResidencyUse {
  epoch: object;
  hits: Map<number, ImageResidencyEntry>;
  candidates: Map<number, ImageResidencyCandidate>;
  reserved: number;
  pinned: boolean;
  finished: boolean;
  touchedQueue: boolean;
  producerValidations?: Set<Promise<void>>;
}

/** Accumulates demand into the submission's existing maps without taking ownership of any native resources. */
export function collectWebGPUImageDemand(
  projectionPlan: ProjectionPlan2D,
  draws: readonly ImageResidencyDraw[],
  shared: boolean,
  directory: WeakMap<ImageData2D | CompressedImageData2D, Map<string, ImageResidencyEntry>>,
  enabled: boolean,
  epoch: object,
  hits: Map<number, ImageResidencyEntry>,
  candidates: Map<number, ImageResidencyCandidate>,
  borrowSubmitted: boolean
): number {
  const buckets = new Map<ImageData2D | CompressedImageData2D, Map<string, ImageResidencyEntry>>();
  let bytes = 0;
  for (const draw of draws) {
    if (
      draw.kind === 'rect' ||
      draw.packed.vertexCount === 0 ||
      hits.has(draw.viewIndex) ||
      candidates.has(draw.viewIndex)
    )
      continue;
    const view = projectionPlan.views[draw.viewIndex]!,
      region = view.region;
    // A compressed page and a page of RGBA8 pixels are different textures: the key names the format.
    const format: ImageResidencyFormat = shared ? SHARED_PAGE_FORMATS[view.image.format] : 'rgba8unorm';
    const cropKey =
      (shared ? 'shared:egret.alpha8-capped-srgb-pma8/1:' + format + ':' : '') +
      `${region.x},${region.y},${region.width},${region.height}` +
      // A page kept with one level cannot serve a draw that samples its smaller copies.
      ((view.levels ?? 1) === 1 ? '' : `:levels=${view.levels}`);
    let bucket = directory.get(view.image) ?? buckets.get(view.image);
    if (!bucket) {
      bucket = new Map();
      buckets.set(view.image, bucket);
    }
    const entry = bucket.get(cropKey);
    if (
      enabled &&
      entry?.epoch === epoch &&
      (entry.state === 'ready' || (borrowSubmitted && entry.state === 'submitted'))
    )
      hits.set(draw.viewIndex, entry);
    else {
      candidates.set(draw.viewIndex, {
        image: view.image,
        viewIndex: draw.viewIndex,
        transferred: false,
        entry: {
          format,
          identity: {},
          epoch,
          bucket,
          cropKey,
          bytes: view.byteLength,
          resource: undefined,
          view: undefined,
          pinCount: 0,
          previous: undefined,
          next: undefined,
          state: 'cold'
        }
      });
      bytes += view.byteLength;
    }
  }
  return bytes;
}

/** Reads the ready list in eviction order. The Host retains all mutation and retirement authority. */
export function selectWebGPUImageVictims(
  oldest: ImageResidencyEntry | undefined,
  epoch: object,
  available: number,
  count: number,
  maxReadyBytes: number,
  bytes: number,
  candidateCount: number,
  hits: ReadonlyMap<number, ImageResidencyEntry>
): ImageResidencyEntry[] {
  const protectedHits = new Set(hits.values()),
    victims: ImageResidencyEntry[] = [];
  for (let entry = oldest; entry; entry = entry.next) {
    if (available + bytes <= maxReadyBytes && count + candidateCount <= 256) break;
    if (entry.epoch !== epoch || entry.state !== 'ready' || entry.pinCount !== 0 || protectedHits.has(entry)) continue;
    victims.push(entry);
    available -= entry.bytes;
    count--;
  }
  return victims;
}
