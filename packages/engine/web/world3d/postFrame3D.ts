// SPDX-License-Identifier: Apache-2.0
// The views a post chain draws, from one frame to the next: a view is a camera together with what it draws into.
// Effects keep their textures by it. The frame's numbers are those of frameExt3D.ts.
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import type { RenderTarget3D } from '../../rendering/world3d/Texture3D.js';
import type { ViewHistory3D } from './frameExt3D.js';

/** Views not drawn for this many frames of the chain are let go. */
const KEPT_FRAMES = 240;

export class PostViewState3D {
  /** Frames this view was drawn. */
  count = 0;
  /** The chain's frame that last drew it. */
  used = 0;
  /** What the view was last drawn with, for the backend whose scenes do not follow it themselves. */
  history: ViewHistory3D | undefined;
  constructor(
    readonly camera: Camera3D,
    readonly target: RenderTarget3D | undefined
  ) {}
}

export class PostViews3D {
  readonly #views: PostViewState3D[] = [];
  #frame = 0;
  /** `retire` is told of each view that is let go. */
  constructor(private readonly retire?: (view: PostViewState3D) => void) {}

  /** The view's state. Call once for each frame of it, before its scene is drawn. */
  next(camera: Camera3D, target: RenderTarget3D | undefined): PostViewState3D {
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
    view.count++;
    view.used = this.#frame;
    return view;
  }
  clear(): void {
    if (this.#views.length === 0) return;
    if (this.retire) for (const view of this.#views) this.retire(view);
    this.#views.length = 0;
  }
}
