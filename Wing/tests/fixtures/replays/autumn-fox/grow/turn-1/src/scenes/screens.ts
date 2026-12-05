import type { WingContext } from '@egret/wing/runtime';
import type { PlayGame } from '@egret/2d';
import { loadData } from '../data.ts';
import { state } from '../state.ts';
import { backdrop, image, sound, C } from '../art.ts';

function portrait(game: PlayGame, w: WingContext, x: number, y: number, width: number, height: number): void {
  // Rebind the replaceable character before awaiting scenery. Wing keeps its
  // animation holder between scenes, while the previous display tree is disposed.
  const fox = w.slot2d('fox', { x, y, width, height, layer: game.ui,
    label: '小狐狸', role: 'player', fallbackDraw: () => {} });
  if (!w.asset('fox')) void image(game, w, 'fox', 0, 0, width, height, fox);
}

export function registerScreens(wing: WingContext): void {
  let leaving = false;
  wing.scenes.register('title', {
    label: '秋林入口', icon: '🍂',
    async setup(game, w) {
      leaving = false; portrait(game, w, 720, 362, 205, 156); await backdrop(game, w);
      await image(game, w, 'platform', 480, 504, 1010, 200);
      await image(game, w, 'berry', 826, 392, 48, 48);
      game.text('一只小狐狸，一路秋日光。', { x: 75, y: 156, size: 18, color: C.gold });
      game.text('秋林拾光', { x: 70, y: 191, size: 66, bold: true, color: C.cream });
      game.text('奔跑 · 跳跃 · 摘果子', { x: 76, y: 278, size: 23, color: C.cream });
      game.text('方向键 / A D 移动，空格跳跃\n也可以按住下方的方向和跳跃按钮', { x: 77, y: 320, size: 17, color: C.muted });
      game.button('走进秋林  →', { x: 183, y: 423, width: 216, height: 54, color: C.orange, textColor: C.cream, size: 23 }, () => {
        if (leaving) return; leaving = true; sound(game, 'click'); void w.scenes.goto('level');
      });
      game.text('三段旅程 · 躲过野猪，循光归家', { x: 77, y: 473, size: 15, color: C.muted });
    },
    update(_dt, game, w) {
      if (!leaving && game.keys.pressed('space', 'enter')) { leaving = true; sound(game, 'click'); void w.scenes.goto('level'); }
    }
  });
  wing.scenes.register('end', {
    label: '旅程结果', icon: '🏁',
    async setup(game, w) {
      leaving = false; portrait(game, w, 480, 173, 125, 96); await backdrop(game, w);
      const won = state.outcome === 'won';
      w.emitEvent(won ? 'win' : 'fail', won ? '三片秋林全部通关' : '生命耗尽');
      sound(game, won ? 'win' : 'lose');
      game.text(won ? '把秋光带回家' : '歇一歇，再出发', { x: 480, y: 245, size: 45, bold: true, align: 'center', color: C.cream });
      game.text(won ? '穿过三片秋林，你把温暖的秋光带回了家。' : '这次旅程结束了，秋林依然等着你。', { x: 480, y: 307, size: 20, align: 'center', color: C.muted });
      game.text(`收获秋果 ${state.picked}  ·  通过 ${state.clearedLevels} 关`, { x: 480, y: 347, size: 24, align: 'center', color: C.gold });
      game.button('再跑一次', { x: 480, y: 414, width: 206, height: 53, color: C.orange, textColor: C.cream, size: 23 }, () => {
        if (leaving) return; leaving = true; loadData(w); sound(game, 'click'); void w.scenes.goto('level');
      });
    },
    update(_dt, game, w) {
      if (!leaving && game.keys.pressed('enter', 'space')) { leaving = true; loadData(w); void w.scenes.goto('level'); }
    }
  });
  wing.scenes.register('future', {
    label: '后续旅程', icon: '🌲',
    async setup(game, w) {
      portrait(game, w, 800, 440, 80, 62);
      await backdrop(game, w);
      game.text('秋林深处，还有小路', { x: 480, y: 163, size: 43, align: 'center', bold: true, color: C.cream });
      game.text('落叶小径 · 摘果起步\n林间坡地 · 跃上高台，避开野猪\n暮色归途 · 越过断桥，循灯回家', { x: 480, y: 245, size: 22, align: 'center', color: C.muted });
      game.button('回到秋林入口', { x: 480, y: 445, width: 220, height: 50, color: C.orange, textColor: C.cream }, () => { loadData(w); void w.scenes.goto('title'); });
    },
    update(_dt, game, w) { if (game.keys.pressed('escape', 'enter')) { loadData(w); void w.scenes.goto('title'); } }
  });
}
