import type { HostAdapter } from './HostAdapter.js';
import type { ImageData2D } from './ImageData2D.js';
import type { CompressedImageData2D } from './CompressedImageData2D.js';
import type { Matrix2D, Rectangle2D, ClipRectangle2D } from './RenderFrame2D.js';
import type { TexturedGeometry2D } from './TexturedGeometry2D.js';
import type { SharedGeometry2D } from './SharedGeometry2D.js';
import type { SharedMaterial2D } from './SharedMaterial2D.js';
import type { TextureViewRegion2D } from './TextureViewRegion2D.js';

// This erased shape is not frame authority. Only the Engine registers a fully
// captured immutable value; no public constructor or symbol can do so.
/** The name of the shared 2D frame profile that hosts and the engine agree on. */
export const SHARED_FRAME_PROFILE_2D = 'egret.shared-frame2d/1';
/** The type of the shared frame profile name. */
export type SharedFrameProfile2D = typeof SHARED_FRAME_PROFILE_2D;
/** How a frame's output alpha is given: premultiplied, or opaque with alpha ignored. */
export type SharedOutputAlpha2D = 'premultiplied' | 'opaque';
/**
 * Where translucent draws mix with what is under them. `linear` mixes light as it is (the engine's default);
 * `srgb` mixes the stored colour codes, as a 2D canvas and Egret 5 do, so a faint white over a dark ground stays
 * faint. The colour of each draw is the same in both; only the mixing differs.
 */
export type SharedBlendSpace2D = 'linear' | 'srgb';

/** The size of a frame to capture, the color it is cleared to, and how its alpha is given. */
export interface SharedFrameOptions2D {
  readonly width: number;
  readonly height: number;
  readonly clearColor?: number;
  readonly clearAlpha?: number;
  readonly outputAlpha?: SharedOutputAlpha2D;
}

/**
 * One image that a frame's commands sample from, with how its pixels are represented. A page made from an
 * `ImageData2D` holds straight sRGB pixels (`egret.srgb-straight-rgba8/1`) that the Host converts; a page made from a
 * `CompressedImageData2D` exposes its GPU-ready blocks on `compressedSource`. Hosts that accept compressed
 * images read that field first. On a compressed page the two RGBA-only accessors throw TEXTURE_IMAGE_COMPRESSED.
 */
export interface SharedPage2D {
  /** Present only for the capture-owned opaque white texel used to fill vector paths. */
  readonly builtin?: 'solid-white';
  readonly compressedSource?: CompressedImageData2D;
  /**
   * `'data'` for an image a shader reads as numbers: its bytes reach the shader as they are, not premultiplied and not
   * decoded to light. Absent for a page of colors, which every draw samples. One image may be in a frame as both.
   */
  readonly encoding?: 'data';
  readonly source: ImageData2D;
  readonly sourceRepresentation: 'egret.srgb-straight-rgba8/1';
  readonly canonicalRepresentation: 'egret.alpha8-capped-srgb-pma8/1';
}

/** A shading language that Hosts and players compile. */
export type SharedShaderTarget2D = 'glsl' | 'wgsl' | 'msl';
/** One function of a custom shader in one language, without entry point, bindings or version. */
export interface SharedShaderText2D {
  readonly text: string;
  /** The bridge functions, such as `s2d_param`, that the template has to define. */
  readonly bridge: readonly string[];
  /** For each line of `text`, from 0: the line of the author's source it came from, or 0. */
  readonly lines: readonly number[];
}
/** What a driver said about a custom shader. */
export interface SharedShaderFinding2D {
  readonly stage: 'compile' | 'link' | 'device';
  readonly target: SharedShaderTarget2D;
  readonly part?: 'fragment' | 'vertex';
  readonly log: string;
  /** The line of the function's text, from 1, with the lines of the template before it taken off. */
  readonly line?: number;
}
/** An extra picture of a custom shader, as it is declared. */
export interface SharedShaderTexture2D {
  readonly name: string;
  readonly kind: 'color' | 'data';
  readonly wrap: 'clamp' | 'repeat';
  readonly filter: 'linear' | 'nearest';
}
/**
 * A checked program of custom 2D shader functions. Only `@egret/engine/shader2d` makes one, and it never changes: new
 * source is a new program with another `id`. Hosts and players read it and keep what they compile under its `id`.
 */
