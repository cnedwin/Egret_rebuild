// SPDX-License-Identifier: Apache-2.0
// App-owned counters keep the optional public timing callback independent.
// At most one sparse, asynchronous GPU measurement is outstanding per view.
import type { World3DView } from './World3DView.js';
import type { Renderer3D } from './frame3D.js';

type Timing = { readonly status: string; readonly milliseconds?: number };
interface Snapshot {
  readonly passes: readonly { readonly gpuTime: Timing; readonly kind: string }[];
  readonly allPasses?: Snapshot['passes'];
  readonly gpuTime?: Timing;
}
interface MeasuredRenderer extends Renderer3D {
  measureFrame(draw: () => void, options: { gpuTiming: boolean }): Snapshot;
  pollFrameTimings(): void;
}

export const adaptiveViews3D = new WeakMap<World3DView, AdaptiveFrame3D>();

export class AdaptiveFrame3D {
  // play3d runs its input and simulation on a separate flat-game clock.
  // Consume all of its work once, even when one draw spans several ticks.
  playMs = 0;
  updateMs = 0;
  submitMs = 0;
  drawn = false;
  postBound = false;
  requested = false;
  #next = 0;
  #expires = 0;
  #pending: Snapshot | undefined;

  reset(): void {
    this.#pending = undefined;
    this.#next = 0;
    this.requested = false;
    this.playMs = 0;
    this.begin();
  }
  begin(): void {
    this.updateMs = this.playMs;
    this.playMs = this.submitMs = 0;
    this.drawn = false;
  }

  // If an application is already measuring this render, its capture owns
  // the device. A refused probe must never replay a submitted draw.
  sample(view: World3DView): boolean {
    this.requested = false;
    const renderer = view.renderer as MeasuredRenderer;
    let started = false,
      done = false,
      accepted = false;
    try {
      this.#pending = renderer.measureFrame(
        () => {
          started = true;
          accepted = renderer.render(view.scene, view.camera);
          done = true;
        },
        { gpuTiming: true }
      );
    } catch (error) {
      if (!started) return renderer.render(view.scene, view.camera);
      if (!done) throw error;
    }
    return accepted;
  }

  poll(renderer: Renderer3D, time: number, needed: boolean): number | undefined {
    this.postBound = false;
    const pending = this.#pending;
    if (!pending) {
      if (needed && time >= this.#next) {
        this.#next = time + 0.5;
        this.#expires = time + 0.45;
        this.requested = true;
      }
      return undefined;
    }
    this.#pending = undefined;
    if (time > this.#expires) return undefined;
    try {
      (renderer as MeasuredRenderer).pollFrameTimings();
      const span = pending.gpuTime;
      if (span?.status === 'pending') {
        this.#pending = pending;
        return undefined;
      }
      const passes = pending.allPasses ?? pending.passes;
      if ((span && span.status !== 'ready') || !passes.length) return undefined;
      let total = 0,
        post = 0;
      for (const pass of passes) {
        const timing = pass.gpuTime;
        if (timing.status === 'pending') {
          this.#pending = pending;
          return undefined;
        }
        if (
          timing.status !== 'ready' ||
          timing.milliseconds === undefined ||
          !Number.isFinite(timing.milliseconds) ||
          timing.milliseconds < 0
        )
          return span?.milliseconds;
        total += timing.milliseconds;
        if (pass.kind === 'postprocess') post += timing.milliseconds;
      }
      // WebGPU's enclosing interval can include gaps. Attribute a bottleneck
      // only when the complete post chain dominates both measures.
      this.postBound = post > 0.6 * Math.max(total, span?.milliseconds ?? 0);
      return span?.milliseconds ?? total;
    } catch {
      // Diagnostics cannot change command submission or error ownership.
      return undefined;
    }
  }
}
