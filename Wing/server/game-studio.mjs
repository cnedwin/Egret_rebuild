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
 *
 * An edit works the same way on a copy of the game: the agent changes the copy, Wing checks and plays it, and only
 * then are the changed files brought back to the game.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { decodePngToRgba, encodeRgbaToPng } from './atlas-baker.mjs';
import { writeEngineKnowledge } from './engine-knowledge.mjs';
import { geneCatalogMarkdown, readGeneChoice } from './gameplay-genes.mjs';
import { describeLook, describePlaytest } from './playtest.mjs';
import { bundleModularTsProject, ensureTsToolingFiles } from './ts-modular.mjs';

/** The local agents that can work in a folder of their own. */
export const STUDIO_AGENTS = ['codex', 'claude'];

/** Where the studio keeps what only the agent needs, inside the game's folder; it is removed once the game is made. */
export const STUDIO_DIR = path.join('.wing', 'studio');

/** How many times Wing plays the game and sends the agent what it saw, unless AI Center says otherwise. */
export const STUDIO_REVIEW_ROUNDS = 2;

/** How many times Wing plays a changed game and sends the agent what it saw. */
export const STUDIO_EDIT_REVIEW_ROUNDS = 1;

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

/** Where the engine's knowledge is, as a new game's task and an edit's task say it. */
const ENGINE_SECTION = `## The engine

Read \`.wing/studio/engine/README.md\` first. It says where the engine's guide, its documents, its cards (learnt from
games built on it, with a recipe for each kind of game) and complete example games are. Use what the engine offers
(pictures, sprite sheets, tiles, tweens, bursts, the camera, 3D models, materials and lights) rather than inventing it.
The project's \`types/egret/\` and \`types/egret7-wing.d.ts\` say exactly what each call takes.
`;

/** How the agent draws the game's pictures and declares them as slots. */
function artSection(mode) {
  return `## Art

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
`;
}

/** The calls through which the game speaks to Wing. */
const HOOKS_SECTION = `## Wing's hooks

\`wing.tune\`, \`wing.table\`, \`wing.asset\`, \`wing.slot2d\` / \`wing.slot3d\`, \`wing.tag(node, { id, label, role,
tunableKeys })\` for what the creator may point at, \`wing.state({ ... })\` every frame with what the game is doing, and
\`wing.emitEvent('hit' | 'miss' | 'win' | 'fail' | 'milestone', label)\` at its moments.
`;

