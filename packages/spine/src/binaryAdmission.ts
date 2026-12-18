// SPDX-License-Identifier: Apache-2.0
// First-party admission only. Official Core continues to own the binary format's semantics.
import * as Core from '@esotericsoftware/spine-core';
import { spineFault } from './catalog.js';
import {
  MAX_CELLS,
  MAX_SEQUENCE_COUNT,
  MAX_SEQUENCE_DIGITS,
  MAX_SEQUENCE_START,
  MAX_VERTICES,
  SEQUENCE_FRAME_CELLS
} from './jsonAdmission.js';

/** Counts and string lengths beyond what is left of the file, by more than this, cannot be real. */
const SLACK = 65536;
/** Numbers of storage Core may make for each byte of the file: far more than a real export needs. */
const ELEMENTS_PER_BYTE = 16;
/** Texture coordinates of a region frame: what each sequence frame is charged for at least, before it is looked up. */
const REGION_COORDINATES = 8;

// Members of the pinned Core that the admission follows; its declarations mark them private.
interface Reader {
  readAnimation(input: Core.BinaryInput, name: string, data: Core.SkeletonData, nonessential: boolean): Core.Animation;
  readSequence(input: Core.BinaryInput, hasPathSuffix: boolean): Core.Sequence;
  readVertices(input: Core.BinaryInput, weighted: boolean): { length: number };
}
interface FolderClass {
  propertyIds(slots: number[]): string[];
}
type Orders = readonly (readonly number[] | null | undefined)[];
/** A draw-order timeline Core reads: the slots its keys order, and for each key read so far the moves it makes. */
interface Followed {
  readonly timeline: Core.Timeline;
  /** A folder's slots, in setup order; undefined for the order of every slot. */
  readonly members: readonly number[] | undefined;
  readonly domain: number;
  /** Null for a key that restores the setup order, else each moved slot followed by its destination. */
  readonly moves: (number[] | null)[];
  /** Keys still to read. */
  left: number;
}

/**
 * Reads a binary skeleton with Core's reader, refusing a file whose read would cost more than its bytes pay for.
 *
 * Counts, indices and string lengths must fit in what remains of the file, and the numeric storage Core makes is charged
 * against a budget the size of the file sets. Lists Core makes beyond what the bytes pay for are charged to one ledger
 * with the limit of the JSON admission. Draw-order keys, sequences and vertex counts are checked as the JSON admission
 * checks them, each integer before Core acts on it, and every float must be finite. The read is synchronous, so the checks are in
 * place for this read alone. They follow the order in which the pinned Core reads, and refuse when Core reads otherwise.
 */
