// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { tokenizer } from 'acorn';
import { rewardField } from './gene-discovery.mjs';
import { GENRES, classifyGenres } from './gameplay-genes.mjs';

// An author's explicit classification takes precedence over isolated words in lore or asset names.
const types = new Map(GENRES.map(g => [g.id, g.name]));
const aliases = new Map([
  ['action-3d', ['action']],
  ['match-cards', ['cards', 'puzzle']],
  ['side-scroller', ['platformer', 'action']]
]);
export function gameKinds(project) {
  const genre = project.gameGenre;
  return aliases.get(genre) ?? (types.has(genre) ? [genre] : classifyGenres(project.brief || '').slice(0, 2));
}

export function playableFiles(files) {
  const modules = files.filter(
    f =>
      /^src\/.*\.(?:ts|js|mjs)$/i.test(f.path) &&
      !/(?:\.d\.ts$|\/(?:autoplay|autopilot|vendor|fixtures|generated|__tests__)|\.(?:test|spec)\.)/i.test(f.path)
  );
  const entry = files.filter(f => f.path === 'game.mjs');
  return entry.length && !modules.some(m => m.path === 'src/main.ts') ? entry : modules;
}

// Keep only a digest of executable tokens and the vocabulary needed by these rules. Ignore dialogue, comments
// and assets in the fit test. Unrecognized syntax may invalidate a trial, but never provides positive evidence.
const cache = new Map();
function inspect(content, executable = false) {
  const raw = createHash('sha256').update(content).digest('hex');
  if (cache.has(raw)) return cache.get(raw);
  if (!executable && content.length > 512 * 1024) return { digest: raw, words: '' };
  const meters = new Set();
  let previous = '';
  const ids = new Set(),
    h = createHash('sha256');
  try {
    for (const token of tokenizer(content, { ecmaVersion: 'latest', sourceType: 'module' })) {
      h.update(content.slice(token.start, token.end)).update('\0');
      if (token.type.label === 'name' && token.value.length < 72) {
        if (ids.size < 5000) ids.add(token.value.toLowerCase());
        if (previous === '.' || previous === '?.' || previous === 'let' || previous === 'var') {
          const meter = rewardField(token.value);
          if (meter) meters.add(meter);
        }
      }
      previous = token.type.label;
    }
  } catch {
    return { digest: executable ? null : raw, words: '' };
  }
  const result = { meters, digest: h.digest('hex'), words: [...ids].join(' ') };
  if (cache.size >= 256) cache.delete(cache.keys().next().value);
  cache.set(raw, result);
  return result;
}
export function gameplayDigest({ sourceFiles = [], code }) {
  // A trial must change the executable bundle, not a comment, a type declaration or a disconnected module.
  if (typeof code === 'string') return inspect(code, true).digest;
  return createHash('sha256')
    .update(
      JSON.stringify(
        playableFiles(sourceFiles)
          .map(f => [f.path, inspect(f.content).digest])
          .sort(([a], [b]) => a.localeCompare(b))
      )
    )
    .digest('hex');
}

