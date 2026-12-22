// The screens around the cases: the title, a case closed, and the end.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { nextCase } from '../rules.ts';
import { current, state } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerScreens(wing: WingContext): void {
  wing.scenes.register('title', {
    pause: false,
    front: true,
    label: '标题',
    icon: '📜',
    setup(game: PlayGame, w: WingContext) {
      // Returning from the pause menu bypasses the end screen. Every route through the title starts a fresh run.
      loadData(w);
      game.text('洗冤卷宗', { x: W / 2, y: H * 0.26, size: 56, align: 'center', bold: true });
      game.text(`${state.cases.length} 桩旧案，一案一案地覆检`, {
        x: W / 2,
        y: H * 0.26 + 76,
        size: 22,
        align: 'center',
        color: 0xe8d8c3
      });
      game.button('开卷', { x: W / 2, y: H * 0.7, width: 200, height: 56, color: 0x8c2f39 }, () => {
        game.sfx.play('click');
        void w.scenes.goto('scene');
      });
    }
  });

  wing.scenes.register('closed', {
    label: '结案',
    icon: '🔴',
    setup(game: PlayGame, w: WingContext) {
      w.emitEvent('milestone', `${current()?.title ?? ''} 结案`);
      game.text(`「${current()?.title ?? ''}」结案`, { x: W / 2, y: H * 0.3, size: 44, align: 'center', bold: true });
      game.circle(W / 2, H * 0.52, 46, 0xb03a2e);
      game.text('印', { x: W / 2, y: H * 0.52 - 22, size: 40, align: 'center', bold: true });
      game.button('下一案', { x: W / 2, y: H * 0.8, width: 200, height: 56, color: 0x3a6ea5 }, () => {
        nextCase();
        void w.scenes.goto(state.outcome === 'playing' ? 'scene' : 'end');
      });
    }
  });

  wing.scenes.register('end', {

    pause: false,
    label: '结局',
    icon: '🏁',
    setup(game: PlayGame, w: WingContext) {
      w.emitEvent('win', '诸案皆明');
      game.text('诸案皆明', { x: W / 2, y: H * 0.3, size: 56, align: 'center', bold: true });
      game.text(`结案 ${state.closed} 桩 · 核验 ${state.checks} 次 · 提示 ${state.hintsUsed} 次`, {
        x: W / 2,
        y: H * 0.3 + 76,
        size: 22,
        align: 'center',
        color: 0xe8d8c3
      });
      game.button('从头再来', { x: W / 2, y: H * 0.75, width: 200, height: 56, color: 0x8c2f39 }, () => {
        void w.scenes.goto('title');
      });
    }
  });
}