export interface SharedShader2D {
  /** The same for the same source, declarations and way of drawing. */
  readonly id: string;
  /**
   * The id of the program this one is to take the place of, while a page runs. A Host asked to prepare it compiles it
   * for every kind of draw it has the other for, so that nothing is drawn without a shader between the two.
   */
  readonly replaces?: string | undefined;
  readonly name: string;
  /** `direct`: the function colours the pixels of a draw. `offscreen`: it filters the finished picture of a group. */
  readonly drawing: 'direct' | 'offscreen';
  /** `premultiplied`: sRGB values already multiplied by alpha go in and come out. */
  readonly alpha: 'straight' | 'premultiplied';
  /** The source is of an Egret 5 filter: it applies `s2d_tint` itself, so the template applies neither tint nor alpha. */
  readonly appliesTint: boolean;
  /** Vectors of four floats in a row of `SharedRenderFrame2D.shaderRows`, 0 to 16. */
  readonly rowVectors: number;
  readonly usesTime: boolean;
  readonly usesLocal: boolean;
  readonly usesScreen: boolean;
  /** Whether it moves corners, by at most `reach` units of the node that has the material. */
  readonly vertex: boolean;
  readonly reach: number;
  /** Columns and rows an image or a rectangle is divided into for the vertex function. */
  readonly grid: readonly [columns: number, rows: number];
  readonly textures: readonly SharedShaderTexture2D[];
  /**
   * The fragment function (the default) or the vertex function. Undefined for a language that is not prepared yet, for
   * a vertex function it does not have, and for a source that cannot be said in the language.
   */
  text(target: SharedShaderTarget2D, part?: 'fragment' | 'vertex'): SharedShaderText2D | undefined;
  /** Loads what prints a language. It settles without an error; `text` tells whether it worked. */
  prepare(target: SharedShaderTarget2D): Promise<void>;
  /** A Host that compiled the program for the first time says so, which wakes games that draw on demand. */
  compiled(host: object): void;
  /** A Host that cannot compile or use the program says why, once. */
  report(host: object, finding: SharedShaderFinding2D): void;
}
/** A program with the extra pictures it reads, by their index in the frame's pages. */
export interface SharedShaderUse2D {
  readonly shaderIndex: number;
  readonly pages: readonly number[];
}
/** How a draw or a filter runs a custom shader. */
export interface SharedShaderCall2D {
  /** The index in the frame's `shaderUses`. */
  readonly use: number;
  /** Where its parameters begin in the frame's `shaderRows`, in vectors of four floats. */
  readonly row: number;
  /**
   * From the frame's logical pixels to the node that has the material or the filter. Present for a program that reads
   * the local position or moves corners.
   */
  readonly local?: Matrix2D;
}
/** A filter of a group. Filters run in order on the picture of the group, before its other effects. */
export interface SharedShaderFilter2D extends SharedShaderCall2D {
  /** Units of the node, on each side, by which the filtered picture is larger than what the node holds. */
  readonly padding: number;
}

/** A region of a page, by the page's index in the frame. */
export interface SharedRegion2D extends TextureViewRegion2D {
  readonly pageIndex: number;
}

/** What every draw command carries: its order, its material, its matrix, its opacity and its clips. */
export interface SharedDrawState2D {
  readonly ordinal: number;
  readonly occurrenceId: number;
  readonly materialIndex: number;
  readonly matrix: Matrix2D;
  readonly opacity: number;
  readonly clips: readonly ClipRectangle2D[];
  /** Present only for a draw with a custom shader. A Host that cannot run it yet draws the command without it. */
  readonly shader?: SharedShaderCall2D;
}

/** A draw command that fills a rectangle with one color. */
export interface SharedRectangleCommand2D extends SharedDrawState2D {
  /** A session-owned GPU sample. Only a Host that negotiated target sampling can draw this command. */
  readonly target2D?: object;
  readonly kind: 'rect';
  readonly rect: Rectangle2D;
  readonly fillColor: number;
  readonly fillAlpha: number;
}

/** A draw command that draws a region of a page. */
export interface SharedImageCommand2D extends SharedDrawState2D {
  readonly kind: 'image';
  readonly rect: Rectangle2D;
  readonly regionIndex: number;
}

/** A draw command that draws a textured or colored mesh. */
export interface SharedMeshCommand2D extends SharedDrawState2D {
  readonly kind: 'mesh';
  readonly regionIndex: number;
  readonly geometryIndex: number;
}

