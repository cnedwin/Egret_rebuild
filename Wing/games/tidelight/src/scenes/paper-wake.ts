import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

type Point = readonly [number, number];

/** The folded egret is part of the first sheet, outside the optical grid.
 * All facets share a single static drawing. No tick or texture upload per fold. */
export function mountPaperWake(game: PlayGame, wing: WingContext, layer: Sprite) {
  const wake = game.sprite(undefined, layer);
  const folded = game.sprite(g => {
    function cut(c: number, origin: Point, ...corners: Point[]) {
      g.beginFill(c).moveTo(...origin);
      for (const v of corners) g.lineTo(...v);
      g.lineTo(...origin).endFill();
    }
    // Tail to beak. Use a second, colder face for every valley fold.
    cut(0x254471, [9, 40], [34, 39], [66, 19], [47, 50], [30, 53]);
    cut(0x85b9dd, [34, 38], [45, 17], [68, 8], [47, 42]);
    cut(0xb5f0f1, [34, 38], [68, 8], [42, 43]);
    cut(0xede3cd, [9, 35], [33, 37], [48, 46], [33, 46]);
    cut(0x72a5cf, [8, 46], [39, 39], [44, 48]);
    cut(0xfff5d8, [25, 41], [58, 37], [48, 48], [37, 50]);
    cut(0x94cbd5, [25, 41], [47, 46], [37, 50]);
    cut(0xfff8de, [46, 46], [56, 24], [61, 24], [55, 40]);
    cut(0xdaffff, [55, 40], [61, 24], [64, 26]);
    cut(0xffdc93, [56, 24], [65, 24], [79, 30], [61, 28]);
    cut(0xffedc4, [46, 46], [16, 27], [6, 4], [38, 18]);
    cut(0xf7fbfa, [46, 46], [6, 4], [38, 18]);
    cut(0x74b7c0, [46, 46], [19, 21], [28, 36]);
    g.beginFill(0x123661).drawCircle(61, 25.5, 1.1).endFill();
    g.lineStyle(1, 0xffdc8c, .85);
    for (const [x, y] of [[87, 12], [88, 40]]) {
      g.moveTo(x - 2, y).lineTo(x + 2, y).moveTo(x, y - 3).lineTo(x, y + 3);
    }
  }, wake);
  folded.x = 18;
  folded.y = 3;
  folded.touchEnabled = false;
  const stamp = game.text(wing.language === 'en' ? 'Egret 7' : '白鹭 7', {
    x: 59, y: 55, size: 17, color: 0xffedbf, align: 'center', bold: true, stroke: 2.5, strokeColor: 0x0a1840, layer: wake
  });
  stamp.touchEnabled = false;
  return wake;
}
