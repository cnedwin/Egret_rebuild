// SPDX-License-Identifier: Apache-2.0
/**
 * The pictures a frame draws, on pages the engine holds. A page never changes once it is made: the pictures that are
 * new in a frame are laid out together on pages of their own, and pages that few live pictures are left on are joined.
 * How much one frame may read is a matter of the engine: see `roomOf`. The planner keeps below it.
 */
const EDGE = 2048;
const MIB = 1024 * 1024;
/** Few pages make few draw calls: small pages are joined from the first number on, and all are looked through from the second. */
const FEW_PAGES = 14,
  MANY_PAGES = 28;
/**
 * What one frame may read: `relief` for its pictures alone, from which on the classic renderer draws the largest, `pages`
 * for its pages, `last`, past which pages that are almost full are joined as well, and `most`, over which the engine
 * draws no frame.
 */
const BEFORE_750 = { relief: 48 * MIB, pages: 56 * MIB, last: 62 * MIB, most: 64 * MIB, count: MANY_PAGES };
/** Since 7.5.0 a frame may read what the device holds. Only 1 GiB is refused, as no game means that. */
const SINCE_750 = { relief: 768 * MIB, pages: 896 * MIB, last: 992 * MIB, most: 1024 * MIB, count: Infinity };
/** The engines that take pictures of 4096 by 4096 are those without a limit of 64 MiB and 64 pages to a frame. */
export const roomOf = sdk => ((sdk?.IMAGE_LIMITS_2D?.maxSourcePixels ?? 0) > 4194304 ? SINCE_750 : BEFORE_750);
/** Where a frame would take more, pages with less than this part in use are laid out anew. */
const WELL_FILLED = 0.97;
const HELD_BYTES = 128 * 1024 * 1024;
const IDLE_FRAMES = 900;
/** Pages of what moves go sooner. Each floating text that ends would keep the page of all that floated with it. */
const PASSING_FRAMES = 10;
/** Pixels of boxes from which on several widths are tried, and how many. */
const WORTH_TRYING = 1024 * 1024,
  WIDTHS = 8;

/**
 * Places boxes on pages. Each box is `{ w, h }` and is given `page`, `x` and `y`; one that is `apart` has a page of its
 * own. Returns the sizes of the pages.
 */
export function layOut(boxes, edge = EDGE) {
  const pages = [],
    rest = [];
  let area = 0,
    widest = 1;
  for (const box of boxes) {
    if (box.apart || box.w > edge || box.h > edge || box.w * box.h > (edge * edge) / 3) {
      Object.assign(box, { page: pages.length, x: 0, y: 0 });
      pages.push({ width: box.w, height: box.h });
      continue;
    }
    rest.push(box);
    area += box.w * box.h;
    widest = Math.max(widest, box.w);
  }
  if (rest.length === 0) return pages;
  rest.sort((a, b) => b.h - a.h || b.w - a.w);
  // How well boxes fit depends on how wide a page is. For a few megabytes it is worth trying some widths.
  const start = Math.min(edge, Math.max(widest, Math.ceil(Math.sqrt(area * 1.1))));
  let best = fill(rest, start, edge);
  if (area > WORTH_TRYING)
    for (let i = 0; i <= WIDTHS; i++) {
      const width = Math.round(widest + ((edge - widest) * i) / WIDTHS),
        other = fill(rest, width, edge);
      if (other.area < best.area) best = other;
    }
  rest.forEach((box, i) => {
    const { page, x, y } = best.places[i];
    Object.assign(box, { page: pages.length + page, x, y });
  });
  return [...pages, ...best.pages];
}

/**
 * Places boxes, tallest first, on pages of one width: each goes as high up as there is room, also below a shorter one.
 * Those that fit in a hole of an earlier page fill it.
 */
