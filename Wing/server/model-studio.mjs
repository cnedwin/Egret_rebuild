// SPDX-License-Identifier: Apache-2.0
/**
 * A model reached by its API, working in a folder of its own as Codex and Claude Code do. It cannot run tools, so in
 * each answer it asks Wing for actions: list a folder, read a file, search, write a file, or say it is done. Wing does
 * them, inside the folder only, and answers with what came of them, until the model is done or runs out of rounds.
 * The studio runs it as it runs a local agent (`run(prompt, { resume, images })`).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PICTURE_TYPES } from './local-agents.mjs';
import { buildStopped } from './build-jobs.mjs';

/** How many rounds of actions one request may take. */
export const MODEL_STUDIO_ROUNDS = 40;

/** How many answers in a row may hold no actions before the model is taken not to follow the protocol. */
const IDLE_ANSWERS = 3;

/** How much of a file a read gives, in characters. */
const READ_LIMIT = 60_000;

/**
 * What a model may write: the game's modules, its rule tests, SVG pictures, its design, its store page and its own
 * JSON files.
 */
const WRITABLE =
  /^(?:src\/[\w./-]+\.(?:ts|mts|json)|tests\/[\w./-]+\.(?:ts|mts)|assets\/[\w.-]+\.(?:svg|json)|tuning\.json|tables\.json|wing\.game\.json|plan\.json|design\.md|release\.json)$/;

/**
 * What a model that reads only words (`seesPictures`) is told beside a request that sends whoever answers it to look at
 * pictures: it had been told to look at each, and saw none.
 */
export const WORDS_ONLY =
  'You read words only, and are shown no picture. Where a request says to look at one, go by what is said of it in words, and make up nothing of what it shows.';

const PROTOCOL = `You are a game developer working in a folder through Egret Wing, which does what you ask and tells you what came of it. Answer every time with exactly one \`\`\`json block holding a list of actions, and nothing else:
- {"action": "list", "path": "src"}: the files under a folder ("" for the whole folder).
- {"action": "read", "path": "src/main.ts"}: a file's text (its first 60000 characters).
- {"action": "search", "text": "wingPlay", "path": "src"}: the lines that contain the text.
- {"action": "write", "path": "src/main.ts", "content": "the whole file"}: writes a whole file. You may write TypeScript modules under src/, the rule tests under tests/, SVG pictures in assets/, tuning.json, tables.json, wing.game.json, plan.json, design.md and release.json.
- {"action": "done", "say": "一行中文"}: you have finished the request; say in one line what you did.
One answer may hold several actions: Wing does them in order and answers with what each gave. Read what you need before you write, and do not stop before the request is done.`;

/** The actions of a model's answer: the list in its first ```json block (or the whole answer); null when there is none. */
export function readActions(text) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(String(text ?? ''));
  const body = (fenced ? fenced[1] : String(text ?? '')).trim();
  try {
    const parsed = JSON.parse(body);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.actions) ? parsed.actions : [parsed];
    const actions = list.filter(action => action && typeof action.action === 'string');
    return actions.length ? actions : null;
  } catch {
    return null;
  }
}

/**
 * A path a model named, inside `dir`, with its path from `dir` as it resolves (so `src/../x` is `x`); null for one
 * outside it.
 */
function inside(dir, named) {
  const root = path.resolve(dir);
  const file = path.resolve(
    root,
    String(named ?? '')
      .replace(/\\/g, '/')
      .replace(/^\.?\/+/, '')
  );
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  return { file, relative: path.relative(root, file).split(path.sep).join('/') };
}

