// SPDX-License-Identifier: Apache-2.0
import type { SharedPreparationOptions2D } from '../../rendering/prepareSharedDraws2D.js';
import { SHARED_PAGE_LIMITS_2D } from '../shared/sharedPageResidency2D.js';
import type { SharedStorageLimits2D } from '../shared/sharedSubmissionStorage2D.js';
import type { WebGL2HostDiagnostic } from './webgl2Types.js';

/** Same-page batches still merge. The single-page path omits the multi-page program completely. */
export type SharedWebGL2PageBatching = 'multi-page' | 'single-page';
export interface SharedWebGL2Configuration extends SharedPreparationOptions2D, SharedStorageLimits2D {
  /** Distinct regions one frame may name; at most the profile's 4,096. */
  readonly maxFrameRegions: number;
  /**
   * Bytes of distinct pages one frame may name, with their smaller copies; a frame that names more is refused. At
   * most 1 GiB, which is also what holds without it.
   */
  readonly maxFramePageBytes: number | undefined;
  /**
   * Bytes of page textures kept ready between frames, never passed; at most 4 GiB. Without it the Host decides: it
   * keeps what the last frames drew from and, of the rest, as much as its budget holds.
   */
  readonly maxReadyPageBytes: number | undefined;
  readonly maxBackingPixels: number;
  readonly enableReadback: boolean;
  readonly enableEffects: boolean;
  readonly outputAlpha: 'premultiplied' | 'opaque';
  readonly restoreTimeoutMs: number;
  /** Where translucent draws mix: `linear` light (the default) or the stored `srgb` codes, as a 2D canvas does. */
  readonly blendSpace: 'linear' | 'srgb';
  readonly pageBatching: SharedWebGL2PageBatching;
  /** Retain the default drawing buffer between presentations. Defaults to false. */
  readonly preserveDrawingBuffer: boolean;
  /** Retain the first admitted canvas backing, while rendering logical frame sizes to a working texture. */
  readonly presentationResize: 'direct' | 'stable';
  /** Prepare kept-layer composition programs at startup and on restore. Defaults to false. */
  readonly prepareLayerPrograms: boolean;
  /**
   * How sampled 2D draws read page textures: `'exact'` (the default) fetches integer texels and decodes sRGB in the
   * shader; `'hardware'` stores pages as `SRGB8_ALPHA8` and filters with the GPU texture unit.
   */
  readonly sampling: 'exact' | 'hardware';
}
/** A shared WebGL2 host to make: its canvas, what it reports to, and whether it measures frames. */
export interface SharedWebGL2HostOptions extends Partial<SharedWebGL2Configuration> {
  readonly canvas: HTMLCanvasElement;
  readonly onDiagnostic?: (diagnostic: WebGL2HostDiagnostic) => unknown;
  /** Collect bounded CPU elapsed timings for shared frames. Defaults to false. */
  readonly measureSharedFrames?: boolean;
}

