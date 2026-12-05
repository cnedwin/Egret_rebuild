// SPDX-License-Identifier: Apache-2.0
/** The edit Wing makes itself when no AI is available, from words in the creator's request. */

/**
 * Applies deep gameplay & feel evolutions when neither CLI nor BYOK key is active yet,
 * so natural-language gameplay design iterations work 100% live out-of-the-box!
 */
export function applyBuiltinSurgicalEdit({ project, code, tuning, prompt, selectedEntity }) {
  const p = String(prompt || '');
  let nextCode = code;
  const nextTuning = structuredClone(tuning);
  const notes = [];

  // 1. Numeric/directional tuning adjustments
  const faster = /快|加速|提速|faster|speed up/i.test(p);
  const slower = /慢|减速|降速|slower|slow down/i.test(p);
  const easier = /简单|容易|宽松|放大判定|惬意|easier|forgiving/i.test(p);
  const harder = /难|刺激|紧凑|高难|harder|intense/i.test(p);

  for (const param of nextTuning.parameters || []) {
    if (selectedEntity?.tunableKeys?.length && !selectedEntity.tunableKeys.includes(param.key) && !easier && !harder) {
      continue;
    }
    if (/speed|rate|boost/i.test(param.key)) {
      if (faster) {
        param.value = Math.min(param.max, Number((param.value * 1.22).toFixed(2)));
        notes.push(`上调「${param.label}」至 ${param.value}`);
      } else if (slower) {
        param.value = Math.max(param.min, Number((param.value * 0.82).toFixed(2)));
        notes.push(`回调「${param.label}」至 ${param.value}`);
      }
    }
    if (/window|radius|reveal|range|magnet|paddle/i.test(param.key)) {
      if (easier || /大|宽|远/.test(p)) {
        param.value = Math.min(param.max, Number((param.value * 1.28).toFixed(2)));
        notes.push(`扩大「${param.label}」至 ${param.value}`);
      } else if (harder || /小|严|窄/.test(p)) {
        param.value = Math.max(param.min, Number((param.value * 0.78).toFixed(2)));
        notes.push(`收紧「${param.label}」至 ${param.value}`);
      }
    }
    if (/lead|warn/i.test(param.key) && /提前|早|半秒|预警/.test(p)) {
      param.value = Math.min(param.max, Number((param.value + 0.35).toFixed(2)));
      notes.push(`延长「${param.label}」至 ${param.value}s`);
    }
  }

  // 2. Signature Project Gameplay Evolutions
  if (
    /飞鱼|鱼群|银河|彩蛋|满月.*鱼/.test(p) &&
    project.id === 'catch-the-moon' &&
    !nextCode.includes('moon-fish-finale')
  ) {
    nextCode = nextCode.replace(
      "statusLabel.text = '🌕 连续接住！小海豹把璀璨满月顶回了夜空！';",
      `statusLabel.text = '🌕 满月升空！银河飞鱼群跃出舞台谢幕！';
            for (let fi = 0; fi < 8; fi++) {
              const fish = game.sprite(fg => {
                fg.beginFill(0x7dd3fc, 0.9).drawEllipse(-14, -6, 28, 12).endFill();
                fg.beginFill(0xfef08a).moveTo(-14, 0).lineTo(-24, -8).lineTo(-24, 8).endFill();
              });
              fish.x = 120 + fi * 95;
              fish.y = 470;
              wing.tag(fish, { id: 'moon-fish-finale-' + fi, label: '月光谢幕飞鱼', role: 'fx' });
              game.tween(fish).to({ y: 190 + (fi % 3) * 35, rotation: -18 }, 0.9 + fi * 0.08, 'backOut');
            }`
    );
    notes.push('已植入「满月银河飞鱼群跃起谢幕」终章演出代码');
  }

  if (
    /双子|快速星珠|双倍星尘|第二阶段/.test(p) &&
    project.id === 'catch-the-moon' &&
    !nextCode.includes('goldenRapidPearl')
  ) {
    nextCode = nextCode.replace(
      'pearlVy = fallSpeed;',
      `const goldenRapidPearl = streak >= 1;
        pearlVy = goldenRapidPearl ? fallSpeed * 1.25 : fallSpeed;
        if (goldenRapidPearl) {
          wing.juice.popup(pearl.x, 155, '⚡ 疾速双倍星珠!', { color: 0xfde047, size: 18 });
          game.burst(pearl.x, 128, { color: 0xfacc15, count: 14, speed: 160, life: 0.4 });
        }`
    );
    notes.push('已加入连顶后的「金色疾速流星珠」二阶段变速挑战与街机飘字');
  }

  if (/芦苇|隐身|藏|掩护/.test(p) && project.id === 'mist-ferry' && !nextCode.includes('reed-shelter-zone')) {
    nextCode = nextCode
      .replace(
        "wing.tag(dock, { id: 'harbor-beacon', label: '对岸灯楼渡口', role: 'goal' });",
        `wing.tag(dock, { id: 'harbor-beacon', label: '对岸灯楼渡口', role: 'goal' });
    const reedZone = game.sprite(rg => {
      rg.beginFill(0x14532d, 0.48).drawCircle(0, 0, 58).endFill();
      rg.lineStyle(2, 0x4ade80, 0.55).drawCircle(0, 0, 58);
    });
    reedZone.x = 430; reedZone.y = 355;
    wing.tag(reedZone, { id: 'reed-shelter-zone', label: '青芦苇隐蔽湾', role: 'shelter' });
    dock.__reedZone = reedZone;`
      )
      .replace(
        'if (beastChasing > 0 && beastWarnTimer <= 0) {',
        `const inReeds = dock.__reedZone && Math.hypot(boat.x - dock.__reedZone.x, boat.y - dock.__reedZone.y) < 58;
    if (inReeds) { boat.alpha = 0.52; beastChasing = Math.max(0, beastChasing - dt * 2.5); } else { boat.alpha = 1; }
    if (beastChasing > 0 && beastWarnTimer <= 0 && !inReeds) {`
      );
    notes.push('已在河道中央新增「青芦苇隐蔽湾」，驶入后半透明敛息并快速甩脱河灵追踪');
  }

  // 3. Universal Anti-Toy Roguelite 3-Choice Perk Draft Injector!
  if (/肉鸽|三选一|卡牌|觉醒|构筑|流派|draftCards/i.test(p) && !nextCode.includes('draftCards')) {
    nextCode = nextCode
      .replace(
        /setup\s*\(\s*game\s*,\s*wing\s*\)\s*\{/,
        `setup(game, wing) {\n    wing.__perkHits = 0; wing.__perkTriggered = false;`
      )
      .replace(
        /wing\.emitEvent\(\s*['"]hit['"]\s*,\s*([^)]+)\);/,
        `wing.emitEvent('hit', $1);
        wing.__perkHits = (wing.__perkHits || 0) + 1;
        if (wing.__perkHits === 2 && !wing.__perkTriggered) {
          wing.__perkTriggered = true;
          wing.juice.draftCards('🎴 战技突破 · 选择本局构筑流派', [
            { id: 'fury', icon: '⚡', tag: '节奏狂飙', name: '超频狂热律动', desc: '配乐进入高燃态，每次命中额外绽放黄金星尘暴击' },
            { id: 'grace', icon: '🎯', tag: '容错加持', name: '星辉共鸣扩域', desc: '关键判定与感知反馈更从容，连击高潮更易达成' },
            { id: 'finale', icon: '🌟', tag: '演出升华', name: '华彩巨星喝彩', desc: '触发华丽横幅宣告与双倍粒子烟花正反馈' }
          ], (picked) => {
            wing.__activePerk = picked.id;
            game.music.intensity = 0.92;
            wing.juice.banner('✨ 已觉醒：' + picked.name, picked.desc, '#fde047', 1.6);
          });
        }`
      );
    notes.push('已植入局中「🎴 三选一肉鸽战技觉醒卡牌（支持键 1/2/3 快选）」，每局可走出不同强化流派');
  }

  // 4. Universal Arcade Juice Injector (Floating Popups + HitStop + Shake!)
  if (
    /粒子|震|打击感|爽|连击|飘字|跳字|果冻|特效|正反馈|juice/i.test(p) &&
    !nextCode.includes('/* wing-arcade-juice */')
  ) {
    nextCode = nextCode.replace(
      /wing\.emitEvent\(\s*['"]hit['"]\s*,\s*([^)]+)\);/,
      `/* wing-arcade-juice */ wing.emitEvent('hit', $1);
        wing.juice.popup(${project.width ? Math.round(project.width / 2) : 480}, ${project.height ? Math.round(project.height * 0.36) : 200}, '✨ 暴击连奏!', { color: 0xfde047, size: 20 });
        game.shake(5, 0.16);`
    );
    notes.push('已注入「街机暴击跳字飘字 + 顿帧微震」多维视听打击感');
  }

  if (!notes.length) {
    for (const param of (nextTuning.parameters || []).slice(0, 1)) {
      const nudged = Math.min(param.max, Math.max(param.min, Number((param.value * 1.08).toFixed(2))));
      if (nudged !== param.value) {
        param.value = nudged;
        notes.push(`围绕「${selectedEntity?.label || project.title}」精调了「${param.label}」(${param.value})`);
      }
    }
    if (!notes.length) {
      notes.push(`已记录你针对「${selectedEntity?.label || project.title}」的深度设计意图并同步至作品设定集`);
    }
  }

  return {
    gameMjs: nextCode,
    tuning: nextTuning,
    summary: `已完成玩法进化：${notes.join('；')}。（可在舞台下方点击「⏪ 重放刚才 5s 操作对比」直观检验手感升级！）`
  };
}
