// SPDX-License-Identifier: Apache-2.0
/**
 * What a game needs to reach players beyond itself, kept in its `release.json`: its name and store page in both
 * languages, its version, the link of its store, a way to reach its maker, and the ids a platform gives its maker
 * (the app ids and rewarded-video units of WeChat and Douyin). The agent writes the store page as it finishes the
 * game; the creator gives the ids in the publish panel; every export reads them. An export also takes the game's icon
 * (its drawn `icon` slot, else one lettered from its name), a privacy note true to what its code does, and the
 * pictures of its last playtest, kept for a store's screenshots. Games Wing exported had carried the engine's icon,
 * the engine's name in their title, a tourist app id and a link to the engine's repository.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { commitProjectSync, projectBytes, projectJson } from './project/commit.mjs';
import { projectFile } from './project-modules.mjs';
import { compareTemplates } from './template-originality.mjs';

import { endpoints, onlineProblem, onlineSettings, updateOnlineSettings } from './egs-release.mjs';

export const RELEASE_FILE = 'release.json';
/** Where a game keeps the pictures of its last playtest, for the screenshots of a store. */
export const SHOTS_DIR = path.join('.wing', 'shots');
/** The slot whose drawn picture is the game's icon. */
export const ICON_SLOT = /^(?:(?:app|game)[-_]?)?icon$/i;

const LIMITS = { name: 40, summary: 120, description: 2400, keyword: 24, keywords: 12, contact: 160, id: 64 };
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
// The official tmg CLI (2.1.2) checks the identifier shape. Only the host can verify ownership.
export const douyinGameId = id => typeof id === 'string' && /^tt[0-9a-f]{16}(?:[0-9a-f]{2})?$/.test(id);
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ICON_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};
const MAX_SHOTS = 10;

/** JSON as an agent or an editor wrote it, with or without a byte order mark. */
function parseJson(value) {
  const text = String(value);
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
}

function readJson(file, fallback) {
  try {
    return parseJson(fs.readFileSync(file, 'utf8')) ?? fallback;
  } catch {
    return fallback;
  }
}

const rowsOf = table => (Array.isArray(table) ? table : Array.isArray(table?.rows) ? table.rows : []);
const line = (value, max) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
const page = (value, max) =>
  String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
const both = (value, read, max) => ({ zh: read(value?.zh, max), en: read(value?.en, max) });
const keywords = list =>
  (Array.isArray(list) ? list : String(list ?? '').split(/[,，、\n]/))
    .map(word => line(word, LIMITS.keyword))
    .filter(Boolean)
    .slice(0, LIMITS.keywords);
const webUrl = value => {
  const text = line(value, 400);
  if (!text) return '';
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
};
/**
 * An address a game may send its players' data to: https, as a mini-game's host takes no other, or http on this
 * machine, to try the reports before release.
 */
const secureUrl = value => {
  const url = webUrl(value);
  if (url.startsWith('https:')) return url;
  return url && /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(url).hostname) ? url : '';
};
/** The most servers a game may name; a native package lists 32 at most, the one of its tuning updates among them. */
const MAX_SERVERS = 31;
/**
 * The servers a game talks to, each as its origin, from a list or a text with one a line: https for requests and wss
 * for sockets, as neither a native player nor a mini-game's host takes another. A path is left off. Throws on an
 * address that is neither.
 */
export function gameServers(value) {
  const origins = new Set();
  for (const given of Array.isArray(value) ? value : String(value ?? '').split(/[\s,，、;；]+/)) {
    const text = line(given, 400);
    if (!text) continue;
    const url = URL.canParse(text) ? new URL(text) : undefined;
    if (!url || !['https:', 'wss:'].includes(url.protocol) || url.username || url.password || url.port === '0')
      throw new Error('服务器地址要以 https:// 或 wss:// 开头：' + text.slice(0, 120));
    origins.add(url.origin);
  }
  if (origins.size > MAX_SERVERS) throw new Error(`服务器地址最多写 ${MAX_SERVERS} 个`);
  return [...origins].sort();
}
/** The servers that `release.json` names, for an export, which refuses a wrong one rather than leave it out. */
export const projectServers = dir => gameServers(readJson(path.join(dir, RELEASE_FILE), {}).servers);
const readableServers = value => {
  try {
    return gameServers(value);
  } catch {
    return [];
  }
};
const platformId = value => {
  const text = line(value, LIMITS.id);
  return SAFE_ID.test(text) ? text : '';
};
const platform = value => ({ appId: platformId(value?.appId), rewardedAdUnit: platformId(value?.rewardedAdUnit) });

