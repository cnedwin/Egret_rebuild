import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { gold, wine } from './chrome.ts';

/** The printed socket remains visible while the independent artwork lands on it. */
export function sealRow(game: PlayGame, w: WingContext, layer: Sprite, x: number, y: number,
    size: number, earned: number, dark = false, stamp = false) {
  const centers = [-1, 0, 1].map(n => x + n * size * 1.08);
  const color = dark ? gold : wine;
  centers.forEach((cx, i) => {
    const radius = size * .43;
    game.sprite(g => {
      g.lineStyle(size >= 40 ? 1.5 : 1, color, .50);
      for (let point = 0; point <= 10; point++) {
        const angle = -Math.PI / 2 + point * Math.PI / 5;
        const r = point % 2 ? radius * .49 : radius;
        const px = cx + Math.cos(angle) * r, py = y + Math.sin(angle) * r;
        if (!point) g.moveTo(px, py); else g.lineTo(px, py);
      }
    }, layer);
    if (i >= earned) return;
    const mount = game.sprite(undefined, layer);
    mount.x = cx;
    mount.y = y;
    w.slot2d('star-seal', { layer: mount, width: size, height: size, role: 'decoration', fallbackDraw() {} });
    if (!stamp) return;
    // The count and its printed seals agree on the first frame.
    // The sequential press deepens each mark while the player reads the receipt.
    mount.alpha = .72;
    game.after(.09 + .18 * i, () => {
      if (w.scenes.current !== 'result' || !mount.parent) return;
      mount.alpha = 1;
      if (!game.reducedMotion) {
        mount.rotation = i % 2 ? -9 : 9;
        mount.scaleX = mount.scaleY = 1.5;
        game.tween(mount).to({ scaleX: 1, scaleY: 1, rotation: 0 }, .16, 'quadOut');
      }
      game.sfx.play('star', { pitch: [1, 1.125, 1.25][i] });
    });
  });
}