function walk(root, at, limit = 400) {
  const found = [];
  const visit = sub => {
    if (found.length >= limit || !fs.existsSync(sub)) return;
    for (const entry of fs.readdirSync(sub, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (found.length >= limit) return;
      if (entry.name === 'node_modules') continue;
      const full = path.join(sub, entry.name);
      if (entry.isDirectory()) visit(full);
      else found.push(path.relative(root, full).split(path.sep).join('/'));
    }
  };
  visit(at);
  return found;
}

/** Does one action in `dir` and says what came of it. */
export function performAction(dir, action) {
  const place = inside(dir, action.path || '');
  const name = `${action.action} ${place?.relative ?? action.path ?? ''}`.trim();
  if (!place) return `### ${name}\nRefused: the path is outside the folder.`;
  try {
    if (action.action === 'list') {
      if (!fs.existsSync(place.file)) return `### ${name}\nNo such folder.`;
      return `### ${name}\n${walk(dir, place.file).join('\n') || '(empty)'}`;
    }
    if (action.action === 'read') {
      if (!fs.existsSync(place.file) || !fs.statSync(place.file).isFile()) return `### ${name}\nNo such file.`;
      // Read as text it was sixty thousand characters of noise, carried by every question after.
      if (/\.(?:png|jpe?g|webp|gif)$/i.test(place.file))
        return `### ${name}\nA picture, and no text to read. The pictures to look at come with each request, where you can be shown any.`;
      const text = fs.readFileSync(place.file, 'utf8');
      return `### ${name}\n${text.slice(0, READ_LIMIT)}${text.length > READ_LIMIT ? `\n… (${text.length - READ_LIMIT} more characters)` : ''}`;
    }
    if (action.action === 'search') {
      const wanted = String(action.text ?? '');
      if (!wanted) return `### ${name}\nNothing to search for.`;
      const hits = [];
      for (const file of walk(dir, place.file)) {
        if (!/\.(?:[cm]?[jt]s|json|md|txt|svg)$/i.test(file)) continue;
        fs.readFileSync(path.join(dir, file), 'utf8')
          .split('\n')
          .forEach((line, index) => {
            if (hits.length < 80 && line.includes(wanted))
              hits.push(`${file}:${index + 1}: ${line.trim().slice(0, 200)}`);
          });
      }
      return `### search "${wanted}" in ${place.relative || '.'}\n${hits.join('\n') || '(no line)'}`;
    }
    if (action.action === 'write') {
      if (!WRITABLE.test(place.relative)) return `### ${name}\nRefused: Wing writes no such file for you.`;
      if (typeof action.content !== 'string') return `### ${name}\nRefused: no content.`;
      fs.mkdirSync(path.dirname(place.file), { recursive: true });
      fs.writeFileSync(place.file, action.content);
      return `### ${name}\nWritten: ${action.content.split('\n').length} lines.`;
    }
    return `### ${name}\nUnknown action.`;
  } catch (error) {
    return `### ${name}\nFailed: ${String(error?.message || error).split('\n')[0]}`;
  }
}

/** What the creator is told an action does, in their words. */
function actionNote(action) {
  return (
    {
      list: '浏览游戏的文件夹',
      read: '查阅资料和代码',
      search: '在资料和代码里查找',
      write: '编写游戏文件'
    }[action.action] || ''
  );
}

/**
 * An earlier entry of the conversation, shortened: a model's answer to the actions it asked for (a file it wrote by
 * its path and length), and what Wing answered to the first line of each result. The files stay in the folder to be
 * read again.
 */
function shortened(entry) {
  if (entry.role === 'model') {
    const actions = readActions(entry.text);
    if (!actions) return entry.text.split('\n').slice(0, 3).join('\n') + '\n… (shortened)';
    return actions
      .map(action =>
        action.action === 'write'
          ? `- write ${action.path} (${String(action.content ?? '').split('\n').length} lines)`
          : `- ${action.action} ${action.path ?? ''}${action.text ? ` "${action.text}"` : ''}${action.say ? `: ${action.say}` : ''}`
      )
      .join('\n');
  }
  const lines = entry.text.split('\n');
  return (
    lines.flatMap((line, index) => (line.startsWith('### ') ? [line, lines[index + 1] ?? ''] : [])).join('\n') +
    '\n… (shortened; read a file again to see it)'
  );
}

/**
 * The conversation as one request: the creator's requests in full, then the model's answers and what Wing answered,
 * the latest in full and the earlier shortened, so that a long session still fits.
 */
function transcript(history) {
  const keep = 6;
  // Persist the latest engine excerpt across action replies, without repeating it for every earlier turn.
  const latest = history.findLast(entry => entry.guide);
  return history
    .map((entry, index) => {
      const late = index >= history.length - keep;
      const text =
        entry === latest ? entry.text + entry.guide : entry.role === 'creator' || late ? entry.text : shortened(entry);
      return `=== ${entry.role === 'creator' ? 'REQUEST' : entry.role === 'model' ? 'YOUR ANSWER' : 'WHAT CAME OF IT'} ===\n${text}`;
    })
    .join('\n\n');
}

/**
 * A model as an agent working in `dir`: `run(prompt, { resume, images })` resolves as a local agent's run does, with
 * `ok`, its last line as `text`, and the session to continue. `images` are pictures it is shown with the request.
 */
export function createModelAgent({ byok, dir, onActivity = () => {}, rounds = MODEL_STUDIO_ROUNDS }) {
  const sessions = new Map();
  return {
    async run(prompt, { resume = '', images = [], guide = '' } = {}) {
      const session = resume && sessions.has(resume) ? resume : crypto.randomUUID();
      const history = sessions.get(session) || [];
      sessions.set(session, history);
      const suffix = guide && prompt.endsWith(guide) ? guide : '';
      history.push({ role: 'creator', text: suffix ? prompt.slice(0, -suffix.length) : prompt, guide: suffix });
      const attachments = images
        .filter(file => PICTURE_TYPES[path.extname(file).toLowerCase()] && fs.existsSync(file))
        .map(file => ({
          name: path.basename(file),
          mimeType: PICTURE_TYPES[path.extname(file).toLowerCase()],
          dataUrl: `data:${PICTURE_TYPES[path.extname(file).toLowerCase()]};base64,${fs.readFileSync(file).toString('base64')}`
        }));
      const blind = byok.seesPictures?.() === false;
      let written = 0;
      let idle = 0;
      for (let round = 0; round < rounds; round++) {
        // A stopped build asks the model nothing more.
        if (buildStopped()) return { ok: false, stopped: true, error: '构建已停止' };
        let answer;
        try {
          answer = await byok.generateMultimodalText({
            systemPrompt: blind ? `${PROTOCOL}\n\n${WORDS_ONLY}` : PROTOCOL,
            userPrompt: transcript(history),
            // Each question to a model stands alone: shown the pictures with the first, it wrote the game without them.
            attachments: blind ? [] : attachments
          });
        } catch (error) {
          return { ok: false, error: '请求失败：' + String(error?.message || error).split('\n')[0] };
        }
        if (buildStopped()) return { ok: false, stopped: true, error: '构建已停止' };
        if (!answer?.text) return { ok: false, error: '没有回答' };
        history.push({ role: 'model', text: answer.text });
        const actions = readActions(answer.text);
        if (!actions) {
          if (++idle >= IDLE_ANSWERS) return { ok: false, error: `连续 ${IDLE_ANSWERS} 次回答里没有 Wing 能做的动作` };
          history.push({ role: 'wing', text: 'Your answer held no ```json block of actions. Answer with one.' });
          continue;
        }
        idle = 0;
        const results = [];
        for (const action of actions) {
          if (action.action === 'done') {
            return { ok: true, text: String(action.say || 'DONE'), session, pictures: [] };
          }
          results.push(performAction(dir, action));
          if (action.action === 'write' && typeof action.content === 'string') written += action.content.length;
          const note = actionNote(action);
          onActivity({ chars: written, ...(note ? { note } : {}) });
        }
        history.push({ role: 'wing', text: results.join('\n\n') });
      }
      return { ok: false, error: `${rounds} 轮之内没有做完` };
    }
  };
}
