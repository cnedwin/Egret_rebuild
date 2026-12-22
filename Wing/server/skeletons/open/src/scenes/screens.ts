// The screens around the play: the title, and the result of a run with the way to another.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { state, type GameState } from '../state.ts';
import { H, W } from '../stage.ts';

/** Starts a run from its beginning, as the title, the result and the self-play do. */
export function begin(w: WingContext): void {
  loadData(w);
  void w.scenes.goto('play');
}

/** Goes back into the saved run; when that one had ended, the play starts the next. */
function resume(_game: PlayGame, w: WingContext): void {
  Object.assign(state, w.progress.load<GameState>('auto'));
  void w.scenes.goto('play');
}

export function registerScreens(wing: WingContext): void {
  wing.scenes.register('title', {
    pause: false,
    // Wing adds Settings and Credits along the foot of the screen, and Continue before them once there is a save. Given
    // `resume`, it makes the first of the row stand out, so `resume` is given only when that one is Continue.
    front: {
      get resume() {
        return wing.progress.latest() ? resume : undefined;
      }
    },
    label: '标题',
    icon: '🎬',
    setup(game: PlayGame, w: WingContext) {
      game.text(w.text('title'), { x: W / 2, y: H * 0.24, size: 56, align: 'center', bold: true });
      game.text(w.text('howTo'), { x: W / 2, y: H * 0.24 + 84, size: 20, align: 'center', color: 0xd8d4c8 });
      w.ui.button(w.text('start'), { x: W / 2, y: H * 0.74, role: 'primary' }, () => begin(w));
    },
    update(_seconds: number, game: PlayGame, w: WingContext) {
      if (game.keys.pressed('space', 'enter')) begin(w);
    }
  });

  wing.scenes.register('end', {
    pause: false,
    label: '结局',
    icon: '🏁',
    setup(game: PlayGame, w: WingContext) {
      const won = state.outcome === 'won';
      // Told here and not as the run ends: Wing forgets the events of a screen as the next one is set up.
      w.emitEvent(won ? 'win' : 'fail', w.text(won ? 'won' : 'lost'));
      game.text(w.text(won ? 'won' : 'lost'), { x: W / 2, y: H * 0.24, size: 56, align: 'center', bold: true });
      game.text(`${state.amount} / ${state.goal}`, { x: W / 2, y: H * 0.24 + 84, size: 26, align: 'center' });
      game.text(w.text('record', state.record), {
        x: W / 2,
        y: H * 0.24 + 128,
        size: 20,
        align: 'center',
        color: 0xd8d4c8
      });
      w.ui.button(w.text('again'), { x: W / 2, y: H * 0.74, role: 'primary' }, () => begin(w));
      w.ui.button(w.text('toTitle'), { x: W / 2, y: H * 0.9, role: 'text' }, () => void w.scenes.goto('title'));
    },
    update(_seconds: number, game: PlayGame, w: WingContext) {
      // Space is the play's key: one press too many there would pass the result unseen.
      if (game.keys.pressed('enter')) begin(w);
    }
  });
}
