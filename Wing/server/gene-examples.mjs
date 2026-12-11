// SPDX-License-Identifier: Apache-2.0
// The links identify the observed rules. Each playtest compares choices in the creator's own game.
const sourceRoot = 'https://github.com/cnedwin/PortedGamesEgret/blob/c278063ab478378f4cd9bcfd83439e41910195ec/';

export const GENE_EXAMPLES = [
  {
    id: 'drift-release',
    name: '漂移松手加速',
    fits: ['driving', 'sports'],
    about: 'Show charge while drifting and boost on release unless the player loses too much speed.',
    action: '过弯按住漂移，看蓄力条决定现在松手加速，还是再攒一档。',
    tradeoff: '拖太久可能失速丢掉加速，不适合点选移动。',
    check: '同速进同一弯，首档和升档后各松手一次，比出弯速度和路线。',
    source: '《锦绣飞车》',
    reference: `${sourceRoot}Rally/src/sim.mjs#L675-L716`
  },
  {
    id: 'district-focus',
    name: '街区专长切换',
    fits: ['management', 'strategy', 'idle'],
    about: 'Let players refocus a district to boost matching buildings only, keeping every building in place.',
    action: '给街区换专长，缺货就增产，积压就提高销售上限。',
    tradeoff: '转向销售就失去生产加成，供需没有瓶颈时不适用。',
    check: '同区保留农田和集市，切换两种专长，对比产量和销售上限。',
    source: '《桃溪县令》',
    reference: `${sourceRoot}PeachCreek/src/sim/world.mjs#L254-L297`
  },
  {
    id: 'merge-buffer',
    name: '合桶腾位',
    fits: ['puzzle', 'collecting', 'management'],
    about:
      'Send a front bucket to collect exposed sand of its color or merge like buckets to free slots without losing capacity.',
    action: '点队首的桶送上传送带，选盘底颜色收沙，或凑同色合桶腾位。',
    tradeoff: '等合桶会占位，传送带可能堵死，不适合无限库存。',
    check: '同一盘先选露出的颜色，再重开凑同色，比较收沙量和空位。',
    source: '《沙画江山》',
    reference: `${sourceRoot}SandScroll/src/sim/unpaint.mjs#L160-L224`
  },
  {
    id: 'lane-delay',
    name: '限时关闸',
    fits: ['tower-defence', 'strategy', 'management'],
    about: 'Briefly close a gate to queue one route while others flow, then let it cool down before reuse.',
    action: '关闸让船排队，岸上行人照常走，可先拦头船或等船队靠近。',
    tradeoff: '关早了，后队会趁冷却通过，不适合没有间隔的匀速车流。',
    check: '重玩同一波，分别早关和晚关，比排队船数，再试能否连关。',
    source: '《漕河守闸》',
    reference: `${sourceRoot}CanalWatch/src/sim/world.mjs#L307-L344`
  },
  {
    id: 'stress-preview',
    name: '试载找弱点',
    fits: ['physics-puzzle', 'puzzle'],
    about:
      'Run a load test that colors stressed members and breaks overloaded ones so players can reinforce within budget.',
    action: '点试通看桥上哪段变色，决定补支撑还是省下材料。',
    tradeoff: '加固花预算，省料可能断梁，不适合无法返工的关卡。',
    check: '用同一车队试桥，加斜撑后再试，比较断梁位置和成本。',
    source: '《鲁班造桥》',
    reference: `${sourceRoot}LubanBridge/src/sim/truss.mjs#L178-L202`
  },
  {
    id: 'partial-verdict',
    name: '整页核验',
    fits: ['deduction', 'puzzle'],
    about: 'Check a complete page of collected clues and signal a near miss without revealing which entries are wrong.',
    action: '提交整页，若只提示接近全对，就选换词重试或回查线索。',
    tradeoff: '定位错处要多次推敲，不适合需要逐题纠错的练习。',
    check: '故意填反两个同类词，核验应只报接近，换回再验应盖印。',
    source: '《洗冤笔录》',
    reference: `${sourceRoot}InquestScrolls/src/sim/rules.mjs#L71-L110`
  },
  {
    id: 'jump-grace',
    name: '起跳容错',
    fits: ['platformer', 'action'],
    about:
      'Vary jump height by hold time, with brief grace after stepping off a ledge and input buffering just before landing.',
    action: '轻点低跳或长按高跳，刚踏空或快落地时按跳也能接上。',
    tradeoff: '容错太宽会削弱节拍要求，不适合固定轨迹的节奏跳跃。',
    check: '同一平台短按、长按比高度，再试刚踏空起跳和落地前预按。',
    source: '《灯影·闹天宫》',
    reference: `${sourceRoot}LanternShadows/src/rules/hero.mjs#L105-L189`
  },
  {
    id: 'narrow-escape',
    name: '极限闪避',
    fits: ['action', 'timing', 'shooter'],
    about: 'Refund part of the actual dodge cost once per narrowly avoided hit without changing health.',
    action: '提前闪避求稳，或在快撞上时闪开，获得短暂慢放。只返还已有闪避消耗的一部分，每次最多一次。',
    tradeoff: '沿用原有消耗，不改生命值。减少动态时保留操作反馈，实时多人局不使用全场慢放。',
    check: '从相同状态开始，比较空闪、提前闪避与临撞闪避，检查资源和慢放是否重复触发。',
    source: '《风雪山神庙》',
    reference: `${sourceRoot}SnowTemple/src/rules/game.mjs#L609-L619`
  },
  {
    id: 'landing-wave',
    name: '落地冲击波',
    fits: ['platformer', 'action', 'physics-puzzle'],
    about:
      'Slow movement while charging a jump and match the landing ripple to the actual impact radius set by fall height.',
    action: '松手起跳后下砸，落差越大冲击越远，可快跳或蓄满再跳。',
    tradeoff: '蓄力时移动变慢，不适合需要持续高速走位的关卡。',
    check: '同一处短跳和蓄满各下砸一次，比波纹边界和实际触及的目标。',
    source: '《果冻熊猫》',
    reference: `${sourceRoot}jelly-pandas/src/sim.mjs#L1324-L1408`
  },
  {
    id: 'zone-relay',
    name: '分区接力',
    fits: ['exploration', 'action', 'shooter', 'rpg'],
    about:
      'Hold to start a staged task and show that leaving pauses the main objective but resets only the current relay.',
    action: '长按启动任务，留在区内推进，到中继点后可等同步或先撤。',
    tradeoff: '中途离开要重做这段同步，没有路线选择时容易变成干等。',
    check: '主区和中继点各做一半离开再返回，主区应续接，中继应重来。',
    source: '《断流行动》',
    reference: `${sourceRoot}FPS/src/sim.mjs#L953-L981`
  },
  {
    id: 'pick-of-three',
    name: '升级三选一',
    fits: ['survivors', 'shooter', 'action', 'tower-defence', 'cards', 'breakout'],
    about:
      'Pause play for each queued level and let players pick one of up to three distinct upgrades below their caps.',
    action: '升级时场面暂停，点选一项立即生效，补眼前短板或强化长处。',
    tradeoff: '每轮只能选一项，升级频繁或选项雷同时容易打断节奏。',
    check: '对比单次和连续升级，确认逐次选、同轮不重样、恢复后不误触。',
    source: '《镇邪司》',
    reference: `${sourceRoot}NightWardens/src/sim/world.mjs#L175-L211`
  }
];