/**
 * The release of the game in `dir` as every export reads it. What `release.json` lacks comes from the game: its name
 * from the strings table's `title` row, `wing.project.json` and `wing.game.json`, its summary from `wing.game.json`.
 * `given` says what the file itself holds in both languages.
 */
export function readRelease(dir) {
  const doc = readJson(path.join(dir, RELEASE_FILE), {});
  const project = readJson(path.join(dir, 'wing.project.json'), {});
  const game = readJson(path.join(dir, 'wing.game.json'), {});
  const tables = readJson(path.join(dir, 'tables.json'), {});
  return releaseFields(doc, project, game, tables);
}

/** A read-only comparison on demand, independent of every export and signature check. */
export function releaseOriginality(dir, templatesRoot, templateIds) {
  return compareTemplates(dir, templatesRoot, templateIds, { listing: releaseFields, iconSlot: ICON_SLOT });
}

function releaseFields(doc, project, game, tables) {
  const title = rowsOf(tables.strings).find(row => /^(?:game[._-]?)?title$/i.test(String(row?.id ?? ''))) || {};
  const name = both(doc.name, line, LIMITS.name);
  const summary = both(doc.summary, line, LIMITS.summary);
  const description = both(doc.description, page, LIMITS.description);
  const version = VERSION.test(String(doc.version ?? '')) ? String(doc.version) : '';
  return {
    version: version || '1.0.0',
    name: {
      zh: name.zh || line(title.zh || project.title || game.title, LIMITS.name),
      en: name.en || line(title.en, LIMITS.name)
    },
    summary: { zh: summary.zh || line(game.subtitle || game.summary, LIMITS.summary), en: summary.en },
    description,
    keywords: { zh: keywords(doc.keywords?.zh), en: keywords(doc.keywords?.en) },
    ...(project.egs === true || doc.egs?.enabled === true
      ? { egs: onlineSettings(doc.egs, true), egsRequired: project.egs === true }
      : {}),
    storeUrl: webUrl(doc.storeUrl),
    privacyContact: line(doc.privacyContact, LIMITS.contact),
    analyticsUrl: secureUrl(doc.analyticsUrl),
    servers: readableServers(doc.servers),
    pc: { post: doc.pc?.post !== false },
    mobile: { appId: doc.mobile?.appId ?? '', versionCode: doc.mobile?.versionCode ?? 1 },
    wechat: platform(doc.wechat),
    douyin: platform(doc.douyin),
    given: {
      version: Boolean(version),
      name: Boolean(name.zh && name.en),
      summary: Boolean(summary.zh && summary.en),
      description: Boolean(description.zh && description.en)
    }
  };
}

/** The fields of `release.json` the creator fills in the publish panel, which an agent's edit never takes away. */
const CREATOR_FIELDS = [
  'egs',
  'storeUrl',
  'privacyContact',
  'analyticsUrl',
  'servers',
  'wechat',
  'douyin',
  'mobile',
  'pc'
];

// A common subset of Java package names, Apple bundle identifiers and HarmonyOS bundle names.
const reserved = new Set(
  'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null'.split(
    ' '
  )
);
export function validateMobileIdentity({ appId, versionCode }) {
  if (
    appId !== '' &&
    (typeof appId !== 'string' ||
      appId.length < 7 ||
      appId.length > 96 ||
      !/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*){2,}$/.test(appId) ||
      appId.split('.').some(key => reserved.has(key)))
  )
    throw new Error(
      '应用标识需要 7 至 96 位，至少三段，每段由小写字母开头，可含数字，请避开 Java 关键字。例如 com.studio.game'
    );
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > 2100000000)
    throw new Error('构建号需要 1 至 2100000000 之间的整数');
  return { appId, versionCode };
}

