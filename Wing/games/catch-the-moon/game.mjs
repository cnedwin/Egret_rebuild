// SPDX-License-Identifier: Apache-2.0
// 《接住月亮 · Catch the Moon》 — Powered by Egret Engine 7.0.6 & Wing Causal Stage SDK
import { wingPlay } from '/runtime/wing-sdk.mjs';

const W = 960;
const H = 540;
const LEFT_X = 330;
const RIGHT_X = 630;
const SEAL_Y = 408;
const NOSE_Y = 340;

let seal, leftMoon, rightMoon, fullMoon, noseRingLeft, noseRingRight;
let pearl, stars, comboOrbs, statusLabel, streakLabel, subHint;
let phase, chosenSide, timer, streak, bestStreak, totalCatches, whiffs;
let pearlVy, sealLean, stunTimer, moonRiseDone;

function drawCrescent(g, side, activeGlow) {
  g.clear();
  const c = activeGlow ? 0xffe082 : 0x64748b;
  const alpha = activeGlow ? 1 : 0.55;
  if (activeGlow) {
    g.beginRadialGradientFill(0, 0, 56, [
      { offset: 0, color: 0xffd54f, alpha: 0.48 },
      { offset: 1, color: 0xffd54f, alpha: 0 }
    ])
      .drawCircle(0, 0, 56)
      .endFill();
  }
  g.beginFill(c, alpha).drawCircle(0, 0, 30).endFill();
  g.beginFill(0x090d1a, 1)
    .drawCircle(side === 'left' ? 11 : -11, -6, 25)
    .endFill();
}

function drawSealHero(g) {
  g.clear();
  // Pedestal drum
  g.beginFill(0x7c2d12).drawRoundRect(-48, 36, 96, 32, 10).endFill();
  g.beginFill(0xf59e0b).drawRect(-46, 44, 92, 6).endFill();
  // Seal body
  g.beginFill(0x94a3b8).drawEllipse(-34, -22, 68, 68).endFill();
  g.beginFill(0xe2e8f0).drawEllipse(-22, -8, 44, 48).endFill();
  // Flippers
  g.beginFill(0x64748b).drawEllipse(-48, 8, 24, 14).drawEllipse(24, 8, 24, 14).endFill();
  // Head & circus collar
  g.beginFill(0xef4444).drawRoundRect(-24, -24, 48, 9, 4).endFill();
  g.beginFill(0xfbbf24).drawCircle(-12, -20, 3.5).drawCircle(0, -20, 3.5).drawCircle(12, -20, 3.5).endFill();
  g.beginFill(0x94a3b8).drawCircle(0, -40, 24).endFill();
  // Eyes & rosy cheeks
  g.beginFill(0x0f172a).drawCircle(-9, -43, 3.5).drawCircle(9, -43, 3.5).endFill();
  g.beginFill(0xffffff).drawCircle(-10, -44.5, 1.2).drawCircle(8, -44.5, 1.2).endFill();
  g.beginFill(0xfb7185, 0.55).drawCircle(-15, -36, 4.5).drawCircle(15, -36, 4.5).endFill();
  // Snout & bright red circus nose at y = -68 (which aligns with world NOSE_Y = 340 when SEAL_Y = 408!)
  g.beginFill(0xf8fafc).drawEllipse(-10, -54, 20, 13).endFill();
  g.beginFill(0xf43f5e).drawCircle(0, -64, 5.5).endFill();
}

