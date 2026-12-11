// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { parse } from 'acorn';
import { transform } from 'sucrase';

// Only these pairs can cross the project boundary. Neither names nor text from a
// project participate in the construction of a reusable card.
const triggers = {
  drift: [
    '漂移收尾',
    '在有效漂移后松开按键',
    'driftEnd endDrift finishDrift driftEnded driftRelease releaseDrift driftReleased',
    ['boost', 'energy']
  ],
  dodge: [
    '闪避',
    '完成一次闪避',
    'dodge dodged perfectDodge dodgeSuccess dodgeSucceeded dodgePress evade evaded dodgeRoll',
    ['energy', 'boost', 'combo']
  ],
  parry: ['招架', '成功招架一次攻击', 'parry parried perfectParry parrySuccess', ['energy', 'combo']],
  card: ['出牌', '成功打出一张牌', 'playCard castCard cardPlayed cardPlay cardCast', ['combo', 'energy']],
  clear: [
    '消除',
    '完成一轮消除',
    'clearTiles clearMatches resolveMatches resolveCascade matchCleared tilesCleared cascade',
    ['energy', 'combo', 'resource']
  ],
  order: [
    '交单',
    '交付一份有效订单',
    'deliverOrder fulfillOrder completeOrder finishOrder orderComplete orderCompleted orderDelivered orderFulfilled',
    ['resource', 'xp', 'energy']
  ],
  pickup: [
    '拾取',
    '拾取一个有效掉落物',
    'collect pickup pickUpItem itemPickedUp collectItem',
    ['resource', 'xp', 'energy']
  ],
  kill: [
    '击败敌人',
    '击败一个敌人',
    'enemyKilled enemyDefeated killEnemy defeatEnemy killed',
    ['resource', 'xp', 'energy', 'combo']
  ],
  wave: ['清场', '清完一波敌人', 'settleWave clearWave waveCleared waveCompleted completeWave', ['resource', 'energy']],
  goal: ['达标', '达到本局目标分数', 'targetReached goalReached', ['resource', 'xp']]
};
const effects = {
  energy: [
    '回能',
    '为角色补充少量能量，能量条同步上涨',
    '回能过快会让消耗失去意义，设置单次上限',
    '能量增加且未超过上限'
  ],
  boost: [
    '加速',
    '让角色短暂加速，并显示加速剩余时间',
    '连续触发可能让加速常驻，限制持续时间',
    '速度提高，结束后恢复原速'
  ],
  combo: ['连击', '让连击数增加一档，并刷新连击提示', '重复结算会虚增连击，每次只计一档', '连击数恰好增加一档'],
  resource: [
    '资源回流',
    '将少量资源计入可用余额，并显示增量',
    '回流太多会削弱取舍，限制单次收益',
    '余额增量与本次奖励一致'
  ],
  xp: ['经验积累', '为角色增加经验，并更新成长进度', '成长过快会跳过学习过程，控制每次增量', '经验增量和进度显示一致']
};
const handlers = new Map();
const combinations = new Map();
for (const [trigger, [, , aliases, allowed]] of Object.entries(triggers)) {
  for (const alias of aliases.toLowerCase().split(' ')) {
    handlers.set(alias, trigger);
    handlers.set('on' + alias, trigger);
  }
  for (const effect of allowed) combinations.set('pattern-' + trigger + '-' + effect, { trigger, effect });
}

export function patternById(id) {
  const pair = combinations.get(id);
  if (!pair) return null;
  const { trigger, effect } = pair;
  const [event, move] = triggers[trigger];
  const [reward, change, tradeoff, expected] = effects[effect];
  const action = `玩家${move}后，${change}。`;
  const check = `从相同初始状态开始，先不触发，确认没有额外收益。再${move}，确认${expected}。`;
  return {
    id,
    trigger,
    name: event + '·' + reward,
    action,
    tradeoff,
    check,
    reason: `把${event}和${reward}联系起来，让玩家看到这次操作的收益。`,
    prompt: `只在现有${event}结算点实现这一项。${action}${tradeoff}。不改动其他系统。验收时${check}`,
    source: '本地玩法提炼'
  };
}

function field(node) {
  if (node?.type === 'Identifier') return node.name;
  if (node?.type === 'MemberExpression' && !node.computed) return node.property.name;
  return '';
}

