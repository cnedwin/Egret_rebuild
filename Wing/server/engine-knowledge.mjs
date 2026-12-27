// SPDX-License-Identifier: Apache-2.0
/**
 * What an AI writing a game for Wing can read of Egret Engine 7 beyond its llms.txt: the documents of `play` and
 * `play3d` in full, the guide's cards, each learnt from games built on the engine (among them a recipe for each kind
 * of game), and complete example games.
 *
 * A local agent gets them as files in its workspace (`writeEngineKnowledge`). Production prompts carry short
 * release-specific rules and focused checks (`studioGuidance`). `engineKnowledgeSection` can supply a full guide.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { engineGuideDir } from './mcp-server.mjs';

const WING_DIR = path.resolve(import.meta.dirname, '..');

/**
 * The documents of the engine a game in Wing uses, by the dimension of the game. A 3D game's `play3d` takes what
 * `play` takes, so it reads the documents of phones, saves and drawing too, and `world3d.md` for what its world can
 * hold beyond `play3d`: particles, animation, physics, paths, water, terrain and the renderer's effects.
 */
const ENGINE_DOCS = {
  '2d': [
    'play.md',
    'graphics.md',
    'ui-views.md',
    'audio.md',
    'game-kit.md',
    'gestures.md',
    'screen-fit.md',
    'camera-2d.md',
    'tilemap.md',
    'particles.md',
    'physics-2d.md',
    'error-codes.md'
  ],
  '3d': [
    'play3d.md',
    'play.md',
    'world3d-app.md',
    'world3d-character-shapes.md',
    'world3d-residency.md',
    'world3d-offline-lod.md',
    'world3d.md',
    'ui-views.md',
    'graphics.md',
    'audio.md',
    'game-kit.md',
    'gestures.md',
    'screen-fit.md',
    'error-codes.md'
  ]
};

/**
 * The documents of the engine's entries beyond `play`, which a game in Wing may import as a commercial game would:
 * the map of entries first, then screens and controls, input, text and fonts, video, resources and sequences.
 */
const ENTRY_DOCS = [
  'entry-points.md',
  'ui-controls.md',
  'ui-screen-stack.md',
  'ui-layers.md',
  'ui-data-panel.md',
  'ui-examples.md',
  'ui-semantics.md',
  'shared-ui-effects.md',
  'multi-pointer-input.md',
  'pointer-hover.md',
  'keyboard-focus-input.md',
  'gamepad.md',
  'bitmap-font.md',
  'text-input.md',
  'native-text-editing.md',
  'readonly-paragraph-sdk.md',
  'video.md',
  'resource-acquisition-groups.md',
  'sequence-controls.md',
  'local-linear-layout-spec.md',
  'custom-shaders-2d.md',
  'shader-effects-2d.md'
];

/** How to write a 2D shader, step by step, for an agent: beside the effects of `Wing/public/shader-effects/`. */
const SHADER_SKILL = [
  'SKILL.md',
  'references/effects.md',
  'references/language.md',
  'references/repairs.md',
  'references/speed.md'
].map(name => path.join('tools', 'shader-2d', 'skill', name));

/**
 * Programs of the engine's entries, each a folder of `examples/` with its README: the UI controls and screens of a
 * commercial game, input, fonts, video and sound for every game, and the world of each dimension.
 */
const ENTRY_EXAMPLES = {
  both: [
    'ui-controls',
    'ui-inventory',
    'ui-roster-table',
    'ui-settings',
    'ui-tabs',
    'ui-dropdown',
    'ui-tree',
    'ui-text-field',
    'ui-key-navigation',
    'ui-context-menu',
    'bitmap-font',
    'text-input',
    'pointer-hover',
    'multi-pointer',
    'linear-layout',
    'video',
    'sequence-player',
    'audio-mixer'
  ],
  '2d': ['camera-2d', 'tilemap', 'particles', 'physics-2d', 'isometric-map'],
  '3d': ['world3d']
};

/**
 * A ranking of friends for a mini game, by the names an AI finds in its workspace: the program that draws it, and the
 * module that shows its canvas in the game. They are the files that Egret Migrate gives a game.
 */
const FRIENDS = {
  'friends/openDataContext/index.js': 'tools/egret-migrate/rewrite/template-friends/minigame/openDataContext/index.js',
  'friends/shared-canvas.ts': 'tools/egret-migrate/rewrite/kit/shared-canvas.ts'
};

/** The files of an entry example worth reading: its modules and its English README, not its checks. */
function entryExampleFiles(root, folder) {
  const dir = path.join(root, 'examples', folder);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter(name => name === 'README.md' || (/\.(?:mjs|ts|tmj)$/.test(name) && !/^verify|check/.test(name)))
    .sort()
    .map(name => path.join('examples', folder, name));
}

/** The guide also covers modules that are absent from a game's single-file engine. */
export const DISPLAY_RULE =
  "Check the selected engine's declarations and runtime exports before importing optional APIs. Wing's standard Studio build omits @egret/engine/display. Without it, use child order, rectangular hit areas and direct drawing. Keep one engine for the game and its UI.";

