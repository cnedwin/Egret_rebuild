// SPDX-License-Identifier: Apache-2.0
/**
 * Wing's gameplay genes: mechanics that deepen a game, each tied to the kinds of game it suits. They come from the
 * offline genres of `gameplay-dna-library.mjs` (perfect parry, graze, ricochet chains, rhythm fever, the vision-cone
 * lure, orbiting weapons, three acts with a boss and a pick of three) and from what games of each kind commonly have.
 *
 * A gene is never put into a game unasked. The AI that writes a game picks the genes that fit it and explains why. The
 * workbench checks the live project and ranks suggestions using the creator's choices in similar games.
 */

import { GENE_EXAMPLES } from './gene-examples.mjs';

/** Kinds of game, with the words a description uses for them. */
export const GENRES = [
  {
    id: 'action',
    name: '动作战斗',
    words: ['战斗', '砍', '格斗', '动作', '打怪', '剑', 'boss', 'fight', 'combat', 'action', 'slash']
  },
  {
    id: 'shooter',
    name: '射击弹幕',
    words: ['射击', '弹幕', '战机', '飞机', '子弹', '枪', 'shooter', 'shoot', 'bullet']
  },
  {
    id: 'survivors',
    name: '幸存者割草',
    words: ['幸存者', '割草', '自动攻击', '肉鸽', '尸潮', 'survivor', 'horde', 'roguelite']
  },
  {
    id: 'platformer',
    name: '横版平台',
    words: ['跳跃', '平台', '横版', '跑酷', '闯关', 'platformer', 'jump', 'side-scroll', 'runner']
  },
  {
    id: 'puzzle',
    name: '益智解谜',
    words: [
      '解谜',
      '益智',
      '消除',
      '拼图',
      '推箱子',
      '三消',
      'puzzle',
      'match-3',
      'match-three',
      'match three',
      'sokoban'
    ]
  },
  {
    id: 'physics-puzzle',
    name: '物理解谜',
    words: ['物理', '弹射', '抛', '绳', '堆叠', '平衡', 'physics', 'ragdoll', 'catapult']
  },
  {
    id: 'rhythm',
    name: '节奏音乐',
    words: ['节奏', '节拍', '鼓点', 'rhythm', 'beat'],
    names: ['音游', '节奏游戏', 'music game', 'rhythm game']
  },
  {
    id: 'timing',
    name: '反应时机',
    words: ['接住', '落下', '反应', '时机', '预判', '打铁', '切水果', 'catch', 'timing', 'reaction']
  },
  {
    id: 'stealth',
    name: '潜行',
    words: ['潜行', '偷', '躲避', '警戒', '视野', '探照灯', '逃脱', 'stealth', 'sneak', 'heist']
  },
  {
    id: 'driving',
    name: '驾驶竞速',
    words: ['驾驶', '开车', '开船', '行船', '漂移', '车手', '赛道', '圈速', 'driving', 'drift', 'boat', 'lap'],
    names: ['赛车', '卡丁车', '竞速', 'racing', 'kart']
  },
  {
    id: 'collecting',
    name: '收集采集',
    words: ['收集', '图鉴', '钓鱼', '捕鱼', '捞', '采集', '捕虫', 'collect', 'fishing', 'gather']
  },
  {
    // A merge game of a night market, whose stalls 升级 and whose players had 每日任务, had been read as an RPG first
    // and started from the world map of `adventure`: a description that says 经营 is of a game about running one.
    id: 'management',
    name: '经营模拟',
    words: ['餐厅', '开店', '农场', '种田', '模拟', 'management', 'farm', 'shop'],
    names: ['经营', '大亨', 'tycoon']
  },
  {
    id: 'tower-defence',
    name: '塔防',
    words: ['炮塔', '守城', '建造位', '一波', 'turret'],
    names: ['塔防', 'tower defense', 'tower defence']
  },
  {
    id: 'strategy',
    name: '策略战棋',
    words: ['策略', '回合', '兵', '城池', '三国', '国家', 'strategy', 'tactics', 'turn-based'],
    names: ['战棋', '大战略', '即时战略', 'strategy game']
  },
  {
    id: 'cards',
    name: '卡牌',
    words: ['卡组', '出牌', '手牌', '牌', 'deck', 'card'],
    names: ['卡牌', '集换式', 'deckbuilder']
  },
  {
    id: 'tabletop',
    name: '棋牌桌游',
    words: ['牌友', '牌桌', '对局', '庄家', '骰子', '棋子', '棋盘', '桌游', 'dice', 'board game', 'tabletop'],
    names: [
      '麻将',
      '象棋',
      '围棋',
      '五子棋',
      '跳棋',
      '军棋',
      '斗地主',
      '扑克',
      '德州',
      '桥牌',
      'mahjong',
      'chess',
      'poker'
    ]
  },
  {
    id: 'deduction',
    name: '推理断案',
    words: ['线索', '证据', '证物', '嫌疑', '口供', '卷宗', '案情', '验尸', 'clue', 'evidence', 'suspect', 'verdict'],
    names: ['推理', '侦探', '刑侦', '破案', '断案', '探案', 'detective', 'deduction', 'mystery', 'whodunit']
  },
  { id: 'rpg', name: '角色扮演', words: ['角色扮演', 'rpg', '冒险', '任务', '升级', '装备', 'quest', 'adventure'] },
  {
    id: 'story',
    name: '叙事',
    words: ['剧情', '故事', '对话', '选择', '视觉小说', '恋爱', 'story', 'narrative', 'visual novel']
  },
  {
    // A campus romance had been read as a story and an RPG, and started from a world map with battles.
    id: 'romance',
    name: '恋爱养成',
    words: ['好感', '告白', '心意', '约会', '学姐', '学长', '攻略', '送礼', '礼物', 'affection', 'confess'],
    names: ['恋爱', '乙女', 'galgame', 'dating sim', 'otome']
  },
  { id: 'sports', name: '体育', words: ['足球', '篮球', '高尔夫', '台球', '乒乓', '网球', 'sports', 'golf', 'soccer'] },
  {
    id: 'breakout',
    name: '弹球打砖',
    words: ['弹球', '打砖块', '砖块', '反弹', '折射', 'breakout', 'pinball', 'ricochet']
  },
  { id: 'idle', name: '放置挂机', words: ['放置', '挂机', '点击', '自动收益', 'idle', 'clicker', 'incremental'] },
  {
    id: 'exploration',
    name: '3D 探索',
    words: ['3d', '三维', '第三人称', '开放世界', '探索', '山谷', 'explore', 'open world']
  }
];

