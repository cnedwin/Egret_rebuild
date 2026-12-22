// The play, on one screen, drawn from the state every frame.
// STAND-IN: a dot to tap until the bar is full, before the time runs out. It only gives the screens, the rules and the
// self-play something to run on, and nothing of it is meant to stay: put what the game is here. Keep how it is wired:
// one function for what the player does, which asks the rules first, then shows and sounds what came of it; and the
// result shown once the rules say how the run ended.
import type { PlayBar, PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { act, tick } from '../rules.ts';
import { state } from '../state.ts';
import { H, W } from '../stage.ts';

const GOLD = 0xf2cc8f;

let dot: Sprite | null = null;

/** What the player does, by a finger, a key or the self-play. */
export function press(game: PlayGame, w: WingContext): void {
  if (!dot || !act()) return;
  game.sfx.play('pop');
  game.burst(dot.x, dot.y, { color: GOLD, count: 8 });
  dot.scaleX = 1.12;
  dot.scaleY = 1.12;
  game.tween(dot).to({ scaleX: 1, scaleY: 1 }, 0.16, 'backOut');
  w.emitEvent('hit', w.text('act'));
  // What Continue on the title comes back to. A game of quick actions saves at a turn, a wave or a level instead.
  w.progress.save('auto', state);
}

export function registerPlay(wing: WingContext): void {
  let time: PlayText | null = null;
  let bar: PlayBar | null = null;
  let amount: PlayText | null = null;
  let hint: PlayText | null = null;

  wing.scenes.register('play', {
    label: '玩法',
    icon: '🎮',
    // Draws the run as it stands: Continue comes back into one, and Wing may set the screen up again in the middle of
    // one. A run that has ended is followed by the next: the creator may open this screen from Wing's list then too.
    setup(game: PlayGame, w: WingContext) {
      if (state.outcome !== 'playing') loadData(w);
      // The words are written in update: a language chosen in the pause menu shows without setting the screen up again.
      // The right of the top row is the pause button's.
      time = game.text('', { x: 24, y: 20, size: 24, retainLastText: true });
      bar = game.bar({ x: 24, y: 68, width: W - 48, height: 14, value: state.amount, max: state.goal, color: GOLD });
      dot = game.circle(W / 2, H / 2, Math.min(W, H) * 0.16, GOLD);
      amount = game.text('', {
        layer: dot,
        size: 32,
        align: 'center',
        baseline: 'middle',
        bold: true,
        color: 0x1d1e2c,
        retainLastText: true
      });
      w.tag(dot, { id: 'dot', label: '占位圆圈', role: 'prop', tunableKeys: ['goal', 'seconds'] });
      // The name is what a screen reader reads of it.
      game.onTap(dot, () => press(game, w), { name: w.text('act') });
      hint = game.text('', { x: W / 2, y: H * 0.86, size: 20, align: 'center', color: 0xd8d4c8 });
    },
    update(seconds: number, game: PlayGame, w: WingContext) {
      if (game.keys.pressed('space')) press(game, w);
      tick(seconds);
      if (time) time.text = w.text('timeLeft', { n: Math.ceil(state.timeLeft) });
      if (bar) bar.value = state.amount;
      if (amount) amount.text = `${state.amount} / ${state.goal}`;
      if (hint) hint.text = w.text('hint');
      if (state.outcome === 'playing' || w.scenes.current !== 'play') return;
      game.sfx.play(state.outcome === 'won' ? 'win' : 'lose');
      w.progress.save('auto', state);
      void w.scenes.goto('end');
    }
  });
}
