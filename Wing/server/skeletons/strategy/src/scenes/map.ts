// The map: the regions, who holds them and the armies in them. The player picks a region of their own, then a linked
// region to move to or attack, and ends the turn. Later systems add their own screens and panels to this one.
import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { aiTurn } from '../ai.ts';
import { endTurn, order } from '../rules.ts';
import { faction, region, state } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerMap(wing: WingContext): void {
  let labels: { id: string; text: PlayText; dot: Sprite; owner: string }[] = [];
  let hud: PlayText | null = null;
  let log: PlayText | null = null;

  wing.scenes.register('map', {
    label: '天下地图',
    icon: '🗺️',
    setup(game: PlayGame, w: WingContext) {
      labels = [];
      game.rect(W / 2, H / 2, W, H, 0x1c2a22);
      // The roads between regions.
      game.sprite(graphics => {
        graphics.lineStyle(4, 0x6b7f5e, 0.8);
        for (const from of state.regions) {
          for (const id of from.links) {
            const to = region(id);
            if (to && from.id < to.id) graphics.moveTo(from.x, from.y).lineTo(to.x, to.y);
          }
        }
      });
      for (const entry of state.regions) {
        const dot = game.circle(entry.x, entry.y, 30, faction(entry.owner)?.color || 0x888888);
        w.tag(dot, { id: `region-${entry.id}`, label: entry.name, role: 'region' });
        const text = game.text('', { x: entry.x, y: entry.y + 34, size: 16, align: 'center', layer: 'world', retainLastText: true });
        labels.push({ id: entry.id, text, dot, owner: entry.owner });
        game.onTap(dot, () => {
          const picked = state.selected ? region(state.selected) : undefined;
          if (entry.owner === state.player && (!picked || !picked.links.includes(entry.id) || picked.owner !== state.player)) {
            state.selected = entry.id;
            game.sfx.play('click');
            return;
          }
          if (!picked) return;
          const result = order(picked.id, entry.id);
          state.selected = null;
          if (result === 'battle') void w.scenes.goto('battle');
          else if (result === 'moved') game.sfx.play('pop');
          else game.toast('只能派兵到相邻的地区，且至少要有 4 名士兵');
        });
      }
      hud = game.text('', { x: 16, y: 12, size: 20, retainLastText: true });
      log = game.text('', { x: 16, y: H - 120, size: 15, color: 0xc9d3e0, retainLastText: true });
      game.button('结束回合', { x: W - 100, y: H - 40, width: 160, height: 48, color: 0x3a6ea5 }, () => {
        endTurn(aiTurn);
        game.sfx.play('coin');
        if (state.winner) void w.scenes.goto('end');
      });
    },
    update(_seconds: number, _game: PlayGame, w: WingContext) {
      for (const label of labels) {
        const entry = region(label.id);
        if (!entry) continue;
        label.text.text = `${entry.name} ${entry.troops}`;
        label.dot.alpha = state.selected === entry.id ? 0.65 : 1;
        // A region that changed hands takes its new owner's colour.
        if (label.owner !== entry.owner) {
          label.owner = entry.owner;
          label.dot.graphics.clear().beginFill(faction(entry.owner)?.color || 0x888888).drawCircle(0, 0, 30).endFill();
        }
      }
      const mine = state.regions.filter(entry => entry.owner === state.player);
      if (hud) {
        hud.text = `第 ${state.turn}/${state.maxTurns} 回合 · ${faction(state.player)?.name} · 城 ${mine.length} · 兵 ${mine.reduce((sum, entry) => sum + entry.troops, 0)}`;
      }
      if (log) log.text = state.log.join('\n');
      if (state.winner && w.scenes.current === 'map') void w.scenes.goto('end');
    }
  });
}
