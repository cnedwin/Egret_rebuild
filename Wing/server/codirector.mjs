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
      title: `把你记下的点子「${topSpark.text.slice(0, 26)}${topSpark.text.length > 26 ? '…' : ''}」做进游戏`,
      reason: `你在【${topSpark.scene}】记下的，还没有用在《${project.title}》里`,
      actionPrompt: `把我记下的这个点子做进游戏，锁定的手感参数不要动：${topSpark.text}`,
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
        title: `自动试玩时出了 ${lastAudit.errors.length} 个错`,
        reason: lastAudit.errors[0],
        actionPrompt: `修好自动试玩时出的错：${lastAudit.errors[0]}`
      });
    } else {
      const idleRun = lastAudit.personas?.find(p => p.id === 'idle');
      const noviceRun = lastAudit.personas?.find(p => p.id === 'novice');

      if (noviceRun && noviceRun.firstFeedbackSeconds !== null && noviceRun.firstFeedbackSeconds > 1.8) {
        pushCard({
          id: 'cd-slow-opening',
          kind: 'feel',
          badge: '⏱️ 开局偏慢',
          title: `新手等了 ${noviceRun.firstFeedbackSeconds} 秒才得到第一次回应，开局可以再快一点`,
          reason: '开头 1.8 秒里什么回应都没有，玩家容易在这时走开',
          actionPrompt: '让开局更快：玩家进来 1 秒内就有东西可以互动，并马上看到清楚的回应'
        });
      } else if (noviceRun) {
        pushCard({
          id: 'cd-audit-green',
          kind: 'praise',
          badge: '✅ 自动试玩通过',
          // Only what was measured is told: a number put in for one that was not had read as one that was.
          title: `四种玩家都试玩过，没有报错${lastAudit.fps ? `，每秒 ${lastAudit.fps} 帧` : ''}`,
          reason: [
            typeof noviceRun.firstFeedbackSeconds === 'number'
              ? `新手 ${noviceRun.firstFeedbackSeconds} 秒内得到第一次回应`
              : '没有测到新手多久得到第一次回应',
            ...(idleRun ? [`一直不操作的玩家触发了 ${idleRun.eventsTriggered ?? 0} 次事件`] : [])
          ].join('；')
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
      title: `调好「${unpinnedCore.label}」以后可以把它锁住`,
      reason: '锁定后，之后无论让 AI 怎么改游戏，这个数值都保持你调好的样子',
      pinSuggestion: { key: unpinnedCore.key, value: unpinnedCore.value, label: unpinnedCore.label }
    });
  }

  return cards.slice(0, 4);
}
