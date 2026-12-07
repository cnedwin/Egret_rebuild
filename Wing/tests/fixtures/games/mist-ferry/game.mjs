// SPDX-License-Identifier: Apache-2.0
// 《雾渡 · Mist Ferry》 — Powered by Egret Engine 7.0.6 & Wing Causal Stage SDK
import { wingPlay } from '/runtime/wing-sdk.mjs';

const W = 960;
const H = 540;

let boat, beast, beastRipple, bellWave, dock, fogVeils, reefs, passengers;
let hudText, subText, bellCooldown, revealTimer, beastTarget, beastChasing, beastWarnTimer;
let rescued, totalPassengers, ended, ringsCount;

await wingPlay({
  width: W,
  height: H,
  background: 0x07151f,
  setup(game, wing) {
    reefs = [];
    passengers = [];
    fogVeils = [];
    bellCooldown = 0;
    revealTimer = 0;
    beastTarget = { x: 640, y: 260 };
    beastChasing = 0;
    beastWarnTimer = 0;
    rescued = 0;
    totalPassengers = 3;
    ended = false;
    ringsCount = 0;

    game.sfx.define('bronze-bell', [
      { wave: 'sine', from: 528, to: 524, seconds: 0.48, volume: 0.45 },
      { wave: 'triangle', from: 1056, to: 790, seconds: 0.35, volume: 0.22 }
    ]);
    game.sfx.define('water-omen', [{ wave: 'sine', from: 135, to: 82, seconds: 0.35, volume: 0.42 }]);
    game.music.play({ mood: 'mystery', tempo: 92, seed: 12 });
    game.music.intensity = 0.3;

    // Deep ink river backdrop
    const river = game.sprite(g => {
      g.beginLinearGradientFill(0, 0, W, H, [
        { offset: 0, color: 0x06131c },
        { offset: 0.5, color: 0x0b2230 },
        { offset: 1, color: 0x071824 }
      ])
        .drawRect(0, 0, W, H)
        .endFill();
      // Start pier (left)
      g.beginFill(0x334155).drawRoundRect(16, 232, 74, 76, 8).endFill();
      g.beginFill(0xf59e0b, 0.8).drawCircle(80, 244, 5).drawCircle(80, 296, 5).endFill();
    });
    wing.tag(river, { id: 'ink-river', label: '寒江水道', role: 'backdrop' });

    // Destination Lighthouse Dock (right)
    dock = game.sprite(g => {
      g.beginRadialGradientFill(0, 0, 74, [
        { offset: 0, color: 0xfbbf24, alpha: 0.48 },
        { offset: 1, color: 0xfbbf24, alpha: 0 }
      ])
        .drawCircle(0, 0, 74)
        .endFill();
      g.beginFill(0x475569).drawRoundRect(-28, -42, 56, 84, 10).endFill();
      g.beginFill(0xfef08a).drawCircle(0, 0, 13).endFill();
    });
    dock.x = 896;
    dock.y = 270;
    wing.tag(dock, { id: 'harbor-beacon', label: '对岸灯楼渡口', role: 'goal' });

    // Hidden rocky reefs (dim until revealed by bronze bell!)
    const reefSpots = [
      [280, 170, 32],
      [320, 380, 36],
      [490, 265, 38],
      [620, 145, 30],
      [655, 405, 34],
      [760, 255, 28]
    ];
    for (let i = 0; i < reefSpots.length; i++) {
      const [rx, ry, rr] = reefSpots[i];
      const rf = Object.assign(
        game.sprite(g => {
          g.beginFill(0x1e293b).drawCircle(0, 0, rr).endFill();
          g.lineStyle(2, 0x64748b, 0.7).drawCircle(-4, -3, rr * 0.72);
        }),
        { radius: rr }
      );
      rf.x = rx;
      rf.y = ry;
      rf.alpha = 0.12;
      wing.tag(rf, { id: `reef-${i + 1}`, label: `暗礁 #${i + 1}`, role: 'hazard' });
      reefs.push(rf);
    }

    // Stranded lantern passengers on tiny reed islets
    const pSpots = [
      [255, 445],
      [515, 118],
      [725, 392]
    ];
    for (let i = 0; i < pSpots.length; i++) {
      const [px, py] = pSpots[i];
      const p = Object.assign(
        game.sprite(g => {
          g.beginFill(0x365314, 0.85).drawCircle(0, 0, 22).endFill();
          g.beginRadialGradientFill(0, -4, 28, [
            { offset: 0, color: 0x38bdf8, alpha: 0.65 },
            { offset: 1, color: 0x38bdf8, alpha: 0 }
          ])
            .drawCircle(0, -4, 28)
            .endFill();
          g.beginFill(0xe0f2fe).drawCircle(0, -4, 7).endFill();
        }),
        { saved: false }
      );
      p.x = px;
      p.y = py;
      p.alpha = 0.22;
      wing.tag(p, { id: `passenger-${i + 1}`, label: `待渡旅人 #${i + 1}`, role: 'collectible' });
      passengers.push(p);
    }

    // Underwater River Leviathan (水怪)
    beastRipple = game.sprite(g => {
      g.lineStyle(2.5, 0x2dd4bf, 0.75).drawCircle(0, 0, 38);
      g.lineStyle(1.2, 0x5eead4, 0.35).drawCircle(0, 0, 54);
    });
    beastRipple.x = 640;
    beastRipple.y = 260;
    beastRipple.alpha = 0;

    beast = wing.slot2d('river-leviathan', {
      id: 'river-beast',
      label: '雾渊青鳞河灵',
      role: 'enemy',
      x: 640,
      y: 260,
      width: 68,
      height: 68,
      tunableKeys: ['beastAlertSpeed', 'warningLeadSec'],
      fallbackDraw: g => {
        g.beginRadialGradientFill(0, 0, 40, [
          { offset: 0, color: 0x14b8a6, alpha: 0.5 },
          { offset: 1, color: 0x0f766e, alpha: 0 }
        ])
          .drawCircle(0, 0, 40)
          .endFill();
        g.beginFill(0x0f766e, 0.92).drawEllipse(-26, -14, 52, 28).endFill();
        g.beginFill(0x5eead4).drawCircle(14, -5, 3.5).drawCircle(14, 5, 3.5).endFill();
      }
    });
    beast.alpha = 0.16;

    // Expanding golden acoustic wave when ringing the bronze bell
    bellWave = game.sprite(g => {
      g.lineStyle(3, 0xfbbf24, 0.9).drawCircle(0, 0, 48);
    });
    bellWave.visible = false;

    // Ferry Skiff Hero
    boat = wing.slot2d('ferry-skiff', {
      id: 'ferry-boat',
      label: '引航乌篷渡船',
      role: 'hero',
      x: 92,
      y: 270,
      width: 64,
      height: 36,
      tunableKeys: ['boatSpeed', 'bellRevealSec', 'bellRadiusPx'],
      fallbackDraw: g => {
        g.beginRadialGradientFill(22, 0, 46, [
          { offset: 0, color: 0xfbbf24, alpha: 0.45 },
          { offset: 1, color: 0xfbbf24, alpha: 0 }
        ])
          .drawCircle(22, 0, 46)
          .endFill();
        g.beginFill(0x78350f).drawEllipse(-26, -12, 52, 24).endFill();
        g.beginFill(0x451a03).drawRoundRect(-12, -9, 22, 18, 5).endFill();
        g.beginFill(0xfde047).drawCircle(20, 0, 5.5).endFill();
      }
    });

    // Drifting Mist Layers
    for (let i = 0; i < 9; i++) {
      const mist = game.sprite(g => {
        g.beginRadialGradientFill(0, 0, 175, [
          { offset: 0, color: 0xcbd5e1, alpha: 0.24 },
          { offset: 0.65, color: 0x94a3b8, alpha: 0.12 },
          { offset: 1, color: 0x94a3b8, alpha: 0 }
        ])
          .drawCircle(0, 0, 175)
          .endFill();
      });
      mist.x = 180 + ((i * 95) % 680);
      mist.y = 70 + ((i * 110) % 410);
      fogVeils.push({ sprite: mist, vx: (i % 2 === 0 ? 1 : -1) * (10 + (i % 4) * 4) });
    }

    hudText = game.text('渡客 0 / 3 · 按【空格】敲响铜钟照见暗礁与旅人', {
      x: 20,
      y: 16,
      size: 18,
      color: 0xfef08a,
      bold: true
    });
    subText = game.text('钟声能破雾指路，却也会把雾渊里的青鳞河灵引向钟响之处…', {
      x: 20,
      y: 504,
      size: 14,
      color: 0x94a3b8
    });

    game.button('🔔 鸣钟探雾', { x: W - 92, y: 34, width: 136, height: 38, color: 0xb45309, size: 15 }, () => {
      boat.__ringRequested = true;
    });

    wing.state({ phase: 'sailing', rescued, totalPassengers, ringsCount, beastAlert: false });
  },

  update(dt, game, wing) {
    if (ended) {
      if (game.keys.pressed('space', 'enter')) game.restart();
      return;
    }

    const speed = Number(wing.tune('boatSpeed', 165));
    const revealDur = Number(wing.tune('bellRevealSec', 2.8));
    const revealRadius = Number(wing.tune('bellRadiusPx', 290));
    const beastSpeed = Number(wing.tune('beastAlertSpeed', 135));
    const warnLead = Number(wing.tune('warningLeadSec', 0.6));

    // Boat steering (Keyboard axis OR pointer drag)
    const axis = game.keys.axis();
    let vx = axis.x;
    let vy = axis.y;
    if (game.pointer.down && !(game.pointer.x > W - 170 && game.pointer.y < 64)) {
      const dx = game.pointer.x - boat.x;
      const dy = game.pointer.y - boat.y;
      const d = Math.hypot(dx, dy);
      if (d > 10) {
        vx = dx / d;
        vy = dy / d;
      }
    }
    boat.x = Math.max(36, Math.min(W - 36, boat.x + vx * speed * dt));
    boat.y = Math.max(36, Math.min(H - 36, boat.y + vy * speed * dt));
    if (Math.hypot(vx, vy) > 0.08) {
      boat.rotation = Math.atan2(vy, vx) * (180 / Math.PI);
    }

    // Ring the Bronze Bell!
    bellCooldown = Math.max(0, bellCooldown - dt);
    if ((game.keys.pressed('space') || boat.__ringRequested) && bellCooldown <= 0) {
      boat.__ringRequested = false;
      bellCooldown = 0.85;
      revealTimer = revealDur;
      ringsCount++;
      beastTarget = { x: boat.x, y: boat.y };
      beastWarnTimer = warnLead;
      beastChasing = revealDur + 1.8;

      bellWave.visible = true;
      bellWave.x = boat.x;
      bellWave.y = boat.y;
      bellWave.scaleX = 0.2;
      bellWave.scaleY = 0.2;
      bellWave.alpha = 1;
      const targetScale = revealRadius / 48;
      game
        .tween(bellWave)
        .to({ scaleX: targetScale, scaleY: targetScale, alpha: 0 }, 0.75, 'quadOut')
        .call(() => {
          bellWave.visible = false;
        });

      game.sfx.play('bronze-bell');
      game.music.intensity = 0.82;
      subText.text = `🔔 钟声荡开迷雾！当心——水纹正在震颤，${warnLead.toFixed(1)} 秒后河灵将扑向刚才鸣钟的水域！`;
      wing.emitEvent('bell', `第 ${ringsCount} 次鸣钟破雾，惊动河灵`, { x: Math.round(boat.x), y: Math.round(boat.y) });
    }

    revealTimer = Math.max(0, revealTimer - dt);
    const revealFactor = revealTimer > 0 ? Math.min(1, revealTimer / 0.6) : 0;

    // Update drifting mist & visibility around boat/bell
    for (const m of fogVeils) {
      m.sprite.x += m.vx * dt;
      if (m.sprite.x < 100 || m.sprite.x > W - 100) m.vx *= -1;
      const nearBoat = Math.hypot(m.sprite.x - boat.x, m.sprite.y - boat.y) < revealRadius;
      const targetAlpha = revealTimer > 0 && nearBoat ? 0.15 : 0.92;
      m.sprite.alpha += (targetAlpha - m.sprite.alpha) * Math.min(1, dt * 5);
    }

    // Reef visibility & collision
    for (const rf of reefs) {
      const dist = Math.hypot(rf.x - boat.x, rf.y - boat.y);
      const lit = dist < 95 || (revealFactor > 0 && dist < revealRadius + 30);
      rf.alpha += ((lit ? 0.96 : 0.1) - rf.alpha) * Math.min(1, dt * 7);
      if (dist < rf.radius + 16) {
        ended = true;
        game.hitStop(0.08);
        game.shake(9, 0.3);
        game.flash(0xef4444, 0.2);
        game.sfx.play('explosion');
        hudText.text = '💥 渡船触礁搁浅！';
        subText.text = '迷雾太浓时记得适时敲钟看清暗礁 · 按空格或点击按钮重航';
        wing.emitEvent('fail', '浓雾中触礁搁浅');
        game.button('重新启航', { x: W / 2, y: H / 2, width: 180, height: 46, color: 0x0284c7 }, () => game.restart());
        return;
      }
    }

    // Passengers rescue
    for (const p of passengers) {
      if (p.saved) continue;
      const dist = Math.hypot(p.x - boat.x, p.y - boat.y);
      const lit = dist < 110 || (revealFactor > 0 && dist < revealRadius + 45);
      p.alpha += ((lit ? 1 : 0.2) - p.alpha) * Math.min(1, dt * 6);
      if (dist < 34) {
        p.saved = true;
        p.visible = false;
        rescued++;
        game.sfx.play('powerup');
        game.burst(p.x, p.y, { color: 0x38bdf8, count: 18, speed: 170, life: 0.6 });
        hudText.text =
          rescued >= totalPassengers
            ? '✨ 三位渡客全部登船！快驶向右侧金色灯楼靠岸！'
            : `渡客 ${rescued} / ${totalPassengers} 已登船 · 继续搜寻或鸣钟探路`;
        wing.emitEvent('hit', `救起第 ${rescued} 位受困渡客`);
      }
    }

    // Leviathan warning & pursuit logic
    if (beastWarnTimer > 0) {
      beastWarnTimer -= dt;
      beastRipple.x = beast.x;
      beastRipple.y = beast.y;
      beastRipple.alpha = 0.85;
      beastRipple.scaleX = 0.7 + (1 - beastWarnTimer / Math.max(0.1, warnLead)) * 0.8;
      beastRipple.scaleY = beastRipple.scaleX;
      if (beastWarnTimer <= 0) {
        game.sfx.play('water-omen');
      }
    } else {
      beastRipple.alpha *= Math.max(0, 1 - dt * 4);
    }

    if (beastChasing > 0 && beastWarnTimer <= 0) {
      beastChasing -= dt;
      // Hunts toward bell origin, or directly locks onto boat if boat is within 140px!
      const distToBoat = Math.hypot(boat.x - beast.x, boat.y - beast.y);
      const tx = distToBoat < 145 ? boat.x : beastTarget.x;
      const ty = distToBoat < 145 ? boat.y : beastTarget.y;
      const dx = tx - beast.x;
      const dy = ty - beast.y;
      const d = Math.hypot(dx, dy);
      if (d > 6) {
        beast.x += (dx / d) * beastSpeed * dt;
        beast.y += (dy / d) * beastSpeed * dt;
        beast.rotation = Math.atan2(dy, dx) * (180 / Math.PI);
      }
      beast.alpha += (0.92 - beast.alpha) * Math.min(1, dt * 6);
    } else {
      // Idle patrol in the deep channel
      beast.x += Math.cos(game.time * 0.8) * 32 * dt;
      beast.y += Math.sin(game.time * 1.1) * 38 * dt;
      beast.alpha += (0.2 - beast.alpha) * Math.min(1, dt * 3);
      if (revealTimer <= 0) game.music.intensity = 0.32;
    }

    if (Math.hypot(boat.x - beast.x, boat.y - beast.y) < 34) {
      ended = true;
      game.hitStop(0.09);
      game.shake(10, 0.35);
      game.flash(0x14b8a6, 0.24);
      game.sfx.play('lose');
      hudText.text = '🌊 被循声扑来的青鳞河灵掀翻了渡船！';
      subText.text = '秘诀：敲钟后立刻变向驶离原位，利用声东击西甩开水怪';
      wing.emitEvent('fail', '被循钟声而来的河灵追上');
      game.button('再渡一程', { x: W / 2, y: H / 2, width: 180, height: 46, color: 0x0d9488 }, () => game.restart());
      return;
    }

    // Dock victory check
    if (rescued >= totalPassengers && Math.hypot(boat.x - dock.x, boat.y - dock.y) < 52) {
      ended = true;
      game.music.play({ mood: 'triumph', tempo: 112, seed: 5 });
      game.sfx.play('win');
      game.flash(0xfef08a, 0.25);
      game.burst(dock.x, dock.y, { color: 0xfde047, count: 36, speed: 220, life: 0.9 });
      hudText.text = '🏮 平安抵岸！三位渡客全部获救！';
      subText.text = `本局共鸣钟 ${ringsCount} 次 · 按空格再来一局`;
      wing.emitEvent('win', `全员获救平安靠岸（鸣钟 ${ringsCount} 次）`);
      game.button('再渡一局', { x: W / 2, y: H / 2, width: 180, height: 46, color: 0xd97706 }, () => game.restart());
    }

    wing.state({
      phase: ended ? 'ended' : beastChasing > 0 ? 'hunted' : 'sailing',
      rescued,
      totalPassengers,
      ringsCount,
      boatX: Math.round(boat.x),
      boatY: Math.round(boat.y)
    });
  }
});