/** What Wing tells every AI that makes or changes a game. */
export const SHADER_RULE =
  'Make visual effects such as hit flashes, shine, dissolving, water ripples, shields, distortion and outlines with a 2D shader first: write each to `src/shaders/<name>.ts` with `createShader2D` of `@egret/engine/shader2d`, one `export const` a file. Never use a sprite sheet or change pixels every frame for them. 这类效果先用着色器，写成 src/shaders/<名>.ts，不要用序列帧或每帧改像素。';

/** Complete games written with `play` and `play3d`. */
const ENGINE_EXAMPLES = {
  '2d': ['platformer.mjs', 'breakout.mjs', 'memory.mjs', 'story.mjs'],
  '3d': ['roll3d.mjs', 'lanterns3d.mjs', 'platformer.mjs']
};

/** The guide's areas worth an AI's time while it writes a game in Wing; shipping is Wing's own business. */
const CARD_AREAS = [
  'game',
  'genre',
  'polish',
  'workflow',
  'entries',
  'structure',
  'input',
  'perf',
  'world3d',
  'render',
  'animation',
  'physics',
  'audio',
  'assets',
  'errors'
];

/**
 * The engine guide's tools that Wing's MCP server runs (server/mcp-server.mjs): the `egret` command, which searches the
 * guide, explains an error code and checks a game, with the modules it imports. tools/vendor-game.mjs copies the same
 * files into a game's engine copy.
 */
export const GUIDE_TOOLS = Object.freeze([
  'egret.mjs',
  'egret-result.mjs',
  'egret-guide.mjs',
  'egret-notes.mjs',
  'egret-check.mjs',
  'egret-new.mjs',
  'verify-game.mjs',
  'verify-screens.mjs',
  'lib/file-identity.mjs'
]);

/**
 * Where the engine's documents, guide and examples are: a copy kept with a packaged Wing, or the Egret Engine 7
 * checkout Wing lives in. Null when neither is there; the AI then has the llms.txt alone.
 */
export function engineKnowledgeRoot(
  candidates = [path.join(WING_DIR, 'vendor', 'egret-knowledge'), path.dirname(WING_DIR)]
) {
  return (
    candidates.find(
      dir =>
        fs.existsSync(path.join(dir, 'guide', 'cards')) && fs.existsSync(path.join(dir, 'knowledge-base', 'en', 'docs'))
    ) || null
  );
}

/**
 * Copies what an AI may read of the engine from the checkout `root` to `target`, in the same layout, for a packaged
 * Wing that has no checkout beside it: the documents, the guide's index, areas and cards, and the example games. The
 * guide's tools go with them (GUIDE_TOOLS), with the two error code references, whose rows hold the runtime's own
 * sentences, and the API reference that `egret check` reads the engine's names from, so that the MCP server searches
 * the guide, explains a code and checks a game as the command does.
 */
export function packEngineKnowledge(target, root = engineKnowledgeRoot()) {
  if (!root) throw new Error('No Egret Engine 7 checkout to take the engine knowledge from');
  const copy = relative => {
    const from = path.join(root, relative);
    if (!fs.existsSync(from)) return;
    fs.mkdirSync(path.dirname(path.join(target, relative)), { recursive: true });
    fs.cpSync(from, path.join(target, relative), { recursive: true });
  };
  for (const name of new Set(Object.values(ENGINE_DOCS).flat())) copy(path.join('knowledge-base', 'en', 'docs', name));
  for (const name of new Set(Object.values(ENGINE_EXAMPLES).flat())) copy(path.join('examples', 'play', name));
  for (const name of ENTRY_DOCS) copy(path.join('knowledge-base', 'en', 'docs', name));
  for (const folder of new Set(Object.values(ENTRY_EXAMPLES).flat())) {
    for (const file of entryExampleFiles(root, folder)) copy(file);
  }
  // The whole guide: an AI's workspace still takes the cards of CARD_AREAS alone (writeEngineKnowledge).
  for (const name of ['index.txt', 'resolved.json', 'cases.json', 'areas', 'cards']) copy(path.join('guide', name));
  for (const name of GUIDE_TOOLS) copy(path.join('tools', name));
  for (const name of Object.values(FRIENDS)) copy(name);
  for (const name of SHADER_SKILL) copy(name);
  copy(path.join('knowledge-base', 'Cns', 'docs', 'error-codes.md'));
  copy(path.join('knowledge-base', 'en', 'docs', 'api-reference.md'));
}

/**
 * The engine's llms.txt for a game of this dimension, from the engine the game runs on (`engineDir`, the engine Wing
 * ships unless the game chose a release).
 */
export function engineGuidePath(mode = '2d', engineDir = path.join(WING_DIR, 'vendor')) {
  const bundles = mode === '3d' ? ['egret3d', 'egret2d'] : ['egret2d', 'egret3d'];
  return bundles.map(bundle => path.join(engineDir, bundle, 'llms.txt')).find(file => fs.existsSync(file)) || null;
}

// Use only the tools shipped with Wing or in its own checkout. A caller's root supplies card data, never code.
function guideTools() {
  const dir = engineGuideDir();
  return dir && createRequire(import.meta.url)(path.join(dir, 'tools', 'egret-guide.mjs'));
}

