// SPDX-License-Identifier: Apache-2.0
/**
 * The studio: a local agent writes a new game as a developer would, in a folder of its own, instead of answering with
 * the whole game in one message.
 *
 * The folder holds the task (`AGENTS.md`, and `CLAUDE.md` for Claude Code), the engine's documents, cards and example
 * games, Wing's gameplay genes, the engine's type declarations and a starting `src/main.ts`. The agent writes the game
 * in modules under `src/`, draws its pictures into `assets/` and describes the game in `wing.game.json`. Wing then
 * checks the code against the engine's declarations and plays the game in a browser, and continues the agent's session
 * with what it found and pictures of the game, for a few rounds.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { decodePngToRgba, encodeRgbaToPng } from './atlas-baker.mjs';
import { writeEngineKnowledge } from './engine-knowledge.mjs';
import { geneCatalogMarkdown, readGeneChoice } from './gameplay-genes.mjs';
import { describePlaytest } from './playtest.mjs';
import { bundleModularTsProject, ensureTsToolingFiles } from './ts-modular.mjs';

/** The local agents that can work in a folder of their own. */
export const STUDIO_AGENTS = ['codex', 'claude'];

/** Where the studio keeps what only the agent needs, inside the game's folder; it is removed once the game is made. */
export const STUDIO_DIR = path.join('.wing', 'studio');

/** How many times Wing plays the game and sends the agent what it saw, unless AI Center says otherwise. */
export const STUDIO_REVIEW_ROUNDS = 2;

const PICTURE_FILE = /\.(?:png|jpe?g|webp|svg)$/i;

/** The first `src/main.ts` of a workspace: a stage and a line of words, for the agent to replace. */
function starterMain({ mode, width, height }) {
  const call = mode === '3d' ? 'wingPlay3d' : 'wingPlay';
  return `// The game's entry. Replace this with the game: split it into modules under src/ and import them here.
import { ${call} } from '@egret/wing/runtime';

await ${call}({
  width: ${width},
  height: ${height},
  setup(game) {
    game.text('…', { x: ${Math.round(width / 2)}, y: ${Math.round(height / 2)}, align: 'center' });
  }
});
`;
}

