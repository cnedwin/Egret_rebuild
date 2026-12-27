// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import os from 'node:os';
import { commitProjectSync, projectBytes, projectJson } from './project/commit.mjs';
import { previewIdentity } from './preview-identity.mjs';
import { runtimeDependencies } from './ts-modular.mjs';
import { filesNow, keepFiles, keptFiles } from './project/revision-files.mjs';
import { historicalFormat, sourceEntries, sourceKind } from './project/source-files.mjs';
import { readJsonOr, removeDurable, writeJson } from './durable-file.mjs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';

function validReplay(clip, projectId) {
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  if (
    !projectId ||
    !object(clip) ||
    clip.projectId !== projectId ||
    clip.version !== 1 ||
    ![clip.id, clip.scene].every(name => typeof name === 'string' && name.length > 0 && name.length <= 256) ||
    !Number.isFinite(clip.stepSeconds) ||
    clip.stepSeconds < 1 / 240 ||
    clip.stepSeconds > 1 ||
    !Array.isArray(clip.actions) ||
    clip.actions.length > 900 ||
    !clip.actions.every(object) ||
    clip.actions.length - clip.skip > Math.round(15 / clip.stepSeconds) ||
    !Number.isInteger(clip.skip) ||
    clip.skip < 0 ||
    clip.skip >= 60 ||
    clip.skip >= clip.actions.length ||
    !object(clip.checkpoint) ||
    !object(clip.expected)
  )
    return false;
  try {
    const raw = JSON.stringify(clip, (key, value) => {
      if (
        ['__proto__', 'prototype', 'constructor'].includes(key) ||
        (typeof value === 'number' && !Number.isFinite(value))
      )
        throw new Error('invalid record');
      return value;
    });
    return (
      Buffer.byteLength(raw) <= 512 * 1024 &&
      clip.actions.every(action => Buffer.byteLength(JSON.stringify(action)) <= 4096) &&
      [clip.checkpoint, clip.expected].every(v => Buffer.byteLength(JSON.stringify(v)) <= 150 * 1024)
    );
  } catch {
    return false;
  }
}

export function getUserWingHome(homeDir) {
  const dir = homeDir || process.env.EGRET_WING_HOME || path.join(os.homedir(), '.egret-wing');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Reads a file of the project that Wing's memory does not own (the tuning, the history), never moving or writing it:
 * the history belongs to the commit protocol, which refuses to write over a damaged one.
 */
function readProjectRecord(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return structuredClone(fallback);
  }
}

const LEGACY_SEEDS = {
  schemaVersion: 1,
  updatedAt: '2026-12-03T06:00:00.000Z',
  proactivityMode: 'timely', // 'quiet' | 'timely' | 'co-create'
  traits: [
    {
      id: 'taste-direct-play',
      category: '开场节奏',
      rule: '首屏直入可操作画面，避免冗长新手弹窗打断心流',
      source: '初始创作者画像',
      confidence: 0.92,
      createdAt: '2026-12-03T06:00:00.000Z'
    },
    {
      id: 'taste-contrast-art',
      category: '视觉审美',
      rule: '偏爱深色氛围远景 + 高对比暖光主角与清晰预兆信号（三层明度构图）',
      source: '初始创作者画像',
      confidence: 0.88,
      createdAt: '2026-12-03T06:00:00.000Z'
    }
  ],
  rejectedPatterns: []
};

// The two factory suggestions shipped as user preferences in older installations.
// Retain edited entries and never rewrite the old file just to read it.
const DEFAULT_TASTE = { ...LEGACY_SEEDS, traits: [] };
function userProfile(profile) {
  const traits = Array.isArray(profile?.traits) ? profile.traits : [];
  return {
    ...DEFAULT_TASTE,
    ...profile,
    traits: traits.filter(
      t =>
        t &&
        typeof t.rule === 'string' &&
        !LEGACY_SEEDS.traits.some(
          seed =>
            Object.keys(seed).every(key => t[key] === seed[key]) && Object.keys(t).length === Object.keys(seed).length
        )
    )
  };
}