// Share the packaged guide's routing rules with the checkout.
export function motionGuide(query, mode) {
  return guideTools()?.characterMotionGuide?.(query, mode);
}

/** Every card of the guide: its area, file, id, title, the words it answers to and its text. */
export function readEngineCards(root = engineKnowledgeRoot()) {
  if (!root) return [];
  const tools = guideTools();
  if (!tools) return [];
  const cards = [];
  for (const area of CARD_AREAS) {
    const dir = path.join(root, 'guide', 'cards', area);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs
      .readdirSync(dir)
      .filter(file => file.endsWith('.txt'))
      .sort()) {
      const file = path.join(dir, name);
      const text = fs.readFileSync(file, 'utf8');
      const card = tools.parseCard(text, file);
      if (card.id) cards.push({ area, name, ...card });
    }
  }
  return cards;
}

/** The ids a card says to read first, in its `**Read first.**` line. */
function readFirst(card) {
  const line = /\*\*Read first\.\*\*([^\n]*)/.exec(card.text)?.[1] || '';
  return [...line.matchAll(/`([a-z0-9-]+)`/g)].map(match => match[1]);
}

/**
 * The recipes of the guide whose words a description uses, the best first: a survivors-like for 割草, a tower
 * defence for 塔防. Each comes with the cards it says to read first.
 */
export function genreRecipesFor(text, cards = readEngineCards()) {
  const said = String(text || '');
  const genres = cards.filter(card => card.area === 'genre');
  const byId = new Map(cards.map(card => [card.id, card]));
  const searchGenre = guideTools()?.searchGenre;
  // Older packaged guides have the parser but no genre-specific search.
  const ranked = searchGenre
    ? searchGenre(genres, said)
    : genres
        .map(card => ({
          card,
          hits: card.triggers.filter(word => word && said.toLowerCase().includes(String(word).toLowerCase())).length
        }))
        .filter(found => found.hits > 0)
        .sort((a, b) => b.hits - a.hits);
  return ranked.map(({ card }) => ({
    card,
    first: readFirst(card)
      .map(id => byId.get(id))
      .filter(Boolean)
  }));
}

/** The recipe of a kind of game Wing tells apart (`GENRES`) where the guide has it under another name, and of a 3D one. */
const RECIPE_OF = {
  action: 'side-scroller',
  platformer: 'side-scroller',
  strategy: 'tactics-strategy',
  cards: 'match-cards',
  story: 'story-sim',
  romance: 'story-sim',
  idle: 'management'
};
const RECIPE_OF_3D = { action: 'action-3d', shooter: 'action-3d' };

/**
 * The recipes that may suit a game, as cards, the surest first: those of its `kinds` (ids of Wing's genres or of
 * recipes), in their order, then those whose words `brief` uses. A single word sends no flat game to a recipe for 3D
 * alone: one of mowing down crowds had been sent to that of duels by its 打击感.
 */
export function recipesFor({ brief = '', mode = '2d', kinds = [] } = {}, cards = readEngineCards()) {
  const named = kinds.map(kind => {
    const name = (mode === '3d' && RECIPE_OF_3D[kind]) || RECIPE_OF[kind] || kind;
    return cards.find(card => card.area === 'genre' && [name, `genre-${name}`].includes(card.id));
  });
  const read = genreRecipesFor(brief, cards)
    .map(({ card }) => card)
    .filter(card => mode === '3d' || card.applies.some(entry => !entry.endsWith('3d')));
  return [...new Set([...named.filter(Boolean), ...read])];
}

/** What a workspace's `engine/README.md` says: what lies where, and how a game in Wing differs from the guide's. */
function knowledgeIndex({ mode, docs, entryDocs, examples, entryExamples, friends, shaders, cards, recipes }) {
  const areas = [...new Set(cards.map(card => card.area))];
  return `# Egret Engine 7, for a game in Egret Wing

Open \`llms.txt\` for the full API guide when needed. Read only the sections relevant to this game.

- \`docs/\`: ${docs.map(name => `\`${name}\``).join(', ')}. ${mode === '3d' ? '`play3d.md` and `world3d-app.md` cover the 3D world, models, materials, lights and shadows; `world3d.md` what the world can hold beyond them: particles, animation clips, physics, paths, trails, water, terrain and the effects of the renderer.' : '`play.md` is every option and call of `play` in full.'} \`ui-views.md\` describes screens as data with \`game.show\`: panels, pictures, scrolling lists and rows for rosters, shops and inventories, kept bound to the game's state.
- \`guide/cards/<area>/\`: small cards, each learnt from games built on the engine. Areas: ${areas.join(', ')}. Search them with your tools for a word or an API name. \`guide/cards/genre/\` holds a recipe for each kind of game: its loop, how its files are split, the cards to read first and what done means.
${
  entryDocs.length
    ? `- The whole engine, beyond \`play\`: \`docs/entry-points.md\` names every entry and what it holds; ${entryDocs
        .filter(name => name !== 'entry-points.md')
        .map(name => `\`${name}\``)
        .join(', ')} describe its screens and controls, input, gamepads, fonts, text, video, resources and sequences.\n`
    : ''
}- \`examples/\`: complete games: ${examples.map(name => `\`${name}\``).join(', ')}.${entryExamples.length ? ` Programs of the engine's entries, each a folder with its README: ${entryExamples.map(name => `\`${name}/\``).join(', ')}.` : ''}
- The project's \`types/egret/\` holds the engine's type declarations, and \`types/egret7-wing.d.ts\` Wing's runtime: they say exactly what each call takes. If a documented call is missing from the declarations, it may require a newer engine or an optional module.
${recipes.length ? `\nRecipes that may suit this game: ${recipes.map(card => `\`guide/cards/genre/${card.name}\``).join(', ')}. Wing found them by its kind and its words: make sure that such a game plays like this one.\n` : ''}
${
  shaders
    ? `## Effects with 2D shaders

