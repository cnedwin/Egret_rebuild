// SPDX-License-Identifier: Apache-2.0
// 《雪夜神祠 3D · Snow Shrine》 — Powered by Egret Engine 7.0.6 World3D (`play3d`) & Wing SDK
import { wingPlay3d } from '/runtime/wing-sdk.mjs';

let hero, heroLamp, shrines, wisps, warmthBar, titleHud, tipHud;
let litCount, warmth, dashTimer, dashCooldown, finished;

await wingPlay3d({
  width: 960,
  height: 540,
  setup(game, wing) {
    litCount = 0;
    warmth = 100;
    dashTimer = 0;
    dashCooldown = 0;
    finished = false;
    shrines = [];
    wisps = [];

    game.look({
      background: 0x091122,
      sky: 0x1e3a5f,
      ground: 0x0f172a,
      light: 0.34,
      sun: 0x93c5fd,
      sunIntensity: 0.55,
      sunFrom: [6, 12, 8],
      fog: 0.032
    });
    game.weather('snow', { amount: Number(wing.tune('snowAmount', 1.4)) });
    game.music.play({ mood: 'calm', tempo: 96, seed: 9 });
    game.music.intensity = 0.4;

    const floor = game.ground(38, 0xdbeafe);
    wing.tag(floor, { id: 'snow-ground', label: '覆雪山庭地面', role: 'backdrop' });

    // Crimson Torii Gate at entrance
    const pLeft = game.cylinder(0.18, 3.6, 0xb91c1c, { x: -2.1, y: 1.8, z: -2.2 });
    const pRight = game.cylinder(0.18, 3.6, 0xb91c1c, { x: 2.1, y: 1.8, z: -2.2 });
    const beamTop = game.box(5.4, 0.32, 0.42, 0xdc2626, { x: 0, y: 3.65, z: -2.2 });
    const beamSub = game.box(4.6, 0.22, 0.3, 0x991b1b, { x: 0, y: 2.95, z: -2.2 });
    wing.slot3d('shrine-torii-3d', {
      id: 'torii-gate',
      label: '朱红山门鸟居',
      role: 'landmark',
      fallback: () => game.group([pLeft, pRight, beamTop, beamSub], { x: 0, y: 0, z: 0 })
    });

    // Snow-covered pine trees around perimeter
    const pineCoords = [
      [-9, -3],
      [9, -3],
      [-11, -10],
      [11, -10],
      [-7, -16],
      [7, -16],
      [0, -19]
    ];
    pineCoords.forEach(([px, pz], idx) => {
      const trunk = game.cylinder(0.18, 1.2, 0x451a03, { y: 0.6 });
      const c1 = game.cone(1.25, 1.8, 0x1e3a2f, { y: 1.7 });
      const c2 = game.cone(0.95, 1.5, 0xe2e8f0, { y: 2.65 });
      const tree = game.group([trunk, c1, c2], { x: px, y: 0, z: pz });
      wing.tag(tree, { id: `pine-${idx + 1}`, label: `雪松 #${idx + 1}`, role: 'prop' });
    });

    // Traveler Hero with swaying warm lantern
    const cloak = game.cone(0.45, 1.25, 0x1d4ed8, { y: 0.65 });
    const head = game.sphere(0.26, 0xfef3c7, { y: 1.42 });
    const hat = game.cone(0.42, 0.28, 0xf59e0b, { y: 1.68 });
    const flame = game.sphere(0.18, 0xffd166, { x: 0.42, y: 1.15, z: -0.25 });
    flame.glow = 3.2;
    hero = wing.slot3d('lantern-bearer-3d', {
      id: 'lantern-hero',
      label: '提灯雪山旅人',
      role: 'hero',
      tunableKeys: ['walkSpeed', 'dashBoost', 'lampRange'],
      fallback: () => game.group([cloak, head, hat, flame], { x: 0, y: 0, z: 3.5 })
    });

    heroLamp = game.lamp(
      0xffb74d,
      { x: 0, y: 1.8, z: 3.5 },
      {
        intensity: 6.5,
        range: Number(wing.tune('lampRange', 9))
      }
    );

    // 4 Frozen Stone Shrines
    const shrineSpots = [
      { x: -6.5, z: -5.5, name: '西麓风祠' },
      { x: 6.5, z: -6.0, name: '东涧林祠' },
      { x: -5.2, z: -13.2, name: '北崖冰祠' },
      { x: 5.4, z: -13.8, name: '天阶星祠' }
    ];
    shrineSpots.forEach(({ x: sx, z: sz, name: sName }, idx) => {
      const base = game.box(1.3, 1.1, 1.3, 0x475569, { x: sx, y: 0.55, z: sz });
      const core = game.sphere(0.32, 0x38bdf8, { x: sx, y: 1.42, z: sz });
      core.glow = 0.5;
      const roof = game.cone(0.95, 0.55, 0x64748b, { x: sx, y: 2.05, z: sz });
      wing.tag(base, { id: `shrine-${idx + 1}`, label: sName, role: 'goal' });
      shrines.push({ base, core, roof, name: sName, lit: false, x: sx, z: sz });
    });

    // 2 Patrolling Frost Wisps
    const wispRoutes = [
      { cx: 0, cz: -6.5, rx: 5.5, rz: 2.2, phase: 0 },
      { cx: 0, cz: -12.5, rx: 6.2, rz: 2.6, phase: 2.4 }
    ];
    wispRoutes.forEach((w, idx) => {
      const orb = game.sphere(0.42, 0x22d3ee, { x: w.cx, y: 1.1, z: w.cz });
      orb.glow = 2.6;
      orb.opacity = 0.85;
      const lamp = game.lamp(0x06b6d4, { x: w.cx, y: 1.4, z: w.cz }, { intensity: 3.5, range: 4.5 });
      wing.tag(orb, {
        id: `frost-wisp-${idx + 1}`,
        label: `巡山霜灵 #${idx + 1}`,
        role: 'enemy',
        tunableKeys: ['wispSpeed']
      });
      wisps.push({ orb, lamp, ...w });
    });

    game.follow(hero, { x: 0, y: 5.6, z: 8.2, smooth: 6 });

    warmthBar = game.bar({
      x: 20,
      y: 50,
      width: 200,
      height: 14,
      value: 100,
      max: 100,
      color: 0xfbbf24,
      back: 0x1e293b
    });
    titleHud = game.text('神祠圣火 0 / 4 · 暖意 100%', { x: 20, y: 16, size: 20, color: 0xfef08a, bold: true });
    tipHud = game.text('方向键/WASD 提灯穿行雪山，空格冲刺避开青色霜灵，点亮全部 4 座石祠', {
      x: 20,
      y: 504,
      size: 14,
      color: 0xcbd5e1
    });

    wing.onTune('snowAmount', v => game.weather('snow', { amount: Number(v) }));
    wing.state({ phase: 'exploring', litCount, totalShrines: 4, warmth: 100 });
  },

  update(dt, game, wing) {
    if (finished) {
      if (game.keys.pressed('space', 'enter')) game.restart();
      return;
    }

    const walkSpeed = Number(wing.tune('walkSpeed', 6.5));
    const dashBoost = Number(wing.tune('dashBoost', 2.4));
    const lampRange = Number(wing.tune('lampRange', 9));
    const wispSpeed = Number(wing.tune('wispSpeed', 1.7));
    heroLamp.range = lampRange;

    dashCooldown = Math.max(0, dashCooldown - dt);
    if (dashTimer > 0) dashTimer = Math.max(0, dashTimer - dt);

    const axis = game.keys.axis();
    let mx = axis.x;
    let mz = axis.y;
    if (game.pointer.down) {
      const dx = (game.pointer.x - 480) / 240;
      const dy = (game.pointer.y - 310) / 200;
      const len = Math.hypot(dx, dy);
      if (len > 0.12) {
        mx = dx / Math.max(1, len);
        mz = dy / Math.max(1, len);
      }
    }

    if (game.keys.pressed('space') && dashCooldown <= 0 && warmth > 12) {
      dashTimer = 0.24;
      dashCooldown = 0.75;
      warmth = Math.max(5, warmth - 8);
      game.sfx.play('jump', { pitch: 1.25 });
      game.burst(hero.x, 0.8, hero.z, { color: 0xfbbf24, count: 14, speed: 4, life: 0.4, size: 0.12 });
      wing.emitEvent('dash', '燃灯疾行冲刺');
    }

    const speedMul = dashTimer > 0 ? dashBoost : 1;
    hero.x = Math.max(-14, Math.min(14, hero.x + mx * walkSpeed * speedMul * dt));
    hero.z = Math.max(-18, Math.min(6, hero.z + mz * walkSpeed * speedMul * dt));
    hero.rotationZ = -mx * 10;
    hero.rotationX = mz * 8;
    heroLamp.x = hero.x;
    heroLamp.z = hero.z;

    // Gentle warmth drain in blizzard, restored at lit shrines!
    warmth = Math.max(0, warmth - 2.6 * dt);
    for (const s of shrines) {
      if (s.lit && Math.hypot(hero.x - s.x, hero.z - s.z) < 2.6) {
        warmth = Math.min(100, warmth + 18 * dt);
      }
      if (!s.lit && game.near(hero, s.base, 2.0)) {
        s.lit = true;
        s.core.color = 0xfbbf24;
        s.core.glow = 3.5;
        s.roof.color = 0xd97706;
        game.lamp(0xffb74d, { x: s.x, y: 2.2, z: s.z }, { intensity: 6, range: 8 });
        litCount++;
        warmth = Math.min(100, warmth + 32);
        game.music.intensity = Math.min(1, 0.4 + litCount * 0.15);
        game.sfx.play('powerup', { pitch: 0.9 + litCount * 0.12 });
        game.burst(s.x, 1.6, s.z, { color: 0xfde047, count: 26, speed: 5, life: 0.75, size: 0.16 });
        game.shake(0.22, 0.2);
        tipHud.text = `🔥 点亮【${s.name}】！圣火驱散了周遭严寒（${litCount}/4）`;
        wing.emitEvent('hit', `点亮 ${s.name} (${litCount}/4)`);
      }
    }

    // Patrol Frost Wisps
    for (const w of wisps) {
      const ang = game.time * wispSpeed + w.phase;
      w.orb.x = w.cx + Math.cos(ang) * w.rx;
      w.orb.z = w.cz + Math.sin(ang * 1.3) * w.rz;
      w.orb.y = 1.05 + Math.sin(game.time * 4 + w.phase) * 0.22;
      w.lamp.x = w.orb.x;
      w.lamp.z = w.orb.z;

      if (dashTimer <= 0 && Math.hypot(hero.x - w.orb.x, hero.z - w.orb.z) < 1.25) {
        warmth = Math.max(0, warmth - 38 * dt);
        game.shake(0.15, 0.1);
        tipHud.text = '❄️ 寒霜幽灵正在吸取灯火暖意！按空格冲刺脱离！';
      }
    }

    warmthBar.value = warmth;
    titleHud.text = `神祠圣火 ${litCount} / 4 · 暖意 ${Math.ceil(warmth)}%`;

    if (warmth <= 0) {
      finished = true;
      game.sfx.play('lose');
      titleHud.text = '❄️ 提灯熄灭在风雪之中…';
      tipHud.text = '靠近已点亮的神祠可回复暖意 · 点击按钮重返山门';
      wing.emitEvent('fail', '风雪中灯火熄灭');
      game.button('重燃提灯', { x: 480, y: 280, width: 180, height: 46, color: 0x2563eb }, () => game.restart());
      return;
    }

    if (litCount === 4) {
      finished = true;
      game.look('dusk');
      game.weather('snow', { amount: 0.4 });
      game.music.play({ mood: 'triumph', tempo: 118, seed: 4 });
      game.sfx.play('win');
      game.burst(hero.x, 2.2, hero.z, { color: 0xfef08a, count: 45, speed: 6.5, life: 1.1, size: 0.2 });
      titleHud.text = '🌅 四祠齐明！破晓金光洒满雪山！';
      tipHud.text = '按空格或点击按钮再次巡礼';
      wing.emitEvent('win', '四座冰封神祠全部点亮！');
      game.button('再次巡礼', { x: 480, y: 280, width: 180, height: 46, color: 0xd97706 }, () => game.restart());
    }

    wing.state({
      phase: finished ? 'finished' : 'exploring',
      litCount,
      warmth: Math.round(warmth),
      heroX: Number(hero.x.toFixed(1)),
      heroZ: Number(hero.z.toFixed(1))
    });
  }
});