/** The task as the agent reads it in `AGENTS.md`. */
export function studioTask({
  mode = '2d',
  width = 960,
  height = 540,
  brief,
  choicesPrompt = '',
  guidedPrompt = '',
  memoryBrief = '',
  references = []
}) {
  const dimension = mode === '3d' ? '3D (`wingPlay3d`)' : '2D (`wingPlay`)';
  return `# Build this game in Egret Wing

You are the game's developer. A creator described a game. Build its core scene and its core loop as a real,
good-looking vertical slice with Egret Engine 7, in this folder. Write the files yourself; do not answer with code.

## The creator's game

${brief}
${choicesPrompt ? `\n${choicesPrompt}\n` : ''}${guidedPrompt ? `\n${guidedPrompt}\n` : ''}${references.length ? `\nReference pictures from the creator: ${references.map(file => `\`${file}\``).join(', ')}. Look at each one.\n` : ''}${memoryBrief ? `\nWhat Wing remembers of this creator's taste:\n${memoryBrief}\n` : ''}
The game is ${dimension}, on a stage ${width}×${height}.

## What done means

1. **Playable within 3 seconds.** What the player does first is the described core loop, with a clear goal and a way
   to succeed or fail (or, in a calm game, a clear next goal).
2. **A crafted core scene.** A designed space: its layout, terrain, paths and places of interest are data in a module,
   framed by the camera. Not shapes scattered at random.
3. **Feel.** The main character speeds up and stops with weight, faces where it goes, shows its state (still,
   moving, acting) and answers the keyboard and the mouse or a finger.
4. **Life.** Two or three kinds of other characters or objects, each with its own behaviour, that make the loop
   interesting.
5. **Art.** Every character, creature and item, and the backdrop, is a picture, all in one style (see Art). Plain shapes
   are for effects, interface panels and debugging only.
6. **Sound.** Effects for the main actions, and music that fits the game.
7. **Words the player reads are in Chinese**, unless the description says otherwise.
8. **Nothing the description does not ask for.** No boss, wave counter, pick-of-three cards, score rank or combo
   pop-ups unless the description names them. List the mechanics that would fit as genes (see Genes); the creator
   adds them later.

## The engine

Read \`.wing/studio/engine/README.md\` first. It says where the engine's guide, its documents, its cards (learnt from
games built on it, with a recipe for each kind of game) and complete example games are. Use what the engine offers
(pictures, sprite sheets, tiles, tweens, bursts, the camera, 3D models, materials and lights) rather than inventing it.
The project's \`types/egret/\` and \`types/egret7-wing.d.ts\` say exactly what each call takes.

## Files

- \`src/main.ts\` is the entry. Split the game into modules under \`src/\`, as rules, data and view; import other
  modules with relative paths ending in \`.ts\`. Import \`${mode === '3d' ? 'wingPlay3d' : 'wingPlay'}\` from
  \`'@egret/wing/runtime'\`, and engine classes and types from \`'${mode === '3d' ? '@egret/3d' : '@egret/2d'}'\`.
- \`assets/\`: the pictures the game shows.
- \`tuning.json\`: the numbers of the game's feel, as sliders the creator can move:
  \`{ "schemaVersion": 1, "parameters": [{ "key", "label", "value", "min", "max", "step", "group" }], "presets": [] }\`,
  read in code with \`wing.tune('key', default)\`. Labels in Chinese.
- \`tables.json\` (when the game has content in rows: kinds of fish, levels, items):
  \`{ "<id>": { "label": "中文名", "rows": [{ "id": "...", ... }] } }\`, read with \`wing.table('<id>', defaultRows)\`.
- \`wing.game.json\`, written last:
  \`{ "title": "不超过 12 个字的中文名", "subtitle": "一句话", "controls": "操作说明", "summary": "一段话说明做了什么",
  "genre": "<a genre id from .wing/studio/genes.md>", "genes": [{ "id": "...", "why": "..." }], "slots": [...] }\`.
  Leave out \`.wing/\`, \`AGENTS.md\` and \`CLAUDE.md\`: Wing removes them.

## Art

- If you have an image generation tool, draw each picture with it, in one consistent style, and save it in
  \`assets/\` as \`<name>.png\`: copy it from where the tool kept it. Characters, creatures and items need a
  transparent background: if your tool cannot give one, draw them on a flat pure magenta (#FF00FF) background and mark
  their slot \`"cutout": true\`; Wing makes the magenta transparent.
- Without an image tool, write each picture as an SVG file, \`assets/<name>.svg\`, of shapes only: no script and no
  outside link.
- Declare every picture as a slot in \`wing.game.json\`:
  \`{ "id": "<name>", "label": "中文名", "kind": "sprite2d", "file": "assets/<name>.png", "prompt": "what it shows", "cutout": true }\`.
  If you drew a picture with your tool and could not save it, still declare its slot with the file name you meant, in
  the order you drew them: Wing saves the pictures you drew in that order.
- In code, \`wing.asset('<id>')\` is the picture's file: \`await game.image(wing.asset('<id>'), { x, y, width })\`, as
  many times as the game needs. The main character, which the creator may replace, is \`wing.slot2d('<id>', { ... })\`.
${
  mode === '3d'
    ? `- In 3D, build the models in a module from the engine's shapes with colours and materials, grouped and named (see the
  cards on models in code and toon figures), or use a \`model3d\` slot through \`wing.slot3d\`. Pictures serve the
  interface and billboards.
`
    : ''
}- Sound slots: \`{ "id": "sfx-<sound>", "kind": "audio_sfx", "sounds": ["<a sound the code plays>"] }\` and
  \`{ "id": "theme-bgm", "kind": "audio_bgm" }\`; the creator can replace them. Until then \`game.sfx\` and
  \`game.music\` make the sound.

## Wing's hooks

\`wing.tune\`, \`wing.table\`, \`wing.asset\`, \`wing.slot2d\` / \`wing.slot3d\`, \`wing.tag(node, { id, label, role,
tunableKeys })\` for what the creator may point at, \`wing.state({ ... })\` every frame with what the game is doing, and
\`wing.emitEvent('hit' | 'miss' | 'win' | 'fail' | 'milestone', label)\` at its moments.

## Genes

\`.wing/studio/genes.md\` lists Wing's gameplay genes. Do not build them in unasked; pick the two to four that fit this
game best for \`wing.game.json\`.

## Checks

When you finish, Wing checks the code against the engine's declarations and plays the game in a browser. It may then
send you what it found and pictures of the game: fix what is wrong in the files and reply with one line, or reply DONE
if the game already meets "What done means".
`;
}

