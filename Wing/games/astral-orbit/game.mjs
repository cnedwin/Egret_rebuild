// SPDX-License-Identifier: Apache-2.0
// 《星轨幸存者 · Astral Orbit》 — 9:16 Portrait Action Roguelite on Egret 7.0.6
import { wingPlay } from '/runtime/wing-sdk.mjs';

const W = 450;
const H = 800;

let hero, blades, enemies, gems, hpBar, xpBar, topLabel, levelLabel;
let hp, xp, xpNeed, level, kills, spawnTimer, bonusBlades, invulnTimer, over;

await wingPlay({
  width: W,
  height: H,
  background: 0x070a18,
  setup(game, wing) {
    blades = [];
    enemies = [];
    gems = [];
    hp = 100;
    xp = 0;
    xpNeed = 6;
    level = 1;
    kills = 0;
    spawnTimer = 0.4;
    bonusBlades = 0;
    invulnTimer = 0;
    over = false;

    game.music.play({ mood: 'battle', tempo: 132, seed: 21 });
    game.music.intensity = 0.45;

    // Stargrid arena backdrop
    const bg = game.sprite(g => {
      g.beginRadialGradientFill(W / 2, H / 2, 430, [
        { offset: 0, color: 0x111836 },
        { offset: 1, color: 0x050814 }
      ])
        .drawRect(0, 0, W, H)
        .endFill();
      g.lineStyle(1, 0x1e293b, 0.55);
      for (let x = 45; x < W; x += 45) g.moveTo(x, 0).lineTo(x, H);
      for (let y = 50; y < H; y += 50) g.moveTo(0, y).lineTo(W, y);
    });
    wing.tag(bg, { id: 'arena-grid', label: '深空星盘战场', role: 'backdrop' });

    hero = wing.slot2d('astral-core', {
      id: 'astral-hero',
      label: '星核指挥官',
      role: 'hero',
      x: W / 2,
      y: H / 2,
      width: 48,
      height: 48,
      tunableKeys: ['heroSpeed', 'bladeCount', 'orbitSpinSpeed', 'magnetRadius'],
      fallbackDraw: g => {
        g.beginRadialGradientFill(0, 0, 34, [
          { offset: 0, color: 0x38bdf8, alpha: 0.5 },
          { offset: 1, color: 0x38bdf8, alpha: 0 }
        ])
          .drawCircle(0, 0, 34)
          .endFill();
        g.beginFill(0x0ea5e9).moveTo(0, -20).lineTo(17, 14).lineTo(0, 8).lineTo(-17, 14).endFill();
        g.beginFill(0xfef08a).drawCircle(0, -2, 6).endFill();
      }
    });

    for (let i = 0; i < 10; i++) {
      const bl = game.sprite(g => {
        g.beginFill(0xfbbf24).moveTo(0, -13).lineTo(7, 0).lineTo(0, 13).lineTo(-7, 0).endFill();
        g.beginFill(0xfef9c3).drawCircle(0, 0, 3.5).endFill();
      });
      bl.visible = false;
      blades.push(bl);
    }

    hpBar = game.bar({ x: 18, y: 50, width: 180, height: 11, value: 100, max: 100, color: 0x22c55e, back: 0x1e293b });
    xpBar = game.bar({ x: 18, y: 68, width: 414, height: 8, value: 0, max: xpNeed, color: 0x38bdf8, back: 0x1e293b });
    topLabel = game.text('Lv.1 星轨觉醒 · 击破 0', { x: 18, y: 18, size: 18, color: 0xf8fafc, bold: true });
    levelLabel = game.text('单手按住屏幕或方向键走位，星刃自动绞杀虫群', {
      x: W / 2,
      y: H - 34,
      size: 13,
      color: 0x94a3b8,
      align: 'center'
    });

    wing.state({ phase: 'fighting', level, kills, hp });
  },

  update(dt, game, wing) {
    if (over) {
      if (game.keys.pressed('space', 'enter')) game.restart();
      return;
    }

    const heroSpeed = Number(wing.tune('heroSpeed', 225));
    const baseBlades = Math.round(Number(wing.tune('bladeCount', 3)));
    const spinSpeed = Number(wing.tune('orbitSpinSpeed', 4.5));
    const magnet = Number(wing.tune('magnetRadius', 125));
    const swarmRate = Number(wing.tune('swarmRate', 1.3));
    const activeBlades = Math.min(blades.length, baseBlades + bonusBlades);

    // Move hero
    const axis = game.keys.axis();
    let vx = axis.x;
    let vy = axis.y;
    if (game.pointer.down) {
      const dx = game.pointer.x - hero.x;
      const dy = game.pointer.y - hero.y;
      const d = Math.hypot(dx, dy);
      if (d > 8) {
        vx = dx / d;
        vy = dy / d;
      }
    }
    hero.x = Math.max(26, Math.min(W - 26, hero.x + vx * heroSpeed * dt));
    hero.y = Math.max(92, Math.min(H - 48, hero.y + vy * heroSpeed * dt));
    if (Math.hypot(vx, vy) > 0.1) {
      hero.rotation = Math.atan2(vy, vx) * (180 / Math.PI) + 90;
    }

    invulnTimer = Math.max(0, invulnTimer - dt);
    hero.alpha = invulnTimer > 0 ? 0.45 + 0.5 * Math.sin(game.time * 40) : 1;

    // Update orbiting blades
    const orbitR = 68 + Math.min(28, level * 4);
    for (let i = 0; i < blades.length; i++) {
      const b = blades[i];
      if (i >= activeBlades) {
        b.visible = false;
        continue;
      }
      b.visible = true;
      const a = game.time * spinSpeed + (i * Math.PI * 2) / activeBlades;
      b.x = hero.x + Math.cos(a) * orbitR;
      b.y = hero.y + Math.sin(a) * orbitR;
      b.rotation = (a * 180) / Math.PI + 90;
    }

    // Spawn enemies from screen edges
    spawnTimer -= dt * swarmRate * (1 + level * 0.08);
    if (spawnTimer <= 0 && enemies.length < 36) {
      spawnTimer = 0.62;
      const edge = game.random.int(0, 3);
      const ex = edge === 0 ? 12 : edge === 1 ? W - 12 : game.random.int(20, W - 20);
      const ey = edge === 2 ? 92 : edge === 3 ? H - 20 : game.random.int(100, H - 40);
      const elite = kills > 8 && game.random.chance(0.18);
      const foe = Object.assign(game.circle(ex, ey, elite ? 16 : 11, elite ? 0xc084fc : 0xf43f5e), {
        hp: elite ? 3 : 1,
        speed: elite ? 78 : 96 + level * 5
      });
      wing.tag(foe, { label: elite ? '虚空精英母虫' : '暗影蚀虫', role: 'enemy' });
      enemies.push(foe);
    }

    // Update enemies & blade slashes
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      const dx = hero.x - e.x;
      const dy = hero.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      e.x += (dx / d) * e.speed * dt;
      e.y += (dy / d) * e.speed * dt;

      let hitByBlade = false;
      for (let bi = 0; bi < activeBlades; bi++) {
        const b = blades[bi];
        if (Math.hypot(b.x - e.x, b.y - e.y) < 22) {
          hitByBlade = true;
          break;
        }
      }

      if (hitByBlade) {
        e.hp -= 1;
        e.x -= (dx / d) * 18;
        e.y -= (dy / d) * 18;
        if (e.hp <= 0) {
          const gx = e.x,
            gy = e.y;
          game.burst(gx, gy, { color: 0xfb7185, count: 10, speed: 150, life: 0.35, size: 3 });
          game.sfx.play('pop', { pitch: 0.95 + (kills % 5) * 0.08, volume: 0.35 });
          const gem = game.circle(gx, gy, 5.5, 0x38bdf8);
          gems.push(gem);
          game.remove(e);
          enemies.splice(i, 1);
          kills++;
          if (kills % 10 === 0) {
            game.hitStop(0.035);
            game.shake(4, 0.14);
          }
          continue;
        } else {
          game.sfx.play('hit', { volume: 0.3 });
        }
      }

      if (d < 22 && invulnTimer <= 0) {
        hp = Math.max(0, hp - 18);
        invulnTimer = 0.65;
        hpBar.value = hp;
        game.shake(7, 0.2);
        game.flash(0xef4444, 0.12);
        game.sfx.play('hurt');
        wing.emitEvent('miss', `星核受创（剩余生命 ${hp}%）`);
        if (hp <= 0) {
          over = true;
          game.sfx.play('lose');
          topLabel.text = `⚡ 星核陨落 · 本局击破 ${kills} · Lv.${level}`;
          wing.emitEvent('fail', `最终击破 ${kills}，等级 Lv.${level}`);
          game.button('再度出击', { x: W / 2, y: H / 2, width: 170, height: 46, color: 0x0284c7 }, () =>
            game.restart()
          );
          return;
        }
      }
    }

    // XP Crystal Magnet & Level-up
    for (let i = gems.length - 1; i >= 0; i--) {
      const gm = gems[i];
      const dx = hero.x - gm.x;
      const dy = hero.y - gm.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < magnet) {
        gm.x += (dx / d) * 380 * dt;
        gm.y += (dy / d) * 380 * dt;
      }
      if (d < 20) {
        game.remove(gm);
        gems.splice(i, 1);
        xp++;
        game.sfx.play('coin', { pitch: 1.15, volume: 0.28 });
        if (xp >= xpNeed) {
          xp = 0;
          level++;
          xpNeed = Math.round(xpNeed * 1.35 + 2);
          xpBar.max = xpNeed;
          bonusBlades = Math.min(6, Math.floor(level / 2));
          hp = Math.min(100, hp + 15);
          hpBar.value = hp;
          game.hitStop(0.05);
          game.flash(0x38bdf8, 0.14);
          game.sfx.play('powerup');
          game.burst(hero.x, hero.y, { color: 0xfef08a, count: 24, speed: 220, life: 0.55, size: 4 });
          levelLabel.text = `✨ 升至 Lv.${level}！环绕星刃增至 ${Math.min(10, baseBlades + bonusBlades)} 枚！`;
          wing.emitEvent('milestone', `升级至 Lv.${level}，星刃强化！`);
        }
        xpBar.value = xp;
      }
    }

    game.music.intensity = Math.min(1, 0.4 + enemies.length * 0.02);
    topLabel.text = `Lv.${level} 星轨觉醒 · 击破 ${kills}`;
    wing.state({ phase: 'fighting', level, kills, hp, enemiesCount: enemies.length, activeBlades });
  }
});
