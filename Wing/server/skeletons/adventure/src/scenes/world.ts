// The world: the places, the roads between them and where the hero is. Tapping a linked place goes there; a place
// with a foe starts a fight. Later systems (towns, shops, dialogue) add their own scenes reached from here.
import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { rest, travel } from '../rules.ts';
import { place, state } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerWorld(wing: WingContext): void {
  let hero: Sprite | null = null;
  let hud: PlayText | null = null;
  let log: PlayText | null = null;

  wing.scenes.register('world', {
    label: '世界',
    icon: '🗺️',
    setup(game: PlayGame, w: WingContext) {
      game.rect(W / 2, H / 2, W, H, 0x22333b);
      game.sprite(graphics => {
        graphics.lineStyle(6, 0x5e6b52, 0.9);
        for (const from of state.places) {
          for (const id of from.links) {
            const to = place(id);
            if (to && from.id < to.id) graphics.moveTo(from.x, from.y).lineTo(to.x, to.y);
          }
        }
      });
      for (const entry of state.places) {
        const spot = game.circle(entry.x, entry.y, 26, entry.foe ? 0x9a6b4f : 0x6a994e);
        w.tag(spot, { id: `place-${entry.id}`, label: entry.name, role: 'place' });
        game.text(entry.name, { x: entry.x, y: entry.y + 30, size: 16, align: 'center', layer: 'world' });
        game.onTap(spot, () => {
          if (entry.id === state.place && entry.id === state.places[0]?.id) {
            rest();
            game.toast('在村里休息，体力恢复了');
            return;
          }
          const result = travel(entry.id);
          if (result === 'fight') void w.scenes.goto('battle');
          else if (result === 'moved') game.sfx.play('pop');
          else game.toast('只能走到相连的地方');
        });
      }
      const here = place(state.place);
      hero = game.circle(here?.x || 0, (here?.y || 0) - 34, 12, 0xf2e8cf);
      hud = game.text('', { x: 16, y: 12, size: 20, retainLastText: true });
      log = game.text('', { x: 16, y: H - 110, size: 15, color: 0xcad2c5, retainLastText: true });
    },
    update() {
      const here = place(state.place);
      if (hero && here) {
        hero.x += (here.x - hero.x) * 0.2;
        hero.y += (here.y - 34 - hero.y) * 0.2;
      }
      const hp = state.hero;
      if (hud) hud.text = `Lv${hp.level} · 体力 ${hp.hp}/${hp.maxHp} · 金 ${hp.gold} · 任务 ${state.done.length}/${state.quests.length}`;
      if (log) log.text = state.log.join('\n');
    }
  });
}