${SHADER_RULE} \`examples/shader-effects/effects.json\` tells of finished effects, what each is good for, its cost and its parameters; copy the nearest from \`examples/shader-effects/effects/\` and change it. \`tools/shader-2d/skill/SKILL.md\` leads through the work. Its commands are not here: Wing checks every shader when you are done and gives mistakes back with their lines, and \`wing_check_shader\` and \`wing_preview_shader\` of Wing's MCP server do so before, where you have them. People tune the parameters in Wing, which keeps their values in \`src/shaders/params.json\`: leave that file as it is.

`
    : ''
}## How a game in Wing differs from the guide

- Import \`wingPlay\` (2D) or \`wingPlay3d\` (3D) from \`'@egret/wing/runtime'\`. They take the same options as \`play\` and \`play3d\` and give the same \`game\`; \`setup\` and \`update\` also receive \`wing\`, Wing's hooks. Engine classes and types come from \`'@egret/2d'\` or \`'@egret/3d'\`, or from the engine's own entries (below). \`play\` is where a game starts, not a limit: a game of commercial scale builds its screens, controls and world with the whole engine.
- The guide's commands (\`node vendor/egret.mjs …\`, \`npm test\`, \`verify-game\`) are not available here, nor the examples' \`index.html\` pages and their own canvas: a game in Wing has its stage from \`wingPlay\`. Where an entry's example makes an engine, a scope, a host or a canvas for itself, use \`game.engine\`, \`game.scope\` and \`game.canvas\`, and add what it builds to \`game.world\` or, for screens over the world, \`game.ui\`. Wing checks the code against the engine's declarations and plays the game in a browser, then sends you what it found and pictures of the game.
- Wing maps supported imports from \`@egret/engine/...\` to the selected engine for the game's mode (\`@egret/engine/ui\`, \`@egret/engine/input\`, \`@egret/engine/web/gamepad\`, \`@egret/engine/bitmapfont\`, \`@egret/engine/video\`). ${DISPLAY_RULE} Where a card names \`src/sim\` files, keep the idea: rules apart from the picture, data in tables, the view drawing the state.
${
  friends
    ? `- **A ranking of friends** in a WeChat or Douyin mini-game is drawn by a small program beside the game, which alone may read what friends have scored. Copy \`friends/openDataContext/index.js\` to \`minigame/openDataContext/index.js\`, where Wing finds it for both platforms, and \`friends/shared-canvas.ts\` to \`src/shared-canvas.ts\`. Give \`${mode === '3d' ? 'wingPlay3d' : 'wingPlay'}\` the option \`onFrameTiming: drawSharedCanvas\`. Where there is a \`wx\`, or a \`tt\` in Douyin, save each best score as words: \`wx.setUserCloudStorage({ KVDataList: [{ key: 'score', value: String(score) }] })\`. Show the ranking with \`const board = showSharedCanvas(game, { x, y, width, height, message: { command: 'open', key: 'score', title: '好友排行' } })\`, its place in units of \`game.ui\`. It covers all that the game draws there, so put the buttons beside it: \`board.post({ command: 'next' })\` and \`'previous'\` turn its pages, \`board.dispose()\` takes it away. The program draws anew at every message, by the size that \`sharedCanvas\` has then: keep that when you change its look. A browser has no such canvas and no friends, so the game must go on without them, and only a phone shows the real ranking.\n`
    : ''
}${
  mode === '3d'
    ? `- What \`world3d.md\` imports from \`@egret/engine/world3d\` may be imported so, or from \`'@egret/3d'\`: one engine. Under \`play3d\` the world is already made: add what you build to \`game.scene\`, reach the renderer as \`game.app.renderer\` (its \`postProcess\` sets the mood after \`game.look\`), and call an animation mixer's \`update(dt)\` in \`update\`. \`findGridPath3D\` finds a way across a grid of tiles, for units that walk a map.
- Your task's section on art says what to build the world's models with and how to look at one while you work. \`examples/models\`, \`tools/model-preview.mjs\` and \`tools/bake-models.mjs\`, which the documents name, are not here.
`
    : `- In a WeChat or Douyin mini-game the stage keeps the shape of its design and stands clear of the platform's own button, whatever its \`fit\`. A game that fills the window of a page by its \`fit\` (\`'expand'\`, \`'fixedWidth'\` and the like) does so there as well with \`wholeWindow: true\`, an option of \`wingPlay\` that \`play\` does not have. Then keep what matters inside \`game.safe\`, with \`game.pin\` or in \`arrange\`: it also clears that button. Leave the option out with \`'contain'\`: the stage would keep its shape, and that button could cover a corner of it.
- What a card, a recipe or a document imports from \`@egret/engine/camera\`, \`@egret/engine/tilemap\`, \`@egret/engine/particles\` or \`@egret/engine/physics2d\` may be imported so, or from \`'@egret/2d'\`, one engine: \`createCamera2D\`, \`createTileMap\` and \`importTiledMap\`, \`createParticleEmitter\`, \`createPhysicsWorld\`. \`game.view\`, \`game.tiles\` and \`game.burst\` are the short way to scroll, lay tiles and throw pieces; the entries are for a camera that follows, zooms and shakes, maps made in Tiled, emitters that keep running, and bodies that fall, bounce and collide. Their engine is \`game.engine\` and their scope \`game.scope\`; add what they make to \`game.world\`, and call their \`update(seconds)\` or \`step(seconds)\` in \`update\`.
- \`play\` places \`game.world\` itself every frame, from \`game.view\`. Give a camera an empty \`game.sprite()\` as its \`world\`, with \`width: game.width, height: game.height\`, make the level inside that sprite, and leave \`game.view\` at 0.
- Skeletal animation: a simple jointed motion, such as a wing, a tail or an arm swinging at a joint, is code. Nest the parts in \`game.sprite()\` containers, put each part's joint at its container's origin, and turn the containers each frame. Use Egret Bones for new 2D characters. MotionForge makes a .bones.json with atlas pages. Keep the existing spine2d slot kind and create the actor with wing.slot2d. Trigger wing.act(actor, 'attack') once per action. Subscribe to wing.onAnimationEvent(actor, e => ...) to time a cue at e.clip === 'attack' && e.name === 'hit'. Do not use a fixed delay or let missing assets block game rules. Use wing.setSkin(actor, name) for a known skin. On Egret Bones, wing.setAttachment(actor, slotName, key) pins an existing attachment for one actor. Use a skeleton slot name, not the project resource ID. Pass null to hide or omit the key to resume animation control. For a face with defined expressions, wing.setExpression(actor, name, seconds) temporarily overlays the current motion and wardrobe. Omit seconds to hold and pass null as the name to clear. Use only expression names in the rig. Retargeting and spring follow in Retro yield ordinary clips, so play them with wing.act without a second simulation. If available in the selected Wing types, wing.setAnimationState(actor, clip) holds the base clip, wing.setAnimationLayers(actor, [{animation,mask:[bone]}]) adds a bone overlay, and wing.setBoneConstraints(actor, list) applies limits, IK or follow after expressions. Clear overrides with null. Skeleton Y is up. Never guess clip, joint or marker names. Existing Spine 4.3 imports use the separate licensed Spine Core player.
`
}`;
}

const REPOSITORY = 'https://github.com/cnedwin/Egret_rebuild/blob/';

/** Downloaded releases have engine.json. A built-in bundle carries its own package.json instead. */
function guideRevision(file) {
  const bundle = path.dirname(file);
  for (const manifest of [path.resolve(bundle, '..', 'engine.json'), path.join(bundle, 'package.json')]) {
    try {
      const { version } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
      if (/^\d+\.\d+\.\d+$/.test(version)) return 'v' + version;
    } catch {}
  }
  return 'main';
}

/** Use only files copied on this pass. A reused workspace may still contain files from a different engine. */
function workspaceGuide(file, copies) {
  const revision = guideRevision(file);
  return fs
    .readFileSync(file, 'utf8')
    .replace(`<${REPOSITORY}main/llms.txt>`, `<${REPOSITORY}${revision}/llms.txt>`)
    .replace(/\]\(([^()\s#]+)(#[^()\s]*)?\)/g, (link, target, anchor = '') => {
      // New standalone bundles pin their links to a source revision. Retain that pin for online-only pages.
      const online = target.startsWith(REPOSITORY);
      const source = online ? target.slice(REPOSITORY.length).replace(/^[^/]+\//, '') : target.replace(/^\.\//, '');
      if (copies.has(source)) return `](${copies.get(source)}${anchor})`;
      if (online || /^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(target)) return link;
      return `](${REPOSITORY}${revision}/${source}${anchor})`;
    });
}

/**
 * Writes what an AI can read of the engine under `dir` (`engine/` in a workspace): the llms.txt, the documents for
 * the game's dimension, the guide's cards and the example games. The index names the first two of `recipes`
 * (`recipesFor`).
 * Returns what was written; with no knowledge found, only the llms.txt and the index.
 */
export function writeEngineKnowledge(
  dir,
  { mode = '2d', recipes = [], root = engineKnowledgeRoot(), engineDir = undefined } = {}
) {
  fs.mkdirSync(dir, { recursive: true });
  const written = [];
  const copies = new Map();
  const copy = (from, to) => {
    if (!from || !fs.existsSync(from)) return false;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    const target = path.relative(dir, to).split(path.sep).join('/');
    written.push(target);
    copies.set(path.relative(root, from).split(path.sep).join('/'), target);
    return true;
  };
  const docs = root
    ? ENGINE_DOCS[mode === '3d' ? '3d' : '2d'].filter(name =>
        copy(path.join(root, 'knowledge-base', 'en', 'docs', name), path.join(dir, 'docs', name))
      )
    : [];
  const examples = root
    ? ENGINE_EXAMPLES[mode === '3d' ? '3d' : '2d'].filter(name =>
        copy(path.join(root, 'examples', 'play', name), path.join(dir, 'examples', name))
      )
    : [];
  const entryDocs = root
    ? ENTRY_DOCS.filter(name =>
        copy(path.join(root, 'knowledge-base', 'en', 'docs', name), path.join(dir, 'docs', name))
      )
    : [];
  const entryExamples = root
    ? [...ENTRY_EXAMPLES.both, ...ENTRY_EXAMPLES[mode === '3d' ? '3d' : '2d']].filter(
        folder =>
          entryExampleFiles(root, folder).filter(file => copy(path.join(root, file), path.join(dir, file))).length > 0
      )
    : [];
  if (root) copy(path.join(root, 'guide', 'cases.json'), path.join(dir, 'guide', 'cases.json'));
  const friends =
    root !== null && Object.entries(FRIENDS).every(([name, file]) => copy(path.join(root, file), path.join(dir, name)));
  if (friends && mode === '3d') {
    // One engine: that of a 3D game has all that the module takes.
    const file = path.join(dir, 'friends', 'shared-canvas.ts');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace("from '@egret/2d'", "from '@egret/3d'"));
  }
  const skill = root ? SHADER_SKILL.filter(name => copy(path.join(root, name), path.join(dir, name))) : [];
  const effects = path.join(WING_DIR, 'public', 'shader-effects');
  const shaders = skill.length > 0 && fs.existsSync(path.join(effects, 'effects.json'));
  if (shaders) {
    const to = path.join(dir, 'examples', 'shader-effects');
    copy(path.join(effects, 'effects.json'), path.join(to, 'effects.json'));
    for (const name of fs.readdirSync(path.join(effects, 'effects')).sort())
      if (name.endsWith('.mjs')) copy(path.join(effects, 'effects', name), path.join(to, 'effects', name));
  }
  const cards = readEngineCards(root);
  for (const card of cards) copy(card.file, path.join(dir, 'guide', 'cards', card.area, card.name));
  const guideFile = engineGuidePath(mode, engineDir);
  if (guideFile) {
    fs.writeFileSync(path.join(dir, 'llms.txt'), workspaceGuide(guideFile, copies));
    written.push('llms.txt');
  }
  fs.writeFileSync(
    path.join(dir, 'README.md'),
    knowledgeIndex({
      mode,
      docs,
      entryDocs,
      examples,
      entryExamples,
      friends,
      shaders,
      cards,
      recipes: recipes.slice(0, 2)
    })
  );
  written.push('README.md');
  return {
    written,
    docs: [...docs, ...entryDocs],
    examples,
    entryExamples,
    cards: cards.length,
    recipes: recipes.slice(0, 2).map(card => card.id)
  };
}

/** Budget per injected guide section, including the API excerpt, cards, instructions and markup. */
export const STUDIO_GUIDE_LIMIT = 5000;

/** Keep complete rules and signature rows from the selected release. Older guides may have no matching headings. */
function apiExcerpt(mode, engineDir) {
  const file = engineGuidePath(mode, engineDir);
  if (!file) return '';
  const source = fs.readFileSync(file, 'utf8').trim();
  const sections = source.split(/^## /m);
  const lines = title => sections.find(section => section.startsWith(title))?.split(/\r?\n/) || [];
  const rules = lines('Rules that are easy to get wrong')
    .filter(line => line.startsWith('- '))
    .slice(0, 6);
  const calls = lines(mode === '3d' ? '3D' : 'Input')
    .filter(line => line.startsWith('| '))
    .slice(0, 6);
  const excerpt = [...rules, ...calls].join('\n') || source.split(/\r?\n\r?\n/)[0];
  if (!excerpt || excerpt.length > 1500 || excerpt.includes('```')) return '';
  return '\n\nSelected release API (' + mode + ')\n<egret_engine_guide>\n' + excerpt + '\n</egret_engine_guide>';
}