function fill(boxes, width, edge) {
  const pages = [],
    places = [],
    narrowest = boxes.reduce((least, { w }) => Math.min(least, w), width),
    lowest = boxes.at(-1).h;
  /** Rooms are apart from each other. One of each page is all that is left below its boxes. */
  const rooms = [];
  const isHole = (room, { w, h }) => room.x + w <= pages[room.page].width && room.y + h <= pages[room.page].height;
  const roomFor = box => {
    let found,
      hole = false;
    for (const room of rooms) {
      if (box.w > room.w || box.h > room.h) continue;
      const fills = isHole(room, box);
      if (!fills && (hole || room.page < pages.length - 1)) continue;
      if (found === undefined || fills !== hole || room.y < found.y || (room.y === found.y && room.w < found.w)) {
        found = room;
        hole = fills;
      }
    }
    return found;
  };
  for (const box of boxes) {
    let room = roomFor(box);
    if (room === undefined) {
      room = { page: pages.length, x: 0, y: 0, w: width, h: edge };
      rooms.push(room);
      pages.push({ width: 0, height: 0 });
    }
    const page = pages[room.page],
      { x, y } = room;
    places.push({ page: room.page, x, y });
    page.width = Math.max(page.width, x + box.w);
    page.height = Math.max(page.height, y + box.h);
    // What is left: to the right as high as the box, and all below it.
    if (room.w - box.w >= narrowest) rooms.push({ page: room.page, x: x + box.w, y, w: room.w - box.w, h: box.h });
    room.y += box.h;
    room.h -= box.h;
    if (room.h < lowest) rooms.splice(rooms.indexOf(room), 1);
  }
  return { pages, places, area: pages.reduce((sum, page) => sum + page.width * page.height, 0) };
}

/**
 * `paint(page, pictures)` returns the straight RGBA bytes of a page; `lease(width, height, bytes)` gives them to the
 * engine; `copy(lease)` reads a page back when its pictures move to another one. `room()` is what a frame may read.
 */
