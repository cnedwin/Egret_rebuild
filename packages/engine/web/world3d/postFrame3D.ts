// SPDX-License-Identifier: Apache-2.0
// What the post chain remembers of each view from one frame to the next: a view is a camera together with what it
// draws into. The numbers are laid out as effects read them from a uniform block.
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { mat4Invert } from '../../rendering/world3d/math3D.js';
import type { RenderTarget3D } from '../../rendering/world3d/Texture3D.js';

/** Where the members start, in floats. */
export const POST_FRAME_3D = Object.freeze({
  viewProjection: 0,
  previousViewProjection: 16,
  inverseViewProjection: 32,
  /** Of this frame, then of the last, in clip space. */
  jitter: 48,
  /** Width and height the scene is drawn at, then of the output. */
  size: 52,
  /** Seconds, seconds of the last frame, frame number, seconds of this frame. */
  time: 56,
  floats: 160
} as const);

/** Views not drawn for this many frames of the chain are let go. */
const KEPT_FRAMES = 240;

export class PostViewState3D {
  readonly frame = new Float32Array(POST_FRAME_3D.floats);
  /** Frames this view was drawn. */
  count = 0;
  /** The chain's frame that last drew it. */
  used = 0;
  constructor(
    readonly camera: Camera3D,
    readonly target: RenderTarget3D | undefined
  ) {}
}

export class PostViews3D {
  readonly #views: PostViewState3D[] = [];
  #frame = 0;
  readonly #scratch = new Float32Array(16);
  /** `retire` is told of each view that is let go. */
  constructor(private readonly retire?: (view: PostViewState3D) => void) {}

  /** The view's state with this frame's numbers written. Call once for each frame of it, after its scene is drawn. */
  next(
    camera: Camera3D,
    target: RenderTarget3D | undefined,
    innerWidth: number,
    innerHeight: number,
    width: number,
    height: number,
    seconds: number
  ): PostViewState3D {
    this.#frame++;
    let view: PostViewState3D | undefined;
    for (let i = this.#views.length - 1; i >= 0; i--) {
      const other = this.#views[i]!;
      if (other.camera === camera && other.target === target) view = other;
      else if (this.#frame - other.used > KEPT_FRAMES) {
        this.#views.splice(i, 1);
        this.retire?.(other);
      }
    }
    if (!view) this.#views.push((view = new PostViewState3D(camera, target)));
    const { frame } = view,
      F = POST_FRAME_3D,
      first = view.count === 0;
    const matrix = camera.viewProjectionMatrix;
    // A first frame has no last one: it moved from where it is.
    if (first) frame.set(matrix, F.previousViewProjection);
    else frame.copyWithin(F.previousViewProjection, F.viewProjection, F.viewProjection + 16);
    frame.set(matrix, F.viewProjection);
    if (mat4Invert(this.#scratch, matrix)) frame.set(this.#scratch, F.inverseViewProjection);
    frame[F.size] = innerWidth;
    frame[F.size + 1] = innerHeight;
    frame[F.size + 2] = width;
    frame[F.size + 3] = height;
    const before = first ? seconds : frame[F.time]!;
    frame[F.time] = seconds;
    frame[F.time + 1] = before;
    frame[F.time + 2] = view.count;
    frame[F.time + 3] = Math.max(seconds - before, 0);
    view.count++;
    view.used = this.#frame;
    return view;
  }
  clear(): void {
    if (this.retire) for (const view of this.#views) this.retire(view);
    this.#views.length = 0;
  }
}