/**
 * Prepares `dir` for an agent to write a new game in: the task, the engine's knowledge, the genes, the types, the
 * reference pictures and a starting entry. Returns the starting entry's text, to tell whether the agent replaced it.
 */
export function prepareStudioWorkspace({
  dir,
  mode = '2d',
  width = 960,
  height = 540,
  brief,
  choicesPrompt,
  guidedPrompt,
  memoryBrief,
  references = []
}) {
  const studio = path.join(dir, STUDIO_DIR);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  writeEngineKnowledge(path.join(studio, 'engine'), { mode, brief });
  fs.writeFileSync(path.join(studio, 'genes.md'), geneCatalogMarkdown());
  // The creator's pictures lie in the folder, where any agent may read them.
  const copied = references
    .filter(file => fs.existsSync(file))
    .map((file, index) => {
      const name = `reference-${index + 1}${path.extname(file).toLowerCase()}`;
      fs.mkdirSync(path.join(studio, 'references'), { recursive: true });
      fs.copyFileSync(file, path.join(studio, 'references', name));
      return path.join(STUDIO_DIR, 'references', name).split(path.sep).join('/');
    });
  const task = studioTask({ mode, width, height, brief, choicesPrompt, guidedPrompt, memoryBrief, references: copied });
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), task);
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), task);
  ensureTsToolingFiles(dir);
  const starter = starterMain({ mode, width, height });
  fs.writeFileSync(path.join(dir, 'src', 'main.ts'), starter);
  fs.writeFileSync(
    path.join(dir, 'game.mjs'),
    "// Auto-bridged to Modular TypeScript Architecture (edit modules under src/**/*.ts)\nimport './src/main.ts';\n"
  );
  fs.writeFileSync(
    path.join(dir, 'tuning.json'),
    JSON.stringify({ schemaVersion: 1, parameters: [], presets: [] }, null, 2) + '\n'
  );
  return { task, starter, references: copied.map(file => path.join(dir, file)) };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

