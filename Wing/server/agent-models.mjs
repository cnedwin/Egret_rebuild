// SPDX-License-Identifier: Apache-2.0
// The model and the effort of thought a local agent works with, phase by phase. Wing had passed Codex neither, so
// Codex worked with the model and effort of its own settings: every game a benchmark made was written by a model its
// list calls the previous generation, at the lowest effort it has.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * The phases of a studio's work: `plan` reads the engine and writes the design and the plan, `build` builds a
 * milestone or an edit, `fix` answers what Wing found (the engine's declarations, the art slots, a playtest, a test).
 */
export const AGENT_PHASES = ['plan', 'build', 'fix', 'review'];

/** The efforts each agent takes, from least to most. */
export const AGENT_EFFORTS = {
  codex: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
  claude: ['low', 'medium', 'high', 'xhigh', 'max']
};

/** The effort of each phase unless the creator chose another: most where the game is designed, least for a fix. */
export const DEFAULT_EFFORTS = { plan: 'xhigh', build: 'high', fix: 'medium', review: 'high' };

/** The models Claude Code names by alias, its latest of each family. */
export const CLAUDE_MODELS = [
  { slug: 'fable', name: 'Fable', description: 'Claude Code 的最新最强模型' },
  { slug: 'opus', name: 'Opus', description: 'Claude Code 的最新 Opus 模型' },
  { slug: 'sonnet', name: 'Sonnet', description: 'Claude Code 的最新 Sonnet 模型，更快' }
];

/** Where Codex keeps its own files. */
export function codexHome() {
  return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

/** The models Codex lists for this account, from the list it keeps, with the efforts each takes; [] without one. */
export function codexModels(home = codexHome()) {
  try {
    const cache = JSON.parse(fs.readFileSync(path.join(home, 'models_cache.json'), 'utf8'));
    return (cache.models || [])
      .filter(model => model && typeof model.slug === 'string' && model.visibility !== 'hide')
      .map(model => ({
        slug: model.slug,
        name: String(model.display_name || model.slug),
        description: String(model.description || ''),
        efforts: (model.supported_reasoning_levels || []).map(level => level.effort).filter(Boolean)
      }));
  } catch {
    return [];
  }
}

/** The models an agent offers: Codex's own list, or Claude Code's aliases. */
export function agentModels(kind) {
  if (kind === 'codex') return codexModels();
  if (kind === 'claude') return CLAUDE_MODELS;
  return [];
}

/**
 * The model of a phase unless the creator chose one: for planning and building, the model Codex calls its most
 * capable; for a fix, and for Claude Code, the agent's own choice ('').
 */
export function defaultModel(kind, phase, models = agentModels(kind)) {
  // Every phase works with the strongest model: a fix on an older one had undone what the newer one built.
  if (kind !== 'codex') return '';
  return models.find(model => /most capable/i.test(model.description))?.slug ?? '';
}

/**
 * What an agent works with in a phase: the creator's choice from AI Center (`raw.studioAgents[kind][phase]`), else
 * the defaults. A model the agent no longer lists, or an effort it does not take, gives way to the default; '' leaves
 * the choice to the agent's own settings.
 */
export function agentChoice(raw, kind, phase, models = agentModels(kind), creative = false) {
  const saved = raw?.studioAgents?.[kind]?.[phase] || {};
  const efforts = AGENT_EFFORTS[kind] || [];
  const listed = slug => slug === '' || !models.length || models.some(model => model.slug === slug);
  const model =
    typeof saved.model === 'string' && listed(saved.model.trim())
      ? saved.model.trim()
      : defaultModel(kind, phase, models);
  const offered = models.find(entry => entry.slug === model)?.efforts;
  const takes = effort => efforts.includes(effort) && (!offered?.length || offered.includes(effort));
  // Only opt into premium effort when this account advertises it and the turn owns art direction.
  // A fixed choice, including the CLI's own default (''), takes precedence.
  const peak =
    creative && kind === 'codex' && ['plan', 'build', 'review'].includes(phase) && offered?.includes('ultra');
  const wanted = typeof saved.effort === 'string' ? saved.effort : peak ? 'ultra' : DEFAULT_EFFORTS[phase] || '';
  const effort = wanted === '' || takes(wanted) ? wanted : takes(DEFAULT_EFFORTS[phase]) ? DEFAULT_EFFORTS[phase] : '';
  return { model, effort };
}

/**
 * The choices AI Center saves, as `{ codex: { plan: { model, effort }, … }, claude: … }`: only the agents and phases
 * Wing knows, a model as a short name and an effort the agent takes, or '' to leave it to the agent.
 */
export function savedAgentChoices(input) {
  const out = {};
  for (const kind of Object.keys(AGENT_EFFORTS)) {
    const phases = input && typeof input === 'object' ? input[kind] : null;
    if (!phases || typeof phases !== 'object') continue;
    for (const phase of AGENT_PHASES) {
      const choice = phases[phase];
      if (!choice || typeof choice !== 'object') continue;
      const model = typeof choice.model === 'string' ? choice.model.trim() : '';
      const effort = typeof choice.effort === 'string' ? choice.effort : '';
      out[kind] ??= {};
      out[kind][phase] = {
        model: /^[\w.:-]{0,80}$/.test(model) ? model : '',
        effort: effort === '' || AGENT_EFFORTS[kind].includes(effort) ? effort : ''
      };
    }
  }
  return out;
}

/** How a choice reads to the creator: `gpt-6.2-astra · xhigh`, the agent's own for what is left to it. */
export function choiceLabel({ model = '', effort = '' } = {}) {
  if (!model && !effort) return '';
  return `${model || '默认模型'} · ${effort || '默认强度'}`;
}

/** What a phase's choice adds to the agent's command. */
export function agentArgs(kind, { model = '', effort = '' } = {}) {
  if (kind === 'codex') {
    return [
      ...(model ? ['-c', `model="${model}"`] : []),
      ...(effort ? ['-c', `model_reasoning_effort="${effort}"`] : [])
    ];
  }
  if (kind === 'claude') return [...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])];
  return [];
}

