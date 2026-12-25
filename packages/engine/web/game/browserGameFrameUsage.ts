// SPDX-License-Identifier: Apache-2.0
// What the frames of a browser game hold of a frame's images: what the last frame drawn held, the frames not drawn
// for holding more images, effects or shapes than a frame may, and the warnings: one before a frame comes to its limit
// of images, and one when a frame is not drawn.
import { EgretError } from '@egret/runtime';
import type { SharedRenderFrame2D } from '@egret/engine';

/** What the last frame drawn held of a frame's images, against what one frame may hold. */
export interface BrowserGameFrameUsage {
  /** Different images (pages) the frame drew from: at most one for each of its regions. */
  readonly pages: number;
  /** Different rectangles of those images. A frame holds at most 4,096. */
  readonly regions: number;
  /**
   * Bytes of those images, whether or not this frame uploaded any of them. A frame of more than 1 GiB is refused; how
   * much a device holds is less, and a page it has no room for is drawn at half its size or left out.
   */
  readonly imageBytes: number;
  readonly limits: { readonly pages: number; readonly regions: number; readonly imageBytes: number };
  /**
   * Frames not drawn since the game began, for more images than that, more than 32 effect groups or too many shapes.
   * The loop went on after each.
   */
  readonly refusedFrames: number;
  /** Frozen 2D preparation counts of the last submitted frame with measureSharedFrames enabled. */
  readonly preparation?: {
    readonly cacheHits: number;
    readonly cacheMisses: number;
    readonly cacheMissAbsent: number;
    readonly cacheMissTransform: number;
    readonly cacheMissClip: number;
    readonly cacheMissChanged: number;
    readonly cacheMissDynamic: number;
    readonly cacheMissBudget: number;
    readonly rebuiltVertices: number;
    readonly batches: number;
    readonly reusedBatches: number;
  };
}
/**
 * Something to know before it shows: `FRAME_IMAGES_NEAR_LIMIT` when a frame holds four fifths of what a frame may hold
 * of images, `FRAME_IMAGE_BUDGET` when a frame held more and was not drawn (the loop goes on), `FRAME_EFFECT_BUDGET` when
 * a frame held more than 32 effect groups, or groups nested more than 4 deep, and was not drawn (the loop goes on),
 * `FRAME_SHADER_BUDGET` when it held more than 1,024 combinations of a custom shader and its extra pictures, and once
 * when shaders that read the screen needed more than 16 copies of it in a frame, which is drawn (those after read an
 * older copy),
 * `FRAME_BUDGET_EXCEEDED` when a frame held more shapes than a frame may, or effects over a larger area, and was not
 * drawn (the loop goes on; `cause` tells which limit it was), `TEXTURE_MEMORY_SHORT` when the graphics device had no room
 * for the images of a frame (images nothing draws were let go, and those there was still no room for are drawn at half
 * their size or left out; told again only after a minute without), `LABEL_NOT_DRAWN` when a label's words could not be drawn,
 * `LABEL_CACHE_NEAR_LIMIT` when the labels hold four fifths of the text cache, and from `play`, `PLAY_MADE_EVERY_FRAME`
 * when `update` made a text, a shape or a sprite in each of the last 60 frames.
 *
 * With `backend: 'auto'`, `BACKEND_FALLBACK` tells, once, as the game is made, that the browser has WebGPU but it could
 * not be used (a read of `navigator.gpu` threw, an adapter or device was refused or not given in time, or the WebGPU
 * Host failed before it took the canvas), so WebGL2 draws instead; `cause` is what went wrong.
 *
 * `SHADER2D_COMPILE_FAILED` tells, once for each custom 2D shader, that it has a mistake or the browser refused it: its
 * `message` has the shader's name, the line and the column and what to write instead, and its objects are drawn without
 * it.
 *
 * A page whose `globalThis.__egretAgent` has a `warning` function is told every warning as well, whether or not the
 * game asked for them: a tool that runs the game for an agent (tools/verify-game.mjs) puts it there before the game
 * starts. What that function throws is the tool's, and is not told.
 */
export interface BrowserGameWarning {
  readonly code:
    | 'FRAME_IMAGES_NEAR_LIMIT'
    | 'FRAME_IMAGE_BUDGET'
    | 'FRAME_EFFECT_BUDGET'
    | 'FRAME_SHADER_BUDGET'
    | 'FRAME_BUDGET_EXCEEDED'
    | 'TEXTURE_MEMORY_SHORT'
    | 'LABEL_NOT_DRAWN'
    | 'LABEL_CACHE_NEAR_LIMIT'
    | 'PLAY_MADE_EVERY_FRAME'
    | 'BACKEND_FALLBACK'
    | 'SHADER2D_COMPILE_FAILED';
  readonly message: string;
  readonly usage?: BrowserGameFrameUsage;
  readonly cause?: unknown;
}

/** What a frame that was not drawn held too much of. */
export type FrameBudgetCode =
  | 'FRAME_IMAGE_BUDGET'
  | 'FRAME_EFFECT_BUDGET'
  | 'FRAME_SHADER_BUDGET'
  | 'FRAME_BUDGET_EXCEEDED';
/**
 * What a frame that failed held too much of, or undefined when it failed for another reason. Such a frame is refused
 * before anything of it is drawn: as the stage is captured, or as the Host cuts its shapes and makes room for it. One
 * that holds less can be drawn after it.
 */
