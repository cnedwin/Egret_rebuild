import type { Graphics } from '@egret/2d';

/** Bind pose shared by the print and the jointed, playable portrait. */
export function bindPortrait<T>(parent: T, player: boolean,
  bone: (parent: T, x: number, y: number, draw?: (ink: Graphics) => void) => T,
  opponent=[smithCord,smithCoat,smithHead,smithSleeve,smithGlove,smithTongs]) {
  const root = bone(parent, 0, 0);
  const hip = bone(root, 0, 36);
  const chest = bone(hip, 0, -36);
  const ribbon = bone(chest, player ? -19 : -16, player ? -37 : -43, player ? keeperSash : opponent[0]);
  const coatDraw = player ? keeperCoat : opponent[1];
  const coat = bone(chest, 0, 0, coatDraw);
  // Both halves share the same print. Overlap at the waist keeps the seam
  // closed while the lower cloth rotates around its own stitching.
  const hem = bone(chest, 0, 36);
  const hemCloth = bone(hem, 0, -36, coatDraw);
  const head = bone(chest, player ? -5 : -1, -19, player ? keeperHead : opponent[2]);
  const arm = bone(chest, player ? -23 : -26, player ? -4 : -5, player ? keeperSleeve : opponent[3]);
  const wrist = bone(arm, player ? 24 : 6, player ? 11 : 14);
  const prop = bone(wrist, player ? 11 : 22, player ? -7 : -5, player ? lampStaff : opponent[5]);
  const lamp = player ? bone(prop, 23, -43, lantern) : null;
  const fringe = lamp ? bone(lamp, 0, 35, lampFringe) : null;
  bone(wrist, 0, 0, player ? keeperHand : opponent[4]);
  return {root, hip, chest, ribbon, coat, hem, hemCloth, head, arm, wrist, prop, lamp, fringe};
}

// Woodblock cuts are authored as closed silhouettes. Each M/L/Q/C is an
// absolute move, line, quadratic or cubic in the local coordinates of a bone.
// The paths are tessellated once by Egret when the portrait is mounted.
export function cut(g: Graphics, color: number, path: string): void {
  const tokens = path.match(/[MLQCZ]|-?\d+(?:\.\d+)?/g) ?? [];
  let i = 0;
  let x = 0, y = 0;
  const n = () => Number(tokens[i++]);
  g.lineStyle(0).beginFill(color);
  while (i < tokens.length) {
    switch (tokens[i++]) {
      case 'M': x = n(); y = n(); g.moveTo(x, y); break;
      case 'L': g.lineTo(n(), n()); break;
      case 'Q': g.curveTo(n(), n(), n(), n()); break;
      case 'C': g.cubicCurveTo(n(), n(), n(), n(), n(), n()); break;
      case 'Z': g.lineTo(x, y); break;
    }
  }
  g.endFill();
}

const ink = 0x19171c, soot = 0x34303a, red = 0xb43a2b, cinnabar = 0xeb6639;
const cloth = 0x702c2e, gold = 0xe6ac62, paper = 0xffdfa0;
const flesh = 0xedaf72, shadow = 0xae6c4e, umber = 0x744b3a;

export function keeperSash(g: Graphics) {
  cut(g, cloth, 'M 4 -3 Q -4 7 -16 15 Q -26 22 -37 17 Q -30 27 -23 28 Q -36 37 -47 33 Q -40 44 -24 39 Q -19 36 -13 29 Q -4 13 5 5 Z');
  cut(g, cinnabar, 'M -37 35 Q -26 36 -18 26 Q -24 38 -37 38 Z');
  cut(g, red, 'M 1 0 Q -12 13 -29 13 Q -36 13 -42 22 Q -39 14 -40 12 Q -34 7 -24 8 Q -13 10 1 -4 Z');
}

