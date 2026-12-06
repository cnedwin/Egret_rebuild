// SPDX-License-Identifier: Apache-2.0
/**
 * What an AI writing a game for Wing can read of Egret Engine 7 beyond its llms.txt: the documents of `play` and
 * `play3d` in full, the guide's cards, each learnt from games built on the engine (among them a recipe for each kind
 * of game), and complete example games.
 *
 * A local agent gets them as files in its workspace (`writeEngineKnowledge`). A model without file tools gets the
 * guide, the recipe of the game's kind and the cards that recipe says to read first (`engineKnowledgeSection`).
 */
import fs from 'node:fs';
import path from 'node:path';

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

/** Complete games written with `play` and `play3d`. */
const ENGINE_EXAMPLES = {
  '2d': ['platformer.mjs', 'breakout.mjs', 'memory.mjs', 'story.mjs'],
  '3d': ['roll3d.mjs', 'lanterns3d.mjs', 'platformer.mjs']
};

/** The guide's areas worth an AI's time while it writes a game in Wing; shipping is Wing's own business. */
const CARD_AREAS = [
  'game',
  'genre',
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
 * Wing that has no checkout beside it: the documents, the guide's index and cards, and the example games.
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
  copy(path.join('guide', 'index.txt'));
  for (const area of CARD_AREAS) copy(path.join('guide', 'cards', area));
}

/** The engine's llms.txt for a game of this dimension, as Wing serves the engine. */
export function engineGuidePath(mode = '2d') {
  const bundles = mode === '3d' ? ['egret3d', 'egret2d'] : ['egret2d', 'egret3d'];
  return (
    bundles.map(bundle => path.join(WING_DIR, 'vendor', bundle, 'llms.txt')).find(file => fs.existsSync(file)) || null
  );
}

function frontMatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) return {};
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const field = /^(\w+):\s*(.*)$/.exec(line);
    if (field) fields[field[1]] = field[2];
  }
  let triggers = [];
  try {
    triggers = JSON.parse(fields.triggers || '[]');
  } catch {}
  return { id: fields.id, title: fields.title, triggers: Array.isArray(triggers) ? triggers.map(String) : [] };
}

