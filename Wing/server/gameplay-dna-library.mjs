// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing High-Playability Gameplay DNA Library (v2 · Anti-Toy Commercial Depth Engine)
 *
 * Every synthesized game from a 1-sentence spark includes:
 *  1. Skill-Expressive Core Counterplay (Perfect Parry / Graze / Smash Shot / Rhythm Fever / Vision-Cone Lure / Auto-Orbit Synergy)
 *  2. 3-Act Flow Escalation (Wave 1 Onboarding -> Mid-Run 3-Choice Roguelite Perk Draft -> Wave 2 Elites -> Wave 3 Multi-Attack Boss Finale!)
 *  3. Full 60FPS Game Feel via `wing.juice` (Floating Popups, Squash & Stretch, Ghost Trails, Fair Danger Telegraphs, Hit-Stop, S/A/B Rank & Persistent Best Score)
 */

/**
 * What an offline game is made of, from its brief. `choices` are what the creator picked when making it: `dimension`
 * `'2d'` or `'3d'` and `orientation` `'landscape'` or `'portrait'` decide over what the brief's words suggest.
 */
export function inferRichGameBlueprint(brief, attachments = [], choices = {}) {
  const text = String(brief || '');
  const hasVideo = attachments.some(a => (a.mimeType || a.dataUrl || '').includes('video'));
  const hasImage = attachments.some(a => (a.mimeType || a.dataUrl || '').includes('image'));
  const uploadedImgUrl = attachments.find(a => a.savedUrl)?.savedUrl || null;

  let theme = {
    name: '星夜琉璃',
    bg: '0x080d1e',
    bgGradTop: '0x152244',
    bgGradBot: '0x060a16',
    heroColor: '0x38bdf8',
    accentColor: '0xfacc15',
    hazardColor: '0xf43f5e',
    bossColor: '0xc084fc',
    mood: 'mystery',
    heroNoun: '星辉游侠',
    orbNoun: '星芒晶核',
    enemyNoun: '暗影裂隙',
    bossNoun: '蚀月主宰',
    skillNoun: '星璇弹反波'
  };

  if (/深海|潜艇|鱼|海洋|水下|珊瑚|乌贼|鲸|ocean|sea|sub/i.test(text)) {
    theme = {
      name: '深渊荧光',
      bg: '0x041724',
      bgGradTop: '0x0b3549',
      bgGradBot: '0x020e17',
      heroColor: '0x2dd4bf',
      accentColor: '0xfde047',
      hazardColor: '0xfb7185',
      bossColor: '0xa855f7',
      mood: 'mystery',
      heroNoun: '荧光潜航艇',
      orbNoun: '深渊金珠',
      enemyNoun: '赤焰乌贼',
      bossNoun: '深海克拉肯巨兽',
      skillNoun: '超频声呐脉冲'
    };
  } else if (/赛博|霓虹|黑客|机甲|激光|滑板|无人机|cyber|neon|mech/i.test(text)) {
    theme = {
      name: '霓虹骇客',
      bg: '0x09051a',
      bgGradTop: '0x1e1042',
      bgGradBot: '0x050310',
      heroColor: '0x22d3ee',
      accentColor: '0xe879f9',
      hazardColor: '0xf43f5e',
      bossColor: '0xfbbf24',
      mood: 'battle',
      heroNoun: '霓虹义体特工',
      orbNoun: '超频密钥',
      enemyNoun: '猎杀浮游炮',
      bossNoun: '天网核心母体',
      skillNoun: '电磁过载弹反'
    };
  } else if (/森林|萤火|古树|精灵|花|草|鹿|自然|forest|firefly/i.test(text)) {
    theme = {
      name: '幽林圣树',
      bg: '0x061913',
      bgGradTop: '0x103526',
      bgGradBot: '0x04100c',
      heroColor: '0xa3e635',
      accentColor: '0xfef08a',
      hazardColor: '0xf97316',
      bossColor: '0xe879f9',
      mood: 'calm',
      heroNoun: '巡林萤光使',
      orbNoun: '古树花露',
      enemyNoun: '蚀木暗蛛',
      bossNoun: '枯萎树魔领主',
      skillNoun: '森之绽放金波'
    };
  } else if (/火|熔岩|地牢|龙|铁匠|剑|勇者|骑士|lava|dungeon|dragon|sword/i.test(text)) {
    theme = {
      name: '熔炉战纪',
      bg: '0x190807',
      bgGradTop: '0x3b1210',
      bgGradBot: '0x100404',
      heroColor: '0xfbbf24',
      accentColor: '0x38bdf8',
      hazardColor: '0xef4444',
      bossColor: '0xf97316',
      mood: 'battle',
      heroNoun: '炽焰剑卫',
      orbNoun: '龙晶余烬',
      enemyNoun: '灰烬魔像',
      bossNoun: '炼狱赤龙皇',
      skillNoun: '烈阳振刀斩'
    };
  } else if (/大漠|敦煌|飞天|沙|古风|武侠|江湖|墨|竹|侠|剑仙|修仙/i.test(text)) {
    theme = {
      name: '剑墨山河',
      bg: '0x18130e',
      bgGradTop: '0x33261a',
      bgGradBot: '0x0f0b08',
      heroColor: '0xf59e0b',
      accentColor: '0x2dd4bf',
      hazardColor: '0xe11d48',
      bossColor: '0xa78bfa',
      mood: 'tense',
      heroNoun: '御剑青衣客',
      orbNoun: '太虚灵气',
      enemyNoun: '玄煞魔影',
      bossNoun: '九幽冥凰',
      skillNoun: '万剑归宗震'
    };
  }

  const is3D =
    choices.dimension === '3d' ||
    (choices.dimension !== '2d' && /3d|三维|立体|第一人称|第三人称|山谷|世界/i.test(text));
  const isPortrait =
    choices.orientation === 'portrait' ||
    (choices.orientation !== 'landscape' && /竖屏|单手|手机|9:16|portrait/i.test(text));

  let archetype = 'counter-pulse';
  if (is3D) {
    archetype = 'world3d-arena';
  } else if (/弹反|擦弹|振刀|护盾反击|parry|graze/i.test(text)) {
    archetype = 'counter-pulse';
  } else if (/弹球|砖块|打砖|反弹|折射|台球|乒乓|泡泡|pinball|breakout|ricochet|bounce/i.test(text)) {
    archetype = 'ricochet-prism';
  } else if (/潜行|偷|迷雾|躲猫猫|捉迷藏|警戒|探照灯|视野|解谜|逃脱|stealth|sneak|heist/i.test(text)) {
    archetype = 'stealth-sonar';
  } else if (
    /节奏|音游|音律|星拍|三轨|假动作|节拍|接住|落下|打铁|切水果|反应|预判|rhythm|catch|beat/i.test(text) ||
    hasVideo
  ) {
    archetype = 'telegraph-catcher';
  } else if (/幸存者|割草|肉鸽|塔防|弹幕|射击|飞船|战机|survivor|roguelite|shooter/i.test(text) || isPortrait) {
    archetype = 'survivor-swarm';
  }

  // The game is named in the creator's own words: the first clause of the brief, without the request around it.
  // A theme name stands in only when the brief offers no words. Quotes, braces and backslashes are left out, because
  // the title is written into the generated game's source.
  const cleaned = text
    .replace(
      /^(请)?\s*(帮我|给我)?\s*(我想要?|我要)?\s*(做|写|设计|生成|来)?\s*(一个|一款|一部|一只|个|款)?\s*(关于)?\s*/u,
      ''
    )
    .replace(/^(please\s+)?((make|build|create|design)\s+(me\s+)?)?(a|an)\s+/iu, '')
    .trim();
  const clause = (cleaned.split(/[，。！？；：,.!?;:\n]/u)[0] || '').trim();
  const words = clause.replace(/['"`\\${}<>]/gu, '').trim();
  // "猫的游戏" keeps its ending; a one-character name would not read as a title.
  const bare = words.replace(/(的)?(小)?游戏$/u, '').trim();
  const named = Array.from(bare).length >= 2 ? bare : words;
  const shortTitle = !named
    ? theme.name
    : /[㐀-鿿]/u.test(named)
      ? Array.from(named).slice(0, 16).join('')
      : named.split(/\s+/).slice(0, 6).join(' ');

  return { theme, is3D, isPortrait, archetype, shortTitle, hasImage, hasVideo, uploadedImgUrl };
}

export function synthesizeDeepPlayableFromSpark(brief, attachments = [], choices = {}) {
  const info = inferRichGameBlueprint(brief, attachments, choices);
  const { theme, isPortrait, archetype, shortTitle, hasImage, hasVideo, uploadedImgUrl } = info;
  const width = isPortrait ? 450 : 960;
  const height = isPortrait ? 800 : 540;
  const mediaBadge = hasVideo ? '（已融合视频节拍）' : hasImage ? '（已挂载参考图色板）' : '';

  if (archetype === 'world3d-arena') {
    return buildWorld3dBossArena({ brief, shortTitle, theme, mediaBadge, uploadedImgUrl });
  }
  if (archetype === 'ricochet-prism') {
    return buildRicochetPrismBreaker({
      brief,
      shortTitle,
      theme,
      width,
      height,
      isPortrait,
      mediaBadge,
      uploadedImgUrl
    });
  }
  if (archetype === 'telegraph-catcher') {
    return buildTelegraphRhythmClash({
      brief,
      shortTitle,
      theme,
      width,
      height,
      isPortrait,
      mediaBadge,
      uploadedImgUrl
    });
  }
  if (archetype === 'survivor-swarm') {
    return buildSurvivorBulletHeaven({
      brief,
      shortTitle,
      theme,
      width,
      height,
      isPortrait,
      mediaBadge,
      uploadedImgUrl
    });
  }
  if (archetype === 'stealth-sonar') {
    return buildStealthSonarHeist({ brief, shortTitle, theme, width, height, isPortrait, mediaBadge, uploadedImgUrl });
  }
  return buildCounterPulseArena({ brief, shortTitle, theme, width, height, isPortrait, mediaBadge, uploadedImgUrl });
}

// ============================================================================
// ARCHETYPE 1: Counter-Pulse Arena (Graze + Perfect Bullet Parry + 3-Choice Perk + Boss!)
// ============================================================================
function buildCounterPulseArena({ brief, shortTitle, theme, width, height, isPortrait, mediaBadge, uploadedImgUrl }) {
  const gameMjs = `// SPDX-License-Identifier: Apache-2.0
// 《${shortTitle}》 — Deep Counter-Pulse & Boss Roguelite on Egret Engine 7.0.6
import { wingPlay } from '/runtime/wing-sdk.mjs';

const W = ${width};
const H = ${height};

let hero, pulseRing, orbs, enemies, bullets, boss, bossBar, hpBar, hudTop, hudSub;
let score, bestScore, combo, maxCombo, hp, wave, killsInWave, perkPicked, perks;
let pulseCd, spawnTimer, bulletTimer, trailTimer, bossAttackTimer, bossStunTimer, ended;

await wingPlay({
  width: W,
  height: H,
  background: ${theme.bg},
  setup(game, wing) {
    orbs = [];
    enemies = [];
    bullets = [];
    boss = null;
    score = 0;
    bestScore = game.load('bestScore', 0);
    combo = 0;
    maxCombo = 0;
    hp = 100;
    wave = 1;
    killsInWave = 0;
    perkPicked = false;
    perks = { splitShot: false, megaMagnet: false, overdrive: false };
    pulseCd = 0;
    spawnTimer = 0.25;
    bulletTimer = 1.1;
    trailTimer = 0;
    bossAttackTimer = 1.6;
    bossStunTimer = 0;
    ended = false;

    game.sfx.define('parry-bell', [
      { wave: 'triangle', from: 660, to: 1320, seconds: 0.09, volume: 0.45 },
      { wave: 'sine', from: 1320, to: 1760, seconds: 0.16, volume: 0.36 }
    ]);
    game.sfx.define('graze-spark', [
      { wave: 'sine', from: 980, to: 1480, seconds: 0.06, volume: 0.22 }
    ]);
    game.music.play({ mood: '${theme.mood}', tempo: 120, seed: 23 });
    game.music.intensity = 0.42;

    const bg = game.sprite(g => {
      g.beginLinearGradientFill(0, 0, 0, H, [
        { offset: 0, color: ${theme.bgGradTop} },
        { offset: 1, color: ${theme.bgGradBot} }
      ]).drawRect(0, 0, W, H).endFill();
      g.lineStyle(1, 0x334155, 0.26);
      for (let x = 64; x < W; x += 64) g.moveTo(x, 0).lineTo(x, H);
      for (let y = 64; y < H; y += 64) g.moveTo(0, y).lineTo(W, y);
      g.beginRadialGradientFill(W / 2, H / 2, Math.min(W, H) * 0.46, [
        { offset: 0, color: ${theme.heroColor}, alpha: 0.08 },
        { offset: 1, color: ${theme.bg}, alpha: 0 }
      ]).drawCircle(W / 2, H / 2, Math.min(W, H) * 0.46).endFill();
    });
    wing.tag(bg, { id: 'arena-bg', label: '${theme.name}战境', role: 'backdrop' });

    pulseRing = game.sprite(g => {
      g.lineStyle(4, ${theme.accentColor}, 0.95).drawCircle(0, 0, 48);
      g.beginFill(${theme.heroColor}, 0.12).drawCircle(0, 0, 48).endFill();
    });
    pulseRing.visible = false;

    hero = wing.slot2d('spark-hero', {
      id: 'spark-hero',
      label: '${theme.heroNoun}',
      role: 'hero',
      x: W / 2,
      y: H * 0.66,
      width: 58,
      height: 58,
      tunableKeys: ['heroSpeed', 'parryRadius', 'parryCooldown'],
      fallbackDraw: g => {
        g.beginRadialGradientFill(0, 0, 36, [
          { offset: 0, color: ${theme.heroColor}, alpha: 0.55 },
          { offset: 1, color: ${theme.heroColor}, alpha: 0 }
        ]).drawCircle(0, 0, 36).endFill();
        g.beginFill(${theme.heroColor}).moveTo(0, -24).lineTo(20, 16).lineTo(0, 9).lineTo(-20, 16).lineTo(0, -24).endFill();
        g.beginFill(${theme.accentColor}).drawCircle(0, -4, 7).endFill();
      }
    });

    hpBar = game.bar({ x: 18, y: 48, width: 176, height: 11, value: 100, max: 100, color: ${theme.heroColor}, back: 0x1e293b });
    bossBar = game.bar({ x: W / 2 - 140, y: 50, width: 280, height: 12, value: 100, max: 100, color: ${theme.bossColor}, back: 0x1e293b });
    bossBar.visible = false;

    hudTop = game.text('《${shortTitle}》 · 第 1 幕 · 得分 0', { x: 18, y: 15, size: 18, color: 0xf8fafc, bold: true });
    hudSub = game.text('移动走位擦弹充能，按【空格】释放${theme.skillNoun}——命中敌弹可【完美弹反】反杀！${mediaBadge}', {
      x: W / 2, y: H - 26, size: 12.5, color: 0x94a3b8, align: 'center'
    });

    wing.juice.banner('⚔️ 第 1 幕 · 初入${theme.name}', '擦过红弹充能，按空格【完美弹反】敌方弹幕！', '#67e8f9', 1.5);
    wing.state({ phase: 'wave1', wave, score, combo, hp });
  },

  update(dt, game, wing) {
    if (ended) {
      if (game.keys.pressed('space', 'enter')) game.restart();
      return;
    }

    const baseSpeed = Number(wing.tune('heroSpeed', 255)) * (perks.overdrive ? 1.25 : 1);
    const parryRadius = Number(wing.tune('parryRadius', 125)) * (perks.megaMagnet ? 1.38 : 1);
    const parryCdMax = Number(wing.tune('parryCooldown', 0.68)) * (perks.overdrive ? 0.66 : 1);
    const enemySpeed = Number(wing.tune('enemySpeed', 115));
    const bossMaxHp = Math.max(80, Number(wing.tune('bossHp', 240)));

    // 1. Hero Movement + Ghost Trail + Squash
    const axis = game.keys.axis();
    let vx = axis.x, vy = axis.y;
    if (game.pointer.down) {
      const dx = game.pointer.x - hero.x;
      const dy = game.pointer.y - hero.y;
      const d = Math.hypot(dx, dy);
      if (d > 10) { vx = dx / d; vy = dy / d; }
    }
    hero.x = Math.max(30, Math.min(W - 30, hero.x + vx * baseSpeed * dt));
    hero.y = Math.max(82, Math.min(H - 42, hero.y + vy * baseSpeed * dt));
    hero.rotation = vx * 12;

    trailTimer -= dt;
    if (trailTimer <= 0 && (Math.abs(vx) > 0.1 || Math.abs(vy) > 0.1)) {
      trailTimer = 0.06;
      wing.juice.trail(hero.x, hero.y, { color: ${theme.heroColor}, radius: 11, alpha: 0.28, life: 0.18 });
    }

    // 2. Counter-Pulse & Perfect Bullet Parry!
    pulseCd = Math.max(0, pulseCd - dt);
    if (game.keys.pressed('space') && pulseCd <= 0) {
      pulseCd = parryCdMax;
      wing.juice.squash(hero, 1.34, 0.72, 0.18);
      pulseRing.visible = true;
      pulseRing.x = hero.x; pulseRing.y = hero.y;
      pulseRing.scaleX = 0.25; pulseRing.scaleY = 0.25; pulseRing.alpha = 1;
      const sc = parryRadius / 48;
      game.tween(pulseRing).to({ scaleX: sc, scaleY: sc, alpha: 0 }, 0.36, 'quadOut').call(() => {
        pulseRing.visible = false;
      });

      let parriedCount = 0;
      for (const b of bullets) {
        if (!b.reflected && Math.hypot(b.s.x - hero.x, b.s.y - hero.y) <= parryRadius) {
          b.reflected = true;
          parriedCount++;
          b.s.alpha = 1;
          // Aim reflected golden bolt directly at Boss or nearest enemy!
          const target = boss ? boss.node : enemies[0]?.node;
          const ang = target ? Math.atan2(target.y - b.s.y, target.x - b.s.x) : -Math.PI / 2;
          b.vx = Math.cos(ang) * 460;
          b.vy = Math.sin(ang) * 460;
          game.burst(b.s.x, b.s.y, { color: ${theme.accentColor}, count: 14, speed: 180, life: 0.35, size: 3.5 });

          if (perks.splitShot) {
            for (const off of [-0.26, 0.26]) {
              const extra = game.circle(b.s.x, b.s.y, 7, ${theme.accentColor});
              bullets.push({ s: extra, vx: Math.cos(ang + off) * 440, vy: Math.sin(ang + off) * 440, reflected: true, grazed: true });
            }
          }
        }
      }

      for (const e of enemies) {
        const dx = e.node.x - hero.x, dy = e.node.y - hero.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < parryRadius) {
          e.hp -= 18;
          e.node.x += (dx / d) * 36;
          e.node.y += (dy / d) * 36;
          wing.juice.squash(e.node, 1.3, 0.7, 0.14);
        }
      }

      if (parriedCount > 0) {
        combo += parriedCount;
        maxCombo = Math.max(maxCombo, combo);
        const pts = parriedCount * 120 * Math.min(4, 1 + Math.floor(combo / 4));
        score += pts;
        game.hitStop(0.055);
        game.shake(6, 0.18);
        game.sfx.play('parry-bell', { pitch: Math.min(1.5, 1 + combo * 0.04) });
        wing.juice.popup(hero.x, hero.y - 30, '💥 完美弹反 +' + pts + (combo > 2 ? ' x' + combo : ''), { color: 0xfde047, size: 20 });
        wing.emitEvent('hit', '完美弹反 x' + parriedCount);
      } else {
        game.sfx.play('jump', { pitch: 1.15 });
        wing.emitEvent('bell', '释放${theme.skillNoun}');
      }
    }

    // 3. Wave Progression -> Mid-Run 3-Choice Perk Draft -> Boss Finale!
    if (wave === 1 && killsInWave >= 4 && !perkPicked) {
      perkPicked = true;
      wave = 2;
      killsInWave = 0;
      wing.juice.draftCards('🎴 第一幕突破 · 选择战技进化流派', [
        { id: 'split', icon: '⚡', tag: '弹反特化', name: '雷链三重折射', desc: '完美弹反敌弹时额外分裂出 2 道黄金追踪雷矢，秒杀群敌与首领护甲' },
        { id: 'magnet', icon: '🧲', tag: '续航范围', name: '引力星璇护盾', desc: '${theme.skillNoun}半径扩大 38%，强力磁吸全场${theme.orbNoun}并立即恢复 35 点护盾' },
        { id: 'overdrive', icon: '🔥', tag: '极速身法', name: '超频疾影核心', desc: '移速提升 25%，技能冷却缩减 34%，极限擦弹得分翻倍' }
      ], (picked) => {
        if (picked.id === 'split') perks.splitShot = true;
        else if (picked.id === 'magnet') { perks.megaMagnet = true; hp = Math.min(100, hp + 35); hpBar.value = hp; }
        else perks.overdrive = true;
        game.music.intensity = 0.68;
        wing.juice.banner('⚡ 第 2 幕 · 精英猎杀阵', '小心红线狙击预警！善用新流派突围', '#e879f9', 1.5);
      });
    }

    if (wave === 2 && killsInWave >= 5 && !boss) {
      wave = 3;
      bossBar.visible = true;
      bossBar.max = bossMaxHp;
      bossBar.value = bossMaxHp;
      const bossNode = game.sprite(g => {
        g.beginRadialGradientFill(0, 0, 62, [
          { offset: 0, color: ${theme.bossColor}, alpha: 0.5 },
          { offset: 1, color: ${theme.bossColor}, alpha: 0 }
        ]).drawCircle(0, 0, 62).endFill();
        g.beginFill(${theme.bossColor}).drawRoundRect(-36, -30, 72, 60, 18).endFill();
        g.beginFill(0x090d1a).drawCircle(-13, -4, 6).drawCircle(13, -4, 6).endFill();
        g.beginFill(${theme.accentColor}).drawCircle(-13, -4, 2.5).drawCircle(13, -4, 2.5).endFill();
        g.lineStyle(3, ${theme.hazardColor}, 0.9).drawCircle(0, 0, 42);
      });
      bossNode.x = W / 2;
      bossNode.y = 118;
      wing.tag(bossNode, { id: 'final-boss', label: '首领·${theme.bossNoun}', role: 'boss', tunableKeys: ['bossHp', 'enemySpeed'] });
      boss = { node: bossNode, hp: bossMaxHp, maxHp: bossMaxHp, parriesTaken: 0, vx: 130 };
      game.music.play({ mood: 'battle', tempo: 132, seed: 9 });
      game.music.intensity = 0.95;
      game.shake(8, 0.3);
      wing.juice.banner('⚠️ 终幕首领 · ${theme.bossNoun}降临！', '弹反首领弹幕累计 3 次可击碎护甲进入 BREAK 双倍伤害！', '#f43f5e', 2.0);
      wing.emitEvent('milestone', '终幕首领降临');
    }

    // 4. Spawn Enemies & Collectibles (Waves 1 & 2)
    spawnTimer -= dt;
    if (wave < 3 && spawnTimer <= 0 && enemies.length < (wave === 1 ? 4 : 6)) {
      spawnTimer = wave === 1 ? 1.25 : 0.95;
      const ex = game.random.int(56, W - 56);
      const ey = game.random.int(88, Math.round(H * 0.42));
      const elite = wave === 2 && game.random.chance(0.45);
      const en = game.sprite(g => {
        g.beginFill(elite ? ${theme.bossColor} : ${theme.hazardColor}).drawRoundRect(-18, -18, 36, 36, elite ? 6 : 18).endFill();
        g.beginFill(0xffffff).drawCircle(-6, -3, 3).drawCircle(6, -3, 3).endFill();
      });
      en.x = ex; en.y = ey;
      wing.tag(en, { label: elite ? '精英·${theme.enemyNoun}' : '${theme.enemyNoun}', role: 'enemy', tunableKeys: ['enemySpeed'] });
      enemies.push({ node: en, hp: elite ? 42 : 24, elite, fireCd: elite ? 1.1 : 1.5, phase: game.random.int(0, 6) });
    }

    // 5. Update Enemies & Firing (with Sniper Telegraph Beam in Wave 2!)
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      e.node.x = Math.max(36, Math.min(W - 36, e.node.x + Math.sin(game.time * 2.1 + e.phase) * enemySpeed * 0.65 * dt));
      e.fireCd -= dt;
      if (e.fireCd <= 0) {
        e.fireCd = e.elite ? 1.65 : 1.9;
        if (e.elite) {
          const sx = e.node.x, sy = e.node.y, tx = hero.x, ty = hero.y;
          wing.juice.telegraphBeam(sx, sy, tx, ty, 0.48, () => {
            if (ended) return;
            const ang = Math.atan2(ty - sy, tx - sx);
            const shot = game.circle(sx, sy, 8, ${theme.hazardColor});
            bullets.push({ s: shot, vx: Math.cos(ang) * 290, vy: Math.sin(ang) * 290, reflected: false, grazed: false });
          });
        } else {
          const ang = Math.atan2(hero.y - e.node.y, hero.x - e.node.x);
          const shot = game.circle(e.node.x, e.node.y, 7, ${theme.hazardColor});
          bullets.push({ s: shot, vx: Math.cos(ang) * 195, vy: Math.sin(ang) * 195, reflected: false, grazed: false });
        }
      }

      if (e.hp <= 0) {
        killsInWave++;
        score += e.elite ? 180 : 90;
        game.hitStop(0.035);
        game.burst(e.node.x, e.node.y, { color: ${theme.accentColor}, count: 18, speed: 200, life: 0.45, size: 3.5 });
        const drop = game.circle(e.node.x, e.node.y, 9, ${theme.accentColor});
        orbs.push(drop);
        game.remove(e.node);
        enemies.splice(i, 1);
      }
    }

    // 6. Boss AI (Radial Barrage + Telegraphed Ground Shockwaves + Stun Break!)
    if (boss) {
      bossStunTimer = Math.max(0, bossStunTimer - dt);
      if (bossStunTimer <= 0) {
        boss.node.x += boss.vx * dt;
        if (boss.node.x < 90 || boss.node.x > W - 90) boss.vx *= -1;
        bossAttackTimer -= dt;
        if (bossAttackTimer <= 0) {
          bossAttackTimer = boss.hp < boss.maxHp * 0.5 ? 1.25 : 1.65;
          // Radial fan of parryable orbs!
          for (let k = -2; k <= 2; k++) {
            const ang = Math.PI / 2 + k * 0.28;
            const shot = game.circle(boss.node.x, boss.node.y + 24, 8.5, ${theme.hazardColor});
            bullets.push({ s: shot, vx: Math.cos(ang) * 215, vy: Math.sin(ang) * 215, reflected: false, grazed: false });
          }
          // Phase 2 ground AoE telegraph slam!
          if (boss.hp < boss.maxHp * 0.65) {
            const tx = hero.x, ty = hero.y;
            wing.juice.telegraphRing(tx, ty, 54, 0.72, () => {
              if (ended) return;
              game.burst(tx, ty, { color: ${theme.hazardColor}, count: 22, speed: 210, life: 0.45, size: 4 });
              game.shake(5, 0.16);
              if (Math.hypot(hero.x - tx, hero.y - ty) < 52) {
                hp = Math.max(0, hp - 18);
                hpBar.value = hp;
                combo = 0;
                wing.juice.popup(hero.x, hero.y - 24, '-18 震波受击', { color: 0xfb7185, size: 17 });
              }
            });
          }
        }
      }
    }

    // 7. Update Bullets (Graze + Reflected Homing Hit + Player Damage)
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.s.x += b.vx * dt;
      b.s.y += b.vy * dt;
      if (b.s.x < -30 || b.s.x > W + 30 || b.s.y < -30 || b.s.y > H + 30) {
        game.remove(b.s);
        bullets.splice(i, 1);
        continue;
      }

      if (b.reflected) {
        wing.juice.trail(b.s.x, b.s.y, { color: ${theme.accentColor}, radius: 6, alpha: 0.45, life: 0.14 });
        // Check hit against Boss
        if (boss && Math.hypot(b.s.x - boss.node.x, b.s.y - boss.node.y) < 46) {
          const dmg = bossStunTimer > 0 ? 52 : 28;
          boss.hp = Math.max(0, boss.hp - dmg);
          boss.parriesTaken++;
          bossBar.value = boss.hp;
          wing.juice.squash(boss.node, 1.25, 0.78, 0.15);
          game.hitStop(0.045);
          game.burst(b.s.x, b.s.y, { color: ${theme.accentColor}, count: 16, speed: 220, life: 0.4, size: 4 });
          if (boss.parriesTaken % 3 === 0 && bossStunTimer <= 0) {
            bossStunTimer = 2.4;
            wing.juice.popup(boss.node.x, boss.node.y - 44, '💥 破甲硬直 BREAK! (伤害翻倍)', { color: 0x67e8f9, size: 19 });
          } else {
            wing.juice.popup(boss.node.x, boss.node.y - 32, '-' + dmg + ' 暴击!', { color: 0xfde047, size: 18 });
          }
          game.remove(b.s);
          bullets.splice(i, 1);
          continue;
        }
        // Check hit against Enemies
        let hitEnemy = false;
        for (const e of enemies) {
          if (Math.hypot(b.s.x - e.node.x, b.s.y - e.node.y) < 28) {
            e.hp -= 45;
            hitEnemy = true;
            break;
          }
        }
        if (hitEnemy) {
          game.remove(b.s);
          bullets.splice(i, 1);
        }
        continue;
      }

      // Enemy bullet vs Hero: Graze or Hit
      const distHero = Math.hypot(b.s.x - hero.x, b.s.y - hero.y);
      if (distHero < 19) {
        hp = Math.max(0, hp - 16);
        combo = 0;
        hpBar.value = hp;
        game.hitStop(0.06);
        game.shake(7, 0.22);
        game.flash(${theme.hazardColor}, 0.14);
        game.sfx.play('hurt');
        wing.juice.popup(hero.x, hero.y - 26, '-16 护盾受损', { color: 0xfb7185, size: 17 });
        game.remove(b.s);
        bullets.splice(i, 1);
        wing.emitEvent('miss', '受到弹幕命中 (HP ' + hp + ')');
      } else if (!b.grazed && distHero < 48) {
        b.grazed = true;
        pulseCd = Math.max(0, pulseCd - 0.18);
        const gPts = perks.overdrive ? 70 : 35;
        score += gPts;
        game.sfx.play('graze-spark');
        wing.juice.popup(hero.x, hero.y - 20, '⚡ 极限擦弹 +' + gPts, { color: 0x67e8f9, size: 15 });
      }
    }

    // 8. Collect Dropped Orbs
    for (let i = orbs.length - 1; i >= 0; i--) {
      const o = orbs[i];
      const d = Math.hypot(hero.x - o.x, hero.y - o.y);
      if (d < (perks.megaMagnet ? 240 : 120)) {
        o.x += ((hero.x - o.x) / (d || 1)) * 290 * dt;
        o.y += ((hero.y - o.y) / (d || 1)) * 290 * dt;
      }
      if (d < 26) {
        score += 65;
        combo++;
        maxCombo = Math.max(maxCombo, combo);
        game.sfx.play('coin', { pitch: Math.min(1.6, 1 + combo * 0.05) });
        wing.juice.popup(o.x, o.y - 14, '+65 ${theme.orbNoun}', { color: 0xa3e635, size: 15 });
        game.remove(o);
        orbs.splice(i, 1);
      }
    }

    // 9. Win / Lose Resolution with Rank Medal & Highscore!
    if (hp <= 0) {
      ended = true;
      game.sfx.play('lose');
      hudTop.text = '💥 战境失守 · 得分 ' + score + ' · 最高连击 x' + maxCombo;
      wing.emitEvent('fail', '护盾耗尽 (' + score + '分)');
      game.button('立即重整旗鼓', { x: W / 2, y: H / 2, width: 184, height: 46, color: 0x0284c7 }, () => game.restart());
      return;
    }

    if (boss && boss.hp <= 0) {
      ended = true;
      score += 500 + hp * 5;
      if (score > bestScore) { bestScore = score; game.save('bestScore', bestScore); }
      const grade = wing.juice.rankFromScore(score, 1400, hp);
      game.hitStop(0.12);
      game.flash(${theme.accentColor}, 0.28);
      game.shake(10, 0.35);
      game.burst(boss.node.x, boss.node.y, { color: ${theme.accentColor}, count: 55, speed: 300, life: 1.1, size: 5 });
      game.remove(boss.node);
      bossBar.visible = false;
      game.music.play({ mood: 'triumph', tempo: 126, seed: 5 });
      game.sfx.play('win');
      hudTop.text = '🏆 击破首领！评级【' + grade.label + '】 · 总分 ' + score + ' (纪录 ' + bestScore + ')';
      wing.juice.banner('🏆 战境制霸 · 评级 ' + grade.rank, '总分 ' + score + ' · 最高连击 x' + maxCombo, '#fde047', 3.0);
      wing.emitEvent('win', '击破首领评级 ' + grade.rank);
      game.button('再开一局冲刺 SSS', { x: W / 2, y: H / 2 + 24, width: 196, height: 46, color: 0xd97706 }, () => game.restart());
      return;
    }

    const waveTitle = wave === 3 ? '👑 终幕首领战' : '第 ' + wave + ' / 3 幕';
    hudTop.text = '《${shortTitle}》 · ' + waveTitle + ' · ' + score + ' 分' + (combo > 1 ? ' · 🔥连击 x' + combo : '');
    wing.state({ phase: wave === 3 ? 'boss' : 'playing', wave, score, combo, hp });
  }
});
`;

  return {
    title: shortTitle,
    subtitle: `高深度弹反肉鸽战境：极限擦弹 + 完美弹反敌弹 + 三选一流派觉醒 + 终幕首领破甲战`,
    mode: '2d',
    aspect: isPortrait ? '9:16' : '16:9',
    width,
    height,
    controls:
      'WASD/方向键或触屏走位（贴近红弹触发极限擦弹），按【空格】释放脉冲——命中红弹触发【完美弹反】化作黄金追踪箭！',
    summary: `已为你合成高可玩度《${shortTitle}》${mediaBadge}：\n1. **核心博弈**：极限擦弹缩减冷却 + 【空格完美弹反】敌方弹幕反杀；\n2. **三幕递进与肉鸽构筑**：突破第一幕弹出三选一觉醒卡（三重雷链 / 引力星璇 / 超频疾影）；\n3. **终幕首领战**：迎战「${theme.bossNoun}」，累计 3 次弹反触发破甲双倍伤害并冲击 SSS 评级！`,
    gameMjs,
    tuning: {
      schemaVersion: 1,
      parameters: [
        { key: 'heroSpeed', label: '主角机动移速', group: '操控手感', min: 150, max: 400, step: 10, value: 255 },
        { key: 'parryRadius', label: '完美弹反脉冲半径', group: '反制博弈', min: 75, max: 220, step: 5, value: 125 },
        {
          key: 'parryCooldown',
          label: '脉冲冷却秒数',
          group: '反制博弈',
          min: 0.25,
          max: 1.4,
          step: 0.05,
          value: 0.68
        },
        { key: 'enemySpeed', label: '敌群机动强度', group: '关卡压力', min: 60, max: 220, step: 10, value: 115 },
        { key: 'bossHp', label: '终幕首领生命值', group: '首领终局', min: 100, max: 500, step: 20, value: 240 }
      ],
      presets: [
        {
          id: 'balanced',
          label: '标准街机爽感',
          values: { heroSpeed: 255, parryRadius: 125, parryCooldown: 0.68, enemySpeed: 115, bossHp: 240 }
        },
        {
          id: 'hardcore',
          label: '刀尖弹反宗师',
          values: { heroSpeed: 290, parryRadius: 95, parryCooldown: 0.5, enemySpeed: 165, bossHp: 340 }
        }
      ]
    },
    slots: [
      {
        id: 'spark-hero',
        label: theme.heroNoun,
        kind: 'sprite2d',
        prompt: `${brief}, ${theme.heroNoun}, dynamic game protagonist sprite, crisp silhouette, isolated`,
        url: uploadedImgUrl
      },
      {
        id: 'sfx-coin',
        label: `${theme.skillNoun}清脆打击音效`,
        kind: 'audio_sfx',
        prompt: `Crisp energetic arcade parry deflect impact with harmonic shimmer`,
        url: null
      }
    ]
  };
}

// ============================================================================
// ARCHETYPE 2: Ricochet Pinball Breaker (Power Smash + Explosive Bricks + Multi-Ball Perk + Core Boss!)
// ============================================================================
function buildRicochetPrismBreaker({
  brief,
  shortTitle,
  theme,
  width,
  height,
  isPortrait,
  mediaBadge,
  uploadedImgUrl
}) {
  const gameMjs = `// SPDX-License-Identifier: Apache-2.0
// 《${shortTitle}》 — Kinetic Ricochet Breaker & Core Boss on Egret Engine 7.0.6
import { wingPlay } from '/runtime/wing-sdk.mjs';

const W = ${width};
const H = ${height};

let paddle, balls, bricks, bossCore, bossBar, hudTop, hudSub;
let score, bestScore, combo, lives, stageNum, perkChosen, perks, smashTimer, bossShotCd, ended;

function spawnBall(game, x, y, vx, vy, fiery = false) {
  const s = game.circle(x, y, 9.5, fiery ? 0xf97316 : ${theme.accentColor});
  return { s, vx, vy, fiery };
}

function buildBrickWave(game, wing, waveIdx) {
  const list = [];
  const cols = ${isPortrait ? 6 : 9};
  const rows = waveIdx === 1 ? 3 : 4;
  const bw = Math.floor((W - 96) / cols) - 8;
  const bh = 24;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const bx = 52 + bw / 2 + c * (bw + 8);
      const by = 88 + r * (bh + 10);
      const bomb = (r + c) % 7 === 0;
      const armor = waveIdx === 2 && r === 0;
      const col = bomb ? 0xf43f5e : armor ? ${theme.bossColor} : (r % 2 === 0 ? ${theme.heroColor} : ${theme.accentColor});
      const sp = game.rect(bx, by, bw, bh, col);
      wing.tag(sp, { label: bomb ? '爆裂晶砖' : '棱镜晶砖', role: 'brick' });
      list.push({ sp, x: bx, y: by, w: bw, h: bh, hp: armor ? 2 : 1, bomb });
    }
  }
  return list;
}

await wingPlay({
  width: W,
  height: H,
  background: ${theme.bg},
  setup(game, wing) {
    score = 0;
    bestScore = game.load('bestScore', 0);
    combo = 0;
    lives = 3;
    stageNum = 1;
    perkChosen = false;
    perks = { wideMagnetic: false, firePierce: false };
    smashTimer = 0;
    bossCore = null;
    bossShotCd = 1.6;
    ended = false;

    game.music.play({ mood: '${theme.mood}', tempo: 122, seed: 41 });
    game.music.intensity = 0.48;

    const bg = game.sprite(g => {
      g.beginLinearGradientFill(0, 0, 0, H, [
        { offset: 0, color: ${theme.bgGradTop} },
        { offset: 1, color: ${theme.bgGradBot} }
      ]).drawRect(0, 0, W, H).endFill();
    });
    wing.tag(bg, { id: 'prism-bg', label: '${theme.name}弹射场', role: 'backdrop' });

    paddle = wing.slot2d('spark-hero', {
      id: 'spark-hero',
      label: '磁能战拍',
      role: 'hero',
      x: W / 2,
      y: H - 54,
      width: 118,
      height: 20,
      tunableKeys: ['paddleWidth', 'ballSpeed'],
      fallbackDraw: g => {
        g.beginFill(${theme.heroColor}).drawRoundRect(-59, -10, 118, 20, 10).endFill();
        g.beginFill(${theme.accentColor}).drawRoundRect(-28, -5, 56, 10, 5).endFill();
      }
    });

    const spd = Number(wing.tune('ballSpeed', 330));
    balls = [spawnBall(game, W / 2, H - 82, spd * 0.65, -spd)];
    bricks = buildBrickWave(game, wing, 1);

    bossBar = game.bar({ x: W / 2 - 130, y: 48, width: 260, height: 11, value: 180, max: 180, color: ${theme.bossColor}, back: 0x1e293b });
    bossBar.visible = false;
    hudTop = game.text('《${shortTitle}》 · 第 1 阵 · 0 分 · ♥♥♥', { x: 18, y: 15, size: 18, color: 0xf8fafc, bold: true });
    hudSub = game.text('左右移动或触屏控拍，触球瞬间按【空格】打出烈焰重扣！引爆红砖触发十字清场${mediaBadge}', {
      x: W / 2, y: H - 22, size: 12.5, color: 0x94a3b8, align: 'center'
    });
    wing.juice.banner('🎯 第 1 阵 · 棱镜破阵', '瞄准红色爆裂晶砖可引发连锁殉爆！', '#38bdf8', 1.5);
    wing.state({ phase: 'playing', stageNum, score, combo, lives });
  },

  update(dt, game, wing) {
    if (ended) {
      if (game.keys.pressed('space', 'enter')) game.restart();
      return;
    }

    const pScale = (Number(wing.tune('paddleWidth', 120)) / 118) * (perks.wideMagnetic ? 1.32 : 1);
    paddle.scaleX = pScale;
    const halfW = 59 * pScale;
    const baseBallSpd = Number(wing.tune('ballSpeed', 330));
    const paddleSpd = Number(wing.tune('paddleSpeed', 460));

    const axis = game.keys.axis();
    if (game.pointer.down) {
      paddle.x += (game.pointer.x - paddle.x) * Math.min(1, dt * 16);
    } else {
      paddle.x += axis.x * paddleSpd * dt;
    }
    paddle.x = Math.max(halfW + 12, Math.min(W - halfW - 12, paddle.x));

    smashTimer = Math.max(0, smashTimer - dt);
    if (game.keys.pressed('space')) {
      smashTimer = 0.26;
      wing.juice.squash(paddle, 1.24 * pScale, 0.68, 0.16);
      game.sfx.play('jump', { pitch: 1.25 });
    }

    for (let bi = balls.length - 1; bi >= 0; bi--) {
      const b = balls[bi];
      b.s.x += b.vx * dt;
      b.s.y += b.vy * dt;
      wing.juice.trail(b.s.x, b.s.y, { color: b.fiery ? 0xf97316 : ${theme.accentColor}, radius: 6, alpha: 0.34, life: 0.15 });

      if (b.s.x < 12) { b.s.x = 12; b.vx = Math.abs(b.vx); game.sfx.play('pop', { pitch: 0.9 }); }
      if (b.s.x > W - 12) { b.s.x = W - 12; b.vx = -Math.abs(b.vx); game.sfx.play('pop', { pitch: 0.9 }); }
      if (b.s.y < 58) { b.s.y = 58; b.vy = Math.abs(b.vy); game.sfx.play('pop', { pitch: 1.05 }); }

      // Paddle bounce + Smash boost!
      if (b.vy > 0 && Math.abs(b.s.y - paddle.y) < 17 && Math.abs(b.s.x - paddle.x) < halfW + 10) {
        const hitRatio = (b.s.x - paddle.x) / halfW;
        const smash = smashTimer > 0 || perks.firePierce;
        const speedMul = smashTimer > 0 ? 1.28 : 1.0;
        const ang = hitRatio * 1.05;
        b.vx = Math.sin(ang) * baseBallSpd * speedMul;
        b.vy = -Math.cos(ang) * baseBallSpd * speedMul;
        b.fiery = smash;
        combo = 0;
        wing.juice.squash(paddle, 1.18 * pScale, 0.75, 0.14);
        if (smashTimer > 0) {
          game.hitStop(0.04);
          wing.juice.popup(paddle.x, paddle.y - 24, '🔥 烈焰扣杀!', { color: 0xf97316, size: 18 });
        }
        game.sfx.play('hit', { pitch: smash ? 1.3 : 1.0 });
      }

      // Brick collisions
      for (let i = bricks.length - 1; i >= 0; i--) {
        const br = bricks[i];
        if (Math.abs(b.s.x - br.x) < br.w / 2 + 9 && Math.abs(b.s.y - br.y) < br.h / 2 + 9) {
          if (!b.fiery) b.vy *= -1;
          br.hp--;
          combo++;
          if (br.hp <= 0) {
            const pts = (br.bomb ? 180 : 75) * Math.min(4, 1 + Math.floor(combo / 3));
            score += pts;
            game.hitStop(0.025);
            game.sfx.play('coin', { pitch: Math.min(1.7, 0.95 + combo * 0.06) });
            game.burst(br.x, br.y, { color: br.bomb ? 0xf43f5e : ${theme.accentColor}, count: br.bomb ? 24 : 12, speed: 190, life: 0.4 });
            wing.juice.popup(br.x, br.y, '+' + pts, { color: br.bomb ? 0xfda4af : 0xfef08a, size: 16 });
            if (br.bomb) {
              game.shake(6, 0.18);
              for (const near of bricks) {
                if (near !== br && Math.hypot(near.x - br.x, near.y - br.y) < 115) near.hp = 0;
              }
            }
            game.remove(br.sp);
            bricks.splice(i, 1);
          } else {
            wing.juice.squash(br.sp, 1.15, 0.8, 0.12);
          }
          break;
        }
      }
      // Clean chain-exploded bricks
      for (let i = bricks.length - 1; i >= 0; i--) {
        if (bricks[i].hp <= 0) {
          score += 60;
          game.burst(bricks[i].x, bricks[i].y, { color: 0xfde047, count: 8, speed: 140, life: 0.3 });
          game.remove(bricks[i].sp);
          bricks.splice(i, 1);
        }
      }

      // Boss Core collision
      if (bossCore && Math.hypot(b.s.x - bossCore.node.x, b.s.y - bossCore.node.y) < 46) {
        b.vy = Math.abs(b.vy);
        const dmg = b.fiery ? 36 : 22;
        bossCore.hp = Math.max(0, bossCore.hp - dmg);
        bossBar.value = bossCore.hp;
        score += 140;
        game.hitStop(0.05);
        game.shake(6, 0.18);
        wing.juice.squash(bossCore.node, 1.26, 0.76, 0.15);
        wing.juice.popup(bossCore.node.x, bossCore.node.y - 30, '💥 -' + dmg, { color: 0xfde047, size: 19 });
        game.burst(b.s.x, b.s.y, { color: ${theme.bossColor}, count: 18, speed: 220, life: 0.45 });
      }

      if (b.s.y > H + 20) {
        game.remove(b.s);
        balls.splice(bi, 1);
      }
    }

    if (balls.length === 0) {
      lives--;
      combo = 0;
      if (lives <= 0) {
        ended = true;
        game.sfx.play('lose');
        hudTop.text = '💥 战球耗尽 · 最终得分 ' + score;
        wing.emitEvent('fail', '战球耗尽');
        game.button('再战一局', { x: W / 2, y: H / 2, width: 176, height: 46, color: 0x0284c7 }, () => game.restart());
        return;
      }
      balls.push(spawnBall(game, paddle.x, paddle.y - 26, baseBallSpd * 0.55, -baseBallSpd, perks.firePierce));
      wing.emitEvent('miss', '损失战球 (剩余 ' + lives + ')');
    }

    // Wave Clear -> Perk Draft -> Boss Stage!
    if (bricks.length === 0 && stageNum === 1 && !perkChosen) {
      perkChosen = true;
      stageNum = 2;
      wing.juice.draftCards('🎴 破阵觉醒 · 选择弹射核心强化', [
        { id: 'multiball', icon: '🔀', tag: '弹幕狂潮', name: '幻影三球齐发', desc: '立即分裂出 2 颗额外高能战球，清场效率与连击倍率暴涨' },
        { id: 'fire', icon: '🔥', tag: '无视阻挡', name: '恒星贯穿烈焰球', desc: '战球永久附带熔岩贯穿属性，击碎晶砖不再反弹直穿敌阵' },
        { id: 'wide', icon: '🛡️', tag: '稳健控场', name: '宽幅超导磁力拍', desc: '战拍宽度提升 32% 并立即额外奖励 +1 颗备用生命心' }
      ], (picked) => {
        if (picked.id === 'multiball') {
          balls.push(spawnBall(game, paddle.x - 20, paddle.y - 30, -baseBallSpd * 0.7, -baseBallSpd));
          balls.push(spawnBall(game, paddle.x + 20, paddle.y - 30, baseBallSpd * 0.7, -baseBallSpd));
        } else if (picked.id === 'fire') {
          perks.firePierce = true;
          balls.forEach(b => { b.fiery = true; });
        } else {
          perks.wideMagnetic = true;
          lives++;
        }
        bricks = buildBrickWave(game, wing, 2);
        wing.juice.banner('⚔️ 第 2 阵 · 重装晶壁', '击穿紫色双层装甲砖，逼出幕后主核！', '#e879f9', 1.5);
      });
    } else if (bricks.length === 0 && stageNum === 2 && !bossCore) {
      stageNum = 3;
      const maxHp = Number(wing.tune('bossHp', 180));
      bossBar.max = maxHp; bossBar.value = maxHp; bossBar.visible = true;
      const node = game.sprite(g => {
        g.beginFill(${theme.bossColor}).drawCircle(0, 0, 38).endFill();
        g.lineStyle(4, ${theme.accentColor}, 0.9).drawCircle(0, 0, 44);
        g.beginFill(0xffffff).drawCircle(-11, -5, 5).drawCircle(11, -5, 5).endFill();
      });
      node.x = W / 2; node.y = 118;
      wing.tag(node, { id: 'prism-boss', label: '首领·${theme.bossNoun}', role: 'boss' });
      bossCore = { node, hp: maxHp, vx: 145 };
      game.music.play({ mood: 'battle', tempo: 132, seed: 12 });
      wing.juice.banner('⚠️ 终幕首领 · ${theme.bossNoun}显现！', '用战拍将弹球轰向首领核心完成终极击破！', '#f43f5e', 1.8);
    }

    if (bossCore) {
      bossCore.node.x += bossCore.vx * dt;
      if (bossCore.node.x < 90 || bossCore.node.x > W - 90) bossCore.vx *= -1;
      if (bossCore.hp <= 0) {
        ended = true;
        score += 600 + lives * 150;
        if (score > bestScore) { bestScore = score; game.save('bestScore', bestScore); }
        const grade = wing.juice.rankFromScore(score, 1800, lives * 34);
        game.hitStop(0.1);
        game.flash(${theme.accentColor}, 0.25);
        game.burst(bossCore.node.x, bossCore.node.y, { color: ${theme.accentColor}, count: 50, speed: 280, life: 1.0, size: 5 });
        game.remove(bossCore.node);
        bossBar.visible = false;
        game.sfx.play('win');
        hudTop.text = '🏆 破阵通关！【' + grade.label + '】 · 总分 ' + score;
        wing.emitEvent('win', '击破棱镜首领 ' + grade.rank);
        game.button('再来一局冲击高分', { x: W / 2, y: H / 2, width: 188, height: 46, color: 0xd97706 }, () => game.restart());
        return;
      }
    }

    hudTop.text = '《${shortTitle}》 · 第 ' + stageNum + '/3 幕 · ' + score + ' 分 · ' + '♥'.repeat(Math.max(0, lives)) + (combo > 2 ? ' · 连击 x' + combo : '');
    wing.state({ phase: stageNum === 3 ? 'boss' : 'playing', stageNum, score, combo, lives });
  }
});
`;

  return {
    title: shortTitle,
    subtitle: `高爽感物理弹射破阵：空格重力扣杀 + 炸药砖十字连锁 + 三选一多球进化 + 棱镜首领战`,
    mode: '2d',
    aspect: isPortrait ? '9:16' : '16:9',
    width,
    height,
    controls: '左右方向键 / 触屏滑动控制磁能战拍；接球瞬间按【空格】打出烈焰贯穿扣杀！',
    summary: `已为你合成物理弹射爽游《${shortTitle}》${mediaBadge}，具备重力扣杀、炸药砖十字殉爆、破阵三选一（幻影三球/恒星烈焰/宽幅超导）及终幕首领核心战！`,
    gameMjs,
    tuning: {
      schemaVersion: 1,
      parameters: [
        { key: 'ballSpeed', label: '战球基准弹速', group: '物理手感', min: 220, max: 520, step: 15, value: 330 },
        { key: 'paddleWidth', label: '战拍基准宽度', group: '物理手感', min: 76, max: 190, step: 6, value: 120 },
        { key: 'paddleSpeed', label: '键盘控拍速度', group: '物理手感', min: 280, max: 680, step: 20, value: 460 },
        { key: 'bossHp', label: '终幕主核耐久', group: '关卡挑战', min: 90, max: 360, step: 30, value: 180 }
      ],
      presets: [
        {
          id: 'arcade',
          label: '爽快连爆档',
          values: { ballSpeed: 330, paddleWidth: 120, paddleSpeed: 460, bossHp: 180 }
        }
      ]
    },
    slots: [
      {
        id: 'spark-hero',
        label: '磁能战拍皮肤',
        kind: 'sprite2d',
        prompt: `${brief}, glowing sci-fi fantasy paddle bar sprite, centered`,
        url: uploadedImgUrl
      },
      {
        id: 'sfx-coin',
        label: '晶砖清脆碎裂音',
        kind: 'audio_sfx',
        prompt: `Crisp crystal shatter chime arcade combo sound effect`,
        url: null
      }
    ]
  };
}

// ============================================================================
// ARCHETYPE 3: Telegraph Rhythm Clash (3-Lane Feints + Perfect/Great + Fever Mode + Encore Boss!)
// ============================================================================
function buildTelegraphRhythmClash({
  brief,
  shortTitle,
  theme,
  width,
  height,
  isPortrait,
  mediaBadge,
  uploadedImgUrl
}) {
  const gameMjs = `// SPDX-License-Identifier: Apache-2.0
// 《${shortTitle}》 — 3-Lane Telegraph Rhythm & Feint Clash on Egret Engine 7.0.6
import { wingPlay } from '/runtime/wing-sdk.mjs';

const W = ${width};
const H = ${height};
const LANES = [Math.round(W * 0.26), Math.round(W * 0.5), Math.round(W * 0.74)];
const HIT_Y = H - 96;

let catcher, notes, hpBar, feverBar, hudTop, hudSub;
let laneIdx, score, bestScore, combo, fever, hp, notesCleared, stagePhase, perkDone, perks, spawnCd, ended;

await wingPlay({
  width: W,
  height: H,
  background: ${theme.bg},
  setup(game, wing) {
    notes = [];
    laneIdx = 1;
    score = 0;
    bestScore = game.load('bestScore', 0);
    combo = 0;
    fever = 0;
    hp = 100;
    notesCleared = 0;
    stagePhase = 1;
    perkDone = false;
    perks = { autoGuard: 0, wideJudge: false, doubleFever: false };
    spawnCd = 0.35;
    ended = false;

    game.music.play({ mood: '${theme.mood}', tempo: 124, seed: 55 });
    game.music.intensity = 0.45;

    const bg = game.sprite(g => {
      g.beginLinearGradientFill(0, 0, 0, H, [
        { offset: 0, color: ${theme.bgGradTop} },
        { offset: 1, color: ${theme.bgGradBot} }
      ]).drawRect(0, 0, W, H).endFill();
      for (const lx of LANES) {
        g.lineStyle(2, 0x334155, 0.5).moveTo(lx, 70).lineTo(lx, HIT_Y + 24);
        g.lineStyle(2.5, ${theme.heroColor}, 0.55).drawCircle(lx, HIT_Y, 26);
      }
    });
    wing.tag(bg, { id: 'rhythm-lanes', label: '三轨星音台', role: 'backdrop' });

    catcher = wing.slot2d('spark-hero', {
      id: 'spark-hero',
      label: '${theme.heroNoun}',
      role: 'hero',
      x: LANES[1],
      y: HIT_Y,
      width: 58,
      height: 58,
      tunableKeys: ['noteSpeed', 'perfectWindow'],
      fallbackDraw: g => {
        g.beginFill(${theme.heroColor}).drawCircle(0, 0, 24).endFill();
        g.lineStyle(3, ${theme.accentColor}, 0.95).drawCircle(0, 0, 30);
      }
    });

    hpBar = game.bar({ x: 18, y: 48, width: 160, height: 10, value: 100, max: 100, color: ${theme.heroColor}, back: 0x1e293b });
    feverBar = game.bar({ x: 192, y: 48, width: 160, height: 10, value: 0, max: 100, color: ${theme.accentColor}, back: 0x1e293b });
    hudTop = game.text('《${shortTitle}》 · 第 1 乐章 · 0 分', { x: 18, y: 15, size: 18, color: 0xf8fafc, bold: true });
    hudSub = game.text('左右键或点击左/中/右轨道迎击星拍！警惕紫色【变轨假动作拍】${mediaBadge}', {
      x: W / 2, y: H - 24, size: 12.5, color: 0x94a3b8, align: 'center'
    });
    wing.juice.banner('🎵 第 1 乐章 · 序曲共鸣', '连击积攒右侧黄条触发 FEVER 狂热双倍时刻！', '#fde047', 1.5);
    wing.state({ phase: 'playing', stagePhase, score, combo, hp });
  },

  update(dt, game, wing) {
    if (ended) {
      if (game.keys.pressed('space', 'enter')) game.restart();
      return;
    }

    const noteSpeed = Number(wing.tune('noteSpeed', 270)) * (stagePhase === 3 ? 1.24 : 1);
    const judgeRadius = Number(wing.tune('perfectWindow', 38)) * (perks.wideJudge ? 1.32 : 1);
    const targetNotes = Math.max(12, Math.round(Number(wing.tune('songLengthNotes', 22))));

    if (game.keys.pressed('left', 'a')) laneIdx = Math.max(0, laneIdx - 1);
    if (game.keys.pressed('right', 'd')) laneIdx = Math.min(2, laneIdx + 1);
    if (game.pointer.down || game.pointer.pressed) {
      const px = game.pointer.x;
      laneIdx = px < W * 0.38 ? 0 : px > W * 0.62 ? 2 : 1;
    }
    catcher.x += (LANES[laneIdx] - catcher.x) * Math.min(1, dt * 22);

    if (fever > 0) {
      fever = Math.max(0, fever - dt * 11);
      feverBar.value = fever;
    }

    spawnCd -= dt;
    if (spawnCd <= 0 && notesCleared + notes.length < targetNotes) {
      spawnCd = stagePhase === 3 ? 0.46 : stagePhase === 2 ? 0.62 : 0.78;
      const l = game.random.int(0, 2);
      const feint = stagePhase >= 2 && game.random.chance(0.35);
      const sp = game.circle(LANES[l], 72, feint ? 15 : 13, feint ? ${theme.bossColor} : ${theme.accentColor});
      notes.push({ sp, lane: l, feint, switched: false });
    }

    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      n.sp.y += noteSpeed * dt;
      wing.juice.trail(n.sp.x, n.sp.y, { color: n.feint ? ${theme.bossColor} : ${theme.accentColor}, radius: 7, alpha: 0.28, life: 0.14 });

      // Feint note switches lane mid-air with telegraph flash!
      if (n.feint && !n.switched && n.sp.y > H * 0.42) {
        n.switched = true;
        n.lane = (n.lane + (game.random.chance(0.5) ? 1 : 2)) % 3;
        game.tween(n.sp).to({ x: LANES[n.lane] }, 0.18, 'backOut');
        wing.juice.popup(n.sp.x, n.sp.y - 16, '🎭 变轨!', { color: 0xe879f9, size: 15 });
      }

      if (Math.abs(n.sp.y - HIT_Y) <= judgeRadius && Math.abs(n.sp.x - catcher.x) < 42) {
        const isPerfect = Math.abs(n.sp.y - HIT_Y) <= judgeRadius * 0.55;
        combo++;
        notesCleared++;
        fever = Math.min(100, fever + (perks.doubleFever ? 28 : 18));
        feverBar.value = fever;
        const inFever = fever >= 60;
        const pts = (isPerfect ? 150 : 90) * (inFever ? 2 : 1);
        score += pts;
        wing.juice.squash(catcher, 1.32, 0.72, 0.15);
        game.hitStop(0.03);
        game.sfx.play('coin', { pitch: Math.min(1.75, 0.95 + combo * 0.04) });
        game.burst(n.sp.x, HIT_Y, { color: inFever ? 0xfde047 : ${theme.heroColor}, count: isPerfect ? 20 : 12, speed: 210, life: 0.42 });
        wing.juice.popup(n.sp.x, HIT_Y - 26, (inFever ? '🔥 FEVER ' : '') + (isPerfect ? '✨ PERFECT +' : 'GREAT +') + pts, {
          color: isPerfect ? 0xfde047 : 0x67e8f9,
          size: isPerfect ? 19 : 16
        });
        game.remove(n.sp);
        notes.splice(i, 1);
        game.music.intensity = Math.min(1, 0.45 + combo * 0.05);
        wing.emitEvent('hit', (isPerfect ? 'PERFECT ' : 'GREAT ') + 'x' + combo);
        continue;
      }

      if (n.sp.y > HIT_Y + judgeRadius + 16) {
        notesCleared++;
        if (perks.autoGuard > 0) {
          perks.autoGuard--;
          wing.juice.popup(n.sp.x, HIT_Y - 20, '🛡️ 自动格挡免伤!', { color: 0x4ade80, size: 16 });
        } else {
          combo = 0;
          hp = Math.max(0, hp - 20);
          hpBar.value = hp;
          game.shake(6, 0.2);
          game.sfx.play('hurt');
          wing.juice.popup(n.sp.x, HIT_Y - 20, 'MISS -20', { color: 0xfb7185, size: 17 });
          wing.emitEvent('miss', '漏接音拍');
        }
        game.remove(n.sp);
        notes.splice(i, 1);
      }
    }

    if (stagePhase === 1 && notesCleared >= 7 && !perkDone) {
      perkDone = true;
      stagePhase = 2;
      wing.juice.draftCards('🎴 乐章升华 · 选择音律铭文', [
        { id: 'fever', icon: '🔥', tag: '狂热爆发', name: '狂想曲双倍充能', desc: 'FEVER 能量积攒速度提升 55%，轻松常驻双倍狂热得分' },
        { id: 'wide', icon: '🎯', tag: '手感宽容', name: '共鸣回音扩域', desc: 'PERFECT / GREAT 判定窗口扩大 32%，变轨急拍从容接下' },
        { id: 'guard', icon: '🛡️', tag: '容错护航', name: '星律替身护盾', desc: '获得 3 次漏拍自动免伤不断连护盾，并恢复 30 点生命' }
      ], (picked) => {
        if (picked.id === 'fever') perks.doubleFever = true;
        else if (picked.id === 'wide') perks.wideJudge = true;
        else { perks.autoGuard = 3; hp = Math.min(100, hp + 30); hpBar.value = hp; }
        wing.juice.banner('🎭 第 2 乐章 · 变奏假动作登场', '紫色星拍会在半空横向变轨，看准落点！', '#e879f9', 1.6);
      });
    } else if (stagePhase === 2 && notesCleared >= 14) {
      stagePhase = 3;
      game.music.play({ mood: 'battle', tempo: 136, seed: 21 });
      wing.juice.banner('👑 终曲高潮 · 疾风魔王连打！', '全速冲刺终章高分评级！', '#f43f5e', 1.6);
    }

    if (hp <= 0) {
      ended = true;
      game.sfx.play('lose');
      hudTop.text = '💥 演奏中断 · 得分 ' + score;
      game.button('重新奏响', { x: W / 2, y: H / 2, width: 170, height: 46, color: 0x0284c7 }, () => game.restart());
      return;
    }

    if (notesCleared >= targetNotes && notes.length === 0) {
      ended = true;
      if (score > bestScore) { bestScore = score; game.save('bestScore', bestScore); }
      const grade = wing.juice.rankFromScore(score, targetNotes * 120, hp);
      game.sfx.play('win');
      game.music.play({ mood: 'triumph', tempo: 126, seed: 4 });
      game.burst(catcher.x, HIT_Y, { color: ${theme.accentColor}, count: 48, speed: 270, life: 1.0, size: 4.5 });
      hudTop.text = '🏆 全曲礼成！【' + grade.label + '】 · 总分 ' + score + ' (最高 ' + bestScore + ')';
      wing.juice.banner('🏆 终曲礼成 · 评级 ' + grade.rank, '总分 ' + score, '#fde047', 2.8);
      wing.emitEvent('win', '全曲完成评级 ' + grade.rank);
      game.button('再演一曲冲击 SSS', { x: W / 2, y: H / 2, width: 190, height: 46, color: 0xd97706 }, () => game.restart());
      return;
    }

    hudTop.text = '《${shortTitle}》 · 进度 ' + notesCleared + '/' + targetNotes + ' · ' + score + ' 分' + (combo > 1 ? ' · 连击 x' + combo : '');
    wing.state({ phase: 'playing', stagePhase, score, combo, hp });
  }
});
`;

  return {
    title: shortTitle,
    subtitle: `三轨变奏音律博弈：PERFECT 分级判定 + 半空假动作变轨 + FEVER 狂热时刻 + 三选一铭文`,
    mode: '2d',
    aspect: isPortrait ? '9:16' : '16:9',
    width,
    height,
    controls: '左/右方向键或直接点击左、中、右三条星轨迎击星拍，提防紫色假动作变轨拍！',
    summary: `已为你合成三轨节奏预判爽游《${shortTitle}》${mediaBadge}，支持 PERFECT/GREAT 精准飘字、紫色半空假动作变轨、FEVER 双倍狂热与乐章间三选一铭文构筑！`,
    gameMjs,
    tuning: {
      schemaVersion: 1,
      parameters: [
        { key: 'noteSpeed', label: '星拍下落速度', group: '节奏强度', min: 170, max: 460, step: 15, value: 270 },
        { key: 'perfectWindow', label: '精准判定窗口(px)', group: '手感宽容度', min: 22, max: 68, step: 2, value: 38 },
        { key: 'songLengthNotes', label: '全曲总节拍数', group: '曲目长度', min: 14, max: 45, step: 2, value: 22 }
      ],
      presets: [
        { id: 'normal', label: '畅快演奏档', values: { noteSpeed: 270, perfectWindow: 38, songLengthNotes: 22 } }
      ]
    },
    slots: [
      {
        id: 'spark-hero',
        label: theme.heroNoun,
        kind: 'sprite2d',
        prompt: `${brief}, rhythm catcher character emblem, glowing, isolated`,
        url: uploadedImgUrl
      },
      {
        id: 'sfx-coin',
        label: 'PERFECT 清脆星铃音效',
        kind: 'audio_sfx',
        prompt: `Sparkling rhythm game perfect hit bell chime`,
        url: null
      }
    ]
  };
}

// ============================================================================
// ARCHETYPE 4: Survivor Bullet-Heaven (Auto-Aim + Orbit Blades + Level-Up 3-Card Draft + Boss!)
// ============================================================================
function buildSurvivorBulletHeaven({
  brief,
  shortTitle,
  theme,
  width,
  height,
  isPortrait,
  mediaBadge,
  uploadedImgUrl
}) {
  const gameMjs = `// SPDX-License-Identifier: Apache-2.0
// 《${shortTitle}》 — Auto-Fire Bullet-Heaven Survivor & Boss on Egret Engine 7.0.6
import { wingPlay } from '/runtime/wing-sdk.mjs';

const W = ${width};
const H = ${height};

let hero, blades, shots, mobs, gems, boss, hpBar, xpBar, hudTop, hudSub;
let score, level, xp, xpNeed, hp, bladeCount, fireRateMul, lightningMode, fireAcc, spawnAcc, bossSlamCd, ended;

function rebuildBlades(game, count) {
  for (const b of blades) game.remove(b);
  blades = [];
  for (let i = 0; i < count; i++) {
    const bl = game.circle(0, 0, 8, ${theme.accentColor});
    blades.push(bl);
  }
}

await wingPlay({
  width: W,
  height: H,
  background: ${theme.bg},
  setup(game, wing) {
    blades = [];
    shots = [];
    mobs = [];
    gems = [];
    boss = null;
    score = 0;
    level = 1;
    xp = 0;
    xpNeed = 5;
    hp = 100;
    bladeCount = 2;
    fireRateMul = 1;
    lightningMode = false;
    fireAcc = 0.2;
    spawnAcc = 0.3;
    bossSlamCd = 2.0;
    ended = false;

    game.music.play({ mood: 'battle', tempo: 126, seed: 71 });
    game.music.intensity = 0.55;

    const bg = game.sprite(g => {
      g.beginLinearGradientFill(0, 0, W, H, [
        { offset: 0, color: ${theme.bgGradTop} },
        { offset: 1, color: ${theme.bgGradBot} }
      ]).drawRect(0, 0, W, H).endFill();
      g.lineStyle(1, 0x334155, 0.25);
      for (let x = 56; x < W; x += 56) g.moveTo(x, 0).lineTo(x, H);
      for (let y = 56; y < H; y += 56) g.moveTo(0, y).lineTo(W, y);
    });
    wing.tag(bg, { id: 'survivor-bg', label: '${theme.name}星野', role: 'backdrop' });

    hero = wing.slot2d('spark-hero', {
      id: 'spark-hero',
      label: '${theme.heroNoun}',
      role: 'hero',
      x: W / 2,
      y: H / 2,
      width: 52,
      height: 52,
      tunableKeys: ['moveSpeed', 'magnetRange', 'orbitRadius'],
      fallbackDraw: g => {
        g.beginFill(${theme.heroColor}).drawCircle(0, 0, 19).endFill();
        g.beginFill(${theme.accentColor}).drawCircle(0, -5, 7).endFill();
      }
    });

    rebuildBlades(game, bladeCount);
    hpBar = game.bar({ x: 16, y: 46, width: 150, height: 10, value: 100, max: 100, color: ${theme.heroColor}, back: 0x1e293b });
    xpBar = game.bar({ x: 178, y: 46, width: 170, height: 10, value: 0, max: xpNeed, color: ${theme.accentColor}, back: 0x1e293b });
    hudTop = game.text('《${shortTitle}》 · Lv.1 · 0 分', { x: 16, y: 14, size: 17, color: 0xf8fafc, bold: true });
    hudSub = game.text('单手走位自动索敌开火，吸取晶石升级三选一神装，Lv.3 迎战终幕首领！${mediaBadge}', {
      x: W / 2, y: H - 24, size: 12, color: 0x94a3b8, align: 'center'
    });
    wing.state({ phase: 'playing', level, score, hp });
  },

  update(dt, game, wing) {
    if (ended) {
      if (game.keys.pressed('space', 'enter')) game.restart();
      return;
    }

    const moveSpeed = Number(wing.tune('moveSpeed', 235));
    const orbitRadius = Number(wing.tune('orbitRadius', 68));
    const magnetRange = Number(wing.tune('magnetRange', 135));
    const mobSpeed = Number(wing.tune('mobSpeed', 92));

    const axis = game.keys.axis();
    let vx = axis.x, vy = axis.y;
    if (game.pointer.down) {
      const dx = game.pointer.x - hero.x, dy = game.pointer.y - hero.y;
      const d = Math.hypot(dx, dy);
      if (d > 8) { vx = dx / d; vy = dy / d; }
    }
    hero.x = Math.max(28, Math.min(W - 28, hero.x + vx * moveSpeed * dt));
    hero.y = Math.max(76, Math.min(H - 38, hero.y + vy * moveSpeed * dt));

    // Orbiting blades
    for (let i = 0; i < blades.length; i++) {
      const ang = game.time * 4.2 + (i / blades.length) * Math.PI * 2;
      blades[i].x = hero.x + Math.cos(ang) * orbitRadius;
      blades[i].y = hero.y + Math.sin(ang) * orbitRadius;
    }

    // Auto-aim main cannon at nearest enemy/boss
    fireAcc -= dt * fireRateMul;
    const allTargets = boss ? [boss, ...mobs] : mobs;
    if (fireAcc <= 0 && allTargets.length > 0) {
      fireAcc = 0.42;
      let nearest = allTargets[0];
      let bestD = Infinity;
      for (const m of allTargets) {
        const d = Math.hypot(m.node.x - hero.x, m.node.y - hero.y);
        if (d < bestD) { bestD = d; nearest = m; }
      }
      const ang = Math.atan2(nearest.node.y - hero.y, nearest.node.x - hero.x);
      const s = game.circle(hero.x, hero.y, 5.5, 0x67e8f9);
      shots.push({ s, vx: Math.cos(ang) * 420, vy: Math.sin(ang) * 420 });
      game.sfx.play('pop', { pitch: 1.25, volume: 0.22 });

      if (lightningMode && game.random.chance(0.45)) {
        const tx = nearest.node.x, ty = nearest.node.y;
        nearest.hp -= 32;
        game.burst(tx, ty, { color: 0xfde047, count: 14, speed: 180, life: 0.3 });
        wing.juice.popup(tx, ty - 18, '⚡ 落雷 -32', { color: 0xfde047, size: 15 });
      }
    }

    // Spawn swarm mobs
    spawnAcc -= dt;
    if (spawnAcc <= 0 && mobs.length < 12 && !boss) {
      spawnAcc = level >= 2 ? 0.58 : 0.82;
      const side = game.random.int(0, 3);
      const mx = side === 0 ? 14 : side === 1 ? W - 14 : game.random.int(24, W - 24);
      const my = side === 2 ? 72 : side === 3 ? H - 24 : game.random.int(76, H - 36);
      const sp = game.circle(mx, my, 13, ${theme.hazardColor});
      mobs.push({ node: sp, hp: level >= 2 ? 32 : 20, isBoss: false });
    }

    // Update projectiles
    for (let i = shots.length - 1; i >= 0; i--) {
      const sh = shots[i];
      sh.s.x += sh.vx * dt;
      sh.s.y += sh.vy * dt;
      if (sh.s.x < 0 || sh.s.x > W || sh.s.y < 55 || sh.s.y > H) {
        game.remove(sh.s); shots.splice(i, 1); continue;
      }
      let hit = false;
      for (const t of allTargets) {
        if (Math.hypot(sh.s.x - t.node.x, sh.s.y - t.node.y) < (t.isBoss ? 40 : 20)) {
          t.hp -= 18;
          wing.juice.squash(t.node, 1.22, 0.78, 0.12);
          hit = true;
          break;
        }
      }
      if (hit) { game.remove(sh.s); shots.splice(i, 1); }
    }

    // Update mobs & blade collisions
    for (let i = mobs.length - 1; i >= 0; i--) {
      const m = mobs[i];
      const ang = Math.atan2(hero.y - m.node.y, hero.x - m.node.x);
      m.node.x += Math.cos(ang) * mobSpeed * dt;
      m.node.y += Math.sin(ang) * mobSpeed * dt;

      for (const bl of blades) {
        if (Math.hypot(bl.x - m.node.x, bl.y - m.node.y) < 22) m.hp -= 95 * dt;
      }

      if (Math.hypot(hero.x - m.node.x, hero.y - m.node.y) < 25) {
        hp = Math.max(0, hp - 28 * dt);
        hpBar.value = hp;
      }

      if (m.hp <= 0) {
        score += 75;
        game.burst(m.node.x, m.node.y, { color: ${theme.accentColor}, count: 10, speed: 150, life: 0.35 });
        const gem = game.circle(m.node.x, m.node.y, 6.5, 0x38bdf8);
        gems.push(gem);
        game.remove(m.node);
        mobs.splice(i, 1);
      }
    }

    // Collect XP Gems -> Level Up 3-Choice Draft -> Lv.3 Boss!
    for (let i = gems.length - 1; i >= 0; i--) {
      const gm = gems[i];
      const d = Math.hypot(hero.x - gm.x, hero.y - gm.y);
      if (d < magnetRange) {
        gm.x += ((hero.x - gm.x) / (d || 1)) * 310 * dt;
        gm.y += ((hero.y - gm.y) / (d || 1)) * 310 * dt;
      }
      if (d < 22) {
        xp++;
        score += 35;
        xpBar.value = xp;
        game.sfx.play('coin', { pitch: 1.1 + (xp / xpNeed) * 0.35 });
        game.remove(gm);
        gems.splice(i, 1);

        if (xp >= xpNeed && level < 3) {
          level++;
          xp = 0;
          xpNeed += 3;
          xpBar.max = xpNeed;
          xpBar.value = 0;
          wing.juice.draftCards('🎴 升至 Lv.' + level + ' · 选择幸存者神装进化', [
            { id: 'blades', icon: '🗡️', tag: '环绕切割', name: '星轨飞刃 +2', desc: '环绕护体星刃数量额外 +2，贴身绞杀一切逼近敌群' },
            { id: 'rapid', icon: '🔫', tag: '火力倾泻', name: '超频连射主炮', desc: '自动索敌主炮射速提升 65%，并立即回复 30 点生命' },
            { id: 'thunder', icon: '🌩️', tag: '天罚暴击', name: '九霄落雷印记', desc: '主炮射击概率触发高伤天降落雷，对首领造成毁灭打击' }
          ], (picked) => {
            if (picked.id === 'blades') { bladeCount += 2; rebuildBlades(game, bladeCount); }
            else if (picked.id === 'rapid') { fireRateMul *= 1.65; hp = Math.min(100, hp + 30); hpBar.value = hp; }
            else lightningMode = true;

            if (level === 3 && !boss) {
              const bNode = game.sprite(g => {
                g.beginFill(${theme.bossColor}).drawCircle(0, 0, 36).endFill();
                g.lineStyle(4, ${theme.accentColor}, 0.9).drawCircle(0, 0, 42);
              });
              bNode.x = W / 2; bNode.y = 105;
              wing.tag(bNode, { id: 'survivor-boss', label: '首领·${theme.bossNoun}', role: 'boss' });
              boss = { node: bNode, hp: Number(wing.tune('bossHp', 260)), isBoss: true };
              wing.juice.banner('⚠️ Lv.3 终幕首领 · ${theme.bossNoun}压境！', '走位躲避红圈猛砸，倾泻全部神装火力！', '#f43f5e', 1.8);
            }
          });
        }
      }
    }

    if (boss) {
      const ang = Math.atan2(hero.y - boss.node.y, hero.x - boss.node.x);
      boss.node.x += Math.cos(ang) * (mobSpeed * 0.72) * dt;
      boss.node.y += Math.sin(ang) * (mobSpeed * 0.72) * dt;
      for (const bl of blades) {
        if (Math.hypot(bl.x - boss.node.x, bl.y - boss.node.y) < 42) boss.hp -= 80 * dt;
      }
      bossSlamCd -= dt;
      if (bossSlamCd <= 0) {
        bossSlamCd = 1.9;
        const tx = hero.x, ty = hero.y;
        wing.juice.telegraphRing(tx, ty, 52, 0.7, () => {
          if (ended) return;
          game.burst(tx, ty, { color: ${theme.hazardColor}, count: 20, speed: 200, life: 0.4 });
          if (Math.hypot(hero.x - tx, hero.y - ty) < 50) {
            hp = Math.max(0, hp - 22);
            hpBar.value = hp;
            game.shake(6, 0.2);
          }
        });
      }
      if (boss.hp <= 0) {
        ended = true;
        score += 800;
        const grade = wing.juice.rankFromScore(score, 1500, hp);
        game.hitStop(0.1);
        game.flash(${theme.accentColor}, 0.25);
        game.burst(boss.node.x, boss.node.y, { color: ${theme.accentColor}, count: 55, speed: 280, life: 1.0, size: 5 });
        game.remove(boss.node);
        game.sfx.play('win');
        hudTop.text = '🏆 幸存凯旋！【' + grade.label + '】 · ' + score + ' 分';
        wing.emitEvent('win', '击败终幕首领 ' + grade.rank);
        game.button('再来一局构筑新流派', { x: W / 2, y: H / 2, width: 192, height: 46, color: 0xd97706 }, () => game.restart());
        return;
      }
    }

    if (hp <= 0) {
      ended = true;
      game.sfx.play('lose');
      hudTop.text = '💥 陷落重围 · 得分 ' + score;
      game.button('立即重开', { x: W / 2, y: H / 2, width: 168, height: 46, color: 0x0284c7 }, () => game.restart());
      return;
    }

    hudTop.text = '《${shortTitle}》 · Lv.' + level + ' · ' + score + ' 分' + (boss ? ' · 👑首领HP ' + Math.ceil(boss.hp) : '');
    wing.state({ phase: boss ? 'boss' : 'playing', level, score, hp });
  }
});
`;

  return {
    title: shortTitle,
    subtitle: `单手肉鸽幸存者爽游：自动索敌主炮 + 环绕星刃 + 吸晶升级三选一神装 + 终幕首领战`,
    mode: '2d',
    aspect: isPortrait ? '9:16' : '16:9',
    width,
    height,
    controls: '方向键/WASD 或单手按住屏幕走位，角色自动开火与环绕切割，拾取蓝晶升级三选一神装！',
    summary: `已为你合成高爽感肉鸽幸存者《${shortTitle}》${mediaBadge}，内置自动索敌主炮、环绕星刃、磁吸经验升级三选一构筑及 Lv.3 终幕首领战！`,
    gameMjs,
    tuning: {
      schemaVersion: 1,
      parameters: [
        { key: 'moveSpeed', label: '主角走位速度', group: '操控手感', min: 150, max: 380, step: 10, value: 235 },
        { key: 'orbitRadius', label: '环绕飞刃半径', group: '武器构筑', min: 42, max: 130, step: 4, value: 68 },
        { key: 'magnetRange', label: '晶石磁吸范围', group: '成长节奏', min: 70, max: 280, step: 10, value: 135 },
        { key: 'mobSpeed', label: '潮水敌群移速', group: '生存压力', min: 50, max: 180, step: 8, value: 92 },
        { key: 'bossHp', label: '终幕首领血量', group: '首领终局', min: 120, max: 520, step: 20, value: 260 }
      ],
      presets: [
        {
          id: 'chill',
          label: '爽快割草档',
          values: { moveSpeed: 245, orbitRadius: 72, magnetRange: 165, mobSpeed: 88, bossHp: 240 }
        }
      ]
    },
    slots: [
      {
        id: 'spark-hero',
        label: theme.heroNoun,
        kind: 'sprite2d',
        prompt: `${brief}, survivor hero character sprite, top-down 2D game art, isolated`,
        url: uploadedImgUrl
      },
      {
        id: 'sfx-coin',
        label: '拾取经验晶石清音',
        kind: 'audio_sfx',
        prompt: `Crisp gem pickup chime sound effect`,
        url: null
      }
    ]
  };
}

// ============================================================================
// ARCHETYPE 5: Stealth Sonar Heist (Vision Cones + Decoy Lure + Bush Cover + Escape Climax!)
// ============================================================================
function buildStealthSonarHeist({ brief, shortTitle, theme, width, height, isPortrait, mediaBadge, uploadedImgUrl }) {
  const gameMjs = `// SPDX-License-Identifier: Apache-2.0
// 《${shortTitle}》 — Tactical Vision-Cone Stealth & Sonar Lure Heist on Egret Engine 7.0.6
import { wingPlay } from '/runtime/wing-sdk.mjs';

const W = ${width};
const H = ${height};

let hero, bushes, relics, guards, exitGate, alertBar, hudTop, hudSub;
let collected, goalCount, alertVal, lureCd, perkPicked, perks, score, ended;

await wingPlay({
  width: W,
  height: H,
  background: ${theme.bg},
  setup(game, wing) {
    bushes = [];
    relics = [];
    guards = [];
    collected = 0;
    goalCount = 3;
    alertVal = 0;
    lureCd = 0;
    perkPicked = false;
    perks = { ghostSpeed: false, stunDecoy: false };
    score = 0;
    ended = false;

    game.music.play({ mood: 'tense', tempo: 108, seed: 88 });
    game.music.intensity = 0.45;

    const bg = game.sprite(g => {
      g.beginLinearGradientFill(0, 0, W, H, [
        { offset: 0, color: ${theme.bgGradTop} },
        { offset: 1, color: ${theme.bgGradBot} }
      ]).drawRect(0, 0, W, H).endFill();
    });
    wing.tag(bg, { id: 'stealth-map', label: '${theme.name}秘境', role: 'backdrop' });

    for (const [bx, by] of [[W * 0.28, H * 0.52], [W * 0.68, H * 0.48]]) {
      const b = game.sprite(g => {
        g.beginFill(0x14532d, 0.55).drawCircle(0, 0, 48).endFill();
        g.lineStyle(2, 0x4ade80, 0.55).drawCircle(0, 0, 48);
      });
      b.x = bx; b.y = by;
      wing.tag(b, { label: '敛息隐蔽丛', role: 'shelter' });
      bushes.push(b);
    }

    for (let i = 0; i < 3; i++) {
      const rx = Math.round(W * (0.2 + i * 0.3));
      const ry = i === 1 ? 115 : Math.round(H * 0.28);
      const r = game.circle(rx, ry, 11, ${theme.accentColor});
      wing.tag(r, { label: '${theme.orbNoun} #' + (i + 1), role: 'goal' });
      relics.push(r);
    }

    exitGate = game.sprite(g => {
      g.lineStyle(3, 0x64748b, 0.8).drawRoundRect(-28, -18, 56, 36, 8);
    });
    exitGate.x = W / 2; exitGate.y = H - 56;
    wing.tag(exitGate, { id: 'exit-gate', label: '撤离传送门', role: 'exit' });

    for (let i = 0; i < 3; i++) {
      const gNode = game.sprite(gr => {
        gr.beginFill(${theme.hazardColor}, 0.16).moveTo(0, 0).lineTo(135, -48).lineTo(135, 48).lineTo(0, 0).endFill();
        gr.beginFill(${theme.hazardColor}).drawCircle(0, 0, 14).endFill();
      });
      gNode.x = W * (0.25 + i * 0.25);
      gNode.y = H * 0.36 + (i % 2) * 80;
      wing.tag(gNode, { label: '巡逻守卫 #' + (i + 1), role: 'enemy', tunableKeys: ['guardVision', 'guardSpeed'] });
      guards.push({ node: gNode, angle: i * 2.1, lureTarget: null, stun: 0 });
    }

    hero = wing.slot2d('spark-hero', {
      id: 'spark-hero',
      label: '${theme.heroNoun}',
      role: 'hero',
      x: W / 2,
      y: H - 86,
      width: 48,
      height: 48,
      tunableKeys: ['heroSpeed'],
      fallbackDraw: g => {
        g.beginFill(${theme.heroColor}).drawCircle(0, 0, 16).endFill();
        g.beginFill(0xffffff).drawCircle(4, -4, 4).endFill();
      }
    });

    alertBar = game.bar({ x: 18, y: 48, width: 190, height: 10, value: 0, max: 100, color: ${theme.hazardColor}, back: 0x1e293b });
    hudTop = game.text('《${shortTitle}》 · 秘宝 0 / 3 · 警戒 0%', { x: 18, y: 15, size: 18, color: 0xf8fafc, bold: true });
    hudSub = game.text('避开红色扇形视线，躲入绿丛隐身；按【空格】投掷声波诱饵引开守卫！${mediaBadge}', {
      x: W / 2, y: H - 20, size: 12, color: 0x94a3b8, align: 'center'
    });
    wing.state({ phase: 'stealth', collected, alertVal: 0 });
  },

  update(dt, game, wing) {
    if (ended) {
      if (game.keys.pressed('space', 'enter')) game.restart();
      return;
    }

    const speed = Number(wing.tune('heroSpeed', 220)) * (perks.ghostSpeed ? 1.3 : 1);
    const guardSpeed = Number(wing.tune('guardSpeed', 82));
    const visionDist = Number(wing.tune('guardVision', 140));

    const axis = game.keys.axis();
    let vx = axis.x, vy = axis.y;
    if (game.pointer.down) {
      const dx = game.pointer.x - hero.x, dy = game.pointer.y - hero.y;
      const d = Math.hypot(dx, dy);
      if (d > 8) { vx = dx / d; vy = dy / d; }
    }
    hero.x = Math.max(26, Math.min(W - 26, hero.x + vx * speed * dt));
    hero.y = Math.max(76, Math.min(H - 36, hero.y + vy * speed * dt));

    const hidden = bushes.some(b => Math.hypot(hero.x - b.x, hero.y - b.y) < 46);
    hero.alpha = hidden ? 0.45 : 1.0;

    // Throw Sonic Decoy Lure!
    lureCd = Math.max(0, lureCd - dt);
    if (game.keys.pressed('space') && lureCd <= 0) {
      lureCd = 1.2;
      const lx = Math.max(60, Math.min(W - 60, hero.x + (vx || 0) * 140));
      const ly = Math.max(88, Math.min(H - 60, hero.y + (vy || -1) * 120));
      game.sfx.play('coin', { pitch: 1.35 });
      wing.juice.telegraphRing(lx, ly, 68, 0.45, () => {
        for (const gd of guards) {
          if (Math.hypot(gd.node.x - lx, gd.node.y - ly) < 260) {
            gd.lureTarget = { x: lx, y: ly, timer: 2.8 };
            if (perks.stunDecoy) gd.stun = 2.0;
          }
        }
      });
      wing.juice.popup(lx, ly - 18, '🔔 声波诱饵!', { color: 0x67e8f9, size: 16 });
      wing.emitEvent('bell', '投掷声波诱饵引开守卫');
    }

    // Collect Relics -> Unlock Perk & Exit Escape!
    for (let i = relics.length - 1; i >= 0; i--) {
      if (Math.hypot(hero.x - relics[i].x, hero.y - relics[i].y) < 28) {
        collected++;
        score += 300;
        game.sfx.play('powerup');
        game.burst(relics[i].x, relics[i].y, { color: ${theme.accentColor}, count: 20, speed: 190, life: 0.45 });
        wing.juice.popup(relics[i].x, relics[i].y - 20, '✨ 夺取${theme.orbNoun} (' + collected + '/3)', { color: 0xfde047, size: 18 });
        game.remove(relics[i]);
        relics.splice(i, 1);

        if (collected === 1 && !perkPicked) {
          perkPicked = true;
          wing.juice.draftCards('🎴 潜行秘技觉醒 · 三选一', [
            { id: 'stun', icon: '⚡', tag: '控场奇袭', name: '电磁脉冲诱饵', desc: '空格投掷的声波诱饵可直接瘫痪周围守卫 2 秒' },
            { id: 'ghost', icon: '💨', tag: '鬼魅疾行', name: '无声疾影靴', desc: '潜行移动速度提升 30%，且警戒值自然消退速度翻倍' },
            { id: 'calm', icon: '🎭', tag: '伪装大师', name: '幻影迷彩斗篷', desc: '立即清零当前全部警戒值，并缩小守卫对你的察觉速率' }
          ], (picked) => {
            if (picked.id === 'stun') perks.stunDecoy = true;
            else if (picked.id === 'ghost') perks.ghostSpeed = true;
            else alertVal = 0;
          });
        }
        if (collected >= goalCount) {
          game.music.play({ mood: 'battle', tempo: 132, seed: 19 });
          wing.juice.banner('🚪 撤离门已激活！速奔底部出口！', '守卫进入高速搜捕状态！', '#4ade80', 1.8);
        }
      }
    }

    // Update Guards & Vision Cone Detection
    let spotted = false;
    for (const gd of guards) {
      if (gd.stun > 0) {
        gd.stun -= dt;
        continue;
      }
      if (gd.lureTarget && gd.lureTarget.timer > 0) {
        gd.lureTarget.timer -= dt;
        const ang = Math.atan2(gd.lureTarget.y - gd.node.y, gd.lureTarget.x - gd.node.x);
        gd.angle = ang;
        gd.node.x += Math.cos(ang) * guardSpeed * 1.15 * dt;
        gd.node.y += Math.sin(ang) * guardSpeed * 1.15 * dt;
      } else {
        gd.angle += (collected >= goalCount ? 1.65 : 0.95) * dt;
      }
      gd.node.rotation = (gd.angle * 180) / Math.PI;
      gd.node.scaleX = visionDist / 135;

      if (!hidden) {
        const dx = hero.x - gd.node.x, dy = hero.y - gd.node.y;
        const dist = Math.hypot(dx, dy);
        if (dist < visionDist) {
          const dir = Math.atan2(dy, dx);
          const diff = Math.abs(Math.atan2(Math.sin(dir - gd.angle), Math.cos(dir - gd.angle)));
          if (diff < 0.42) spotted = true;
        }
      }
    }

    if (spotted) {
      alertVal = Math.min(100, alertVal + 68 * dt);
      game.shake(3, 0.08);
    } else {
      alertVal = Math.max(0, alertVal - (perks.ghostSpeed ? 36 : 20) * dt);
    }
    alertBar.value = alertVal;

    if (alertVal >= 100) {
      ended = true;
      game.sfx.play('lose');
      hudTop.text = '🚨 行踪败露！差一点就成功撤离';
      wing.emitEvent('fail', '警戒满值被捕');
      game.button('重新潜入', { x: W / 2, y: H / 2, width: 170, height: 46, color: 0x0284c7 }, () => game.restart());
      return;
    }

    if (collected >= goalCount && Math.hypot(hero.x - exitGate.x, hero.y - exitGate.y) < 38) {
      ended = true;
      score += Math.round((100 - alertVal) * 8);
      const grade = wing.juice.rankFromScore(score, 1200, 100 - alertVal);
      game.sfx.play('win');
      game.burst(exitGate.x, exitGate.y, { color: 0x4ade80, count: 45, speed: 250, life: 0.9, size: 4.5 });
      hudTop.text = '🏆 完美潜行撤离！【' + grade.label + '】 · ' + score + ' 分';
      wing.emitEvent('win', '潜行撤离成功 ' + grade.rank);
      game.button('再挑战零警戒 SSS', { x: W / 2, y: H / 2, width: 192, height: 46, color: 0xd97706 }, () => game.restart());
      return;
    }

    hudTop.text = '《${shortTitle}》 · 秘宝 ' + collected + '/' + goalCount + ' · 警戒 ' + Math.round(alertVal) + '%';
    wing.state({ phase: collected >= goalCount ? 'escape' : 'stealth', score, collected, alertVal: Math.round(alertVal) });
  }
});
`;

  return {
    title: shortTitle,
    subtitle: `战术潜行与声波诱饵博弈：扇形警戒视野 + 绿丛敛息隐身 + 空格声东击西 + 夺宝逃脱`,
    mode: '2d',
    aspect: isPortrait ? '9:16' : '16:9',
    width,
    height,
    controls: 'WASD/方向键或触屏潜行，躲入绿色掩体隐身，按【空格】投掷声波诱饵把守卫视线引开！',
    summary: `已为你合成战术潜行博弈游戏《${shortTitle}》${mediaBadge}，融合扇形视野锥检测、声东击西声波诱饵、掩体敛息隐身、三选一潜行秘技与夺宝紧急撤离终局！`,
    gameMjs,
    tuning: {
      schemaVersion: 1,
      parameters: [
        { key: 'heroSpeed', label: '主角潜行移速', group: '操控手感', min: 140, max: 360, step: 10, value: 220 },
        { key: 'guardVision', label: '守卫视野锥长度', group: '潜行压力', min: 85, max: 220, step: 10, value: 140 },
        { key: 'guardSpeed', label: '守卫巡查移速', group: '潜行压力', min: 45, max: 160, step: 8, value: 82 }
      ],
      presets: [{ id: 'ghost', label: '谍影潜入档', values: { heroSpeed: 220, guardVision: 140, guardSpeed: 82 } }]
    },
    slots: [
      {
        id: 'spark-hero',
        label: theme.heroNoun,
        kind: 'sprite2d',
        prompt: `${brief}, stealth rogue character sprite, top-down game art, isolated`,
        url: uploadedImgUrl
      },
      {
        id: 'sfx-coin',
        label: '声波诱饵空灵回响',
        kind: 'audio_sfx',
        prompt: `Subtle sonar ping echo stealth game sound effect`,
        url: null
      }
    ]
  };
}

// ============================================================================
// ARCHETYPE 6: World3D Boss & Shrine Arena (Dash Invulnerability + 3-Choice Blessing + Multi-Part 3D Boss!)
// ============================================================================
function buildWorld3dBossArena({ brief, shortTitle, theme, mediaBadge, uploadedImgUrl }) {
  const gameMjs = `// SPDX-License-Identifier: Apache-2.0
// 《${shortTitle}》 — 3D Dash Blessing & Giant Golem Boss Arena on Egret Engine 7.0.6 World3D
import { wingPlay3d } from '/runtime/wing-sdk.mjs';

let hero, heroLamp, shrines, drones, bossGroup, bossRing, energyBar, bossBar, hudTitle, hudHint;
let collected, score, energy, dashCd, dashTime, perkDone, perks, bossHp, bossMaxHp, bossSlamCd, ended;

await wingPlay3d({
  width: 960,
  height: 540,
  setup(game, wing) {
    shrines = [];
    drones = [];
    bossGroup = null;
    bossRing = null;
    collected = 0;
    score = 0;
    energy = 100;
    dashCd = 0;
    dashTime = 0;
    perkDone = false;
    perks = { thunderDash: false, holyNova: false };
    bossMaxHp = Number(wing.tune('bossHp', 220));
    bossHp = bossMaxHp;
    bossSlamCd = 2.0;
    ended = false;

    game.look({
      background: ${theme.bg},
      sky: ${theme.bgGradTop},
      ground: ${theme.bgGradBot},
      light: 0.45,
      sun: ${theme.accentColor},
      sunIntensity: 0.9,
      sunFrom: [6, 12, 8],
      fog: 0.025
    });
    game.weather('snow', { amount: Number(wing.tune('particleDensity', 1.1)) });
    game.music.play({ mood: '${theme.mood}', tempo: 118, seed: 17 });
    game.music.intensity = 0.5;

    const floor = game.ground(44, 0x1e293b);
    wing.tag(floor, { id: 'world-floor', label: '${theme.name}立体圣域', role: 'backdrop' });

    const body = game.cone(0.48, 1.32, ${theme.heroColor}, { y: 0.66 });
    const crown = game.sphere(0.28, ${theme.accentColor}, { y: 1.54 });
    crown.glow = 2.8;
    hero = wing.slot3d('hero-3d-mesh', {
      id: 'spark-hero-3d',
      label: '${theme.heroNoun}',
      role: 'hero',
      tunableKeys: ['moveSpeed', 'dashPower'],
      fallback: () => game.group([body, crown], { x: 0, y: 0, z: 5 })
    });
    heroLamp = game.lamp(${theme.accentColor}, { x: 0, y: 2.2, z: 5 }, { intensity: 6.5, range: 10 });

    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + 0.4;
      const bx = Math.cos(ang) * 7.5;
      const bz = -2 + Math.sin(ang) * 6.2;
      const pillar = game.cylinder(0.38, 1.3, 0x334155, { x: bx, y: 0.65, z: bz });
      const crystal = game.sphere(0.38, ${theme.accentColor}, { x: bx, y: 1.65, z: bz });
      crystal.glow = 1.8;
      wing.tag(crystal, { id: 'shrine-' + (i + 1), label: '圣坛信标 #' + (i + 1), role: 'goal' });
      shrines.push({ pillar, crystal, active: false, x: bx, z: bz });
    }

    for (let i = 0; i < 3; i++) {
      const orb = game.sphere(0.48, ${theme.hazardColor}, { x: (i - 1) * 5, y: 1.0, z: -3 - i * 3 });
      orb.glow = 2.4;
      wing.tag(orb, { label: '${theme.enemyNoun} #' + (i + 1), role: 'enemy', tunableKeys: ['hazardSpeed'] });
      drones.push({ orb, baseZ: -3 - i * 3.2, phase: i * 2.0 });
    }

    game.follow(hero, { x: 0, y: 6.2, z: 9.0, smooth: 6 });
    energyBar = game.bar({ x: 20, y: 50, width: 190, height: 11, value: 100, max: 100, color: ${theme.heroColor}, back: 0x1e293b });
    bossBar = game.bar({ x: 350, y: 50, width: 260, height: 12, value: bossMaxHp, max: bossMaxHp, color: ${theme.bossColor}, back: 0x1e293b });
    bossBar.visible = false;
    hudTitle = game.text('《${shortTitle}》 · 唤醒圣坛 0 / 4 · 0 分', { x: 20, y: 16, size: 19, color: 0xf8fafc, bold: true });
    hudHint = game.text('WASD/触屏移动，按【空格】无敌冲刺！点亮 4 座圣坛召唤立体巨像首领战${mediaBadge}', { x: 20, y: 506, size: 13, color: 0x94a3b8 });
    wing.juice.banner('🧊 第 1 幕 · 唤醒四方圣坛', '空格冲刺期间自带无敌帧并可撞击首领弱点！', '#67e8f9', 1.6);
    wing.state({ phase: 'shrines', collected, score, energy: 100 });
  },

  update(dt, game, wing) {
    if (ended) {
      if (game.keys.pressed('space', 'enter')) game.restart();
      return;
    }
    const speed = Number(wing.tune('moveSpeed', 7.4)) * (perks.thunderDash ? 1.18 : 1);
    const dashPower = Number(wing.tune('dashPower', 2.7)) * (perks.thunderDash ? 1.25 : 1);
    const hazardSpeed = Number(wing.tune('hazardSpeed', 1.85));

    dashCd = Math.max(0, dashCd - dt);
    dashTime = Math.max(0, dashTime - dt);
    if (game.keys.pressed('space') && dashCd <= 0) {
      dashTime = 0.3;
      dashCd = perks.thunderDash ? 0.48 : 0.72;
      wing.juice.squash(hero, 1.32, 0.75, 0.2);
      game.sfx.play('jump', { pitch: 1.22 });
      game.burst(hero.x, 1.0, hero.z, { color: ${theme.heroColor}, count: 18, speed: 5.5, life: 0.45, size: 0.15 });
      wing.emitEvent('dash', '脉冲无敌冲刺');
    }

    const axis = game.keys.axis();
    let mx = axis.x, mz = axis.y;
    if (game.pointer.down) {
      mx = Math.max(-1, Math.min(1, (game.pointer.x - 480) / 210));
      mz = Math.max(-1, Math.min(1, (game.pointer.y - 290) / 170));
    }
    const mul = dashTime > 0 ? dashPower : 1;
    hero.x = Math.max(-16, Math.min(16, hero.x + mx * speed * mul * dt));
    hero.z = Math.max(-17, Math.min(10, hero.z + mz * speed * mul * dt));
    hero.rotationZ = -mx * 11;
    heroLamp.x = hero.x; heroLamp.z = hero.z;

    for (const s of shrines) {
      s.crystal.y = 1.65 + Math.sin(game.time * 3 + s.x) * 0.14;
      if (!s.active && Math.hypot(hero.x - s.x, hero.z - s.z) < 1.95) {
        s.active = true;
        s.crystal.color = 0x4ade80;
        s.crystal.glow = 3.8;
        collected++;
        score += 220;
        game.sfx.play('powerup', { pitch: 0.95 + collected * 0.08 });
        game.burst(s.x, 1.6, s.z, { color: ${theme.accentColor}, count: 26, speed: 5.8, life: 0.7, size: 0.17 });
        wing.juice.popup(480, 190, '✨ 圣坛共鸣 +220', { color: 0xfde047, size: 20 });

        if (collected === 2 && !perkDone) {
          perkDone = true;
          wing.juice.draftCards('🎴 圣域赐福 · 三选一立体战技', [
            { id: 'thunder', icon: '⚡', tag: '极速破甲', name: '雷光超距闪击', desc: '冲刺距离与速度大幅提升，对首领冲撞伤害提升 50%' },
            { id: 'nova', icon: '🌟', tag: '范围震爆', name: '圣光护体新星', desc: '立即恢复满额护盾，冲刺命中首领时额外引发大范围震爆' },
            { id: 'aegis', icon: '🛡️', tag: '坚不可摧', name: '曜石守护圣盾', desc: '受到的守卫与首领震波伤害减半，稳健制霸立体战境' }
          ], (picked) => {
            if (picked.id === 'thunder') perks.thunderDash = true;
            else if (picked.id === 'nova') { perks.holyNova = true; energy = 100; }
            else { perks.aegis = true; energy = 100; }
          });
        }

        if (collected >= 4 && !bossGroup) {
          bossMaxHp = Number(wing.tune('bossHp', 220));
          bossHp = bossMaxHp;
          bossBar.max = bossMaxHp; bossBar.value = bossMaxHp; bossBar.visible = true;
          const torso = game.box(1.8, 2.2, 1.4, ${theme.bossColor}, { y: 1.3 });
          const core = game.sphere(0.55, ${theme.accentColor}, { y: 2.75 });
          core.glow = 3.5;
          bossGroup = game.group([torso, core], { x: 0, y: 0, z: -6 });
          bossRing = game.cylinder(2.6, 0.06, ${theme.hazardColor}, { x: 0, y: 0.05, z: -6 });
          bossRing.visible = false;
          wing.tag(bossGroup, { id: 'boss-golem-3d', label: '首领·${theme.bossNoun}', role: 'boss' });
          game.music.play({ mood: 'battle', tempo: 132, seed: 6 });
          wing.juice.banner('⚠️ 终幕巨像 · ${theme.bossNoun}苏醒！', '趁红圈蓄力间隙按【空格冲刺】撞击巨像核心！', '#f43f5e', 2.0);
        }
      }
    }

    for (const d of drones) {
      d.orb.x = Math.sin(game.time * hazardSpeed + d.phase) * 9.5;
      d.orb.z = d.baseZ + Math.cos(game.time * hazardSpeed * 0.7 + d.phase) * 2.5;
      if (dashTime <= 0 && Math.hypot(hero.x - d.orb.x, hero.z - d.orb.z) < 1.25) {
        energy = Math.max(0, energy - (perks.aegis ? 18 : 34) * dt);
        game.shake(0.15, 0.1);
      }
    }

    if (bossGroup) {
      bossGroup.x += (hero.x - bossGroup.x) * dt * 0.85;
      bossGroup.z += (hero.z - bossGroup.z) * dt * 0.85;
      bossSlamCd -= dt;
      if (bossSlamCd <= 0) {
        bossSlamCd = 2.1;
        bossRing.x = bossGroup.x; bossRing.z = bossGroup.z; bossRing.visible = true;
        setTimeout(() => {
          if (ended || !bossGroup) return;
          bossRing.visible = false;
          game.burst(bossGroup.x, 0.8, bossGroup.z, { color: ${theme.hazardColor}, count: 28, speed: 6, life: 0.55, size: 0.18 });
          if (dashTime <= 0 && Math.hypot(hero.x - bossGroup.x, hero.z - bossGroup.z) < 2.8) {
            energy = Math.max(0, energy - (perks.aegis ? 14 : 26));
            game.shake(0.3, 0.2);
          }
        }, 650);
      }

      if (dashTime > 0 && Math.hypot(hero.x - bossGroup.x, hero.z - bossGroup.z) < 2.3) {
        const dmg = perks.thunderDash ? 68 : 46;
        bossHp = Math.max(0, bossHp - dmg);
        bossBar.value = bossHp;
        dashTime = 0;
        score += 180;
        game.sfx.play('hit', { pitch: 1.2 });
        game.burst(bossGroup.x, 1.8, bossGroup.z, { color: ${theme.accentColor}, count: 26, speed: 6.5, life: 0.6, size: 0.18 });
        wing.juice.popup(480, 175, '💥 闪击重创 -' + dmg, { color: 0xfde047, size: 21 });
        hero.z += 2.2;
      }

      if (bossHp <= 0) {
        ended = true;
        score += 800;
        const grade = wing.juice.rankFromScore(score, 1600, energy);
        game.music.play({ mood: 'triumph', tempo: 124, seed: 3 });
        game.sfx.play('win');
        game.burst(bossGroup.x, 2.2, bossGroup.z, { color: ${theme.accentColor}, count: 50, speed: 7.5, life: 1.1, size: 0.22 });
        hudTitle.text = '🏆 立体巨像击破！【' + grade.label + '】 · ' + score + ' 分';
        wing.emitEvent('win', '击破3D首领 ' + grade.rank);
        game.button('再战立体圣域', { x: 480, y: 270, width: 184, height: 46, color: 0xd97706 }, () => game.restart());
        return;
      }
    }

    energyBar.value = energy;
    hudTitle.text = '《${shortTitle}》 · ' + (bossGroup ? '👑首领HP ' + Math.ceil(bossHp) : '圣坛 ' + collected + '/4') + ' · ' + score + ' 分';

    if (energy <= 0) {
      ended = true;
      game.sfx.play('lose');
      hudTitle.text = '⚡ 护盾耗尽 · 得分 ' + score;
      wing.emitEvent('fail', '护盾归零');
      game.button('立即重新挑战', { x: 480, y: 270, width: 176, height: 46, color: 0x0284c7 }, () => game.restart());
    }
    wing.state({ phase: bossGroup ? 'boss' : 'shrines', collected, score, energy: Math.round(energy) });
  }
});
`;

  return {
    title: shortTitle,
    subtitle: `3D 立体圣域首领战：无敌帧闪击 + 圣域三选一赐福 + 多部件立体巨像蓄力红圈对决`,
    mode: '3d',
    aspect: '16:9',
    width: 960,
    height: 540,
    controls: 'WASD / 方向键或触屏移动，按【空格】发动无敌帧脉冲闪击——既可穿越弹幕，又能在终幕直接重创巨像首领核心！',
    summary: `已为你生成白鹭 7.0.6 World3D 深度动作战境《${shortTitle}》${mediaBadge}，包含四方圣坛唤醒、三选一立体战技赐福、以及带地面红圈蓄力预警的多部件立体首领对决！`,
    gameMjs,
    tuning: {
      schemaVersion: 1,
      parameters: [
        { key: 'moveSpeed', label: '主角立体移速', group: '操控手感', min: 4, max: 12, step: 0.4, value: 7.4 },
        { key: 'dashPower', label: '空格闪击倍率', group: '操控手感', min: 1.6, max: 4.2, step: 0.2, value: 2.7 },
        { key: 'hazardSpeed', label: '巡卫机动速度', group: '关卡压力', min: 0.8, max: 3.6, step: 0.2, value: 1.85 },
        { key: 'bossHp', label: '立体巨像首领血量', group: '首领终局', min: 100, max: 460, step: 20, value: 220 },
        {
          key: 'particleDensity',
          label: '环境天气粒子浓度',
          group: '视觉氛围',
          min: 0.2,
          max: 2.8,
          step: 0.2,
          value: 1.1
        }
      ],
      presets: [
        {
          id: 'default',
          label: '标准立体激战',
          values: { moveSpeed: 7.4, dashPower: 2.7, hazardSpeed: 1.85, bossHp: 220, particleDensity: 1.1 }
        }
      ]
    },
    slots: [
      {
        id: 'hero-3d-mesh',
        label: `${theme.heroNoun} 3D 网格 (GLB)`,
        kind: 'model3d',
        prompt: `${brief}, ${theme.heroNoun}, stylized low-poly 3D game hero mesh`,
        url: null
      },
      {
        id: 'sfx-coin',
        label: '圣坛共鸣重击音效',
        kind: 'audio_sfx',
        sounds: ['powerup'],
        prompt: `Powerful magical crystal shrine resonance impact sound effect`,
        url: null
      }
    ]
  };
}
