// SPDX-License-Identifier: Apache-2.0
/**
 * The pictures a frame draws, on pages the engine holds. A page never changes once it is made: the pictures that are
 * new in a frame are laid out together on pages of their own, and pages that few live pictures are left on are joined.
 * One frame may read 64 pages and 64 MiB; the planner keeps below both.
 */
const EDGE = 2048;
const FRAME_PAGES = 56;
const FRAME_BYTES = 56 * 1024 * 1024;
/** Past this, pages that are almost full are joined as well: the engine draws no frame that reads more. */
const LAST_BYTES = 62 * 1024 * 1024;
/** What the pages of one frame may take in the engine. */
export const MOST_BYTES = 64 * 1024 * 1024;
const HELD_BYTES = 128 * 1024 * 1024;
const IDLE_FRAMES = 900;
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
    for (let i = 1; i <= WIDTHS; i++) {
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

/** Places boxes, tallest first, on pages of one width: each goes as high up as there is room, also below a shorter one. */
function fill(boxes, width, edge) {
  const pages = [],
    places = [];
  /** Rooms are apart from each other. The last one of a page is all that is left below its boxes. */
  let rooms;
  const roomFor = ({ w, h }) => {
    let found;
    for (const room of rooms)
      if (
        w <= room.w &&
        h <= room.h &&
        (found === undefined || room.y < found.y || (room.y === found.y && room.w < found.w))
      )
        found = room;
    return found;
  };
  for (const box of boxes) {
    let room = rooms && roomFor(box);
    if (room === undefined) {
      room = { x: 0, y: 0, w: width, h: edge };
      rooms = [room];
      pages.push({ width: 0, height: 0 });
    }
    const page = pages.at(-1),
      { x, y } = room;
    places.push({ page: pages.length - 1, x, y });
    page.width = Math.max(page.width, x + box.w);
    page.height = Math.max(page.height, y + box.h);
    // What is left: to the right as high as the box, and all below it.
    if (room.w > box.w) rooms.push({ x: x + box.w, y, w: room.w - box.w, h: box.h });
    room.y += box.h;
    room.h -= box.h;
    if (room.h === 0) rooms.splice(rooms.indexOf(room), 1);
  }
  return { pages, places, area: pages.reduce((sum, page) => sum + page.width * page.height, 0) };
}

/**
 * `paint(page, pictures)` returns the straight RGBA bytes of a page; `lease(width, height, bytes)` gives them to the
 * engine; `copy(lease)` reads a page back when its pictures move to another one.
 */
export function createPages({ paint, lease, copy, onTrouble }) {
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

  return {
    begin() {
      frame++;
    },
    get frame() {
      return frame;
    },
    /** A picture that will not be drawn again. */
    forget(picture) {
      const page = picture.page;
      picture.page = undefined;
      picture.gone = true;
      if (page !== undefined) page.pictures.delete(picture);
    },
    /**
     * Gives every picture of the frame its place. Returns the pages made for it; each is ready once `ready` settles.
     */
    place(pictures) {
      for (const picture of pictures) picture.usedAt = frame;
      let fresh = pictures.filter(picture => picture.page === undefined);
      const { read, bytes } = reading(pictures);
      let freshBytes = 0;
      for (const picture of fresh) freshBytes += (picture.width + 2) * (picture.height + 2) * 4;
      const moved = [];
      if (read.size > FRAME_PAGES / 2 || bytes + freshBytes > FRAME_BYTES) {
        // The emptiest pages first: what the frame reads of them moves to the new page.
        const order = [...read].sort((a, b) => a[1] / (a[0].width * a[0].height) - b[1] / (b[0].width * b[0].height));
        let count = read.size,
          total = bytes + freshBytes;
        for (const [page, live] of order) {
          if (page.apart) continue;
          const small = page.width * page.height <= 512 * 512;
          if (!(total > FRAME_BYTES || (count > FRAME_PAGES / 4 && small) || count > FRAME_PAGES / 2)) break;
          if (live / (page.width * page.height) > 0.85 && !small && total <= LAST_BYTES) continue;
          moved.push(page);
          count--;
          total += live * 4 - page.width * page.height * 4;
        }
      }
      if (moved.length > 0) {
        const from = new Set(moved);
        for (const picture of pictures)
          if (picture.page !== undefined && from.has(picture.page)) {
            picture.from = { page: picture.page, x: picture.x, y: picture.y };
            picture.page.pictures.delete(picture);
            picture.page = undefined;
            fresh.push(picture);
          }
      }
      const made = [];
      if (fresh.length > 0) {
        const planned = [];
        // Pixels read back seldom outlive a few frames, as pictures of what moves. On pages of their own they leave no
        // holes in the others.
        for (const passing of [false, true]) {
          const boxes = [];
          for (const picture of fresh)
            if ((picture.pixels !== undefined || picture.passing === true) === passing)
              boxes.push({ ...sizeOf(picture), picture, page: undefined, apart: picture.apart });
          const sizes = layOut(boxes).map(size => ({ ...size, pictures: new Set(), lease: undefined }));
          for (const box of boxes) {
            const picture = box.picture;
            picture.page = sizes[box.page];
            picture.x = box.x + (picture.apart ? 0 : 1);
            picture.y = box.y + (picture.apart ? 0 : 1);
            picture.page.pictures.add(picture);
            picture.page.apart = picture.apart === true;
          }
          planned.push(...sizes);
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
      return made;
    },
    /** Ends pages nothing is left on, then the ones not drawn for long, then the oldest while too much is held. */
    sweep() {
      for (const page of [...pages]) if (page.pictures.size === 0 && page.lease !== undefined) drop(page);
      if (frame % 60 !== 0 && held <= HELD_BYTES) return;
      const idle = [...pages]
        .filter(page => page.lease !== undefined)
        .map(page => {
          let last = 0;
          for (const picture of page.pictures) last = Math.max(last, picture.usedAt ?? 0);
          return { page, last };
        })
        .filter(item => item.last < frame)
        .sort((a, b) => a.last - b.last);
      for (const { page, last } of idle) if (frame - last > IDLE_FRAMES || held > HELD_BYTES) drop(page);
    },
    /** Whether pictures that have their places take more pages than the engine draws in one frame. */
    crowded: pictures => reading(pictures).bytes > MOST_BYTES,
    /** How many pixels were painted so far. */
    get painted() {
      return painted;
    },
    status: () => ({ pages: pages.size, bytes: held, frame })
  };
}
