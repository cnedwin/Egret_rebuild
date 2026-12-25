// SPDX-License-Identifier: Apache-2.0
// The bookkeeping both shared Hosts keep for their kept 2D layers: the slot behind each handle, the revision a slot
// shows, the frames that pin a revision, and the revisions waiting to be released. It makes no native call; each Host
// releases a revision and refuses in its own way.
import { EgretError } from '@egret/runtime';
import type { SharedRenderFrame2D } from '@egret/contracts';
import { targetSamples } from '#egret-textured-frame-state';
import { deferred } from './sharedHostDeferred.js';

/** What a Host keeps of one baked target of a layer: the frames that sample it, and whether a slot shows it. */
export interface SharedLayerRevision2D {
  pins: number;
  retained: boolean;
}
/** What is behind one layer handle: the revision it shows, the bake under way, and whether it was ever ready. */
export interface SharedLayerSlot2D<Revision extends SharedLayerRevision2D> {
  ready: Revision | undefined;
  pending: SharedLayerWrite2D<Revision> | undefined;
  wasReady: boolean;
  disposed: boolean;
}
/** One bake of a slot: what it settles, whether its frame was submitted, and the revision it made. */
export interface SharedLayerWrite2D<Revision extends SharedLayerRevision2D> {
  readonly slot: SharedLayerSlot2D<Revision>;
  readonly done: ReturnType<typeof deferred<void>>;
  submitted: boolean;
  /**
   * The device had no room for one of the pictures the bake draws. A frame is drawn without it, and with it again once
   * there is room; a layer would lack it for good, so the bake fails and the revision before it stays.
   */
  short: boolean;
  target?: boolean;
  reuse?: boolean;
  revision: Revision | undefined;
}
/** What a bake needs of its Host: its refusals, checked in this order, and the frame that bakes it. */
export interface SharedLayerWritePort2D<Revision extends SharedLayerRevision2D> {
  disposed(): unknown;
  /** Throws when the Host does not admit work now: it is not active, or it is busy. */
  admit(): void;
  pending(): unknown;
  render(write: SharedLayerWrite2D<Revision>): void;
}

export class SharedLayerLedger2D<Handle extends object, Revision extends SharedLayerRevision2D> {
  /** The slot behind each live handle. */
  readonly slots = new Map<Handle, SharedLayerSlot2D<Revision>>();
  /** Revisions no slot shows and no frame samples, which the Host releases when it next sweeps. */
  readonly garbage = new Set<Revision>();

