import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { steer } from '../autoplay.ts';
import { DEFAULT_FEEL, movePlayer, hurt, pickUp, reachGoal, enterLevel, moveBoars, boarBox, playerBox, overlaps, type Feel, type Input } from '../rules.ts';
import { currentLevel, state } from '../state.ts';
import { backdrop, image, sound, music, C } from '../art.ts';

export function registerLevel(wing: WingContext): void {
  let fox: Sprite, background: Sprite, hud: PlayText, hint: PlayText, progress: Sprite;
  let berries: { id: string; x: number; y: number; body: Sprite }[] = [];
  let boarSprites: Sprite[] = [];
  let clock = 0, jumpHeld = false, landedAt = -10, transitioning = false;
  wing.scenes.register('level', {
    label: '落叶小径', icon: '🍁',
    async setup(game, w) {
      transitioning = false; clock = 0; jumpHeld = false; landedAt = -10;
      const level = currentLevel();
      if (!level?.available) { void w.scenes.goto('future'); return; }
      enterLevel(); boarSprites = [];
      fox = w.slot2d('fox', { x: state.player.x, y: state.player.y - 8, width: 80, height: 62,
        label: '小狐狸', role: 'player', tunableKeys: ['speed', 'jump', 'gravity'], fallbackDraw: () => {} });
      if (!w.asset('fox')) await image(game, w, 'fox', 0, 0, 80, 62, fox);
      background = await backdrop(game, w); berries = [];
      for (const p of level.platforms) {
        const ground = p.h > 100;
        const count = ground ? Math.ceil(p.w / 480) : 1;
        for (let i = 0; i < count; i++) {
          const width = ground ? Math.min(480, p.w - i * 480) : p.w;
          const height = ground ? 160 : 54;
          // Source image has transparent breathing room above the moss surface.
          await image(game, w, 'platform', p.x + i * 480 + width / 2, p.y + height * 0.25, width + 1, height);
        }
      }
      for (const s of level.spikes) {
        const body = await image(game, w, 'thorns', s.x + s.w / 2, s.y + s.h / 2 - 2, s.w + 12, s.h + 10);
        w.tag(body, { id: `thorns-${s.x}`, label: '尖刺 · 跳过去', role: 'hazard' });
      }
      for (const f of level.fruits) {
        if (state.collected.includes(f.id)) continue;
        const body = await image(game, w, 'berry', f.x, f.y, 34, 34);
        berries.push({ ...f, body }); w.tag(body, { id: `fruit-${f.id}`, label: '秋果', role: 'pickup' });
      }
      for (const b of state.boars) {
        const body = await image(game, w, 'boar', b.x, b.y - 6, 84, 55);
        boarSprites.push(body);
        w.tag(body, { id: 'boar-' + boarSprites.length, label: '巡逻野猪 · 提前跳过', role: 'hazard', tunableKeys: ['boarSpeed'] });
        game.rect((b.left + b.right) / 2, b.y + 19, b.right - b.left, 2, C.gold).alpha = 0.35;
        game.text('野猪出没 · 观察再跳', { x: (b.left + b.right) / 2, y: b.y - 86, align: 'center', size: 15, color: C.gold, layer: 'world' });
      }
      await image(game, w, 'gate', level.goal.x, level.goal.y - 78, 150, 164);
      game.text('林间出口', { x: level.goal.x, y: 240, align: 'center', size: 22, color: C.gold, layer: 'world' });
      game.toFront(fox);
      game.rect(480, 37, 960, 74, C.dark, game.ui).alpha = 0.92;
      game.text('秋林拾光', { x: 26, y: 15, size: 28, bold: true, color: C.cream });
      game.text(`${['一', '二', '三'][state.level]} · ${level.name}`, { x: 209, y: 24, size: 17, color: C.muted });
      hud = game.text('', { x: 930, y: 19, size: 22, align: 'right', color: C.gold });
      game.rect(480, 72, 960, 3, 0x2a4c4a, game.ui);
      progress = game.rect(0, 72, 960, 3, C.gold, game.ui); progress.x = -480;
      hint = game.text('← → / A D 奔跑    空格跳跃 · 长按跳得更高', { x: 480, y: 89, size: 17, align: 'center', color: C.cream });
      game.text('摘果子，越过尖刺，走向灯光。', { x: 120, y: 277, size: 18, color: C.gold, layer: 'world' });
      game.touchButton('←', { x: 53, y: 492, key: 'left', radius: 30, color: C.dark, always: true });
      game.touchButton('→', { x: 127, y: 492, key: 'right', radius: 30, color: C.dark, always: true });
      game.touchButton('跳', { x: 896, y: 487, key: 'space', radius: 35, color: C.orange, always: true });
      music(game);
    },
    update(seconds, game, w) {
      if (transitioning || !fox || state.outcome !== 'playing') return;
      const dt = Math.min(seconds, 0.06); clock += dt; state.elapsed += dt;
      const feel: Feel = { ...DEFAULT_FEEL };
      for (const key of Object.keys(feel) as (keyof Feel)[]) feel[key] = w.tune(key, feel[key]);
      const pointer = game.pointer;
      let move = game.keys.axis().x;
      let held = game.keys.down('space', 'up', 'w', 'pad:a');
      // Mouse also operates the same visible controls. Touch keeps independent contacts via the engine.
      if (pointer.down && pointer.y > 452) {
        if (pointer.x < 88) move = -1;
        else if (pointer.x < 170) move = 1;
        else if (pointer.x > 845) held = true;
      }
      let input: Input = { move, jump: held && !jumpHeld, held }; jumpHeld = held;
      moveBoars(dt, feel, w.tune('boarSpeed', 76));
      if (w.autoplay) {
        const scenario = new URLSearchParams(globalThis.location?.search || '').get('autoplayCase');
        input = steer(scenario === 'lose' ? 'lose' : scenario === 'win' ? 'win' : 'hurt', feel, w.tune('boarSpeed', 76));
      }
      state.boars.forEach((b, i) => { const body = boarSprites[i]; body.x = b.x; body.y = b.y - 6 + Math.sin(clock * 13) * 1.1; body.scaleX = b.facing; });
      const result = movePlayer(dt, input, feel), p = state.player;
      if (result.jumped) { sound(game, 'jump'); w.emitEvent('hit', '小狐狸起跳'); }
      if (result.landed) { landedAt = clock; game.burst(p.x, p.y + 21, { color: C.gold, count: 4, speed: 30, life: 0.25 }); }
      for (const f of berries) {
        if (state.collected.includes(f.id)) continue;
        f.body.y = f.y + Math.sin(clock * 3 + f.x) * 3;
        if (Math.abs(p.x - f.x) < 32 && Math.abs(p.y - f.y) < 38 && pickUp(f.id)) {
          f.body.visible = false; sound(game, 'coin');
          game.burst(f.x, f.y, { color: C.gold, count: 8, speed: 75, life: 0.4 });
          w.emitEvent('hit', '摘到秋果', { picked: state.picked });
        }
      }
      const boarHit = state.boars.some(b => overlaps(playerBox(), boarBox(b)));
      const dangerous = boarHit || currentLevel().spikes.some(s => overlaps(playerBox(), s)) || p.y > 650;
      if (dangerous && hurt()) {
        sound(game, 'hurt'); game.flash(0xc3583d); w.emitEvent('miss', boarHit ? '撞到野猪' : '碰到尖刺或跌落', { lives: state.lives });
        hint.text = boarHit ? '野猪会来回巡逻，观察朝向后提前跳过。' : '已摘的果子还在，试着提前起跳。';
        if (state.lives <= 0) { transitioning = true; void w.scenes.goto('end'); return; }
      }
      const stretch = !p.grounded ? 1.04 : clock - landedAt < 0.12 ? 0.86 : 1;
      fox.x = p.x; fox.y = p.y - 8 + (p.grounded ? Math.sin(clock * (Math.abs(p.vx) > 10 ? 19 : 3)) * 1.5 : 0);
      fox.scaleX = p.facing * (2 - stretch); fox.scaleY = stretch;
      fox.rotation = !p.grounded ? Math.max(-7, Math.min(7, p.vy / 80)) * p.facing : 0;
      fox.alpha = p.safe > 0 && Math.floor(clock * 12) % 2 ? 0.45 : 1;
      game.view.x = Math.max(0, Math.min(Math.max(0, currentLevel().width - 960), p.x - 300));
      background.x = 480 + game.view.x; // Static framing of the layered forest backdrop.
      progress.scaleX = Math.max(0.01, p.x / currentLevel().width);
      progress.x = progress.scaleX * 480;
      hud.text = `${'♥'.repeat(state.lives)}${'♡'.repeat(Math.max(0, w.tune('lives', 3) - state.lives))}    秋果 ${state.picked} / ${state.levels.reduce((n, l) => n + l.fruits.length, 0)}`;
      if (clock > 8 && !state.hits) hint.alpha = 0.4;
      if (Math.abs(p.x - currentLevel().goal.x) < 45 && p.grounded) {
        const name = currentLevel().name;
        const finished = reachGoal(); sound(game, 'win'); w.emitEvent('milestone', '穿过' + name, { clearedLevels: state.clearedLevels });
        transitioning = true; void w.scenes.goto(finished ? 'end' : 'level');
      }
    }
  });
}