/** How long a turn of a phase may take: a deeper effort thinks longer before it writes. */
export function turnTimeoutMs(phase, effort) {
  const deep = ['high', 'xhigh', 'max', 'ultra'].includes(effort);
  return (phase !== 'fix' && deep ? 60 : 30) * 60 * 1000;
}

/**
 * The model and the effort a Codex session last worked with, as its log records them (`turn_context`), or null: what
 * the agent actually used, whatever was asked.
 */
export function codexSessionModel(threadId, home = codexHome()) {
  const file = codexSessionLog(threadId, home);
  return file ? lastTurnContext(file) : null;
}

/**
 * The log of a Codex session (its `rollout-…-<thread>.jsonl` under `sessions/<year>/<month>/<day>/`), newest first;
 * null when there is none.
 */
export function codexSessionLog(threadId, home = codexHome()) {
  if (!threadId || !/^[\w-]+$/.test(threadId)) return null;
  const root = path.join(home, 'sessions');
  const found = [];
  const walk = (dir, depth) => {
    let names = [];
    try {
      names = fs.readdirSync(dir).sort().reverse();
    } catch {
      return;
    }
    for (const name of names) {
      if (found.length) return;
      const full = path.join(dir, name);
      if (depth < 3) walk(full, depth + 1);
      else if (name.endsWith(`${threadId}.jsonl`)) found.push(full);
    }
  };
  walk(root, 0);
  return found[0] ?? null;
}

/** Where Claude Code keeps its own files. */
function claudeHome() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

/** The log of a Claude Code session (`projects/<folder>/<session>.jsonl`); null when there is none. */
export function claudeSessionLog(sessionId, home = claudeHome()) {
  if (!sessionId || !/^[\w-]+$/.test(sessionId)) return null;
  let folders = [];
  try {
    folders = fs.readdirSync(path.join(home, 'projects'));
  } catch {
    return null;
  }
  for (const folder of folders) {
    const file = path.join(home, 'projects', folder, `${sessionId}.jsonl`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

/**
 * How many bytes the log of an agent's session holds, Codex's or Claude Code's; null when it cannot be found. A Codex
 * log keeps every picture its session was shown: the logs of six builds had grown to between 130 and 600 MB.
 */
export function sessionLogBytes(kind, session) {
  const file = kind === 'codex' ? codexSessionLog(session) : kind === 'claude' ? claudeSessionLog(session) : null;
  if (!file) return null;
  try {
    return fs.statSync(file).size;
  } catch {
    return null;
  }
}

/** How much of a Codex log is read at a time, from its end. */
const LOG_CHUNK = 1024 * 1024;

/** The longest line of a Codex log read whole: a turn's context is a few kilobytes, a picture it holds far more. */
const LOG_LINE_LIMIT = 4 * 1024 * 1024;

/**
 * The model and effort of the last `turn_context` of a Codex log, read from its end a chunk at a time. A log keeps
 * every picture its session was shown, and one of 600 MB is more than a string can hold: read whole, it threw.
 */
function lastTurnContext(file) {
  const contextOf = line => {
    if (!line.includes('"turn_context"')) return null;
    try {
      const event = JSON.parse(line.toString('utf8'));
      const payload = event.payload || {};
      if (event.type === 'turn_context' && payload.model) {
        return { model: String(payload.model), effort: String(payload.effort || payload.reasoning_effort || '') };
      }
    } catch {}
    return null;
  };
  const fd = fs.openSync(file, 'r');
  try {
    let position = fs.fstatSync(fd).size;
    // The start of the earliest line read so far, whose beginning lies before what is read next; `long` while it is
    // a line too long to be a turn's context, which is passed over.
    let tail = Buffer.alloc(0);
    let long = false;
    while (position > 0) {
      const size = Math.min(LOG_CHUNK, position);
      position -= size;
      const chunk = Buffer.alloc(size);
      fs.readSync(fd, chunk, 0, size, position);
      let buffer = chunk;
      // The end of the line looked at next, in `buffer`.
      let end = chunk.length;
      if (long) {
        // The end of this chunk is the beginning of the long line.
        const cut = chunk.lastIndexOf(10, end - 1);
        if (cut < 0) continue;
        end = cut;
        long = false;
      } else {
        buffer = Buffer.concat([chunk, tail]);
        end = buffer.length;
      }
      for (let at = end > 0 ? buffer.lastIndexOf(10, end - 1) : -1; at >= 0; ) {
        const found = contextOf(buffer.subarray(at + 1, end));
        if (found) return found;
        end = at;
        at = end > 0 ? buffer.lastIndexOf(10, end - 1) : -1;
      }
      // The first line of the log, or one that begins before this chunk.
      if (position === 0) return contextOf(buffer.subarray(0, end));
      tail = buffer.subarray(0, end);
      if (tail.length > LOG_LINE_LIMIT) {
        tail = Buffer.alloc(0);
        long = true;
      }
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}