/** The task as the agent reads it in `AGENTS.md`. */
export function studioTask({
  mode = '2d',
  width = 960,
  height = 540,
  brief,
  choicesPrompt = '',
  guidedPrompt = '',
  memoryBrief = '',
  references = [],
  build = 'core'
}) {
  const dimension = mode === '3d' ? '3D (`wingPlay3d`)' : '2D (`wingPlay`)';
  return `# Build this game in Egret Wing

You are the game's developer. A creator described a game. Build it with Egret Engine 7, in this folder, as a game that
grows: its core first, playable on its own and built on the skeleton of the whole game, then the rest a milestone at a
time, until it is a complete small game that a player can start, play through and finish. Write the files yourself; do
not answer with code.

## The creator's game

${brief}
${choicesPrompt ? `\n${choicesPrompt}\n` : ''}${guidedPrompt ? `\n${guidedPrompt}\n` : ''}${references.length ? `\nReference pictures from the creator: ${references.map(file => `\`${file}\``).join(', ')}. Look at each one.\n` : ''}${memoryBrief ? `\nWhat Wing remembers of this creator's taste:\n${memoryBrief}\n` : ''}
The game is ${dimension}, on a stage ${width}×${height}.

## What done means

This is the game your plan leads to. Every milestone leaves it running, and the first already plays its core from start
to a result.

1. **A whole game, small.** The player goes from the first screen to an end: a win and a loss, or in a calm game a
   clear long goal. Every system of your plan works and the player can reach it, at the plan's scale. One scene of a
   bigger game is not done: a strategy game needs its map, its turns, its economy, its people and its battles, not a
   battle alone; a role-playing game needs its quest, its growth and its fights, not one room.
2. **A clear start.** The first screen shows what the player does, and the core loop begins within a few seconds.
3. **A crafted world.** Places, maps, levels and their layouts are data in modules, framed by the camera. Not shapes
   scattered at random.
4. **Feel.** What the player controls answers the keyboard and the mouse or a finger at once. A character speeds up and
   stops with weight, faces where it goes and shows its state; a map or a menu answers clicks and keys with clear
   highlights.
5. **Life.** The other side acts on its own, by the same rules as the player: rivals, enemies and the world have
   behaviours or an AI of their own.
6. **Art.** Every character, creature, item and place, and the backdrop, is a picture, all in one style (see Art).
   Plain shapes are for effects, interface panels and debugging only.
7. **Sound.** Effects for the main actions, and music that fits the game.
8. **Words the player reads are in Chinese**, unless the description says otherwise.
9. **The game, and nothing laid on top.** The systems come from the description and, when it names a kind of game or
   another game, from what games of that kind are made of. Mechanics that would only deepen it, such as a boss, waves,
   pick-of-three cards, combo pop-ups or a score rank, stay out unless the description names them: list the ones that
   fit as genes (see Genes), and the creator adds them later.

## A game named in the description

When the description names an existing game (仿…, 像…, like …), it names the kind of game the creator wants: its
structure, its systems and its pace. Build an original game of that kind. Take no names, words, characters, pictures,
music or data from that game; history, legend and the public domain are free to use.

## Built to grow

The creator may play the core of the game before the rest exists, and grow it later a milestone at a time. Build it so
that each milestone adds to the game instead of rewriting it:

- **The skeleton of the whole game, from the start.** The flow of its screens: a title, the main screens of the later
  milestones as simple stand-ins that say what will come there, and an end. One module that holds the game's state:
  everything later systems will read and change, such as the factions, cities, people and resources of a strategy
  game. The game's content in tables, and its rules apart from its view.
- **The core on that skeleton.** The first milestone is the heart of the game, playable on its own from start to a
  result: in a strategy game, one whole battle whose armies come from the state and whose outcome goes back to it.
- **Each later milestone plugs in.** It reads and changes the state and fills its stand-in screen. It does not rewrite
  what works.

## Your plan, and how Wing runs your work

Wing runs the work in steps and continues your session for each:

1. **Now: the plan, and nothing else.** Read the engine's README and the recipe of this kind of game (see The engine),
   then write \`plan.json\` and reply PLANNED:
   \`{ "kind": "<a genre id from .wing/studio/genes.md>", "scale": "一句话说明规模，例如 6 座城、12 名武将、3 个势力、30 回合",
   "systems": [{ "name": "中文名", "what": "它在游戏里做什么", "connects": "它接在骨架的哪里，读写哪些状态" }],
   "milestones": [{ "title": "中文标题", "build": "这一步做出什么，写给创作者看", "systems": ["<names of its systems>"] }] }\`.
   Give 2 to 5 milestones, each leaving a game that starts and runs. The first is the core, playable on its own, on the
   skeleton of the whole game; the next ones add the other systems; the last finishes the art, the sound, the first
   screen and the end. Keep the scale small enough for each milestone to take about twenty minutes.
2. **${
    build === 'whole'
      ? 'Then every milestone, one at a time.** Build each completely'
      : 'Then the first milestone.** The creator plays it, and asks Wing for each next milestone later. Build it completely'
  }, keep what earlier milestones built working, and reply with one line in Chinese saying what the player can now
   do. Between milestones, Wing checks the code against the engine, and it may play the game and send you pictures of
   it with the next milestone.
3. **Then the checks** (see Checks).

If the game is too small for milestones, give one.

${ENGINE_SECTION}
The recipes and documents describe games built as engine projects of their own. In Wing, build with \`${mode === '3d' ? 'wingPlay3d' : 'wingPlay'}\`
and the files below: their structure (data and rules apart from the view, an AI that uses the same rules as the
player) applies; their commands, test runs and project layout do not.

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
- \`wing.game.json\`, written with the first milestone and kept up to date:
  \`{ "title": "不超过 12 个字的中文名", "subtitle": "一句话", "controls": "操作说明", "summary": "一段话说明做了什么",
  "genre": "<a genre id from .wing/studio/genes.md>", "genes": [{ "id": "...", "why": "..." }], "slots": [...] }\`.
- \`plan.json\`: your plan. It stays with the game, and the creator sees its milestones.
  Leave out \`.wing/\`, \`AGENTS.md\` and \`CLAUDE.md\`: Wing removes them.

${artSection(mode)}
${HOOKS_SECTION}
## Genes

\`.wing/studio/genes.md\` lists Wing's gameplay genes. Do not build them in unasked; pick the two to four that fit this
game best for \`wing.game.json\`.

## Checks

After the milestones it builds now, Wing checks the code against the engine's declarations and plays the game in a
browser. It may then send you what it found and pictures of the game: fix what is wrong in the files and reply with one
line, or reply DONE if the milestones built so far work as your plan says.
`;
}

