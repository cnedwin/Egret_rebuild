// The cut of the salvager's soft gear: where each piece runs, how thick it is, its colours and how fine its mesh is.
// Lengths are metres from the joint a piece hangs on: the head for the hood, the belt for the scarf and the straps, the
// knot for the loose ends. `softGear.ts` turns the numbers into cloth, and `softGearMesh.ts` keeps the meshes made of
// them. A cut that is changed here is meshed anew when the game starts, so the change shows at once; when it is right,
// `node tests/soft-gear-mesh.mjs` writes the meshes down again.
export type Point = readonly [number, number, number];

const oil = 0xf35817, fold = 0xff8f2e, lining = 0x7c2414, wool = 0xf2a52c, rust = 0xb9481a, webbing = 0x263c50, stitch = 0x8fb3c6;

export const cut = {
  /** A sou'wester: a round crown with taped seams, a peak over the lenses and a wide skirt that sheds rain off the neck. */
  hood: {
    crown: { size: [.345, .33, .36] as Point, at: [0, .2, -.012] as Point, color: oil },
    nape: { size: [.3, .2, .25] as Point, at: [0, .02, -.12] as Point, color: oil },
    /** How far each seam lies from the middle, and the radius it is laid at. */
    seams: { at: [[0, .346], [-.17, .3], [.17, .3]] as [number, number][], thick: .028, color: fold },
    /** The skirt is turned like a bowl from this outline of [radius, height], and open in front. */
    skirt: { outline: [[.3, .2], [.33, .21], [.455, .065], [.45, .03], [.42, .03]] as [number, number][], color: fold },
    peak: { size: [.345, .036, .19] as Point, at: [0, .37, .29] as Point, tilt: .34, color: fold },
    face: { size: [.265, .235, .26] as Point, at: [0, .13, .36] as Point, color: lining },
    mesh: { resolution: 56, triangles: 2400, occlusion: .8 }
  },
  /** The band of the pack over one shoulder: up the chest, over the cape and down to the frame, flat like webbing. */
  strap: {
    path: [[.2, .02, .3], [.232, .17, .322], [.262, .32, .33], [.288, .46, .242], [.292, .56, .09], [.276, .575, -.05], [.238, .51, -.19], [.2, .4, -.3]] as Point[],
    thick: .056, flat: .34,
    colors: [webbing, stitch, webbing, webbing, stitch, webbing, webbing, webbing],
    mesh: { resolution: 40, triangles: 280, occlusion: 0 }
  },
  /** The scarf wound twice round the collar, the upper coil slipped to one side, and tied over the left shoulder. */
  coils: {
    rings: [
      { radius: .316, thick: .086, at: [0, .484, .01] as Point, turn: [.06, 0, .08] as Point, color: wool },
      { radius: .296, thick: .07, at: [0, .58, .012] as Point, turn: [-.07, 0, -.06] as Point, color: rust }
    ],
    knot: { size: [.088, .105, .094] as Point, at: [-.292, .5, -.15] as Point, color: wool },
    mesh: { resolution: 44, triangles: 1200, occlusion: .85 }
  },
  /**
   * The loose ends hang straight down from the knot, so that a turn about x lifts them behind the wearer, broad side up.
   * `width` goes with the points; `bones` is how many joints an end bends at.
   */
  long: {
    path: [[0, .02, 0], [-.075, -.09, -.035], [-.13, -.23, -.05], [-.15, -.39, -.045], [-.14, -.56, -.055], [-.15, -.73, -.05], [-.145, -.88, -.055]] as Point[],
    width: [.05, .085, .1, .106, .112, .118, .124], bones: 4, flat: .24, stripes: { frequency: 3.7, size: .4 }, colors: [wool, rust],
    mesh: { resolution: 48, triangles: 460, occlusion: .3 }
  },
  short: {
    path: [[-.01, .02, .03], [-.1, -.07, .055], [-.175, -.19, .07], [-.2, -.34, .066], [-.205, -.5, .07], [-.21, -.62, .066]] as Point[],
    width: [.045, .074, .088, .094, .1, .104], bones: 3, flat: .24, stripes: { frequency: 3.7, size: .4 }, colors: [wool, rust],
    mesh: { resolution: 44, triangles: 380, occlusion: .3 }
  }
};
export type Piece = keyof typeof cut;

/** A short mark of a cut: a kept mesh belongs to the cut that has the same one. */
export function markOf(piece: Piece) {
  let mark = 0x811c9dc5;
  for (const letter of JSON.stringify(cut[piece])) mark = Math.imul(mark ^ letter.charCodeAt(0), 0x01000193);
  return (mark >>> 0).toString(16).padStart(8, '0');
}
