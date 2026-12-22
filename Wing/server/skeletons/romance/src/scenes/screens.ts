// The screens around the days: the title, and the festival at the end, where the player confesses to the person they
// know best and hears her answer, with the record of the endings seen.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { startGame } from '../rules.ts';
import { personOf, state } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerScreens(wing: WingContext): void {
  wing.scenes.register('title', {
    pause: false,
    front: true,
    label: '标题',
    icon: '💌',
    setup(game: PlayGame, w: WingContext) {
      // Returning from the pause menu bypasses the end screen. Every route through the title starts a fresh run.
      loadData(w);
      game.rect(W / 2, H / 2, W, H, 0x22223b);
      game.text('心动选修课', { x: W / 2, y: H * 0.22, size: 56, align: 'center', bold: true });
      game.text(`${state.days} 天后的星空祭之前，认识一个人，把心意告诉她`, {
        x: W / 2,
        y: H * 0.22 + 78,
        size: 20,
        align: 'center',
        color: 0xf2e9e4
      });
      const { plays, endings } = state.record;
      if (plays) {
        game.text(`玩过 ${plays} 次 · 看到 ${endings.length}/${state.people.length} 个结局`, {
          x: W / 2,
          y: H * 0.22 + 114,
          size: 18,
          align: 'center',
          color: 0x9a8c98
        });
      }
      game.button('开学', { x: W / 2, y: H * 0.72, width: 200, height: 56, color: 0xc9184a }, () => {
        game.sfx.play('click');
        startGame();
        void w.scenes.goto('day');
      });
    }
  });

  wing.scenes.register('end', {

    pause: false,
    label: '星空祭',
    icon: '🌌',
    setup(game: PlayGame, w: WingContext) {
      const ending = state.ending;
      const person = personOf(ending?.person ?? '');
      const yes = Boolean(ending?.yes);
      w.emitEvent(yes ? 'win' : 'fail', yes ? `${person?.name ?? ''}答应了` : '星空祭一个人看星星');
      game.rect(W / 2, H / 2, W, H, 0x10002b);
      game.text('星空祭', { x: W / 2, y: H * 0.16, size: 52, align: 'center', bold: true });
      game.text(
        yes
          ? `你向${person?.name ?? ''}说出了心意。\n她答应了。`
          : person
            ? `你向${person.name}说出了心意。\n她说，再给彼此一点时间。`
            : '星空祭，你一个人看了星星。',
        { x: W / 2, y: H * 0.16 + 80, size: 24, align: 'center', color: 0xf2e9e4 }
      );
      game.text(`说过 ${state.talks} 次话 · 送出 ${state.gifted} 件礼物`, {
        x: W / 2,
        y: H * 0.62,
        size: 18,
        align: 'center',
        color: 0x9a8c98
      });
      game.button('再来一次', { x: W / 2, y: H * 0.82, width: 200, height: 56, color: 0xc9184a }, () => {
        void w.scenes.goto('title');
      });
    }
  });
}