/**
 * Whether an edit asks for something to look better in words that name no mechanism: "再精细一点", "more realistic". A
 * clause about what is no model, such as a button, the sky, a movement or the story, does not count. 小丑 is a clown, so 丑 counts
 * after 太, 很 or 好 alone.
 */
const BETTER_LOOK =
  /精细|精致|细致|逼真|写实|[更再够太]真实|真实(?:一点|一些|感)|好看|漂亮|难看|[太很好]丑|粗糙|简陋|细节(?:再?多|更多|太少|不够|丰富)|(?:更多|加点|加些)细节|\b(?:finer|nicer|prettier|ugly|lifelike|more (?:real|realistic|refined|detail|detailed)|better[- ]looking|look(?:s|ing)? (?:better|nicer|finer|cheap|crude|rough|plain|too \w+))\b/i;
const NO_MODEL =
  /着色器|闪白|流光|扫光|溶解|消融|水波|波纹|涟漪|护盾|能量盾|扭曲|热浪|描边|勾边|外发光|传送门|冰冻|结冰|按钮|界面|菜单|标题|图标|文字|字体|写得|立绘|头像|图片|背景|天空|水面|海面|下雨|下雪|天气|昼夜|灯光|光照|阴影|特效|粒子|爆炸|动作|动画|声音|音效|音乐|镜头|剧情|故事|对话|台词|教程|排行|关卡设计|规则|玩法|难度|数值|手感|物理|\b(?:buttons?|menus?|ui|hud|titles?|icons?|fonts?|text|portraits?|backgrounds?|sky|weather|water|lighting|shadows?|effects?|particles?|explosions?|animations?|motion|sounds?|music|camera|story|plot|dialogues?|tutorials?|leaderboards?|level design|rules?|gameplay|difficulty|balance|controls|physics|ai)\b/i;
