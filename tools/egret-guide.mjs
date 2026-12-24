#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// The guide an agent reads on demand: small topic cards under guide/cards, found by an engine name, an error code, a
// devtools hint id or plain words. One file is never handed over whole, because a developer pays for every token an
// agent reads; a question gets the two or three cards that answer it, within a budget.
//
//   node tools/egret-guide.mjs <words | API name | ERROR_CODE | hint-id> [--area <area>] [--budget <tokens>]
//   node tools/egret-guide.mjs --card <id>
//   node tools/egret-guide.mjs --list [<area> | all]
//   node tools/egret-guide.mjs --full [--out <file>]
//
// The index is in two levels: guide/index.txt names the areas, and guide/areas/<area>.txt lists the cards of the folder
// guide/cards/<area>, so the index an agent reads first stays small however many cards there are. tools/egret.mjs is
// the same guide as one command, and tools/vendor-game.mjs puts both, with the guide, in a game's engine copy.
//
// Ranking is deterministic and needs nothing outside this repository: a query that equals a card's trigger or id
// comes first, then cards are ordered by the terms they share with the query, weighted by how rare each term is.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const GUIDE = path.join(ROOT, 'guide');
export const APPLIES = ['play', 'play3d', 'engine', 'world3d', 'web'];
export const DEFAULT_BUDGET = 2500;
/** Tokens of a card as it is printed, which is what an agent reads, and of its file with the front matter. */
export const CARD_BUDGET = 800;
export const CARD_FILE_BUDGET = 1000;
export const INDEX_BUDGET = 1500;
export const INDEX_LINES = 150;
/** Tokens and lines of one area's list of cards. */
export const AREA_BUDGET = 1500;
export const AREA_LINES = 150;
/** How the guide's own messages name the command that prints them. */
export const COMMAND = 'node tools/egret-guide.mjs';
const MAX_CARDS = 3;

/** Tokens a text costs a model, estimated as one per four characters: deterministic, and close for English and code. */
export function estimateTokens(text) {
  return Math.ceil(text.length / 4);
}

/** Splits `a, "b, c", d` at the commas outside quotes. */
function splitTop(text) {
  const parts = [];
  let quote = '',
    depth = 0,
    start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth--;
    else if (c === ',' && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map(part => part.trim()).filter(part => part !== '');
}

function scalar(text) {
  const value = text.trim();
  if (/^".*"$|^'.*'$/s.test(value)) return value.slice(1, -1);
  if (/^-?\d+$/.test(value)) return Number(value);
  return value;
}

function flowValue(text, where) {
  const value = text.trim();
  if (value.startsWith('[')) {
    if (!value.endsWith(']')) throw new Error(where + ': a list is not closed');
    return splitTop(value.slice(1, -1)).map(scalar);
  }
  if (value.startsWith('{')) {
    if (!value.endsWith('}')) throw new Error(where + ': a map is not closed');
    const map = {};
    for (const pair of splitTop(value.slice(1, -1))) {
      const colon = pair.indexOf(':');
      if (colon < 1) throw new Error(where + ': not a key and value: ' + pair);
      map[pair.slice(0, colon).trim()] = scalar(pair.slice(colon + 1));
    }
    return map;
  }
  return scalar(value);
}

/**
 * Reads a card: front matter of `key: value`, `key: [list]` and `key:` followed by `  - { map }` lines, then the body.
 * This small form is all a card uses, so no YAML library is needed.
 */
export function parseCard(text, file = 'card') {
  // A consumer checkout may use CRLF; parse logical lines without changing the original text returned below.
  const lines = text.split(/\r?\n/);
  if (lines[0] !== '---') throw new Error(file + ': a card starts with a front matter line ---');
  const end = lines.indexOf('---', 1);
  if (end < 0) throw new Error(file + ': the front matter is not closed');
  const meta = {};
  let open;
  for (let i = 1; i < end; i++) {
    const line = lines[i],
      where = file + ':' + (i + 1);
    if (line.trim() === '') continue;
    const item = line.match(/^\s+-\s+(.*)$/);
    if (item) {
      if (!open) throw new Error(where + ': a list item outside a list');
      meta[open].push(flowValue(item[1], where));
      continue;
    }
    const pair = line.match(/^([a-z]+):(.*)$/);
    if (!pair) throw new Error(where + ': not a key and value');
    const [, key, rest] = pair;
    if (key in meta) throw new Error(where + ': ' + key + ' is given twice');
    if (rest.trim() === '') {
      meta[key] = [];
      open = key;
    } else {
      meta[key] = flowValue(rest, where);
      open = undefined;
    }
  }
  const body = lines
    .slice(end + 1)
    .join('\n')
    .trim();
  return {
    id: meta.id,
    title: meta.title,
    applies: meta.applies ?? [],
    triggers: meta.triggers ?? [],
    local: meta.local ?? [],
    stale: meta.stale,
    evidence: meta.evidence ?? [],
    engine: meta.engine,
    meta,
    body,
    text,
    file
  };
}

/** Every card under guide/cards, ordered by id. */
export function loadCards(guide = GUIDE) {
  const cards = [];
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.name.endsWith('.txt')) {
        const relative = path.relative(guide, file).split(path.sep).join('/');
        cards.push(parseCard(fs.readFileSync(file, 'utf8'), relative));
      }
    }
  };
  walk(path.join(guide, 'cards'));
  return cards.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The first level of the index: the areas, each with what its cards answer. */