// Match a write back to exactly the same slot, including the receiver and array index.
function slot(node, depth = 0) {
  if (depth > 12) return '';
  if (node?.type === 'Literal' && Number.isSafeInteger(node.value)) return String(node.value);
  if (node?.type === 'Identifier') return node.name;
  if (node?.type === 'ThisExpression') return 'this';
  if (node?.type !== 'MemberExpression') return '';
  const parent = slot(node.object, depth + 1);
  const key = node.computed ? slot(node.property, depth + 1) : field(node);
  return parent && key ? parent + (node.computed ? '[' + key + ']' : '.' + key) : '';
}

function resultOf(target) {
  return rewardField(field(target.computed ? target.object : target));
}

export function patternEffect(id) {
  return combinations.get(id)?.effect;
}

// Share one state vocabulary between observed rewards and the destination fit check.
export function rewardField(name) {
  if (/^(?:energy|stamina|mana|qi|charge|nitro|powerMeter|rage)$/i.test(name)) return 'energy';
  if (/^(?:boost|driftBoost|speedBoost|turbo)(?:S|Time|Timer|Seconds|Duration|Frames|Left)?$/i.test(name))
    return 'boost';
  if (/^(?:combo|comboCount|comboStep|streak|chainCount)$/i.test(name)) return 'combo';
  if (/^(?:gold|coins?|cash|money|currency|resources?|earnings|sand|feeBalance|credits)$/i.test(name))
    return 'resource';
  if (/^(?:xp|exp|experience)$/i.test(name)) return 'xp';
  return null;
}

// Accept a finite vocabulary of reward quantities. A cost, an arbitrary delta,
// a reset, a read or a different actor's balance is not evidence of a gain.
function reward(node) {
  if (node?.type === 'Literal') return typeof node.value === 'number' && Number.isFinite(node.value) && node.value > 0;
  if (node?.type === 'CallExpression') {
    return field(node.callee) === 'formValue' && node.arguments[1]?.value === 'refund';
  }
  return /^(?:gain|gained|credited|value|bounty|gold|coins|reward|bonus|refund|xp|energy|energyGain|energyReward|comboGain|chargeGain)$/i.test(
    field(node)
  );
}

function increase(write, target, effect, locals) {
  function positive(node) {
    const value = node.type === 'Identifier' && locals.get(node.name);
    return value && ['Literal', 'UnaryExpression'].includes(value.type) ? reward(value) : reward(node);
  }
  if (write.operator === '++') return true;
  const rhs = write.right;
  if (write.operator === '+=') return positive(rhs);
  if (write.operator !== '=') return false;
  const self = slot(target);
  function adds(node) {
    return (
      node?.type === 'BinaryExpression' && node.operator === '+' && slot(node.left) === self && positive(node.right)
    );
  }
  if (adds(rhs)) return true;
  if (rhs.type === 'CallExpression' && slot(rhs.callee) === 'Math.min' && rhs.arguments.length === 2) {
    const cap = node =>
      slot(node) !== self && (node.type === 'Literal' ? reward(node) : /^(?:max\w+|\w+Cap|cap)$/i.test(field(node)));
    const [a, b] = rhs.arguments;
    return (cap(a) && adds(b)) || (cap(b) && adds(a));
  }
  if (effect !== 'boost' || slot(rhs) === self) return false;
  if (rhs.type === 'CallExpression' && slot(rhs.callee) === 'Math.max' && rhs.arguments.length === 2) {
    const [current, amount] = rhs.arguments;
    return slot(current) === self && positive(amount);
  }
  return rhs.type === 'Literal'
    ? reward(rhs) || rhs.value === true
    : /^(?:durationS?|boostDuration|boostTime)$/i.test(field(rhs));
}