export function createPages({ paint, lease, copy, onTrouble, room = () => BEFORE_750 }) {
  /** What a picture takes of a page: one pixel more on each side, unless it is the whole of its page. */
  const sizeOf = ({ width, height, apart }) => (apart ? { w: width, h: height } : { w: width + 2, h: height + 2 });
  const pages = new Set();
  let frame = 0,
    held = 0,
    painted = 0;

  function drop(page) {
    pages.delete(page);
    held -= page.width * page.height * 4;
    for (const picture of page.pictures) if (picture.page === page) picture.page = undefined;
    page.pictures.clear();
    page.lease?.release();
    page.lease = undefined;
  }

  /** Pixels read back seldom outlive a few frames, as pictures of what moves, unless their source keeps them. */
  const isPassing = ({ passing, pixels }) => passing === true || (pixels !== undefined && !pixels.kept);

  /**
   * Lays out all of these pictures, or only those that pass or do not. On pages of their own the ones that pass leave no
   * holes in the others.
   */
  function layPart(pictures, passing) {
    const boxes = [];
    for (const picture of pictures)
      if (passing === undefined || isPassing(picture) === passing)
        boxes.push({ ...sizeOf(picture), picture, page: undefined, apart: picture.apart });
    return { boxes, passing: passing === true, sizes: layOut(boxes) };
  }

  /** The pages a frame reads, and the pixels of each that it draws. */
  function reading(pictures) {
    const read = new Map();
    let bytes = 0;
    for (const picture of pictures) {
      const page = picture.page;
      if (page === undefined) continue;
      if (!read.has(page)) {
        read.set(page, 0);
        bytes += page.width * page.height * 4;
      }
      read.set(page, read.get(page) + (picture.width + 2) * (picture.height + 2));
    }
    return { read, bytes };
  }

  function loosen(picture) {
    picture.page?.pictures.delete(picture);
    picture.page = undefined;
  }

  function forget(picture) {
    loosen(picture);
    picture.gone = true;
    // Its copies with a tint go with it.
    for (const { copy } of picture.tints?.values() ?? []) if (copy !== undefined) forget(copy);
  }

  return {
    begin() {
      frame++;
    },
    get frame() {
      return frame;
    },
    /** A picture that will not be drawn again. */
    forget,
    /** Takes a picture off its page. If the frame draws it, it gets a new place. */
    loosen,
    /**
     * Gives every picture of the frame its place. Returns the pages made for it; each is ready once `ready` settles.
     */
    place(pictures) {
      const { read, bytes } = reading(pictures),
        unplaced = from => pictures.filter(({ page }) => page === undefined || from.has(page));
      let freshBytes = 0;
      for (const picture of pictures)
        if (picture.page === undefined) freshBytes += (picture.width + 2) * (picture.height + 2) * 4;
      const moved = new Set();
      const { pages: wanted, last, most: limit, count: many } = room();
      if (read.size > MANY_PAGES || bytes + freshBytes > wanted) {
        // The emptiest pages first: what the frame reads of them moves to the new page.
        const order = [...read].sort((a, b) => a[1] / (a[0].width * a[0].height) - b[1] / (b[0].width * b[0].height));
        let count = read.size,
          total = bytes + freshBytes;
        for (const [page, live] of order) {
          if (page.apart) continue;
          const small = page.width * page.height <= 512 * 512;
          if (!(total > wanted || (count > FEW_PAGES && small) || count > many)) break;
          if (live / (page.width * page.height) > 0.85 && !small && total <= last) continue;
          moved.add(page);
          count--;
          total += live * 4 - page.width * page.height * 4;
        }
      }
      let fresh = unplaced(moved),
        sheets = [layPart(fresh, false), layPart(fresh, true)];
      /** What the frame takes once the pictures of these pages are on new ones. */
      const taken = (from, laid) => {
        let sum = 0;
        for (const { sizes } of laid) for (const { width, height } of sizes) sum += width * height * 4;
        for (const page of read.keys()) if (!from.has(page)) sum += page.width * page.height * 4;
        return sum;
      };
      const most = taken(moved, sheets);
      if (most > limit) {
        // The engine would not draw this frame. All that is not well filled is laid out anew, what passes among the rest.
        for (const [page, live] of read)
          if (!page.apart && live < WELL_FILLED * page.width * page.height) moved.add(page);
        const all = unplaced(moved),
          together = [layPart(all)];
        if (taken(moved, together) < most) {
          fresh = all;
          sheets = together;
        }
      }
      for (const picture of fresh)
        if (picture.page !== undefined) {
          picture.from = { page: picture.page, x: picture.x, y: picture.y };
          picture.page.pictures.delete(picture);
          picture.page = undefined;
        }
      const made = [];
      if (fresh.length > 0) {
        const planned = [];
        for (const { boxes, sizes, passing } of sheets) {
          const laid = sizes.map(size => ({ ...size, pictures: new Set(), lease: undefined, passing }));
          for (const { picture, page, x, y } of boxes) {
            picture.page = laid[page];
            picture.x = x + (picture.apart ? 0 : 1);
            picture.y = y + (picture.apart ? 0 : 1);
            picture.page.pictures.add(picture);
            picture.page.apart = picture.apart === true;
          }
          planned.push(...laid);
        }
        const reads = new Map();
        const pixelsOf = page => {
          if (!reads.has(page)) reads.set(page, copy(page.lease));
          return reads.get(page);
        };
        for (const page of planned) {
          held += page.width * page.height * 4;
          pages.add(page);
          // A page that cannot be made leaves its pictures out; the rest of the frame is drawn.
          try {
            page.ready = lease(page.width, page.height, paint(page, [...page.pictures], pixelsOf)).then(value => {
              page.lease = value;
            }, onTrouble);
            made.push(page);
          } catch (cause) {
            onTrouble(cause);
          }
        }
        for (const picture of fresh) {
          if (picture.from === undefined) painted += picture.width * picture.height;
          picture.from = undefined;
        }
      }
      for (const { page } of pictures) if (page !== undefined) page.usedAt = frame;
      return made;
    },
    /** Ends pages nothing is left on, then the ones not drawn for long, then the oldest while too much is held. */
    sweep() {
      const isOver = page => page.pictures.size === 0 || (page.passing && frame - page.usedAt > PASSING_FRAMES);
      for (const page of [...pages]) if (page.lease !== undefined && isOver(page)) drop(page);
      if (frame % 60 !== 0 && held <= HELD_BYTES) return;
      const idle = [...pages]
        .filter(page => page.lease !== undefined && page.usedAt < frame)
        .sort((a, b) => a.usedAt - b.usedAt);
      for (const page of idle) if (frame - page.usedAt > IDLE_FRAMES || held > HELD_BYTES) drop(page);
    },
    /** Ends every page, as for another game. Pictures that are drawn again get new places. */
    clear() {
      for (const page of [...pages]) drop(page);
    },
    /** Whether pictures that have their places take more pages than the engine draws in one frame. */
    crowded: pictures => reading(pictures).bytes > room().most,
    /** How many pixels were painted so far. */
    get painted() {
      return painted;
    },
    status: () => ({ pages: pages.size, bytes: held, frame })
  };
}
