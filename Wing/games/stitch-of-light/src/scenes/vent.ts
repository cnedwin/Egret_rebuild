import { createParticleEmitter, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { content, type Vent } from '../data.ts';
import { ventAt } from '../wind.ts';

/** The printed arrows occupy the actual blast corridor. Teeth open before
 * the blast, then scraps peel off in its direction, even in a left-facing vent. */
export function hangVent(game: PlayGame, wing: WingContext, world: Sprite, vent: Vent,
  texture: Parameters<typeof createParticleEmitter>[0]['texture'], elapsed: number) {
  const rule = content.hazards[vent.kind], dir = vent.dir;
  const marks = game.sprite(g => {
    g.lineStyle(2, 0x80452f, .72).moveTo(0, -2).lineTo(rule.length, -2);
    for (let x = 11; x < rule.length - 4; x += 19)
      g.lineStyle(2.8, 0xa63624).moveTo(x - 4, -12).lineTo(x + 2, -8).lineTo(x - 4, -4);
  }, world);
  marks.x = vent.x; marks.y = vent.y; marks.scaleX = dir;
  const gust = game.sprite(g => {
    for (let i = 0; i < 3; i++) {
      const y = -12 - i * 14, reach = rule.length - i * 9;
      g.lineStyle(1.8, 0x78583f, .78).moveTo(2, y).curveTo(reach * .48, y - 9, reach, y - 3);
      g.lineStyle(1.2, 0xffdf95, .94).moveTo(2, y - 2).curveTo(reach * .48, y - 11, reach, y - 5);
    }
  }, world);
  gust.x = vent.x; gust.y = vent.y;
  const body = wing.slot2d('vent', {x: vent.x - dir * 9, y: vent.y - 17, width: 48, height: 38,
    layer: world, role: 'scenery', fallbackDraw() {}});
  body.scaleX = dir;
  const chips = wing.scenes.scope.use(createParticleEmitter({texture, rate: 0, running: false, maxParticles: 20,
    lifetime: [.24, .42], speed: [120, 185], angle: dir > 0 ? [-15, 2] : [178, 195],
    gravity: {x: 0, y: 32}, size: {width: 6, height: 2}, spin: [-100, 140],
    startColor: 0xbc7d4a, endColor: 0xf5c47c, endScale: .32, endAlpha: 0}));
  world.addChild(chips.display);
  chips.x = vent.x + dir * 5; chips.y = vent.y - 18;
  let last = ventAt(vent, elapsed), nextChip = elapsed;
  function update(time: number, dt: number, playerX: number) {
    const pose = ventAt(vent, time), near = Math.abs(playerX - vent.x) < 435;
    const warning = pose.phase === 'warn', blowing = pose.phase === 'blow';
    const opening = warning ? pose.progress : blowing ? 1 : 0;
    body.y = vent.y - 17 - opening * 3;
    body.rotation = -dir * opening * 8;
    marks.alpha = warning ? .42 + pose.progress * .58 : blowing ? .92 : .18;
    gust.visible = blowing;
    gust.scaleX = dir * (game.reducedMotion ? 1 : .92 + .08 * Math.sin(time * 26));
    if (near && pose.phase !== last.phase) {
      if (warning) game.sfx.play('warning');
      if (blowing) game.sfx.play('wind');
    }
    if (blowing && near && dt > 0 && !game.reducedMotion && time >= nextChip) {
      chips.burst(3);
      nextChip = time + .12;
    }
    if (chips.alive) chips.update(dt);
    last = pose;
  }
  return {body, update};
}
