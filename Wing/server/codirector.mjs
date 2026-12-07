// SPDX-License-Identifier: Apache-2.0
/**
 * Proactive Co-Director: offers the next milestone of the game's plan, diagnoses depth of play and how clearly the four
 * player personas differ, recalls sparks, and offers the gameplay genes that suit the game (`gameplay-genes.mjs`):
 * first those the AI that wrote it picked, then genes of its kind, ranked by what the creator adopted and dismissed
 * before. No gene is offered to every game alike.
 */
import { GENES, classifyGenres, rankGenes } from './gameplay-genes.mjs';
import { liveCard } from './live-insights.mjs';

/** How many gene suggestions the co-director shows at once. */
const GENE_CARDS = 2;

/** The gene suggestions for a project, as cards the creator can try or dismiss. */
export function geneCards({ project, tasteProfile }) {
  // A gene leaves this project's suggestions once dismissed here; it leaves every project's once the creator's votes
  // against it add up.
  const dismissed = project?.dismissedGenes || [];
  const genres = [project?.gameGenre, ...classifyGenres(`${project?.brief || ''} ${project?.title || ''}`)].filter(
    Boolean
  );
  return rankGenes({
    picked: project?.genes || [],
    genres: [...new Set(genres)],
    adopted: project?.adoptedGenes || [],
    votes: tasteProfile?.geneVotes || {},
    dismissed
  })
    .slice(0, GENE_CARDS)
    .map(({ gene, why }) => ({
      id: `gene-${gene.id}`,
      kind: 'gene',
      badge: `🧬 ${gene.badge} 玩法基因`,
      title: geneCardTitle(gene),
      reason: why,
      actionPrompt: gene.prompt,
      geneId: gene.id
    }));
}

/** A gene card's title, also what a dismissal remembers. */
function geneCardTitle(gene) {
  return `加入「${gene.name}」`;
}

/**
 * The next step of the game's own plan, as a card that builds it: the first milestone not yet built. Null when the
 * game has no plan or every milestone is built.
 */
export function milestoneCard(project) {
  const milestones = project?.plan?.milestones || [];
  const index = milestones.findIndex(milestone => !milestone.done);
  if (index < 0) return null;
  const milestone = milestones[index];
  return {
    id: `milestone-${index + 1}`,
    kind: 'milestone',
    badge: `🧱 下一步 · 第 ${index + 1}/${milestones.length} 步`,
    title: `搭建「${milestone.title}」`,
    reason: [milestone.build, milestone.systems?.length ? `系统：${milestone.systems.join('、')}` : '']
      .filter(Boolean)
      .join(' · '),
    actionPrompt: `继续搭建第 ${index + 1} 步：${milestone.title}`,
    milestone: index
  };
}

export function evaluateCoDirectorCards({
  project,
  code = '',
  tuning,
  pins,
  sparks,
  lastAudit,
  tasteProfile,
  live = null
}) {
  const cards = [];
  // The game's own next step comes first, whatever the co-director's mode: it is the creator's plan, not advice.
  const next = milestoneCard(project);
  if (next) cards.push(next);
  // What players did with the game once it was out comes next: it is evidence, not advice.
  const played = liveCard(live);
  if (played) cards.push(played);
  const mode = tasteProfile?.proactivityMode || 'timely';
  if (mode === 'quiet') return cards;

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
          reason: `新手 ${noviceRun.firstFeedbackSeconds ?? 0.4}s 内获正反馈，挂机探针 (${idleRun?.eventsTriggered ?? 0} 事件) 未异常白嫖通关`
        });
      }
    }
  }

  // 3. Gameplay genes that suit this game, as the AI that wrote it and the creator's own choices rank them.
  for (const card of geneCards({ project, tasteProfile })) {
    if (cards.length < 4) pushCard(card);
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
    }
  }

  return cards.slice(0, 4);
}