/** The most milestones Wing runs for one game. */
export const STUDIO_MAX_MILESTONES = 5;

/**
 * The agent's plan, read from `plan.json`: its kind of game, its scale, its systems and its milestones, each with a
 * title, what it builds and the names of its systems. Null when there is no plan with at least one milestone; more
 * than `STUDIO_MAX_MILESTONES` are joined into the last.
 */
export function readStudioPlan(dir) {
  const read = readJson(path.join(dir, 'plan.json'));
  if (!read || typeof read !== 'object') return null;
  const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  const systems = (Array.isArray(read.systems) ? read.systems : [])
    .map(system => ({
      name: text(system?.name, 40),
      what: text(system?.what, 300),
      ...(text(system?.connects, 300) ? { connects: text(system?.connects, 300) } : {})
    }))
    .filter(system => system.name)
    .slice(0, 24);
  let milestones = (Array.isArray(read.milestones) ? read.milestones : [])
    .map(milestone => ({
      title: text(milestone?.title, 40),
      build: text(milestone?.build, 600),
      systems: (Array.isArray(milestone?.systems) ? milestone.systems : [])
        .map(name => text(name, 40))
        .filter(Boolean)
        .slice(0, 12)
    }))
    .filter(milestone => milestone.title || milestone.build)
    .map((milestone, index) => ({ ...milestone, title: milestone.title || `第 ${index + 1} 步` }));
  if (!milestones.length) return null;
  if (milestones.length > STUDIO_MAX_MILESTONES) {
    const rest = milestones.slice(STUDIO_MAX_MILESTONES - 1);
    milestones = [
      ...milestones.slice(0, STUDIO_MAX_MILESTONES - 1),
      {
        title: rest
          .map(milestone => milestone.title)
          .join(' + ')
          .slice(0, 80),
        build: rest.map(milestone => milestone.build).join(' Then: '),
        systems: rest.flatMap(milestone => milestone.systems)
      }
    ];
  }
  return { kind: text(read.kind, 40), scale: text(read.scale, 200), systems, milestones };
}

/** What the last milestone is asked to finish, so that the game is complete. */
const LAST_MILESTONE =
  'This is the last milestone: finish the art, the sound, the first screen and the end, so that the game meets "What done means" with every system of plan.json.';

/**
 * What the agent is asked for one milestone, with what Wing saw of the game after the one before (`look`). `through`
 * is how many milestones are built now: when it stops short of the plan, its last is the version the creator plays
 * first, and the rest come later.
 */
