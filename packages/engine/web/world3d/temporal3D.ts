// SPDX-License-Identifier: Apache-2.0
// The setting of temporal anti-aliasing and upscaling, which `renderer.postProcess.temporal` takes. temporalEffect3D.ts
// carries it out on WebGPU.
import { World3DError } from '../../rendering/world3d/core3D.js';
import { offerPostEffect3D } from './postEffects3D.js';
import { createTemporalEffect3D } from './temporalEffect3D.js';

/** What `createTemporalAA3D` takes. */
export interface TemporalAAOptions3D {
  /** How much the finished picture is sharpened, from 0 to 1. Default 0.5. */
  readonly sharpness?: number;
}
/**
 * Temporal anti-aliasing, and upscaling when the scene is drawn smaller than the output. Assign one to
 * `renderer.postProcess.temporal`. Call `reset()` when the view jumps, as at a cut between cameras.
 */
export class TemporalAA3D {
  /** Set false to stop it without giving up the object. */
  enabled = true;
  #sharpness = 0.5;
  #resets = 0;

  constructor(options: TemporalAAOptions3D = {}) {
    offerPostEffect3D('temporal', () => createTemporalEffect3D(TemporalAA3D));
    if (options.sharpness !== undefined) this.sharpness = options.sharpness;
  }
  /** How much the finished picture is sharpened, from 0 to 1. */
  get sharpness(): number {
    return this.#sharpness;
  }
  set sharpness(value: number) {
    if (typeof value !== 'number' || !(value >= 0 && value <= 1))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'temporal sharpness is a number from 0 to 1');
    this.#sharpness = value;
  }
  /** How often `reset()` was called; every view compares it with the count it saw last. */
  get resets(): number {
    return this.#resets;
  }
  /** Forget the frames gathered so far, in every view: the next frame starts a new picture. */
  reset(): void {
    this.#resets++;
  }
}
/** Temporal anti-aliasing for `renderer.postProcess.temporal`. */
export function createTemporalAA3D(options?: TemporalAAOptions3D): TemporalAA3D {
  return new TemporalAA3D(options);
}
