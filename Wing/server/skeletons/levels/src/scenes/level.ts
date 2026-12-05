// A level: walls from the level's map, the player, pickups, hazards, patrolling enemies and the goal. The player moves
// with the arrows, WASD or by holding the pointer. The core milestone makes the player, the enemies and the levels
// the game's own: a jump and gravity for a platformer, shots for a shooter, pushes for a puzzle.
import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { steer } from '../autoplay.ts';
import { hurt, pickUp, reachGoal } from '../rules.ts';
import { currentLevel, state } from '../state.ts';
import { H, W } from '../stage.ts';

interface Enemy {
  body: Sprite;
  dir: number;
}

export function registerLevel(wing: WingContext): void {
  let player: Sprite | null = null;
  let start = { x: 0, y: 0 };
  let pickups: Sprite[] = [];
  let hazards: Sprite[] = [];
  let enemies: Enemy[] = [];
  let goal: Sprite | null = null;
  let walls: ReturnType<PlayGame['tiles']> | null = null;
  let hud: PlayText | null = null;
  let safeFor = 0;
  let size = 32;

  wing.scenes.register('level', {
    label: '关卡',
    icon: '🎮',
    setup(game: PlayGame, w: WingContext) {
      const level = currentLevel();
      if (!level) {
        void w.scenes.goto('end');
        return;
      }
      pickups = [];
      hazards = [];
      enemies = [];
      const rows = level.map;
      const columns = Math.max(...rows.map(row => row.length));
      size = Math.floor(Math.min(W / columns, (H - 56) / rows.length));
      const left = (W - columns * size) / 2;
      const top = 48 + (H - 48 - rows.length * size) / 2;
      walls = game.tiles(
        rows.map(row => row.replace(/[^#]/g, '.')),
        { size, x: left, y: top, colors: { '#': 0x3d405b } }
      );
      rows.forEach((row, r) => {
        [...row].forEach((cell, c) => {
          const x = left + (c + 0.5) * size;
          const y = top + (r + 0.5) * size;
          if (cell === 'P') start = { x, y };
          if (cell === 'o') pickups.push(game.circle(x, y, size * 0.2, 0xf2cc8f));
          if (cell === 'x') hazards.push(game.rect(x, y, size * 0.7, size * 0.7, 0xe07a5f));
          if (cell === 'e') enemies.push({ body: game.rect(x, y, size * 0.6, size * 0.6, 0x9b5de5), dir: 1 });
          if (cell === 'G') goal = game.rect(x, y, size * 0.8, size * 0.8, 0x81b29a);
        });
      });
      player = w.tag(game.rect(start.x, start.y, size * 0.6, size * 0.6, 0xf4f1de), {
        id: 'player',
        label: '主角',
        role: 'player',
        tunableKeys: ['speed']
      });
      hud = game.text('', { x: 16, y: 10, size: 20 });
      game.text(level.name, { x: W - 16, y: 10, size: 20, align: 'right' });
      safeFor = 1;
    },
    update(seconds: number, game: PlayGame, w: WingContext) {
      if (!player || !walls) return;
      const speed = w.tune('speed', 4) * size;
      let move = game.keys.axis();
      if (game.pointer.down) {
        const dx = game.pointer.x - player.x;
        const dy = game.pointer.y - player.y;
        const length = Math.hypot(dx, dy);
        if (length > 4) move = { x: dx / length, y: dy / length };
      }
      // While Wing checks the game, it plays itself: toward the pickups, then the goal.
      if (w.autoplay) move = steer(player, pickups.length ? pickups : goal ? [goal] : [], seconds, game);
      player.x += move.x * speed * seconds;
      const pushX = walls.pushOut(player);
      if (pushX) player.x += pushX.x;
      player.y += move.y * speed * seconds;
      const pushY = walls.pushOut(player);
      if (pushY) player.y += pushY.y;

      for (const enemy of enemies) {
        enemy.body.x += enemy.dir * speed * 0.5 * seconds;
        if (walls.pushOut(enemy.body)) {
          enemy.dir = -enemy.dir;
          enemy.body.x += enemy.dir * 2;
        }
      }
      const picked = game.hits(player, pickups);
      if (picked) {
        pickups = pickups.filter(entry => entry !== picked);
        game.burst(picked.x, picked.y, { color: 0xf2cc8f, count: 8 });
        game.remove(picked);
        game.sfx.play('coin');
        pickUp();
        w.emitEvent('hit', '拾取');
      }
      safeFor -= seconds;
      const danger = game.hits(player, [...hazards, ...enemies.map(enemy => enemy.body)]);
      if (danger && safeFor <= 0) {
        game.flash(0xe07a5f);
        game.sfx.play('hurt');
        w.emitEvent('miss', '受伤');
        safeFor = 1;
        player.x = start.x;
        player.y = start.y;
        if (hurt()) void w.scenes.goto('end');
      }
      if (goal && game.overlaps(player, goal) && w.scenes.current === 'level') {
        game.sfx.play('win');
        w.emitEvent('milestone', '到达终点');
        reachGoal();
        goal = null;
        void w.scenes.goto(state.outcome === 'won' ? 'end' : 'level');
      }
      if (hud) hud.text = `第 ${state.level + 1}/${state.levels.length} 关 · 命 ${state.lives} · 分 ${state.score}`;
    }
  });
}