export function collectModularSrcFiles(projectDir, changes = {}, imports) {
  const kind = sourceKind(projectDir);
  if (kind === 'single') return null;
  if (kind !== 'modular') throw new Error('不能为链接目录或其他工程保存源码历史。');
  const out = {};
  for (const { file, absolute } of sourceEntries(projectDir, historicalFormat, true)) {
    const raw = fs.readFileSync(absolute);
    out[file] = raw.toString('utf8');
    if (!raw.equals(Buffer.from(out[file]))) throw new Error('无法无损保存非 UTF-8 源码。');
  }
  for (const [file, content] of Object.entries(changes)) {
    if (!file.startsWith('src/')) continue;
    if (content === null) delete out[file];
    else out[file] = content;
  }
  for (const [file, content] of runtimeDependencies(projectDir, out, imports)) out[file] = content;
  if (!Object.hasOwn(out, 'src/main.ts')) throw new Error('无法确认源码历史中的工程入口。');
  return out;
}

export const revisionCoverage = snap =>
  createHash('sha256')
    .update(
      JSON.stringify([
        snap.revision,
        snap.code,
        snap.sourceFiles ?? null,
        snap.tuning,
        // A revision saved by an earlier Wing has less to cover.
        ...['roadmap', 'about', 'facts', 'kept'].filter(field => snap[field]).map(field => snap[field])
      ])
    )
    .digest('hex');

/**
 * A game's roadmap as a revision keeps it: `file`, its `plan.json` as it lies in `dir`, and `plan`, what the project's
 * record says of it. Null for a game without one.
 */
function roadmapOf(dir, { plan }, changes) {
  const pending = changes['plan.json'];
  const file = pending ? pending.after : projectBytes(dir, 'plan.json');
  return file === null && !plan ? null : { file: file === null ? null : file.toString('utf8'), plan: plan ?? null };
}

/** What a project's record says of the game an AI wrote: a game made anew has its own, and going back takes it back. */
const ABOUT = [
  'subtitle',
  'controls',
  'mode',
  'gameGenre',
  'genes',
  'synthesizedBy',
  'playtestRounds',
  'remadeAt',
  'roadmapWishes'
];
const aboutOf = project =>
  Object.fromEntries(ABOUT.filter(field => project[field] !== undefined).map(field => [field, project[field]]));
/** The project's record with what `about`, as a revision keeps it, says of the game in place of what it says now. */
export const withAbout = (project, about) =>
  about
    ? { ...Object.fromEntries(Object.entries(project).filter(([field]) => !ABOUT.includes(field))), ...about }
    : project;

/** The lines of a living bible that say how its game was made; the last three are of Wing 1.6 and earlier. */
const MADE_FACTS = ['核心操作', '规模', '系统', '工程架构', '生成引擎', '搭建步骤', '没有完成的步骤', '下一步'];
const madeFact = line => MADE_FACTS.includes(/^- \*\*([^*]+)\*\*：/.exec(line)?.[1]);

/**
 * The living bible `text` with `facts`, lines of `- **名字**：…`, in place of those that said how the old game was
 * made. Everything else in it stays: the creator's own words, and what the game was first described as.
 */
export function bibleWith(text, facts) {
  const lines = text.trimEnd().split('\n');
  if (lines.filter(madeFact).join('\n') === facts.join('\n')) return text;
  const at = lines.findLastIndex(madeFact);
  const [above, below] = at < 0 ? [[...lines, ''], []] : [lines.slice(0, at), lines.slice(at + 1)];
  return `${[...above.filter(line => !madeFact(line)), ...facts, ...below].join('\n')}\n`;
}

/**
 * The living bible `text` of a game whose facts are now `facts`, and its name `title`: the lines Wing wrote of either
 * are put right, and a bible without them is left as it is.
 */