export function evidenceFor(project, files) {
  const controls = String(project.controls ?? '').replace(
    /(?:不支持|不能|没有|无需|禁用|no |without )[^。，、,.\n]*/gi,
    ''
  );
  const meters = new Set();
  const modules = files.map(f => {
    const parsed = inspect(f.content);
    for (const meter of parsed.meters ?? []) meters.add(meter);
    return parsed.words;
  });
  const has = pattern => modules.some(words => pattern.test(words));
  const both = (a, b) => modules.some(words => a.test(words) && b.test(words));
  const dodge =
    /闪避|闪步|羽闪|闪身|翻滚|冲刺|dash|dodge/i.test(controls) || has(/\b(dodge|dash|roll)(age|dir|time|x|z|key)\b/);
  const jump = /跳跃|跳|jump/i.test(controls) || has(/jumpbuffer|coyote|jumpheld|jumpspeed/);
  const enemy = has(/\b(enemy|foe|enemies|boss|monster|opponent|projectile|bullet)s?\b/);
  const combat = enemy && has(/damage|enemyhp|hurt|hitstop|bosshp|attack|combat/);
  const drift = /漂移|drift/i.test(controls) || has(/\b(driftheld|enddrift|driftpress|driftrelease|driftsteer)\b/);
  const merge = /合成|合并|merge/i.test(controls) || has(/\bmerge(?:items|tiles|cells)?\b/);
  const zone = has(/\b(zones|checkpoint|waypoint|beacon|zoneid|capturezone)\b/);
  const kinds = gameKinds(project);
  const kind = types.get(kinds[0]) || '当前游戏';
  // A genre can shortlist a rule. An input, state transition or resource has to make the rule possible.
  // Bind the example to the game's own economy. A daily login flag alone does not advance a round.
  const chargeDash = has(/\b(?:dash|dodge)(?:charges?|rechargeat|rechargeticks|cooldown)\b/);
  const turnBoard =
    project.gameGenre === 'match-cards' ||
    (has(/\b(turns?|endturn|swapsleft)\b/) && has(/\b(?:swap|swaptiles|matchtiles)\b/));
  const inRoundClock = has(
    /\b(?:streetms|elapsedms|roundtime|timeofday|daytime|dayphase|daycycle|weather|weatherid|season|dawn|dusk|sunset)\b/
  );
  const mergeMarket =
    merge &&
    kinds.includes('management') &&
    has(/\b(?:orders?|deliver|sales?|sell|revenue|production|stock|inventory)\b/);
  const context = { chargeDash, turnBoard, mergeMarket };
  const gates = {
    'drift-release': [drift, '已有可持续的漂移操作', '需要玩家能决定何时松开漂移'],
    'merge-buffer': [
      merge && has(/slot|board|storage|cells|capacity|shelf|grid/),
      '已有合成和有限格位',
      '需要合成操作和有限格位'
    ],
    'district-focus': [
      has(/\b(produce|production|craft|restock|producer|inventory|stock)\b/) &&
        has(/\b(sales?|sell|orders?|sellrate|revenue)\b/) &&
        has(/\b(districts?|shops?|stalls?|zones?)\b/),
      '已有分区经营和产销',
      '需要分区、生产和销售三者联动'
    ],
    'lane-delay': [
      has(/\b(lanes?|pathindex|waypoints?|trafficqueue)\b/) && has(/wave|spawn|traffic/),
      '有沿路推进的队列',
      '需要沿路线推进的队列或波次'
    ],
    'stress-preview': [
      has(/\b(beam|beams|struts?|supportnode|truss)\b/) &&
        has(/\b(loadtest|testload|stress|simulatebridge|stressratio|loadratio)\b/),
      '已有承重结构与模拟',
      '需要可以测试承重的结构'
    ],
    'partial-verdict': [
      has(/clue|evidence|deduction/) && has(/answers|blanks|slots|verdict/),
      '有多处可核对的线索',
      '需要一组能共同提交的推断'
    ],
    'jump-grace': [jump, '已有可控制的跳跃', '需要玩家控制起跳'],
    'narrow-escape': [dodge && combat, '有主动闪避和来袭判定', '需要主动闪避与来袭判定'],
    'landing-wave': [
      jump && combat && has(/landed|landing|grounded|onground|falling/),
      '有落地和战斗判定',
      '需要可控跳跃、落地和战斗判定'
    ],
    'zone-relay': [
      zone &&
        has(/\b(player|hero|actor|move)\b/) &&
        has(/\b(captureprogress|objectivezone|interactzone|missionzone|holdprogress|relaypoint|capturepoint)s?\b/),
      '已有区域目标和角色移动',
      '需要能移动进入的分区目标'
    ],
    'perfect-parry': [
      combat &&
        (/格挡|防守|招架|盾|防御|parry|guard|block/i.test(controls) || has(/\b(parry|guardheld|blockattack)\b/)),
      '已有主动防守与命中判定',
      '缺少主动防守或敌方攻击判定'
    ],
    graze: [has(/bullet|missile|projectile/) && enemy, '已有飞行物和敌人', '需要有可躲开的飞行物'],
    'boss-finale': [combat, '已有敌人和伤害判定', '需要已有交战循环'],
    'pick-of-three': [
      has(
        /\b(?:levelup|onlevelup|upgrade|reward|rewards|roundend|wavecleared|roundindex|levelindex|addxp|gainxp|nextwave|waveindex|waveid|xp)\b/
      ) || /升级|选牌/.test(controls),
      '已有升级或回合节点',
      '需要明确的回合或升级节点'
    ],
    telegraphs: [enemy || has(/hazard|attack|warning/), '已有可以预告的威胁', '需要可预告的威胁或攻击'],
    'impact-feel': [combat || has(/impact|collide|collision/), '已有命中或碰撞判定', '需要可辨认的命中或碰撞'],
    'orbit-synergy': [combat && has(/weapon|bullet|fire/), '已有武器和敌人', '需要武器与攻击目标'],
    'ricochet-chain': [has(/bounce|rebound|reflect/), '已有反弹判定', '需要已存在的反弹事件'],
    'upgrade-shop': [has(/coins?|gold|money|currency|wallet|cash/), '有可支配的局内资源', '需要可花费的资源'],
    'score-rank': [has(/score|points/), '已有计分', '需要可比较的分数'],
    'combo-fever': [has(/hit|score|streak|combo/), '有连续操作的计分或命中事件', '需要计分或连续命中'],
    'day-weather': [
      inRoundClock || (!kinds.includes('management') && has(/dayindex|daycount|\bday\b/)),
      '有局内时段或环境变化',
      '需要能在游戏中改变决策的时段，单有签到日期还不够'
    ]
  };
  const present = {
    'drift-release': both(/drift/, /boost|nitro/) && has(/drifttier|driftcharge|charge|boosts|boosttime/),
    'jump-grace': has(/coyote/) && has(/jumpbuffer/),
    'narrow-escape':
      dodge &&
      (has(/perfectdodge|nearmiss|justdodge/) ||
        (chargeDash &&
          both(
            /\b(?:resolve\w*dodge|perfectdash|tryperfectdash)\b/,
            /\b(?:advancedashrecharge|refunddash|dashrefund)\b/
          ))),
    'merge-buffer': has(/mergequeue|mergebuffer|reservebucket/),
    'district-focus': has(/specialization|districtfocus/),
    'lane-delay': has(/gatecooldown|closegate|gatedelay/),
    'partial-verdict': has(/partialverdict|nearcorrect/),
    'stress-preview': has(/stresspreview|loadpreview/),
    'landing-wave': has(/landingwave|landingshock|slamradius/),
    'zone-relay': has(/zonerelay|relayprogress/),
    'perfect-parry': has(/perfectparry|freshparry|parrystun|parrywindow/),
    graze: has(/grazescore|grazed|grazecount/),
    'three-acts': has(/actindex|actnumber|threeacts/),
    'boss-finale': has(/bosshp|bossintent|bossfight|bossphase/),
    'pick-of-three':
      has(
        /opendraft|draftpick|pickart|draftinput|rewardchoices|rewardoptions|formchoices|offeredforms|draftoffers|pickreward|upgradechoices/
      ) ||
      (both(/\boffers\b/, /\brewards\b/) && has(/pick|choice/)),
    'combo-fever':
      (has(/fever|combotime/) && has(/combo/)) ||
      both(/\bfrenzy(?:ready|bonus|active)\b/, /\b(?:swapcombo|combo|combocount|streak)\b/),
    'ricochet-chain': has(/bouncecount|ricochet|bouncecombo/),
    telegraphs: has(
      /telegraph|foeintent|bossintent|begintell|telltimer|warningtime|tellwidth|pulsetell|bosstell|drawforecast/
    ),
    'vision-lure': has(/lure|decoy/) && has(/vision/),
    'orbit-synergy': has(/orbitweapon|orbitals/),
    'collection-book': has(/albumtiles|collectionbook|codexentries|unlockedcollection/),
    'rarity-tiers': has(/rarity/) && has(/rare|epic|legendary/),
    achievements: has(/achievements|achievementid|awardbadge/),
    'upgrade-shop': has(/shopbuy|shopoffer|upgradecost|buyupgrade|purchaseupgrade|purchaseunlock/),
    'day-weather': has(/weather|rainintensity/) && has(/day|season|weatherid/),
    'precision-timing': has(/perfectwindow|timinggrade|drifttier/),
    'level-progression': has(/unlockstage|unlockedlevels|levelselect|chapterselect|stageselect/),
    'score-rank': has(/highscore|bestscore/) && has(/rank|scoregrade/),
    quests: has(/questid|questlog|missionid/),
    'branching-choices': has(/endingid|choicebranch/),
    'economy-loop': has(/upgradecost|buyupgrade|invest/) && has(/money|gold|coin/),
    companion: has(/companion|petfollow/),
    hazards: has(/hazards|traps|movingplatform/),
    'impact-feel': has(/hitstop/) && has(/shake|flash|impact/),
    'hints-undo': has(/\bundo\b|canundo/) && has(/hint/)
  };
  // Broad nouns such as beam and drift also describe effects. Crossing genres requires a named action.
  const anchors = new Set();
  if (/漂移|drift/i.test(controls) || has(/\b(enddrift|driftheld|driftrelease)\b/)) anchors.add('drift-release');
  if (/合成|合并|merge/i.test(controls)) anchors.add('merge-buffer');
  if (/跳|jump/i.test(controls)) {
    anchors.add('jump-grace');
    anchors.add('landing-wave');
  }
  if (/羽闪|闪步|闪避|闪身|翻滚|dodge/i.test(controls)) anchors.add('narrow-escape');
  if (/交卷|提交答案|核对线索|submit answers/i.test(controls)) anchors.add('partial-verdict');
  return { kinds, kind, gates, present, anchors, meters, context };
}