/** A file named by the agent, as a path inside `assets/`; null for one outside it. */
function assetFile(dir, named) {
  if (typeof named !== 'string' || !named) return null;
  const relative = named.replace(/\\/g, '/').replace(/^\.\//, '');
  const file = path.resolve(dir, relative.startsWith('assets/') ? relative : 'assets/' + relative);
  return file.startsWith(path.resolve(dir, 'assets') + path.sep) && PICTURE_FILE.test(file) ? file : null;
}

/**
 * What the agent made, read from its folder, or `problem`, what is missing: an entry that is still the starting one
 * or does not start the game, or a `wing.game.json` without a title.
 */
export function readStudioResult(dir, { starter = '' } = {}) {
  const mainFile = path.join(dir, 'src', 'main.ts');
  const main = fs.existsSync(mainFile) ? fs.readFileSync(mainFile, 'utf8') : '';
  if (!main || main === starter)
    return { problem: 'src/main.ts is still the starting entry: the game is not written yet.' };
  const code = bundleModularTsProject(dir);
  if (!/\bwingPlay(?:3d)?\s*\(/.test(code)) return { problem: 'The game never calls wingPlay or wingPlay3d.' };
  const meta = readJson(path.join(dir, 'wing.game.json'));
  if (!meta || typeof meta !== 'object' || !String(meta.title || '').trim()) {
    return { problem: 'wing.game.json is missing, or it has no title.' };
  }
  const tuning = readJson(path.join(dir, 'tuning.json'));
  const tables = readJson(path.join(dir, 'tables.json'));
  const slots = (Array.isArray(meta.slots) ? meta.slots : [])
    .filter(slot => slot && typeof slot === 'object' && typeof slot.id === 'string' && slot.id.trim())
    .map(slot => {
      const file = assetFile(dir, slot.file);
      return {
        ...slot,
        id: slot.id.trim(),
        ...(file ? { file: path.relative(dir, file).split(path.sep).join('/') } : { file: undefined })
      };
    });
  return {
    spec: {
      title: String(meta.title).trim().slice(0, 24),
      subtitle: String(meta.subtitle || '').trim(),
      controls: String(meta.controls || '').trim(),
      summary: String(meta.summary || '').trim(),
      genre: typeof meta.genre === 'string' ? meta.genre.trim() : '',
      genes: readGeneChoice(meta.genes),
      tuning: tuning && Array.isArray(tuning.parameters) ? tuning : { schemaVersion: 1, parameters: [], presets: [] },
      tables: tables && typeof tables === 'object' && !Array.isArray(tables) ? tables : {},
      slots,
      code,
      mode: code.includes('wingPlay3d') ? '3d' : '2d'
    }
  };
}

/** Makes a flat magenta background transparent, softening the edge and taking the magenta out of it. */
export function cutoutMagenta(file) {
  const { width, height, rgba } = decodePngToRgba(fs.readFileSync(file));
  for (let at = 0; at < rgba.length; at += 4) {
    const [r, g, b] = [rgba[at], rgba[at + 1], rgba[at + 2]];
    // How far the colour is from pure magenta: 0 on it.
    const distance = Math.abs(255 - r) + g + Math.abs(255 - b);
    if (distance < 90) rgba[at + 3] = 0;
    else if (distance < 200 && g < Math.min(r, b)) {
      rgba[at + 3] = Math.round((rgba[at + 3] * (distance - 90)) / 110);
      const spill = Math.min(r, b) - g;
      rgba[at] = Math.max(0, r - spill / 2);
      rgba[at + 2] = Math.max(0, b - spill / 2);
    }
  }
  fs.writeFileSync(file, encodeRgbaToPng(width, height, rgba));
}

/**
 * Settles the art of an agent's turn: each picture slot whose file is missing takes the next picture the agent drew,
 * in the order it drew them; a slot marked `cutout` loses its magenta once; an SVG keeps only its shapes. Then writes
 * `slots.json`, the files as the stage at `/games-live/<previewId>/` loads them. Returns the slots.
 */
export async function settleStudioArt(dir, { previewId, drawn = [] }) {
  const read = readJson(path.join(dir, 'wing.game.json'));
  const declared = Array.isArray(read?.slots) ? read.slots.filter(slot => slot && typeof slot.id === 'string') : [];
  const ledgerFile = path.join(dir, STUDIO_DIR, 'art.json');
  const ledger = readJson(ledgerFile) || { used: [], cut: {} };
  const unused = drawn.filter(file => !ledger.used.includes(file) && fs.existsSync(file));
  const { cleanSvg } = await import('./guided-creation.mjs');
  const slots = [];
  for (const slot of declared) {
    const file = assetFile(dir, slot.file);
    if (file && !fs.existsSync(file) && /\.(?:png|jpe?g|webp)$/i.test(file) && unused.length) {
      const picture = unused.shift();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.copyFileSync(picture, file);
      ledger.used.push(picture);
    }
    if (file && fs.existsSync(file)) {
      const name = path.relative(dir, file).split(path.sep).join('/');
      if (/\.svg$/i.test(file)) {
        const svg = cleanSvg(fs.readFileSync(file, 'utf8'));
        if (svg) fs.writeFileSync(file, svg);
      } else if (slot.cutout && /\.png$/i.test(file)) {
        const digest = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
        if (ledger.cut[name] !== digest) {
          try {
            cutoutMagenta(file);
            ledger.cut[name] = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
          } catch {}
        }
      }
      slots.push({ ...slot, url: `/games-live/${previewId}/${name}` });
    } else {
      slots.push({ ...slot, url: slot.url && !String(slot.url).startsWith('/games-live/') ? slot.url : null });
    }
  }
  fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots }, null, 2) + '\n');
  return slots;
}