const releaseRevision = release => createHash('sha256').update(JSON.stringify(release)).digest('hex');

// A whole form returned by GET carries a revision. The panel sends only its changed fields
// and their previous values so that an unrelated change in another window can still succeed.
function checkRelease(current, patch, expected) {
  const conflict = () => {
    throw Object.assign(new Error('上架信息已在其他窗口修改，请保留草稿，重新打开后核对。'), {
      status: 409,
      code: 'RELEASE_CONFLICT'
    });
  };
  if (patch.revision !== undefined && patch.revision !== releaseRevision(current)) conflict();
  if (expected === undefined) return;
  for (const [key, change] of Object.entries(patch)) {
    if (['name', 'summary', 'description', 'keywords', 'wechat', 'douyin', 'mobile'].includes(key)) {
      for (const field of Object.keys(change || {}))
        if (!isDeepStrictEqual(current[key]?.[field], expected?.[key]?.[field])) conflict();
    } else if (!isDeepStrictEqual(current[key] ?? null, expected?.[key] ?? null)) conflict();
  }
}

/** Validate a listing without touching the template or creating a copy. */
export function planRelease(dir, patch = {}, expected) {
  const before = projectBytes(dir, RELEASE_FILE);
  const doc = before === null ? {} : parseJson(before);
  const current = readRelease(dir);
  checkRelease(current, patch, expected);
  const next = { ...doc };
  if ('egs' in patch) next.egs = updateOnlineSettings(patch.egs, current.egsRequired);
  if ('mobile' in patch) next.mobile = validateMobileIdentity({ ...current.mobile, ...patch.mobile });
  // The richer look of a PC package is what a game has that says nothing of it.
  if ('pc' in patch) next.pc = patch.pc?.post === false ? { post: false } : undefined;
  if ('version' in patch) {
    const version = line(patch.version, 20);
    if (version && !VERSION.test(version)) throw new Error('版本号要写成 1.0.0 这样的三段数字');
    next.version = version || undefined;
  }
  if ('storeUrl' in patch) {
    const raw = line(patch.storeUrl, 400);
    const url = webUrl(raw);
    if (raw && !url) throw new Error('商店链接要以 https:// 开头');
    next.storeUrl = url || undefined;
  }
  if ('privacyContact' in patch) next.privacyContact = line(patch.privacyContact, LIMITS.contact) || undefined;
  if ('analyticsUrl' in patch) {
    const raw = line(patch.analyticsUrl, 400);
    const url = secureUrl(raw);
    if (raw && !url) throw new Error('数据上报地址要以 https:// 开头');
    next.analyticsUrl = url || undefined;
  }
  if ('servers' in patch) {
    const servers = gameServers(patch.servers);
    next.servers = servers.length ? servers : undefined;
  }
  for (const [key, read, max] of [
    ['name', line, LIMITS.name],
    ['summary', line, LIMITS.summary],
    ['description', page, LIMITS.description]
  ]) {
    if (!patch[key] || typeof patch[key] !== 'object') continue;
    const merged = { ...(doc[key] && typeof doc[key] === 'object' ? doc[key] : {}) };
    for (const lang of ['zh', 'en']) if (lang in patch[key]) merged[lang] = read(patch[key][lang], max) || undefined;
    next[key] = merged;
  }
  if (patch.keywords && typeof patch.keywords === 'object') {
    next.keywords = { ...(doc.keywords || {}) };
    for (const lang of ['zh', 'en']) if (lang in patch.keywords) next.keywords[lang] = keywords(patch.keywords[lang]);
  }
  for (const host of ['wechat', 'douyin']) {
    if (!patch[host] || typeof patch[host] !== 'object') continue;
    const merged = { ...(doc[host] && typeof doc[host] === 'object' ? doc[host] : {}) };
    for (const field of ['appId', 'rewardedAdUnit']) {
      if (!(field in patch[host])) continue;
      const raw = line(patch[host][field], 80);
      if (raw && !SAFE_ID.test(raw)) {
        throw new Error(
          `${host === 'wechat' ? '微信' : '抖音'}的${field === 'appId' ? ' AppID ' : '广告单元 ID '}只能有字母、数字、- 和 _`
        );
      }
      merged[field] = raw || undefined;
    }
    next[host] = merged;
  }
  return { before, after: projectJson(next) };
}