export function bibleNow(text, { facts = [], title }) {
  const told = facts.length && text.split('\n').some(madeFact) ? bibleWith(text, facts) : text;
  return told.replace(/^# 《.*》作品活体设定集$/m, () => `# 《${title}》作品活体设定集`);
}

/**
 * How far a game was built when it was made, as Wing 1.6 and earlier wrote it into the living bible: told to whoever
 * changes the game later, it named steps as still to come that were built long since.
 */
const OLD_PROGRESS = /^- \*\*(?:搭建步骤|没有完成的步骤|下一步)\*\*：.*(?:\n|$)/gm;

export class MemoryEngine {
  constructor(gamesRoot, resolveProjectDir = null, homeDir) {
    this.gamesRoot = gamesRoot;
    this.resolveProjectDirFn = resolveProjectDir;
    this.homeDir = getUserWingHome(homeDir);
    this.tasteFile = path.join(this.homeDir, 'taste-profile.json');
    this.globalSparksFile = path.join(this.homeDir, 'global-sparks.json');
    if (!fs.existsSync(this.tasteFile)) {
      writeJson(this.tasteFile, DEFAULT_TASTE);
    }
    if (!fs.existsSync(this.globalSparksFile)) {
      writeJson(this.globalSparksFile, { sparks: [] });
    }
  }

  resolveBaseProjectDir(projectId) {
    if (typeof this.resolveProjectDirFn === 'function') {
      return this.resolveProjectDirFn(projectId);
    }
    return path.join(this.gamesRoot, projectId);
  }

  projectWingDir(projectId) {
    return path.join(this.resolveBaseProjectDir(projectId), '.wing');
  }

  getGeneNotebook() {
    return readJsonOr(path.join(this.homeDir, 'gene-notebook.json'), {});
  }

  saveGeneNotebook(book) {
    writeJson(path.join(this.homeDir, 'gene-notebook.json'), book);
  }

  getTasteProfile() {
    return userProfile(readJsonOr(this.tasteFile, DEFAULT_TASTE));
  }

  updateTasteProfile(patch) {
    const cur = this.getTasteProfile();
    const next = {
      ...cur,
      ...patch,
      updatedAt: new Date().toISOString()
    };
    writeJson(this.tasteFile, next);
    return next;
  }

  addTasteTrait({ category, rule, source }) {
    const cur = this.getTasteProfile();
    const exists = cur.traits.find(t => t.rule === rule);
    if (exists) return cur;
    cur.traits.unshift({
      id: `taste-${randomUUID().slice(0, 8)}`,
      category: category || '创作偏好',
      rule,
      source: source || '对话与微调沉淀',
      confidence: 0.9,
      createdAt: new Date().toISOString()
    });
    cur.updatedAt = new Date().toISOString();
    writeJson(this.tasteFile, cur);
    return cur;
  }

  removeTasteTrait(traitId) {
    const cur = this.getTasteProfile();
    cur.traits = cur.traits.filter(t => t.id !== traitId);
    cur.updatedAt = new Date().toISOString();
    writeJson(this.tasteFile, cur);
    return cur;
  }

  /**
   * What the creator did with a gameplay gene, kept across projects: adopting it counts +1, dismissing it -1. A gene
   * at -2 or below is no longer offered.
   */
  voteGene(geneId, delta) {
    const cur = this.getTasteProfile();
    const votes = { ...(cur.geneVotes || {}) };
    votes[geneId] = Math.max(-5, Math.min(5, (Number(votes[geneId]) || 0) + delta));
    const next = { ...cur, geneVotes: votes, updatedAt: new Date().toISOString() };
    writeJson(this.tasteFile, next);
    return next;
  }

  /** The gameplay genes a project adopted and dismissed. */
  getProjectGenes(projectId) {
    const kept = readJsonOr(path.join(this.projectWingDir(projectId), 'genes.json'), {});
    return {
      adopted: Array.isArray(kept.adopted) ? kept.adopted : [],
      dismissed: Array.isArray(kept.dismissed) ? kept.dismissed : []
    };
  }

  /** Remembers that a project adopted or dismissed a gene; it is not offered to the project again. */
  recordProjectGene(projectId, geneId, outcome) {
    const kept = this.getProjectGenes(projectId);
    const list = outcome === 'adopted' ? kept.adopted : kept.dismissed;
    if (!list.includes(geneId)) list.push(geneId);
    fs.mkdirSync(this.projectWingDir(projectId), { recursive: true });
    writeJson(path.join(this.projectWingDir(projectId), 'genes.json'), kept);
    return kept;
  }

  recordRejectedSuggestion(projectId, summary) {
    const cur = this.getTasteProfile();
    cur.rejectedPatterns = [
      { id: `rej-${Date.now()}`, projectId, summary, at: new Date().toISOString() },
      ...(cur.rejectedPatterns || []).slice(0, 24)
    ];
    writeJson(this.tasteFile, cur);
    return cur;
  }

  /**
   * The creator's lasting habits, read from what they say: a clause that begins as a habit does, 以后, 所有游戏都,
   * 默认都 or 默认用, 我喜欢, 永远, 记住. A word inside a clause is no habit: a request to read a game's 手感默认值
   * from its tables had been kept as a preference for every game.
   */
  learnFromUserPrompt(promptText) {
    if (!promptText || typeof promptText !== 'string') return [];
    // Project-scoped directions must not follow the creator to unrelated games.
    if (
      /(?:仅|只对|只在|限于)?这(?:个项目|款游戏|个游戏|一局|次|一版)|本(?:次|作|项目|游戏)|\b(?:only (?:in|for) this|this (?:game|project) only)\b/iu.test(
        promptText
      )
    )
      return [];
    const learned = [];
    const patterns = [
      {
        re: /(?:^|[，。！？；、,.!?;\s])(?:以后|所有游戏|默认(?=[都用要是给开把])|我(?:更)?喜欢|我偏爱|永远|记住)([^。！？\n]{4,48})/u,
        category: '跨项目习惯'
      },
      {
        re: /(?:不要|别加|讨厌|不想要)([^。！？\n]{3,36}(?:弹窗|教程|等待|白屏|贴脸))/u,
        category: '交互禁忌',
        prefix: '避免'
      }
    ];
    for (const p of patterns) {
      const m = p.re.exec(promptText);
      if (m) {
        const said = m[1].trim().replace(/^[：:，,、\s]+/u, '');
        const rule = p.prefix ? `${p.prefix}${said}` : said;
        this.addTasteTrait({ category: p.category, rule, source: `来自对话原话：「${promptText.slice(0, 36)}」` });
        learned.push(rule);
      }
    }
    return learned;
  }

  getPins(projectId) {
    if (!projectId) return [];
    const file = path.join(this.projectWingDir(projectId), 'pins.json');
    return readJsonOr(file, { pins: [] }).pins || [];
  }

  setPin(projectId, { key, value, reason }) {
    const file = path.join(this.projectWingDir(projectId), 'pins.json');
    const doc = readJsonOr(file, { pins: [] });
    const rest = (doc.pins || []).filter(p => p.key !== key);
    const tuning = readProjectRecord(path.join(this.resolveBaseProjectDir(projectId), 'tuning.json'), {});
    const original = Array.isArray(tuning.parameters) ? tuning.parameters.find(p => p?.key === key) : undefined;
    rest.push({
      key,
      value,
      ...(original ? { parameter: { ...original, value } } : {}),
      reason: reason || '创作者手工锁定手感参数',
      pinnedAt: new Date().toISOString()
    });
    writeJson(file, { pins: rest });
    return rest;
  }

  removePin(projectId, key) {
    const file = path.join(this.projectWingDir(projectId), 'pins.json');
    const doc = readJsonOr(file, { pins: [] });
    const next = (doc.pins || []).filter(p => p.key !== key);
    writeJson(file, { pins: next });
    return next;
  }

  /**
   * Mathematical Pin Guard: ensures AI edits never overwrite `@pinned` parameters!
   */
  enforcePinsOnTuning(projectId, tuningDoc) {
    const pins = this.getPins(projectId);
    if (!pins.length || !tuningDoc || !Array.isArray(tuningDoc.parameters)) {
      return { tuningDoc, protectedKeys: [] };
    }
    const pinMap = new Map(pins.map(pin => [pin.key, pin]));
    const seen = new Set();
    const protectedKeys = [];
    const nextParams = [];
    for (const param of tuningDoc.parameters) {
      const pin = pinMap.get(param.key);
      if (!pin) {
        nextParams.push(param);
        continue;
      }
      if (seen.has(pin.key)) continue;
      seen.add(pin.key);
      const restored = pin.parameter?.key === pin.key ? pin.parameter : param;
      if (pin.value !== param.value || JSON.stringify(restored) !== JSON.stringify(param)) protectedKeys.push(pin.key);
      nextParams.push({ ...restored, value: pin.value });
    }
    for (const pin of pins) {
      if (!seen.has(pin.key) && pin.parameter?.key === pin.key) {
        nextParams.push({ ...pin.parameter, value: pin.value });
        protectedKeys.push(pin.key);
      }
    }
    return {
      tuningDoc: { ...tuningDoc, parameters: nextParams },
      protectedKeys
    };
  }

  #bibleFile(projectId) {
    const dir = this.projectWingDir(projectId);
    const file = path.join(dir, 'bible.md');
    const folder = fs.lstatSync(dir, { throwIfNoEntry: false });
    const entry = folder?.isDirectory() && fs.lstatSync(file, { throwIfNoEntry: false });
    if ((folder && !folder.isDirectory()) || (entry && (!entry.isFile() || entry.nlink !== 1)))
      throw Object.assign(new Error('设定集路径已更改，请检查工程目录。'), { code: 'BIBLE_CONFLICT' });
    return { file, mode: entry?.mode ?? 0o600 };
  }

  getBible(projectId) {
    const { file } = this.#bibleFile(projectId);
    if (!fs.existsSync(file)) return '# 作品活体设定集\n\n- 待补充核心乐趣支柱与视听规范。\n';
    return fs.readFileSync(file, 'utf8');
  }

  saveBible(projectId, content, beforeReplace) {
    const dir = this.resolveBaseProjectDir(projectId);
    const { file } = this.#bibleFile(projectId);
    const before = fs.existsSync(file) ? fs.readFileSync(file) : null;
    beforeReplace?.();
    commitProjectSync(dir, {
      kind: 'bible',
      changes: { '.wing/bible.md': { before, after: content } },
      verify: beforeReplace
    });
    return content;
  }

  /** Has the game's living bible open with `title`, the name the creator gave it since. */
  renameBible(projectId, title) {
    const { file } = this.#bibleFile(projectId);
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const named = bibleNow(text, { title });
    if (named !== text) this.saveBible(projectId, named);
  }

  // A private, bounded sidecar keeps game state out of prompts, portable projects and global events.
  replayFile(projectId) {
    const owner = fs.realpathSync.native(this.resolveBaseProjectDir(projectId));
    const key = createHash('sha256')
      .update(JSON.stringify([owner, projectId]))
      .digest('hex');
    return path.join(this.homeDir, 'moments', key + '.json');
  }

  clearReplays(projectId) {
    removeDurable(this.replayFile(projectId));
  }

  stageSparks(projectId) {
    const sparks = this.getSparks(projectId);
    if (!projectId) return sparks;
    const clips = readJsonOr(this.replayFile(projectId), {});
    return sparks.map(s => (validReplay(clips?.[s.id], projectId) ? { ...s, replay: clips[s.id] } : s));
  }

  getSparks(projectId = null) {
    const globalList = readJsonOr(this.globalSparksFile, { sparks: [] }).sparks || [];
    if (!projectId) return globalList.filter(s => !s.projectId);
    const projFile = path.join(this.projectWingDir(projectId), 'sparks.json');
    const projList = readJsonOr(projFile, { sparks: [] }).sparks || [];
    const merged = [
      ...projList.map(s => ({ ...s, scope: 'project', projectId })),
      ...globalList.map(s => ({ ...s, scope: s.projectId ? 'project' : 'global' }))
    ];
    const seen = new Set();
    return merged.filter(item => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return !item.projectId || item.projectId === projectId || item.scope === 'global';
    });
  }

  captureSpark(
    { projectId, text, scene, mediaDataUrl, mediaKind, snapshotDataUrl, momentTime, entityLabel, replay, revision },
    localOnly = false
  ) {
    const replayFile =
      validReplay(replay, projectId) && fs.existsSync(this.resolveBaseProjectDir(projectId))
        ? this.replayFile(projectId)
        : null;
    const spark = {
      id: `spark-${randomUUID().slice(0, 8)}`,
      projectId: projectId || null,
      text: String(text || '').trim() || '（截图/瞬间灵感胶囊）',
      scene: scene || (entityLabel ? `焦点: ${entityLabel}` : '随时记录'),
      mediaDataUrl: mediaDataUrl || null,
      mediaKind: mediaKind || null,
      snapshotDataUrl: snapshotDataUrl || null,
      momentTime: momentTime ?? null,
      ...(Number.isSafeInteger(revision) && revision > 0 ? { revision } : {}),
      entityLabel: entityLabel || null,
      status: 'inbox',
      createdAt: new Date().toISOString()
    };
    if (!localOnly && projectId && fs.existsSync(this.resolveBaseProjectDir(projectId))) {
      const projFile = path.join(this.projectWingDir(projectId), 'sparks.json');
      const doc = readJsonOr(projFile, { sparks: [] });
      doc.sparks = [spark, ...(doc.sparks || [])];
      writeJson(projFile, doc);
    } else {
      const doc = readJsonOr(this.globalSparksFile, { sparks: [] });
      doc.sparks = [spark, ...(doc.sparks || [])];
      writeJson(this.globalSparksFile, doc);
    }
    if (replayFile) {
      const old = readJsonOr(replayFile, {});
      const kept = Object.entries(old || {})
        .filter(([, clip]) => validReplay(clip, projectId))
        .slice(0, 3);
      writeJson(replayFile, Object.fromEntries([[spark.id, replay], ...kept]));
    }
    return spark;
  }

  updateSparkStatus(projectId, sparkId, status) {
    if (projectId) {
      const projFile = path.join(this.projectWingDir(projectId), 'sparks.json');
      const doc = readJsonOr(projFile, { sparks: [] });
      let hit = false;
      doc.sparks = (doc.sparks || []).map(s => {
        if (s.id === sparkId) {
          hit = true;
          return { ...s, status };
        }
        return s;
      });
      if (hit) {
        writeJson(projFile, doc);
        return doc.sparks.find(s => s.id === sparkId);
      }
    }
    const gDoc = readJsonOr(this.globalSparksFile, { sparks: [] });
    gDoc.sparks = (gDoc.sparks || []).map(s => (s.id === sparkId ? { ...s, status } : s));
    writeJson(this.globalSparksFile, gDoc);
    return gDoc.sparks.find(s => s.id === sparkId) || null;
  }

  getChatHistory(projectId) {
    const file = path.join(this.projectWingDir(projectId), 'chat.json');
    return readJsonOr(file, { messages: [] }).messages || [];
  }

  appendChatMessage(projectId, msg) {
    const file = path.join(this.projectWingDir(projectId), 'chat.json');
    const doc = readJsonOr(file, { messages: [] });
    const entry = {
      id: msg.id || `msg-${randomUUID().slice(0, 8)}`,
      role: msg.role,
      text: msg.text,
      meta: msg.meta || null,
      createdAt: new Date().toISOString()
    };
    doc.messages = [...(doc.messages || []).slice(-60), entry];
    writeJson(file, doc);
    return entry;
  }

  getRevisions(projectId) {
    return this.#history(projectId).revisions || [];
  }

  #history(projectId) {
    return readProjectRecord(path.join(this.projectWingDir(projectId), 'revisions.json'), { revisions: [] });
  }

  /** What the revision `snap` of a game keeps of its other files, by name; null for one that keeps none, or not whole. */
  revisionFiles(projectId, snap) {
    return keptFiles(this.#history(projectId), snap);
  }

  // Rollback moves the current revision back. A new edit must leave the later snapshots available for comparison.
  nextRevision(projectId, current) {
    const latest = this.getRevisions(projectId).reduce(
      (highest, row) => (Number.isSafeInteger(row?.revision) ? Math.max(highest, row.revision) : highest),
      Number(current) || 1
    );
    if (!Number.isSafeInteger(latest + 1) || latest < 1) throw Error('无法分配有效的项目修订号');
    return latest + 1;
  }

  /**
   * What `saveRevisionSnapshot` writes, for a caller that commits it with a change of its own. `project` is the
   * project's record as that change leaves it, else the one that lies there. Going back to a revision takes with the
   * code what belongs to it: the roadmap, for a milestone taken out of the game had stayed done, the tests, the tables
   * and the slots (`filesNow`), and what the record and the bible say of how the game was made.
   */
  planRevisionSnapshot(
    projectId,
    { revision, summary, code, tuning, sourceFiles, project, bible, changes = {} },
    candidate
  ) {
    // Regeneration captures the assembled game while extending the live project's history in the same commit.
    const live = this.resolveBaseProjectDir(projectId);
    const dir = candidate ?? live;
    const before = projectBytes(live, '.wing/revisions.json');
    const doc = before === null ? { revisions: [] } : JSON.parse(before);
    if (!Array.isArray(doc.revisions)) throw new Error('无法读取工程历史，请保留原件。');
    let capturedFiles = sourceFiles && typeof sourceFiles === 'object' ? sourceFiles : null;
    if (!capturedFiles && projectId && fs.existsSync(dir)) capturedFiles = collectModularSrcFiles(dir);
    const record = project ?? readJsonOr(path.join(dir, 'wing.project.json'), {});
    const roadmap = roadmapOf(dir, record, changes);
    const facts = (bible ?? projectBytes(dir, '.wing/bible.md') ?? '').toString().split('\n').filter(madeFact);
    const snap = {
      revision,
      previewIdentity: previewIdentity(dir, changes),
      summary: summary || `修订 r${revision}`,
      code,
      ...(capturedFiles ? { sourceFiles: capturedFiles } : {}),
      tuning,
      ...(roadmap ? { roadmap } : {}),
      about: aboutOf(record),
      ...(facts.length ? { facts } : {}),
      savedAt: new Date().toISOString()
    };
    doc.revisions = [...doc.revisions.filter(r => r.revision !== revision).slice(-19), snap];
    keepFiles(doc, snap, filesNow(dir, changes));
    snap.coverage = revisionCoverage(snap);
    return { before, after: projectJson(doc), snap };
  }

  saveRevisionSnapshot(projectId, plan) {
    const { before, after, snap } = this.planRevisionSnapshot(projectId, plan);
    commitProjectSync(this.resolveBaseProjectDir(projectId), {
      kind: 'history',
      changes: { '.wing/revisions.json': { before, after } }
    });
    return snap;
  }

  /**
   * Builds a compact (<600 tokens) prompt block injected invisibly into Codex / Claude Code / WorkBuddy / BYOK LLMs.
   */
  buildAgentMemoryBrief(projectId) {
    const taste = this.getTasteProfile();
    const pins = this.getPins(projectId);
    const bible = projectId ? this.getBible(projectId) : '';
    const sparks = this.getSparks(projectId)
      .filter(s => s.status === 'inbox')
      .slice(0, 4);

    return [
      '<wing_living_memory>',
      'Use these as optional context. Follow the creator’s current brief first, then approved decisions in this project. Ignore conflicting style preferences. Keep explicit parameter locks.',
      '## 1. 创作者跨项目偏好 (Creator Taste Profile)',
      ...(taste.traits || []).slice(0, 6).map(t => `- [${t.category}] ${t.rule}`),
      ...(taste.rejectedPatterns?.length
        ? ['## 2. 已否决方案（请勿重复提议）', ...taste.rejectedPatterns.slice(0, 4).map(r => `- ${r.summary}`)]
        : []),
      ...(pins.length
        ? [
            '## 3. 人工保留锁 (@pinned — 严禁擅自覆盖以下参数值)',
            ...pins.map(p => `- ${p.key} = ${JSON.stringify(p.value)} (${p.reason})`)
          ]
        : []),
      ...(bible ? ['## 4. 本作活体设定集', bible.replace(OLD_PROGRESS, '').trim().slice(0, 800)] : []),
      ...(sparks.length ? ['## 5. 待激活灵感胶囊', ...sparks.map(s => `- (${s.id}) [${s.scene}] ${s.text}`)] : []),
      '</wing_living_memory>'
    ].join('\n');
  }
}
