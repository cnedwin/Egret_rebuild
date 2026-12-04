// SPDX-License-Identifier: Apache-2.0
import { wingPlay } from '/runtime/wing-sdk.mjs';

const W = 960;
const H = 540;

const DEFAULT_MONSTERS = [
  { id: 'bat', name: '疾风晶蝠', hp: 32, speed: 125, damage: 12, goldDrop: 18 },
  { id: 'golem', name: '重甲熔岩卫', hp: 78, speed: 76, damage: 20, goldDrop: 35 },
  { id: 'boss', name: '蚀月督军·首领', hp: 320, speed: 96, damage: 26, goldDrop: 160 }
];

const DEFAULT_UPGRADES = [
  { id: 'swordLv', name: '星穹烈刃', baseCost: 45, bonusPerLv: 12, desc: '提升剑气斩击伤害' },
  { id: 'shieldLv', name: '圣光弹反盾', baseCost: 50, bonusPerLv: 18, desc: '扩大弹反范围与护甲' },
  { id: 'bootLv', name: '流云战靴', baseCost: 40, bonusPerLv: 22, desc: '提升机动走位速度' }
];

let lastBattleSummary = { victory: true, score: 0, earnedGold: 80, hpPct: 100, chapter: 1 };

function ensureSaveInitialized(wing) {
  if (!wing.save.get('initialized', 0)) {
    wing.save.set('coins', 150);
    wing.save.set('swordLv', 1);
    wing.save.set('shieldLv', 1);
    wing.save.set('bootLv', 1);
    wing.save.set('chapter', 1);
    wing.save.set('initialized', 1);
  }
}