const cleared = /^(?:cleared|matches|clearedTiles|matchedTiles|clearedCells)$/i;
function clearCount(node) {
  return (
    (field(node) === 'length' && cleared.test(field(node.object))) ||
    /^(?:clearCount|clearedCount|matchCount)$/i.test(field(node))
  );
}
// Only explicit event dispatch can use a literal tag. Never scan string contents for code.
function eventTag(node, tag) {
  if (
    typeof tag?.value === 'string' &&
    /^(?:type|kind)$/.test(field(node)) &&
    /^(?:event|action|e|evt)$/.test(field(node.object))
  ) {
    return handlers.get(tag.value.toLowerCase());
  }
  return null;
}
function signal(node) {
  if (!node) return null;
  if (clearCount(node)) return 'clear';
  if (node.type === 'BinaryExpression') {
    const { left, right, operator } = node;
    if (
      clearCount(left) &&
      Number.isSafeInteger(right.value) &&
      ((operator === '>' && right.value >= 0) || (operator === '>=' && right.value >= 1))
    )
      return 'clear';
    if (
      operator === '>=' &&
      field(left) === 'score' &&
      /^(?:target|targetScore|goalScore)$/.test(field(right)) &&
      slot(left.object) === slot(right.object)
    )
      return 'goal';
    if (operator !== '===' && operator !== '==') return null;
    if (right.value === true) return signal(left);
    return eventTag(left, right);
  }
  return handlers.get(field(node).toLowerCase());
}

const nonGame =
  /(?:autoplay|autopilot|playtest|replay|fixture|simulateTest|isTesting|isTestMode|(?:^|\.)(?:test|mock|preview|render|draw|debug|hud|ui|stats|metrics|log))/i;

function condition(node, { trigger, locals }) {
  if (node.type === 'LogicalExpression' && node.operator !== '&&') return null;
  const terms = [];
  function split(term) {
    if (term.type === 'LogicalExpression' && term.operator === '&&') {
      split(term.left);
      split(term.right);
    } else terms.push(term);
  }
  split(node);
  // False means even nested conditions are ineligible. Null just removes the enclosing trigger.
  const asserted = new Set(terms.map(term => slot(term)).filter(Boolean));
  for (const term of terms) {
    const value = (term.type === 'Identifier' && locals.get(term.name)) || term;
    if ((value.type === 'Literal' && !value.value) || nonGame.test(slot(term.left ?? term))) return false;
    if (term.operator === '!' && asserted.has(slot(term.argument))) return false;
    if (term.right?.value === false && asserted.has(slot(term.left))) return false;
    if (/(?:failed|missed|cancelled|canceled|denied)/i.test(field(term))) return false;
  }
  // A held drift is not a release. The previous and current inputs must disagree.
  const held = terms.some(t => /^(?:driftHeld|wasDrifting|wasDriftHeld)$/.test(field(t)));
  if (held && terms.some(t => t.operator === '!' && /^(?:held|drift|drifting|driftHeld)$/.test(field(t.argument))))
    return 'drift';
  const events = new Set(terms.map(signal).filter(Boolean));
  if (events.size) return events.size === 1 ? [...events][0] : null;
  if (terms.some(t => t.operator === '!' || t.right?.value === false)) return null;
  return trigger;
}

function counterEvent(write) {
  if (write.operator !== '++' || !slot(write.argument?.object)) return null;
  const name = field(write.argument);
  if (name === 'perfectParries') return 'parry';
  if (/^(?:deliveredOrders|ordersCompleted|completedOrders)$/.test(name)) return 'order';
  return null;
}

// Some games count a settled event alongside its reward. Look only at adjacent
// writes to one owner. A call, branch or function boundary ends the sequence.
function settlement(body, index) {
  const write = body[index].expression;
  const target = write?.left ?? write?.argument;
  const owner = slot(target?.object);
  if (!owner || !resultOf(target)) return null;
  for (const direction of [-1, 1]) {
    for (let distance = 1; distance <= 4; distance++) {
      const other = body[index + direction * distance]?.expression;
      if (other?.type !== 'UpdateExpression' && other?.type !== 'AssignmentExpression') break;
      const counter = other.left ?? other.argument;
      if (slot(counter.object) !== owner) break;
      const counted = counterEvent(other);
      if (counted) return counted;
      if (
        other.operator === '+=' &&
        field(counter) === 'xpCollected' &&
        field(target) === 'xp' &&
        slot(write.right) &&
        slot(other.right) === slot(write.right)
      )
        return 'pickup';
    }
  }
  return null;
}

