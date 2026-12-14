// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { GENES, geneById, readGeneChoice } from './gameplay-genes.mjs';
import { GENE_EXAMPLES } from './gene-examples.mjs';
import { patternEvidence, patternById, patternEffect } from './gene-discovery.mjs';
import { evidenceFor, gameplayDigest, playableFiles } from './gene-fit.mjs';

export { gameplayDigest };
const examples = new Map(GENE_EXAMPLES.map(e => [e.id, e]));
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const geneScope = project => hash([project.id, project.diskPath ?? '', Boolean(project.isTemplate)]);
const signature = ({ project, sourceFiles, code, tuning, tables, layout }) =>
  hash([project.revision, code ?? gameplayDigest({ sourceFiles }), tuning, tables, layout]);

// Both sides of a trade-off matter. The creator needs a way to notice a regression as well as a success.
const tests = {
  'perfect-parry': ['窗口太宽会取代普通防守', '同一攻击提前防御和临近命中再防御，只有后者获得反击。'],
  graze: ['擦边奖励可能诱导站桩', '分别远离、贴边和被命中，同一枚飞行物只给一次擦边奖励。'],
  'three-acts': ['固定节奏可能拖慢短局', '同一路线走完三段，对照每段的威胁，重开回到第一段。'],
  'boss-finale': ['终局过长会抹掉前面累积的优势', '到终局观察首招预兆，分别躲开和承受，再重开。'],
  'combo-fever': ['不要让一次失误抵消整局努力', '连续命中和主动停顿各试一次，比较奖励和连击归零。'],
  'ricochet-chain': ['连锁需要上限，避免无限得分', '同一角度直击与反弹后命中，核对得分和停止条件。'],
  telegraphs: ['预告过多会掩盖危险区域', '同一攻击分别留在预警区和离开，比较实际受击范围。'],
  'vision-lure': ['诱饵可能让潜行失去压力', '走同一路线，对比投放前后的巡逻路线和警戒恢复。'],
  'orbit-synergy': ['持续覆盖会削弱走位', '装配前后绕同一目标走一圈，比对命中频率和空隙。'],
  'collection-book': ['别打断连续拾取', '拾取新物件再重复拾取，核对解锁、去重和返回游戏。'],
  'rarity-tiers': ['低稀有度仍要有用途', '比较两档奖励的表现和用途，确认普通物品仍能推进。'],
  achievements: ['提示过多会盖住操作区', '完成同一目标两次，只有第一次解锁，操作不中断。'],
  'upgrade-shop': ['强制购买会挤掉其他选择', '分别购买与存下资源，比较下一轮，同一次购买只扣一次。'],
  'day-weather': ['视觉变化不能挡住关键信息', '在两个时段执行同一操作，对比决策和可读性。'],
  'precision-timing': ['容错太窄会让新手受挫', '在同一位置提前、正好、延后操作，对比反馈和得分。'],
  'level-progression': ['重复成本过高会阻碍尝试', '分别失败和过关，比较可进入的下一关与重试路径。'],
  'score-rank': ['避免单一分数压过其他目标', '高分、低分依次结算，核对评级和最高分。'],
  quests: ['不要强迫玩家离开主玩法', '完成并交付一次，重复进入时不能重复领奖。'],
  'branching-choices': ['分支过多会加大续写成本', '从同一选择点走两条路，核对后果和返回后的状态。'],
  'economy-loop': ['避免没有本金就无法继续的死局', '分别积攒和投资，核对下一轮产出和余额下限。'],
  companion: ['辅助能力不应代替玩家决策', '同一目标让伙伴靠近再离开，检查辅助范围与奖励。'],
  hazards: ['机关需要可读的安全时段', '同一路线提前和延后通过，观察提示与实际碰撞。'],
  'impact-feel': ['长顿帧会吞掉连续输入', '连续命中再落空，只有命中时加强反馈，下一次输入仍有效。'],
  'hints-undo': ['答案给得太快会减少思考', '走错一步再撤销，检查棋面和资源，第一次提示只给方向。']
};
function describe(id) {
  const pattern = patternById(id);
  if (pattern) return pattern;
  const gene = geneById(id);
  if (!gene) return null;
  const example = examples.get(id);
  const [tradeoff, check] = example ? [example.tradeoff, example.check] : tests[id];
  return {
    id,
    name: gene.name,
    action: example?.action || gene.prompt,
    tradeoff,
    check,
    source: example?.source ?? (gene.from === 'common' ? '通用设计经验' : 'Wing 内置玩法'),
    reference: example?.reference
  };
}