export function readIndex(guide = GUIDE) {
  return fs.readFileSync(path.join(guide, 'index.txt'), 'utf8');
}

/** The areas in the order the index names them. */
export function listAreas(guide = GUIDE, index = readIndex(guide)) {
  return [...index.matchAll(/\]\(areas\/([a-z0-9-]+)\.txt\)/g)].map(match => match[1]);
}

/** The second level: the cards of one area, or undefined when there is no such area. */
export function readArea(area, guide = GUIDE) {
  if (!/^[a-z0-9-]+$/.test(String(area))) return undefined;
  const file = path.join(guide, 'areas', area + '.txt');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
}

const STOP = new Set(
  'a an and are as at be by can do does for from get how i in into is it its my no not of on or so that the then this to use what when where which why with without you your'.split(
    ' '
  )
);

/** Terms of a text: lower-case words, identifiers also split at their capitals, plurals folded. */
export function terms(text) {
  const out = [];
  for (const raw of text.match(/[A-Za-z0-9_]+/g) ?? []) {
    const parts = [raw, ...raw.split('_'), ...raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(' ')];
    for (const part of new Set(parts.map(word => word.toLowerCase()))) {
      if (part.length < 2 || STOP.has(part)) continue;
      out.push(part.length > 4 && part.endsWith('s') && !part.endsWith('ss') ? part.slice(0, -1) : part);
    }
  }
  return out;
}

const normal = text => text.toLowerCase().replace(/\s+/g, ' ').trim();

/** Han characters: a trigger holding one is matched as a substring of the question (see `search`). */
const HAN = /[㐀-䶿一-鿿豈-﫿]/u;

/**
 * Cards for a query, best first. `exact` is true when the whole query is a trigger or the id; `overlap` is the score
 * without that, which decides whether further cards are close enough to print.
 */
const phases = ['prototype', 'content', 'delivery'];
const isPolish = card => card.id.startsWith('polish-');

function matchingChecks(cards, query) {
  const wanted = normal(query);
  if (!wanted) return [];
  const words = ' ' + wanted.replace(/[^a-z0-9]+/g, ' ') + ' ';
  const candidates = cards.filter(
    card =>
      isPolish(card) &&
      card.triggers.some(value => {
        const text = normal(String(value));
        return HAN.test(text)
          ? wanted.includes(text)
          : words.includes(' ' + text.replace(/[^a-z0-9]+/g, ' ') + ' ') || text === wanted;
      })
  );
  return candidates.length ? rank(candidates, query) : [];
}

/** Only ask for mechanics appropriate to this recipe. Explicit symptom matches come first. */
export function recommendPolish(cards, { phase, genre, query = '' } = {}) {
  if (!phases.includes(phase)) return [];
  const group = genre?.replace(/^genre-/, '');
  const pool = cards.filter(
    card => isPolish(card) && card.meta.phase === phase && (!group || card.meta.genres.includes(group))
  );
  const chosen = matchingChecks(pool, query).map(result => result.card);
  if (group) {
    const defaults = pool
      .filter(card => !chosen.includes(card))
      .sort(
        (a, b) =>
          a.meta.genres.indexOf(group) - b.meta.genres.indexOf(group) || a.meta.genres.length - b.meta.genres.length
      );
    chosen.push(...defaults);
  }
  return chosen.slice(0, 2);
}

/** Only exact titles and known ids enter the local catalog. A title never becomes a file name. */
export function caseGuide(title, guide = GUIDE) {
  const key = value =>
    value
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[《》\s·—–-]/gu, '');
  const file = path.join(guide, 'cases.json');
  if (!fs.existsSync(file)) return;
  const entries = JSON.parse(fs.readFileSync(file, 'utf8')).projects;
  const id = key(title);
  const found = entries.filter(p => [p.id, p.title, p.en].some(value => key(value) === id));
  if (!id || found.length !== 1) return;
  const p = found[0];
  return [
    p.title + ' / ' + p.en + ' (' + p.kind + ')',
    ...p.files.map(
      f =>
        '- ' +
        f.label +
        ' https://github.com/' +
        p.repo +
        '/blob/' +
        p.commit +
        '/' +
        f.path +
        (f.line ? '#L' + f.line : '')
    ),
    ''
  ].join('\n');
}

// A source pin identifies evidence. Only installed manifests and local project choices
// identify a game. Never import the project, resolve its dependencies or run its CLI.
const stableVersion = value =>
  typeof value === 'string' && /^(?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){2}$/.test(value) ? value : undefined;

