import type { CompressedImageData2D, ImageData2D, TextureRegion2D } from '@egret/contracts';

/** One uploaded crop of one source image, as the shared WebGPU Host plans its uploads. */
export interface ProjectionView2D {
  readonly image: ImageData2D | CompressedImageData2D;
  readonly region: TextureRegion2D;
  readonly byteLength: number;
  /** Levels uploaded: 1, or the page and each smaller copy of it. `byteLength` counts them all. Absent is 1. */
  readonly levels?: number;
  /** How the texture holds the image. Absent is `'page'`. */
  readonly encoding?: 'page' | 'data';
}

export interface ProjectionPlan2D {
  readonly views: readonly ProjectionView2D[];
  readonly commandViews: readonly (number | undefined)[];
  readonly projectionBytes: number;
  readonly scratchBytes: number;
}