/** Publish only if the exact file read while validating is still current. */
export function writeRelease(dir, patch = {}, expected) {
  const change = planRelease(dir, patch, expected);
  commitProjectSync(dir, { kind: 'release', changes: { [RELEASE_FILE]: change } });
  return readRelease(dir);
}

/**
 * The `release.json` an agent wrote in its copy, with the fields only the creator fills kept as the game has them:
 * an agent writes the store page, never the ids a platform gave the creator. Returns the text to write.
 */
export function mergeAgentRelease(agentText, creatorText) {
  let agent = {};
  let creator = {};
  try {
    agent = parseJson(agentText) || {};
  } catch {
    return creatorText ?? agentText;
  }
  try {
    creator = creatorText ? parseJson(creatorText) || {} : {};
  } catch {}
  const merged = { ...agent };
  for (const field of CREATOR_FIELDS) {
    if (creator[field] !== undefined) merged[field] = creator[field];
    else delete merged[field];
  }
  return JSON.stringify(merged, null, 2) + '\n';
}

/** An icon lettered from the game's name: its first character on a colour drawn from the name, as an SVG. */
export function letteredIcon(name) {
  const text = String(name ?? '').trim() || '?';
  const glyph = [...text][0];
  let hash = 7;
  for (const char of text) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  const hue = hash % 360;
  const escaped = glyph.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">',
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">',
    `<stop offset="0" stop-color="hsl(${hue},58%,46%)"/><stop offset="1" stop-color="hsl(${(hue + 36) % 360},64%,18%)"/>`,
    '</linearGradient></defs>',
    '<rect width="512" height="512" rx="112" fill="url(#g)"/>',
    `<text x="256" y="256" dy="0.35em" text-anchor="middle" font-size="${/\p{Script=Han}/u.test(glyph) ? 280 : 300}" font-weight="700" font-family="'Noto Serif SC','Songti SC','SimSun',Georgia,serif" fill="#fff6e0">${escaped}</text>`,
    '</svg>'
  ].join('');
}

/**
 * The game's icon: the drawn picture of its `icon` slot (`app-icon` and `game-icon` too), else one lettered from its
 * name. `{ name, mime, bytes, drawn }`, `name` being `icon` with the picture's extension.
 */
export function gameIcon(dir, release = readRelease(dir)) {
  const file = iconFile(dir);
  if (file) {
    const ext = path.extname(file).toLowerCase();
    return { name: 'icon' + ext, mime: ICON_TYPES[ext], bytes: fs.readFileSync(file), drawn: true };
  }
  return {
    name: 'icon.svg',
    mime: 'image/svg+xml',
    bytes: Buffer.from(letteredIcon(release.name.zh || release.name.en)),
    drawn: false
  };
}

/**
 * The file of the game's drawn icon: the picture of its `icon` slot, else a picture named `icon` or `app-icon` in
 * `assets/` (an agent had drawn `assets/icon.png` without a slot for it); null without one.
 */