const ALL = GENRES.map(genre => genre.id);

/**
 * The genes: `fits` the kinds of game it suits, `from` the offline genre of the DNA library it comes from, `about` what
 * it is for the AI that picks it, `why` why it deepens a game and `prompt` the change it asks for.
 */
const coreGenes = [
  {
    id: 'perfect-parry',
    name: '完美弹反',
    badge: '🛡️',
    fits: ['action', 'shooter', 'rhythm', 'timing'],
    from: 'counter-pulse',
    about: 'A narrow window to reflect an attack, rewarded far above a plain block: a skill ceiling.',
    why: '给熟练玩家一个看得见的上限：时机越准，收益越高。',
    prompt:
      '加入完美弹反：攻击命中前很短的窗口内按键可以把攻击反弹回去，窗口外只能格挡；弹反成功给出明显的视听反馈和更高奖励。'
  },
  {
    id: 'graze',
    name: '擦弹回能',
    badge: '✨',
    fits: ['shooter', 'survivors'],
    from: 'counter-pulse',
    about: 'Passing close to danger without being hit charges a meter: risk turns into power.',
    why: '让玩家主动靠近危险，把躲避变成进攻的资源。',
    prompt: '加入擦弹回能：子弹或危险贴身擦过而未命中时积累能量，能量满后可以释放一次强力技能，并有清楚的提示。'
  },
  {
    id: 'three-acts',
    name: '三幕递进',
    badge: '📈',
    fits: ['action', 'shooter', 'survivors', 'platformer', 'tower-defence', 'rhythm', 'breakout'],
    from: 'all offline genres',
    about: 'An opening that teaches in seconds, a middle that mixes threats, and a climax: pacing over one run.',
    why: '一局有起伏：上手、加压、高潮，而不是同样的内容重复到结束。',
    prompt:
      '把一局分成三幕：第一幕几秒内教会核心操作，第二幕混合新威胁并提前预警，第三幕是高潮；每幕之间有清楚的过场提示。'
  },
  {
    id: 'boss-finale',
    name: '首领决战',
    badge: '👑',
    fits: ['action', 'shooter', 'survivors', 'platformer', 'rpg', 'exploration'],
    from: 'counter-pulse, world3d-arena',
    about: 'A named boss with several attack patterns, readable warnings and a window to punish.',
    why: '给一局一个记得住的结尾，检验玩家学会的一切。',
    prompt: '加入首领战：有名字和血条的首领，至少两种带预警的攻击方式，以及一个可以反击的破绽窗口；击败后有胜利演出。'
  },
  {
    id: 'pick-of-three',
    name: '三选一构筑',
    badge: '🎴',
    fits: ['survivors', 'shooter', 'action', 'tower-defence', 'cards', 'breakout'],
    from: 'counter-pulse, survivor-swarm',
    about: 'At level-ups, a choice of three upgrades so each run builds differently.',
    why: '每局走不同的成长路线，提高重玩价值。',
    prompt:
      '在升级或阶段之间弹出三选一强化（wing.juice.draftCards），三张卡效果明显不同、可以叠加出流派，选择期间游戏暂停。'
  },
  {
    id: 'combo-fever',
    name: '连击狂热',
    badge: '🔥',
    fits: ['rhythm', 'timing', 'action', 'puzzle', 'breakout'],
    from: 'telegraph-catcher',
    about: 'Unbroken successes build a combo that, past a threshold, enters a fever state with a bonus.',
    why: '奖励稳定发挥，让连续成功越来越爽。',
    prompt: '加入连击与狂热：连续成功累积连击数，达到阈值进入短暂的狂热状态（加分、画面和音乐变化），失误清零。'
  },
  {
    id: 'ricochet-chain',
    name: '反弹连锁',
    badge: '🎱',
    fits: ['breakout', 'physics-puzzle', 'sports'],
    from: 'ricochet-prism',
    about: 'Shots that bounce off walls and chain through targets, rewarding planned angles.',
    why: '让角度和路线成为技巧，一次漂亮的反弹能连锁清场。',
    prompt: '加入反弹连锁：投射物可以在墙面反弹，连续命中多个目标时奖励递增，并显示预测轨迹的前一段。'
  },
  {
    id: 'telegraphs',
    name: '危险预兆',
    badge: '⚠️',
    fits: ['action', 'shooter', 'survivors', 'stealth', 'exploration', 'timing'],
    from: 'telegraph-catcher, world3d-arena',
    about: 'Every danger shows where and when it will strike a moment before: fair, readable challenge.',
    why: '失败时玩家知道原因，挑战变得公平、可学习。',
    prompt: '给每种危险加上预兆：攻击落下前先显示范围和倒计时（地面圈、射线或闪烁），让玩家有时间反应。'
  },
  {
    id: 'vision-lure',
    name: '视野诱敌',
    badge: '👁️',
    fits: ['stealth'],
    from: 'stealth-sonar',
    about: 'Guards see in cones; noise or decoys pull them away from the path.',
    why: '潜行从躲藏变成主动设计路线和诱导。',
    prompt: '加入视野与诱饵：守卫有可见的视野扇形，玩家可以制造声响或放置诱饵把守卫引开，被发现前有警觉阶段。'
  },
  {
    id: 'orbit-synergy',
    name: '环绕武器协同',
    badge: '🌀',
    fits: ['survivors', 'shooter'],
    from: 'survivor-swarm',
    about: 'Orbiting weapons and the main weapon strengthen each other as both level up.',
    why: '让升级选择之间产生组合，形成流派。',
    prompt: '加入环绕武器：围绕主角旋转的武器，可以通过升级增加数量和范围，并和主武器形成联动加成。'
  },
  {
    id: 'collection-book',
    name: '图鉴收集',
    badge: '📖',
    fits: ['collecting', 'rpg', 'management', 'cards', 'idle', 'driving', 'deduction', 'romance'],
    from: 'common',
    about: 'A book of everything there is to find, with silhouettes for what is still missing.',
    why: '给玩家一个长期目标：还有什么没找到。',
    prompt: '加入图鉴：列出所有可收集的种类，未获得的显示剪影和获取提示，集齐一组有奖励，存档保存进度。'
  },
  {
    id: 'rarity-tiers',
    name: '稀有度分级',
    badge: '💎',
    fits: ['collecting', 'cards', 'rpg', 'idle'],
    from: 'common',
    about: 'Finds come in tiers, rarer ones shown and celebrated differently.',
    why: '让每一次获得都有期待，稀有的那一刻值得庆祝。',
    prompt: '加入稀有度：可获得的东西分为普通、优良、稀有、传说等级，等级越高出现越少、外观和获得演出越华丽。'
  },
  {
    id: 'achievements',
    name: '成就',
    badge: '🏅',
    fits: ALL.filter(id => id !== 'story'),
    from: 'common',
    about: 'Named goals beyond winning that point at the ways the game can be played.',
    why: '引导玩家尝试不同玩法，并记录下他们做到的事。',
    prompt: '加入成就：5 到 8 个有名字的成就，指向游戏不同的玩法和挑战，达成时弹出提示并存档。'
  },
  {
    id: 'upgrade-shop',
    name: '成长与升级',
    badge: '🛠️',
    fits: ['collecting', 'management', 'survivors', 'tower-defence', 'driving', 'idle', 'platformer', 'rpg'],
    from: 'common',
    about: 'Earnings between runs buy lasting upgrades: progress the player keeps.',
    why: '每一局都在为下一局积累，失败也有收获。',
    prompt: '加入升级：一局结束后用获得的资源购买永久升级（如速度、容量、范围），升级效果在下一局立刻能感受到。'
  },
  {
    id: 'day-weather',
    name: '昼夜与天气',
    badge: '🌦️',
    fits: ['collecting', 'management', 'exploration', 'rpg', 'driving'],
    from: 'common',
    about: 'Time of day and weather change what appears and how the world plays.',
    why: '让同一个世界有变化，不同时段有不同的收获和挑战。',
    prompt: '加入昼夜和天气：时间推移改变光线和氛围，不同时段或天气出现不同的内容，并影响玩法（如视野、速度）。'
  },
  {
    id: 'precision-timing',
    name: '精准时机',
    badge: '🎯',
    fits: ['timing', 'collecting', 'sports', 'driving', 'rhythm', 'physics-puzzle'],
    from: 'telegraph-catcher',
    about: 'A visible sweet spot in a charge or a swing, with a bigger reward for hitting it.',
    why: '把简单的一次操作变成可以练习的技巧。',
    prompt: '加入精准时机：蓄力或出手有一个可见的最佳区间，命中区间效果更好并有专门的反馈，错过也能成功但收益较低。'
  },
  {
    id: 'level-progression',
    name: '关卡与解锁',
    badge: '🗺️',
    fits: ['platformer', 'puzzle', 'physics-puzzle', 'breakout', 'sports', 'driving', 'tower-defence'],
    from: 'common',
    about: 'A sequence of crafted levels, each adding one idea, unlocked one after another.',
    why: '一步步引入新元素，难度曲线清楚，玩家有前进感。',
    prompt: '加入关卡：至少 3 个手工设计的关卡，每关引入一个新元素，关卡数据放在数据表中，通关后解锁下一关。'
  },
  {
    id: 'score-rank',
    name: '评级与最佳纪录',
    badge: '🏆',
    fits: ['rhythm', 'timing', 'breakout', 'driving', 'sports', 'shooter', 'platformer', 'tabletop'],
    from: 'all offline genres',
    about: 'A rank at the end of a run and a saved best: a reason to try again.',
    why: '给重玩一个明确的理由：打破自己的纪录。',
    prompt: '一局结束时按表现给出评级（如 S、A、B），并保存和显示最佳纪录，刷新纪录时有庆祝演出。'
  },
  {
    id: 'quests',
    name: '委托任务',
    badge: '📜',
    fits: ['rpg', 'management', 'collecting', 'story', 'exploration'],
    from: 'common',
    about: 'Characters ask for things with a reward: small goals that give the world purpose.',
    why: '让世界里的人物给玩家目标，探索有方向。',
    prompt: '加入委托：世界中的角色提出具体请求（收集、送达、击败），完成后获得奖励和对话，同时有任务列表显示进度。'
  },
  {
    id: 'branching-choices',
    name: '分支选择',
    badge: '🔀',
    fits: ['story', 'rpg', 'strategy', 'deduction', 'romance'],
    from: 'common',
    about: 'Choices that change what happens next and are remembered.',
    why: '玩家的决定有后果，故事因人而异。',
    prompt: '加入分支选择：关键节点给出 2 到 3 个选项，选择会改变后续的情节或资源，并在之后被提起。'
  },
  {
    id: 'economy-loop',
    name: '资源循环',
    badge: '💰',
    fits: ['management', 'strategy', 'tower-defence', 'idle'],
    from: 'common',
    about: 'Resources earned, spent and invested in a loop with trade-offs.',
    why: '每一次花费都是取舍，决策有分量。',
    prompt: '加入资源循环：资源的产出、消耗和投资形成闭环，投资能提高产出但需要先承担风险或等待，界面清楚显示收支。'
  },
  {
    id: 'companion',
    name: '伙伴',
    badge: '🐾',
    fits: ['rpg', 'collecting', 'exploration', 'action'],
    from: 'common',
    about: 'A companion that follows, helps and grows with the player.',
    why: '给玩家情感陪伴和额外的玩法变化。',
    prompt: '加入伙伴：一个跟随主角的伙伴，会自动帮忙（拾取、提示或攻击），并可以随进度成长。'
  },
  {
    id: 'hazards',
    name: '环境机关',
    badge: '⚙️',
    fits: ['platformer', 'stealth', 'exploration', 'driving', 'physics-puzzle'],
    from: 'common',
    about: 'Moving platforms, traps and switches that make the space itself the challenge.',
    why: '让场景本身成为挑战，而不只是敌人。',
    prompt: '加入环境机关：移动平台、陷阱和开关等机关，有规律可循，组合出需要观察和时机的挑战。'
  },
  {
    id: 'impact-feel',
    name: '打击手感',
    badge: '💥',
    fits: ['action', 'shooter', 'survivors', 'breakout', 'sports', 'platformer'],
    from: 'all offline genres',
    about: 'Hit-stop, shake, squash, flashes and rising pitch at the moments that matter.',
    why: '关键时刻的视听反馈让操作有分量。',
    prompt:
      '为关键时刻加入打击手感：命中时短暂顿帧和震屏、受击闪白、得分飘字、连续命中时音高递升；不要在不重要的地方滥用。'
  },
  {
    id: 'hints-undo',
    name: '提示与撤销',
    badge: '💡',
    fits: ['puzzle', 'physics-puzzle', 'cards', 'strategy', 'tabletop', 'deduction'],
    from: 'common',
    about: 'An undo and a hint so a puzzle stays a puzzle, not a trap.',
    why: '卡住时有出路，玩家愿意继续思考。',
    prompt: '加入撤销和提示：可以撤销上一步，卡住一段时间后可以请求提示（先给方向，再给具体一步）。'
  }
];