export function keeperCoat(g: Graphics) {
  cut(g, ink, 'M -16 -22 Q -24 -20 -34 -9 L -43 6 L -36 13 L -49 37 L -57 48 L -48 55 L 28 55 Q 21 39 18 25 L 23 5 Q 19 -12 6 -18 L 0 -25 Z');
  cut(g, red, 'M -17 -19 Q -29 -17 -36 0 L -30 10 Q -40 28 -51 47 L -43 49 Q -36 44 -27 31 L -32 51 L -8 53 L 11 31 L 16 5 L 3 -17 Z');
  cut(g, cinnabar, 'M -18 -17 Q -26 -16 -33 -3 Q -25 -8 -20 -6 L -28 8 Q -15 -5 -12 -12 Z');
  cut(g, cloth, 'M -19 4 Q -15 14 -26 33 L -37 48 Q -29 42 -23 38 L -27 51 L -10 52 L -2 42 L 4 15 Z');
  cut(g, flesh, 'M -11 -21 L -1 -21 L 7 -15 L 3 -4 L -5 -10 Z');
  cut(g, ink, 'M -15 -22 L -8 -23 L 1 -7 L 5 -18 L 11 -14 Q 11 -3 0 14 L -6 33 L -14 38 L -6 7 Z');
  cut(g, paper, 'M -12 -20 L -8 -20 L 2 -7 L -1 -1 Z');
  cut(g, gold, 'M 7 -14 L 10 -12 Q 7 -2 1 6 L -7 25 L -5 13 Z');
  cut(g, umber, 'M -28 37 L 13 30 L 15 35 L -28 44 Z');
  cut(g, gold, 'M -26 38 L 12 32 L 12 33 L -26 40 Z');
  cut(g, paper, 'M -19 44 Q -14 35 -7 39 Q -3 42 -7 44 Q -9 45 -11 44 Q -6 45 -7 41 Q -11 38 -15 45 L -23 48 Z');
  cut(g, cinnabar, 'M -43 45 L -29 25 L -34 37 Z');
  cut(g, gold, 'M -43 46 Q -38 40 -35 40 Q -34 40 -35 42 L -37 45 Q -34 42 -31 42 L -34 45 L -39 47 L -46 49 Z');
}

export function keeperHead(g: Graphics) {
  cut(g, ink, 'M -13 -33 C -27 -43 -37 -31 -31 -22 Q -36 -14 -29 -7 Q -29 -16 -23 -16 Q -26 -7 -20 -2 L -13 -8 Q -7 -1 2 -1 L 3 -8 L 10 -10 Q 15 -10 15 -15 L 17 -18 L 15 -21 L 19 -22 L 14 -27 Q 13 -36 6 -39 Q -4 -44 -13 -33 Z');
  cut(g, soot, 'M -29 -24 Q -30 -37 -19 -34 Q -25 -31 -26 -24 L -27 -18 Z');
  cut(g, gold, 'M -28 -28 Q -25 -35 -20 -34 Q -25 -32 -28 -26 Z');
  cut(g, flesh, 'M -10 -20 Q -10 -28 -3 -29 Q 3 -31 5 -36 Q 11 -32 12 -27 L 16 -23 L 13 -22 L 14 -19 L 12 -17 Q 14 -13 10 -12 L 3 -11 L -1 -4 L -10 -9 L -9 -15 Q -14 -15 -14 -20 Q -14 -23 -11 -22 Z');
  cut(g, paper, 'M 5 -34 Q 11 -31 12 -27 L 9 -26 L 13 -24 L 10 -22 Q 8 -16 4 -15 L 0 -16 Q 5 -20 4 -24 L 0 -25 Z');
  cut(g, shadow, 'M -11 -19 Q -10 -22 -8 -20 L -7 -14 Q -5 -12 1 -12 L -1 -6 L -9 -10 L -9 -16 Z');
  cut(g, ink, 'M 2 -28 Q 5 -31 10 -28 L 10 -27 Q 7 -29 2 -27 Z');
  cut(g, ink, 'M 3 -25 Q 7 -28 11 -25 L 8 -24 L 7 -25 L 5 -24 Z');
  cut(g, shadow, 'M 12 -24 L 12 -22 L 15 -23 L 13 -21 L 10 -21 Z');
  cut(g, cloth, 'M 8 -18 L 12 -19 L 15 -19 L 13 -17 L 11 -17 Z');
  cut(g, soot, 'M -18 -26 Q -12 -38 -2 -37 Q -10 -35 -16 -25 Z');
  cut(g, umber, 'M -15 -28 Q -9 -37 0 -36 Q -7 -35 -15 -28 Z');
  cut(g, gold, 'M -29 -16 L -12 -28 L -11 -27 L -29 -14 Z');
  for (const [dx,dy] of [[0,-3],[3,-1],[2,2],[-2,2],[-3,-1]]) {
    g.beginFill(cinnabar).drawEllipse(-23+dx,-22+dy,4,4).endFill();
  }
  g.beginFill(gold).drawCircle(-21,-20,1.4).endFill();
}