const goals = {
  '操作手感': [
    'drift-release',
    'jump-grace',
    'narrow-escape',
    'landing-wave',
    'perfect-parry',
    'precision-timing',
    'impact-feel',
    'graze',
    'ricochet-chain'
  ],
  '节奏反馈': [
    'telegraphs',
    'three-acts',
    'combo-fever',
    'boss-finale',
    'hazards',
    'hints-undo',
    'partial-verdict',
    'stress-preview'
  ],
  '策略取舍': [
    'merge-buffer',
    'district-focus',
    'lane-delay',
    'zone-relay',
    'pick-of-three',
    'upgrade-shop',
    'economy-loop',
    'vision-lure',
    'branching-choices',
    'orbit-synergy'
  ]
};
function goalOf(id) {
  return id.startsWith('pattern-')
    ? '我的提炼'
    : Object.entries(goals).find(([, ids]) => ids.includes(id))?.[0] || '长期目标';
}

// Resolve the task and its comparison together. A trial must test the same decision the agent was asked to implement.
function forProject(card, context) {
  if (card.id === 'combo-fever' && context.turnBoard)
    return {
      ...card,
      variant: 'turnBoard',
      action: '只数同一回合里玩家主动完成的连续交换。达到门槛后强化下一次可选行动，自动连消不重复计数。',
      tradeoff: '让玩家可以停下思考。换错只中断连击，不扣除已经拿到的资源。',
      check: '比较一次交换带来的自动连消和两次主动交换。中间暂停思考，核对预览和实际结算，再试一次中断。'
    };
  if (card.id === 'narrow-escape' && context.chargeDash)
    return {
      ...card,
      variant: 'chargeDash',
      action:
        '按现有闪避充能或冷却结算。临近命中时成功闪开，缩短部分回充时间，每次闪避最多奖励一次。单人局可用短暂慢放反馈，尊重减少动态设置。',
      tradeoff: '空闪和提前闪避维持原有消耗。不得改动生命值、无敌窗口或引入新资源。',
      check: '从相同充能开始，分别空闪、提前闪避和临撞闪避。比较剩余回充时间，核对生命值与重复判定。'
    };
  if (card.id === 'day-weather' && context.mergeMarket)
    return {
      ...card,
      variant: 'mergeMarket',
      action: '让局内时段改变一项合成或交单取舍，用已有资源显示两种收益。经营操作可以推进时段。',
      tradeoff: '保留首单引导和原有收益。避免让玩家等时钟，天气不能挡住格位、订单或操作。',
      check: '在不同时段完成同一笔合成或交单，比较两次收支。试试不等时段切换能否继续经营。'
    };
  return card;
}

const followUps = {
  unclear: '上次试玩没感到差异。先核对触发路径，让玩家在第一局能看见选择的后果，不要直接提高奖励。',
  problem: '上次试玩遇到故障。先复现并修复，核对原有操作和重开。不能确认正常时保留原样。'
};

function suggestion(card, reason, retry) {
  const prompt = [
    '在试做副本里只改变一条规则「' + card.name + '」。',
    '先定位已有的操作与结算点。沿用当前角色、操作、镜头、术语和素材，把示例中的对象换成本作已有对象。若条件缺失或已有同等玩法，说明原因并保持原样。',
    card.action,
    ...(retry ? [retry] : []),
    '留意' + card.tradeoff,
    '保留原有目标、存档、已锁定参数以及其他玩法。不要导入外部作品的代码或素材。',
    '说明首局里能触发变化的最短路线和一组不触发的操作。新增表现优先复用已有绘制，不提高帧预算。',
    '说明修改位置与可观察的变化。请用这组操作对照原版，未实际试玩请明确标注。' + card.check
  ].join('\n');
  return { ...card, goal: goalOf(card.id), reason, prompt };
}
function entry({ id, name }, reason) {
  return { id, name, reason };
}
const bounded = n => Math.max(-3, Math.min(3, Number(n) || 0));