export function iconFile(dir) {
  const assets = path.resolve(dir, 'assets');
  const inAssets = rel => {
    const file = path.resolve(assets, ...String(rel).split('/'));
    return rel && ICON_TYPES[path.extname(file).toLowerCase()] && file.startsWith(assets + path.sep)
      ? projectFile(dir, path.relative(dir, file))
      : null;
  };
  for (const slot of rowsOf(readJson(path.join(dir, 'slots.json'), {}).slots)) {
    if (!ICON_SLOT.test(String(slot?.id ?? ''))) continue;
    const rel =
      typeof slot.url === 'string' && slot.url.includes('/assets/')
        ? slot.url.split('/assets/')[1]
        : typeof slot.file === 'string'
          ? slot.file.replace(/^assets\//, '')
          : '';
    const file = inAssets(rel);
    if (file) return file;
  }
  for (const base of ['icon', 'app-icon', 'app_icon']) {
    for (const ext of Object.keys(ICON_TYPES)) {
      const file = inAssets(base + ext);
      if (file) return file;
    }
  }
  return null;
}

/** What the game's code does that its privacy note must say: reach the network, or show ads. */
export function codeFacts(code) {
  const text = String(code ?? '');
  return {
    network:
      /\bfetch\s*\(|\bXMLHttpRequest\b|\bnew\s+WebSocket\b|\bsendBeacon\s*\(|\b(?:wx|tt)\.(?:request|connectSocket|uploadFile)\s*\(/.test(
        text
      ),
    ads: /\.commercial\.rewardedAd\s*\(/.test(text),
    location: /\bgeolocation\b/.test(text),
    motion: /device(?:orientation|motion)\b/.test(text)
  };
}

/** The ids and links the creator gives in the publish panel, as they are named there. */
const CREATOR_ASKS = [
  [release => !release.wechat.appId, '微信 AppID'],
  [release => !release.douyin.appId, '抖音 AppID'],
  [release => !release.storeUrl, '商店链接'],
  [release => !release.privacyContact, '隐私说明的联系方式']
];

/**
 * The creator's line about the stores, for a whole game: whether its store page is written in both languages, its
 * icon drawn and its screenshots kept, and what only the creator can fill before release.
 */
export function releaseLine(dir) {
  const release = readRelease(dir);
  const icon = gameIcon(dir, release);
  const listed = release.given.name && release.given.summary && release.given.description;
  const asks = CREATOR_ASKS.filter(([missing]) => missing(release)).map(([, label]) => label);
  return `- **上架**：商店介绍${listed ? '中英文齐全' : '还不完整'}，图标${icon.drawn ? '已画好' : '暂用游戏名的第一个字'}，截图 ${
    storeShots(dir).length
  } 张，都在源码包的 store/ 里${asks.length ? `；发布前请在「发布」里填写${asks.join('、')}` : ''}`;
}

/** What an exported game's boot carries of its release: its version, and the address of its reports when it has one. */
export function releaseBoot(release) {
  const problem = onlineProblem(release.egs);
  if (problem) throw new Error(problem);
  return {
    version: release.version,
    ...(release.egs ? { egs: endpoints(release.egs) } : {}),
    ...(release.analyticsUrl ? { analytics: { url: release.analyticsUrl } } : {})
  };
}

/** The game's privacy note in `lang`, saying only what its code does. */
export function privacyNote(release, facts = {}, lang = 'zh') {
  const zh = lang !== 'en';
  const name = (zh ? release.name.zh : release.name.en) || release.name.zh || release.name.en;
  const reports = release.analyticsUrl ? new URL(release.analyticsUrl).host : '';
  const lines = zh
    ? [
        `# 《${name}》隐私说明`,
        '',
        `适用版本：${release.version}`,
        '',
        '- 游戏的设置和存档只保存在你的设备上（浏览器的本地存储，或小游戏平台为本游戏提供的本地缓存），不会发送给任何人。',
        reports
          ? `- 游戏会把匿名的游玩记录发送到 ${reports}，用来改进游戏：到达的画面、游戏记下的时刻（如一关的开始和结束）、让游戏停下的错误，以及一个随机的会话编号和游戏的版本号。其中不含你的姓名、联系方式、位置或设备标识。`
          : null,
        facts.network
          ? '- 游戏会连接网络。发布前请在这里写明它发送什么、发给谁、为什么。'
          : reports
            ? null
            : `- 游戏不连接网络，不收集你的姓名、联系方式${facts.location ? '' : '、位置'}或设备标识。`,
        facts.location ? '- 经你同意后，游戏会读取设备的位置。发布前请在这里写明用来做什么。' : null,
        facts.ads
          ? '- 你选择观看时，游戏会播放平台的激励视频广告。广告由微信或抖音的广告平台提供，按平台自己的隐私政策处理数据。'
          : null,
        `- 联系方式：${release.privacyContact || '（发布前请填写）'}`
      ]
    : [
        `# ${name}: privacy`,
        '',
        `Version ${release.version}`,
        '',
        "- The game keeps its settings and saves on your device alone (the browser's local storage, or the local storage a mini-game platform gives it) and sends them to no one.",
        reports
          ? `- The game sends an anonymous record of play to ${reports} to improve the game: the screens reached, the moments the game notes (such as a level begun and ended), the errors that stop it, a random id of the session and the game's version. It holds no name, contact, location or device identifier.`
          : null,
        facts.network
          ? '- The game connects to the network. Before release, say here what it sends, to whom and why.'
          : reports
            ? null
            : `- The game does not connect to the network and collects no name, contact${facts.location ? '' : ', location'} or device identifier.`,
        facts.location
          ? '- When you allow it, the game reads the location of your device. Before release, say here what for.'
          : null,
        facts.ads
          ? "- When you choose to watch one, the game plays a rewarded video ad of its platform. The ads come from WeChat's or Douyin's ad platform, which handles data under its own privacy policy."
          : null,
        `- Contact: ${release.privacyContact || '(fill in before release)'}`
      ];
  return lines.filter(item => item !== null).join('\n') + '\n';
}

/** The game's store page in `lang`, as Markdown: name, summary, description, and what a store asks beside them. */
export function storeListing(release, lang = 'zh', { landscape = true, shots = [] } = {}) {
  const zh = lang !== 'en';
  const pick = value => (zh ? value.zh : value.en) || '';
  const words = zh ? release.keywords.zh : release.keywords.en;
  const sep = zh ? '：' : ': ';
  return (
    [
      `# ${pick(release.name) || release.name.zh}`,
      '',
      pick(release.summary) ||
        (zh ? '（一句话简介，发布前请填写）' : '(a one-line summary, to fill in before release)'),
      '',
      pick(release.description) ||
        (zh ? '（商店详细介绍，发布前请填写）' : '(the store description, to fill in before release)'),
      '',
      zh ? '## 上架信息' : '## For the store',
      '',
      `- ${zh ? '版本' : 'Version'}${sep}${release.version}`,
      `- ${zh ? '语言' : 'Languages'}${sep}${zh ? '简体中文、英语' : 'Simplified Chinese, English'}`,
      `- ${zh ? '屏幕方向' : 'Orientation'}${sep}${landscape ? (zh ? '横屏' : 'landscape') : zh ? '竖屏' : 'portrait'}`,
      words.length ? `- ${zh ? '关键词' : 'Keywords'}${sep}${words.join(zh ? '、' : ', ')}` : null,
      release.storeUrl ? `- ${zh ? '商店链接' : 'Store'}${sep}${release.storeUrl}` : null,
      `- ${zh ? '隐私说明' : 'Privacy'}${sep}${zh ? 'privacy.zh.md' : 'privacy.en.md'}`,
      shots.length
        ? `- ${zh ? '截图' : 'Screenshots'}${sep}${shots.map(shot => `screens/${shot.name}`).join(zh ? '、' : ', ')}`
        : null,
      `- ${zh ? '使用白鹭引擎 7 与 Egret Wing 制作' : 'Made with Egret Engine 7 and Egret Wing'}`
    ]
      .filter(item => item !== null)
      .join('\n')
      .replace(/：/g, zh ? '：' : ': ') + '\n'
  );
}

/** The pictures a game kept of its last playtest, in the order they were taken, for a store's screenshots. */
export function storeShots(dir) {
  const folder = path.join(dir, SHOTS_DIR);
  let names = [];
  try {
    names = fs.readdirSync(folder).filter(name => /\.png$/i.test(name) && projectFile(dir, path.join(SHOTS_DIR, name)));
  } catch {
    return [];
  }
  return names
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .slice(0, MAX_SHOTS)
    .map(name => ({ name, bytes: fs.readFileSync(path.join(folder, name)) }));
}

/**
 * Keeps the pictures of the last playtest under `from` (its studio's `playtest` folder) in the game at `to`, in place
 * of those it kept before: the pictures of play and of every screen, not the sheet of moments. Returns their count.
 */
export function keepShots(from, to) {
  const playtests = path.join(from, '.wing', 'studio', 'playtest');
  let latest = null;
  try {
    for (const entry of fs.readdirSync(playtests, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = path.join(playtests, entry.name);
      const pictures = fs.readdirSync(full).filter(name => /\.png$/i.test(name));
      if (!pictures.length) continue;
      const at = fs.statSync(full).mtimeMs;
      if (!latest || at > latest.at) latest = { full, at, pictures };
    }
  } catch {
    return 0;
  }
  if (!latest) return 0;
  const kept = latest.pictures.filter(name => !/^8-motion/i.test(name));
  const folder = path.join(to, SHOTS_DIR);
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  for (const name of kept) fs.copyFileSync(path.join(latest.full, name), path.join(folder, name));
  return kept.length;
}

/**
 * What still keeps the game from a store, each `{ target, text }` in Chinese for the creator: `all` for every export,
 * `wechat`, `douyin` and `playable` for one. `facts` is what the game's code does (`codeFacts`).
 */
export function releaseProblems(release, icon, facts = {}) {
  const problems = [];
  const all = text => problems.push({ target: 'all', text });
  const online = onlineProblem(release.egs);
  if (online) all(online);
  if (!release.name.en) all('还没有英文名');
  if (!release.given.summary) all('一句话简介还缺中文或英文');
  if (!release.given.description) all('商店详细介绍还缺中文或英文');
  if (!release.given.version) all('还没写版本号，导出时按 1.0.0');
  if (!icon?.drawn) all('还没有画好的图标（icon 槽位），导出时用游戏名的第一个字生成图标');
  if (!release.privacyContact) all('隐私说明里还没有联系方式');
  if (facts.network) all('游戏代码会联网，隐私说明需要写明发送了什么、发给谁');
  if (facts.location) all('游戏会读取位置，隐私说明需要写明用来做什么');
  for (const [host, label] of [
    ['wechat', '微信'],
    ['douyin', '抖音']
  ]) {
    const ids = release[host];
    if (!ids.appId) {
      problems.push({
        target: host,
        text:
          host === 'wechat'
            ? '没填微信 AppID：touristappid 仅用于本地预检。请填写小游戏测试号或正式 AppID 以使用开发者工具。'
            : `没填${label} AppID：testappid 可在抖音开发者工具的小游戏窗口预览或调试。上传版本需要有权限的小游戏 AppID。`
      });
    } else if (host === 'douyin' && !douyinGameId(ids.appId)) {
      problems.push({ target: host, text: '请核对抖音小游戏 AppID，通常为 tt 加 16 或 18 位小写十六进制字符。' });
    } else if (host === 'wechat' && !/^wx[0-9a-f]{16}$/i.test(ids.appId)) {
      problems.push({ target: host, text: '微信 AppID 一般是 wx 开头的 18 位字母和数字，请核对' });
    }
    if (facts.ads && !ids.rewardedAdUnit) {
      problems.push({ target: host, text: `游戏会播放激励视频，但没填${label}广告单元 ID：不放广告，奖励直接发放` });
    }
    const senses = [facts.motion && '方向和加速度', facts.location && '位置'].filter(Boolean).join('、');
    if (senses) {
      const text = `游戏会读取手机的${senses}：请在${label}小游戏后台写进隐私保护指引，并按后台的提示开通相应的接口`;
      problems.push({ target: host, text });
    }
  }
  if (!release.storeUrl) problems.push({ target: 'playable', text: '没填商店链接：试玩广告的下载按钮没有去处' });
  return problems;
}

/** The web app manifest of the game, so that a phone can add it to its home screen. */
export function webManifest(release, icon, { landscape = true, lang = 'zh' } = {}) {
  const zh = lang !== 'en';
  const name = (zh ? release.name.zh : release.name.en) || release.name.zh || release.name.en;
  return {
    name,
    short_name: [...name].slice(0, 12).join(''),
    description: (zh ? release.summary.zh : release.summary.en) || release.summary.zh || '',
    lang: zh ? 'zh-CN' : 'en',
    version: release.version,
    start_url: './',
    scope: './',
    display: 'fullscreen',
    orientation: landscape ? 'landscape' : 'portrait',
    background_color: '#0B141B',
    theme_color: '#0B141B',
    icons: [
      {
        src: './' + icon.name,
        sizes: icon.mime === 'image/svg+xml' ? 'any' : '512x512',
        type: icon.mime,
        purpose: 'any'
      }
    ]
  };
}

/**
 * The files of the game's store kit, under `store/`: its page and privacy note in both languages, its icon, and the
 * pictures of its last playtest as screenshots.
 */
export function storeKit(
  dir,
  { release = readRelease(dir), icon = gameIcon(dir, release), facts = {}, landscape = true } = {}
) {
  const shots = storeShots(dir);
  const files = {
    'store/listing.zh.md': Buffer.from(storeListing(release, 'zh', { landscape, shots })),
    'store/listing.en.md': Buffer.from(storeListing(release, 'en', { landscape, shots })),
    'store/privacy.zh.md': Buffer.from(privacyNote(release, facts, 'zh')),
    'store/privacy.en.md': Buffer.from(privacyNote(release, facts, 'en')),
    ['store/' + icon.name]: icon.bytes
  };
  for (const shot of shots) files['store/screens/' + shot.name] = shot.bytes;
  return files;
}

/** The code of the game in `dir` as written: `game.mjs` and its modules under `src/`, for what a privacy note says. */
export function gameCode(dir) {
  const texts = [];
  const read = file => {
    try {
      texts.push(fs.readFileSync(file, 'utf8'));
    } catch {}
  };
  read(path.join(dir, 'game.mjs'));
  const walk = (folder, depth) => {
    let entries = [];
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory() && depth < 6) walk(full, depth + 1);
      else if (entry.isFile() && /\.(?:[cm]?js|m?ts)$/i.test(entry.name) && !/\.d\.ts$/i.test(entry.name)) read(full);
    }
  };
  walk(path.join(dir, 'src'), 0);
  return texts.join('\n');
}

/** The servers that the code of a game names, where it has a network, as origins: each text that starts with one. */
export function namedServers(dir) {
  const code = gameCode(dir);
  if (!codeFacts(code).network) return [];
  const origins = [...code.matchAll(/['"\x60]((?:https?|wss?):\/\/[^'"\x60\s/?#]+)/gi)]
    .map(hit => (URL.canParse(hit[1]) ? new URL(hit[1]).origin : ''))
    // The names of SVG and the like are no servers.
    .filter(origin => origin && !/^https?:\/\/www\.w3\.org$/.test(origin));
  return [...new Set(origins)];
}

/**
 * The servers that the game's code names and its native package would not reach, each with why, for its author to hear
 * of as it is packed.
 */
export function unlistedServers(dir) {
  const listed = projectServers(dir);
  return namedServers(dir)
    .filter(server => !listed.includes(server))
    .map(server => ({
      server,
      reason: /^(?:https|wss):/.test(server)
        ? '没有写进「发布」面板的服务器地址，游戏在包里连不上它。'
        : '安装包只能连接 https:// 和 wss:// 开头的服务器。'
    }));
}

/**
 * What the publish panel shows of the game in `dir`: its release, its icon (as a data address, and whether it was
 * drawn), the screenshots it kept, and what still keeps it from a store.
 */
export function releaseState(dir, release = readRelease(dir)) {
  const icon = gameIcon(dir, release),
    problems = releaseProblems(release, icon, codeFacts(gameCode(dir)));
  try {
    for (const { server, reason } of unlistedServers(dir))
      problems.push({ target: 'native', text: `${server} ${reason}` });
  } catch (error) {
    problems.push({ target: 'all', text: error.message });
  }
  return {
    release: { ...release, revision: releaseRevision(release) },
    icon: { name: icon.name, drawn: icon.drawn, src: `data:${icon.mime};base64,${icon.bytes.toString('base64')}` },
    shots: storeShots(dir).map(shot => shot.name),
    problems
  };
}