export function keeperSleeve(g: Graphics) {
  cut(g, ink, 'M -4 -5 Q 4 -9 10 -2 L 16 9 L 27 6 L 34 11 L 28 27 L 16 27 L 7 40 L -5 34 Q 0 25 -3 19 Q -11 14 -12 3 Z');
  cut(g, red, 'M -6 -3 Q 3 -7 9 0 L 15 12 L 25 9 L 29 12 L 22 23 L 13 23 L 7 34 L -1 31 Q 2 18 -7 12 Q -11 2 -6 -3 Z');
  cut(g, cinnabar, 'M -5 -2 Q 4 -4 10 5 L 11 10 Q 4 2 -2 2 L -6 6 Z');
  cut(g, cloth, 'M 0 9 Q 8 10 11 17 Q 9 14 5 14 L 10 24 L 6 29 Q 6 17 0 9 Z');
  cut(g, paper, 'M 18 12 L 25 9 L 29 12 L 23 23 L 17 25 Q 19 18 18 12 Z');
  cut(g, gold, 'M -5 16 Q -6 10 -1 11 Q 4 12 4 16 Q 0 12 -2 14 Q -3 16 1 18 L 5 23 Q 2 20 -1 19 Z');
}

export function keeperHand(g: Graphics) {
  cut(g, ink, 'M -4 -3 Q 1 -6 6 -6 L 10 -16 Q 12 -18 14 -15 L 14 -12 Q 19 -13 18 -8 L 16 -5 Q 17 -1 10 1 L 5 8 L -4 11 Z');
  cut(g, flesh, 'M -2 -2 L 5 -5 L 10 -9 L 11 -14 L 13 -15 L 12 -8 L 15 -10 L 17 -8 L 14 -6 L 15 -5 L 10 -2 L 4 6 L -2 8 Z');
  cut(g, paper, 'M -1 -1 L 7 -5 L 11 -10 L 10 -6 L 4 0 Z');
}

export function lampStaff(g: Graphics) {
  cut(g, ink, 'M 1 22 L -3 21 L 6 -42 Q 7 -49 13 -49 L 24 -45 L 25 -41 L 21 -40 L 20 -43 L 12 -45 L 10 -42 Z');
  cut(g, gold, 'M -1 19 L 7 -42 L 10 -46 L 17 -46 L 11 -44 L 9 -40 Z');
}

export function lantern(g: Graphics) {
  cut(g, ink, 'M 0 -1 L 2 -1 L 2 3 L 10 7 L 9 9 L 14 14 L 13 28 L 7 35 L -5 35 L -12 29 L -13 16 L -8 10 L -9 7 L -1 3 Z');
  cut(g, gold, 'M 0 2 L 7 7 L -6 7 Z');
  cut(g, cinnabar, 'M -7 11 L 7 10 L 11 16 L 10 27 L 5 31 L -5 32 L -10 27 L -10 17 Z');
  cut(g, 0xffa446, 'M -4 12 L 5 11 L 8 17 L 7 26 L 4 30 L -3 30 L -6 26 L -6 17 Z');
  cut(g, paper, 'M -2 15 L 1 13 L 4 17 L 5 25 L 2 28 L -1 27 L -3 21 Z');
  cut(g, cloth, 'M -8 11 L -5 12 L -7 17 L -7 26 L -4 31 L -8 28 L -9 17 Z');
  cut(g, gold, 'M -5 32 L 6 32 L 4 34 L -4 34 Z');
}

export function lampFringe(g: Graphics) {
  cut(g, cinnabar, 'M -1 0 L 1 0 L 1 3 L 2 7 L 1 12 L 0 9 L -2 12 L -3 9 L -2 5 Z');
  g.beginFill(paper).drawCircle(0,3,1.2).endFill();
}