/** Every card of the guide: its area, file, id, title, the words it answers to and its text. */
export function readEngineCards(root = engineKnowledgeRoot()) {
  if (!root) return [];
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
      const meta = frontMatter(text);
      if (meta.id) cards.push({ area, file, name, ...meta, text });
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
  const said = String(text || '').toLowerCase();
  const byId = new Map(cards.map(card => [card.id, card]));
  return cards
    .filter(card => card.area === 'genre')
    .map(card => ({ card, hits: card.triggers.filter(word => word && said.includes(word.toLowerCase())).length }))
    .filter(found => found.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .map(({ card }) => ({
      card,
      first: readFirst(card)
        .map(id => byId.get(id))
        .filter(Boolean)
    }));
}

/** What a workspace's `engine/README.md` says: what lies where, and how a game in Wing differs from the guide's. */
function knowledgeIndex({ mode, docs, examples, cards, recipes }) {
  const areas = [...new Set(cards.map(card => card.area))];
  return `# Egret Engine 7, for a game in Egret Wing

Read \`llms.txt\` first: it is the engine's own short guide. Then read what the game needs:

- \`docs/\`: ${docs.map(name => `\`${name}\``).join(', ')}. ${mode === '3d' ? '`play3d.md` and `world3d-app.md` cover the 3D world, models, materials, lights and shadows; `world3d.md` what the world can hold beyond them: particles, animation clips, physics, paths, trails, water, terrain and the effects of the renderer.' : '`play.md` is every option and call of `play` in full.'} \`ui-views.md\` describes screens as data with \`game.show\`: panels, pictures, scrolling lists and rows for rosters, shops and inventories, kept bound to the game's state.
- \`guide/cards/<area>/\`: small cards, each learnt from games built on the engine. Areas: ${areas.join(', ')}. Search them with your tools for a word or an API name. \`guide/cards/genre/\` holds a recipe for each kind of game: its loop, how its files are split, the cards to read first and what done means.
- \`examples/\`: complete games: ${examples.map(name => `\`${name}\``).join(', ')}.
- The project's \`types/egret/\` holds the engine's type declarations, and \`types/egret7-wing.d.ts\` Wing's runtime: they say exactly what each call takes.
${recipes.length ? `\nThe recipes closest to this game: ${recipes.map(({ card }) => `\`guide/cards/genre/${card.name}\``).join(', ')}.\n` : ''}
## How a game in Wing differs from the guide

- Import \`wingPlay\` (2D) or \`wingPlay3d\` (3D) from \`'@egret/wing/runtime'\`. They take the same options as \`play\` and \`play3d\` and give the same \`game\`; \`setup\` and \`update\` also receive \`wing\`, Wing's hooks. Engine classes and types come from \`'@egret/2d'\` or \`'@egret/3d'\`.
- The guide's commands (\`node vendor/egret.mjs …\`, \`npm test\`, \`verify-game\`) are not available here. Wing checks the code against the engine's declarations and plays the game in a browser, then sends you what it found and pictures of the game.
- Where a card names \`@egret/engine/...\` entries or \`src/sim\` files, keep the idea: rules apart from the picture, data in tables, the view drawing the state.
${
  mode === '3d'
    ? `- What \`world3d.md\` imports from \`@egret/engine/world3d\` comes from \`'@egret/3d'\`. Under \`play3d\` the world is already made: add what you build to \`game.scene\`, reach the renderer as \`game.app.renderer\` (its \`postProcess\` sets the mood after \`game.look\`), and call an animation mixer's \`update(dt)\` in \`update\`. \`findGridPath3D\` finds a way across a grid of tiles, for units that walk a map.
`
    : `- What a card, a recipe or a document imports from \`@egret/engine/camera\`, \`@egret/engine/tilemap\`, \`@egret/engine/particles\` or \`@egret/engine/physics2d\` comes from \`'@egret/2d'\`: \`createCamera2D\`, \`createTileMap\` and \`importTiledMap\`, \`createParticleEmitter\`, \`createPhysicsWorld\`. \`game.view\`, \`game.tiles\` and \`game.burst\` are the short way to scroll, lay tiles and throw pieces; the entries are for a camera that follows, zooms and shakes, maps made in Tiled, emitters that keep running, and bodies that fall, bounce and collide. Their engine is \`game.engine\` and their scope \`game.scope\`; add what they make to \`game.world\`, and call their \`update(seconds)\` or \`step(seconds)\` in \`update\`.
- \`play\` places \`game.world\` itself every frame, from \`game.view\`. Give a camera an empty \`game.sprite()\` as its \`world\`, with \`width: game.width, height: game.height\`, make the level inside that sprite, and leave \`game.view\` at 0.
`
}`;
}

/**
 * Writes what an AI can read of the engine under `dir` (`engine/` in a workspace): the llms.txt, the documents for
 * the game's dimension, the guide's cards and the example games. `brief` picks the recipes named in the index.
 * Returns what was written; with no knowledge found, only the llms.txt and the index.
 */
export function writeEngineKnowledge(dir, { mode = '2d', brief = '', root = engineKnowledgeRoot() } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const written = [];
  const copy = (from, to) => {
    if (!from || !fs.existsSync(from)) return false;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    written.push(path.relative(dir, to).split(path.sep).join('/'));
    return true;
  };
  copy(engineGuidePath(mode), path.join(dir, 'llms.txt'));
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
  const cards = readEngineCards(root);
  for (const card of cards) copy(card.file, path.join(dir, 'guide', 'cards', card.area, card.name));
  const recipes = genreRecipesFor(brief, cards).slice(0, 2);
  fs.writeFileSync(path.join(dir, 'README.md'), knowledgeIndex({ mode, docs, examples, cards, recipes }));
  written.push('README.md');
  return { written, docs, examples, cards: cards.length, recipes: recipes.map(({ card }) => card.id) };
}

/**
 * The engine as a part of a prompt for a model without file tools: the llms.txt, then the recipe closest to the
 * description and the cards it says to read first, within `budget` characters.
 */
export function engineKnowledgeSection({ brief = '', mode = '2d', budget = 60000 } = {}) {
  const guideFile = engineGuidePath(mode);
  const guide = guideFile ? fs.readFileSync(guideFile, 'utf8').trim() : '';
  const parts = [];
  if (guide) {
    parts.push(
      `EGRET ENGINE 7'S OWN GUIDE: its llms.txt, shipped with the engine this game runs on. It is the authority for every engine call; where Wing's notes above differ from it, follow the guide. Its links point to documents you cannot open: what you need is here.\n<egret_engine_guide>\n${guide}\n</egret_engine_guide>`
    );
  }
  let used = parts.join('').length;
  const [recipe] = genreRecipesFor(brief);
  if (recipe) {
    for (const card of [recipe.card, ...recipe.first]) {
      const block = `<egret_engine_card id="${card.id}">\n${card.text.replace(/^---[\s\S]*?---\s*/, '').trim()}\n</egret_engine_card>`;
      if (used + block.length > budget) break;
      parts.push(block);
      used += block.length;
    }
    parts.splice(
      1,
      0,
      'CARDS OF THE ENGINE GUIDE, each learnt from games built on the engine: the recipe for this kind of game, then the cards it says to read first. Where a card names files or commands, keep the idea in the one game you write.'
    );
  }
  return parts.length ? `\n\n${parts.join('\n\n')}` : '';
}
