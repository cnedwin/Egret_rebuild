// SPDX-License-Identifier: Apache-2.0
/**
 * A model reached by its API, working in a folder of its own as Codex and Claude Code do. It cannot run tools, so in
 * each answer it asks Wing for actions: list a folder, read a file, search, write or change a file, look at a 3D model it
 * made, or say it is done. Wing does them, inside the folder only, and answers with what came of them, until the model
 * is done or runs out of rounds.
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

/** How much of a file a read gives, in characters. A longer one is read on from a later line. */
const READ_LIMIT = 60_000;

/** How many pictures of looks go with one request: the model asked for them in one answer, and looks at the last. */
const PICTURES_A_ROUND = 4;

/**
 * What a model may write: the game's modules, its rule tests, SVG pictures, its design, its store page and its own
 * JSON files.
 */
const WRITABLE =
  /^(?:src\/[\w./-]+\.(?:ts|mts|json)|tests\/[\w./-]+\.(?:ts|mts)|assets\/[\w.-]+\.(?:svg|json)|tuning\.json|tables\.json|wing\.game\.json|plan\.json|design\.md|release\.json)$/;

/** What the protocol says of looks, when Wing can show the model what it made. */
const LOOK_ACTION = `
- {"action": "look", "model": "src/models/knight.ts"}: shows a 3D model that a module makes: its numbers, what is wrong with it and, with your next request, a picture of it. Also takes "name" (one export of the module), "views" (up to 6 of front, back, left, right, top, three-quarter, back-left, or [turn, rise] in degrees), "part" (come close to one part), "zoom" (0.25 to 8: 2 shows it twice as large), "at" (the point [x, y, z] to look at, not the middle), "draw" (lit, clay, parts or silhouette), "time" and "clip" (seconds into a clip), "args" (for an exported function) and "export" (write it to "assets/<name>.glb"). Look at a model after you write it and after you change it.`;

/**
 * What a model that reads only words (`seesPictures`) is told beside a request that sends whoever answers it to look at
 * pictures: it had been told to look at each, and saw none.
 */
export const WORDS_ONLY =
  'You read words only, and are shown no picture. Where a request says to look at one, go by what is said of it in words, and make up nothing of what it shows.';

