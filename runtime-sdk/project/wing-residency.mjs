// SPDX-License-Identifier: Apache-2.0
// Which pictures of a game are on the graphics card of a player that tells how much it keeps there. What a frame shows
// always is, as far as one frame may need. The rest stays as long as there is room, and what was not shown for the
// longest time goes first. Nothing here holds a pixel or calls the player.
const MiB = 1024 * 1024;
// The least that is ever kept, whatever the system says of its memory.
const FLOOR = 32 * MiB;
// The frames after which the most that one of them needed is forgotten, in two halves.
const PEAK = 60;
// A picture that comes back within so many frames after it went was wanted. So many of them ask for more room.
const SOON = 300, RETURNS = 6;
// How long a picture that the card refused stays away, and after how many quiet frames room comes back that was given up.
const AWAY = 300, QUIET = 3600;

/** `sizeOf` tells the bytes of a page or a picture. */
export function wingResidency({budget, limit, upload}, sizeOf) {
  const held = new Set(), sent = new WeakSet(), used = new WeakMap(), left = new WeakMap(), refused = new Map();
  let turn = 0, extra = 0, ceiling = limit, peak = 0, before = 0, returns = 0, quiet = 0, trims = false;
  const count = {uploads:0, uploadBytes:0, evictions:0, returns:0, refusals:0, pressure:0};

  /** How much stays between frames: more than was asked for where frames need it, and never more than the card has given. */
  const room = () => Math.min(ceiling, Math.max(budget + extra, Math.ceil(1.25 * Math.max(peak, before))));
  const heldBytes = () => [...held].reduce((sum, page) => sum + sizeOf(page), 0);
  function drop(page, isAsked) {
    held.delete(page);
    // What went because the system asked for it may come back without a claim to more room.
    if (!isAsked) left.set(page.source, turn);
    count.evictions++;
  }

  return {
    limit,
    get room() { return room(); },
    /** Begins a frame that needs so many bytes. Tells whether pictures that were refused may be tried again. */
    begin(bytes) {
      turn++;
      if (turn % PEAK === 0) [before, peak] = [peak, 0];
      if (turn % SOON === 0) returns = 0;
      peak = Math.max(peak, bytes);
      if (ceiling < limit && ++quiet % QUIET === 0) ceiling = Math.min(limit, ceiling + Math.ceil(budget / 4));
      let isOver = false;
      for (const [source, until] of refused) if (until <= turn) isOver = refused.delete(source);
      return isOver;
    },
    isRefused:source => refused.has(source),
    get hasRefused() { return refused.size > 0; },
    /** Whether a picture is on the card, so that showing it costs nothing. */
    has:source => [...held].some(page => page.source === source),
    /** The pages of `table` that the card has from here on. `isShown` tells of those that the frame needs. */
    plan(table, isShown) {
      const there = new Set(table), kept = new Set(), rest = [];
      for (const page of [...held]) if (!there.has(page)) held.delete(page);
      let bytes = 0, fresh = 0;
      for (const page of table) {
        if (refused.has(page.source)) { if (held.has(page)) drop(page); continue; }
        if (!isShown(page)) {
          if (!used.has(page.source)) used.set(page.source, turn);
          rest.push(page);
          continue;
        }
        used.set(page.source, turn);
        kept.add(page);
        bytes += sizeOf(page);
        if (!held.has(page)) fresh += sizeOf(page);
      }
      const all = bytes + rest.reduce((sum, page) => sum + (held.has(page) ? sizeOf(page) : 0), 0);
      // Where something has to go, a little more goes with it, so that the next picture finds room.
      const isAsked = trims, most = isAsked ? 0 : all > room() ? Math.floor(.95 * room()) : room();
      trims = false;
      for (const page of rest.sort((a, b) => used.get(b.source) - used.get(a.source))) {
        const size = sizeOf(page), isHeld = held.has(page);
        // One that went away comes back with the frame that shows it. A new one goes ahead of its frame.
        if (bytes + size > most || (!isHeld && (sent.has(page.source) || fresh + size > upload))) continue;
        kept.add(page);
        bytes += size;
        if (!isHeld) fresh += size;
      }
      for (const page of [...held]) if (!kept.has(page)) drop(page, isAsked);
      for (const page of kept) if (!held.has(page)) {
        const {source} = page, went = left.get(source);
        held.add(page);
        sent.add(source);
        count.uploads++;
        count.uploadBytes += sizeOf(page);
        if (went === undefined) continue;
        left.delete(source);
        if (turn - went > SOON) continue;
        count.returns++;
        if (++returns < RETURNS) continue;
        returns = 0;
        extra = Math.min(limit - budget, extra + Math.ceil((budget + extra) / 2));
      }
      return kept;
    },
    /** The system is short of memory. Only what the next frame shows stays, and where it is worse less is kept from here on. */
    pressure(level) {
      count.pressure++;
      quiet = 0;
      trims = true;
      extra = 0;
      if (level === 'critical') ceiling = Math.min(ceiling, Math.max(FLOOR, Math.ceil(1.25 * peak), Math.floor(.75 * room())));
    },
    /**
     * The card has no memory for a page. All that no frame shows goes first. Where there is nothing of that, or it was no
     * help, this picture is left out for a while. False for a page that is not of a picture here.
     */
    refuse({source}, isShown) {
      // The card may have been given these dots in another way, so the picture tells which page it is.
      const page = [...held].find(held => held.source === source);
      if (page === undefined) return false;
      count.refusals++;
      quiet = 0;
      const others = [...held].filter(other => other !== page), spare = others.filter(other => !isShown(other));
      ceiling = Math.min(ceiling, Math.max(FLOOR, heldBytes() - sizeOf(page)));
      extra = 0;
      held.delete(page);
      if (spare.length > 0) trims = true;
      else {
        refused.set(source, turn + AWAY);
        left.set(source, turn);
      }
      return true;
    },
    /** The card was lost with all that it had. What the frame shows goes there first, and the rest a little in each frame. */
    renew() {
      for (const {source} of held) sent.delete(source);
      held.clear();
    },
    report:() => ({budget, limit, room:room(), residentBytes:heldBytes(), residentPages:held.size, refusedPictures:refused.size, ...count})
  };
}