export function milestonePrompt(plan, index, { look = '', through = plan.milestones.length } = {}) {
  const milestone = plan.milestones[index];
  const count = plan.milestones.length;
  const last = index === Math.min(through, count) - 1;
  return [
    `MILESTONE ${index + 1} of ${count}: ${milestone.title}.`,
    milestone.build ? `Build: ${milestone.build}` : '',
    milestone.systems.length ? `Its systems: ${milestone.systems.join(', ')}.` : '',
    index === 0
      ? 'Write src/main.ts and the modules, tuning.json, the tables and wing.game.json, on the skeleton of the whole game (see "Built to grow" in AGENTS.md): the game must start and run when you are done.'
      : 'Plug it into the skeleton as plan.json says, and keep everything the earlier milestones built working.',
    last && index === count - 1 ? LAST_MILESTONE : '',
    last && index < count - 1
      ? 'This is the version the creator plays first: make it playable on its own from start to a result, with its art, its sound and its first screen, and stand-ins for the screens of the later milestones. Do not build the later milestones now.'
      : '',
    look,
    'Reply with one line in Chinese saying what the player can now do.'
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * What the creator's request is when they ask for a later milestone of a game: an edit, made on a copy of the game
 * (`studioEditTask`) or by another writer, that plugs the milestone into the game's skeleton.
 */
export function milestoneEditRequest(plan, index) {
  const milestone = plan.milestones[index];
  const count = plan.milestones.length;
  const systems = plan.systems.filter(system => milestone.systems.includes(system.name));
  return [
    `Build milestone ${index + 1} of ${count} of plan.json: ${milestone.title}.`,
    milestone.build ? `Build: ${milestone.build}` : '',
    systems.length
      ? `Its systems:\n${systems.map(system => `- ${system.name}: ${system.what}${system.connects ? ` (connects: ${system.connects})` : ''}`).join('\n')}`
      : milestone.systems.length
        ? `Its systems: ${milestone.systems.join(', ')}.`
        : '',
    'Plug it into the game as it is built: read and change the game state, fill the stand-in screen it belongs to, and keep everything the earlier milestones built working. Build the whole milestone, not a sketch of it.',
    index === count - 1 ? LAST_MILESTONE : ''
  ]
    .filter(Boolean)
    .join('\n\n');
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
  references = [],
  build = 'core'
}) {
  const studio = path.join(dir, STUDIO_DIR);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  writeEngineKnowledge(path.join(studio, 'engine'), { mode, brief });
  fs.writeFileSync(path.join(studio, 'genes.md'), geneCatalogMarkdown());
  const copied = copyReferences(dir, references);
  const task = studioTask({
    mode,
    width,
    height,
    brief,
    choicesPrompt,
    guidedPrompt,
    memoryBrief,
    references: copied,
    build
  });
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

/** Copies the creator's pictures into the folder, where any agent may read them; returns their paths in it. */
function copyReferences(dir, references) {
  return references
    .filter(file => fs.existsSync(file))
    .map((file, index) => {
      const name = `reference-${index + 1}${path.extname(file).toLowerCase()}`;
      fs.mkdirSync(path.join(dir, STUDIO_DIR, 'references'), { recursive: true });
      fs.copyFileSync(file, path.join(dir, STUDIO_DIR, 'references', name));
      return path.join(STUDIO_DIR, 'references', name).split(path.sep).join('/');
    });
}

/** The task of an edit as the agent reads it in `AGENTS.md`: the creator's request, made on a copy of the game. */
export function studioEditTask({
  title = '',
  mode = '2d',
  width = 960,
  height = 540,
  brief = '',
  request,
  memoryBrief = '',
  references = [],
  pinned = []
}) {
  const dimension = mode === '3d' ? '3D (`wingPlay3d`)' : '2D (`wingPlay`)';
  return `# Change this game in Egret Wing

You are the developer of ${title ? `《${title}》` : 'this game'}, a ${dimension} game on a stage ${width}×${height},
built with Egret Engine 7 in this folder. The creator asks for a change. Make it in the files yourself; do not answer
with code.

## What the creator asks

${request}
${references.length ? `\nPictures from the creator: ${references.map(file => `\`${file}\``).join(', ')}. Look at each one.\n` : ''}${brief ? `\nThe game was first described as: ${brief}\n` : ''}${memoryBrief ? `\nWhat Wing remembers of this creator and this game:\n${memoryBrief}\n` : ''}
## How to change it

1. **Read before you change.** Read the modules under \`src/\` to see how the game is built, and change it the way it is
   built.
2. **Make the whole change**, in as many modules as it takes, with the data, pictures and sounds it needs, so that the
   player sees and feels it. Not a sketch of it, and not a comment saying what is still to do.
3. **Keep what works.** The rest of the game plays as it does now.
4. **Nothing the creator did not ask for.**
5. **Words the player reads are in Chinese**, unless the creator says otherwise.
${pinned.length ? `6. **Numbers the creator fixed by hand.** Keep these values in \`tuning.json\`: ${pinned.map(key => `\`${key}\``).join(', ')}.\n` : ''}
${ENGINE_SECTION}
## Files

- \`src/main.ts\` is the entry; the game's modules are under \`src/\`.
- \`assets/\`: the pictures and sounds the game uses.
- \`tuning.json\`: the numbers of the game's feel, as sliders the creator can move, read with \`wing.tune('key', default)\`.
- \`tables.json\`: the game's content in rows, read with \`wing.table('<id>', defaultRows)\`.
- \`wing.game.json\`: the game's slots, the pictures, models and sounds the creator can replace. Keep the slots that are
  there, and add one for each new picture (see Art).
- \`plan.json\`, when there is one: the game's systems and the milestones it was built in. A change that adds a system
  adds it there too.
- Leave out \`.wing/\`, \`AGENTS.md\`, \`CLAUDE.md\`, \`game.mjs\` and \`types/\`: Wing looks after them.

${artSection(mode)}
${HOOKS_SECTION}
## Checks

When you finish, Wing checks the code against the engine's declarations and plays the game in a browser. It may then
send you what it found and pictures of the game: fix what is wrong in the files and reply with one line, or reply DONE
if the change works.

Reply with one line in Chinese that says what changed, as the player will see it.
`;
}