/** What a model is told of the way it works; `look` when the build has a preview bench. */
const protocol =
  look => `You are a game developer working in a folder through Egret Wing, which does what you ask and tells you what came of it. Answer every time with exactly one \`\`\`json block holding a list of actions, and nothing else:
- {"action": "list", "path": "src"}: the files under a folder ("" for the whole folder).
- {"action": "read", "path": "src/main.ts"}: a file's text, at most 60000 characters of it. "offset" and "limit" read a part: the first line, counted from 1, and how many lines.
- {"action": "search", "text": "wingPlay", "path": "src"}: the lines that contain the text.
- {"action": "write", "path": "src/main.ts", "content": "the whole file"}: writes a whole file. You may write TypeScript modules under src/, the rule tests under tests/, SVG pictures in assets/, tuning.json, tables.json, wing.game.json, plan.json, design.md and release.json.
- {"action": "edit", "path": "src/main.ts", "search": "the exact text", "replace": "the new text"}: changes one place of a file you may write. The search text must be in the file exactly once, spaces and line breaks included.${look ? LOOK_ACTION : ''}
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

/** The copy of the game that a hero's round keeps (`model-heroes.mjs`): a search would find it before the game. */
const KEPT_COPY = '.wing/studio/heroes/before';

function walk(root, at, limit = 400) {
  const found = [];
  const visit = sub => {
    if (found.length >= limit || !fs.existsSync(sub)) return;
    for (const entry of fs.readdirSync(sub, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (found.length >= limit) return;
      if (entry.name === 'node_modules') continue;
      const full = path.join(sub, entry.name);
      if (full === path.join(root, KEPT_COPY)) continue;
      if (entry.isDirectory()) visit(full);
      else found.push(path.relative(root, full).split(path.sep).join('/'));
    }
  };
  visit(at);
  return found;
}

/** The lines of a text an action asks for, as `{ text, note }`: `note` says where to read on, or is empty. */
function partOf(text, { offset, limit }) {
  const lines = text.split('\n');
  const whole = offset === undefined && limit === undefined;
  if (whole && text.length <= READ_LIMIT) return { text, note: '' };
  const first = Math.max(1, Math.trunc(Number(offset)) || 1);
  const most = Math.max(1, Math.trunc(Number(limit)) || lines.length);
  if (first > lines.length) return { text: '', note: `The file has ${lines.length} lines.` };
  let end = first - 1;
  let length = 0;
  while (end < lines.length && end < first - 1 + most && length + lines[end].length + 1 <= READ_LIMIT)
    length += lines[end++].length + 1;
  // A line longer than a read gives is cut: there is no line to go on from.
  if (end === first - 1)
    return {
      text: lines[end].slice(0, READ_LIMIT),
      note: `Line ${first} of ${lines.length}, its first ${READ_LIMIT} of ${lines[end].length} characters.`
    };
  return {
    text: lines.slice(first - 1, end).join('\n'),
    note: `Lines ${first} to ${end} of ${lines.length}${end < lines.length ? `; go on with "offset": ${end + 1}` : ''}.`
  };
}

/** Puts `replace` where `search` stands in `text`: the new text, or why it was not done. */
function edited(text, search, replace) {
  if (typeof search !== 'string' || typeof replace !== 'string')
    return { refused: 'edit takes "search" and "replace", both texts.' };
  if (!search) return { refused: 'the search text is empty.' };
  if (search === replace) return { refused: 'the new text is the old one.' };
  // A model writes a line break as one character, and a file of a Windows editor has two.
  const windows = text.includes('\r\n') && !search.includes('\r') && !(search.includes('\n') && text.includes(search));
  const [from, to] = windows ? [search, replace].map(part => part.replace(/\r?\n/g, '\r\n')) : [search, replace];
  const at = text.indexOf(from);
  if (at < 0) return { refused: 'the search text is not in the file. Read the file again and copy it exactly.' };
  let found = 1;
  for (let next = text.indexOf(from, at + 1); next >= 0; next = text.indexOf(from, next + 1)) found++;
  if (found > 1)
    return { refused: `the search text is in the file ${found} times. Take more of the lines round the one you mean.` };
  return { text: text.slice(0, at) + to + text.slice(at + from.length), line: text.slice(0, at).split('\n').length };
}

/**
 * Does one action in `dir` and says what came of it. `look` is the preview bench lent for the build (`lendModelLook`):
 * a request to it resolves with `{ result, text }`. The picture of a look is put on `pictures`, for the next request.
 * `writes` names files the model may write besides those of any game.
 */
export async function performAction(dir, action, { look = null, pictures = [], writes = null } = {}) {
  if (action.action === 'look') return lookedAt(action, look, pictures);
  const place = inside(dir, action.path || '');
  const mayWrite = () => WRITABLE.test(place.relative) || Boolean(writes?.test(place.relative));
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
      const { text, note } = partOf(fs.readFileSync(place.file, 'utf8'), action);
      return `### ${name}\n${text}${note ? `\n… (${note})` : ''}`;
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
      if (!mayWrite()) return `### ${name}\nRefused: Wing writes no such file for you.`;
      if (typeof action.content !== 'string') return `### ${name}\nRefused: no content.`;
      fs.mkdirSync(path.dirname(place.file), { recursive: true });
      fs.writeFileSync(place.file, action.content);
      return `### ${name}\nWritten: ${action.content.split('\n').length} lines.`;
    }
    if (action.action === 'edit') {
      if (!mayWrite()) return `### ${name}\nRefused: Wing writes no such file for you.`;
      if (!fs.existsSync(place.file) || !fs.statSync(place.file).isFile()) return `### ${name}\nNo such file.`;
      const { refused, text, line } = edited(fs.readFileSync(place.file, 'utf8'), action.search, action.replace);
      if (refused) return `### ${name}\nRefused: ${refused} Nothing was changed.`;
      fs.writeFileSync(place.file, text);
      return `### ${name}\nChanged at line ${line}.`;
    }
    return `### ${name}\nUnknown action.`;
  } catch (error) {
    return `### ${name}\nFailed: ${String(error?.message || error).split('\n')[0]}`;
  }
}