export function smithCord(g: Graphics) {
  cut(g, gold, 'M 1 -3 L -5 -2 Q -13 2 -19 1 L -16 4 L -25 8 Q -14 9 -9 5 Q -11 12 -18 16 Q -6 14 0 4 Z');
  cut(g, paper, 'M -2 0 Q -8 1 -15 8 Q -8 6 -2 2 Z');
}

export function smithCoat(g: Graphics) {
  cut(g, ink, 'M -14 -24 L 3 -25 L 10 -19 Q 24 -17 29 -5 L 34 14 L 29 27 L 27 50 L 20 55 L -48 55 Q -44 40 -46 30 Q -54 10 -44 -8 Q -38 -21 -19 -22 Z');
  cut(g, umber, 'M -13 -21 L 1 -23 L 9 -16 Q 22 -13 25 -3 L 30 13 L 25 26 L 17 34 L -29 44 L -40 24 Q -48 5 -36 -11 Q -29 -17 -13 -21 Z');
  cut(g, gold, 'M -36 -9 Q -30 -17 -19 -17 L -21 -13 L -28 -10 L -35 -2 Z');
  cut(g, flesh, 'M -14 -20 L 1 -21 L 17 -10 L 14 4 L -8 0 L -23 -11 Z');
  cut(g, shadow, 'M -12 -19 L 0 -20 L 11 -14 L 2 -9 L 6 -5 L -7 -8 L -19 -13 Z');
  cut(g, ink, 'M -23 -18 L -17 -21 L -10 -2 L 12 3 L 16 -13 L 20 -10 L 21 4 L 25 11 L 21 33 L 24 53 L -42 53 L -35 37 L -28 23 L -18 2 Z');
  cut(g, soot, 'M -17 4 L 17 8 L 18 18 L 11 36 L 19 49 L -37 50 L -23 28 Z');
  cut(g, ink, 'M -15 19 L 11 23 L 7 31 L -13 30 Z');
  cut(g, umber, 'M -15 18 L 11 22 L 10 24 L -16 20 Z');
  cut(g, umber, 'M -21 41 L -15 35 L -19 43 Z');
  cut(g, shadow, 'M -13 24 L -9 25 L -12 25 Z');
  cut(g, umber, 'M 12 11 L 15 12 L 14 18 Z');
  cut(g, gold, 'M -20 -16 L -17 -17 L -11 -2 L -14 0 Z');
  g.beginFill(gold).drawCircle(-13,2,1.7).drawCircle(17,6,1.7).endFill();
  cut(g, shadow, 'M 20 -9 Q 25 -2 27 8 L 26 15 L 23 14 L 23 4 Z');
}

export function smithHead(g: Graphics) {
  cut(g, ink, 'M -16 -29 Q -26 -41 -34 -33 Q -39 -25 -31 -21 Q -27 -19 -22 -23 Q -25 -7 -16 0 L -6 -4 L 3 8 L 10 6 L 19 12 L 17 6 L 23 9 Q 16 1 18 -4 Q 20 -11 16 -15 L 20 -16 L 14 -24 Q 9 -34 0 -36 Q -11 -38 -16 -29 Z');
  cut(g, paper, 'M -21 -27 Q -29 -37 -33 -29 Q -36 -24 -29 -23 L -32 -26 Q -27 -25 -23 -23 Z');
  cut(g, gold, 'M -35 -26 Q -29 -26 -23 -21 L -29 -22 Z');
  cut(g, flesh, 'M -16 -26 Q -7 -36 1 -32 Q 9 -30 11 -23 L 17 -17 L 12 -16 L 13 -10 L 6 -7 L 1 -1 L -9 -4 L -13 -10 Q -18 -7 -19 -13 L -19 -18 L -16 -20 Z');
  cut(g, shadow, 'M -12 -22 Q -6 -28 3 -26 L -1 -22 L 4 -21 L 2 -17 L -4 -17 L -7 -12 L -9 -20 Z');
  cut(g, ink, 'M -5 -22 L 8 -23 L 10 -19 L 5 -18 L 4 -20 L 1 -19 Z');
  cut(g, paper, 'M -7 -26 L -2 -27 L 8 -25 L 13 -27 L 10 -23 L 4 -22 L -1 -24 L -8 -23 Z');
  cut(g, gold, 'M -6 -30 Q 1 -33 7 -28 L 0 -30 Z');
  cut(g, umber, 'M -6 -27 L -2 -30 L 3 -29 L -2 -29 Z');
  cut(g, umber, 'M 4 -17 L 9 -18 L 7 -16 Z');
  cut(g, soot, 'M -17 -25 Q -13 -32 -5 -33 L -10 -28 L -13 -24 L -14 -17 L -17 -17 Z');
  cut(g, paper, 'M -21 -23 Q -15 -28 -9 -30 L -15 -25 L -18 -17 Q -19 -13 -22 -11 L -19 -18 L -25 -14 Z');
  cut(g, gold, 'M -17 -18 Q -10 -24 -10 -17 L -12 -10 L -14 -10 L -13 -16 Z');
  cut(g, ink, 'M -1 -13 L 6 -16 L 12 -14 L 14 -10 L 13 -7 L 10 -10 L 4 -11 Z');
  cut(g, paper, 'M -4 -10 Q 1 -17 7 -16 Q 11 -17 14 -12 L 17 -8 L 11 -11 L 6 -12 Q 0 -12 -4 -7 Z');
  cut(g, gold, 'M 0 -8 Q 6 -10 11 -7 L 11 -4 L 16 5 L 9 1 L 9 5 Q 2 3 0 -1 Z');
  cut(g, paper, 'M 2 -7 L 9 -7 Q 10 -1 16 5 L 11 2 L 15 7 Q 9 4 6 -1 L 6 2 Z');
}