// One stable ID per mechanic, including the original upgrade choice.
export const GENES = [
  ...coreGenes,
  ...GENE_EXAMPLES.filter(example => !coreGenes.some(g => g.id === example.id)).map(example => ({
    ...example,
    badge: '🎮',
    from: example.source,
    why: example.action,
    prompt: example.action + ' ' + example.check
  }))
];

const GENE_BY_ID = new Map(GENES.map(gene => [gene.id, gene]));

/** A gene by its id; undefined for one Wing does not know. */
export function geneById(id) {
  return GENE_BY_ID.get(String(id));
}

/** The words that name a kind of game, the longest first, for a pattern; a single character is part of too many words. */
const KIND_WORDS = [...new Set(GENRES.flatMap(genre => [...genre.words, ...(genre.names || [])]))]
  .filter(word => word.length > 1)
  .sort((a, b) => b.length - a.length)
  .map(word => word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');

/**
 * The kinds of game a description rules out, as in「不要塔防」and「没有战斗和剧情」: only the kinds the「不要」is of, with
 * nothing between but what it is said with. What follows them is what the game is, as in「不要剧情 割草」and「不是塔防是
 * 割草」: it had gone with them, as far as the next stop, and the game was begun from an empty skeleton.
 */
const RULED_OUT = new RegExp(
  '(?:(?<!有)没有|(?<![要需])不(?:想|需)?要|不想|不用|不做|(?<!是)不是|无需|避免|拒绝|(?<![特分区个级类])别)' +
    `(?:\\s|再|太多?|任何|那种|什么|要|有|像|做成?|变成|弄成?|搞成?|玩)*(?:${KIND_WORDS})(?:(?:和|与|或者?|跟|以?及|、)(?:${KIND_WORDS}))*` +
    `|\\b(?:no|not|without|never|avoid)\\s+(?:(?:an?|any|like)\\s+)*(?:${KIND_WORDS})`,
  'g'
);

/**
 * The kinds of game a description names, the most named first. Each word of a kind counts as often as the
 * description says it (a single character once), and a word that names the kind outright (`麻将`, `塔防`, `推理`) as
 * ten. A mahjong game whose players 重防守 and 看准时机 was once taken for timing and tower defence, each word counting
 * once, and a detective game was taken for no kind at all. What it rules out (`RULED_OUT`) names none.
 */
export function classifyGenres(text) {
  const said = String(text || '')
    .toLowerCase()
    .replace(RULED_OUT, ' ');
  // One character, as 牌 or 兵, is part of too many words to count each time: it counts once.
  const times = word => Math.min(said.split(word.toLowerCase()).length - 1, word.length > 1 ? Infinity : 1);
  return GENRES.map(genre => ({
    id: genre.id,
    hits:
      genre.words.reduce((sum, word) => sum + times(word), 0) +
      10 * (genre.names || []).filter(word => times(word) > 0).length
  }))
    .filter(found => found.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .map(found => found.id);
}

/**
 * The genes an AI picked for a game, as Wing keeps them: known ids only, each once, at most five, each with its reason
 * in one line.
 */
export function readGeneChoice(list) {
  const kept = [];
  for (const entry of Array.isArray(list) ? list : []) {
    const id = typeof entry === 'string' ? entry : entry?.id;
    if (!geneById(id) || kept.some(gene => gene.id === id)) continue;
    const why =
      typeof entry === 'object'
        ? String(entry.why ?? '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 120)
        : '';
    kept.push({ id, why });
    if (kept.length === 5) break;
  }
  return kept;
}

/**
 * The genes to offer for a game, best first. What the writing AI picked comes first, then genes of the game's kinds.
 * A gene adopted in this game, or dismissed by the creator, is left out; the creator's votes move a gene up or down.
 */
export function rankGenes({ picked = [], genres = [], adopted = [], votes = {}, dismissed = [] } = {}) {
  const left = new Set([...adopted, ...dismissed]);
  const scored = new Map();
  const add = (id, score, why = '') => {
    const gene = geneById(id);
    if (!gene || left.has(id)) return;
    const vote = Number(votes[id]) || 0;
    if (vote <= -2) return;
    const current = scored.get(id);
    const total = score + vote * 2;
    if (!current || current.score < total) scored.set(id, { gene, score: total, why: why || current?.why || gene.why });
  };
  readGeneChoice(picked).forEach((choice, index) => add(choice.id, 20 - index, choice.why));
  genres.forEach((genre, rank) => {
    for (const gene of GENES) if (gene.fits.includes(genre)) add(gene.id, 8 - rank);
  });
  return [...scored.values()].sort((a, b) => b.score - a.score);
}

/** The genes as an AI reads them in its workspace, to pick those that fit the game it writes. */
export function geneCatalogMarkdown() {
  const names = new Map(GENRES.map(genre => [genre.id, genre.name]));
  return `# Wing's gameplay genes

Mechanics that deepen a game. Do NOT build one into the game unless the creator's description, the recipe of its kind or
the skeleton has it, or its main action feels wrong without it (\`jump-grace\` where the jump is the game).
Skip mechanics already in the game or missing an input or rule they depend on. Pick up to 4 that fit this game best and list them in \`wing.game.json\` as \`"genes": [{ "id": "...", "why": "一句中文：为什么适合这款游戏" }]\`.
The workbench offers them to the creator, who decides which to add.

| id | gene | fits | what it is |
| --- | --- | --- | --- |
${GENES.map(gene => `| \`${gene.id}\` | ${gene.name} | ${gene.fits.map(id => names.get(id) || id).join('、')} | ${gene.about} |`).join('\n')}

## Kinds of game

The id of a game's kind, for \`kind\` in \`plan.json\` and \`genre\` in \`wing.game.json\`: ${GENRES.map(genre => `\`${genre.id}\` ${genre.name}`).join(', ')}.
`;
}

/** The id of the kind of game `value` is of, where it is one's id or name; what else it says as it stands. */
export function genreId(value) {
  const said = String(value ?? '').trim();
  return GENRES.find(genre => genre.id === said || genre.name === said)?.id ?? said;
}