// Each approved question must still describe the decision that was tested. Older trials
// saved the sentence itself. Accept an exact match, but always emit the built-in wording.
function trialCardFor(record) {
  const card = describe(record.id);
  if (!card) return null;
  const adapted = forProject(card, { turnBoard: true, chargeDash: true, mergeMarket: true });
  if (record.variant === undefined && record.check !== undefined)
    return [card, adapted].find(item => item.check === record.check);
  const variant = record.variant ?? 'base';
  if (variant === 'base') return card;
  return variant === adapted.variant ? adapted : null;
}
const lessonId = ({ id, variant = 'base' }) => (variant === 'base' ? id : id + ':' + variant);

// Newest vote first. Repeated comparisons by the same source never provide independent evidence.
export function playtestLessons(book, genre) {
  if (!genre || genre === 'unknown') return [];
  const counts = new Map();
  for (const vote of Array.isArray(book?.comparisons) ? book.comparisons : []) {
    if (vote?.genre !== genre || typeof vote.owner !== 'string' || !vote.owner.trim() || typeof vote.keep !== 'boolean')
      continue;
    const card = trialCardFor({ id: vote.id, variant: vote.variant });
    if (!card?.check) continue;
    const key = lessonId(card);
    const tally = counts.get(key) ?? { card, votes: new Map() };
    if (!tally.votes.has(vote.owner)) tally.votes.set(vote.owner, vote.keep);
    counts.set(key, tally);
  }
  return [...counts].flatMap(([id, { card, votes }]) => {
    if (votes.size < 2 || [...votes.values()].includes(false)) return [];
    return [
      {
        id,
        name: card.name,
        check: card.check,
        count: votes.size,
        enabled: book?.enabledChecks?.[genre]?.includes(id) === true
      }
    ];
  });
}

export function lessonBrief(book, genre) {
  const checks = playtestLessons(book, genre)
    .filter(item => item.enabled)
    .slice(0, 2);
  return checks.length
    ? 'Optional creator-approved checks only when this game already has the action. Never add the action for a check.\n' +
        checks.map(item => '- ' + item.check).join('\n')
    : '';
}