export function smithSleeve(g: Graphics) {
  cut(g, ink, 'M -7 -7 Q 2 -12 12 -5 Q 19 -1 19 8 L 17 15 L 10 21 L 3 24 L -9 21 L -17 12 L -16 1 Z');
  cut(g, flesh, 'M -9 -4 Q 0 -11 11 -3 Q 16 0 17 7 L 12 12 L 11 16 L 1 21 L -8 17 L -14 11 L -13 4 Z');
  cut(g, gold, 'M -11 3 Q -3 -7 6 -4 L 12 0 Q 4 -3 -1 1 L -6 8 Z');
  cut(g, umber, 'M -13 9 Q -3 7 6 13 L 13 10 L 10 16 L 2 19 Q -3 14 -10 14 Z');
  cut(g, ink, 'M -7 2 L 1 0 L 7 2 L 1 2 L -5 5 Z');
}

export function smithGlove(g: Graphics) {
  cut(g, ink, 'M -4 -4 L 4 -8 L 12 -5 L 19 -8 L 25 -12 L 32 -9 L 34 -4 L 29 1 L 25 1 L 24 5 L 17 4 L 7 10 L 0 11 L -6 7 Z');
  cut(g, shadow, 'M -4 -3 L 5 -5 L 11 -2 L 17 -4 L 24 -10 L 29 -8 L 31 -5 L 27 -2 L 21 -2 L 22 1 L 17 1 L 8 7 L 1 8 L -3 5 Z');
  cut(g, flesh, 'M 1 -3 L 6 -5 L 12 -1 L 18 -4 L 23 -7 L 26 -7 L 20 -2 L 10 3 L 4 2 Z');
  cut(g, ink, 'M -4 -3 L 0 -5 L 6 5 L 3 10 L 1 8 Z');
}

export function smithTongs(g: Graphics) {
  cut(g, ink, 'M -14 8 L -15 4 L 12 -7 L 23 -17 L 31 -18 L 40 -13 L 42 -7 L 38 -9 L 34 -12 L 29 -13 L 25 -12 L 17 -4 L 30 -6 L 39 -4 L 43 1 L 37 -1 L 31 -2 L 14 1 L -11 16 L -14 13 L 9 -2 Z');
  cut(g, gold, 'M -13 5 L 11 -5 L 24 -15 L 31 -16 L 36 -13 L 29 -14 L 24 -13 L 14 -4 Z');
  cut(g, 0x8f9691, 'M -11 13 L 14 -1 L 31 -4 L 37 -3 L 30 -3 L 14 1 Z');
  g.beginFill(paper).drawCircle(13,-3,1.4).endFill();
}