const asksForLook = request =>
  request.split(/[，,。.！!？?；;\n]/).some(clause => BETTER_LOOK.test(clause) && !NO_MODEL.test(clause));
/** Whether a request names an effect that a 2D shader draws: "受击闪白", "加一道流光", "outline the hero". */
const SHADER_LOOK =
  /着色器|闪白|(?:受击|被击|命中|受伤)[^，,。.]{0,6}闪|流光|扫光|溶解|消融|水波|波纹|涟漪|水面|护盾|能量盾|扭曲|热浪|热气|描边|勾边|轮廓光|外发光|传送门|冰冻|结冰|石化|燃烧|全息|随风|\b(?:shaders?|hit[- ]?flash(?:es)?|flash(?:es)? white|white flash|shine|sheen|glint|dissolv(?:e|es|ing)|ripples?|water (?:surface|waves?)|(?:energy |force )?shields?|distort(?:s|ed|ion)?|heat[- ]?haze|outlin(?:e|es|ed|ing)|portals?|freez(?:e|es|ing)|frozen|burning|hologra(?:m|ms|phic)|sway(?:s|ing)?)\b/i;
export const asksForShader = request => SHADER_LOOK.test(request);

/**
 * Freeze the same delivery checks for the playtest, reviewer, polish and re-check. Keep the game's genre stable
 * through an edit. A symptom in a request can select a check even when there is no matching recipe.
 */