  // Samples in painter order pin the exact revision for the duration of this submission.
  private sampled?: WeakMap<object, Set<Revision>>;
  accepts(frame: SharedRenderFrame2D): boolean {
    if (frame.targetProfile === undefined) return true;
    if (frame.targetProfile !== 'egret.target2d/1') return false;
    for (const command of frame.commands) {
      if (command.kind !== 'rect' || command.target2D === undefined) continue;
      const surface = targetSamples.get(command.target2D);
      if (surface?.state !== 'ready' || !this.slots.has(surface as unknown as Handle)) return false;
    }
    return true;
  }
  sample(record: object, token: object): Revision {
    const handle = targetSamples.get(token);
    const revision = handle && this.slots.get(handle as unknown as Handle)?.ready;
    if (!revision?.retained) throw new EgretError('RENDER_TARGET_STALE');
    const registry = (this.sampled ??= new WeakMap());
    let held = registry.get(record);
    if (!held) registry.set(record, (held = new Set()));
    if (!held.has(revision)) {
      held.add(revision);
      revision.pins++;
    }
    return revision;
  }
  releaseSamples(record: object): void {
    const held = this.sampled?.get(record);
    if (!held) return;
    this.sampled!.delete(record);
    for (const revision of held) this.unpin(revision);
  }
  /** Only the previous, unpublished back buffer of a two-image target may be overwritten. */
  charge(write: SharedLayerWrite2D<Revision>, bytes: number, target: boolean): number {
    write.target = target;
    write.reuse = target && write.slot.ready?.pins === 0;
    return write.reuse ? bytes : 0;
  }
  recycle(write: SharedLayerWrite2D<Revision>): Revision | undefined {
    const value = write.slot.ready;
    if (!write.reuse || !value || value.pins !== 0) return;
    write.slot.ready = undefined;
    value.retained = false;
    value.pins = 1;
    write.revision = value;
    return value;
  }
  /** A slot for a new handle, which the Host puts in `slots` once the handle is made. */
  open(): SharedLayerSlot2D<Revision> {
    return { ready: undefined, pending: undefined, wasReady: false, disposed: false };
  }
  /** What a handle tells of its slot; `ready` says whether a revision is ready on the Host as it is. */
  state(
    slot: SharedLayerSlot2D<Revision>,
    hostState: string,
    ready: (revision: Revision | undefined) => boolean
  ): 'empty' | 'ready' | 'stale' | 'disposed' {
    if (slot.disposed || hostState === 'closing' || hostState === 'closed') return 'disposed';
    if (hostState === 'active' && ready(slot.ready)) return 'ready';
    return slot.wasReady ? 'stale' : 'empty';
  }
  /** How many slots show a ready revision and how many bake one, with the bytes the Host keeps for them. */
  status(
    ready: (revision: Revision | undefined) => boolean,
    residentBytes: number
  ): { readonly readyLayers: number; readonly pendingLayers: number; readonly residentBytes: number } {
    let readyLayers = 0,
      pendingLayers = 0;
    for (const slot of this.slots.values()) {
      if (ready(slot.ready)) readyLayers++;
      if (slot.pending) pendingLayers++;
    }
    return Object.freeze({ readyLayers, pendingLayers, residentBytes });
  }
  /** Starts a bake of a slot; a refusal before its frame is submitted leaves the slot as it was. */
  write(slot: SharedLayerSlot2D<Revision>, port: SharedLayerWritePort2D<Revision>): Promise<void> {
    const done = deferred<void>();
    const write: SharedLayerWrite2D<Revision> = { slot, done, submitted: false, short: false, revision: undefined };
    try {
      if (slot.disposed) throw port.disposed();
      port.admit();
      if (slot.pending) throw port.pending();
      slot.pending = write;
      port.render(write);
    } catch (cause) {
      if (!write.submitted && slot.pending === write) slot.pending = undefined;
      done.reject(cause);
    }
    return done.promise;
  }
  /**
   * Disposes a handle's slot: its bake is refused with `disposed()` and its revision let go of. Gives false when the
   * slot was disposed already, so that the Host sweeps only once.
   */
  retire(handle: Handle, slot: SharedLayerSlot2D<Revision>, disposed: () => unknown): boolean {
    if (slot.disposed) return false;
    slot.disposed = true;
    this.slots.delete(handle);
    slot.pending?.done.reject(disposed());
    this.drop(slot);
    return true;
  }
  /** The slot lets go of its ready revision; the revision is released once no frame samples it. */
  drop(slot: SharedLayerSlot2D<Revision>): void {
    const revision = slot.ready;
    slot.ready = undefined;
    if (revision) {
      revision.retained = false;
      if (revision.pins === 0) this.garbage.add(revision);
    }
  }
  /** Every slot lets go of its ready revision, as when the Host closes or loses what baked them. */
  dropAll(): void {
    for (const slot of this.slots.values()) this.drop(slot);
  }
  /** A frame that sampled a revision, or baked it, lets go of it. */
  unpin(revision: Revision): void {
    revision.pins--;
    if (revision.pins === 0 && !revision.retained) this.garbage.add(revision);
  }
  /** A bake's revision becomes the one its slot shows. Frames that sample the old revision keep their own pins. */
  publish(slot: SharedLayerSlot2D<Revision>, revision: Revision): void {
    this.drop(slot);
    revision.retained = true;
    slot.ready = revision;
    slot.wasReady = true;
  }
}