/** What a copy of a game for an agent to change leaves out: Wing's records, the design folder and the task files. */
const EDIT_LEFT_OUT = new Set(['.wing', 'design', 'node_modules', 'AGENTS.md', 'CLAUDE.md', 'wing.project.json']);

/**
 * Prepares `dir` for an agent to change the game in `source`: a copy of the game's files, the task, the engine's
 * knowledge, the genes, the creator's pictures, and `wing.game.json` with the game's slots, each picture in the folder
 * named by its file. The copy plays on the stage as `previewId`. Returns the task and the pictures.
 */
export async function prepareStudioEdit({
  dir,
  source,
  previewId,
  projectId,
  slots = [],
  title = '',
  subtitle = '',
  controls = '',
  genre = '',
  mode = '2d',
  width = 960,
  height = 540,
  brief = '',
  request,
  memoryBrief = '',
  references = [],
  pinned = []
}) {
  fs.mkdirSync(dir, { recursive: true });
  for (const entry of fs.readdirSync(source)) {
    if (!EDIT_LEFT_OUT.has(entry)) fs.cpSync(path.join(source, entry), path.join(dir, entry), { recursive: true });
  }
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  const studio = path.join(dir, STUDIO_DIR);
  writeEngineKnowledge(path.join(studio, 'engine'), { mode, brief: [brief, request].join('\n') });
  fs.writeFileSync(path.join(studio, 'genes.md'), geneCatalogMarkdown());
  const copied = copyReferences(dir, references);

  // A slot whose address is a file of the game is named by that file; one shown from elsewhere keeps its address.
  const own = `/games-live/${projectId}/`;
  const listed = (Array.isArray(slots) ? slots : []).map(slot => {
    const url = typeof slot.url === 'string' ? slot.url : '';
    const inFolder = url.startsWith(own) ? url.slice(own.length).split(/[?#]/)[0] : '';
    const { file: _file, ...rest } = slot;
    if (inFolder && PICTURE_FILE.test(inFolder) && fs.existsSync(path.join(dir, inFolder))) {
      return { ...rest, file: inFolder };
    }
    return url ? rest : slot;
  });
  fs.writeFileSync(
    path.join(dir, 'wing.game.json'),
    JSON.stringify({ title, subtitle, controls, genre, slots: listed }, null, 2) + '\n'
  );
  // The pictures already cut out are not cut again.
  const cut = {};
  for (const slot of listed) {
    if (
      slot.cutout &&
      typeof slot.file === 'string' &&
      /\.png$/i.test(slot.file) &&
      fs.existsSync(path.join(dir, slot.file))
    ) {
      cut[slot.file] = crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(dir, slot.file)))
        .digest('hex');
    }
  }
  fs.mkdirSync(studio, { recursive: true });
  fs.writeFileSync(path.join(studio, 'art.json'), JSON.stringify({ used: [], cut }, null, 2));
  await settleStudioArt(dir, { previewId });

  const task = studioEditTask({
    title,
    mode,
    width,
    height,
    brief,
    request,
    memoryBrief,
    references: copied,
    pinned
  });
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), task);
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), task);
  ensureTsToolingFiles(dir);
  return { task, references: copied.map(file => path.join(dir, file)) };
}

/** The files under `sub` of `dir`, as paths from `dir` with forward slashes. */
function filesUnder(dir, sub) {
  const root = path.join(dir, sub);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry =>
      path
        .relative(dir, path.join(entry.parentPath ?? entry.path, entry.name))
        .split(path.sep)
        .join('/')
    )
    .sort();
}

/** How many lines `after` adds to `before` and takes from it, line by line, whatever their order. */
function lineDelta(before, after) {
  const left = new Map();
  for (const line of before) left.set(line, (left.get(line) || 0) + 1);
  let added = 0;
  for (const line of after) {
    const count = left.get(line) || 0;
    if (count) left.set(line, count - 1);
    else added++;
  }
  return { addedLines: added, removedLines: [...left.values()].reduce((sum, count) => sum + count, 0) };
}

