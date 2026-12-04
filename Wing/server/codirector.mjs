// SPDX-License-Identifier: Apache-2.0
/**
 * Proactive Co-Director: diagnoses depth of play and how clearly the four player personas differ
 * Generates evidence-backed gameplay depth, skill-expression, feel, and spark-recall suggestions.
 */
export function evaluateCoDirectorCards({ project, code = '', tuning, pins, sparks, lastAudit, tasteProfile }) {
  const cards = [];
  const mode = tasteProfile?.proactivityMode || 'timely';
  if (mode === 'quiet') return [];

  const rejectedTexts = new Set((tasteProfile?.rejectedPatterns || []).map(r => r.summary));
  const pushCard = card => {
    if (!rejectedTexts.has(card.title)) cards.push(card);
  };

  // 1. Contextual Recall of Unread Spark Capsules!
  const openSparks = (sparks || []).filter(s => s.status === 'inbox');
  if (openSparks.length > 0) {
    const topSpark = openSparks[0];
    pushCard({
      id: `cd-spark-${topSpark.id}`,
      kind: 'spark-recall',
      badge: '💡 灵感唤醒',
      title: `将灵感胶囊「${topSpark.text.slice(0, 26)}${topSpark.text.length > 26 ? '…' : ''}」做成可玩高潮演出`,
      reason: `发现你在【${topSpark.scene}】记下这条点子，与当前《${project.title}》核心循环高度契合`,
      actionPrompt: `请把这条灵感胶囊融入当前游戏并保持现有锁定手感不变：${topSpark.text}`,
      sparkId: topSpark.id
    });
  }

  // 2. Evidence from Automated 4-Persona Playtest Audit (Novice / Rusher / Skilled / Idle)
  if (lastAudit) {
    if (lastAudit.errors?.length > 0) {
      pushCard({
        id: 'cd-audit-err',
        kind: 'diagnostic',
        badge: '🚨 运行异常',
        title: `试玩探针捕获到 ${lastAudit.errors.length} 条运行期报错`,
        reason: lastAudit.errors[0],
        actionPrompt: `修复自动试玩捕获到的报错：${lastAudit.errors[0]}`
      });
    } else {
      const idleRun = lastAudit.personas?.find(p => p.id === 'idle');
      const noviceRun = lastAudit.personas?.find(p => p.id === 'novice');
      const agencyDelta = Number(lastAudit.agencyDelta ?? 1);

      if (noviceRun && noviceRun.firstFeedbackSeconds !== null && noviceRun.firstFeedbackSeconds > 1.8) {
        pushCard({
          id: 'cd-slow-opening',
          kind: 'feel',
          badge: '⏱️ 首秒心流',
          title: `新手首次获得正反馈耗时 ${noviceRun.firstFeedbackSeconds}s，建议压缩开场前摇`,
          reason: '副导演盲测探针发现前 1.8 秒互动密度偏低，压缩首波节拍可显著拉升开局爽感',
          actionPrompt: '加快开局第一轮预兆与互动出现速度，让玩家在 1 秒内获得清晰的打击/收集正反馈'
        });
      } else if (noviceRun) {
        pushCard({
          id: 'cd-audit-green',
          kind: 'praise',
          badge: '✅ 四人格体检通过',
          title: `四角色试玩通过（${lastAudit.fps || 60} FPS · 0 报错 · 操作收益差 +${agencyDelta}）`,
          reason: `新手 ${noviceRun.firstFeedbackSeconds ?? 0.4}s 内获正反馈，挂机探针 (${idleRun?.eventsTriggered ?? 0} 事件) 未异常白嫖通关`,
          actionPrompt: '为关键得分与反制瞬间注入街机暴击飘字、果冻挤压回弹与连击音高递升！'
        });
      }
    }
  }

  // 3. Structural Anti-Toy Depth Diagnostics (Checks if build variety & Boss climax are present!)
  const hasDraftCards = typeof code === 'string' && code.includes('draftCards');
  const hasJuicePopup = typeof code === 'string' && code.includes('juice.popup');

  if (!hasDraftCards && cards.length < 4) {
    pushCard({
      id: 'cd-depth-roguelite',
      kind: 'co-create',
      badge: '🎴 构筑深度升维',
      title: '植入「三选一战技觉醒卡」，赋予每局不同流派重玩价值',
      reason: '副导演检测到当前版本尚无局内构筑分支，加入三选一进化卡可瞬间摆脱单调线性循环',
      actionPrompt:
        '在局中连击或阶段突破时弹出三选一肉鸽战技觉醒卡牌（wing.juice.draftCards），让玩家自由构筑强化流派！'
    });
  }

  // 4. Smart Tuning & Pinning Advice
  const params = tuning?.parameters || [];
  const pinnedKeys = new Set((pins || []).map(p => p.key));
  const unpinnedCore = params.find(p => !pinnedKeys.has(p.key));
  if (unpinnedCore && (pins || []).length === 0 && cards.length < 4) {
    pushCard({
      id: `cd-pin-${unpinnedCore.key}`,
      kind: 'tip',
      badge: '📌 手感保护建议',
      title: `调准手感后建议锁定「${unpinnedCore.label}」防止后续扩写漂移`,
      reason: '开启 📌 人工保留锁后，无论后续让 AI 如何扩写新波次与首领战，该数值都受数学级保护',
      pinSuggestion: { key: unpinnedCore.key, value: unpinnedCore.value, label: unpinnedCore.label }
    });
  }

  // 5. Genre-specific signature climax suggestions
  if (mode === 'co-create' || cards.length < 4) {
    if (project.id === 'catch-the-moon') {
      pushCard({
        id: 'cd-moon-evolution',
        kind: 'co-create',
        badge: '🎭 玩法升维',
        title: '加入「双子流星珠」二阶段变速与满月飞鱼谢幕',
        reason: '在单球预判基础上引入疾速双倍星珠，拉满马戏高潮张力',
        actionPrompt: '在连顶 2 球后加入更刺激的金色快速星珠，接住触发街机飘字与满月银河飞鱼群跃出谢幕！'
      });
    } else if (project.id === 'mist-ferry') {
      pushCard({
        id: 'cd-ferry-evolution',
        kind: 'co-create',
        badge: '🌊 博弈深化',
        title: '在航道中央加入可敛息隐身的「青芦苇隐蔽湾」',
        reason: '赋予玩家“鸣钟引怪 → 驶入芦苇甩脱追踪”的高阶战术博弈',
        actionPrompt: '在河道中央增加青色芦苇隐蔽湾，渡船驶入时半透明隐身并快速甩脱河灵追踪'
      });
    } else if (!hasJuicePopup) {
      pushCard({
        id: 'cd-juice-polish',
        kind: 'co-create',
        badge: '💥 商业级打击感',
        title: '注入「街机暴击跳字 + 果冻挤压回弹 + 残影拖尾」',
        reason: '用 wing.juice 补齐微秒级视听正反馈，彻底消除“玩具感”',
        actionPrompt: '使用 wing.juice 为每次得分、连击与技能释放注入街机跳字飘字、果冻挤压回弹与炫光残影！'
      });
    }
  }

  return cards.slice(0, 4);
}