export function inspectProject(directory, resolvedEngine) {
  const root = fs.realpathSync(directory);
  if (!fs.statSync(root).isDirectory()) throw new TypeError('Expected a game directory');
  const notes = [];
  function read(file) {
    try {
      const target = fs.realpathSync(path.join(root, file));
      const rel = path.relative(root, target);
      if (rel.startsWith('..') || path.isAbsolute(rel)) return;
      const stat = fs.statSync(target);
      if (stat.isFile() && stat.size <= 128 * 1024) return fs.readFileSync(target, 'utf8');
    } catch {
      // A missing optional input provides no version, never a fallback to the newest release.
    }
  }
  function manifest(file) {
    const raw = read(file);
    if (raw === undefined) return;
    try {
      return JSON.parse(raw);
    } catch {
      notes.push('invalid ' + file);
    }
  }
  const choice = (manifest('wing.project.json') ?? manifest('.wing/studio/edit-engine.json'))?.engine;
  const selected = stableVersion(choice);
  if (choice !== undefined)
    notes.push('Wing selection=' + (selected || (['builtin', 'default'].includes(choice) ? choice : 'unknown')));
  const sources = new Set();
  function record(name, version) {
    const value = stableVersion(version);
    if (value) {
      notes.push(name + '=' + value);
      sources.add(value);
    }
  }
  const resolved = stableVersion(resolvedEngine);
  if (resolved) record('Wing runtime', resolved);
  record('engine.json', manifest('engine.json')?.version);
  for (const dir of ['egret2d', 'egret3d']) {
    const bundle = manifest(dir + '/package.json');
    if (bundle?.name === '@egret/' + dir.slice(-2)) record(dir, bundle.version);
  }
  const copy = read('vendor/SOURCE.md')?.match(/Egret Engine community rebuild, commit .([a-f0-9]{40})., copied by/);
  if (copy) notes.push('vendor commit=' + copy[1]);
  const deps = manifest('package.json')?.dependencies;
  const engines = ['@egret/engine', '@egret/2d', '@egret/3d', '@cnedwin/egret-browser'];
  const tools = ['wing', 'rsdk', 'rsdk-build-tools', 'migrate', 'egs', 'egs-client'];
  for (const name of [...engines, ...tools.flatMap(tool => ['@egret/' + tool, '@cnedwin/egret-' + tool])]) {
    const installed = manifest('node_modules/' + name + '/package.json');
    const version = installed?.name === name && stableVersion(installed.version);
    if (version) {
      if (engines.includes(name)) record(name, version);
      else notes.push(name + '=' + version);
    } else if (deps?.[name]) notes.push(name + ' declared only');
  }
  const cli =
    read('node_modules/@egret/wing/server/mobile-cli.mjs') ??
    read('node_modules/@cnedwin/egret-wing/server/mobile-cli.mjs') ??
    read('Wing/server/mobile-cli.mjs') ??
    read('server/mobile-cli.mjs');
  if (cli)
    notes.push(
      'Wing mobile runtime selector=' +
        (cli.includes('[--runtime native|h5]') ? 'listed' : 'unconfirmed. Do not assume native or use --runtime')
    );
  const conflict = sources.size > 1 || (selected && sources.size && !sources.has(selected));
  if (conflict) notes.push('CONFLICT: verify the engine actually loaded');
  const engine = !conflict && !copy && (resolved || choice === undefined || selected) ? [...sources][0] : undefined;
  if (!engine) notes.push('engine unconfirmed');
  return { engine, summary: notes.join(', ') };
}

/** Use the documented baseline as a reminder to inspect local APIs, never as a claimed introduction date. */
export function projectNotice(card, project) {
  if (!project) return '';
  const baseline = stableVersion(card.meta?.baseline);
  const warning =
    baseline && project.engine !== baseline
      ? ' Reference ' + baseline + ' differs or is unresolved. Check the selected build before using this feature.'
      : '';
  return 'Project: ' + project.summary + '.' + warning + '\n';
}