await wingPlay({
  width: W,
  height: H,
  background: 0x090d1a,
  setup(game, wing) {
    stars = [];
    comboOrbs = [];
    streak = 0;
    bestStreak = game.load('bestStreak', 0);
    totalCatches = 0;
    whiffs = 0;
    sealLean = 0;
    stunTimer = 0;
    moonRiseDone = false;

    // Define crisp theatrical chimes
    game.sfx.define('crescent-cue', [
      { wave: 'sine', from: 587, to: 784, seconds: 0.11, volume: 0.32 },
      { wave: 'triangle', from: 880, to: 1046, seconds: 0.14, volume: 0.24 }
    ]);
    game.sfx.define('moon-catch', [
      { wave: 'triangle', from: 660, to: 990, seconds: 0.09, volume: 0.45 },
      { wave: 'sine', from: 990, to: 1320, seconds: 0.18, volume: 0.4 }
    ]);
    game.sfx.define('whiff', [{ wave: 'saw', from: 260, to: 110, seconds: 0.22, volume: 0.38 }]);
    game.music.play({ mood: 'mystery', tempo: 108, seed: 7 });
    game.music.intensity = 0.35;

    // Backdrop spotlight & curtains
    const backdrop = game.sprite(g => {
      g.beginRadialGradientFill(W / 2, 180, 420, [
        { offset: 0, color: 0x1e293b, alpha: 0.9 },
        { offset: 0.65, color: 0x0f172a, alpha: 0.95 },
        { offset: 1, color: 0x060913, alpha: 1 }
      ])
        .drawRect(0, 0, W, H)
        .endFill();
      // Stage floor
      g.beginFill(0x161e31)
        .drawEllipse(W / 2 - 360, 446, 720, 120)
        .endFill();
      g.lineStyle(2, 0x334155, 0.7).drawEllipse(W / 2 - 340, 452, 680, 96);
      // Left & Right velvet curtains
      g.lineStyle();
      g.beginFill(0x4c0519)
        .drawRect(0, 0, 92, H)
        .drawRect(W - 92, 0, 92, H)
        .endFill();
      g.beginFill(0x881337, 0.75)
        .drawRect(72, 0, 20, H)
        .drawRect(W - 92, 0, 20, H)
        .endFill();
      g.beginFill(0xfbbf24, 0.75)
        .drawRect(90, 0, 3, H)
        .drawRect(W - 93, 0, 3, H)
        .endFill();
    });
    wing.tag(backdrop, { id: 'stage-curtains', label: '丝绒剧场黑幕', role: 'backdrop' });

    for (let i = 0; i < 26; i++) {
      const sx = 120 + ((i * 67) % (W - 240));
      const sy = 28 + ((i * 43) % 210);
      const st = game.circle(sx, sy, (i % 3) + 1.2, 0xe2e8f0);
      st.alpha = 0.25 + (i % 5) * 0.12;
      stars.push({ sprite: st, phase: i * 0.7 });
    }

    // Full Moon (hidden in night sky until 3 consecutive catches!)
    fullMoon = wing.slot2d('full-moon-emblem', {
      id: 'full-moon',
      label: '升空满月',
      role: 'goal',
      x: W / 2,
      y: 440,
      width: 124,
      height: 124,
      fallbackDraw: g => {
        g.beginRadialGradientFill(0, 0, 88, [
          { offset: 0, color: 0xfef08a, alpha: 0.95 },
          { offset: 0.55, color: 0xfacc15, alpha: 0.45 },
          { offset: 1, color: 0xfacc15, alpha: 0 }
        ])
          .drawCircle(0, 0, 88)
          .endFill();
        g.beginFill(0xfef9c3).drawCircle(0, 0, 44).endFill();
        g.beginFill(0xfde047, 0.45).drawCircle(-12, -10, 10).drawCircle(14, 8, 13).drawCircle(4, -18, 6).endFill();
      }
    });
    fullMoon.alpha = 0;
    fullMoon.visible = false;

    // Left & Right Crescent Telegraphs
    leftMoon = game.sprite(g => drawCrescent(g, 'left', false));
    leftMoon.x = LEFT_X;
    leftMoon.y = 92;
    wing.tag(leftMoon, {
      id: 'crescent-left',
      label: '左侧预告月牙',
      role: 'telegraph',
      tunableKeys: ['telegraphLeadSec']
    });

    rightMoon = game.sprite(g => drawCrescent(g, 'right', false));
    rightMoon.x = RIGHT_X;
    rightMoon.y = 92;
    wing.tag(rightMoon, {
      id: 'crescent-right',
      label: '右侧预告月牙',
      role: 'telegraph',
      tunableKeys: ['telegraphLeadSec']
    });

    // Nose-height sweet-spot rings (visualizes exact catch height!)
    const drawTargetRing = (g, hot) => {
      g.clear();
      const r = Number(wing.tune('catchWindowPx', 46));
      g.lineStyle(hot ? 3 : 1.5, hot ? 0xfbbf24 : 0x38bdf8, hot ? 0.95 : 0.28);
      g.drawCircle(0, 0, r * 0.58);
      if (hot) {
        g.beginFill(0xfbbf24, 0.14)
          .drawCircle(0, 0, r * 0.58)
          .endFill();
      }
    };
    noseRingLeft = game.sprite(g => drawTargetRing(g, false));
    noseRingLeft.x = LEFT_X;
    noseRingLeft.y = NOSE_Y;
    noseRingLeft.__redraw = hot => drawTargetRing(noseRingLeft.graphics, hot);
    wing.tag(noseRingLeft, {
      id: 'nose-zone-left',
      label: '左鼻尖接球环',
      role: 'sweetspot',
      tunableKeys: ['catchWindowPx']
    });

    noseRingRight = game.sprite(g => drawTargetRing(g, false));
    noseRingRight.x = RIGHT_X;
    noseRingRight.y = NOSE_Y;
    noseRingRight.__redraw = hot => drawTargetRing(noseRingRight.graphics, hot);
    wing.tag(noseRingRight, {
      id: 'nose-zone-right',
      label: '右鼻尖接球环',
      role: 'sweetspot',
      tunableKeys: ['catchWindowPx']
    });

    // Falling Starlight Pearl
    pearl = game.sprite(g => {
      g.beginRadialGradientFill(0, 0, 26, [
        { offset: 0, color: 0xffffff, alpha: 1 },
        { offset: 0.45, color: 0x7dd3fc, alpha: 0.85 },
        { offset: 1, color: 0x38bdf8, alpha: 0 }
      ])
        .drawCircle(0, 0, 26)
        .endFill();
      g.beginFill(0xf8fafc).drawCircle(0, 0, 11).endFill();
    });
    pearl.visible = false;
    wing.tag(pearl, {
      id: 'moon-pearl',
      label: '月光星珠',
      role: 'projectile',
      tunableKeys: ['ballFallSpeed', 'catchWindowPx']
    });

    // Circus Seal Hero
    seal = wing.slot2d('seal-hero', {
      id: 'seal-hero',
      label: '马戏团小海豹',
      role: 'hero',
      x: W / 2,
      y: SEAL_Y,
      width: 112,
      height: 136,
      tunableKeys: ['whiffStunSec', 'catchWindowPx'],
      fallbackDraw: drawSealHero
    });

    // Streak progress orbs at top center
    for (let i = 0; i < 7; i++) {
      const orb = game.circle(W / 2 - 72 + i * 24, 34, 6.5, 0x334155, game.ui);
      comboOrbs.push(orb);
    }

    streakLabel = game.text('连击 0 / 3', { x: W / 2, y: 52, size: 18, color: 0xfde68a, align: 'center', bold: true });
    statusLabel = game.text('留意上方两侧月牙——哪边先弯，星珠就落向哪边', {
      x: W / 2,
      y: 492,
      size: 17,
      color: 0xe2e8f0,
      align: 'center'
    });
    subHint = game.text('按 ← / → 或点击左/右幕布，等星珠落进鼻尖光环再出手', {
      x: W / 2,
      y: 516,
      size: 13,
      color: 0x94a3b8,
      align: 'center'
    });

    phase = 'cue-pause';
    chosenSide = 'left';
    timer = 0.55;
    pearlVy = 0;
    wing.state({
      phase,
      streak,
      targetStreak: Number(wing.tune('targetStreak', 3)),
      totalCatches,
      whiffs,
      moonRiseDone: false
    });
  },

  update(dt, game, wing) {
    const targetStreak = Math.max(2, Math.min(7, Math.round(Number(wing.tune('targetStreak', 3)))));
    const leadSec = Number(wing.tune('telegraphLeadSec', 0.75));
    const fallSpeed = Number(wing.tune('ballFallSpeed', 240));
    const catchWindow = Number(wing.tune('catchWindowPx', 46));
    const whiffStun = Number(wing.tune('whiffStunSec', 0.45));

    // Update streak HUD orbs dynamically when targetStreak changes
    for (let i = 0; i < comboOrbs.length; i++) {
      comboOrbs[i].visible = i < targetStreak;
      const offset = ((targetStreak - 1) * 28) / 2;
      comboOrbs[i].x = W / 2 - offset + i * 28;
      comboOrbs[i].graphics
        .clear()
        .beginFill(i < streak ? 0xfacc15 : 0x334155)
        .drawCircle(0, 0, i < streak ? 8 : 6)
        .endFill();
    }
    streakLabel.text = moonRiseDone
      ? `🌕 满月已升上天幕！最佳连击 ${bestStreak}`
      : `连顶月亮 ${streak} / ${targetStreak}`;

    // Twinkle stars & idle seal breathing
    for (const s of stars) {
      s.sprite.alpha = 0.25 + 0.45 * Math.abs(Math.sin(game.time * 1.8 + s.phase));
    }
    seal.scaleY = 1 + Math.sin(game.time * 4.2) * 0.025;
    seal.x += (W / 2 + sealLean * 125 - seal.x) * Math.min(1, dt * 14);
    seal.rotation += (sealLean * 12 - seal.rotation) * Math.min(1, dt * 12);
    sealLean *= Math.max(0, 1 - dt * 5);

    if (moonRiseDone) {
      fullMoon.rotation = Math.sin(game.time * 0.9) * 4;
      if (game.keys.pressed('space', 'enter') || game.pointer.pressed) {
        game.restart();
      }
      return;
    }

    // Read player left/right action (keys OR pointer tap on left/right half)
    const pressLeft = game.keys.pressed('left', 'a') || (game.pointer.pressed && game.pointer.x < W / 2);
    const pressRight = game.keys.pressed('right', 'd') || (game.pointer.pressed && game.pointer.x >= W / 2);
    const actedSide = pressLeft ? 'left' : pressRight ? 'right' : null;

    if (stunTimer > 0) {
      stunTimer = Math.max(0, stunTimer - dt);
      seal.alpha = 0.55 + 0.45 * Math.sin(game.time * 36);
    } else {
      seal.alpha = 1;
    }

    if (phase === 'cue-pause') {
      timer -= dt;
      noseRingLeft.__redraw(false);
      noseRingRight.__redraw(false);
      if (actedSide && stunTimer <= 0) {
        // Pressed before crescent even bent -> early whiff!
        stunTimer = whiffStun;
        whiffs++;
        streak = 0;
        sealLean = actedSide === 'left' ? -1 : 1;
        game.sfx.play('whiff');
        game.shake(4, 0.16);
        statusLabel.text = '抢早扑空！月牙还没弯下，先稳住呼吸观察幕布';
        wing.emitEvent('miss', '月牙未弯抢早扑空');
      }
      if (timer <= 0) {
        chosenSide = game.random.chance(0.5) ? 'left' : 'right';
        phase = 'telegraph';
        timer = leadSec;
        drawCrescent(leftMoon.graphics, 'left', chosenSide === 'left');
        drawCrescent(rightMoon.graphics, 'right', chosenSide === 'right');
        const activeMoon = chosenSide === 'left' ? leftMoon : rightMoon;
        activeMoon.rotation = chosenSide === 'left' ? -24 : 24;
        game.tween(activeMoon).to({ rotation: 0 }, leadSec * 0.85, 'elasticOut');
        game.sfx.play('crescent-cue', { pitch: chosenSide === 'left' ? 0.94 : 1.08 });
        statusLabel.text =
          chosenSide === 'left' ? '🌙 左侧月牙弯下了！等星珠落到鼻尖再按 ←' : '🌙 右侧月牙弯下了！等星珠落到鼻尖再按 →';
        wing.emitEvent('cue', chosenSide === 'left' ? '左月牙弯下预告' : '右月牙弯下预告', { side: chosenSide });
      }
    } else if (phase === 'telegraph') {
      timer -= dt;
      if (actedSide && stunTimer <= 0) {
        // Pressed during telegraph before pearl reached nose -> early whiff!
        stunTimer = whiffStun;
        whiffs++;
        streak = 0;
        sealLean = actedSide === 'left' ? -1.1 : 1.1;
        game.sfx.play('whiff');
        game.shake(5, 0.18);
        statusLabel.text = '按太早扑空了！等星珠真正落进鼻尖光环再接';
        wing.emitEvent('miss', '预告阶段抢早扑空');
      }
      if (timer <= 0) {
        phase = 'falling';
        pearl.visible = true;
        pearl.x = chosenSide === 'left' ? LEFT_X : RIGHT_X;
        pearl.y = 122;
        pearlVy = fallSpeed;
      }
    } else if (phase === 'falling') {
      pearlVy += 290 * dt;
      pearl.y += pearlVy * dt;
      const distToNose = Math.abs(pearl.y - NOSE_Y);
      const inSweetSpot = distToNose <= catchWindow;
      noseRingLeft.__redraw(chosenSide === 'left' && inSweetSpot);
      noseRingRight.__redraw(chosenSide === 'right' && inSweetSpot);

      if (actedSide && stunTimer <= 0) {
        sealLean = actedSide === 'left' ? -1.15 : 1.15;
        if (actedSide !== chosenSide) {
          // Wrong side!
          whiffs++;
          streak = 0;
          stunTimer = whiffStun;
          pearl.visible = false;
          drawCrescent(leftMoon.graphics, 'left', false);
          drawCrescent(rightMoon.graphics, 'right', false);
          game.sfx.play('whiff');
          game.flash(0xf43f5e, 0.12);
          game.shake(6, 0.2);
          statusLabel.text = `按反方向扑空了！刚才弯下的是${chosenSide === 'left' ? '左侧' : '右侧'}月牙`;
          wing.emitEvent('miss', '方向按反扑空');
          phase = 'cue-pause';
          timer = 0.75;
        } else if (!inSweetSpot && pearl.y < NOSE_Y - catchWindow) {
          // Right side, but swung TOO EARLY! Pearl keeps falling past stunned seal!
          whiffs++;
          streak = 0;
          stunTimer = whiffStun;
          game.sfx.play('whiff');
          game.shake(5, 0.16);
          statusLabel.text = '抢早了！海豹还在硬直，眼看星珠从鼻尖溜走…';
          wing.emitEvent('miss', '星珠未到鼻尖抢早扑空');
        } else if (inSweetSpot) {
          // PERFECT NOSE CATCH!!
          streak++;
          totalCatches++;
          if (streak > bestStreak) {
            bestStreak = streak;
            game.save('bestStreak', bestStreak);
          }
          game.music.intensity = Math.min(1, 0.35 + (streak / targetStreak) * 0.65);
          game.hitStop(0.055);
          game.sfx.play('moon-catch', { pitch: 1 + streak * 0.12 });
          game.burst(pearl.x, NOSE_Y, { color: 0xfde047, count: 22, speed: 240, life: 0.65, size: 4 });
          game.shake(4 + streak * 1.5, 0.18);
          seal.scaleX = 1.24;
          seal.scaleY = 0.8;
          game.tween(seal).to({ scaleX: 1, scaleY: 1 }, 0.26, 'elasticOut');

          drawCrescent(leftMoon.graphics, 'left', false);
          drawCrescent(rightMoon.graphics, 'right', false);
          noseRingLeft.__redraw(false);
          noseRingRight.__redraw(false);

          if (streak >= targetStreak) {
            // FULL MOON ASCENSION FINALE!
            moonRiseDone = true;
            pearl.visible = false;
            fullMoon.visible = true;
            fullMoon.x = pearl.x;
            fullMoon.y = NOSE_Y - 20;
            fullMoon.alpha = 1;
            fullMoon.scaleX = 0.5;
            fullMoon.scaleY = 0.5;
            game.music.play({ mood: 'triumph', tempo: 124, seed: 3 });
            game.music.intensity = 1;
            game.sfx.play('win');
            game.flash(0xfef08a, 0.25);
            game.tween(fullMoon).to({ x: W / 2, y: 126, scaleX: 1.15, scaleY: 1.15 }, 0.95, 'backOut');
            game.burst(W / 2, 140, { color: 0xfef08a, count: 42, speed: 300, life: 1.1, size: 5 });
            statusLabel.text = '🌕 满月升空！银河飞鱼群跃出舞台谢幕！';
            for (let fi = 0; fi < 8; fi++) {
              const fish = game.sprite(fg => {
                fg.beginFill(0x7dd3fc, 0.9).drawEllipse(-14, -6, 28, 12).endFill();
                fg.beginFill(0xfef08a).moveTo(-14, 0).lineTo(-24, -8).lineTo(-24, 8).endFill();
              });
              fish.x = 120 + fi * 95;
              fish.y = 470;
              wing.tag(fish, { id: 'moon-fish-finale-' + fi, label: '月光谢幕飞鱼', role: 'fx' });
              game.tween(fish).to({ y: 190 + (fi % 3) * 35, rotation: -18 }, 0.9 + fi * 0.08, 'backOut');
            }
            subHint.text = '按空格 / 点击画面再演一场';
            wing.emitEvent('win', `连顶 ${targetStreak} 球，满月升回天幕！`, { streak });
          } else {
            // Bounce pearl gracefully upward and fade
            const bx = pearl.x;
            game
              .tween(pearl)
              .to({ x: W / 2, y: 70, alpha: 0 }, 0.34, 'quadOut')
              .call(() => {
                pearl.visible = false;
                pearl.alpha = 1;
              });
            statusLabel.text = `✨ 鼻尖稳稳接住！（${streak}/${targetStreak}）下一颗要重新看月牙判断！`;
            wing.emitEvent('hit', `鼻尖完美接球 (${streak}/${targetStreak})`, { side: chosenSide, x: bx });
            phase = 'cue-pause';
            timer = 0.65;
          }
        }
      }

      // Missed by letting it fall below the floor
      if (phase === 'falling' && pearl.y > NOSE_Y + catchWindow + 36) {
        pearl.visible = false;
        streak = 0;
        whiffs++;
        drawCrescent(leftMoon.graphics, 'left', false);
        drawCrescent(rightMoon.graphics, 'right', false);
        noseRingLeft.__redraw(false);
        noseRingRight.__redraw(false);
        game.sfx.play('hurt', { volume: 0.45 });
        game.burst(pearl.x, 455, { color: 0x64748b, count: 10, speed: 90, life: 0.35 });
        statusLabel.text = '星珠落在了台面上，连击归零——看准下一次月牙弯向！';
        wing.emitEvent('miss', '过晚未接星珠落地');
        phase = 'cue-pause';
        timer = 0.7;
      }
    }

    wing.state({
      phase: moonRiseDone ? 'won' : phase,
      chosenSide,
      streak,
      targetStreak,
      totalCatches,
      whiffs,
      moonRiseDone
    });
  }
});