/** Does the action `look`: what the bench says of the model, and its picture for the next request. */
async function lookedAt({ action: _, path: named, ...request }, look, pictures) {
  // The other actions name a file as their path, and a model may do so here.
  request.model ??= named;
  const name = `look ${typeof request.model === 'string' ? request.model.slice(0, 200) : ''}`.trim();
  if (!look) return `### ${name}\nRefused: this build has no models to look at.`;
  try {
    const { result, text } = await look(request);
    if (!result.picture) return `### ${name}\n${text}`;
    const { bytes, mimeType } = result.picture;
    pictures.push({
      name: `${path.basename(String(request.model)).replace(/\W+/g, '-')}.jpg`,
      mimeType,
      dataUrl: `data:${mimeType};base64,${bytes.toString('base64')}`
    });
    return `### ${name}\n${text}\nIts picture comes with this message, if you can see pictures.`;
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
      write: '编写游戏文件',
      edit: '修改游戏文件',
      look: '查看模型的样子'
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
          : `- ${action.action} ${action.path ?? action.model ?? ''}${action.text ? ` "${action.text}"` : ''}${action.say ? `: ${action.say}` : ''}`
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
 * `look` is the preview bench of the build, when one is lent: the picture of a look goes with the next request, once.
 * `writes` names files it may write besides those of any game (`performAction`).
 */
export function createModelAgent({
  byok,
  dir,
  onActivity = () => {},
  rounds = MODEL_STUDIO_ROUNDS,
  look = null,
  writes = null
}) {
  const sessions = new Map();
  return {
    async run(prompt, { resume = '', images = [], guide = '' } = {}) {
      const session = resume && sessions.has(resume) ? resume : crypto.randomUUID();
      const history = sessions.get(session) || [];
      sessions.set(session, history);
      const suffix = guide && prompt.endsWith(guide) ? guide : '';
      history.push({ role: 'creator', text: suffix ? prompt.slice(0, -suffix.length) : prompt, guide: suffix });
      const shown = images
        .filter(file => PICTURE_TYPES[path.extname(file).toLowerCase()] && fs.existsSync(file))
        .map(file => ({
          name: path.basename(file),
          mimeType: PICTURE_TYPES[path.extname(file).toLowerCase()],
          dataUrl: `data:${PICTURE_TYPES[path.extname(file).toLowerCase()]};base64,${fs.readFileSync(file).toString('base64')}`
        }));
      const blind = byok.seesPictures?.() === false;
      let looked = [];
      let written = 0;
      let idle = 0;
      for (let round = 0; round < rounds; round++) {
        // A stopped build asks the model nothing more.
        if (buildStopped()) return { ok: false, stopped: true, error: '构建已停止' };
        let answer;
        try {
          answer = await byok.generateMultimodalText({
            systemPrompt: blind ? `${protocol(Boolean(look))}\n\n${WORDS_ONLY}` : protocol(Boolean(look)),
            userPrompt: transcript(history),
            // Each question to a model stands alone: shown the pictures with the first, it wrote the game without them.
            attachments: blind ? [] : [...shown, ...looked]
          });
          // The picture of a look goes with one question: the model has seen it, and what it said of it is in the conversation.
          looked = [];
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
        const pictures = [];
        for (const action of actions) {
          if (action.action === 'done') {
            return { ok: true, text: String(action.say || 'DONE'), session, pictures: [] };
          }
          results.push(await performAction(dir, action, { look, pictures, writes }));
          if (action.action === 'write' && typeof action.content === 'string') written += action.content.length;
          if (action.action === 'edit' && typeof action.replace === 'string') written += action.replace.length;
          // The creator may stop the build while Wing looks at a model.
          if (buildStopped()) return { ok: false, stopped: true, error: '构建已停止' };
          const note = actionNote(action);
          onActivity({ chars: written, ...(note ? { note } : {}) });
        }
        looked = pictures.slice(-PICTURES_A_ROUND);
        if (pictures.length > looked.length)
          results.push(
            `Only the last ${PICTURES_A_ROUND} pictures come with this message: look at fewer models in one answer.`
          );
        history.push({ role: 'wing', text: results.join('\n\n') });
      }
      return { ok: false, error: `${rounds} 轮之内没有做完` };
    }
  };
}
