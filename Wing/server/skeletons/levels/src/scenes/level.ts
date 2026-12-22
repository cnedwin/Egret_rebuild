// A level on the stage: its walls, the player, the pickups, hazards and enemies, and the goal, drawn from the board in
// the state. It reads where the player heads, from the arrows, WASD or the pointer held, has the rules play the moment,
// and shows and sounds what came of it. The core milestone makes the player, the enemies and the levels the game's own:
// a jump and gravity for a platformer, shots for a shooter, pushes for a puzzle, each in the rules first, then drawn.
import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { steer } from '../autoplay.ts';
import { loadData } from '../data.ts';
import { startLevel, step } from '../rules.ts';
import { currentLevel, state, type Thing } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerLevel(wing: WingContext): void {
  // Where the board lies on the stage: its top left corner, and the size of a tile.
  let left = 0;
  let top = 0;
  let size = 32;
  /** What shows each thing that moves or goes. */
  let sprites = new Map<Thing, Sprite>();
  let hud: PlayText | null = null;

  wing.scenes.register('level', {
    label: '关卡',
    icon: '🎮',
    setup(game: PlayGame, w: WingContext) {
      // The creator may open this screen from Wing's list after a game has ended: the next one starts.
      if (state.outcome !== 'playing') loadData(w);
      const level = currentLevel();
      if (!level) {
        void w.scenes.goto('end');
        return;
      }
      startLevel();
      const { map, player, pickups, hazards, enemies, goal } = state.board;
      const columns = Math.max(...map.map(row => row.length));
      size = Math.floor(Math.min(W / columns, (H - 56) / map.length));
      left = (W - columns * size) / 2;
      top = 48 + (H - 48 - map.length * size) / 2;
      game.tiles(
        map.map(row => row.replace(/[^#]/g, '.')),
        { size, x: left, y: top, colors: { '#': 0x3d405b } }
      );
      const square = ({ x, y, half }: Thing, color: number) =>
        game.rect(left + x * size, top + y * size, half * 2 * size, half * 2 * size, color);
      for (const hazard of hazards) square(hazard, 0xe07a5f);
      if (goal) square(goal, 0x81b29a);
      sprites = new Map();
      for (const pickup of pickups) {
        const { x, y, half } = pickup;
        sprites.set(pickup, game.circle(left + x * size, top + y * size, half * size, 0xf2cc8f));
      }
      for (const enemy of enemies) sprites.set(enemy, square(enemy, 0x9b5de5));
      sprites.set(
        player,
        w.tag(square(player, 0xf4f1de), { id: 'player', label: '主角', role: 'player', tunableKeys: ['speed'] })
      );
      hud = game.text('', { x: 16, y: 10, size: 20, retainLastText: true });
      game.text(level.name, { x: W - 16, y: 10, size: 20, align: 'right' });
    },
    update(seconds: number, game: PlayGame, w: WingContext) {
      const { player, enemies } = state.board;
      state.speed = w.tune('speed', state.speed);
      let move = game.keys.axis();
      if (game.pointer.down) {
        const dx = game.pointer.x - (left + player.x * size);
        const dy = game.pointer.y - (top + player.y * size);
        const length = Math.hypot(dx, dy);
        if (length > 4) move = { x: dx / length, y: dy / length };
      }
      // While Wing checks the game, it plays itself: to the pickups, then the goal.
      if (w.autoplay) move = steer(state.board, () => game.random.next());

      const { picked, hurt, goal } = step(seconds, move);
      for (const pickup of picked) {
        const sprite = sprites.get(pickup);
        if (!sprite) continue;
        game.burst(sprite.x, sprite.y, { color: 0xf2cc8f, count: 8 });
        game.remove(sprite);
        game.sfx.play('coin');
        w.emitEvent('hit', '拾取');
      }
      if (hurt) {
        game.flash(0xe07a5f);
        game.sfx.play('hurt');
        w.emitEvent('miss', '受伤');
      }
      if (goal) {
        game.sfx.play('win');
        w.emitEvent('milestone', '到达终点');
      }
      for (const thing of [player, ...enemies]) {
        const sprite = sprites.get(thing);
        if (!sprite) continue;
        sprite.x = left + thing.x * size;
        sprite.y = top + thing.y * size;
      }
      if (hud) hud.text = `第 ${state.level + 1}/${state.levels.length} 关 · 命 ${state.lives} · 分 ${state.score}`;
      // Last, as a change of screen ends the sprites of this one.
      if (state.outcome !== 'playing') void w.scenes.goto('end');
      else if (goal) void w.scenes.goto('level');
    }
  });
}