await wingPlay({
  width: W,
  height: H,
  background: 0x070b18,

  async setup(game, wing) {
    ensureSaveInitialized(wing);

    // =========================================================================
    // SCENE 1: 🏠 the Starforge smithy, the hub for progress kept across runs and preparation before a battle
    // =========================================================================
    let campHero = null;
    let campHud = null;
    let anvilGlow = null;
    let campCardRefs = [];

    wing.scenes.register('camp', {
      label: '铁匠铺养成',
      icon: '🏠',
      setup(g, w) {
        campCardRefs = [];
        g.music.play({ mood: 'calm', tempo: 96, seed: 31 });
        g.music.intensity = 0.35;

        const bg = g.sprite(gr => {
          gr.beginLinearGradientFill(0, 0, 0, H, [
            { offset: 0, color: 0x131d3b },
            { offset: 1, color: 0x070b16 }
          ])
            .drawRect(0, 0, W, H)
            .endFill();
          gr.beginFill(0x1e293b, 0.75).drawRoundRect(320, 74, 320, 178, 20).endFill();
          gr.lineStyle(2, 0x38bdf8, 0.35).drawRoundRect(320, 74, 320, 178, 20);
          gr.beginRadialGradientFill(480, 185, 110, [
            { offset: 0, color: 0xf59e0b, alpha: 0.42 },
            { offset: 1, color: 0xf59e0b, alpha: 0 }
          ])
            .drawCircle(480, 185, 110)
            .endFill();
          gr.beginFill(0x334155).drawRoundRect(432, 214, 96, 22, 6).endFill();
          gr.beginFill(0x64748b).drawRoundRect(446, 198, 68, 18, 5).endFill();
        });
        w.tag(bg, { id: 'camp-hall', label: '星穹铁匠铺大厅', role: 'backdrop' });

        anvilGlow = g.circle(480, 176, 46, 0x38bdf8);
        anvilGlow.alpha = 0.16;

        campHero = w.slot2d('forge-hero', {
          id: 'forge-hero',
          label: '星穹剑卫主角',
          role: 'hero',
          x: 480,
          y: 168,
          width: 68,
          height: 68,
          tunableKeys: ['baseHeroSpeed', 'parryRadius'],
          fallbackDraw: gr => {
            gr.beginFill(0x38bdf8).drawRoundRect(-18, -20, 36, 40, 10).endFill();
            gr.beginFill(0xfef08a).drawCircle(0, -8, 9).endFill();
            gr.lineStyle(4, 0x67e8f9).moveTo(20, 10).lineTo(32, -22);
            gr.beginFill(0xf59e0b).drawCircle(-20, 4, 11).endFill();
          }
        });

        campHud = g.text('', { x: W / 2, y: 20, size: 20, color: 0xfef08a, bold: true, align: 'center' });
        g.text('点击锻造卡消耗星币永久强化属性（或按数字键 1 / 2 / 3），按【空格】立即出征裂隙！', {
          x: W / 2,
          y: 50,
          size: 12.5,
          color: 0x94a3b8,
          align: 'center'
        });

        const upgrades = w.table('upgrades', DEFAULT_UPGRADES);
        const cardXs = [190, 480, 770];

        const refreshCampUi = () => {
          const coins = w.save.get('coins', 150);
          const ch = w.save.get('chapter', 1);
          const sLv = w.save.get('swordLv', 1);
          const shLv = w.save.get('shieldLv', 1);
          const bLv = w.save.get('bootLv', 1);
          const power = 100 + (sLv + shLv + bLv - 3) * 45;
          campHud.text = `🪙 金库: ${coins} 星币   ·   🗺️ 第 ${ch} 章裂隙   ·   ⚔️ 综合战力 ${power}`;

          campCardRefs.forEach(({ row, titleTxt, statTxt, btn }) => {
            const lv = w.save.get(row.id, 1);
            const cost = Math.round(Number(row.baseCost || 45) * (1 + (lv - 1) * 0.45));
            titleTxt.text = `${row.name}  Lv.${lv}`;
            statTxt.text = `${row.desc || '属性强化'} (+${lv * Number(row.bonusPerLv || 10)})`;
            if (btn?.label) btn.label.text = `⚒️ 锻造升级 (${cost}🪙)`;
          });
          w.state({ scene: 'camp', coins, chapter: ch, swordLv: sLv, shieldLv: shLv, bootLv: bLv, power });
        };

        upgrades.slice(0, 3).forEach((row, idx) => {
          const cx = cardXs[idx];
          const cy = 342;
          const panel = g.sprite(gr => {
            gr.beginFill(0x0f172a, 0.92).drawRoundRect(-126, -68, 252, 136, 14).endFill();
            gr.lineStyle(1.8, 0x38bdf8, 0.45).drawRoundRect(-126, -68, 252, 136, 14);
          });
          panel.x = cx;
          panel.y = cy;
          w.tag(panel, {
            id: `forge-card-${row.id}`,
            label: `锻造台:${row.name}`,
            role: 'ui-card',
            width: 252,
            height: 136
          });

          const titleTxt = g.text('', { x: cx, y: cy - 48, size: 16, color: 0xf8fafc, bold: true, align: 'center' });
          const statTxt = g.text('', { x: cx, y: cy - 20, size: 12, color: 0x94a3b8, align: 'center' });

          const doUpgrade = () => {
            const lv = w.save.get(row.id, 1);
            const cost = Math.round(Number(row.baseCost || 45) * (1 + (lv - 1) * 0.45));
            const curCoins = w.save.get('coins', 0);
            if (curCoins < cost) {
              g.sfx.play('hit', { pitch: 0.75 });
              w.juice.popup(cx, cy - 30, '🪙 星币不足！可出征或领补给', { color: 0xfb7185, size: 15 });
              return;
            }
            w.save.add('coins', -cost);
            const nextLv = w.save.add(row.id, 1, 1);
            g.sfx.play('powerup', { pitch: 1.0 + nextLv * 0.04 });
            g.burst(480, 175, { color: 0xfacc15, count: 22, speed: 210, life: 0.45 });
            w.juice.squash(campHero, 1.32, 0.74, 0.2);
            w.juice.popup(cx, cy - 56, `✨ ${row.name} 升至 Lv.${nextLv}!`, { color: 0xfde047, size: 17 });
            w.commercial.track('upgrade_bought', { id: row.id, level: nextLv, cost });
            w.emitEvent('milestone', `锻造强化 ${row.name} Lv.${nextLv}`);
            refreshCampUi();
          };

          const btn = g.button(
            '⚒️ 锻造升级',
            {
              x: cx,
              y: cy + 32,
              width: 196,
              height: 38,
              color: 0x0284c7,
              textColor: 0xffffff,
              size: 13.5
            },
            doUpgrade
          );

          campCardRefs.push({ row, titleTxt, statTxt, btn, doUpgrade });
        });

        g.button(
          '📺 免费领 +150 星币补给',
          {
            x: 295,
            y: 478,
            width: 240,
            height: 44,
            color: 0x854d0e,
            textColor: 0xfef08a,
            size: 14
          },
          () => {
            w.commercial.rewardedAd({
              placement: '铁匠铺军需官星币补给',
              rewardText: '+150 🪙 星币',
              onReward: () => {
                w.save.add('coins', 150);
                g.burst(295, 460, { color: 0xfde047, count: 24, speed: 220, life: 0.5 });
                w.juice.popup(295, 435, '+150 🪙 补给到账！', { color: 0xfde047, size: 18 });
                refreshCampUi();
              }
            });
          }
        );

        g.button(
          `⚔️ 出征第 ${w.save.get('chapter', 1)} 章裂隙讨伐`,
          {
            x: 645,
            y: 478,
            width: 280,
            height: 46,
            color: 0x059669,
            textColor: 0xffffff,
            size: 15
          },
          () => {
            w.commercial.track('stage_start', { chapter: w.save.get('chapter', 1) });
            void w.scenes.goto('battle');
          }
        );

        w.onTable('upgrades', () => refreshCampUi());
        refreshCampUi();
      },
      update(_dt, g, w) {
        if (anvilGlow) {
          anvilGlow.scaleX = 1 + Math.sin(g.time * 3.5) * 0.14;
          anvilGlow.scaleY = 1 + Math.sin(g.time * 3.5) * 0.14;
        }
        if (g.keys.pressed('1') && campCardRefs[0]) campCardRefs[0].doUpgrade();
        if (g.keys.pressed('2') && campCardRefs[1]) campCardRefs[1].doUpgrade();
        if (g.keys.pressed('3') && campCardRefs[2]) campCardRefs[2].doUpgrade();
        if (g.keys.pressed('space', 'enter')) {
          void w.scenes.goto('battle');
        }
      }
    });

    // =========================================================================
    // SCENE 2: ⚔️ the Rift battle: table-driven waves, graze and parry, a roguelite pick of three, revive by rewarded ad
    // =========================================================================
    let hero = null;
    let enemies = [];
    let bullets = [];
    let slashes = [];
    let hp = 100;
    let maxHp = 100;
    let score = 0;
    let runGold = 0;
    let kills = 0;
    let wave = 1;
    let draftShown = false;
    let reviveUsed = false;
    let parryCd = 0;
    let slashCd = 0;
    let spawnCd = 0.4;
    let perks = { twinSlash: false, vampiric: false, novaParry: false };
    let hpBar = null;
    let battleHud = null;
    let bossRef = null;

    wing.scenes.register('battle', {
      label: '裂隙讨伐战',
      icon: '⚔️',
      setup(g, w) {
        enemies = [];
        bullets = [];
        slashes = [];
        const shLv = w.save.get('shieldLv', 1);
        maxHp = 100 + (shLv - 1) * 15;
        hp = maxHp;
        score = 0;
        runGold = 0;
        kills = 0;
        wave = 1;
        draftShown = false;
        reviveUsed = false;
        parryCd = 0;
        slashCd = 0.2;
        spawnCd = 0.35;
        bossRef = null;
        perks = { twinSlash: false, vampiric: false, novaParry: false };

        g.music.play({ mood: 'battle', tempo: 128, seed: 52 });
        g.music.intensity = 0.6;

        const bg = g.sprite(gr => {
          gr.beginLinearGradientFill(0, 0, W, H, [
            { offset: 0, color: 0x0f172a },
            { offset: 1, color: 0x1e1035 }
          ])
            .drawRect(0, 0, W, H)
            .endFill();
          gr.lineStyle(1, 0x38bdf8, 0.12);
          for (let x = 64; x < W; x += 64) gr.moveTo(x, 0).lineTo(x, H);
          for (let y = 64; y < H; y += 64) gr.moveTo(0, y).lineTo(W, y);
        });
        w.tag(bg, { id: 'battle-arena', label: '星渊裂隙战场', role: 'backdrop' });

        hero = w.slot2d('forge-hero', {
          id: 'forge-hero',
          label: '星穹剑卫主角',
          role: 'hero',
          x: W / 2,
          y: H * 0.65,
          width: 56,
          height: 56,
          tunableKeys: ['baseHeroSpeed', 'parryRadius', 'slashRate'],
          fallbackDraw: gr => {
            gr.beginFill(0x38bdf8).drawRoundRect(-16, -18, 32, 36, 9).endFill();
            gr.beginFill(0xfef08a).drawCircle(0, -7, 8).endFill();
            gr.lineStyle(3.5, 0x67e8f9).moveTo(16, 8).lineTo(27, -18);
          }
        });

        hpBar = g.bar({ x: 18, y: 46, width: 180, height: 11, value: hp, max: maxHp, color: 0x34d399, back: 0x1e293b });
        battleHud = g.text('', { x: 18, y: 15, size: 17, color: 0xf8fafc, bold: true });

        g.button(
          '🏠 撤退回铁匠铺',
          {
            x: W - 92,
            y: 28,
            width: 146,
            height: 32,
            color: 0x1e293b,
            textColor: 0xcbd5e1,
            size: 12
          },
          () => {
            void w.scenes.goto('camp');
          }
        );

        g.text('方向键/触屏移动自动挥斩 · 按【空格】释放圣光弹反盾把敌弹反射轰杀首领！', {
          x: W / 2,
          y: H - 20,
          size: 12,
          color: 0x94a3b8,
          align: 'center'
        });

        const ch = w.save.get('chapter', 1);
        w.juice.banner(`⚔️ 第 ${ch} 章 · 星渊裂隙`, '击退前锋解锁肉鸽神技，迎战蚀月督军！', '#38bdf8', 1.5);
        w.state({ scene: 'battle', wave, score, runGold, hp, kills });
      },

      update(dt, g, w) {
        const monstersTable = w.table('monsters', DEFAULT_MONSTERS);
        const batRow = monstersTable.find(r => r.id === 'bat') || DEFAULT_MONSTERS[0];
        const golemRow = monstersTable.find(r => r.id === 'golem') || DEFAULT_MONSTERS[1];
        const bossRow = monstersTable.find(r => r.id === 'boss') || DEFAULT_MONSTERS[2];
        const ch = w.save.get('chapter', 1);
        const chapterScale = 1 + (ch - 1) * 0.22;

        const swordDmg = 18 + w.save.get('swordLv', 1) * 12;
        const parryRad =
          Number(w.tune('parryRadius', 125)) + (w.save.get('shieldLv', 1) - 1) * 18 + (perks.novaParry ? 42 : 0);
        const moveSpd = Number(w.tune('baseHeroSpeed', 245)) + (w.save.get('bootLv', 1) - 1) * 22;
        const slashRate = Number(w.tune('slashRate', 1.8));
        const goldMul = Number(w.tune('goldMultiplier', 1.5));

        const axis = g.keys.axis();
        let vx = axis.x,
          vy = axis.y;
        if (g.pointer.down && g.pointer.y > 62) {
          const dx = g.pointer.x - hero.x,
            dy = g.pointer.y - hero.y;
          const d = Math.hypot(dx, dy);
          if (d > 10) {
            vx = dx / d;
            vy = dy / d;
          }
        }
        hero.x = Math.max(32, Math.min(W - 32, hero.x + vx * moveSpd * dt));
        hero.y = Math.max(76, Math.min(H - 36, hero.y + vy * moveSpd * dt));

        parryCd = Math.max(0, parryCd - dt);
        if (g.keys.pressed('space') && parryCd <= 0) {
          parryCd = 0.65;
          g.sfx.play('bell', { pitch: 1.15 });
          const ring = g.sprite(gr => {
            gr.lineStyle(3.5, 0xfef08a, 0.95).drawCircle(0, 0, parryRad);
            gr.beginFill(0x38bdf8, 0.16).drawCircle(0, 0, parryRad).endFill();
          });
          ring.x = hero.x;
          ring.y = hero.y;
          ring.scaleX = 0.35;
          ring.scaleY = 0.35;
          g.tween(ring)
            .to({ scaleX: 1, scaleY: 1, alpha: 0 }, 0.24, 'quadOut')
            .call(() => g.remove(ring));

          let reflected = 0;
          for (const b of bullets) {
            if (!b.reflected && Math.hypot(b.sp.x - hero.x, b.sp.y - hero.y) <= parryRad) {
              b.reflected = true;
              b.vx = -b.vx * 2.1;
              b.vy = -b.vy * 2.1;
              const bx = b.sp.x,
                by = b.sp.y;
              g.remove(b.sp);
              b.sp = g.circle(bx, by, 9, 0xfef08a);
              reflected++;
            }
          }
          if (reflected > 0) {
            score += reflected * 120;
            g.hitStop(0.045);
            g.shake(6, 0.16);
            w.juice.popup(hero.x, hero.y - 34, `⚡ 完美弹反 x${reflected}!`, { color: 0xfde047, size: 20 });
            w.emitEvent('hit', `完美弹反 x${reflected}`);
          }
        }

        slashCd -= dt;
        if (slashCd <= 0 && enemies.length > 0) {
          slashCd = 1 / Math.max(0.5, slashRate);
          let nearest = enemies[0];
          let bestD = 99999;
          for (const en of enemies) {
            const d = Math.hypot(en.sp.x - hero.x, en.sp.y - hero.y);
            if (d < bestD) {
              bestD = d;
              nearest = en;
            }
          }
          if (nearest) {
            const baseAng = Math.atan2(nearest.sp.y - hero.y, nearest.sp.x - hero.x);
            const angles = perks.twinSlash ? [baseAng - 0.18, baseAng + 0.18] : [baseAng];
            for (const ang of angles) {
              const proj = g.sprite(gr => {
                gr.beginFill(0x67e8f9).drawRoundRect(-12, -4, 24, 8, 4).endFill();
              });
              proj.x = hero.x;
              proj.y = hero.y;
              proj.rotation = (ang * 180) / Math.PI;
              slashes.push({ sp: proj, vx: Math.cos(ang) * 520, vy: Math.sin(ang) * 520, dmg: swordDmg, life: 1.1 });
            }
            g.sfx.play('pop', { pitch: 1.25 });
          }
        }

        if (kills >= 5 && wave === 1) {
          wave = 2;
          if (!draftShown) {
            draftShown = true;
            w.juice.draftCards(
              '🎴 星穹剑卫 · 局内战技觉醒',
              [
                {
                  id: 'twin',
                  icon: '⚔️',
                  tag: '双生剑气',
                  name: '分影双星斩',
                  desc: '每次挥斩同时射出 2 道追踪星芒剑气'
                },
                { id: 'nova', icon: '🛡️', tag: '弹反扩域', name: '圣耀新星盾', desc: '空格完美弹反半径额外扩大 +42px' },
                { id: 'vamp', icon: '💖', tag: '续航汲取', name: '星魂汲取刃', desc: '每次击破魔物恢复 8 点生命值' }
              ],
              picked => {
                if (picked.id === 'twin') perks.twinSlash = true;
                if (picked.id === 'nova') perks.novaParry = true;
                if (picked.id === 'vamp') perks.vampiric = true;
              }
            );
          }
        } else if (kills >= 11 && wave === 2 && !bossRef) {
          wave = 3;
          const bossMax = Math.round(Number(bossRow.hp || 320) * chapterScale);
          const bSp = w.slot2d('boss-overlord', {
            id: 'boss-overlord',
            label: bossRow.name || '蚀月督军',
            role: 'boss',
            x: W / 2,
            y: 108,
            width: 84,
            height: 84,
            fallbackDraw: gr => {
              gr.beginFill(0xa855f7).drawCircle(0, 0, 34).endFill();
              gr.lineStyle(4, 0xf43f5e).drawCircle(0, 0, 40);
              gr.beginFill(0xfef08a).drawCircle(-11, -6, 5).drawCircle(11, -6, 5).endFill();
            }
          });
          bossRef = {
            row: bossRow,
            sp: bSp,
            hp: bossMax,
            maxHp: bossMax,
            speed: Number(bossRow.speed || 96),
            fireCd: 1.1,
            isBoss: true
          };
          enemies.push(bossRef);
          w.juice.banner(
            `👑 终幕首领 · ${bossRow.name}`,
            `生命值 ${bossMax}（可在右侧「数值配表」实时修改！）`,
            '#e879f9',
            1.8
          );
        }

        spawnCd -= dt;
        if (spawnCd <= 0 && wave < 3 && enemies.length < 6) {
          spawnCd = wave === 1 ? 0.95 : 0.78;
          const useGolem = wave === 2 && g.random.chance(0.45);
          const row = useGolem ? golemRow : batRow;
          const side = g.random.int(0, 2);
          const sx = side === 0 ? 40 : side === 1 ? W - 40 : g.random.range(120, W - 120);
          const sy = side === 2 ? 68 : g.random.range(90, 260);
          const eSp = g.sprite(gr => {
            if (useGolem) {
              gr.beginFill(0xf97316).drawRoundRect(-18, -18, 36, 36, 8).endFill();
              gr.lineStyle(2, 0xfde047).drawRoundRect(-18, -18, 36, 36, 8);
            } else {
              gr.beginFill(0xf43f5e).drawCircle(0, 0, 14).endFill();
              gr.beginFill(0xfecdd3).drawCircle(0, -3, 5).endFill();
            }
          });
          eSp.x = sx;
          eSp.y = sy;
          enemies.push({
            row,
            sp: eSp,
            hp: Math.round(Number(row.hp || 32) * chapterScale),
            speed: Number(row.speed || 110),
            fireCd: g.random.range(1.2, 2.2),
            isBoss: false
          });
        }

        for (let i = slashes.length - 1; i >= 0; i--) {
          const sl = slashes[i];
          sl.life -= dt;
          sl.sp.x += sl.vx * dt;
          sl.sp.y += sl.vy * dt;
          let hitDone = false;
          for (let j = enemies.length - 1; j >= 0; j--) {
            const en = enemies[j];
            const hitR = en.isBoss ? 44 : 24;
            if (Math.hypot(sl.sp.x - en.sp.x, sl.sp.y - en.sp.y) <= hitR) {
              en.hp -= sl.dmg;
              hitDone = true;
              w.juice.squash(en.sp, 1.22, 0.8, 0.12);
              w.juice.popup(en.sp.x, en.sp.y - 22, `-${sl.dmg}`, { color: 0x67e8f9, size: 15 });
              break;
            }
          }
          if (hitDone || sl.life <= 0) {
            g.remove(sl.sp);
            slashes.splice(i, 1);
          }
        }

        for (let i = enemies.length - 1; i >= 0; i--) {
          const en = enemies[i];
          if (en.hp <= 0) {
            const gained = Math.max(5, Math.round(Number(en.row.goldDrop || 20) * goldMul));
            runGold += gained;
            score += en.isBoss ? 1200 : 160;
            kills++;
            w.save.add('coins', gained);
            if (perks.vampiric) {
              hp = Math.min(maxHp, hp + 8);
              hpBar.value = hp;
            }
            g.burst(en.sp.x, en.sp.y, {
              color: en.isBoss ? 0xe879f9 : 0xfacc15,
              count: en.isBoss ? 36 : 14,
              speed: 240,
              life: 0.5
            });
            g.sfx.play('coin', { pitch: en.isBoss ? 0.9 : 1.2 });
            w.juice.popup(en.sp.x, en.sp.y - 18, `+${gained}🪙`, { color: 0xfde047, size: en.isBoss ? 22 : 16 });
            const wasBoss = en.isBoss;
            g.remove(en.sp);
            enemies.splice(i, 1);

            if (wasBoss) {
              const nextCh = w.save.add('chapter', 1, 1);
              lastBattleSummary = {
                victory: true,
                score,
                earnedGold: runGold,
                hpPct: Math.round((hp / maxHp) * 100),
                chapter: nextCh - 1
              };
              w.commercial.track('stage_win', lastBattleSummary);
              w.emitEvent('win', `讨伐首领成功 · 斩获 ${runGold} 星币`);
              void w.scenes.goto('result');
              return;
            }
            continue;
          }

          const dx = hero.x - en.sp.x,
            dy = hero.y - en.sp.y;
          const dist = Math.max(1, Math.hypot(dx, dy));
          if (en.isBoss) {
            en.sp.x = W / 2 + Math.sin(g.time * 1.4) * 240;
          } else {
            en.sp.x += (dx / dist) * en.speed * dt;
            en.sp.y += (dy / dist) * en.speed * dt;
          }

          en.fireCd -= dt;
          if (en.fireCd <= 0) {
            en.fireCd = en.isBoss ? 0.85 : 1.9;
            const shots = en.isBoss ? [-0.28, 0, 0.28] : [0];
            const baseA = Math.atan2(dy, dx);
            for (const off of shots) {
              const bSp = g.circle(en.sp.x, en.sp.y, en.isBoss ? 8 : 6, 0xf43f5e);
              bullets.push({
                sp: bSp,
                vx: Math.cos(baseA + off) * (en.isBoss ? 245 : 195),
                vy: Math.sin(baseA + off) * (en.isBoss ? 245 : 195),
                dmg: Number(en.row.damage || 14),
                reflected: false
              });
            }
          }

          if (!en.isBoss && dist < 28) {
            hp -= Number(en.row.damage || 12);
            hpBar.value = Math.max(0, hp);
            en.hp = 0;
            g.shake(6, 0.16);
            g.sfx.play('hit');
          }
        }

        for (let i = bullets.length - 1; i >= 0; i--) {
          const b = bullets[i];
          b.sp.x += b.vx * dt;
          b.sp.y += b.vy * dt;
          if (b.sp.x < -30 || b.sp.x > W + 30 || b.sp.y < -30 || b.sp.y > H + 30) {
            g.remove(b.sp);
            bullets.splice(i, 1);
            continue;
          }
          if (b.reflected) {
            for (const en of enemies) {
              if (Math.hypot(b.sp.x - en.sp.x, b.sp.y - en.sp.y) < (en.isBoss ? 46 : 26)) {
                const crit = swordDmg * 3;
                en.hp -= crit;
                g.burst(en.sp.x, en.sp.y, { color: 0xfef08a, count: 16, speed: 200, life: 0.35 });
                w.juice.popup(en.sp.x, en.sp.y - 26, `💥 弹反暴击 -${crit}`, { color: 0xfde047, size: 18 });
                g.remove(b.sp);
                bullets.splice(i, 1);
                break;
              }
            }
          } else if (Math.hypot(b.sp.x - hero.x, b.sp.y - hero.y) < 20) {
            hp -= b.dmg;
            hpBar.value = Math.max(0, hp);
            g.shake(5, 0.14);
            g.sfx.play('hit');
            w.juice.popup(hero.x, hero.y - 24, `-${b.dmg}`, { color: 0xfb7185, size: 16 });
            g.remove(b.sp);
            bullets.splice(i, 1);
          }
        }

        if (hp <= 0) {
          if (!reviveUsed) {
            reviveUsed = true;
            hp = 1;
            w.commercial.rewardedAd({
              placement: '剑卫力竭 · 圣光满血复活清屏',
              rewardText: '100% 满血 + 清空敌弹',
              onReward: () => {
                hp = maxHp;
                hpBar.value = hp;
                for (const b of bullets) g.remove(b.sp);
                bullets = [];
                g.burst(hero.x, hero.y, { color: 0x34d399, count: 32, speed: 260, life: 0.55 });
                w.juice.popup(hero.x, hero.y - 36, '✨ 圣光满血复苏！', { color: 0x6ee7b7, size: 20 });
              },
              onSkip: () => {
                lastBattleSummary = { victory: false, score, earnedGold: runGold, hpPct: 0, chapter: ch };
                void w.scenes.goto('result');
              }
            });
            return;
          }
          lastBattleSummary = { victory: false, score, earnedGold: runGold, hpPct: 0, chapter: ch };
          void w.scenes.goto('result');
          return;
        }

        const bossTag = bossRef ? `  ·  👑 首领HP ${Math.max(0, bossRef.hp)}/${bossRef.maxHp}` : `  ·  第 ${wave}/3 波`;
        battleHud.text = `第 ${ch} 章${bossTag}   ·   本局收获 +${runGold}🪙   ·   ${score} 分`;
        w.state({ scene: 'battle', wave, score, runGold, hp, kills });
      }
    });

    // =========================================================================
    // SCENE 3: 🏆 loot results: S-rank grading, star coins doubled by rewarded video, and the return to the smithy
    // =========================================================================
    let doubledClaimed = false;
    wing.scenes.register('result', {
      label: '章节结算',
      icon: '🏆',
      setup(g, w) {
        doubledClaimed = false;
        g.music.play({ mood: lastBattleSummary.victory ? 'triumph' : 'calm', tempo: 108, seed: 88 });

        g.sprite(gr => {
          gr.beginLinearGradientFill(0, 0, 0, H, [
            { offset: 0, color: 0x172554 },
            { offset: 1, color: 0x070b16 }
          ])
            .drawRect(0, 0, W, H)
            .endFill();
          gr.beginFill(0x0f172a, 0.92).drawRoundRect(230, 78, 500, 380, 20).endFill();
          gr.lineStyle(2, 0xfacc15, 0.55).drawRoundRect(230, 78, 500, 380, 20);
        });

        const rankInfo = w.juice.rankFromScore(lastBattleSummary.score, 900, lastBattleSummary.hpPct);
        g.text(
          lastBattleSummary.victory ? `🏆 第 ${lastBattleSummary.chapter} 章讨伐大捷！` : '🛡️ 战术撤退 · 战利品已保全',
          {
            x: W / 2,
            y: 112,
            size: 24,
            color: 0xfef08a,
            bold: true,
            align: 'center'
          }
        );
        g.text(`本局评级：${rankInfo.label}`, {
          x: W / 2,
          y: 162,
          size: 20,
          color: rankInfo.color,
          bold: true,
          align: 'center'
        });

        const goldTxt = g.text(
          `本局入库星币：+${lastBattleSummary.earnedGold} 🪙（金库总计 ${w.save.get('coins', 0)} 🪙）`,
          {
            x: W / 2,
            y: 215,
            size: 15,
            color: 0xe2e8f0,
            align: 'center'
          }
        );

        const bonusAmt = Math.max(50, lastBattleSummary.earnedGold);
        const adBtn = g.button(
          `📺 看激励视频再领双倍红利 (+${bonusAmt} 🪙)`,
          {
            x: W / 2,
            y: 300,
            width: 340,
            height: 48,
            color: 0xca8a04,
            textColor: 0x0f172a,
            size: 14.5
          },
          () => {
            if (doubledClaimed) return;
            w.commercial.rewardedAd({
              placement: '章节结算双倍星币大奖',
              rewardText: `额外 +${bonusAmt} 🪙 星币`,
              onReward: () => {
                doubledClaimed = true;
                const total = w.save.add('coins', bonusAmt);
                goldTxt.text = `🎉 双倍已到账：+${lastBattleSummary.earnedGold + bonusAmt} 🪙（金库总计 ${total} 🪙）`;
                if (adBtn?.label) adBtn.label.text = '✅ 已领取双倍战利品';
                g.burst(W / 2, 260, { color: 0xfde047, count: 36, speed: 260, life: 0.6 });
              }
            });
          }
        );

        g.button(
          '🏠 返回星穹铁匠铺升级神装 (Space)',
          {
            x: W / 2,
            y: 374,
            width: 340,
            height: 46,
            color: 0x0284c7,
            textColor: 0xffffff,
            size: 14.5
          },
          () => {
            void w.scenes.goto('camp');
          }
        );

        w.state({ scene: 'result', ...lastBattleSummary, coins: w.save.get('coins', 0) });
      },
      update(_dt, g, w) {
        if (g.keys.pressed('space', 'enter')) {
          void w.scenes.goto('camp');
        }
      }
    });

    await wing.scenes.start('camp', game);
  },

  update(dt, game, wing) {
    wing.scenes.step(dt, game);
  }
});