export function heldTooMuch(cause: unknown): FrameBudgetCode | undefined {
  if (!(cause instanceof EgretError)) return undefined;
  switch (cause.code) {
    // The Engine's own error, around what the Host threw.
    case 'FRAME_RENDER_FAILED':
      return heldTooMuch(cause.cause);
    case 'FRAME_IMAGE_BUDGET':
    case 'FRAME_EFFECT_BUDGET':
    case 'FRAME_SHADER_BUDGET':
    case 'FRAME_BUDGET_EXCEEDED':
      return cause.code;
    // Coordinates that are out of range have this code as well, and those a frame of less would keep.
    case 'WEBGL2_GEOMETRY_RANGE':
      return (cause.cause as { readonly reason?: unknown } | undefined)?.reason === 'budget'
        ? 'FRAME_BUDGET_EXCEEDED'
        : undefined;
    // A canvas that is too large by itself, which takes no frame however little it holds, has a code of its own.
    case 'WEBGL2_FRAME_BUDGET':
    case 'WEBGPU_FRAME_BUDGET':
      return 'FRAME_BUDGET_EXCEEDED';
    default:
      return undefined;
  }
}

/**
 * Whether a frame was not drawn because the Host holds as much as it takes until earlier frames finish, or because the
 * device had no memory for it, after which the Host lets textures go. The next frame may be drawn as it is.
 */
export function waitsForRoom(cause: unknown): boolean {
  if (!(cause instanceof EgretError)) return false;
  if (cause.code === 'FRAME_RENDER_FAILED') return waitsForRoom(cause.cause);
  return /_(?:BACKPRESSURE|OUT_OF_MEMORY)$/.test(cause.code);
}

/** What a game's frames held, kept as each frame is drawn or refused. */
export interface GameFrameUsage {
  /** What the last frame drawn held, and the frames not drawn since the game began. */
  current(): BrowserGameFrameUsage;
  /** A frame drawn: what it held, told once when it first comes near a limit. */
  measure(frame: SharedRenderFrame2D, preparation?: BrowserGameFrameUsage['preparation']): void;
  /** A frame not drawn for holding more than a frame may: counted, and told once of each limit until a frame is drawn. */
  refuse(code: FrameBudgetCode, cause: unknown): void;
}

/** The usage of a game's frames, telling its warnings to `warn`. */
export function createGameFrameUsage(warn: (warning: BrowserGameWarning) => void): GameFrameUsage {
  const FRAME_PAGES = 4096,
    FRAME_REGIONS = 4096,
    FRAME_IMAGE_BYTES = 1073741824;
  let usage: BrowserGameFrameUsage = Object.freeze({
    pages: 0,
    regions: 0,
    imageBytes: 0,
    limits: Object.freeze({ pages: FRAME_PAGES, regions: FRAME_REGIONS, imageBytes: FRAME_IMAGE_BYTES }),
    refusedFrames: 0
  });
  let nearLimit = false;
  const told = new Set<string>();
  const measure = (frame: SharedRenderFrame2D, preparation?: BrowserGameFrameUsage['preparation']): void => {
    let bytes = 0;
    for (const page of frame.pages)
      if (page.builtin === undefined) bytes += (page.compressedSource ?? page.source).byteLength;
    usage = Object.freeze({
      pages: frame.pages.length,
      regions: frame.regions.length,
      imageBytes: bytes,
      limits: usage.limits,
      refusedFrames: usage.refusedFrames,
      ...(preparation === undefined ? {} : { preparation })
    });
    told.clear();
    // Told when a frame first comes within a fifth of a limit, and again only after it has gone back below seven
    // tenths of every one.
    const share = Math.max(
      usage.pages / FRAME_PAGES,
      usage.regions / FRAME_REGIONS,
      usage.imageBytes / FRAME_IMAGE_BYTES
    );
    if (!nearLimit && share >= 0.8) {
      nearLimit = true;
      warn({
        code: 'FRAME_IMAGES_NEAR_LIMIT',
        message:
          'A frame holds ' +
          usage.pages +
          ' of ' +
          FRAME_PAGES +
          ' images and ' +
          usage.regions +
          ' of ' +
          FRAME_REGIONS +
          ' regions, ' +
          Math.ceil(usage.imageBytes / 1048576) +
          ' of 1024 MiB. Labels of createAtlasLabel share images.',
        usage
      });
    } else if (nearLimit && share < 0.7) nearLimit = false;
  };
  return {
    current: () => usage,
    measure,
    refuse(code, cause): void {
      usage = Object.freeze({ ...usage, refusedFrames: usage.refusedFrames + 1 });
      if (told.has(code)) return;
      told.add(code);
      warn({
        code,
        message:
          'A frame held more ' +
          (code === 'FRAME_IMAGE_BUDGET'
            ? 'images than a frame may (' + FRAME_PAGES + ' images, ' + FRAME_REGIONS + ' regions, 1 GiB)'
            : code === 'FRAME_EFFECT_BUDGET'
              ? 'effects than a frame may (32 nodes with a filter, a mask, a blur, a color matrix, a glow or an outline, nested 4 deep)'
              : code === 'FRAME_SHADER_BUDGET'
                ? 'custom shaders than a frame may (1,024 combinations of a shader and its extra pictures)'
                : 'shapes than a frame may, or effects over a larger area (the cause tells which limit it was)') +
          ', and was not drawn; the last frame stays on the screen until one fits.',
        usage,
        cause
      });
    }
  };
}