export function buildGeneLab(input) {
  const { project, sourceFiles = [], tasteProfile = {}, notebook = {} } = input;
  const files = playableFiles(sourceFiles);
  const { kinds, kind, gates, present: seen, anchors, meters, context } = evidenceFor(project, files);
  const genre = kinds[0] || 'unknown';
  const scope = geneScope(project);
  const notes = notebook.projects?.[scope] || {};
  const preferences = notebook.affinity?.[genre] || {};
  const picked = readGeneChoice(project.genes).map(choice => choice.id);
  const hiddenIds = new Set([
    ...(project.dismissedGenes || []).filter(id => !notes.restored?.includes(id)),
    ...(notes.hidden || [])
  ]);
  const hidden = [],
    blocked = [],
    present = [],
    ranked = [];
  const { cards: detected, triggers } = patternEvidence(files);
  const learned = (notebook.learned || []).map(patternById).filter(Boolean);
  const discoveries = [...detected.values()].filter(d => !learned.some(l => d.id === l.id)).slice(0, 6);
  const digest = signature(input);
  const record = notes.trial;
  const trialCard = record && trialCardFor(record);
  const trial = trialCard
    ? {
        id: record.id,
        name: trialCard.name,
        check: trialCard.check,
        sourceId: record.sourceId,
        sourceScope: record.sourceScope,
        state: record.digest !== digest ? 'stale' : record.state
      }
    : null;

  function consider(item, score, reason) {
    const weight = bounded(preferences[lessonId(item)]);
    const latest = notes.lastVariant;
    const retry = latest?.id === item.id && latest.digest === digest ? followUps[latest.state] : undefined;
    ranked.push({
      score: score + weight * 3,
      card: suggestion(
        item,
        reason + (weight > 0 ? ' 同类作品里你保留过这个方向。' : weight < 0 ? ' 你曾在同类作品中放弃过这个方向。' : ''),
        retry
      )
    });
  }
  for (const gene of GENES) {
    const { id } = gene,
      index = picked.indexOf(id),
      gate = gates[id];
    const fits = kinds.some(k => gene.fits.includes(k));
    if (hiddenIds.has(id)) {
      hidden.push(entry(gene, '仅在这款游戏隐藏'));
      continue;
    }
    if (seen[id] || (trial?.id === id && trial.state === 'kept')) {
      present.push(entry(gene, seen[id] ? '源码里有相近实现，先试玩核对。' : '你在此版本确认保留。'));
      continue;
    }
    if (trial?.id === id && trial.state === 'pending') continue;
    // A distinctive operation can bridge genres. Broad families like upgrades still need a matching loop.
    const bridge = gate?.[0] && anchors.has(id);
    if (!fits && index < 0 && !bridge) continue;
    if ((gate && !gate[0]) || (!fits && !bridge)) {
      blocked.push(entry(gene, gate && !gate[0] ? gate[2] : '和当前玩法类型不符，暂不推荐。'));
      continue;
    }
    const score = index >= 0 ? 22 - index : examples.has(id) ? 17 : gate ? 12 : 7;
    consider(forProject(describe(id), context), score, gate ? gate[1] + '。' : kind + '方向。' + gene.why);
  }
  for (const card of learned) {
    if (hiddenIds.has(card.id)) {
      hidden.push(entry(card, '仅在这款游戏隐藏'));
      continue;
    }
    if (detected.has(card.id)) {
      present.push(entry(card, '本作已出现这个操作和结果的组合。'));
      continue;
    }
    if (!triggers.has(card.trigger)) {
      blocked.push(entry(card, '尚未找到相应的操作触发点。'));
      continue;
    }
    if (!meters.has(patternEffect(card.id))) {
      blocked.push(entry(card, '已有触发点，但尚未找到能承接这项奖励的状态。'));
      continue;
    }
    if (card.id !== trial?.id) consider(card, 19, card.reason);
  }
  const pool = ranked.sort((a, b) => b.score - a.score).map(r => r.card);
  const suggestions = pool.slice(0, 5);
  const alternatives = pool.slice(5);
  const comparisonCard = notes.lastVariant && describe(notes.lastVariant.id);
  const comparison = comparisonCard
    ? {
        projectId: notes.lastVariant.projectId,
        scope: notes.lastVariant.scope,
        name: comparisonCard.name,
        state: notes.lastVariant.state,
        sourceChanged: notes.lastVariant.digest !== digest
      }
    : null;
  const lessons = playtestLessons(notebook, genre);
  const version = hash([
    lessons,
    scope,
    digest,
    project.controls,
    genre,
    preferences,
    notes,
    notebook.learned,
    hidden,
    pool,
    discoveries
  ]);
  return {
    version,
    scope,
    digest,
    comparison,
    lessons,
    sourceId: project.id,
    genre,
    quiet: tasteProfile.proactivityMode === 'quiet',
    focus: kind + ' · ' + (suggestions.length ? '一次试一种变化' : '暂时没有足够线索'),
    suggestions,
    alternatives,
    present,
    blocked,
    hidden,
    discoveries,
    learned: learned.map(card => entry(card, card.reason)),
    trial
  };
}

export function trialMadeEdit(out, before, after) {
  return Boolean(!out.unchanged && !out.assistantMessage?.meta?.offline && before && after && before !== after);
}

export class GeneConflict extends Error {
  constructor() {
    super('工程或玩法建议已变化，请刷新后再试。');
  }
}

export function offeredGene(lab, id, version) {
  const idea = lab && [...lab.suggestions, ...lab.alternatives].find(item => item.id === id);
  if (!idea || lab.version !== version) throw new GeneConflict();
  return idea;
}