// Observe direct statements only. Never evaluate a module or follow imports or
// calls. Each handler and branch receives its own trigger and local bindings.
function inspect(tree) {
  const points = new Set();
  const evidence = new Map();

  function record(write, context) {
    const target = write.left ?? write.argument;
    const key = slot(target);
    if (!key || nonGame.test(key)) return;
    if (write.operator === '=' && slot(write.right) === key) return;
    if ((write.operator === '+=' || write.operator === '-=') && write.right.value === 0) return;
    const counted = counterEvent(write);
    if (counted) points.add(counted);
    const bare = target.type === 'Identifier';
    if (bare && context.locals.has(key)) return;
    const effect = resultOf(target);
    const trigger = context.trigger;
    if (!trigger || (bare && !effect)) return;
    points.add(trigger);
    if (!effect || !increase(write, target, effect, context.locals)) return;
    const id = 'pattern-' + trigger + '-' + effect;
    if (combinations.has(id) && !evidence.has(id)) evidence.set(id, write.loc.start.line);
  }

  function handler(fn, name) {
    if (nonGame.test(name)) return;
    const trigger = handlers.get(name.toLowerCase());
    const locals = new Map(fn.params.map(param => [field(param), null]));
    visit(fn.body, { trigger, locals });
  }

  function initializer(value, name) {
    if (!value || nonGame.test(name)) return;
    if (value.type === 'ArrowFunctionExpression' || value.type === 'FunctionExpression') handler(value, name);
    if (value.type === 'ObjectExpression') {
      for (const prop of value.properties) {
        if (prop.type === 'Property' && !prop.computed) initializer(prop.value, field(prop.key));
      }
    }
  }

  function statements(body, parent) {
    let locals = parent.locals;
    for (const stmt of body) {
      if (stmt.type === 'VariableDeclaration') {
        if (locals === parent.locals) locals = new Map(parent.locals);
        for (const item of stmt.declarations) locals.set(field(item.id), item.init);
      }
    }
    for (const [index, stmt] of body.entries()) {
      const trigger = parent.trigger || (stmt.type === 'ExpressionStatement' ? settlement(body, index) : null);
      visit(stmt, { trigger, locals });
      if (['ReturnStatement', 'ThrowStatement', 'BreakStatement', 'ContinueStatement'].includes(stmt.type)) break;
    }
  }

  function visit(node, context) {
    if (!node) return;
    switch (node.type) {
      case 'ExportNamedDeclaration':
      case 'ExportDefaultDeclaration':
        visit(node.declaration, context);
        break;
      case 'FunctionDeclaration':
        handler(node, field(node.id));
        break;
      case 'ClassDeclaration':
        if (nonGame.test(field(node.id))) break;
        for (const item of node.body.body)
          if (item.type === 'MethodDefinition' && !item.computed) handler(item.value, field(item.key));
        break;
      case 'VariableDeclaration':
        for (const item of node.declarations) initializer(item.init, field(item.id));
        break;
      case 'ReturnStatement':
        initializer(node.argument, '');
        break;
      case 'BlockStatement':
        statements(node.body, context);
        break;
      case 'IfStatement':
      case 'WhileStatement': {
        const trigger = condition(node.test, context);
        if (trigger !== false) visit(node.consequent ?? node.body, { trigger, locals: context.locals });
        if (node.alternate) visit(node.alternate, { trigger: null, locals: context.locals });
        break;
      }
      case 'AwaitExpression':
        visit(node.argument, context);
        break;
      case 'SwitchStatement': {
        // Never attribute a shared fallthrough arm to a single event.
        let fallthrough = false;
        for (const arm of node.cases) {
          const trigger = eventTag(node.discriminant, arm.test);
          if (trigger && !fallthrough) statements(arm.consequent, { trigger, locals: context.locals });
          fallthrough = !['BreakStatement', 'ReturnStatement', 'ThrowStatement', 'ContinueStatement'].includes(
            arm.consequent.at(-1)?.type
          );
        }
        break;
      }
      case 'CallExpression':
        if (
          context.trigger === 'card' &&
          /^(?:pop|shift|splice)$/.test(field(node.callee)) &&
          field(node.callee.object) === 'hand' &&
          !nonGame.test(slot(node.callee))
        )
          points.add('card');
        if (Array.isArray(node.arguments)) {
          for (const arg of node.arguments) {
            if (arg?.type === 'ArrowFunctionExpression' || arg?.type === 'FunctionExpression') {
              handler(arg, field(node.callee));
            }
          }
        }
        break;
      case 'ForStatement':
      case 'ForOfStatement':
        visit(node.body, context);
        break;
      case 'ExpressionStatement':
        visit(node.expression, context);
        break;
      case 'AssignmentExpression':
      case 'UpdateExpression':
        record(node, context);
        break;
      case 'LogicalExpression':
        if (node.operator === '&&') {
          const trigger = condition(node.left, context);
          if (trigger !== false) visit(node.right, { trigger, locals: context.locals });
        }
        break;
    }
  }
  // Declarations at module scope may precede or follow an early throw. No
  // project initializers are run while looking up their function bodies.
  const module = { locals: new Map() };
  for (const stmt of tree.body) visit(stmt, module);
  return { points, evidence };
}