export function readSpineBinary(loader: Core.AttachmentLoader, bytes: Uint8Array, id: string): Core.SkeletonData {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 9 || bytes.byteLength > 4194304)
    throw spineFault('BINARY_LIMIT', id);
  // Core starts at byte zero of its input buffer. Copy the view even when its slice method would share storage.
  const own = new Uint8Array(bytes).buffer;
  const refuse = (): never => {
    throw spineFault('BINARY_LIMIT', id);
  };
  const input = Core.BinaryInput.prototype,
    readInt = input.readInt,
    readFloat = input.readFloat,
    utils = Core.Utils,
    newFloatArray = utils.newFloatArray,
    newShortArray = utils.newShortArray,
    reader = Core.SkeletonBinary.prototype as unknown as Reader,
    readAnimation = reader.readAnimation,
    readSequence = reader.readSequence,
    readVertices = reader.readVertices,
    sequencePrototype = Core.Sequence.prototype,
    update = sequencePrototype.update,
    folderClass = Core.DrawOrderFolderTimeline as unknown as FolderClass,
    folderIds = Object.getOwnPropertyDescriptor(folderClass, 'propertyIds'),
    orderPrototype = Core.DrawOrderTimeline.prototype,
    folderPrototype = Core.DrawOrderFolderTimeline.prototype,
    orderEntries = Object.getOwnPropertyDescriptor(orderPrototype, 'getFrameEntries'),
    folderEntries = Object.getOwnPropertyDescriptor(folderPrototype, 'getFrameEntries'),
    orderFrameEntries = orderPrototype.getFrameEntries,
    folderFrameEntries = folderPrototype.getFrameEntries;
  // A Core without the members the checks follow is not read at all.
  if (
    [
      readInt,
      readFloat,
      newFloatArray,
      newShortArray,
      readAnimation,
      readSequence,
      readVertices,
      update,
      folderIds?.value,
      orderFrameEntries,
      folderFrameEntries
    ].some(member => typeof member !== 'function')
  )
    refuse();
  const folderIdsOf = folderIds!.value as FolderClass['propertyIds'];
  // The numeric storage Core makes for timelines and vertices, all together, within a multiple of the file: a real export
  // fills what it asks for from its own bytes, and a count it cannot fill is refused before the storage is made.
  let budget = own.byteLength * ELEMENTS_PER_BYTE + SLACK;
  const charge = (size: number): void => {
    if (!Number.isSafeInteger(size) || size < 0 || (budget -= size) < 0) refuse();
  };
  // What Core makes that no bytes read pay for, charged as the JSON admission charges it, to one ledger with its limit:
  // the order lists of draw-order keys, the slot tables of folders, and the frames of sequences.
  let cells = 0;
  const expand = (size: number): void => {
    if (!Number.isSafeInteger(size) || size < 0 || (cells += size) > MAX_CELLS) refuse();
  };
  let slots = -1, // the slots of the skeleton whose animation Core reads; -1 outside an animation
    followed: Followed[] = [],
    members: number[] | undefined, // a folder's slots, from Core naming its properties to constructing it
    opening: Followed | undefined, // a draw-order timeline Core constructs, until it makes the timeline's frames
    keys: Followed | undefined, // the draw-order timeline whose keys Core reads
    expect: 'time' | 'count' | 'slot' | 'offset' = 'time',
    changes = 0,
    slot = -1,
    moves: number[] = [],
    targets = new Set<number>(),
    field = -1, // within a sequence: 0 count, 1 start, 2 digits, 3 setup index, 4 read; -1 outside
    frames = 0,
    start = 0,
    digits = 0,
    setup = 0,
    computing = false, // Core computes the texture coordinates of a sequence's frames
    vertexDue = false, // Core reads an attachment's vertices and has yet to read their count
    vertexCount = -1;

  function key(value: number): void {
    const timeline = keys!;
    if (expect === 'count') {
      if (value < 0 || value > timeline.domain) refuse();
      // An order and its unchanged slots for every key, as the JSON admission charges a key.
      expand(timeline.domain * 2);
      if (value === 0) return keyRead(null);
      changes = value;
      slot = -1;
      moves = [];
      targets = new Set();
      expect = 'slot';
    } else if (expect === 'slot') {
      // In setup order and in range, before Core walks to it: its reader does not end otherwise.
      if (value <= slot || value >= timeline.domain) refuse();
      slot = value;
      expect = 'offset';
    } else if (expect === 'offset') {
      // The one signed integer of the format: a slot moves towards the front or the back, to a free place.
      const target = slot + value;
      if (target < 0 || target >= timeline.domain || targets.has(target)) refuse();
      targets.add(target);
      moves.push(slot, target);
      if (--changes === 0) keyRead(moves);
      else expect = 'slot';
    } else refuse();
  }
  function keyRead(read: number[] | null): void {
    const timeline = keys!;
    timeline.moves.push(read);
    if (--timeline.left === 0) keys = undefined;
    else expect = 'time';
  }
  function sequenceField(value: number): void {
    if (field === 0) {
      if (value < 0 || value > MAX_SEQUENCE_COUNT) refuse();
      // Before Core makes the frames and looks each one up: a frame of a region attachment, as the JSON admission
      // charges it. Coordinates a mesh frame has beyond that are charged when Core computes them.
      expand(value * (REGION_COORDINATES * 2 + SEQUENCE_FRAME_CELLS));
      frames = value;
    } else if (field === 1) {
      // A frame number, not a count: up to 2^31 - 1 whatever the size of the file.
      if (value < 0 || value > MAX_SEQUENCE_START) refuse();
      start = value;
    } else if (field === 2) {
      if (value < 0 || value > MAX_SEQUENCE_DIGITS) refuse();
      digits = value;
    } else if (field === 3) {
      if (value < 0 || value > Math.max(0, frames - 1)) refuse();
      setup = value;
    } else refuse();
    field++;
  }
  function begin(size: number): void {
    const timeline = opening!;
    opening = undefined;
    if (keys !== undefined || !Number.isSafeInteger(size) || size < 0) refuse();
    timeline.left = size;
    followed.push(timeline);
    if (size > 0) {
      keys = timeline;
      expect = 'time';
    }
  }
  // Core asks a timeline for its entries once while constructing it, before it has frames: its keys come next.
  const entering = (original: () => number, folder: boolean) =>
    function (this: Core.Timeline): number {
      if ((this as unknown as { frames: unknown }).frames === undefined) {
        if (slots < 0 || opening !== undefined || keys !== undefined || (members !== undefined) !== folder) refuse();
        opening = { timeline: this, members, domain: members?.length ?? slots, moves: [], left: 0 };
        members = undefined;
      }
      return original.call(this);
    };
  // A folder's slots, in setup order within the skeleton, before Core makes its table of every slot.
  function folderSlots(this: unknown, list: number[]): string[] {
    if (slots < 0 || members !== undefined || opening !== undefined || keys !== undefined) refuse();
    if (!Array.isArray(list) || list.length > slots) refuse();
    let last = -1;
    for (const index of list) {
      if (!Number.isSafeInteger(index) || index <= last || index >= slots) refuse();
      last = index;
    }
    expand(slots + list.length * 2);
    members = [...list];
    return folderIdsOf.call(this, list);
  }
  // Fail closed: every draw-order timeline of an animation was followed from its first key to its last, and Core made
  // exactly the orders its keys describe. A Core that reads otherwise is refused, not trusted.
  function same(order: readonly number[] | null | undefined, read: number[] | null, domain: number): void {
    if (read === null) {
      if (order !== null) refuse();
      return;
    }
    if (!Array.isArray(order) || order.length !== domain) refuse();
    const placed = new Uint8Array(domain),
      moved = new Uint8Array(domain);
    for (let m = 0; m < read.length; m += 2) {
      if (order![read[m + 1]!] !== read[m]) refuse();
      moved[read[m]!] = 1;
      placed[read[m + 1]!] = 1;
    }
    // The other slots keep their setup order in the places left.
    for (let place = 0, next = 0; place < domain; place++) {
      if (placed[place]) continue;
      while (moved[next]) next++;
      if (order![place] !== next++) refuse();
    }
  }
  function verify(animation: Core.Animation): void {
    if (opening !== undefined || members !== undefined || keys !== undefined) refuse();
    const made = animation.timelines.filter(
      timeline => timeline instanceof Core.DrawOrderTimeline || timeline instanceof Core.DrawOrderFolderTimeline
    );
    if (made.length !== followed.length) refuse();
    followed.forEach((timeline, index) => {
      const found = made[index]!;
      if (found !== timeline.timeline || timeline.left !== 0) refuse();
      let orders: Orders;
      if (found instanceof Core.DrawOrderFolderTimeline) {
        const own = found.getSlots(),
          folder = timeline.members;
        if (folder === undefined || own.length !== folder.length || own.some((value, i) => value !== folder[i]))
          refuse();
        orders = found.getDrawOrders();
      } else {
        if (timeline.members !== undefined) refuse();
        orders = (found as unknown as { drawOrders: Orders }).drawOrders;
      }
      if (!Array.isArray(orders) || orders.length !== timeline.moves.length) refuse();
      timeline.moves.forEach((read, at) => same(orders[at], read, timeline.domain));
    });
  }

  const put = (target: object, name: string, descriptor: PropertyDescriptor | undefined): void => {
    if (descriptor === undefined) Reflect.deleteProperty(target, name);
    else Object.defineProperty(target, name, descriptor);
  };
  const method = (value: unknown): PropertyDescriptor => ({
    configurable: true,
    enumerable: false,
    writable: true,
    value
  });
  try {
    input.readInt = function (this: Core.BinaryInput, optimizePositive: boolean): number {
      const value = readInt.call(this, optimizePositive);
      // Core reads nothing between naming a timeline's properties and making its frames.
      if (opening !== undefined || members !== undefined) refuse();
      if (vertexDue) {
        // A polygon is clipped and triangulated every frame it is drawn, at a cost that grows faster than its size: no
        // more vertices than the JSON admission allows, whatever the size of the file.
        if (!optimizePositive || value < 0 || value > MAX_VERTICES) refuse();
        vertexDue = false;
        vertexCount = value;
      } else if (keys !== undefined || field >= 0) {
        if (!optimizePositive) refuse();
        if (keys !== undefined) key(value);
        else sequenceField(value);
      } else if (
        optimizePositive &&
        (value < 0 || value > own.byteLength - (this as unknown as { index: number }).index + SLACK)
      )
        refuse();
      return value;
    };
    input.readFloat = function (this: Core.BinaryInput): number {
      const value = readFloat.call(this);
      // Only finite numbers, as JSON holds no other: a pose of NaN or Infinity is refused here, not in every instance.
      if (!Number.isFinite(value) || opening !== undefined || members !== undefined || field >= 0 || vertexDue)
        refuse();
      if (keys !== undefined) {
        if (expect !== 'time') refuse();
        expect = 'count';
      }
      return value;
    };
    utils.newFloatArray = (size: number) => {
      // Texture coordinates Core computes rather than reads, beyond those charged with the frame count.
      if (computing) expand(Math.max(0, (size - REGION_COORDINATES) * 2));
      else charge(size);
      if (opening !== undefined) begin(size);
      return newFloatArray.call(utils, size);
    };
    utils.newShortArray = (size: number) => {
      charge(size);
      return newShortArray.call(utils, size);
    };
    reader.readAnimation = function (
      this: Reader,
      binary: Core.BinaryInput,
      name: string,
      data: Core.SkeletonData,
      nonessential: boolean
    ): Core.Animation {
      if (slots >= 0 || field >= 0) refuse();
      slots = data.slots.length;
      followed = [];
      try {
        const animation = readAnimation.call(this, binary, name, data, nonessential);
        verify(animation);
        return animation;
      } finally {
        slots = -1;
        followed = [];
        opening = keys = undefined;
        members = undefined;
      }
    };
    reader.readSequence = function (this: Reader, binary: Core.BinaryInput, hasPathSuffix: boolean): Core.Sequence {
      if (field >= 0 || keys !== undefined || computing) refuse();
      field = hasPathSuffix ? 0 : 4;
      try {
        const sequence = readSequence.call(this, binary, hasPathSuffix);
        // Fail closed: Core read the four fields that were checked, and made its sequence of them.
        if (
          field !== 4 ||
          !(sequence instanceof Core.Sequence) ||
          (hasPathSuffix &&
            (sequence.regions.length !== frames ||
              sequence.start !== start ||
              sequence.digits !== digits ||
              sequence.setupIndex !== setup))
        )
          refuse();
        return sequence;
      } finally {
        field = -1;
      }
    };
    reader.readVertices = function (this: Reader, binary: Core.BinaryInput, weighted: boolean): { length: number } {
      if (vertexDue || vertexCount >= 0 || keys !== undefined || field >= 0) refuse();
      vertexDue = true;
      try {
        const vertices = readVertices.call(this, binary, weighted);
        // Fail closed: Core read the count first, and its polygon has that many vertices.
        if (vertexDue || vertices?.length !== vertexCount * 2) refuse();
        return vertices;
      } finally {
        vertexDue = false;
        vertexCount = -1;
      }
    };
    sequencePrototype.update = function (this: Core.Sequence, attachment: Core.HasSequence): void {
      if (computing) refuse();
      computing = true;
      try {
        update.call(this, attachment);
      } finally {
        computing = false;
      }
    };
    Object.defineProperty(orderPrototype, 'getFrameEntries', method(entering(orderFrameEntries, false)));
    Object.defineProperty(folderPrototype, 'getFrameEntries', method(entering(folderFrameEntries, true)));
    Object.defineProperty(folderClass, 'propertyIds', method(folderSlots));
    return new Core.SkeletonBinary(loader).readSkeletonData(own);
  } catch (cause) {
    throw cause instanceof Error && 'code' in cause ? cause : spineFault('BINARY', id, cause);
  } finally {
    input.readInt = readInt;
    input.readFloat = readFloat;
    utils.newFloatArray = newFloatArray;
    utils.newShortArray = newShortArray;
    reader.readAnimation = readAnimation;
    reader.readSequence = readSequence;
    reader.readVertices = readVertices;
    sequencePrototype.update = update;
    put(orderPrototype, 'getFrameEntries', orderEntries);
    put(folderPrototype, 'getFrameEntries', folderEntries);
    put(folderClass, 'propertyIds', folderIds);
  }
}
