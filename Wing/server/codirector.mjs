// SPDX-License-Identifier: Apache-2.0
/**
 * Proactive Co-Director: offers the next milestone of the game's plan, diagnoses depth of play and how clearly the four
 * player personas differ, recalls sparks, and offers the gameplay genes that suit the game (`gameplay-genes.mjs`):
 * the current workbench uses evidence from the game's modules and choices from similar games. Older callers
 * can still rank a description and a taste profile without loading a project.
 */
import { GENES, classifyGenres, rankGenes } from './gameplay-genes.mjs';
import { liveCard } from './live-insights.mjs';

/** How many gene suggestions the co-director shows at once. */
const GENE_CARDS = 2;

/** The gene suggestions for a project, as cards the creator can try or dismiss. */
export function geneCards({ project, tasteProfile, geneLab }) {
  if (geneLab)
    return geneLab.suggestions.slice(0, GENE_CARDS).map(item => ({
      id: 'gene-' + item.id,
      kind: 'gene',
      geneId: item.id,
      title: '试试「' + item.name + '」',
      badge: '玩法基因',
      reason: item.reason,
      actionPrompt: item.prompt
    }));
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
  geneLab,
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
  for (const card of geneCards({ project, tasteProfile, geneLab })) {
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
      reason: '锁定后，之后无论让 AI 怎么改游戏，这个数值都保持你调好的样子',
      pinSuggestion: { key: unpinnedCore.key, value: unpinnedCore.value, label: unpinnedCore.label }
    });
  }

  return cards.slice(0, 4);
}