const ignored =
  /(?:^|[/.\-_])(?:__tests__|tests?|specs?|fixtures?|mocks?|types|__mocks__|replay|demo|vendor|scripts|tools|docs|samples|node_modules|dist|generated|coverage|e2e|playtest|bench)(?:[/.\-_]|$)|auto[-_]?(?:play|pilot)|\.d\.ts$/i;
const candidate = new RegExp(
  '\\b(?:' +
    [
      ...handlers.keys(),
      'cleared',
      'matches',
      'clearedTiles',
      'matchedTiles',
      'clearedCells',
      'clearCount',
      'clearedCount',
      'matchCount',
      'score',
      'driftHeld',
      'wasDrifting',
      'wasDriftHeld',
      'perfectParries',
      'xpCollected',
      'deliveredOrders',
      'ordersCompleted',
      'completedOrders'
    ].join('|') +
    ')\\b',
  'i'
);
// Bound both the text prefilter and the parser. The cache holds only hashes,
// finite identifiers and line numbers, never project names, paths, source or ASTs.
const cache = new Map();
function analyze(content, ts) {
  const key = (ts ? 'ts' : 'js') + createHash('sha256').update(content, 'utf16le').digest('hex');
  if (cache.has(key)) return cache.get(key);
  let result = null;
  try {
    const js = ts ? transform(content, { transforms: ['typescript'], disableESTransforms: true }).code : content;
    result = inspect(parse(js, { ecmaVersion: 'latest', sourceType: 'module', locations: true }));
  } catch {
    // A partially edited file is not evidence. Other complete files are still eligible.
  }
  if (cache.size >= 128) cache.delete(cache.keys().next().value);
  cache.set(key, result);
  return result;
}

function* scan(files) {
  if (!Array.isArray(files)) return;
  let scanLeft = 768 * 1024;
  let parseLeft = 256 * 1024;
  let count = 32;
  for (const file of files.slice(0, 256)) {
    const { path, content } = file ?? {};
    if (
      typeof path !== 'string' ||
      typeof content !== 'string' ||
      path.length > 100 ||
      !/^(?:[\w\u4e00-\u9fff.-]+\/)*[\w\u4e00-\u9fff.-]+\.(?:ts|m?js)$/i.test(path) ||
      path.includes('..') ||
      ignored.test(path) ||
      /(?:^|\/)(?:test|mock|spec)[A-Z]/.test(path)
    )
      continue;
    if (content.length > 128 * 1024 || content.length > scanLeft) continue;
    scanLeft -= content.length;
    if (content.length > parseLeft || !candidate.test(content)) continue;
    parseLeft -= content.length;
    const result = analyze(content, /\.ts$/i.test(path));
    if (result) yield { path, ...result };
    if (--count === 0) break;
  }
}

// The display cap is independent of the evidence set used to avoid duplicate recommendations.
export function patternEvidence(sourceFiles) {
  const cards = new Map(),
    triggers = new Set();
  for (const { path, evidence, points } of scan(sourceFiles)) {
    for (const point of points) triggers.add(point);
    for (const [id, line] of evidence) {
      if (cards.has(id)) continue;
      const card = patternById(id);
      card.reason = `在 ${path}:${line} 找到${card.name}的状态写入。`;
      cards.set(id, card);
    }
  }
  return { cards, triggers };
}

export function discoverPatterns(sourceFiles) {
  return [...patternEvidence(sourceFiles).cards.values()].slice(0, 6);
}

export function canUsePattern(id, sourceFiles) {
  const pair = combinations.get(id);
  return Boolean(pair && patternEvidence(sourceFiles).triggers.has(pair.trigger));
}