// Only store fixed vocabulary and revision hashes. Never copy source, prompts or private paths to another game.
export function startGeneTrial(notebook, lab, id, after) {
  const proposal = offeredGene(lab, id, lab.version);
  const scope = geneScope(after.project);
  const trial = {
    id,
    sourceId: lab.sourceId,
    sourceScope: lab.scope,
    genre: lab.genre,
    variant: proposal.variant ?? 'base',
    digest: signature(after),
    state: 'pending'
  };
  const lastVariant = { id, projectId: after.project.id, scope, digest: lab.digest, state: 'pending' };
  return {
    ...notebook,
    projects: {
      ...notebook.projects,
      [scope]: { trial },
      [lab.scope]: { ...notebook.projects?.[lab.scope], lastVariant }
    }
  };
}
export function applyGeneFeedback(notebook, lab, action, id, version, compared = false) {
  if (!lab || lab.version !== version) throw new GeneConflict();
  const book = structuredClone(notebook);
  const notes = ((book.projects ??= {})[lab.scope] ??= {});
  const inList = list => list.some(item => item.id === id);
  const add = list => [...new Set([...(list || []), id])];
  const remove = list => (list || []).filter(item => item !== id);
  if (['use-check', 'drop-check'].includes(action) && inList(lab.lessons)) {
    const checks = (book.enabledChecks ??= {});
    checks[lab.genre] = action === 'use-check' ? add(checks[lab.genre]) : remove(checks[lab.genre]);
  } else if (action === 'hide' && inList([...lab.suggestions, ...lab.alternatives])) {
    notes.hidden = add(notes.hidden);
    notes.restored = remove(notes.restored);
  } else if (action === 'restore' && inList(lab.hidden)) {
    notes.hidden = remove(notes.hidden);
    notes.restored = add(notes.restored);
  } else if (action === 'learn' && inList(lab.discoveries)) {
    book.learned = add(book.learned);
  } else if (action === 'forget' && inList(lab.learned)) {
    book.learned = remove(book.learned);
    book.comparisons = (book.comparisons || []).filter(vote => vote.id !== id);
    for (const genre of Object.keys(book.enabledChecks || {}))
      book.enabledChecks[genre] = book.enabledChecks[genre].filter(key => key !== id && !key.startsWith(id + ':'));
    for (const scores of Object.values(book.affinity || {}))
      for (const key of Object.keys(scores)) if (key === id || key.startsWith(id + ':')) delete scores[key];
    for (const local of Object.values(book.projects)) {
      if (local.hidden) local.hidden = remove(local.hidden);
      if (local.restored) local.restored = remove(local.restored);
    }
  } else if (
    ['keep', 'reject', 'tie', 'unclear', 'problem'].includes(action) &&
    lab.trial?.id === id &&
    lab.trial.state === 'pending' &&
    notes.trial?.state === 'pending'
  ) {
    // This is the creator’s explicit comparison, never a guess based on play time or a successful build.
    const keep = action === 'keep';
    if ((keep || action === 'reject') && compared !== true) throw new GeneConflict();
    notes.trial.state = keep ? 'kept' : action === 'reject' ? 'rejected' : action;
    const recent = book.projects[notes.trial.sourceScope]?.lastVariant;
    if (recent?.scope === lab.scope) recent.state = notes.trial.state;
    // Exposure problems and failed builds are not votes against the mechanic.
    if (!keep && action !== 'reject') return book;
    const { sourceScope: owner, genre } = notes.trial;
    const card = trialCardFor(notes.trial);
    if (!card) throw new GeneConflict();
    const key = lessonId(card),
      variant = card.variant ?? 'base';
    let delta = keep ? 1 : -1;
    if (owner && genre && genre !== 'unknown') {
      const prior = Array.isArray(book.comparisons) ? book.comparisons : [];
      const same = vote =>
        vote?.owner === owner && vote.genre === genre && vote.id === id && (vote.variant ?? 'base') === variant;
      const previous = prior.find(same);
      if (previous) delta -= previous.keep ? 1 : -1;
      book.comparisons = [{ id, variant, owner, genre, keep }, ...prior.filter(vote => !same(vote))].slice(0, 128);
      if (!keep && book.enabledChecks?.[genre])
        book.enabledChecks[genre] = book.enabledChecks[genre].filter(value => value !== key);
    }
    const weights = ((book.affinity ??= {})[genre] ??= {});
    weights[key] = bounded((weights[key] || 0) + delta);
  } else throw new GeneConflict();
  return book;
}