const TEXT_FILE = /\.(?:[cm]?[jt]s|json|txt|md|svg)$/i;

/**
 * Brings what an agent changed in its copy `dir` back to the game in `target`: the modules under `src/` (added,
 * changed and removed), the files of `assets/` (added and changed), `tuning.json`, `tables.json` and `plan.json`. Returns each
 * changed file as the workbench lists it, and the copy's slots with their addresses moved from `previewId` to
 * `projectId`.
 */
export function applyStudioEdit({ dir, target, previewId, projectId }) {
  const changed = [];
  const lines = file => {
    let text = fs.readFileSync(file, 'utf8');
    // A JSON file is counted as Wing writes it, whatever layout the agent gave it.
    if (/\.json$/i.test(file)) {
      try {
        text = JSON.stringify(JSON.parse(text), null, 2);
      } catch {}
    }
    return text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  };
  const take = name => {
    const from = path.join(dir, name);
    const to = path.join(target, name);
    const existed = fs.existsSync(to);
    if (existed && fs.readFileSync(from).equals(fs.readFileSync(to))) return;
    const text = TEXT_FILE.test(name);
    const delta = text ? lineDelta(existed ? lines(to) : [], lines(from)) : null;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    changed.push({
      file: name,
      ...(delta || { addedLines: 0, removedLines: 0 }),
      deltaSummary: delta
        ? `${existed ? '' : '新文件 '}+${delta.addedLines} / -${delta.removedLines} 行`
        : existed
          ? '已更新'
          : '新增'
    });
  };
  const modules = filesUnder(dir, 'src');
  for (const name of modules) take(name);
  for (const name of filesUnder(target, 'src')) {
    if (modules.includes(name)) continue;
    const removedLines = TEXT_FILE.test(name) ? lines(path.join(target, name)).length : 0;
    fs.rmSync(path.join(target, name), { force: true });
    changed.push({ file: name, addedLines: 0, removedLines, deltaSummary: '已删除' });
  }
  for (const name of filesUnder(dir, 'assets')) take(name);
  for (const name of ['tuning.json', 'tables.json', 'plan.json']) if (fs.existsSync(path.join(dir, name))) take(name);

  let slots = [];
  try {
    slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots || [];
  } catch {}
  const from = `/games-live/${previewId}/`;
  return {
    changed,
    slots: slots.map(slot =>
      typeof slot.url === 'string' && slot.url.startsWith(from)
        ? { ...slot, url: `/games-live/${projectId}/` + slot.url.slice(from.length) }
        : slot
    )
  };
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
 * A slot's address as the stage at `previewId` loads it: one of a file in the folder is served from the folder, one of
 * a file it does not have is dropped, and one from elsewhere stays.
 */
function keptUrl(dir, url, previewId) {
  if (typeof url !== 'string' || !url) return null;
  const local = /^\/games-live\/[^/]+\/(.+)$/.exec(url);
  if (!local) return url;
  const file = path.resolve(dir, local[1].split(/[?#]/)[0]);
  return file.startsWith(path.resolve(dir) + path.sep) && fs.existsSync(file)
    ? `/games-live/${previewId}/${local[1]}`
    : null;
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
      slots.push({ ...slot, url: keptUrl(dir, slot.url, previewId) });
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

/** The first line an agent answered with, as the creator reads it. */
function answerLine(text) {
  return (
    String(text ?? '')
      .split('\n')
      .map(line => line.replace(/^#+\s*|\*\*|__|`/g, '').trim())
      .find(Boolean) || ''
  ).slice(0, 300);
}

/**
 * The agent's work on a game, from the first request to the last playtest: a new game, or with `edit` a change to a
 * copy of one. `run(prompt, { resume, images })` runs the agent and resolves as `tryRunLocalAgentCli` does;
 * `checkEngine(dir)` and `playtest(round)` are Wing's checks.
 *
 * A new game whose agent wrote a plan in its first turn (`plan.json`) is then built a milestone a turn: the first
 * `through` milestones (at least one), the rest left for the creator to ask for, one at a time, as edits.
 *
 * Resolves with `{ ok: true, spec, engineProblems, engineChecked, rounds, playtests, answers }`, where `answers` are
 * the agent's one-line answers that came with a change and each playtest says whether the agent changed the game
 * after it (`fixed`). A planned game adds `plan` and `milestones`, each with its title, whether its turn finished
 * (`done`) and what the agent said of it. An edit that left every file as it was resolves with `unchanged: true` and
 * is not played. With `{ ok: false, error, signedOut }` when the agent failed or left the game unwritten.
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
  height = 540,
  edit = false,
  through = Infinity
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

  const start = workFingerprint(dir);
  const first = await turn(task, { images: references });
  if (!first.ok) return { ok: false, error: first.error, signedOut: Boolean(first.signedOut) };
  const answers = [answerLine(first.text)].filter(Boolean);
  if (edit && workFingerprint(dir) === start) return { ok: true, unchanged: true, answers, rounds: 0, playtests: [] };

  // The engine's declarations, then what the agent fixed of them, for a few rounds.
  const repairEngine = async (most = engineRounds) => {
    let checked = await checkEngine(dir);
    for (let round = 1; checked.problems.length && round <= most; round++) {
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

  // A new game is built milestone by milestone, as the agent planned it, each in a turn of its own. Between two,
  // Wing checks the code and looks at the game, and the next milestone brings what it saw.
  const plan = edit ? null : readStudioPlan(dir);
  const milestones = [];
  // How many milestones are built now: all of them, or the core alone with the rest left for the creator to ask for.
  const now = plan ? Math.max(1, Math.min(through, plan.milestones.length)) : 0;
  if (plan) {
    answers.length = 0;
    const titles = plan.milestones.map(milestone => milestone.title);
    report(
      'plan',
      now < titles.length
        ? `📋 AI 把游戏分成 ${titles.length} 步：${titles.join(' → ')}。现在先做第 1 步「${titles[0]}」，其余的之后在副导演台逐步搭建`
        : `📋 AI 把游戏分成 ${titles.length} 步来做：${titles.join(' → ')}`,
      { milestones: titles }
    );
    let look = '';
    let lookImages = [];
    for (let index = 0; index < now; index++) {
      const label = `🧱 第 ${index + 1}/${titles.length} 步：${titles[index]}…`;
      report('milestone', label, { milestone: index + 1, milestones: titles });
      const answer = await turn(milestonePrompt(plan, index, { look, through: now }), {
        images: lookImages,
        label
      });
      milestones.push({
        title: titles[index],
        done: answer.ok,
        said: answer.ok ? answerLine(answer.text) : '',
        ...(answer.ok ? {} : { error: answer.error })
      });
      if (!answer.ok) break;
      look = '';
      lookImages = [];
      if (index === now - 1 || readStudioResult(dir, { starter }).problem) continue;
      await repairEngine(1);
      // No playtests at all (`rounds` 0) means no look between milestones either.
      if (!rounds) continue;
      report('playtest', `🎮 第 ${index + 1} 步完成，正在浏览器里看一眼…`);
      const seen = await playtest(`step-${index + 1}`);
      if (!seen.skipped) {
        const names = (seen.shots || []).map(shot => path.relative(dir, shot.file).split(path.sep).join('/'));
        look = describeLook(seen, { width, height, names });
        lookImages = kind === 'codex' ? (seen.shots || []).map(shot => shot.file) : [];
      }
    }
  }

  let result = readStudioResult(dir, { starter });
  if (result.problem) {
    const again = await turn(`Your work is not finished: ${result.problem} Finish the game as AGENTS.md says.`);
    if (!again.ok) return { ok: false, error: again.error };
    result = readStudioResult(dir, { starter });
    if (result.problem) return { ok: false, error: '没有写完游戏：' + result.problem };
  }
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
    const built = plan && now < plan.milestones.length ? { built: now, of: plan.milestones.length } : {};
    const answer = await turn(describePlaytest(seen, { round, width, height, names, edit, ...built }), {
      images: kind === 'codex' ? (seen.shots || []).map(shot => shot.file) : []
    });
    if (!answer.ok) break;
    const changed = workFingerprint(dir) !== before;
    if (!changed) break;
    playtests.at(-1).fixed = true;
    if (!/^\s*DONE\b/i.test(answer.text) && answerLine(answer.text)) answers.push(answerLine(answer.text));
    const after = readStudioResult(dir, { starter });
    if (after.problem) break;
    result = after;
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
    playtests,
    answers,
    ...(plan ? { plan, milestones } : {})
  };
}