/** A fingerprint of what the agent writes: the game's modules, its pictures and its description. */
function workFingerprint(dir) {
  const hash = crypto.createHash('sha256');
  const visit = sub => {
    const full = path.join(dir, sub);
    if (!fs.existsSync(full)) return;
    for (const entry of fs.readdirSync(full, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const name = path.join(sub, entry.name);
      if (entry.isDirectory()) visit(name);
      else hash.update(name).update(fs.readFileSync(path.join(dir, name)));
    }
  };
  visit('src');
  visit('assets');
  for (const file of ['wing.game.json', 'tuning.json', 'tables.json']) {
    if (fs.existsSync(path.join(dir, file))) hash.update(file).update(fs.readFileSync(path.join(dir, file)));
  }
  return hash.digest('hex');
}

/** Removes what only the agent needed: the task files and the studio folder. */
export function finishStudioWorkspace(dir) {
  for (const file of ['AGENTS.md', 'CLAUDE.md']) fs.rmSync(path.join(dir, file), { force: true });
  fs.rmSync(path.join(dir, STUDIO_DIR), { recursive: true, force: true });
}

/**
 * The agent's work on a new game, from the first request to the last playtest. `run(prompt, { resume, images })`
 * runs the agent and resolves as `tryRunLocalAgentCli` does; `checkEngine(dir)` and `playtest(round)` are Wing's checks.
 *
 * Resolves with `{ ok: true, spec, engineProblems, engineChecked, rounds, playtests }`, or `{ ok: false, error }`
 * when the agent failed or left the game unwritten.
 */
export async function runStudio({
  dir,
  task,
  starter,
  references = [],
  kind,
  run,
  checkEngine,
  playtest,
  previewId,
  rounds = STUDIO_REVIEW_ROUNDS,
  report = () => {},
  engineRounds = 2,
  width = 960,
  height = 540
}) {
  const drawn = [];
  let session = '';
  const turn = async (prompt, options = {}) => {
    const answer = await run(prompt, { ...options, resume: session });
    if (answer.ok) {
      session = answer.session || session;
      drawn.push(...(answer.pictures || []));
      await settleStudioArt(dir, { previewId, drawn });
    }
    return answer;
  };

  const first = await turn(task, { images: references });
  if (!first.ok) return { ok: false, error: first.error };
  let result = readStudioResult(dir, { starter });
  if (result.problem) {
    const again = await turn(`Your work is not finished: ${result.problem} Finish the game as AGENTS.md says.`);
    if (!again.ok) return { ok: false, error: again.error };
    result = readStudioResult(dir, { starter });
    if (result.problem) return { ok: false, error: '没有写完游戏：' + result.problem };
  }

  // The engine's declarations, then what the agent fixed of them, for a few rounds.
  const repairEngine = async () => {
    let checked = await checkEngine(dir);
    for (let round = 1; checked.problems.length && round <= engineRounds; round++) {
      report(
        'check',
        `🔧 引擎检查发现 ${checked.problems.length} 处调用与白鹭引擎 7 的接口不符，正在请 AI 修正（第 ${round} 轮）…`
      );
      const fix = await turn(checked.prompt);
      if (!fix.ok) break;
      checked = await checkEngine(dir);
    }
    return checked;
  };
  report('check', '🔍 正在按白鹭引擎 7 的类型声明检查代码…');
  let engine = await repairEngine();

  const playtests = [];
  for (let round = 1; round <= rounds; round++) {
    report('playtest', `🎮 第 ${round} 轮试玩：正在浏览器里试玩并截图…`);
    const seen = await playtest(round);
    if (seen.skipped) {
      playtests.push({ round, skipped: seen.skipped });
      report('playtest', `ℹ️ 跳过试玩截图：${seen.skipped}`);
      break;
    }
    playtests.push({ round, ...seen });
    report('playtest', `🖼️ 第 ${round} 轮试玩截图已交给 AI，正在按截图修改…`, {
      shots: seen.shots?.map(shot => shot.file)
    });
    // Codex is handed the pictures; Claude Code reads them from the folder by their paths.
    const names = (seen.shots || []).map(shot => path.relative(dir, shot.file).split(path.sep).join('/'));
    const before = workFingerprint(dir);
    const answer = await turn(describePlaytest(seen, { round, width, height, names }), {
      images: kind === 'codex' ? (seen.shots || []).map(shot => shot.file) : []
    });
    if (!answer.ok) break;
    const changed = workFingerprint(dir) !== before;
    if (!changed) break;
    const now = readStudioResult(dir, { starter });
    if (now.problem) break;
    result = now;
    engine = await repairEngine();
    if (/^\s*DONE\b/i.test(answer.text)) break;
  }
  result = readStudioResult(dir, { starter });
  if (result.problem) return { ok: false, error: '没有写完游戏：' + result.problem };
  return {
    ok: true,
    spec: result.spec,
    engineProblems: engine.problems,
    engineChecked: engine.checked,
    rounds: playtests.length,
    playtests
  };
}