/** Frozen effect inputs captured with the same frame and image ownership. */
export interface SharedEffect2D {
  readonly blurRadius: number;
  /** Egret's twenty numbers, applied to colour as it is seen after the blur. */
  readonly colorMatrix?: readonly number[];
  /** A glow or a hard outline from the alpha of the group, in logical pixels. */
  readonly glow?: SharedGlow2D;
  readonly maskPageIndex: number | undefined;
  readonly maskRect: Rectangle2D | undefined;
  readonly matrix: Matrix2D;
  readonly clips: readonly ClipRectangle2D[];
  /** Present only for a group with custom filters: one to four. */
  readonly shaders?: readonly SharedShaderFilter2D[];
}
/** A glow or outline drawn around what an effect layer holds. */
export interface SharedGlow2D {
  readonly kind: 'glow' | 'outline';
  readonly color: number;
  readonly alpha: number;
  /** How far it spreads: the blur of a glow, the width of an outline. */
  readonly spread: number;
  readonly strength: number;
  readonly inner: boolean;
  readonly knockout: boolean;
  readonly offsetX: number;
  readonly offsetY: number;
}
/** A command that ends or begins an effect layer: what came before is finished before what comes after is drawn. */
export interface SharedBarrierCommand2D {
  readonly effect?: SharedEffect2D;

  readonly kind: 'barrier';
  readonly ordinal: number;
  readonly occurrenceId: number;
  readonly boundaryId: number;
  readonly reason:
    | 'explicit-enter'
    | 'explicit-exit'
    | 'clip-enter'
    | 'clip-exit'
    | 'empty'
    | 'effect-enter'
    | 'effect-exit';
}

/** Any command of a shared frame. */
export type SharedRenderCommand2D =
  | SharedRectangleCommand2D
  | SharedImageCommand2D
  | SharedMeshCommand2D
  | SharedBarrierCommand2D;

declare const sharedRenderFrame2DBrand: unique symbol;
/** One captured frame: its size, clear color and color recipe, its commands in draw order, and the pages, regions, materials and geometries they use. */
export interface SharedRenderFrame2D {
  readonly [sharedRenderFrame2DBrand]: true;
  readonly profile: SharedFrameProfile2D;
  /** Only a negotiated Host can sample the session-bound target references of this extension. */
  readonly targetProfile?: 'egret.target2d/1';
  readonly colorRecipe: 'egret.linear-srgb-pma/1' | 'egret.srgb-pma/1';
  readonly targetRepresentation: 'egret.srgb-pma8-target/1' | 'egret.encoded-srgb-pma8-target/1';
  readonly outputRepresentation: 'egret.srgb-premultiplied-unorm8/1' | 'egret.srgb-opaque-unorm8/1';
  readonly frameId: number;
  readonly width: number;
  readonly height: number;
  readonly clearColor: number;
  readonly clearAlpha: number;
  readonly outputAlpha: SharedOutputAlpha2D;
  readonly commands: readonly SharedRenderCommand2D[];
  readonly pages: readonly SharedPage2D[];
  readonly regions: readonly SharedRegion2D[];
  readonly materials: readonly SharedMaterial2D[];
  readonly geometries: readonly (TexturedGeometry2D | SharedGeometry2D)[];
  /** The programs, their uses and their parameters. All three are present when a command names a use, and else none. */
  readonly shaders?: readonly SharedShader2D[];
  readonly shaderUses?: readonly SharedShaderUse2D[];
  readonly shaderRows?: Float32Array<ArrayBuffer>;
  /** The source of a custom shader was still being read, so what has it is in this frame without it. */
  readonly shadersReading?: true;
  /** Seconds of the engine clock, present when a program of the frame reads the time. */
  readonly time?: number;
}

/** A host that draws shared frames of this profile. */
export interface SharedRenderHostAdapter extends HostAdapter {
  readonly sharedFrameProfile: SharedFrameProfile2D;
  /** The blend space the renderer was made for, `linear` when absent. An Engine's frames record it. */
  readonly sharedBlendSpace?: SharedBlendSpace2D;
  renderSharedFrame(frame: SharedRenderFrame2D): undefined;
  /**
   * Compiles programs before a frame needs them. It settles when each has been compiled or refused on this Host, or
   * the Host has closed, and tells the outcome through `compiled` and `report`. Absent on a Host without custom shaders.
   */
  prepareShaders2D?(shaders: readonly SharedShader2D[]): Promise<void>;
}