export function studioGuidance({ brief = '', request = '', genre = '', mode = '2d', animation, engineDir } = {}) {
  const cards = readEngineCards();
  const recipe =
    recipesFor({ brief, mode, kinds: [genre] }, cards)[0] || recipesFor({ brief: request, mode }, cards)[0];
  const tools = guideTools();
  const recommend = tools?.recommendPolish;
  // An edit is its own task. Search once with the project's dimension, keeping
  // the guide's priority for a named API, migration or packaging request.
  const edit = request.trim();
  const match = edit && tools?.search(cards, edit, mode)[0];
  const editCard =
    match &&
    (match.exact ||
      match.routed ||
      match.card.triggers.some(
        trigger => request.toLowerCase().includes(String(trigger).toLowerCase()) && String(trigger).length >= 3
      ))
      ? match.card
      : undefined;
  let motion;
  if (edit) {
    if (editCard?.id === 'wing-bones' || editCard?.id === 'model-in-code') motion = motionGuide(edit, mode);
  } else if (mode === '2d' && animation) {
    if (animation === 'bones') motion = 'wing-bones';
  } else motion = motionGuide(brief, mode);
  const wanted = motion ? cards.find(card => card.id === motion) : editCard;
  const task =
    wanted?.id === 'wing-bones' && (mode === '3d' || (animation && animation !== 'bones')) ? undefined : wanted;
  // Of a 3D game such a request asks for better models, when no card answers its words.
  const lookCard =
    mode === '3d' && !wanted && asksForLook(edit) ? cards.find(card => card.id === 'model-in-code') : undefined;
  const guideFile = engineGuidePath(mode, engineDir);
  const version = guideFile && guideRevision(guideFile).match(/^v(.+)$/)?.[1];
  const taskBlock = card => {
    const notice = tools.projectNotice(card, {
      engine: version,
      summary: 'selected engine=' + (version || 'unconfirmed')
    });
    return '\n\n<egret_task_card id="' + card.id + '">\n' + notice + card.body + '\n</egret_task_card>';
  };
  const api = apiExcerpt(mode, engineDir);
  const query = [request, brief].join('\n');
  const section = phase => {
    const selected = recommend?.(cards, { genre: recipe?.id, phase, query }) || [];
    const checks = [];
    let text = api;
    if (asksForShader(edit || brief)) {
      text +=
        '\n\n<egret_shader_effects>\n' +
        SHADER_RULE +
        ' With files at hand read `tools/shader-2d/skill/SKILL.md` and start from the nearest effect of `examples/shader-effects/`, both beside the engine guide. Give each parameter a default, a range and a label. Keep one material and give each object its value with `setShaderParameter`.\n</egret_shader_effects>';
    }
    // Props can need local movement without naming a clip or animation workflow.
    if (mode === '3d' && !motion && !task && /模型|\b(?:glb|gltf|model)\b/i.test(edit || brief)) {
      text +=
        '\n\nCheck models.guide.json and types/egret7-wing.d.ts. Use wing.slot3d for a model and wing.act only for verified clips. With no clips, inspect the moving parts and animate their transforms.';
    }
    let taskText = '';
    if (task && !['polish', 'genre'].includes(task.area) && (mode === '3d' || !task.applies.includes('world3d'))) {
      taskText = taskBlock(task);
      if (motion) {
        const look =
          mode === '3d'
            ? 'Check models.guide.json, types/egret7-wing.d.ts and world3d.md. Use wing.slot3d for a model and wing.act(actor, clipName) once for an existing action. Movement selects locomotion. Keep existing rigs. Check for joints before moving limbs.'
            : 'Check types/egret7-wing.d.ts and bones.guide.json when available. Use wing.slot2d. Check joint names before wing.setAnimationLayers. For existing Spine 4.3 use its own player via wing.slot2d and wing.act(actor, clipName). Never apply Egret Bones layer or expression controls to Spine.';
        text +=
          '\n\n' +
          look +
          ' Compare anticipation, contact, recovery, foot drift and loop seams at game scale. Measure frame time alone and in crowds. Preserve event timing. Mark unmeasured results.';
      }
    }
    // Reserve the whole task first. A coincidental genre cue, such as "running",
    // must not push an explicit request or a character's guide past the budget.
    const limit = STUDIO_GUIDE_LIMIT - taskText.length;
    if (recipe || selected.length) {
      let heading =
        '\n\nEgret guide · ' +
        phase +
        '\nUse only checks that fit the requested game and this task. Keep Wing’s imports, file layout and response format.' +
        '\nFor each applicable card ID, plan its Replay from a known start. Run it when permitted. Compare actual and expected results before and after a change. ' +
        'Use only available tools and observations. Mark missing evidence unverified. Leave unverified fixes open on re-check. Never infer a pass or a defect from a card.';
      for (const card of [recipe, ...selected].filter(Boolean)) {
        // Wing supplies the file and command contract. Keep the genre loop and replay, plus complete polish cards.
        const body =
          card === recipe
            ? card.body
                .split('\n')
                .filter(line => /^\*\*(Loop|Replay)\.\*\*/.test(line))
                .join('\n\n')
            : card.body;
        const block = '\n\n<egret_engine_card id="' + card.id + '">\n' + body + '\n</egret_engine_card>';
        if (!body || text.length + heading.length + block.length > limit) continue;
        text += heading + block;
        heading = '';
        const replay = /^\*\*Replay\.\*\* (.+)$/m.exec(body)?.[1];
        if (replay) checks.push({ phase, id: card.id, replay });
      }
    }
    if (text.length + taskText.length <= STUDIO_GUIDE_LIMIT) text += taskText;
    if (lookCard) {
      // A guess from general words takes no room from the recipe and its checks: beside them the card is only named.
      const named = `\n\nFor the look of a model read the guide's card \`${lookCard.area}/${lookCard.name}\`, if you have its files.`;
      text += [taskBlock(lookCard), named].find(part => text.length + part.length <= STUDIO_GUIDE_LIMIT) ?? '';
    }
    return { text, checks };
  };
  return { prototype: section('prototype'), content: section('content'), delivery: section('delivery') };
}