const DEFAULTS: SharedWebGL2Configuration = Object.freeze({
  pixelRatio: 1,
  maxBackingPixels: 16777216,
  maxCommands: 65536,
  maxClipRectangles: 262144,
  maxPreparedVertices: 1048576,
  maxClipEdgeTests: 4194304,
  maxUploadBytes: 33554432,
  maxPendingUploadBytes: 67108864,
  maxPendingFrames: 2,
  maxReadbackBytes: 67108864,
  enableReadback: false,
  enableEffects: false,
  maxSourceTriangles: 65536,
  maxFrameGeometryBytes: 16777216,
  maxPendingGeometryBytes: 33554432,
  maxTupleComparisons: 4194304,
  outputAlpha: 'premultiplied',
  restoreTimeoutMs: 10000,
  // Read and judged after every earlier option, so their arrival changes no earlier refusal.
  maxFrameRegions: 4096,
  maxFramePageBytes: undefined,
  maxReadyPageBytes: undefined,
  blendSpace: 'linear',
  pageBatching: 'multi-page',
  preserveDrawingBuffer: false,
  presentationResize: 'direct',
  prepareLayerPrograms: false,
  sampling: 'exact'
});
const KEYS = [
  'canvas',
  'onDiagnostic',
  'pixelRatio',
  'maxBackingPixels',
  'maxCommands',
  'maxClipRectangles',
  'maxPreparedVertices',
  'maxClipEdgeTests',
  'maxUploadBytes',
  'maxPendingUploadBytes',
  'maxPendingFrames',
  'maxReadbackBytes',
  'enableReadback',
  'maxSourceTriangles',
  'maxFrameGeometryBytes',
  'maxPendingGeometryBytes',
  'maxTupleComparisons',
  'enableEffects',
  'outputAlpha',
  'restoreTimeoutMs',
  'measureSharedFrames',
  'maxFrameRegions',
  'maxFramePageBytes',
  'maxReadyPageBytes',
  'blendSpace',
  'pageBatching',
  'preserveDrawingBuffer',
  'presentationResize',
  'prepareLayerPrograms',
  'sampling'
] as const;
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Capture all successful reads before semantics; preserve the first thrown getter value. */
export function admitSharedWebGL2Options(input: SharedWebGL2HostOptions): {
  surface: HTMLCanvasElement;
  configuration: SharedWebGL2Configuration;
  callback: ((diagnostic: WebGL2HostDiagnostic) => unknown) | undefined;
  measureSharedFrames: boolean;
} {
  if (!object(input)) throw new TypeError('options');
  const captured = {} as Record<(typeof KEYS)[number], unknown>;
  for (const key of KEYS) captured[key] = input[key];
  if (!object(captured.canvas)) throw new TypeError('canvas');
  if (captured.onDiagnostic !== undefined && typeof captured.onDiagnostic !== 'function')
    throw new TypeError('diagnostic callback');
  if (captured.measureSharedFrames !== undefined && typeof captured.measureSharedFrames !== 'boolean')
    throw new TypeError('measureSharedFrames');
  const configuration = {} as SharedWebGL2Configuration;
  for (const key of Object.keys(DEFAULTS) as (keyof SharedWebGL2Configuration)[]) {
    const value = captured[key] === undefined ? DEFAULTS[key] : captured[key];
    if (
      key === 'enableReadback' ||
      key === 'enableEffects' ||
      key === 'preserveDrawingBuffer' ||
      key === 'prepareLayerPrograms'
    ) {
      if (typeof value !== 'boolean') throw new TypeError(key);
    } else if (key === 'outputAlpha') {
      if (value !== 'premultiplied' && value !== 'opaque') throw new TypeError(key);
    } else if (key === 'blendSpace') {
      if (value !== 'linear' && value !== 'srgb') throw new TypeError(key);
    } else if (key === 'presentationResize') {
      if (value !== 'direct' && value !== 'stable') throw new TypeError(key);
    } else if (key === 'pageBatching') {
      if (value !== 'multi-page' && value !== 'single-page') throw new TypeError(key);
    } else if (key === 'sampling') {
      if (value !== 'exact' && value !== 'hardware') throw new TypeError(key);
    } else if (value !== undefined || (key !== 'maxFramePageBytes' && key !== 'maxReadyPageBytes')) {
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        (key !== 'pixelRatio' && !Number.isSafeInteger(value))
      )
        throw new TypeError(key);
      const maximum =
        key === 'maxFramePageBytes' || key === 'maxReadyPageBytes'
          ? SHARED_PAGE_LIMITS_2D[key]
          : key === 'restoreTimeoutMs'
            ? 30000
            : DEFAULTS[key];
      if (value <= 0 || (key !== 'pixelRatio' && value > maximum)) throw new RangeError(key);
    }
    Object.defineProperty(configuration, key, { value, enumerable: true });
  }
  // The current readback contract returns exact logical pixels from the default framebuffer.
  if (configuration.presentationResize === 'stable' && configuration.enableReadback)
    throw new TypeError('presentationResize');
  return {
    surface: captured.canvas as unknown as HTMLCanvasElement,
    configuration: Object.freeze(configuration),
    callback: captured.onDiagnostic as ((diagnostic: WebGL2HostDiagnostic) => unknown) | undefined,
    measureSharedFrames: captured.measureSharedFrames === true
  };
}
