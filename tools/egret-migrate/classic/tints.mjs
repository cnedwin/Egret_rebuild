// SPDX-License-Identifier: Apache-2.0
/**
 * Pictures with a tint. The classic shader multiplies the codes of a picture by the codes of its tint. Egret 7
 * multiplies light, which gives the same where one of both is full or nothing, and up to 8 of 255 less in between. So a
 * picture that keeps its tint gets a copy with the tint in its pixels.
 */

/** The tint that changes nothing. */
export const PLAIN = 0xffffff;
/** Frames for which a picture has a tint before it gets the copy: one that changes all the time gets none. */
const STAYS = 4;
/** Frames after which a copy that nobody draws goes. */
const LINGERS = 60;
/** A picture with more tints, as sparks of any colour have, stays the one picture, and one mesh holds all its draws. */
const MOST_TINTS = 8;
/** Copies of up to `SMALL` pixels are laid out together while all have no more than `TOGETHER`: draws take turns. */
const SMALL = 256 * 256,
  TOGETHER = 512 * 512;

export function createTints(pages) {
  const known = new Set();
  const areaOf = ({ width, height }) => width * height;

  /** Takes the small copies in use off their pages, to be laid out with a new one. */
  function gather(added) {
    const others = [];
    let area = areaOf(added);
    if (area > SMALL || added.apart) return;
    for (const { copy, asked } of known) {
      if (copy?.page === undefined || copy.apart || asked < pages.frame - 1 || areaOf(copy) > SMALL) continue;
      others.push(copy);
      area += areaOf(copy);
    }
    if (area <= TOGETHER) for (const copy of others) pages.loosen(copy);
  }

  return {
    /** What to draw for a picture with this tint; nothing where it is the picture and the device has to multiply. */
    copyOf(picture, tint) {
      if (tint === PLAIN) {
        // Next to its copies a small picture is drawn from one more, so that a mesh can hold them all.
        const { tints } = picture;
        if (tints === undefined || tints.size === (tints.has(PLAIN) ? 1 : 0) || areaOf(picture) > SMALL)
          return undefined;
      }
      // Pixels that were read back once are on a page and nowhere else.
      if (picture.draw === undefined && picture.board === undefined && !picture.pixels?.kept) return undefined;
      const { frame } = pages,
        tints = (picture.tints ??= new Map());
      let one = tints.get(tint);
      if (one === undefined) {
        one = { tints, tint, since: frame, asked: frame, copy: undefined };
        tints.set(tint, one);
        known.add(one);
      }
      if (one.asked < frame - 1) one.since = frame;
      one.asked = frame;
      if (tints.size > MOST_TINTS) return undefined;
      if (one.copy === undefined) {
        if (frame - one.since < STAYS) return undefined;
        one.copy = { ...picture, x: 0, y: 0, page: undefined, from: undefined, tints: undefined, passing: true, tint };
        gather(one.copy);
      }
      return one.copy;
    },
    /** Lets go of what nobody drew for a while. */
    sweep() {
      for (const one of known) {
        if (pages.frame - one.asked <= LINGERS) continue;
        known.delete(one);
        one.tints.delete(one.tint);
        if (one.copy !== undefined) pages.forget(one.copy);
      }
    }
  };
}
