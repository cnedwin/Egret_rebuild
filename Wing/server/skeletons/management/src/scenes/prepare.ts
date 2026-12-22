// Before opening: buying stock and upgrading the shop, then opening the doors.
import type { PlayGame, PlayText } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { buy, capacity, startDay, upgrade } from '../rules.ts';
import { level, state } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerPrepare(wing: WingContext): void {
  let hud: PlayText | null = null;
  let counts: { id: string; text: PlayText }[] = [];

  wing.scenes.register('prepare', {
    label: '备货',
    icon: '📦',
    setup(game: PlayGame, w: WingContext) {
      counts = [];
      game.rect(W / 2, H / 2, W, H, 0x2b2118);
      hud = game.text('', { x: 16, y: 12, size: 20, retainLastText: true });
      game.text('进货', { x: W * 0.3, y: 70, size: 26, align: 'center', bold: true });
      state.items.forEach((entry, index) => {
        const y = 130 + index * 70;
        game.rect(W * 0.3 - 150, y, 40, 40, entry.color);
        counts.push({ id: entry.id, text: game.text('', { x: W * 0.3 - 120, y: y - 12, size: 18, retainLastText: true }) });
        game.button(`买 ${entry.cost}`, { x: W * 0.3 + 120, y, width: 110, height: 44, color: 0x3a6ea5 }, () => {
          game.sfx.play(buy(entry.id) ? 'coin' : 'hurt');
        });
      });
      game.text('升级', { x: W * 0.72, y: 70, size: 26, align: 'center', bold: true });
      state.upgrades.forEach((entry, index) => {
        const y = 130 + index * 70;
        const button = game.button('', { x: W * 0.72, y, width: 260, height: 48, color: 0x6a4c93 }, () => {
          game.sfx.play(upgrade(entry.id) ? 'powerup' : 'hurt');
          button.label.text = `${entry.name} Lv${level(entry.id)} · ${entry.cost * (1 + level(entry.id))}`;
        });
        button.label.text = `${entry.name} Lv${level(entry.id)} · ${entry.cost * (1 + level(entry.id))}`;
      });
      game.button('开门营业', { x: W / 2, y: H - 50, width: 220, height: 56, color: 0xb8342e }, () => {
        startDay();
        void w.scenes.goto('shop');
      });
    },
    update() {
      if (hud) hud.text = `第 ${state.day}/${state.maxDays} 天 · 钱 ${state.money} / 目标 ${state.goal} · 容量 ${capacity()}`;
      for (const count of counts) {
        const entry = state.items.find(item => item.id === count.id);
        count.text.text = `${entry?.name} ×${state.stock[count.id] || 0}  卖 ${entry?.price}`;
      }
    }
  });
}