/**
 * A prompt for a model without file tools. Reserve the matching recipe before deciding whether the whole guide
 * fits. Count the introductory text, tags and separators too, and never cut through a card or a code sample. The
 * selected guide may be longer than the available space. Keep the capability check in the shorter version too.
 */
export function engineKnowledgeSection({ brief = '', mode = '2d', budget = 64000, engineDir = undefined } = {}) {
  if (!(budget > 0)) return '';
  const guideFile = engineGuidePath(mode, engineDir);
  const guide = guideFile ? fs.readFileSync(guideFile, 'utf8').trim() : '';
  const [recipe] = genreRecipesFor(brief);
  const block = card => `\n\n<egret_engine_card id="${card.id}">\n${card.body}\n</egret_engine_card>`;
  const intro =
    '\n\nCARDS OF THE ENGINE GUIDE. Use the recipe and its recommended reading for the game in Wing. Adapt any files and commands to the tools available here.';
  let cards = recipe ? block(recipe.card) : '';
  if (cards.length > budget) cards = '';
  if (cards && intro.length + cards.length <= budget) cards = intro + cards;
  let heading = '';
  if (guide) {
    const full = `\n\nEGRET ENGINE 7'S OWN GUIDE: its llms.txt, shipped with the engine this game runs on. It is the authority for every engine call; where Wing's notes above differ from it, follow the guide. Its links point to documents you cannot open. ${DISPLAY_RULE}\n<egret_engine_guide>\n${guide}\n</egret_engine_guide>`;
    const opening = guide
      .split(/\r?\n\r?\n/)
      .slice(0, 2)
      .join('\n\n');
    const short = `\n\nOpening of the engine guide. ${DISPLAY_RULE}\n<egret_engine_guide>\n${opening}\n</egret_engine_guide>`;
    if (full.length + cards.length <= budget) heading = full;
    else if (short.length + cards.length <= budget) heading = short;
  }
  if (cards) {
    for (const card of recipe.first) {
      const next = block(card);
      if (heading.length + cards.length + next.length > budget) break;
      cards += next;
    }
  }
  return heading + cards;
}