const DECLINED_RIG =
  /(?:不(?:要|想|能|得|再)?|没(?:有)?|无需|无须|别|勿|禁止|禁用|避免|\b(?:without|no|do not use|don't use|avoid|skip))\s*(?:使用|采用|启用|用|an? |any )?\s*(?:白鹭龙骨|龙骨|骨骼(?:动画)?|角色动画|dragon ?bones|spine(?:2d)?|egret bones|bones|rig(?:ging)?|skeletal animation)/gi;

/** Resolve a character performance even when the author never names an animation system.
 * Wing can supply an existing project's dimension when the request omits it. */
export function characterMotionGuide(query, mode) {
  // A brief can mention both a waving actor and a menu button or a still portrait.
  const brief = normal(query)
    .split(/[，,。！？；;!?]/)
    .filter(
      part =>
        !/按钮|界面|图标|菜单|弹窗|滚动条|静态(?:图|画|立绘|角色|头像)|\b(?:ui|buttons?|icons?|menus?|popup|static (?:portrait|image|sprite))\b/.test(
          part
        )
    )
    .join(' ');
  if (/序列帧|逐帧绘制|\b(?:sprite sheet|frame by frame)\b/.test(brief)) return;
  // An explicit alternative can supersede a rejected format. Gestures alone cannot.
  const text = brief.replace(DECLINED_RIG, '');
  const bones = /龙骨|骨骼动画|骨骼绑定|\b(?:dragon ?bones|egret bones|skeletal animation)\b/.test(text);
  if (text !== brief && !bones) return;
  const model =
    mode === '3d' ||
    /三维|\b(?:3d|play3d|world3d|glb|gltf|animationmixer3d|createsdfrig3d)\b|wing\.slot3d\b/.test(text);
  const explicit =
    bones ||
    /动作精修|动作迁移|按画面精修|动作样张|导出角色包|\b(?:spine2d|spine|createbonessurface|animationmixer3d|createsdfrig3d)\b/.test(
      text
    ) ||
    /\bwing\b.*(?:骨骼|skeletal|rigging)/.test(text);
  const actor = /角色|人物|主角|宠物|狐狸|小人|英雄|怪物|\b(?:character|actor|hero|avatar|fox|pet|npc)\b/.test(text);
  const gesture =
    /挥手|招手|打招呼|抬手|挥拳|出拳|挥剑|挥刀|点头|抬头|摇尾|摆尾|\b(?:nods?|punch(?:es|ing)?)\b/.test(text) ||
    /\bwav(?:e[sd]?|ing)\b(?! of\b)/.test(text.replace(/\b(?:sea|ocean|water) waves?\b/g, ''));
  const face = /眨眼|口型|嘴型|表情切换|\b(?:blink(?:s|ing)?|lip[ -]?sync)\b/.test(text);
  const wardrobe = /换装|换衣服|切换皮肤|\b(?:change|changes|changing|swap|swaps) (?:outfits?|costumes?|skins?)\b/.test(
    text
  );
  const movement =
    /边跑|奔跑|跑步|走路|行走|走动|待机|跳跃|滑步|起跳|转身|落地|受击|\b(?:runs?|running|walks?|walking|idle|jumps?|jumping)\b/.test(
      text
    );
  const layered = Number(gesture) + Number(face) + Number(wardrobe) + Number(movement) >= 2;
  const acting =
    actor &&
    (gesture ||
      face ||
      wardrobe ||
      (movement && /动作|动画|步态|切换|过渡/.test(text)) ||
      /角色动画|人物动画|主角动画|做动作|动起来|滑步|\b(?:animate|rigging|animation)\b/.test(text));
  // A model can be asked to perform a move without the word “animation”.
  const assetMove =
    /模型|\b(?:glb|gltf|model)\b/.test(text) && (movement || /\b(?:turns?|turning|lands?|landing)\b/.test(text));
  const clips =
    model &&
    (assetMove ||
      /\bwing\.act\b/.test(text) ||
      ((actor || /模型|\b(?:glb|gltf|model)\b/.test(text)) && /动作|动画|\b(?:clips?|animations?)\b/.test(text)));
  if (explicit || acting || layered || clips) return model ? 'model-in-code' : 'wing-bones';
}

// A question about what a release changed: what changed or is new, an upgrade, release notes. Taken as one only with a
// version (7.3) or the engine named, since a game's own upgrades and changes are asked in the same words.
const RELEASE_QUESTION =
  /\bwhat(?:'s| is| has)? (?:changed|new)\b|\b(?:new|changed?|changes|different) (?:in|since|from)\b|\bnew (?:apis?|names|options|features|defaults)\b|\bchanged defaults?\b|\bbreaking changes?\b|\brelease notes?\b|\bchangelog\b|\bupgrad(?:e|es|ed|ing)\b|\bmigrat(?:e|es|ed|ing) to\b|升级|迁移到|新功能|新增|新\s*(?:api|接口|方法|参数|选项)|有(?:什么|哪些)新|(?:什么|哪些)(?:变化|改动|变更|不同)|改了什么|默认值/i;
const RELEASE_VERSION = /(?<![\d.])([7-9])\.(\d{1,2})(?:\.\d{1,3})?(?!\.?\d)/;
const ENGINE_WORD = /\begret\b|\bengine\b|白鹭|引擎/i;
// The same question asked with nothing else, as in `what changed`. The card has no trigger of these words, which a
// game's own changes share.
const RELEASE_ALONE =
  /^[\s?？!！.。]*(?:what(?:'s| is| has)? (?:changed|new)|release notes?|changelog|changed defaults?|breaking changes?|new (?:apis?|names|features)|有什么(?:变化|改动|新功能)|新功能|改了什么|更新日志)[\s?？!！.。]*$/i;
// Refreshing the engine copy in a game is its own task (vendor-engine).
const ENGINE_COPY = /\bvendor\b|engine copy|引擎副本/i;

/**
 * The card of what a release changed, `changed-in-<major>-<minor>`, for a question about it: the release it names, or
 * the newest one when it names the engine and no version. Undefined when the question is not one, or names a release
 * no card is about.
 */
export function releaseCard(cards, text) {
  if (!RELEASE_QUESTION.test(text) || ENGINE_COPY.test(text)) return undefined;
  const version = RELEASE_VERSION.exec(text);
  if (!version && !ENGINE_WORD.test(text) && !RELEASE_ALONE.test(text)) return undefined;
  const releases = cards
    .map(card => /^changed-in-(\d+)-(\d+)$/.exec(card.id))
    .filter(Boolean)
    .map(([id, major, minor]) => ({ id, major: Number(major), minor: Number(minor) }))
    .sort((a, b) => b.major - a.major || b.minor - a.minor);
  if (version) return releases.find(r => r.major === Number(version[1]) && r.minor === Number(version[2]))?.id;
  return releases[0]?.id;
}

export function search(cards, query, mode) {
  const id = normal(query);
  const direct = cards.find(c => c.id === id);
  if (direct) return [{ card: direct, exact: true, score: 1000, overlap: 0 }];
  // These products share vocabulary but have different hosts and diagnostic catalogs.
  // Never redirect a Douyin build to WeChat or interpret an unknown migration code as engine advice.
  const migrate = query.match(/\bMIGRATE_[A-Z0-9_]+\b/gi) ?? [];
  if (migrate.some(code => !/^MIGRATE_(ENGINE_FEATURES|RES_UNSUPPORTED)$/i.test(code))) return [];
  let host = query;
  if (/微信|\bwechat\b/i.test(query) && /抖音|字节小游戏|\bdouyin\b/i.test(query)) {
    const targets = [
      ...query.matchAll(
        /(?:\b(?:to|for|into|target)\b|迁到|迁移到|改成|转到|导出到|(?<!不)要|转向|→|->)\s*(微信(?:小游戏)?|抖音|字节小游戏|wechat\b|douyin\b)/gi
      )
    ];
    if (targets.length !== 1) return [];
    host = targets[0][1];
  }
  const checks = matchingChecks(cards, query);
  if (checks.length && host === query) return checks;
  // A complete API name outweighs unrelated English words in a mixed-language issue.
  const members = text => (text.match(/[a-z_$][\w$]*(?:\.[a-z_$][\w$]*)+/gi) || []).map(normal);
  const names = new Set(members(query));
  const namedCards = () => cards.filter(c => !isPolish(c) && c.triggers.some(t => names.has(normal(String(t)))));
  if (names.has(id) && /^(app|game|renderer|wing)\./.test(id)) {
    const exact = namedCards();
    if (exact.length) return rank(exact, query);
    // A bare unknown member must not fall through to a common object name like “app”.
    const documented = cards.filter(c => !isPolish(c) && members(c.body).includes(id));
    return rank(documented, query);
  }
  // Recognize a workflow by the operation and its target, even in a sentence with no word boundaries.
  // Keep explicit platform routing above generic terms such as “mobile” and “export”.
  const wing = /\bwing\b/i.test(host);
  const mobile = /android|ios\b|harmonyos|鸿蒙|苹果|安卓|\b(?:ipa|hap|apk|aab|h5|mobile)\b|原生打包|移动端打包/i.test(
    host
  );
  let workflow;
  if (wing && mobile) {
    // Syncing a signed project keeps the signing setup. The requested operation wins over a side condition.
    if (/\bsync\b|同步|更新导出/i.test(host)) workflow = 'wing-mobile-sync';
    else if (/签名|证书|signing/i.test(host)) workflow = 'wing-mobile-signing';
    else if (/打包|构建|导出|离线|原生|发布|\b(?:app(?!\.)|build|export|ipa|hap|apk|aab|runtime|package)\b/i.test(host))
      workflow = 'wing-mobile-runtime';
  }
  const product = [
    ['ship-wechat-minigame', /微信(?:小游戏)?|\bwechat\b/i],
    ['douyin-export', /抖音|字节小游戏|\bdouyin\b/i],
    ['migrate-web', /\begret[- ]migrate\b|\begret\s*5\b|白鹭\s*5|旧项目迁移|迁移报告|\bMIGRATE_|\bPORT_[A-Z]/i],
    ['egs-session', /\begs\b|\begret game server\b|登录领票|房间(?:断线)?重连/i],
    ...(workflow ? [[workflow, /./]] : []),
    ['wing-engine-selection', /\bwing\b.*(?:引擎版本|升级引擎|选择引擎|engine (?:selection|version|upgrade))/i],
    [releaseCard(cards, host), /./],
    ['wing-balance-tables', /\bwing\b.*(?:修改表格|数值表|配表|balance (?:sheet|table))/i],
    ['rsdk-portable', /\brsdk\b|\begret runtime sdk\b|原生打包|原生宿主/i],
    [
      'wing-scene',
      /wing\.scenes\.scope|场景作用域|界面切换重复|(?:重开|切场景|切换界面|返回|重启).*按钮.*(?:两次|多次|重复)|\bwing\b.*(?:scene|scope|切场景)/i
    ]
  ].find(([id, pattern]) => id && pattern.test(host));
  if (product) {
    const card = cards.find(c => c.id === product[0]);
    return card ? [{ card, score: 1000, overlap: 0, exact: false, routed: true }] : [];
  }
  // A named API or product owns the task even if a character illustrates it.
  // wing.act is shared by both dimensions, so a model must not inherit the 2D card.
  const motion = characterMotionGuide(host, mode);
  if (names.size) {
    const skipBones = motion === 'model-in-code' || (!motion && host.search(DECLINED_RIG) >= 0);
    const exact = namedCards().filter(c => !skipBones || c.id !== 'wing-bones');
    if (exact.length) return rank(exact, query);
  }
  if (motion) {
    const card = cards.find(c => c.id === motion);
    return card ? [{ card, score: 1000, overlap: 0, exact: false, routed: true }] : [];
  }
  return rank(
    // Generic words in the performance checklist (skin, key, wave) are not sufficient evidence.
    cards.filter(card => !isPolish(card) && card.id !== 'wing-bones'),
    query
  );
}

/** Explicit game-type selection uses the same ranking in a checkout and in Wing. */
export function searchGenre(cards, query) {
  const recipes = cards.filter(card => card.id.startsWith('genre-'));
  const wanted = normal(query);
  if (recipes.some(card => card.id === wanted)) return search(recipes, query);
  const joined = wanted.replace(/ /g, '');
  const asked = new Set(terms(query));
  return rank(recipes, query).filter(
    ({ card, exact }) =>
      exact ||
      card.triggers.some(value => {
        const word = normal(String(value));
        if (HAN.test(word)) return joined.includes(word.replace(/ /g, ''));
        const tokens = terms(word);
        return tokens.length > 0 && tokens.every(term => asked.has(term));
      })
  );
}

function rank(cards, query) {
  const wanted = normal(query);
  const joined = wanted.replace(/ /g, '');
  const queryTerms = [...new Set(terms(query))];
  const asked = new Set(queryTerms);
  const fields = cards.map(card => ({
    head: new Set(terms(card.id + ' ' + card.title + ' ' + card.triggers.join(' '))),
    body: new Set(terms(card.body))
  }));
  const df = term => fields.filter(field => field.head.has(term) || field.body.has(term)).length;
  const idf = new Map(queryTerms.map(term => [term, Math.log(1 + cards.length / Math.max(1, df(term)))]));
  const rarest = Math.log(1 + cards.length);
  const hanCards = new Map();
  for (const card of cards)
    for (const trigger of new Set(card.triggers.map(trigger => normal(String(trigger)))))
      if (HAN.test(trigger)) hanCards.set(trigger, (hanCards.get(trigger) ?? 0) + 1);
  const results = cards.map((card, i) => {
    let overlap = 0;
    const triggers = card.triggers.map(trigger => normal(String(trigger)));
    const exact = wanted === card.id || triggers.includes(wanted);
    // A trigger counts in full when every one of its terms was asked for, in any order, and in part when most were.
    // Its weight follows how rare its terms are, so a trigger such as `play` that is also an everyday word counts less.
    for (const trigger of triggers) {
      if (trigger === wanted) continue;
      const own = [...new Set(terms(trigger))];
      const shared = own.filter(term => asked.has(term));
      if (shared.length === 0) continue;
      const rarity = shared.reduce((sum, term) => sum + idf.get(term), 0) / shared.length / rarest;
      if (shared.length === own.length) overlap += 20 * rarity;
      else if (own.length > 1 && shared.length * 2 >= own.length) overlap += (8 * rarity * shared.length) / own.length;
    }
    // Chinese is written without spaces, so a trigger in Chinese counts when the question contains it anywhere.
    // It weighs up to a whole trigger: less when other cards share it, and less when it is short, since a two-character
    // word such as 卡顿 is found inside more questions than 第一次卡顿 is.
    for (const trigger of triggers) {
      const word = trigger.replace(/ /g, '');
      if (trigger === wanted || !HAN.test(trigger) || !joined.includes(word)) continue;
      const length = Math.min(1, [...word].length / 4);
      // A complete Chinese phrase is stronger evidence than the individual words in an English host name.
      overlap += (36 * length * Math.log(1 + cards.length / hanCards.get(trigger))) / rarest;
    }
    for (const term of queryTerms) {
      const weight = idf.get(term);
      if (fields[i].head.has(term)) overlap += 3 * weight;
      if (fields[i].body.has(term)) overlap += weight;
    }
    overlap = Math.round(overlap * 1000) / 1000;
    return { card, score: overlap + (exact ? 1000 : 0), overlap, exact };
  });
  return results
    .filter(result => result.score > 0)
    .sort((a, b) => b.score - a.score || (a.card.id < b.card.id ? -1 : 1));
}

const short = sha => (typeof sha === 'string' ? sha.slice(0, 9) : 'unknown');

/** A card as it is printed: its title line, a stale warning if it has one, the body and where it was learnt. */
export function render(card, project) {
  const lines = [
    `=== ${card.id} · applies to ${card.applies.join(', ')} · checked against engine ${short(card.engine)}`
  ];
  if (project) lines.push(projectNotice(card, project).trimEnd());
  if (card.stale) lines.push('STALE: ' + card.stale);
  lines.push('', card.body, '');
  const sources = card.evidence.map(item => {
    const place = `${item.path}:${item.line}`;
    return item.repo === 'cnedwin/Egret_rebuild' ? place : `${item.repo}/${place}@${short(String(item.commit))}`;
  });
  lines.push('Learnt from: ' + sources.join('; '), '');
  return lines.join('\n');
}

/**
 * The answer to a query: the best two or three cards that fit the budget, or a short refusal with the ids. `footer`
 * says how many more cards matched less well, and where to look for them: Wing's MCP server words it for its tools.
 */
export function answer(
  cards,
  query,
  budget = DEFAULT_BUDGET,
  command = COMMAND,
  footer = rest => `(${rest} more cards matched less well; ${command} --list shows the areas.)\n`,
  project
) {
  const found =
    cards.length && cards.every(c => c.id.startsWith('genre-')) ? searchGenre(cards, query) : search(cards, query);
  if (found.length === 0)
    return {
      ok: false,
      ids: [],
      text: ('No card matches "' + query.slice(0, 120) + '". Use ' + command + ' --list to see the areas.\n').slice(
        0,
        budget * 4
      )
    };
  // Further cards are printed while they are close to the best one; an exact match is always close.
  const top = Math.max(...found.map(result => result.overlap));
  const chosen = [];
  let spent = 0;
  for (const result of found) {
    if (chosen.length === MAX_CARDS || (budget <= CARD_BUDGET && chosen.length)) break;
    if (chosen.length > 0 && result.overlap < top * 0.4 && !result.exact) break;
    const printed = render(result.card, project);
    const cost = estimateTokens((chosen.length ? '\n' : '') + printed);
    if (spent + cost > budget) {
      if (!chosen.length) break;
      continue;
    }
    chosen.push({ id: result.card.id, printed });
    spent += cost;
  }
  const rest = found.length - chosen.length;
  const more = rest > 0 ? footer(rest) : '';
  if (!chosen.length) return { ok: false, ids: [], text: 'No card fits the budget.\n'.slice(0, budget * 4) };
  const body = chosen.map(item => item.printed).join('\n');
  return {
    ok: true,
    ids: chosen.map(item => item.id),
    text: estimateTokens(body + more) <= budget ? body + more : body
  };
}

/** Every area's list after the index. */
export function allAreas(guide = GUIDE, index = readIndex(guide)) {
  return [index.trim(), ...listAreas(guide, index).map(area => readArea(area, guide).trim())].join('\n\n') + '\n';
}

/** Every card in one text after the index and the areas, for tools that want a single file. */
export function fullText(cards = loadCards(), index = readIndex(), guide = GUIDE) {
  return [allAreas(guide, index).trim(), ...cards.map(card => render(card).trim())].join('\n\n') + '\n';
}

function usage(command) {
  return [
    'Usage:',
    `  ${command} <words | API name | ERROR_CODE | hint-id> [--area <area>] [--budget <tokens>]`,
    `  ${command} --phase prototype|content|delivery [--genre <kind>] [words] [--budget <tokens>]`,
    `  ${command} --case <game title or id>`,
    `  ${command} --card <id>`,
    `  ${command} --list [<area> | all]`,
    `  ${command} --full [--out <file>]`,
    ''
  ].join('\n');
}

/**
 * Runs the command line and returns what to print and the exit code, so tests need no child process. `options` give the
 * guide folder, the root that a full file may not be written into except under work/, and how messages name the command.
 */
export function run(args, cards, options = {}) {
  const guide = options.guide ?? GUIDE,
    root = options.root ?? ROOT,
    command = options.command ?? COMMAND;
  cards ??= loadCards(guide);
  const words = [];
  let budget = DEFAULT_BUDGET,
    mode = 'search',
    card,
    area,
    filter,
    phase,
    genre,
    title,
    directory,
    out;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--phase' || arg === '--genre' || arg === '--case') {
      const value = args[++i];
      if (!value || value.startsWith('--')) return { code: 2, text: usage(command) };
      if (arg === '--phase') phase = value;
      else if (arg === '--genre') genre = value;
      else title = value;
    } else if (arg === '--project') {
      if (directory || !args[i + 1] || args[i + 1].startsWith('--')) return { code: 2, text: usage(command) };
      directory = args[++i];
    } else if (arg === '--area') {
      filter = args[++i];
      if (!filter || !listAreas(guide).includes(filter)) return { code: 2, text: 'Choose a guide area from --list.\n' };
    } else if (arg === '--budget') {
      budget = Number(args[++i]);
      if (!Number.isInteger(budget) || budget < CARD_BUDGET)
        return { code: 2, text: `--budget takes a whole number of at least ${CARD_BUDGET}.\n` };
    } else if (arg === '--card') {
      mode = 'card';
      card = args[++i];
    } else if (arg === '--list') {
      mode = 'list';
      if (args[i + 1] !== undefined && !args[i + 1].startsWith('--')) area = args[++i];
    } else if (arg === '--full') mode = 'full';
    else if (arg === '--out') {
      if (out !== undefined || !args[i + 1] || args[i + 1].startsWith('--')) return { code: 2, text: usage(command) };
      out = args[++i];
    } else if (arg === '--help' || arg === '-h') return { code: 0, text: usage(command) };
    else if (arg.startsWith('--')) return { code: 2, text: 'Unknown option ' + arg + '\n' + usage(command) };
    else words.push(arg);
  }
  if (out !== undefined && mode !== 'full') return { code: 2, text: usage(command) };
  let project;
  if (directory) {
    if (title || phase || genre || !['search', 'card'].includes(mode) || out !== undefined)
      return { code: 2, text: usage(command) };
    try {
      project = inspectProject(directory);
    } catch {
      return { code: 2, text: 'Cannot inspect this project directory.\n' };
    }
  }
  if (title || phase || genre) {
    if (mode !== 'search' || filter || out !== undefined) return { code: 2, text: usage(command) };
    if (title) {
      if (phase || genre || words.length) return { code: 2, text: usage(command) };
      const entry = caseGuide(title, guide);
      if (!entry) return { code: 1, text: 'No unique game title or id matches.\n' };
      return estimateTokens(entry) <= budget
        ? { code: 0, text: entry }
        : { code: 1, text: 'The case exceeds the budget.\n' };
    }
    if (!phases.includes(phase) || (!genre && !words.length)) return { code: 2, text: usage(command) };
    const selected = recommendPolish(cards, { genre, phase, query: words.join(' ') });
    let text = '';
    for (const card of selected) {
      const next = text + (text ? '\n' : '') + render(card);
      if (estimateTokens(next) <= budget) text = next;
    }
    return text ? { code: 0, text } : { code: 1, text: 'No matching check for this phase.\n' };
  }
  if (filter && mode !== 'search') return { code: 2, text: '--area applies to a search only.\n' };
  if (mode === 'list') {
    if (area === undefined) return { code: 0, text: readIndex(guide) };
    if (area === 'all') return { code: 0, text: allAreas(guide) };
    const text = readArea(area, guide);
    return text !== undefined
      ? { code: 0, text }
      : { code: 1, text: `No area is called "${area}". Areas: ${listAreas(guide).join(', ')}\n` };
  }
  if (mode === 'card') {
    const found = cards.find(item => item.id === card);
    if (found && estimateTokens(render(found, project)) > budget)
      return { code: 1, text: 'No card fits the budget.\n' };
    return found ? { code: 0, text: render(found, project) } : { code: 1, text: `No card has the id "${card}".\n` };
  }
  if (mode === 'full') {
    const text = fullText(cards, readIndex(guide), guide);
    if (out === undefined) return { code: 0, text };
    const target = path.resolve(out),
      inside = path.relative(root, target);
    // The full file is a build output. Inside the repository it goes only under the ignored work/ folder.
    if (!inside.startsWith('..') && !path.isAbsolute(inside) && !/^work[\\/]/.test(inside))
      return { code: 2, text: 'Write the full file outside the repository or under work/: ' + target + '\n' };
    fs.mkdirSync(path.dirname(target), { recursive: true });
    // Check at creation so a concurrent writer or a symlink cannot replace a project file.
    try {
      fs.writeFileSync(target, text, { flag: 'wx' });
    } catch (error) {
      if (error.code === 'EEXIST')
        return { code: 2, text: 'Choose a new file for --out. Existing files are preserved.\n' };
      throw error;
    }
    return {
      code: 0,
      text: `Wrote ${cards.length} cards and the index to ${target} (about ${estimateTokens(text)} tokens).\n`
    };
  }
  if (words.length === 0) return { code: 2, text: usage(command) };
  const selected = filter ? cards.filter(c => c.file.startsWith('cards/' + filter + '/')) : cards;
  const result = answer(selected, words.join(' '), budget, command, undefined, project);
  return { code: result.ok ? 0 : 1, text: result.text };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { code, text } = run(process.argv.slice(2));
  process.stdout.write(text);
  process.exitCode = code;
}
