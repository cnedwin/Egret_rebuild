// SPDX-License-Identifier: Apache-2.0
// What became of the optional things a frame asked for, for `renderer.info.features`.

/**
 * What became of something the last frame asked for: `active` when it was drawn, `unavailable` when this backend, this
 * device or another setting rules it out and the frame was drawn without it, `failed` when its shader did not compile.
 */
export type FeatureStatus3D = 'active' | 'unavailable' | 'failed';

/**
 * One owner's names in a shared record. Each frame it says them again between `begin` and `end`, and those it no
 * longer says are taken out; names of other owners are left alone. A frame that says the same again writes nothing.
 */
export class FeatureReport3D {
  readonly #said = new Map<string, number>();
  #frame = 0;
  constructor(private readonly into: Record<string, FeatureStatus3D>) {}
  readonly #drop = (frame: number, name: string): void => {
    if (frame === this.#frame) return;
    this.#said.delete(name);
    delete this.into[name];
  };
  begin(): void {
    this.#frame++;
  }
  set(name: string, status: FeatureStatus3D): void {
    if (this.into[name] !== status) this.into[name] = status;
    this.#said.set(name, this.#frame);
  }
  end(): void {
    this.#said.forEach(this.#drop);
  }
  /** Say nothing any more. */
  clear(): void {
    if (this.#said.size === 0) return;
    this.begin();
    this.end();
  }
}
