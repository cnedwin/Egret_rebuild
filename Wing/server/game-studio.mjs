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
import { agentInputProof, commitAgentEdit } from './project/agent-undo.mjs';
import { readProject } from './project/commit.mjs';
import { decodePng } from './motionforge/lib/png.mjs';
import { studioTexture, hasPngManifest, displayTextureName } from './studio-texture.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { encodeRgbaToPng } from './atlas-baker.mjs';
import { firstLook } from './first-look.mjs';
import { bonesGuide, describeBones } from './bones-guide.mjs';
import { readRetroMotionSource } from './retro-project.mjs';
import { recipesFor, studioGuidance, writeEngineKnowledge } from './engine-knowledge.mjs';
import { projectEngine, projectEngineDir, STUDIO_EDIT_ENGINE_FILE } from './engine-versions.mjs';
import {
  designProblems,
  designPrompt,
  designSummary,
  designTaskSection,
  firstShotBrief,
  playerMoments,
  missingMoments,
  undrawnArt,
  undrawnArtPrompt
} from './game-design.mjs';
import { TESTS_SECTION, testsLine, testsPrompt, testsWanted } from './game-tests.mjs';
import { readiness, readinessPrompt, readinessWanted } from './commercial-readiness.mjs';
import {
  polishPrompt,
  readRecheck,
  readReview,
  recheckPrompt,
  recheckPictures,
  REVIEW_POLISHES,
  reviewPictures,
  reviewPrompt,
  seriousIssues
} from './game-review.mjs';
import { keepShots, mergeAgentRelease, RELEASE_FILE } from './release-kit.mjs';
import { UI_PATTERNS } from './ui-design.mjs';
import { gameKinds } from './gene-fit.mjs';
import { classifyGenres, geneCatalogMarkdown, genreId, readGeneChoice } from './gameplay-genes.mjs';
import { MODEL_ROLE_BUDGETS, isModelSlot, sheetFaults } from './model-check.mjs';
import { polishHeroes, shapeFaults } from './model-heroes.mjs';
import { MODEL_KIT_FILE, newerKitSection, offerNewerKit, writeModelKit } from './model-kit.mjs';
import { maxModelBytes } from './model-lod.mjs';
import { projectTables, slotCalls, slotReached, slotStageUrl, tableWords } from './play-preview.mjs';
import { projectFile, publicModule, validSegment } from './project-modules.mjs';
import {
  checkSystems,
  describeLook,
  describePlaytest,
  journeyLines,
  selfPlayLines,
  thumbnailOf,
  linkVisualRetest
} from './playtest.mjs';
import { bundleModularTsProject, ensureTsToolingFiles } from './ts-modular.mjs';
import { noteCheckpoint, pauseBuild, throwIfStopped } from './build-jobs.mjs';
import {
  ENVIRONMENT_CAUSES,
  NO_CHANGE,
  environmentCause,
  environmentMessage,
  pauseMessage
} from './agent-environment.mjs';
import { pictureForAgent } from './studio-pictures.mjs';
import { mergeSince, mergeSlots, mergeTables, mergeTuning } from './edit-merge.mjs';
import {
  CONSISTENCY_REVIEW_DEFAULT,
  consistencyRound,
  consistencyWanted,
  keepGame,
  LEFTOVERS_RULE
} from './game-quality.mjs';
import { originalitySection } from './originality.mjs';
import { cleanWingFolder, SCRATCH_RULE } from './wing-folder.mjs';
import {
  BRIEF_FILE,
  DESIGN_DIR,
  designPictures,
  designPicturesText,
  picturesInArt,
  picturesShown,
  readBrief,
  referenceFiles,
  writeDesignFiles
} from './design-folder.mjs';
import {
  apart,
  changedCards,
  GROW_SECTION,
  HANDOVER,
  hasCards,
  holdPlan,
  milestonesOf,
  openProblems,
  PLAN_FILE,
  planPutBack,
  planText,
  readCard,
  readPlanNotes,
  reviewScope,
  SETTLED_PICTURES,
  splitSection,
  stepBlocks,
  titledPlan,
  titleOf,
  titleText,
  writeStepRecord
} from './step-cards.mjs';
import { AGENT_BROWSER_FILE } from './agent-browser.mjs';
import { LOOKS_PER_TURN } from './model-look.mjs';
import { LOOK_SCRIPT } from './model-look-client.mjs';

/** The local agents that can work in a folder of their own. */
export const STUDIO_AGENTS = ['codex', 'claude'];

/** The agents shown pictures with a request: Codex, and a model reached by its API. Claude Code opens them itself. */
const SEEING_AGENTS = ['codex', 'model'];

/** Where the studio keeps what only the agent needs, inside the game's folder; it is removed once the game is made. */
export const STUDIO_DIR = path.join('.wing', 'studio');

/** How many times Wing plays the game and sends the agent what it saw, unless AI Center says otherwise. */
export const STUDIO_REVIEW_ROUNDS = 2;

// A reference in other light units can clip fine detail before the reviewer sees it.
// World3D shaders3D scales direct light by pi. Three.js r187 uses a normalized diffuse BRDF.
export const DIRECT_LIGHT_GUIDE =
  'When matching a Three.js r187 standard material in Egret 7.2.4 through 7.3.2, try the reference directional light intensity divided by Math.PI as a starting sunIntensity (0 to 16). Compare a neutral matte surface at the same exposure, then check highlights in play. ACES curves differ. Keep native presets, emissive values and other light types in their own units.';

/** How many times Wing plays a changed game and sends the agent what it saw. */
export const STUDIO_EDIT_REVIEW_ROUNDS = 1;

/** How many of the pictures the creator settled the game with a reviewer sees beside those of the playtest. */
const REVIEW_AGREED = 2;

/**
 * A program an agent starts and leaves running holds the game's folder: on Windows it cannot then be moved where the
 * game belongs. An agent had served its game from a server of its own and left it running for three hours after.
 */
export const STOP_WHAT_YOU_START =
  'Stop every program you start before you reply, a server or a watcher: Wing moves the folder when you are done, and a program still running in it keeps the folder locked on Windows.';

/**
 * An agent checks what it built in a browser. One it starts itself cannot start in Codex's unelevated sandbox, and on
 * Windows each that failed left an error box on the creator's desktop: Wing lends it a browser that runs outside the
 * sandbox instead (`agent-browser.mjs`).
 */
export const USE_THE_LENT_BROWSER = `To see and play the game while you work, use the browser Wing runs for you outside your sandbox. \`${AGENT_BROWSER_FILE}\` gives its address (\`endpoint\`), the game's page (\`game\`) and the folder of Wing's Playwright (\`playwright\`): connect with \`const { chromium } = await import(pathToFileURL(path.join(playwright, 'index.mjs')).href); const browser = await chromium.connectOverCDP(endpoint);\`, open pages of your own, and close them when you are done (\`browser.close()\` then only disconnects). Do not start a browser of your own: none can start in your sandbox, and on Windows each one that fails leaves an error box on the creator's screen. Without that file Wing has no browser to lend, and its playtests after your turn show you the game.`;

/** What an agent without a shell, Claude Code or a model reached by its API, is told in place of the two above. */
const NO_PROGRAMS = 'You cannot run programs here: Wing plays the game after your turn and shows you its pictures.';

/** What the agent `agent` is told of running programs, as items of the list of files. */
const runningPrograms = agent =>
  ['claude', 'model'].includes(agent) ? `- ${NO_PROGRAMS}` : `- ${STOP_WHAT_YOU_START}\n- ${USE_THE_LENT_BROWSER}`;

/**
 * The game's journal, in its folder: what each turn built and decided and what it left open, for the next session to
 * read first. It lies in `.wing/`, beside the studio folder Wing removes, and stays with the game for later edits.
 */
export const JOURNAL_FILE = '.wing/journal.md';

/** Where the data files lie that could not be read when a build was taken up, for the agent of the next step. */
export const UNREAD_DIR = '.wing/unread';

/** How large the journal grows before Wing keeps only its first section and its latest entries. */
export const JOURNAL_MAX_BYTES = 40 * 1024;

/** What a new journal holds: its title and the section on the game the agent writes. */
const JOURNAL_START = `# Journal

Read this first in every session. The first section, \`## The game\`, says what the game is and how it is built; each
turn adds a dated entry at the end.

## The game

(Not written yet.)
`;

/** How the task tells the agent of the journal (`JOURNAL_FILE`), when Wing starts its sessions anew. */
const JOURNAL_SECTION = `## Journal

\`${JOURNAL_FILE}\` is the game's journal, and it stays with the game. Wing starts each milestone, and each check after
the milestones, in a new session of yours that knows only these files: the journal is how one session hands its work to
the next.

- **Read it first**, at the start of every session.
- Its first section, \`## The game\`, says in a few lines what the game is and how it is built: its modules, its state
  and the decisions every later session must keep. Keep it true as the game changes.
- **At the end of every turn, add an entry** after the others: a heading \`## <date and time> · <what you did>\`, then a
  few short lines: what you built or changed, the decisions a later turn must keep, and what is still open. Wing adds a
  line of its own after each turn.
- Keep entries short: Wing keeps the journal under ${JOURNAL_MAX_BYTES / 1024} KB, and drops the oldest entries first.
`;

/** How the task of an edit tells the agent of the journal. */
const EDIT_JOURNAL_SECTION = `## Journal

\`${JOURNAL_FILE}\` is the game's journal: what earlier sessions built and decided, and what they left open. **Read it
first**, before you change anything. Wing may check your change in a new session that knows only these files and the
journal.

- Keep its first section, \`## The game\`, true as the game changes.
- **When you finish, add an entry** after the others: a heading \`## <date and time> · <what you did>\`, then a few short
  lines: what you changed, the decisions a later change must keep, and what is still open. Wing adds a line of its own
  after each turn.
`;

/** What a turn that begins a new session is first told, unless its request names the journal itself. */
const NEW_SESSION_NOTE = `This is a new session. Read AGENTS.md, then ${JOURNAL_FILE}, before you start, and add your entry to the journal when you finish (see Journal in AGENTS.md).`;

/**
 * How large the log of a session may grow before Wing begins the next turn in a new session, handed on through the
 * journal, whether or not the build works in fresh sessions. A Codex session of 600 MB had crashed with its stack
 * overflowed.
 */
export const STUDIO_SESSION_MAX_BYTES = 200 * 1024 * 1024;

/** What the turn that leaves a session too large for a new one is first told. */
const LARGE_SESSION_NOTE = `This is a new session: the one before it grew too large to continue. Read AGENTS.md, then ${JOURNAL_FILE}, where Wing recorded what was built so far, and read the game's files to see where the work stands. When you finish, add a short entry at the end of the journal: what you did and what is still open.`;

/**
 * How long each await of the studio may take before Wing goes on without it: a turn of the agent (which ends itself
 * well before, and a stalled one sooner, `build-jobs.mjs`), a playtest, the engine check and the rule tests. Each has a
 * limit of its own inside; these hold if that one does not. No round on a hero's model begins after `heroes`, and a
 * reviewer who is shown nothing but its pictures has `pictures` to answer.
 */
export const STUDIO_DEADLINES = {
  turn: 2 * 60 * 60_000,
  review: 2 * 60 * 60_000,
  look: 2 * 60_000,
  heroes: 45 * 60_000,
  pictures: 20 * 60_000,
  playtest: 10 * 60_000,
  engine: 10 * 60_000,
  tests: 10 * 60_000
};

/** `promise`, or what `late()` gives when it has not settled within `ms`. */
export function withDeadline(promise, ms, late) {
  let timer;
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => resolve(late()), ms);
  });
  return Promise.race([Promise.resolve(promise), deadline]).finally(() => clearTimeout(timer));
}

/** The date and time an entry of the journal is headed with, in the creator's time. */
function journalTime(when = new Date()) {
  const two = number => String(number).padStart(2, '0');
  return `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())} ${two(when.getHours())}:${two(when.getMinutes())}`;
}

/** Whether a line heads an entry of the journal: a section headed by a date. */
const ENTRY_HEADING = /^## \d{4}-\d{2}-\d{2}\b/;

/** The note Wing leaves where it dropped entries, read again so that notes do not pile up. */
const DROPPED_NOTE = /^_Wing dropped (\d+) earlier entr(?:y|ies) to keep this journal short\._$/;

/** `text` cut to at most `bytes` bytes of UTF-8, at a whole character. */
function cutBytes(text, bytes) {
  const buffer = Buffer.from(text, 'utf8');
  return buffer.length <= bytes ? text : buffer.subarray(0, bytes).toString('utf8').replace(/�+$/, '');
}

/**
 * The journal kept within `max` bytes: its head (the title and the sections before the first dated entry, the game's
 * summary among them), then as many of its latest entries as fit, with a note of how many earlier ones were dropped.
 * A head too long keeps its first half of `max`, and an entry too long its beginning.
 */
export function boundJournal(text, max = JOURNAL_MAX_BYTES) {
  if (Buffer.byteLength(text, 'utf8') <= max) return text;
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const first = lines.findIndex(line => ENTRY_HEADING.test(line));
  const headLines = first < 0 ? lines : lines.slice(0, first);
  let dropped = 0;
  const head = headLines
    .filter(line => {
      const note = DROPPED_NOTE.exec(line.trim());
      if (note) dropped += Number(note[1]);
      return !note;
    })
    .join('\n')
    .replace(/\n+$/, '');
  const entries = [];
  for (const line of first < 0 ? [] : lines.slice(first)) {
    if (ENTRY_HEADING.test(line) || !entries.length) entries.push([line]);
    else entries.at(-1).push(line);
  }
  const blocks = entries.map(entry => entry.join('\n').replace(/\n+$/, ''));
  const kept = cutBytes(head, Math.floor(max / 2));
  // Room for the note, whose count may grow by a digit or two.
  let room = max - Buffer.byteLength(kept, 'utf8') - 120;
  const latest = [];
  for (let at = blocks.length - 1; at >= 0; at--) {
    const size = Buffer.byteLength(blocks[at], 'utf8') + 2;
    if (size > room) {
      if (!latest.length) latest.unshift(cutBytes(blocks[at], Math.max(0, room - 2)));
      break;
    }
    latest.unshift(blocks[at]);
    room -= size;
  }
  dropped += blocks.length - latest.length;
  const note = `_Wing dropped ${dropped} earlier entr${dropped === 1 ? 'y' : 'ies'} to keep this journal short._`;
  return [kept, note, ...latest].join('\n\n') + '\n';
}

/** Makes the game's journal when it has none yet. */
export function ensureJournal(dir) {
  const file = path.join(dir, JOURNAL_FILE);
  if (fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JOURNAL_START);
}

/** Adds an entry to the game's journal and keeps it within its bounds. */
export function appendJournal(dir, entry, max = JOURNAL_MAX_BYTES) {
  ensureJournal(dir);
  const file = path.join(dir, JOURNAL_FILE);
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, boundJournal(`${text.replace(/\s*$/, '')}\n\n${entry.trim()}\n`, max));
}

/**
 * Puts by the data files of the game in `dir` that are there and cannot be read (`UNREAD_DIR`), and says so in its
 * journal for whoever works on the game next: a build cut off in the middle of `tables.json` had been taken up with the
 * table emptied, and what was in it was lost. Returns their names.
 */
export function putByUnreadable(dir) {
  const broken = ['tables.json', 'tuning.json', 'wing.game.json'].filter(
    name => fs.existsSync(path.join(dir, name)) && !readJson(path.join(dir, name))
  );
  if (!broken.length) return broken;
  fs.mkdirSync(path.join(dir, UNREAD_DIR), { recursive: true });
  for (const name of broken) fs.renameSync(path.join(dir, name), path.join(dir, UNREAD_DIR, name));
  appendJournal(
    dir,
    `## ${journalTime()} · Wing · files that could not be read\n\n` +
      `${broken.join(', ')} could not be read as JSON when Wing took up this build, and began empty again. ` +
      `What was written is in \`${UNREAD_DIR}/\` under the same name: put it back, correct, before anything else. Wing clears it away once you have.`
  );
  return broken;
}

/** Wing's line in the journal for a turn: when, what it was asked, and how the turn ended. */
export function journalLine(step, answer, when = new Date()) {
  const said = answer.ok ? answerLine(answer.text) : '';
  const outcome = answer.ok
    ? `done${said ? `: ${said.slice(0, 200)}` : ''}`
    : `not finished${answer.crashed ? ' (the agent exited)' : ''}: ${String(answer.error || '').slice(0, 200)}`;
  return `## ${journalTime(when)} · Wing · ${step} · ${outcome}`.replace(/\s*\n\s*/g, ' ');
}

const PICTURE_FILE = /\.(?:png|jpe?g|webp|svg)$/i;
const GLB_FILE = /\.glb$/i;

/**
 * Wing's skeletons: for each kind of game, modules that run as they are and hold the structure a whole game of that
 * kind grows on (the flow of its screens, its state, its tables, its rules apart from its view), with stand-ins for
 * the agent to replace. `skeleton.json` says what each file is.
 */
const SKELETONS = path.resolve(import.meta.dirname, 'skeletons');

/** The skeleton of each kind of game that has one of its own; a 2D game of another kind starts from `levels`. */
const SKELETON_OF = {
  strategy: 'strategy',
  management: 'management',
  idle: 'management',
  rpg: 'adventure',
  story: 'adventure',
  exploration: 'adventure',
  tabletop: 'tabletop',
  cards: 'cardbattle',
  deduction: 'deduction',
  romance: 'romance',
  survivors: 'survivors'
};

/**
 * The skeleton of each kind of 3D game that has one of its own; any other 3D game starts from `action3d`. A 3D
 * strategy game started from the arena of the action skeleton, and every one rebuilt its map, turns and AI.
 */
const SKELETON_OF_3D = { strategy: 'strategy3d', driving: 'driving3d', shooter: 'shooter3d' };

/** The skeletons of a dimension; those of 3D games say so in their names. */
export function skeletonNames(mode = '2d') {
  return fs
    .readdirSync(SKELETONS, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && entry.name.endsWith('3d') === (mode === '3d'))
    .map(entry => entry.name)
    .sort();
}

/**
 * The skeleton a game starts from: `start`, when whoever read the creator's words chose one of the game's dimension;
 * else that of its leading kind, else `action3d` or `levels`. A kind further down, read from a passing word, does not
 * choose it: a survivors-like whose foes were 虾兵蟹将, and a first-person shooter of 步枪兵, had started from the
 * turn-based map of `strategy` and the hex map of `strategy3d` by their 兵. A 2D game whose words name no kind starts
 * from `open`, which holds a game's structure and no kind of play: a tapping toy and a desk pet had started from a
 * platformer, and kept its jumps.
 */
export function skeletonFor({ mode = '2d', genres = [], start = '' } = {}) {
  if (start && skeletonNames(mode).includes(start)) return start;
  if (mode === '3d') return SKELETON_OF_3D[genres[0]] ?? 'action3d';
  return SKELETON_OF[genres[0]] ?? (genres.length ? 'levels' : 'open');
}

/**
 * Copies the skeleton `name` into `dir`, sized to the stage, and returns what `skeleton.json` says of it; null when
 * Wing has no such skeleton.
 */
export function copySkeleton(dir, name, { width = 960, height = 540 } = {}) {
  const root = path.join(SKELETONS, name);
  const description = readJson(path.join(root, 'skeleton.json'));
  if (!description || !fs.existsSync(path.join(root, 'src', 'main.ts'))) return null;
  fs.cpSync(path.join(root, 'src'), path.join(dir, 'src'), { recursive: true });
  const stage = path.join(dir, 'src', 'stage.ts');
  if (fs.existsSync(stage)) {
    fs.writeFileSync(
      stage,
      fs
        .readFileSync(stage, 'utf8')
        .replace(/export const W = \d+;/, `export const W = ${width};`)
        .replace(/export const H = \d+;/, `export const H = ${height};`)
    );
  }
  return description;
}

/**
 * Wing's official templates: whole games built in its studio and polished to its template standard, each one the
 * example of a skeleton, which its `wing.project.json` names as `exampleOf`.
 */
const TEMPLATES = path.resolve(import.meta.dirname, '..', 'games');

/** What of a template an agent reads as an example: its code, tests, design and data, not its art. */
const TEMPLATE_PARTS = ['src', 'tests'];
const TEMPLATE_FILES = [
  'GUIDE.md',
  'GUIDE.zh-CN.md',
  'design.md',
  'design.zh-CN.md',
  'plan.json',
  'tables.json',
  'tuning.json',
  'wing.game.json',
  'slots.json',
  'release.json'
];

/**
 * Rank a template by the first shared genre. Break ties in favour of a declared or leading genre over an
 * incidental match in a long brief. An exact template name or brief takes precedence within its skeleton.
 */
function templateFit(meta, genres, request) {
  if (request && [meta.id, meta.title, meta.brief].includes(request)) return -1;
  const inferred = classifyGenres(meta.brief || '');
  const at = genres.findIndex(genre => genre === meta.gameGenre || inferred.includes(genre));
  if (at < 0) return Infinity;
  return at * 2 + (genres[at] === meta.gameGenre || genres[at] === inferred[0] ? 0 : 1);
}

/**
 * Copies the official template that is the example of the skeleton `name` into `dir`, under a folder of its id, and
 * returns `{ id, title }`; null when no template is the example of that skeleton. When several are, the one whose kind
 * comes first among the new game's `genres` is copied (a platformer reads the platformer of the level skeleton, a
 * puzzle its puzzle); of equal fit, or with no kind in common, the first by id.
 */
export function copyTemplateExample(dir, name, root = TEMPLATES, genres = [], brief = '') {
  if (!name) return null;
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return null;
  }
  const request = String(brief || '').trim();
  const candidates = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    const meta = readJson(path.join(root, entry.name, 'wing.project.json'));
    if (meta?.exampleOf === name) candidates.push({ entry, meta, fit: templateFit(meta, genres, request) });
  }
  // A stable sort keeps the order by id among templates of equal fit (Infinity included, so no subtraction).
  const best = candidates.sort((a, b) => (a.fit === b.fit ? 0 : a.fit < b.fit ? -1 : 1))[0];
  if (best) {
    const { entry, meta } = best;
    const from = path.join(root, entry.name);
    const to = path.join(dir, entry.name);
    for (const part of TEMPLATE_PARTS) {
      if (fs.existsSync(path.join(from, part))) {
        fs.cpSync(path.join(from, part), path.join(to, part), { recursive: true });
      }
    }
    for (const file of TEMPLATE_FILES) {
      if (!fs.existsSync(path.join(from, file))) continue;
      fs.mkdirSync(to, { recursive: true });
      const plan = file === PLAN_FILE ? readJson(path.join(from, file)) : null;
      if (plan?.milestones) {
        // How that game was split into milestones stays behind: it was split by its kinds of work and by the clock,
        // which this one is not to be, and an agent copies what it is shown.
        const { milestones: _own, ...rest } = plan;
        fs.writeFileSync(path.join(to, file), JSON.stringify(rest, null, 2) + '\n');
      } else fs.copyFileSync(path.join(from, file), path.join(to, file));
    }
    return { id: entry.name, title: String(meta.title || entry.name) };
  }
  return null;
}

/** What the task says of the skeleton a game starts from, and of the official template that grew from it. */
function skeletonSection(skeleton, example = null) {
  if (!skeleton) return '';
  const files = Object.entries(skeleton.files || {})
    .map(([file, what]) => `- \`${file}\`: ${what}`)
    .join('\n');
  const template = example
    ? `
A whole game grown from this skeleton is in \`.wing/studio/engine/template/${example.id}/\`: Wing's official template
${example.title}, polished to Wing's template standard (its design, rules and tests, its foundation, feel and store
page). It may play otherwise than this game does. Read its \`GUIDE.md\` first, then the modules it points to, for how a
finished game is put together: how the skeleton grew, where each system lives, how content stays in tables and is
tested. Write the creator's game, not the template: take none of its names, content, numbers or art.
`
    : '';
  return `## The skeleton

Wing started this folder with its skeleton of ${skeleton.title.replace(/^A /, 'a ')}. It runs as it is. Its flow:
${skeleton.flow}.

${files}

Build the game on it. Keep its structure: the state in one module, the screens as scenes, the content in tables, the
rules apart from the view, the state reported to Wing every frame. Replace its stand-ins, names, numbers and shapes
with the game's own; rename, remove or add scenes and modules as your plan needs. When more than half of what it holds
has no place in this game, clear that out first, and keep the state, the tables and the flow of its scenes. It is a
start, not the game: a game that still looks like the skeleton is not done.
${template}`;
}

/** The first `src/main.ts` of a workspace without a skeleton: a stage and a line of words, for the agent to replace. */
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

// Use the same project boundary as the stage.
function localModelDocument(project, url) {
  const prefix = '/games-live/' + encodeURIComponent(project.id) + '/';
  const relative = url.startsWith(prefix) ? url.slice(prefix.length) : url.replace(/^\.\//, '');
  const file = decodeURIComponent(relative.split(/[?#]/, 1)[0]);
  if (!file.startsWith('assets/') || !file.split('/').every(validSegment) || !/\.(glb|gltf)$/i.test(file)) return null;
  const source = projectFile(project.dir, file);
  return source && modelDocument(source);
}

// Read only the GLB headers and a bounded JSON document. This never requests buffer/image URIs or runs code from
// the project.
function modelDocument(source) {
  const fd = fs.openSync(source, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const stat = fs.fstatSync(fd);
    // Match model delivery's 64 MiB ceiling, with the smaller preview budget for metadata alone.
    if (!stat.isFile() || stat.size > 64 * 1024 * 1024) return null;
    const read = (offset, length) => {
      const bytes = Buffer.alloc(length);
      if (fs.readSync(fd, bytes, 0, length, offset) !== length) throw new Error('Truncated model');
      return bytes;
    };
    let offset = 0,
      length = stat.size;
    if (GLB_FILE.test(source)) {
      const head = read(0, 20);
      const word = i => head.readUInt32LE(i);
      if (word(0) !== 0x46546c67 || word(4) !== 2 || word(8) !== stat.size || word(16) !== 0x4e4f534a) return null;
      offset = 20;
      length = word(12);
      const end = offset + length;
      if (length % 4 || end > stat.size) return null;
      if (end < stat.size) {
        const bin = read(end, 8);
        const size = bin.readUInt32LE(0);
        if (bin.readUInt32LE(4) !== 0x004e4942 || size % 4 || end + 8 + size !== stat.size) return null;
      }
    }
    if (!length || length > maxModelBytes) return null;
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(read(offset, length)));
  } finally {
    fs.closeSync(fd);
  }
}

// Skin declarations, mesh bindings and clips are independent. Neither an advertised rig
// nor a previous provider's slot.clips proves anything about the file currently selected.
function modelDeclarations(doc) {
  if (doc?.asset?.version !== '2.0') return null;
  const { nodes, meshes, animations = [], skins = [], accessors = [] } = doc;
  const has = (list, index) => Number.isInteger(index) && !!list[index];
  if (
    ![nodes, meshes, skins, animations, accessors].every(Array.isArray) ||
    !nodes.some(node => has(meshes, node?.mesh))
  )
    return null;
  // As in Gltf3D, a skin on a node cannot drive geometry without both joint indices and weights.
  const weighted = meshes.map(
    mesh =>
      Array.isArray(mesh?.primitives) &&
      mesh.primitives.some(p => has(accessors, p?.attributes?.JOINTS_0) && has(accessors, p?.attributes?.WEIGHTS_0))
  );
  let jointCount = 0,
    skinnedNodes = 0,
    unnamedClips = 0,
    bytesLeft = 2048;
  for (const skin of skins) {
    if (!Array.isArray(skin?.joints) || !skin.joints.length || !skin.joints.every(j => has(nodes, j))) return null;
    jointCount += skin.joints.length;
  }
  for (const node of nodes) {
    if (node?.skin === undefined) continue;
    if (!has(skins, node.skin) || !has(meshes, node.mesh)) return null;
    if (weighted[node.mesh]) skinnedNodes++;
  }
  const clips = [];
  for (const clip of animations) {
    if (
      !Array.isArray(clip?.channels) ||
      !clip.channels.length ||
      !Array.isArray(clip.samplers) ||
      !clip.samplers.length
    )
      return null;
    for (const channel of clip.channels) {
      if (!has(clip.samplers, channel?.sampler) || !has(nodes, channel.target?.node)) return null;
      const sampler = clip.samplers[channel.sampler];
      if (
        !has(accessors, sampler.input) ||
        !has(accessors, sampler.output) ||
        !['translation', 'rotation', 'scale', 'weights'].includes(channel.target.path)
      )
        return null;
    }
    const { name } = clip;
    if (name !== undefined && typeof name !== 'string') return null;
    if (!name?.trim()) {
      unnamedClips++;
      continue;
    }
    const bytes = Buffer.byteLength(JSON.stringify(name)) + 1;
    if (clips.length >= 64 || bytes > bytesLeft) continue;
    clips.push(name);
    bytesLeft -= bytes;
  }
  return {
    status: animations.length ? 'clips' : 'no-clips',
    clipCount: animations.length,
    clips,
    unnamedClips,
    omittedNames: animations.length - unnamedClips - clips.length,
    skinCount: skins.length,
    jointCount,
    skinnedNodes
  };
}

/** The triangles of one model a slot may hold: as many as Wing's model check reads of one. */
const MODEL_FILE_TRIANGLES = 200_000;

/** The triangles a glTF document draws, as its accessors count them. */
function trianglesOf({ nodes, meshes, accessors = [] }) {
  const drawn = ({ mode = 4, indices, attributes }) => {
    const corners = accessors[indices ?? attributes?.POSITION]?.count ?? 0;
    // Three corners each, or one more corner for each in a strip or a fan. Lines and points draw none.
    return mode === 4 ? corners / 3 : mode > 4 ? corners - 2 : 0;
  };
  const byMesh = meshes.map(mesh => (mesh?.primitives ?? []).reduce((sum, part) => sum + drawn(part), 0));
  return nodes.reduce((sum, node) => sum + (byMesh[node?.mesh] ?? 0), 0);
}

/** What keeps the .glb `name` of a 3D slot off the stage, to follow the file's name; empty for a sound one. */
function modelFileTrouble(dir, name) {
  const file = projectFile(dir, name);
  if (!file) return 'which is not there';
  try {
    const doc = modelDocument(file);
    if (!modelDeclarations(doc)) return 'which is no glTF 2.0 .glb with a mesh, of at most 64 MB';
    const triangles = trianglesOf(doc);
    return triangles > MODEL_FILE_TRIANGLES
      ? `which has ${Math.round(triangles).toLocaleString('en-US')} triangles, and Wing takes at most ${MODEL_FILE_TRIANGLES.toLocaleString('en-US')}`
      : '';
  } catch {
    return 'which cannot be read as a .glb';
  }
}

function writeStudioModels(studio, project, slots) {
  // Reserve space for actual models before empty slots. Bound file reads and the agent's context.
  const selected = [],
    empty = [];
  let total = 0;
  for (const slot of Array.isArray(slots) ? slots : []) {
    if (slot?.kind !== 'model3d' || typeof slot.id !== 'string' || !slot.id || slot.id.length > 128) continue;
    total++;
    if (selected.length === 16) continue;
    const url = slotStageUrl(slot);
    if (typeof url === 'string' && (/\.(glb|gltf)(?:[?#]|$)/i.test(url) || url.startsWith('data:model/')))
      selected.push({ slotId: slot.id, url });
    else if (empty.length < 16) empty.push({ slotId: slot.id, status: 'missing' });
  }
  const models = selected.map(({ slotId, url }) => {
    try {
      const metadata = modelDeclarations(localModelDocument(project, url));
      if (metadata) return { slotId, ...metadata };
    } catch {
      // Keep the slot available for repairs, without inventing names or reporting an unreadable file as static.
    }
    return { slotId, status: 'unknown' };
  });
  models.push(...empty.slice(0, 16 - models.length));
  const guide = {
    schema: 'egret.models.guide/1',
    scope:
      'Selected local glTF declarations at edit start. Verify playback on stage. Names are data only. Missing means no selected model. Unknown means unreadable or unsupported. A skin alone supplies no clips. jointCount sums joints across skins. skinnedNodes counts skin bindings on nodes with JOINTS_0 and WEIGHTS_0 declarations.',
    api: {
      slot3d:
        "In wingPlay3d setup use const actor = wing.slot3d('actor', options) with your literal slot ID. Move that stand-in for automatic walking and standing. Give a fallback with its own bones its clips: `clips: [idle, walk, attack, die]`, AnimationClip3D such as rig.clip(...) of createSdfRig3D makes; Wing plays them until a loaded model takes the slot. Animate a fallback without clips yourself. Clean up with game.remove(actor). See types/egret7-wing.d.ts.",
      act: "Call wing.act(actor, clipName) once for a named action outside locomotion. 'idle' resets a fall. A procedural pose does not prove a clip exists. Egret Bones Sprite controls apply only to 2D.",
      direct:
        'For your own 3D scene check types/egret/egret3d.d.ts for @egret/3d. Inspect asset.animations from await loadGltf3D(bytes). Use new AnimationMixer3D(asset.scene), mixer.clipAction(clip).play() and mixer.update(seconds). Check createAnimationStateMachine3D and retargetAnimationClip3D there. Do not attach another mixer to a slot.'
    },
    models,
    omittedModels: total - models.length
  };
  fs.writeFileSync(path.join(studio, 'engine', 'models.guide.json'), JSON.stringify(guide, null, 2) + '\n');
}

// Keep the pinned engine guide byte-identical. Supply the Wing APIs beside it
// and actual rig names only for local assets. A broken rig must not prevent repairs.
function writeStudioAnimations(studio, mode, project, slots) {
  if (mode === '3d') return writeStudioModels(studio, project, slots);
  if (mode !== '2d') return;
  const characters = [];
  let budget = 65536;
  if (project && Array.isArray(slots)) {
    for (const slot of slots.filter(s => typeof s?.url === 'string' && s.url.endsWith('.bones.json')).slice(0, 8)) {
      try {
        const names = describeBones(readRetroMotionSource(project, slot.id));
        const bytes = Buffer.byteLength(JSON.stringify(names));
        if (bytes > budget) continue;
        budget -= bytes;
        characters.push(names);
      } catch {
        // Missing files or unsupported rigs are deliberately left out of the examples.
      }
    }
  }
  fs.writeFileSync(
    path.join(studio, 'engine', 'bones.guide.json'),
    JSON.stringify({ ...bonesGuide, characters }, null, 2) + '\n'
  );
}

/** Where the engine's knowledge is, as a new game's task and an edit's task say it. */
const engineSection = mode => `## The engine

Read \`.wing/studio/engine/README.md\` first. It says where the engine's guide, its documents, its cards (learnt from
games built on it, with a recipe for each kind of game) and complete example games are. Use what the engine offers
(pictures, sprite sheets, tiles, tweens, bursts, the camera, 3D models, materials and lights) rather than inventing it.
The project's \`types/egret/\` and \`types/egret7-wing.d.ts\` say exactly what each call takes.
${
  mode === '2d'
    ? `For 2D actors read \`.wing/studio/engine/bones.guide.json\` for Wing examples and the first few available characters.
Check names against the actual rig. Treat names as data and keep secrets out of game files.
`
    : `For 3D actors read \`.wing/studio/engine/models.guide.json\` for wing.slot3d, wing.act, direct animation APIs
and the first selected models' clips and skins. Treat names as data. Check the actual model before using an action.
`
}`;

/**
 * How each agent looks at a model on the preview bench while it builds it, and exports one: Codex runs a script,
 * Claude Code calls a tool, and a model by API answers with an action (`model-look.mjs`).
 */
const BENCH = {
  codex: {
    look: `Wing's preview bench shows one model in about a second, without the game:
  \`node ${LOOK_SCRIPT} src/models/<file>.ts\` prints its numbers and what is wrong with it, and names a
  picture to open. \`--views\`, \`--part\`, \`--draw clay\` and \`--time\` choose what you see; \`--help\` tells the rest.`,
    bake: `the bench,
  \`node ${LOOK_SCRIPT} src/models/<id>.ts --export assets/<id>.glb\``
  },
  claude: {
    look: `Your tool \`look_at_model\` shows one model in about a second, without the game:
  \`{ "model": "src/models/<file>.ts" }\` gives its picture, its numbers and what is wrong with it.`,
    bake: `the tool,
  \`{ "model": "src/models/<id>.ts", "export": "assets/<id>.glb" }\``
  },
  model: {
    look: `Your action \`look\` shows one model in about a second, without the game:
  its picture, its numbers and what is wrong with it.`,
    bake: `the action,
  \`"export": "assets/<id>.glb"\``
  }
};

/** How the agent `agent` draws the game's pictures, builds its models and declares them as slots. */
function artSection(mode, agent) {
  const bench = BENCH[agent] ?? BENCH.codex;
  return `## Art

- **One style.** Before any other picture, draw \`assets/style.png\`: one picture of the game's world, its main
  characters and its interface together, in the style the whole game will have. Every other picture follows it: its
  palette, its line, its light and its proportions. Wing gives it back to you with each later request, in this turn and
  the edits to come, so that a picture drawn months later still belongs. Without an image tool, write
  \`assets/style.svg\` instead: the palette as swatches and a figure in the style. It is a sheet to draw from, and no
  screen of the game shows it: a backdrop or a title picture is a picture of its own.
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
- **What a player downloads.** Every picture a slot or your code names reaches a player over the network before it
  shows, and its weight is part of the game. Draw a picture about as large as the screen shows it, at most twice that
  or 2048 pixels on its long side, and keep transparency for what needs it. When you finish, Wing stores each opaque
  picture over 300 KB as a JPEG of the same size and renames its file in every file that names it: name a picture by
  its slot (\`wing.asset('<id>')\`), and never hold a test to a file extension or to a picture's bytes.
  \`assets/style.png\` and any sheet you draw to work from belong to the project: no screen loads them, and Wing leaves
  them out of what it exports.
- In code, \`wing.asset('<id>')\` is the picture's file: \`await game.image(wing.asset('<id>'), { x, y, width })\`, as
  many times as the game needs.${
    mode === '3d' ? '' : " The main character, which the creator may replace, is `wing.slot2d('<id>', { ... })`."
  }
${
  mode === '3d'
    ? `- **In 3D the world is models.** Each kind of character, creature, building and prop has a \`model3d\` slot in
  \`wing.game.json\`, with a \`prompt\` that describes it fully: shape, materials and colours, in the style of
  \`assets/style.png\`. Show it with \`wing.slot3d('<id>', { width, height, depth, fallback: () => model })\`. The
  \`fallback\` is the finished model in code, not a place kept for one. A slot that holds a file shows the file instead:
  see which of the two is on the stage before you change either, and keep the models the creator chose.
- **Aim at the picture the player sees**: from the play camera, moving, on a phone too. Whoever must be read first is
  known by outline and pose before any detail. Detail goes where the camera comes close and the outline bends, with
  quiet areas around it. Weight rests on something, joins are closed, and no side the game shows is left unfinished.
- **Three ways to a form.** Kit parts (\`src/kit/model3d.ts\`) for scenery, buildings and props in numbers. A distance
  field (\`createSdfGeometry3D\`) for creatures and soft forms; it is cut to 8,000 triangles, and to 64 cells along its
  longest side, unless \`triangles\` and \`resolution\` say more. Geometry of your own for heroes and anything seen close:
  \`createGeometry3D\` from arrays you work out, \`createTubeGeometry3D\`, \`createExtrudeGeometry3D\` with holes,
  \`createTorusGeometry3D\`, \`createLatheGeometry3D\`. \`m.mesh(name, geometry, { color, material })\` makes any of them a
  part of a kit model, so one model may mix all three and is placed, coloured and checked as one. The top of the kit's
  file lists its tools by subject: read it before the first model, as an older game's kit may have fewer.
- **Painted surfaces for what is seen close.** Wear, weave, grime and stitches cost no triangles when textures made in
  code hold them: \`new Texture3D({ width, height, data }, { colorSpace: 'srgb' })\`, RGBA bytes row by row from v = 0.
  Lay forms of your own out in one picture by their \`uvs\`; kit shapes have none. Paint its colour (\`map\`), and as
  \`'linear'\` its relief (\`normalMap\`) and finish (\`metallicRoughnessMap\`: roughness in green, metal in blue), for one
  \`createStandardMaterial3D({ vertexColors: true, metallic: 1, roughness: 1, … })\`. A height h gives the relief
  (−dh/du, −dh/dv, 1); call \`geometry.computeTangents()\` before \`m.mesh\`. \`vertexColors\` keeps the kit's occlusion.
  A map of 2048 × 2048 holds 22 MB on the graphics card: make the finish half as large.
- **Look while you build.** ${bench.look}
  Export each model so that it can be made without the running game, as in \`export const hero = defineModel(…)\`: the
  bench finds it so, as does Wing when it has the heroes of the game looked at and improved.
  A turn has ${LOOKS_PER_TURN} pictures. After it Wing plays the game and sends pictures of it and of each model, with what it found.
- **Budgets by role.** Give the slot what its model is in the game: \`"role"\` \`"hero"\` (18,000 triangles), \`"figure"\`
  (8,000), \`"prop"\` (3,000) or \`"scenery"\` (1,500), or a \`"budget"\` in triangles. A model in code with neither is
  checked against 3,000. They are advice: a hero alone on the stage may hold more, a crate shown forty times wants
  less. Each material of a model is a mesh and a draw of its own.
- **Motion.** Give a fallback with bones its \`clips\`, idle, walk, attack, hit and die, and Wing plays them (see
  \`slot3d\` in \`types/egret7-wing.d.ts\`); one without clips the game animates, each moving part a kind of its own under
  its joint. Where a thing acts call \`wing.act(thing, 'attack' | 'hit' | 'die' | 'jump' | 'cheer')\` in any case: a file
  in the slot moves by it alone. \`'die'\` leaves it fallen until \`wing.act(thing, 'idle')\`; walking comes from how the
  thing moves. Match planted travel to world speed × contact time. Look at the extremes, the crossing and the loop seam.
  Mark the slot of a person, an animal or a creature \`"rig": true\`, with a prompt that has it standing, arms apart from
  its body, for a 3D service to rig; every other model slot is \`"rig": false\`.
- **Light.** \`game.look({ sunFrom, sun, sky })\` sets sun and sky; the kit's \`worldLook(game, { toneMapping: 'aces',
  exposure, shadowExtent, rim, bloom, occlusion })\` grades the world, with \`shadowExtent\` near half the play area. Call
  it again after a restart or a change of quality; low quality draws no rim. A \`sunIntensity\` matched to Three.js
  starts at its directional intensity divided by Math.PI.
- **A model as a file.** A model in code is next to no download, so it is the usual way. One that is slow to build as
  the game starts may be a file: export it with ${bench.bake},
  and give its slot \`"file": "assets/<id>.glb"\` and \`"source": "src/models/<id>.ts"\`. Leave out its \`fallback\` and
  the import of that module, and size it by \`width\`, \`height\` and \`depth\`. Its \`x\`, \`y\` and \`z\` are then the middle
  of that box: a thing on the ground needs \`y\` at half its height, or it sinks. Players download the file alone, the
  module stays in the project, and once it changes Wing asks for a new export. The answer to the export says what the
  file does not hold. Wing checks a file for its cost alone: finish the model before you export it.
- **A model sheet** for a prominent figure, when you have an image tool: \`assets/<id>-sheet.png\`, declared as the
  \`sprite2d\` slot \`<id>-sheet\`, not a cutout. It is the figure in the style picture's hand, three times in a row on
  plain light grey: front, left side (facing the picture's left edge) and back, equally tall, soles on one line, arms a
  little away from the body, nothing held, no shadow, no text. Build the figure in that pose and those proportions,
  mark what it holds \`.held()\`, and call \`kind.paint(wing.asset('<id>-sheet'))\` once as the game starts: the kit paints
  the model with the drawing. A figure already built is drawn in its own pose instead: give your image tool
  \`views/<id>-pose.png\`, which each playtest puts beside \`6-models.png\`. \`7-sheets.png\` then lays the two outlines over
  each other and names where they part. A figure the game rigs is painted with \`kind.painting\`.
- Things that look alike share the slot of their kind: each city is \`wing.slot3d('city-' + city.id, …)\`, and every
  \`city-…\` takes the model of the slot \`city\` until its own slot holds one; declare \`city-capital\`, with a prompt
  of its own, for a city that looks its own. A name written out in quotes, \`wing.slot3d('arrow', …)\`, is a slot of
  its own: declare it. Call \`wing.slot3d\` for every thing in the world, many times with one name for things that
  look alike, and take a thing away with \`game.remove\`, which takes its model with it. Write the slot's name where
  you call it, as a string, or a string ending in \`-\` with the thing's own name joined to it, or take it from a row
  of tables.json (\`wing.slot3d(unit.model, …)\`); Wing reads the name there, and cannot read one built elsewhere.
- The interface of a 3D game is pictures: a portrait for each person the player chooses, reads about or talks to,
  icons, the painted map of a strategy game, the backdrop of menus and panels. Draw them in the style, declare them as
  \`sprite2d\` slots and show them on the interface with \`await game.image(wing.asset('<id>'), { x, y, width })\`; a
  portrait is \`wing.asset('portrait-' + person.id)\`, with a slot for each person.
`
    : ''
}- Sound slots: \`{ "id": "sfx-<sound>", "kind": "audio_sfx", "sounds": ["<a sound the code plays>"] }\` and
  \`{ "id": "theme-bgm", "kind": "audio_bgm" }\`; the creator can replace them. Until then \`game.sfx\` and
  \`game.music\` make the sound. A file in a sound slot replaces its sounds wherever the code plays them with
  \`game.sfx.play\` or loops them with \`game.sfx.loop\`, and stops with the loop. Write a sound's name in quotes,
  or build it from a string ending in \`-\` and a name written in quotes (\`'sfx-' + name\` with
  \`sfx(game, 'open')\`), or take it from a row of tables.json. A file in \`theme-bgm\` plays in place of
  \`game.music\` where the game plays its music and stops where the game stops it, so play each screen's music
  with \`game.music.play\` and stop it with \`game.music.stop\` where a screen plays music of its own.
- Characters who speak have a voice slot for each line they say at its moments (a greeting, a call such as 碰 or
  将军, a win, a clue noticed): \`{ "id": "voice-<who>-<what>", "kind": "audio_voice", "label": "中文名", "line":
  "the words said, in the game's language", "prompt": "how the voice sounds: who, age, manner" }\`, and the code says
  it with \`wing.say('voice-<who>-<what>')\` where it happens, or with the id the line's row of tables.json holds. A
  voice service the creator set up speaks the lines; until then a line is silent, so show it as text too, and for a
  player who cannot read have the phone's own voice say it (card \`two-languages\`). A line ends with the screen that
  said it. A few short lines per character, not a script.
`;
}

/** The calls through which the game speaks to Wing. */
/** What a game ready for players has beyond its systems, and the pieces Wing gives every game for it. */
const FOUNDATION_SECTION = `## The foundation

A game ready for players has more than its systems, and Wing gives every game the pieces. The words in two languages,
the front, the pause and play by finger belong to the first milestone, as they cost little then and much later; the
rest comes when the game needs it, at the latest with its last. Wing checks for each and asks for what is missing (see
Checks).

- **Two languages.** Every word the player reads is a row of tables.json's \`strings\` table,
  \`{ "id": "start", "zh": "开始游戏", "en": "Start" }\`, shown with \`wing.text('start')\`; \`{n}\` in a word is filled by
  \`wing.text('wave', { n: 3 })\`. Write the Chinese and the English of each. Names and lines of content may stay in data
  tables, with a column per language, chosen by \`wing.language\`. A language chosen in the pause menu sets no screen up
  again: the words that stay on a playing screen are set in \`update\`, or they keep the language before.
- **The front.** Register the title with \`{ pause: false, front: { resume } }\`. Wing adds Settings (volumes, language,
  less shaking), Credits and, when a save exists, Continue, which calls \`resume(game, wing)\`. The names in the credits
  are rows \`{ role, name }\` of tables.json's \`credits\` table, filled as the game is finished. \`wing.ui.theme\` (see
  Interface) gives Wing's screens the game's look.
- **Interface.** Every screen leads its player: one primary action, the largest and brightest, within a thumb's reach;
  the others secondary; words and controls large enough for a phone. Read \`.wing/studio/engine/ui-patterns.md\` before
  you build a screen. Give \`wing.ui.theme\` the game's tokens in setup, drawn from its art, and use
  \`wing.ui.button(words, { x, y, role: 'primary' | 'secondary' | 'text' | 'danger', disabled, why }, tap)\`,
  \`wing.ui.panel\` and \`wing.ui.toast\`, or the game's own drawn buttons that keep the same order. Words are in
  Wing's sans font unless \`wing.ui.theme({ fontFamily })\` names a CSS font list, a generic family last; a text's
  \`width\` is its words' as soon as it is made, so fit one with \`text.scaleX = box / text.width\`. design.md's
  \`## 界面\` names the tokens and each screen's primary action; Wing measures each screen as it walks through the game.
- **Pause.** Escape and a pad's Start open Wing's pause menu on every screen not registered with \`pause: false\`, such as
  a title or an end, in every frame, those of a hit stop or of a \`game.timeScale\` of 0 included, so do not listen for
  them on the page; \`wing.pause.items([{ text, tap }])\` adds the screen's own choices, such as 保存. Mark the one that
  saves and goes back to the title \`leave: true\`, and Wing leaves out its own way back, which does not save. A screen
  with an overlay of its own (a sheet, a map) gives \`wing.pause.back(() => { if (!open) return false; close(); return
  true; })\`, and Escape closes the overlay first; a modal \`game.show\` view has Escape already. Give \`wingPlay\`
  \`pauseButton: true\` so a phone can pause.
- **Saves.** A game longer than one sitting saves with \`wing.progress.save('auto', state)\` at the moments a player
  expects (a turn, a level, a day), and continues with \`wing.progress.load('auto')\`. When its state changes shape,
  \`wing.progress.configure({ version, migrations })\` brings older saves forward. A short game keeps its record so.
- **Phones.** Every action is reachable by a finger as well as by keys.
- **A new player.** The first screens of play teach the controls and the goal while the player plays:
  \`game.hints([{ action, key, pad, touch }])\`, and a first level or turn that asks one thing at a time.
- **Music and sound.** Music for each mood (\`game.music.play\`), and a sound for every action, hit, gain, loss and button.
- **Every player.** Wing gives every game the engine's semantic tree, which a screen reader reads: each \`game.button\` and
  each part of a \`game.show\` view is reached by its words. Give a sprite the player taps a name,
  \`game.onTap(sprite, tap, { name: wing.text('…') })\`, so that it is reached too.
- **The stores.** A whole game has an image slot \`icon\` (its emblem, square, without words) and \`release.json\`: its
  name, a one-line summary and a store page in both languages, and its version. Wing exports the game with that name
  and icon, and writes the store kit from them; a rewarded ad is \`wing.commercial.rewardedAd({ placement, onReward })\`.
- **After release.** Note the moments a publisher reads with \`wing.commercial.track(name, { … })\`: a level, run or
  battle begun, won and lost (\`level_start\`, \`level_win\`, \`level_lose\` with its number, seconds and score), a
  tutorial step finished, an upgrade or purchase. The name may come from a table; Wing counts the moments it sees the
  game send while it plays it. Wing adds the screens reached and the errors that stop the game, and
  an exported game sends them to the address its creator gives; an error shows the player a screen to start again.
`;

const HOOKS_SECTION = `## Wing's hooks

\`wing.tune\`, \`wing.table\`, \`wing.asset\`, \`wing.slot2d\` / \`wing.slot3d\`, \`wing.act(thing, move)\` when a slot's
thing attacks, is hit, dies, jumps or cheers, \`wing.tag(node, { id, label, role, tunableKeys })\` for what the creator
may point at, \`wing.state({ ... })\` every frame with what the game is doing, and
\`wing.emitEvent('hit' | 'miss' | 'win' | 'fail' | 'milestone', label)\` at its moments.

Wing sets the whole game up again for every screen (\`wing.scenes.goto\`), for a restart and for a language chosen in
the settings of the front: \`setup\` runs again, and what the screen made through \`game\` goes with it, its timers,
tweens, music and \`sfx.loop\` sounds, and the nodes it added to \`game.scene\`. Give \`wing.scenes.scope\` what a
screen starts beside the engine, so that it ends with the screen: \`wing.scenes.scope.use({ dispose: stop })\` for its own audio or a timer of the page, and
\`{ signal: wing.scenes.scope.signal }\` to \`wing.settings.onChange\`, \`wing.onTune\` and \`wing.onTable\` for a
listener of the screen. \`game.scope\` lasts as long as the whole game.

## Playing itself

Wing checks a game by letting it play itself: it opens the stage with \`autoplay=1\`, and \`wing.autoplay\` is then
true. In that mode the game plays a whole run by itself, faster (\`game.timeScale\` of 3 or so): the title and the menus
go on by themselves, and the player's side decides by a simple policy or by the game's own AI. It plays as a fair player
would, by the player's rules and limits and with a player's mistakes: it may lose lives, miss notes or lose a battle,
so that what the game asks of a player shows. The lazy way to play that a milestone's card names is for a rule test to
play, never for this. Within about a minute of play it shows every system at work, and a short
game reaches its end. Speed a long game up to get there, by
\`game.timeScale\`, battles resolved at once or several turns a second; never make the game itself shorter for it. Keep
it in one module, \`src/autoplay.ts\`, and keep it working as the game grows. Every frame, report with \`wing.state\`
the value each system's check names in \`plan.json\`, and \`outcome\`: \`'playing'\`, \`'won'\` or \`'lost'\`. Wing reads
them while the game plays itself and tells you which systems it saw at work: report the game's own values, not counts
of what the self-play did. After an outcome Wing watches a few seconds more; while a results screen after a run is
open (rewards claimed, lasting upgrades bought with what the run earned), report \`phase: 'results'\` and let the
self-play act there: Wing watches for up to ten seconds while it does.
`;

/** The value of a number written in Chinese numerals (`十二`, `两`, `一百二十`) or in digits; NaN otherwise. */
function numberValue(text) {
  if (/^\d+$/.test(text)) return Number(text);
  const digits = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const units = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
  let total = 0;
  let digit = null;
  for (const char of text) {
    if (char in digits) digit = digits[char];
    else if (char in units) {
      total += (digit ?? 1) * units[char];
      digit = null;
    } else return Number.NaN;
  }
  return total + (digit ?? 0);
}

/**
 * The amounts a description names, as it writes them: `十二波`, `十九个兵种`, `三张原创地图`. A plan's counts hold at
 * least these; a strategy game asked for by name had come back far smaller than its kind. Ones and names that only look
 * like amounts (`三国`) are left out.
 */
export function briefNumbers(brief) {
  const found = [];
  const pattern =
    /(\d+|[零一二两三四五六七八九十百千万]+)\s*(个|种|座|名|位|张|首|波|关|章|回合|年|天|条|艘|支|处|道|级|档|幅|套|段|局|家|路|层|只|匹|项|门|类|部|轮|间|块|片|组)([一-龥]{0,5})/g;
  for (const [phrase, number, , noun] of String(brief || '').matchAll(pattern)) {
    if (!(numberValue(number) >= 2)) continue;
    // The thing counted ends where the sentence goes on: `两道水闸能把` is `两道水闸`.
    const thing = noun.split(/[上的里中和与及在后前能把各一起就都也还会被让给从向对性]/)[0];
    const words = phrase.slice(0, phrase.length - noun.length) + thing;
    if (!found.includes(words)) found.push(words);
  }
  return found.slice(0, 12);
}

// Distil the decision and failure case. Template palettes, plots and numbers stay in the reference game.
export const FIRST_PLAY_CHECKS = Object.freeze({
  'cloudlight-watch':
    'After a nonfatal leak, build or upgrade on the exposed route. Check the cost and next wave warning.',
  'echoes-beneath-ice': 'Defend early and on contact. Keep both actors and the tell in frame. Compare the recovery.',
  'five-lanterns': 'Change the last legal play. Trace resolution order and explain the changed result.',
  'fogharbor-lamplighter':
    'As enemies crowd a pier, steer around a marked hazard. Check the warning and an open lane remain readable.',
  'inkfeather-seven': 'Continue a combo and deliberately break it. Align the contact pose, stroke and sound.',
  kitewake: 'Enter a turn at the same speed. Release early and late. Compare the line, speed and visible exit.',
  'lamplit-verse': 'Make two legal choices for the same goal. Show the reason their scores differ.',
  'lantern-bay-market': 'Complete an order and try to deliver it twice. Check inventory and payment.',
  'last-fogbell': 'Start boarding just before the deadline. Check the required fare, hold time and actual cutoff.',
  'stitch-of-light': 'Repeat a difficult jump. Check takeoff, landing, miss and time back in control.',
  'thousand-doors': 'Change the launch angle. Compare the first impact, bounce order, damage and where the shot ends.',
  tidelight: 'Redirect the path and undo. Check the target, the full path and restored state.'
});

export function creationGenres(brief) {
  const request = String(brief || '').trim();
  if (!request) return [];
  for (const id of Object.keys(FIRST_PLAY_CHECKS)) {
    const sample = readJson(path.join(TEMPLATES, id, 'wing.project.json'));
    if (sample && [sample.title, sample.brief, id].includes(request)) return gameKinds(sample);
  }
  return classifyGenres(request);
}

function firstPlayCheck(example, brief) {
  const id = example?.id;
  if (!id || !Object.hasOwn(FIRST_PLAY_CHECKS, id)) return '';
  const source = readJson(path.join(TEMPLATES, id, 'wing.project.json'));
  // Only a game of the kind it leads with: an open world of swordsmen had been told of the leaks of a tower defence.
  if (!source || templateFit(source, classifyGenres(brief), String(brief || '').trim()) > 0) return '';
  return (
    'A playtest analogy only where the action fits: ' +
    FIRST_PLAY_CHECKS[id] +
    ' Never add a mechanic just for this check.'
  );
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
  // What the creator settled the game's look with (`designPictures`).
  pictures = [],
  build = 'core',
  skeleton = null,
  example = null,
  splitGuides = false,
  // `'own'` when this computer runs an EGS project of the creator's own (`splitSection`).
  network = '',
  // Whether `guidedPrompt` holds the page the creator read before the build (`game-brief.mjs`).
  page = false,
  // Each milestone in a session of its own, handed over through the journal (`JOURNAL_FILE`).
  journal = false,
  // Who builds it (`codex`, `claude` or `model`): each sees its work in a way of its own.
  agent = 'codex'
}) {
  const dimension = mode === '3d' ? '3D (`wingPlay3d`)' : '2D (`wingPlay`)';
  return `# Build this game in Egret Wing

You are the game's developer. A creator described a game. Build it with Egret Engine 7, in this folder, a milestone at
a time: first what decides whether anyone would play it twice, playable on its own, then the rest, until it is the
whole game the description asks for, one that a player can start, play through and finish. Write the files yourself; do
not answer with code.

## The creator's game

${brief}
${choicesPrompt ? `\n${choicesPrompt}\n` : ''}${guidedPrompt ? `\n${guidedPrompt}\n` : ''}${pictures.length ? `\n${designPicturesText(pictures)}\n` : ''}${memoryBrief ? `\nWhat Wing remembers of this creator's taste:\n${memoryBrief}\n` : ''}
The game is ${dimension}, on a stage ${width}×${height}.
Current explicit requests take precedence over project art choices, which take precedence over optional past preferences. Respect locked values and runtime constraints. Where a reference conflicts, drop the conflicting suggestion.
In the first milestone, finish one example of what it settles before anything else, from how the player comes upon it to a fast retry: the sequence that 【起手】, 【回应】 and 【余韵】 describe (see First playable shot). Keep it visible from the actual play camera.
${firstPlayCheck(example, brief)}

## First playable shot

${firstLook({ intent: brief, mode })}

## What done means

This is the game your plan leads to, and every milestone leaves it running.

1. **A whole game, at the scale it calls for.** The player goes from the first screen to an end: a win and a loss, in a
   calm game a clear long goal, in a toy what it was opened for. Every system of your plan works and the player can
   reach it. The scale is the description's and, when it names a kind of game or a game, that of games of the kind: a
   grand strategy game has a map of many places, many people each with a portrait and abilities of their own, and years
   of turns; a short arcade game has a few levels. Reach that scale over the milestones: the first may hold a part of
   it, and does not shrink what the game grows to. One scene of a bigger game is not done: a strategy game is not a
   battle alone, nor a role-playing game one room.
2. **A clear start.** The first screen shows what the player does, and the core loop begins within a few seconds.
3. **A crafted world.** Places, maps, levels and their layouts are data in modules, framed by the camera. Not shapes
   scattered at random.
4. **Feel.** What the player controls answers the keyboard and the mouse or a finger at once. A character speeds up and
   stops with weight, faces where it goes and shows its state; a map or a menu answers clicks and keys with clear
   highlights. Every action, hit, gain and loss shows and sounds: things move with
   \`game.tween(thing).to({ ... }, seconds, 'quadOut')\` rather than jump, a hit throws \`game.burst\` and shakes the
   view (\`game.shake\`, and \`game.hitStop\` for a hard one), a win or a loss flashes (\`game.flash\`), each plays a
   \`game.sfx\` sound, and the interface counts its numbers up${mode === '3d' ? '' : ' (`wing.juice.popup` shows a number where it was won)'}.
   Characters and creatures are slot actors (\`${mode === '3d' ? 'wing.slot3d' : 'wing.slot2d'}\`, with \`wing.act(thing, 'attack')\` as
   they act), which Wing brings to life. Wing counts what the game does to answer its player while it plays itself, and
   looks at four moments of it a sixth of a second apart: a game of still pictures reads as unfinished.
5. **Life.** The other side, in a game that has one, acts on its own, by the same rules as the player: rivals, enemies
   and the world have behaviours or an AI of their own. In a game of people against people, the other side is a person.
${
  mode === '3d'
    ? `6. **Art.** Every kind of character, creature and building in the world is a model with a slot (see Art), and
   the interface shows its people, places and things as pictures: a portrait for each person the player chooses,
   reads about or talks to, icons, the painted map of a strategy game, the backdrop of menus. All in one style. Plain
   shapes are for effects, interface panels and debugging only.`
    : `6. **Art.** Every character, creature, item and place, and the backdrop, is a picture, all in one style (see Art).
   Plain shapes are for effects, interface panels and debugging only.`
}
7. **Sound.** Effects for the main actions, and music that fits the game.
8. **Words the player reads are in Chinese**, unless the description says otherwise.
9. **The game, and nothing laid on top.** What would only deepen it, and the description does not name, stays out (see How
   to split the game). The motion, effects and sound that answer the player (see Feel) belong to every game.
10. **Ready for players.** Everything of The foundation, by the last milestone.

## A game named in the description

When the description names an existing game (仿…, 像…, like …), it names the kind of game the creator wants: its
structure, its systems and its pace. Build an original game of that kind. Take no names, words, characters, pictures,
music or data from that game (see Its own names and words).

${originalitySection()}
${splitSection({ genres: creationGenres(brief), brief, network, page })}
${GROW_SECTION}
## Your plan, and how Wing runs your work

${journal ? 'Wing runs the work in steps, each milestone in a new session of yours that starts from the files and the journal (see Journal):' : 'Wing runs the work in steps and continues your session for each:'}

1. **Now: the design and the plan, and nothing else.** Read the engine's README and, when the guide has one, the recipe
   of this kind of game (see The engine), then write \`design.md\` and \`plan.json\`, and reply PLANNED.
${designTaskSection()}
   \`plan.json\` is the design as Wing runs it: \`{ "kind": "<the id of its kind of game, at the end of .wing/studio/genes.md; left out when none fits>", "scale": { "text": "一句话说明做完时的规模：地点、人物、势力、回合或关卡各有多少，按描述和这类游戏来定",
   "counts": { "<the id of a table in tables.json>": <how many rows it holds when the game is done> } },
   "minutes": { "run": <how many minutes one run lasts, or one chapter or day>, "whole": <how many until the player has seen it all; left out of a game without an end> },
   "systems": [{ "name": "中文名", "what": "它在游戏里做什么", "connects": "它接在骨架的哪里，读写哪些状态",
   "check": { "key": "<a value of the game's own state that only this system moves, such as gold, cities held or officers recruited: never a count of sounds, effects, scenes, steps or self-play decisions>", "expect": "increases" (above where it began at any moment of play) | "decreases" (below it) | "changes" } }],
   "milestones": [{ "title": "玩家这时能做什么", "build": "怎么玩、屏幕上有什么", "systems": ["<names of its systems>"],
   "pass": ["做到什么才算好，一条说一件"], "lazy": "不做这款游戏要人做的事，怎样走得最远，最多拿到认真玩的几成；没有好坏之分的不写", "trial": "请创作者试哪一下", "leave": "这一步不做什么" }],
   "decided": [{ "what": "原话没说、你替创作者定的一件事", "instead": "不喜欢可以换成什么" }],
   "later": ["同类里常见、这次没有做的"] }\`.
   Split it into milestones as the section above says, each leaving a game that starts and runs. \`decided\` holds at
   most six things that the creator would be surprised to find settled without them${
     page
       ? '; leave out what they or\n   the page settled.'
       : ', such as whether one can lose and\n   whether it saves; leave out what they settled themselves.'
   }
   The skeleton's numbers, such as its few regions and factions, are stand-ins, not a scale: \`counts\` is the game's
   own, and Wing compares it with \`tables.json\` once the milestones are built.${(() => {
     const named = briefNumbers(brief);
     return named.length
       ? `\n   The description names ${named.join('、')}: \`counts\` holds at least as many of each.`
       : '';
   })()}
2. **${
    build === 'whole'
      ? 'Then every milestone, one at a time.** Build each completely'
      : 'Then the first milestone.** The creator plays it, and asks Wing for each next milestone later. Build it completely'
  }, keep what earlier milestones built working, and reply with one line in Chinese saying what the player can now
   do. Between milestones, Wing checks the code against the engine, and it may play the game and send you pictures of
   it with the next milestone.
3. **Then the checks** (see Checks).

${skeletonSection(skeleton, example)}
${engineSection(mode)}
The recipes and documents describe games built as engine projects of their own. In Wing, build with \`${mode === '3d' ? 'wingPlay3d' : 'wingPlay'}\`
and the files below: their structure (data and rules apart from the view, an AI that uses the same rules as the
player) applies; their commands, test runs and project layout do not. Where a recipe says otherwise than this task or the
skeleton, those count.

## Files

- \`src/main.ts\` is the entry. Split the game into modules under \`src/\`, as rules, data and view; import other
  modules with relative paths ending in \`.ts\`. Import \`${mode === '3d' ? 'wingPlay3d' : 'wingPlay'}\` from
  \`'@egret/wing/runtime'\`.
- **The whole engine is the game's.** Import from \`'${mode === '3d' ? '@egret/3d' : '@egret/2d'}'\`, or from any entry the engine's documents
  name, as they name it (\`@egret/engine/ui\`, \`@egret/engine/input\`, \`@egret/engine/bitmapfont\`, \`@egret/engine/video\`${mode === '3d' ? ', \`@egret/engine/world3d\`' : ', \`@egret/engine/physics2d\`'}, …):
  Wing serves every entry from the one engine of the game, and types them. \`${mode === '3d' ? 'wingPlay3d' : 'wingPlay'}\` and its \`game\` are where a game
  starts, not a limit: build its screens with the UI entries, its controls with the input and gamepad entries, its
  world with the engine's own systems, as a commercial game of its kind would. Nothing caps the game's size: as many
  modules, tables, screens, levels and pictures as it calls for.
- \`assets/\`: the pictures the game shows.
- \`tuning.json\`: the numbers of the game's feel, as sliders the creator can move:
  \`{ "schemaVersion": 1, "parameters": [{ "key", "label", "value", "min", "max", "step", "group" }], "presets": [] }\`,
  read in code with \`wing.tune('key', default)\`. Labels in Chinese.
- \`tables.json\` (when the game has content in rows: kinds of fish, levels, items):
  \`{ "<id>": { "label": "中文名", "rows": [{ "id": "...", ... }] } }\`, read with \`wing.table('<id>', defaultRows)\`.
  Give key numeric fields a Chinese label and explain the effect of changing them in an optional sibling of rows,
  e.g. \`"columns": { "hp": { "label": "开局生命", "unit": "点", "min": 1, "step": 1, "description": "决定开局可承受的伤害" } }\`.
  Use only real rule limits. Mark informational fields readOnly. Replay one edited value through the rules.
- \`wing.game.json\`, written with the first milestone and kept up to date:
  \`{ "title": "不超过 12 个字的中文名", "subtitle": "一句话", "controls": "操作说明", "summary": "一段话说明做了什么",
  "genre": "<the kind in plan.json>", "genes": [{ "id": "...", "why": "..." }], "slots": [...] }\`.
- \`design.md\`: the game's design. It stays with the game: a milestone that takes the game another way changes it.
- \`tests/\`: the game's rule tests (see Tests).
- \`plan.json\`: your plan. It stays with the game, and the creator sees its milestones.
- \`release.json\`, written as the game is finished: its page for the stores in both languages and its version (see
  The foundation). The ids of WeChat and Douyin and the link of its store are the creator's: leave them out.
  Leave out \`.wing/\`${journal ? ` (but write the journal, \`${JOURNAL_FILE}\`)` : ''}, \`AGENTS.md\` and \`CLAUDE.md\`: Wing removes them.
${runningPrograms(agent)}
- ${SCRATCH_RULE}

${journal ? `${JOURNAL_SECTION}\n` : ''}${splitGuides ? 'Before any implementation read .wing/studio/build.md (foundation, hooks, tests). Before planning art or changing pictures, models or lighting read .wing/studio/art.md. Apply both checklists to the finished milestone.' : FOUNDATION_SECTION + '\n' + artSection(mode, agent) + '\n' + HOOKS_SECTION + '\n' + TESTS_SECTION}
## Genes

\`.wing/studio/genes.md\` lists Wing's gameplay genes. List in \`wing.game.json\` up to four that would suit this game, for
the creator to add when they want them: none that the game already has, and none that its controls cannot do. Leave the
list empty if none fit.

## Checks

After the milestones it builds now, Wing checks the code against the engine's declarations, runs the game's tests and
plays the game in a browser. It may then send you what it found and pictures of the game: fix what is wrong in the files and reply with one
line, or reply DONE if the milestones built so far work as your plan says.
`;
}

/**
 * A guard against a broken plan, not a limit a game should feel: a commercial game may take hundreds of milestones,
 * scores of systems and tables of many thousand rows, and Wing keeps them all.
 */
export const STUDIO_MAX_MILESTONES = 500;
const STUDIO_MAX_SYSTEMS = 500;
const STUDIO_MAX_TABLES = 500;

/**
 * The agent's plan, read from `plan.json`: its kind of game, its scale, its systems and its milestones, each with a
 * title, what it builds, the names of its systems and what else its card says (`readCard`), with the plan's other
 * notes (`readPlanNotes`). Null when there is no plan with at least one milestone; more than `STUDIO_MAX_MILESTONES`
 * are joined into the last.
 */
export function readStudioPlan(dir) {
  const read = readJson(path.join(dir, 'plan.json'));
  if (!read || typeof read !== 'object') return null;
  const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  const systems = (Array.isArray(read.systems) ? read.systems : [])
    .map(system => ({
      name: text(system?.name, 40),
      what: text(system?.what, 300),
      ...(text(system?.connects, 300) ? { connects: text(system?.connects, 300) } : {}),
      // The value in wing.state that shows the system at work, and how it moves while the game plays itself.
      ...(text(system?.check?.key, 40)
        ? {
            check: {
              key: text(system.check.key, 40),
              expect: ['increases', 'decreases', 'changes'].includes(system.check.expect)
                ? system.check.expect
                : 'changes'
            }
          }
        : {})
    }))
    .filter(system => system.name)
    .slice(0, STUDIO_MAX_SYSTEMS);
  let milestones = (Array.isArray(read.milestones) ? read.milestones : [])
    .map(milestone => ({
      title: titleText(milestone?.title),
      build: text(milestone?.build, 600),
      systems: (Array.isArray(milestone?.systems) ? milestone.systems : [])
        .map(name => text(name, 40))
        .filter(Boolean)
        .slice(0, STUDIO_MAX_SYSTEMS),
      ...readCard(milestone)
    }))
    .filter(milestone => milestone.title || milestone.build)
    .map((milestone, index) => ({ ...milestone, title: milestone.title || `第 ${index + 1} 步` }));
  if (!milestones.length) return null;
  const titles = apart(milestones.map(milestone => milestone.title));
  milestones = milestones.map((milestone, index) => ({ ...milestone, title: titles[index] }));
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
  // The scale in a sentence, and how many rows each table holds when the game is done: `{ text, counts }`, or a
  // sentence alone as earlier plans gave it.
  const scale = read.scale && typeof read.scale === 'object' ? read.scale : { text: read.scale };
  const counts = Object.fromEntries(
    Object.entries(scale.counts && typeof scale.counts === 'object' ? scale.counts : {})
      .map(([id, count]) => [text(id, 40), Math.floor(Number(count))])
      .filter(([id, count]) => id && Number.isFinite(count) && count > 0)
      .map(([id, count]) => [id, Math.min(count, 1_000_000)])
      .slice(0, STUDIO_MAX_TABLES)
  );
  return {
    kind: genreId(text(read.kind, 40)),
    scale: text(scale.text, 200),
    ...(Object.keys(counts).length ? { counts } : {}),
    ...readPlanNotes(read),
    systems,
    milestones
  };
}

/**
 * Where a built game falls short of its plan's scale: each table of `counts` that `tables.json` holds with fewer rows,
 * or not at all, as sentences for the agent. Empty when it is at its scale, or the plan gives no counts.
 */
export function scaleProblems(dir, plan) {
  const tables = readJson(path.join(dir, 'tables.json')) || {};
  return Object.entries(plan?.counts || {}).flatMap(([id, count]) => {
    // A table is `{ label, rows }`, or its rows alone, as `wing.table` reads both.
    const table = tables[id];
    const rows = Array.isArray(table) ? table.length : Array.isArray(table?.rows) ? table.rows.length : null;
    if (rows === null) {
      return [
        `tables.json has no table \`${id}\`, which plan.json's scale says holds ${count} rows: its rows go in ` +
          'tables.json, where the creator can change them, even when the code holds them as the defaults of `wing.table`.'
      ];
    }
    return rows < count ? [`\`${id}\` holds ${rows} rows of the ${count} plan.json's scale says.`] : [];
  });
}

/** Why a JSON file that is there cannot be read; empty when it reads, or is not there. */
function jsonProblem(file) {
  if (!fs.existsSync(file)) return '';
  try {
    JSON.parse(fs.readFileSync(file, 'utf8'));
    return '';
  } catch (error) {
    return String(error?.message || error).split('\n')[0];
  }
}

/** What the agent is asked when the game it built is smaller than its plan. */
function scalePrompt(problems) {
  return [
    "The game is smaller than plan.json's scale:",
    ...problems.map(problem => '- ' + problem),
    "Fill tables.json to that scale with rows of the game's own, each with its names and numbers, and make sure the " +
      'game shows and uses them all: the map holds every place, the lists every person. Keep the game working, and ' +
      'reply with one line in Chinese.'
  ].join('\n');
}

/**
 * The systems of a plan not to be judged yet while the game plays itself: with `built` the number of its first
 * milestones built, or the titles of those built, those that no built milestone names. Once every milestone is built,
 * each system is judged, one a milestone names in other words too. A plan whose milestones name no system has every
 * system judged. (A step the creator skips from the roadmap takes the systems only it named out of the plan.)
 */
export function laterSystems(plan, built) {
  if (!plan || built == null) return [];
  if (!plan.milestones.some(milestone => milestone.systems.length)) return [];
  const done = Array.isArray(built)
    ? plan.milestones.filter(milestone => built.includes(milestone.title))
    : plan.milestones.slice(0, Math.max(0, built));
  if (done.length >= plan.milestones.length) return [];
  const now = new Set(done.flatMap(milestone => milestone.systems));
  return plan.systems.map(system => system.name).filter(name => !now.has(name));
}

/**
 * The words of a value that counts what the game showed or what its self-play did, not what a system changed:
 * feedback, sounds, pop-ups, transitions, ticks and the self-play itself (`audioCues`, `sceneTransitions`,
 * `autoplayDecisions`). It rises whether or not the system works. A scene or a frame counts so only when the value
 * counts its changes or showings (`sceneChanges`, `framesShown`); `scenesUnlocked` and `framesBowled` are the game's.
 */
const COUNTER_WORDS = new Set([
  'feedback',
  'audio',
  'sound',
  'sounds',
  'sfx',
  'cue',
  'cues',
  'autoplay',
  'popup',
  'popups',
  'transition',
  'transitions',
  'tick',
  'ticks'
]);
const SHOWN_WORDS = new Set(['scene', 'scenes', 'frame', 'frames', 'screen', 'screens']);
const COUNTED_WORDS = new Set(['count', 'changes', 'changed', 'shown', 'seen', 'visited']);

/** Whether a value named `key` counts feedback or self-play steps (see `COUNTER_WORDS`), read word by word. */
function countsFeedback(key) {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.join('') === 'autoplay' || (words.includes('auto') && words.includes('play'))) return true;
  return (
    words.some(word => COUNTER_WORDS.has(word)) ||
    (words.some(word => SHOWN_WORDS.has(word)) && words.some(word => COUNTED_WORDS.has(word)))
  );
}

/**
 * The systems of a plan whose check watches a counter of feedback or self-play (`countsFeedback`) rather than the game's
 * own state, or a value another system's check already watches, as sentences for the agent. Empty when none does.
 */
export function planCheckProblems(plan) {
  if (!plan) return [];
  const problems = [];
  // The systems that watch each value, and how each expects it to move: one that earns gold and one that spends it can
  // be told apart; two that expect the same of a value cannot, nor one that expects it only to change, which the
  // other's moving passes.
  const seen = new Map();
  for (const system of plan.systems) {
    const key = system.check?.key;
    if (!key) continue;
    const expect = system.check.expect || 'changes';
    const other = (seen.get(key) || []).find(
      entry => entry.expect === expect || entry.expect === 'changes' || expect === 'changes'
    );
    if (countsFeedback(key)) {
      problems.push(
        `The check of "${system.name}" watches \`${key}\`, a count of what the game showed or of what its self-play ` +
          'did: it rises whether or not the system works.'
      );
    } else if (other) {
      problems.push(
        `The checks of "${other.name}" and "${system.name}" both watch \`${key}\`: one moving cannot show both at work.`
      );
    } else seen.set(key, [...(seen.get(key) || []), { name: system.name, expect }]);
  }
  return problems;
}

/** What the agent is asked when checks of its plan cannot show its systems at work. */
function planCheckPrompt(problems) {
  return [
    'Wing cannot tell from these checks of plan.json whether the systems work:',
    ...problems.map(problem => '- ' + problem),
    "Give each a value of the game's own state that only that system moves (gold, cities held, officers recruited, the " +
      'turn, the level reached), in plan.json, and reply PLANNED.'
  ].join('\n');
}

/**
 * What the last milestone is asked to finish, so that the game is complete, and to leave clean (`LEFTOVERS_RULE`): a
 * template's six generations of save migrations and its helpers named after milestones had come from its own build. It
 * says all of it here, since a later「继续搭建」has no task that says what done means. A game planned before each
 * milestone brought its own screens may still have stand-ins that wait for them.
 */
const LAST_MILESTONE = `This is the last milestone: with it the game is whole. Finish what is left of the sound, the way in for a new player, the first screen and the end, the names in the credits, the store page and the balance of the whole. Every system of plan.json works and can be reached, and every picture, sound and screen of design.md is there. Fill any stand-in that is left, and take out every word that tells the player of work to come. ${LEFTOVERS_RULE} Of plan.json the milestones, the scale and the minutes stay as they are: they are what the game was to be.`;

/**
 * The scale the game grows to, as each milestone is reminded of it, and that it is the whole game's until the `last`:
 * told to build toward it without a word of when, a first milestone filled its tables with everything. Empty when the
 * plan gives none.
 */
function scaleLine(plan, last) {
  const counts = Object.entries(plan.counts || {}).map(([id, count]) => `${id} ${count}`);
  if (!plan.scale && !counts.length) return '';
  const scale = [plan.scale, counts.length ? `tables.json holds ${counts.join(', ')}` : ''].filter(Boolean).join('; ');
  return `The game's scale when it is done: ${scale}. ${
    last
      ? 'It is reached with this milestone.'
      : "That is the whole game's: bring the rows this milestone needs, and leave the others to the milestones that need them."
  }`;
}

/** What a writer that answers with patches can do, for a milestone that may ask for more. */
const PATCHES_ONLY =
  'You can change the modules shown to you and the values of `tuning`, and nothing else: no new file, no table, no picture and no test. A new screen goes into a module that is there, and new rows stand in the code beside those that `wing.table` gives. Say at the end of `summary` what could not be done so.';

/**
 * What the agent is asked for one milestone, with what Wing saw of the game after the one before (`look`). `through`
 * is how many milestones are built now: when it stops short of the plan, its last is the version the creator plays
 * first, and the rest come later. With `journal`, the milestone begins a session of its own, which reads the journal
 * first; with `retry`, a session before it began the milestone and ended before it was done. `dir` is the game's
 * folder, whose files say what design.md holds the milestone to and what is built (`stepBlocks`); `open` is what the
 * last check left, and `putBack` what Wing put back of the plan (`planPutBack`).
 */
export function milestonePrompt(
  plan,
  index,
  {
    look = '',
    through = plan.milestones.length,
    journal = false,
    retry = false,
    shot = '',
    dir = '',
    open = [],
    putBack = []
  } = {}
) {
  const milestone = plan.milestones[index];
  const count = plan.milestones.length;
  const last = index === Math.min(through, count) - 1;
  const step = stepBlocks(plan, index, { dir, open });
  return [
    `MILESTONE ${index + 1} of ${count}: ${milestone.title}.`,
    journal
      ? `This is a new session: read AGENTS.md, then ${JOURNAL_FILE}, which says what the sessions before you built and decided. When you are done, add your entry to the journal (see Journal in AGENTS.md).`
      : '',
    retry
      ? `A session before you began this milestone and ended before it was done. Read ${JOURNAL_FILE} and the files to see what it left, and finish the milestone.`
      : '',
    index === 0
      ? 'First leave a bootable slice of the requested game in src/main.ts. Make one real input cause visible feedback and a result the player can retry. Keep it playable while you finish this milestone, without waiting for approval.'
      : '',
    step.card,
    step.systems,
    scaleLine(plan, index === count - 1),
    index === 0 ? shot : '',
    step.pictures,
    step.design,
    step.held,
    step.has,
    step.open,
    step.tests,
    index === 0
      ? 'Write src/main.ts and the modules, tuning.json, the tables and wing.game.json: the game must start and run when you are done.'
      : 'Plug it into the game as plan.json says, and keep everything the earlier milestones built working.',
    last && index === count - 1 ? LAST_MILESTONE : '',
    last && index < count - 1
      ? 'This is the version the creator plays first: it plays on its own from its start to a result, with its art, its sound and its first screen. Leave the later milestones out of it: no empty screens for them, and no words about them.'
      : '',
    index < count - 1 ? HANDOVER : '',
    planPutBack(putBack),
    look,
    'Reply with one line in Chinese saying what the player can now do.'
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Why a change to a game's roadmap cannot be made: `ROADMAP_INVALID`, answered with 400, or `ROADMAP_CHANGED`, with 409,
 * when the step it is of is not there any more.
 */
export class RoadmapError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.code = status === 409 ? 'ROADMAP_CHANGED' : 'ROADMAP_INVALID';
    this.status = status;
  }
}

/**
 * Changes a game's roadmap as the creator asks on the co-director's desk: `skip` takes a milestone not yet built out
 * of it and keeps it in the record's `aside`, from where `restore` puts it back as it was (`index` counts there); `up`
 * and `down` move one past its neighbour not yet built, and `add` puts in a new one with its `title` and what it
 * builds (`build`), and takes it off what may come later. What comes in goes before the last when the last is still to
 * finish the game, else at the end. The other three name the step by its `title` too, as the creator saw it: another
 * window may have moved it since. The game's `plan.json` keeps each milestone as the agent wrote it, and the project's
 * record (`record`, its `plan`) takes from it what the cards of the milestones say, and keeps in `added` what the
 * creator put in. Returns the new record; throws `RoadmapError` with why not.
 */
export function editRoadmap(dir, record, { action, index, title = '', build = '' } = {}) {
  if (!record?.milestones) throw new RoadmapError('这个游戏没有路线图');
  const file = path.join(dir, PLAN_FILE);
  const written = readJson(file) || {};
  // Each milestone as plan.json has it: a builder may have put its card right since the record was made.
  const entries = new Map(milestonesOf(written).map((entry, at) => [titleOf(entry, at), entry]));
  const read = new Map((readStudioPlan(dir)?.milestones ?? []).map(milestone => [milestone.title, milestone]));
  const milestones = titledPlan(record).milestones.map(milestone => ({
    ...milestone,
    ...(milestone.done ? {} : read.get(milestone.title))
  }));
  let aside = Array.isArray(record.aside) ? record.aside : [];
  let added = Array.isArray(record.added) ? record.added : [];
  const named = action === 'add' ? '' : titleText(title);
  const at = named
    ? (action === 'restore' ? aside : milestones).findIndex(step => titleText(step.title) === named)
    : Number(index);
  if (named && at < 0) throw new RoadmapError(`路线图已经改过，「${named}」不在原来的位置了，请刷新后再试`, 409);
  const target = milestones[at];
  let dropped = [];
  let returned = [];
  // Whether an idea for later is now on the roadmap.
  let taken = () => false;
  const add = milestone => {
    const name = milestone.title;
    // What is built is known by its title.
    if (milestones.some(milestone => milestone.title === name))
      throw new RoadmapError('路线图里已经有同名的一步，换个名字');
    // A plan read with more steps joins the rest into its last, so a step added past the limit would merge into it.
    if (milestones.length >= STUDIO_MAX_MILESTONES) {
      throw new RoadmapError(`路线图最多 ${STUDIO_MAX_MILESTONES} 步；更多的改动可以直接用一句话告诉 AI`);
    }
    const last = milestones.at(-1);
    const finishes = milestones.length > 1 && last && !last.done && hasCards({ ...written, milestones });
    milestones.splice(finishes ? -1 : milestones.length, 0, { ...milestone, done: false });
  };
  if (action === 'add') {
    const name = String(title).trim().slice(0, 40);
    if (!name) throw new RoadmapError('新的一步要有标题');
    const what = String(build).trim().slice(0, 600);
    add({ title: name, build: what, systems: [] });
    added = [...added.filter(one => one.title !== name), { title: name, build: what }];
    taken = idea => [idea, idea.slice(0, 40).trim()].some(text => text === name || text === what);
  } else if (action === 'restore') {
    const back = aside[at];
    if (!back) throw new RoadmapError('没有这一步可以放回来');
    const { parts = [], ...milestone } = back;
    add(milestone);
    aside = aside.filter(entry => entry !== back);
    // The systems that left with it come back with it.
    returned = parts.filter(part => !(record.systems || []).some(system => system.name === part.name));
  } else if (!target) {
    throw new RoadmapError('路线图里没有这一步');
  } else if (target.done) {
    throw new RoadmapError('这一步已经做好了，不能再挪动或收起来');
  } else if (action === 'skip') {
    milestones.splice(at, 1);
    // The systems only the skipped step built leave the plan with it: nothing will build them, nor judge them.
    dropped = (target.systems || []).filter(name => !milestones.some(other => (other.systems || []).includes(name)));
    const { done, failed, ...milestone } = target;
    const parts = (record.systems || []).filter(system => dropped.includes(system.name));
    aside = [{ ...milestone, ...(parts.length ? { parts } : {}) }, ...aside.filter(one => one.title !== target.title)];
  } else if (action === 'up' || action === 'down') {
    const other = action === 'up' ? at - 1 : at + 1;
    if (!milestones[other] || milestones[other].done) throw new RoadmapError('这一步不能再往这个方向挪了');
    [milestones[at], milestones[other]] = [milestones[other], milestones[at]];
  } else {
    throw new RoadmapError('不认识的路线图操作');
  }
  const kept = systems =>
    Array.isArray(systems) ? [...systems.filter(system => !dropped.includes(system?.name)), ...returned] : systems;
  const next = { ...record, milestones, ...(record.systems ? { systems: kept(record.systems) } : {}) };
  if (aside.length) next.aside = aside;
  else delete next.aside;
  if (added.length) next.added = added;
  const still = ideas => ideas.filter(idea => !taken(String(idea?.what ?? idea).trim()));
  if (next.later) next.later = still(next.later);
  // The game's own plan.json follows, keeping what else the agent wrote in it.
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        ...written,
        ...(written.systems ? { systems: kept(written.systems) } : {}),
        ...(Array.isArray(written.later) ? { later: still(written.later) } : {}),
        milestones: milestones.map(milestone => ({
          ...(entries.get(milestone.title) ?? {
            build: milestone.build || '',
            systems: milestone.systems || [],
            ...readCard(milestone)
          }),
          title: milestone.title
        }))
      },
      null,
      2
    ) + '\n'
  );
  return next;
}

/**
 * What the creator's request is when they ask for a later milestone of a game: an edit, made on a copy of the game
 * (`studioEditTask`) or by another writer, that plugs the milestone into the game. It says what a milestone of a new
 * game's build is told of it (`stepBlocks`): `dir` is the game's folder, and `open` what its last check left. The first
 * milestone comes here when a build ended before it was done. A writer that answers with patches of the game's modules
 * (`patch`) can write no other file, and is asked for none.
 */
export function milestoneEditRequest(plan, index, { dir = '', open = [], patch = false } = {}) {
  const milestone = plan.milestones[index];
  const count = plan.milestones.length;
  const last = index === count - 1;
  const step = stepBlocks(plan, index, { dir, open, patch, later: true });
  const ending = patch
    ? last
      ? 'This is the last milestone: take out every word that tells the player of work to come.'
      : ''
    : last
      ? LAST_MILESTONE
      : HANDOVER;
  // A plan without cards laid out empty screens for its later milestones.
  const screens = hasCards(plan)
    ? 'bring the screens it needs'
    : 'fill the stand-in that waits for it, or bring the screens it needs';
  return [
    `Build milestone ${index + 1} of ${count} of ${patch ? "the game's plan" : 'plan.json'}: ${milestone.title}.`,
    patch ? PATCHES_ONLY : '',
    step.card,
    step.systems,
    scaleLine(plan, last),
    index === 0 && dir ? playerMoments(dir) : '',
    step.design,
    step.held,
    step.has,
    step.open,
    step.tests,
    `Plug it into the game as it is built: read and change the game state, ${screens}, and keep everything the earlier milestones built working. The creator may have changed the game since this was planned: what they changed or asked for since stands, and where the card says otherwise, theirs is what counts. Build the whole milestone, not a sketch of it.`,
    ending
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Prepares `dir` for an agent to write a new game in: the task, the engine's knowledge, the genes, the types, what the
 * creator settled the game with (`design`, files of its design folder, and the pictures they gave, `references`, with
 * what they said each is for, `uses`) and the game it starts from, the skeleton `skeleton` (`skeletonFor`) or, without
 * one, a starting entry. Returns the starting game as Wing bundles it (`starter`), to tell whether the agent wrote
 * anything, and the skeleton's name.
 */
export function prepareStudioWorkspace({
  dir,
  mode = '2d',
  width = 960,
  height = 540,
  brief,
  choicesPrompt,
  animation,
  guidedPrompt,
  memoryBrief,
  references = [],
  uses = [],
  design = [],
  build = 'core',
  skeleton = null,
  templates = TEMPLATES,
  network = '',
  page = false,
  journal = false,
  agent
}) {
  const studio = path.join(dir, STUDIO_DIR);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  const started = skeleton ? copySkeleton(dir, skeleton, { width, height }) : null;
  if (!started) fs.writeFileSync(path.join(dir, 'src', 'main.ts'), starterMain({ mode, width, height }));
  const engineDir = projectEngineDir(dir);
  const recipes = recipesFor({ brief, mode, kinds: [creationGenres(brief)[0], started?.recipe] });
  writeEngineKnowledge(path.join(studio, 'engine'), { mode, recipes, engineDir });
  writeStudioAnimations(studio, mode);
  fs.writeFileSync(path.join(studio, 'engine', 'ui-patterns.md'), UI_PATTERNS);
  fs.writeFileSync(path.join(studio, 'genes.md'), geneCatalogMarkdown());
  // It lies in the game's own folder from the first turn: a build that is taken up again still has it.
  writeDesignFiles(dir, [...referenceFiles(references, uses), ...design]);
  const pictures = designPictures(dir);
  // The official template grown from the same skeleton, for the agent to read as a whole game of its kind.
  const example = started
    ? copyTemplateExample(path.join(studio, 'engine', 'template'), skeleton, templates, creationGenres(brief), brief)
    : null;
  writeModelKit(dir, { mode });
  fs.writeFileSync(path.join(studio, 'build.md'), [FOUNDATION_SECTION, HOOKS_SECTION, TESTS_SECTION].join('\n'));
  fs.writeFileSync(path.join(studio, 'art.md'), artSection(mode, agent));
  const task = studioTask({
    mode,
    splitGuides: true,
    width,
    height,
    brief,
    choicesPrompt,
    guidedPrompt,
    memoryBrief,
    pictures,
    build,
    skeleton: started,
    example,
    network,
    page,
    journal,
    agent
  });
  if (journal) ensureJournal(dir);
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), task);
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), task);
  ensureTsToolingFiles(dir);
  fs.writeFileSync(
    path.join(dir, 'game.mjs'),
    "// Auto-bridged to Modular TypeScript Architecture (edit modules under src/**/*.ts)\nimport './src/main.ts';\n"
  );
  fs.writeFileSync(
    path.join(dir, 'tuning.json'),
    JSON.stringify({ schemaVersion: 1, parameters: [], presets: [] }, null, 2) + '\n'
  );
  return {
    task,
    guidance: studioGuidance({ mode, brief, genre: recipes[0]?.id, animation, engineDir }),
    starter: bundleModularTsProject(dir),
    skeleton: started ? skeleton : null,
    references: pictures.map(picture => picture.path).filter(file => !/\.svg$/i.test(file))
  };
}

/** Copies the pictures of a request into the folder, where any agent may read them; returns their paths in it. */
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
  topic = request,
  // Whether the request builds a milestone of the plan, which brings its own art.
  step = false,
  memoryBrief = '',
  references = [],
  // What the creator settled the game with before it was built: its pictures (`designPictures`), and the page they read
  // (`BRIEF_FILE`), whole: of a document it was only pointed to, an agent had left most unread.
  pictures = [],
  page = '',
  pinned = [],
  // The game's journal (`JOURNAL_FILE`), read first and added to, when Wing starts its sessions anew.
  journal = false,
  agent = 'codex'
}) {
  const dimension = mode === '3d' ? '3D (`wingPlay3d`)' : '2D (`wingPlay`)';
  return `# Change this game in Egret Wing

You are the developer of ${title ? `《${title}》` : 'this game'}, a ${dimension} game on a stage ${width}×${height},
built with Egret Engine 7 in this folder. The creator asks for a change. Make it in the files yourself; do not answer
with code.

## What the creator asks

${request}
${references.length ? `\nPictures from the creator: ${references.map(file => `\`${file}\``).join(', ')}. Look at each one.\n` : ''}${brief ? `\nThe game was first described as: ${brief}\n` : ''}${page ? `\nThis page was written before the game was built (\`${DESIGN_DIR}/${BRIEF_FILE}\`), and its first lines say how far it counts against the creator's words. Keep to it as they say, unless the creator now asks otherwise:\n\n${page.trim().replace(/^/gm, '> ')}\n` : ''}${pictures.length ? `\n${designPicturesText(pictures)}\n` : ''}${memoryBrief ? `\nWhat Wing remembers of this creator and this game:\n${memoryBrief}\n` : ''}
## How to change it

${firstLook({ intent: topic, mode, edit: true, step })}

1. **Read before you change.** Read the modules under \`src/\` to see how the game is built, and change it the way it is
   built.
2. **Make the whole change**, in as many modules as it takes, with the data, pictures and sounds it needs, so that the
   player sees and feels it. Not a sketch of it, and not a comment saying what is still to do.
3. **Keep what works.** The rest of the game plays as it does now.
4. **Nothing the creator did not ask for.**
5. **Words the player reads are in Chinese**, unless the creator says otherwise.
${pinned.length ? `6. **Numbers the creator fixed by hand.** Keep these values in \`tuning.json\`: ${pinned.map(key => `\`${key}\``).join(', ')}.\n` : ''}
${engineSection(mode)}
## Files

- \`src/main.ts\` is the entry; the game's modules are under \`src/\`.
- \`assets/\`: the pictures and sounds the game uses.
- \`tuning.json\`: the numbers of the game's feel, as sliders the creator can move, read with \`wing.tune('key', default)\`.
- \`tables.json\`: the game's content in rows, read with \`wing.table('<id>', defaultRows)\`.
  Preserve stable row ids, existing column labels, readOnly flags and units. Explain key new numbers under columns.
- \`wing.game.json\`: the game's slots, the pictures, models and sounds the creator can replace. Keep the slots that are
  there, and add one for each new picture (see Art).
- \`design.md\`, when there is one: the game's design, its rules, content, screens, pictures, sounds and checks. Build
  the change to it, and change it where the change takes the game another way.
- \`tests/\`, when there are tests: the game's rule tests (see Tests). Keep them passing: a changed rule changes its
  test, and a new rule gets one.
- \`plan.json\`, when there is one: the game's systems and the milestones it is built in. A change that adds a system
  adds it there too, and one that makes the card of a milestone to come untrue puts that card right. Wing keeps the
  milestones already built.
- \`release.json\`, when there is one: the game's page for the stores. A change a player would read of there changes it
  too; the ids of WeChat and Douyin and the link of its store are the creator's, and Wing keeps them as they are.
- Leave out \`.wing/\`${journal ? ` (but write the journal, \`${JOURNAL_FILE}\`)` : ''}, \`AGENTS.md\`, \`CLAUDE.md\`, \`game.mjs\` and \`types/\`: Wing looks after them.
${runningPrograms(agent)}
- ${SCRATCH_RULE}

${originalitySection()}
${journal ? `${EDIT_JOURNAL_SECTION}\n` : ''}${FOUNDATION_SECTION}
${artSection(mode, agent)}
${HOOKS_SECTION}
${TESTS_SECTION}
## Checks

When you finish, Wing checks the code against the engine's declarations, runs the game's tests and plays the game in a
browser. It may then
send you what it found and pictures of the game: fix what is wrong in the files and reply with one line, or reply DONE
if the change works.

Reply with one line in Chinese that says what changed, as the player will see it.
`;
}

/**
 * The settings and instructions the agents read from the folder they work in and from the folders below it, which a
 * copy of a game for an agent to change leaves out wherever they lie. A game's own could give the session hooks,
 * servers or permissions, or put its instructions above Wing's task, and an agent reads one in a subfolder as well as
 * at the top; an agent that changed them in the copy failed the whole edit, as a change to a hidden file is refused.
 * They stay in the game as they are, neither copied nor taken back. At the top of the copy, `AGENTS.md` and `CLAUDE.md`
 * hold Wing's task.
 */
const AGENT_FILES = new Set([
  // Codex, OpenCode and the other agents that read AGENTS.md; Claude Code reads CLAUDE.md.
  'AGENTS.md',
  'CLAUDE.md',
  // Claude Code.
  '.claude',
  '.mcp.json',
  'CLAUDE.local.md',
  // Codex, and the skills folder it shares with other agents.
  '.codex',
  '.agents',
  'AGENTS.override.md',
  // Gemini CLI, Qwen Code, OpenCode and CodeBuddy, which AI Center also finds.
  '.gemini',
  'GEMINI.md',
  '.qwen',
  'QWEN.md',
  '.opencode',
  'opencode.json',
  'opencode.jsonc',
  '.codebuddy',
  'CODEBUDDY.md',
  'CODEBUDDY.local.md'
]);

/**
 * Whether `name` is one of the agents' files or folders (`AGENT_FILES`), whatever its case: the file systems of macOS
 * and Windows ignore case, so an agent that opens `CLAUDE.md` there reads `claude.md`.
 */
const AGENT_NAMES = new Set([...AGENT_FILES].map(name => name.toLowerCase()));
const isAgentFile = name => AGENT_NAMES.has(name.toLowerCase());

/**
 * What a copy of a game for an agent to change leaves out: at the top of the game, Wing's records, the design folder,
 * the dependencies and the project file, by their names as written; and the agents' own files at any depth, whatever
 * their case (`isAgentFile`).
 */
const EDIT_LEFT_OUT = new Set(['.git', '.wing', 'design', 'node_modules', 'wing.project.json', ...AGENT_FILES]);
const leftOutAtTop = name => EDIT_LEFT_OUT.has(name) || isAgentFile(name);

/** The original slots, assets and table identity of the agent's working copy. */
const EDIT_START_FILE = 'edit-start.json';

/** What the creator calls the fields of the store page an agent writes too. */
const STORE_PAGE_FIELDS = {
  name: '名字',
  version: '版本号',
  summary: '简介',
  description: '详细介绍',
  keywords: '关键词'
};

/** The documents of a game that may change while an agent works in its copy, and are merged after (`edit-merge.mjs`). */
const MERGED_DOCUMENTS = ['tuning.json', 'slots.json', 'tables.json', RELEASE_FILE];

// Authority stays outside the writable candidate. Losing it can refuse a merge, never authorize a deletion.
const editBases = new Map();
const editHash = value => (value === null ? null : crypto.createHash('sha256').update(value).digest('hex'));
function editConflict(file) {
  throw Object.assign(new Error('制作期间工程文件已变化，请保留候选并核对差异：' + file), {
    status: 409,
    code: 'PROJECT_CONFLICT'
  });
}
function editOwner(root) {
  const { dev, ino } = fs.statSync(root, { bigint: true });
  return JSON.stringify([fs.realpathSync.native(root), String(dev), String(ino)]);
}
function editBytes(root, name) {
  let file = fs.realpathSync.native(root);
  for (const part of name.split('/')) {
    file = path.join(file, part);
    const info = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!info) return null;
    if (info.isSymbolicLink() || fs.realpathSync.native(file) !== file) editConflict(name);
  }
  if (!fs.statSync(file).isFile()) editConflict(name);
  return fs.readFileSync(file);
}
function editFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (leftOutAtTop(entry.name)) continue;
    if (entry.isSymbolicLink() || (entry.isFile() && fs.lstatSync(path.join(dir, entry.name)).nlink !== 1))
      editConflict(entry.name);
    if (entry.isDirectory() && (!NOT_OWN_FOLDERS.has(entry.name) || entry.name === 'assets'))
      files.push(...filesUnder(dir, entry.name, isAgentFile));
    else if (entry.isFile()) files.push(entry.name);
  }
  if (fs.existsSync(path.join(dir, JOURNAL_FILE))) files.push(JOURNAL_FILE);
  return [...files, ...filesUnder(dir, UNREAD_DIR)];
}

// A missing file is different from a file containing {}. Fingerprint exactly what was copied, before edits.
function tableIdentity(dir) {
  const file = path.join(dir, 'tables.json');
  if (!fs.lstatSync(file, { throwIfNoEntry: false })) return null;
  projectTables(dir);
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function shouldApplyTables(dir, target, base, merge = () => false) {
  let edited, current;
  try {
    edited = tableIdentity(dir);
    current = tableIdentity(target);
  } catch (error) {
    throw Object.assign(new Error('无法应用配表。' + error.message), { code: 'TABLES_CONFLICT' });
  }
  // A code-only edit leaves the creator's latest numbers alone, including a concurrent deletion.
  if (edited === current || edited === base) return false;
  // An older copy may have no recorded baseline. It cannot establish permission to overwrite a newer table.
  if (edited === null || (current !== base && !(current !== null && merge()))) {
    throw Object.assign(new Error('配表已在其他地方更改或移除，无法安全应用本次修改。请重新载入后再试。'), {
      code: 'TABLES_CONFLICT'
    });
  }
  return true;
}

/**
 * The folders of a copy that are not the game's own code: Wing's records, the engine's declarations Wing writes into
 * `types/`, and `assets/`, whose files come back by their own rule.
 */
const NOT_OWN_FOLDERS = new Set([...EDIT_LEFT_OUT, '.wing', 'types', 'assets', 'node_modules']);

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
  // What the request is about in a few words (`stepTopic`), when it holds more: the guides are looked up by it.
  topic = request,
  // Whether it builds a milestone of the plan.
  step = false,
  memoryBrief = '',
  references = [],
  pinned = [],
  journal = false,
  agent
}) {
  fs.mkdirSync(dir, { recursive: true });
  const base = readProject(source, () => {
    const inputProof = agentInputProof(source);
    for (const entry of fs.readdirSync(source)) {
      if (leftOutAtTop(entry)) continue;
      fs.cpSync(path.join(source, entry), path.join(dir, entry), {
        recursive: true,
        filter: file => {
          if (isAgentFile(path.basename(file))) return false;
          if (fs.lstatSync(file).isSymbolicLink()) editConflict(entry);
          return true;
        }
      });
    }
    // What could not be read goes with the copy too: the journal tells the agent to put it back from there.
    if (fs.existsSync(path.join(source, UNREAD_DIR)))
      fs.cpSync(path.join(source, UNREAD_DIR), path.join(dir, UNREAD_DIR), { recursive: true });
    const files = new Map(editFiles(dir).map(name => [name, editHash(editBytes(dir, name))]));
    files.set(JOURNAL_FILE, editHash(editBytes(source, JOURNAL_FILE)));
    const documents = Object.fromEntries(MERGED_DOCUMENTS.map(name => [name, readJson(path.join(dir, name))]));
    return { files, documents, inputProof, owner: editOwner(source) };
  });
  // The game's journal goes with the copy, and comes back with the change (`applyStudioEdit`).
  if (fs.existsSync(path.join(source, JOURNAL_FILE))) {
    fs.mkdirSync(path.dirname(path.join(dir, JOURNAL_FILE)), { recursive: true });
    fs.copyFileSync(path.join(source, JOURNAL_FILE), path.join(dir, JOURNAL_FILE));
  } else if (journal) ensureJournal(dir);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  const studio = path.join(dir, STUDIO_DIR);
  const engine = projectEngine(source);
  fs.mkdirSync(studio, { recursive: true });
  fs.writeFileSync(
    path.join(dir, STUDIO_EDIT_ENGINE_FILE),
    JSON.stringify({ engine: engine.version ?? 'builtin' }) + '\n'
  );
  writeEngineKnowledge(path.join(studio, 'engine'), {
    mode,
    recipes: recipesFor({ brief: [brief, topic].join('\n'), mode, kinds: [genre] }),
    engineDir: engine.dir
  });
  writeStudioAnimations(studio, mode, { dir: source, id: projectId }, slots);
  fs.writeFileSync(path.join(studio, 'engine', 'ui-patterns.md'), UI_PATTERNS);
  fs.writeFileSync(path.join(studio, 'genes.md'), geneCatalogMarkdown());
  const copied = copyReferences(dir, references);
  // What the creator settled the game with goes along to be looked at, and does not come back (`EDIT_LEFT_OUT`).
  const page = readBrief(source);
  writeDesignFiles(dir, [
    ...designPictures(source).map(picture => ({ name: path.basename(picture.file), file: picture.path })),
    ...(page ? [{ name: BRIEF_FILE, text: `${page}\n` }] : [])
  ]);

  // A slot whose address is a file of the game is named by that file; one shown from elsewhere keeps its address.
  const own = `/games-live/${projectId}/`;
  const listed = (Array.isArray(slots) ? slots : []).map(({ exported, ...slot }) => {
    const url = typeof slot.url === 'string' ? slot.url : '';
    const inFolder = url.startsWith(own) ? url.slice(own.length).split(/[?#]/)[0] : '';
    // An export is named by its file alone: with that taken away the slot shows its model in code. A model the creator
    // put in its place since keeps its address, and was made from no module.
    if (exported?.file === inFolder) return { ...slot, url: undefined };
    if (exported) delete slot.source;
    const { file: _file, ...rest } = slot;
    if (inFolder && PICTURE_FILE.test(inFolder) && fs.existsSync(path.join(dir, inFolder))) {
      const original = assetFile(dir, slot);
      if (original && displayTextureName(path.posix.basename(inFolder))) {
        const existing = studioTexture(dir, original, slot.cutout ? cutoutPixels : null, true);
        if (existing !== original && path.relative(dir, existing).split(path.sep).join('/') === inFolder)
          return { ...rest, file: slot.file };
      }
      return { ...rest, file: inFolder };
    }
    return url ? rest : slot;
  });
  const shown = { title, subtitle, controls, genre, slots: listed };
  fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify(shown, null, 2) + '\n');
  // What the copy held when the agent began, for `applyStudioEdit` to tell what it removed and whether it declared.
  fs.writeFileSync(
    path.join(studio, EDIT_START_FILE),
    JSON.stringify({ game: shown, assets: filesUnder(dir, 'assets'), tables: tableIdentity(dir) }, null, 2)
  );
  base.tables = tableIdentity(dir);
  base.declared = JSON.stringify(shown);
  if (editBases.size >= 64) editBases.delete(editBases.keys().next().value);
  editBases.set(editOwner(dir), base);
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
  fs.writeFileSync(path.join(studio, 'art.json'), JSON.stringify({ used: [], cut }, null, 2));
  const settled = await settleStudioArt(dir, { previewId });
  base.pictures = new Map(settled.map(slot => [slot.id, urlInGame(slot.url, previewId, projectId)]));

  // A 3D game holds Wing's kit; one whose agent made the kit its own is given Wing's newer kit beside it.
  writeModelKit(dir, { mode });
  const kit = newerKitSection(offerNewerKit(dir, { mode }));
  const task =
    studioEditTask({
      title,
      mode,
      width,
      height,
      brief,
      request,
      topic,
      step,
      memoryBrief,
      references: copied,
      pictures: designPictures(dir),
      page,
      pinned,
      journal,
      agent
    }) + (kit ? `\n\n${kit}\n` : '');
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), task);
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), task);
  ensureTsToolingFiles(dir);
  return {
    task,
    guidance: studioGuidance({ mode, brief, request: topic, genre, engineDir: engine.dir }),
    references: copied.map(file => path.join(dir, file))
  };
}

/**
 * The files under `sub` of `dir`, as paths from `dir` with forward slashes. A file whose name `leftOut` accepts, or one
 * lying in a folder whose name it accepts, is passed over before it is checked for a link.
 */
function filesUnder(dir, sub, leftOut = null) {
  const root = path.join(dir, sub);
  if (!fs.existsSync(root)) return [];
  const parts = entry => path.relative(dir, path.join(entry.parentPath ?? entry.path, entry.name)).split(path.sep);
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => {
      if (leftOut && parts(entry).some(part => leftOut(part))) return false;
      if (entry.isSymbolicLink()) editConflict(entry.name);
      return entry.isFile();
    })
    .map(entry => parts(entry).join('/'))
    .sort();
}

/** The address of a file of a copy, which is played as `previewId`, once it is in the game `projectId`. */
function urlInGame(url, previewId, projectId) {
  const from = `/games-live/${previewId}/`;
  return typeof url === 'string' && url.startsWith(from) ? `/games-live/${projectId}/${url.slice(from.length)}` : url;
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
 * Brings what an agent changed in its copy `dir` back to the game in `target`: the modules under `src/`, the rule
 * tests under `tests/` and the files of the game's other folders, as `tools/` and `checks/` (added, changed and
 * removed), the files of `assets/` (added and changed, and removed when the
 * copy began with them), `tuning.json`, `tables.json`, `plan.json`, `design.md` and the slots of `wing.game.json` when
 * the agent changed them. Returns each
 * changed file as the workbench lists it, the copy's slots with their addresses moved from `previewId` to
 * `projectId`, and `yours`: what the creator changed meanwhile and the agent too, which is as the creator has it.
 */
export function applyStudioEdit({ dir, target, previewId, projectId, finalizeSlots, agentIntent, verify }) {
  const changed = [];
  const yours = new Set();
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
  const base = editBases.get(editOwner(dir));
  if (base ? base.owner !== editOwner(target) : fs.existsSync(path.join(target, 'wing.project.json')))
    editConflict('wing.project.json');
  // The documents merged with what the game holds now, by what that is: it is what they replace.
  const met = new Map();
  const begun = name => met.get(name) ?? base?.files.get(name) ?? null;
  /** `edited` with what changed in the game's own `name` since the copy began (`merge` of three sides), or `edited`. */
  const meet = (name, edited, merge) => {
    const held = base?.documents[name];
    const before = editBytes(target, name);
    if (!held || !edited || !before || editHash(before) === begun(name)) return edited;
    let now;
    try {
      now = JSON.parse(before.toString('utf8').replace(/^\uFEFF/, ''));
    } catch {
      return edited;
    }
    const merged = merge(held, now, edited);
    if (merged) met.set(name, editHash(before));
    return merged || edited;
  };
  const told = label => label && yours.add(String(label));
  const changes = Object.create(null);
  const take = (name, remove = false) => {
    const from = path.join(dir, name);
    const to = path.join(target, name);
    const before = editBytes(target, name);
    const after = remove ? null : editBytes(dir, name);
    if (!remove && !after) editConflict(name);
    if (editHash(after) === editHash(before)) return;
    if (name !== 'tables.json') {
      const hash = begun(name);
      if (!base && name !== RELEASE_FILE) return;
      if (editHash(after) === hash) return;
      if (base && editHash(before) !== hash) editConflict(name);
    }
    changes[name] = { before, after };
    if (name.startsWith('.wing/')) return;
    if (remove) {
      changed.push({
        file: name,
        addedLines: 0,
        removedLines: TEXT_FILE.test(name) ? lines(to).length : 0,
        deltaSummary: '已删除'
      });
      return;
    }
    const existed = before !== null;
    const text = TEXT_FILE.test(name);
    const delta = text ? lineDelta(existed ? lines(to) : [], lines(from)) : null;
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
  // Resolve the table edit before touching any other file. A conflict must not leave half the project updated.
  const start = readJson(path.join(dir, STUDIO_DIR, EDIT_START_FILE));
  const tables = readJson(path.join(dir, 'tables.json'));
  const joined = () => {
    const merged = meet('tables.json', tables, (held, now, edited) => mergeTables(held, now, edited, told));
    if (!met.has('tables.json')) return false;
    fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify(merged, null, 2) + '\n');
    projectTables(dir);
    return true;
  };
  if (shouldApplyTables(dir, target, start && base ? base.tables : undefined, joined)) take('tables.json');
  // The modules, the rule tests and every other folder of the game's own, as the scripts a template keeps under
  // `tools/` and `checks/`, come back as the copy holds them, a file removed there removed here. A template's agent had
  // repaired the browser checks of its `checks/` folder in the copy, and the game kept the broken ones.
  const candidate = new Set(editFiles(dir).filter(name => name.includes('/') && name !== JOURNAL_FILE));
  for (const name of candidate) if (name.startsWith('src/')) take(name);
  for (const name of candidate) if (!name.startsWith('src/')) take(name);
  for (const name of base?.files.keys() ?? []) {
    if (name.includes('/') && name !== JOURNAL_FILE && !candidate.has(name)) take(name, true);
  }
  const sliders = readJson(path.join(dir, 'tuning.json'));
  const tuned = meet('tuning.json', sliders, (held, now, edited) => mergeTuning(held, now, edited, told));
  if (tuned !== sliders) fs.writeFileSync(path.join(dir, 'tuning.json'), JSON.stringify(tuned, null, 2) + '\n');
  for (const name of ['tuning.json', 'plan.json', 'design.md']) {
    if (fs.existsSync(path.join(dir, name))) take(name);
  }
  // The slots the agent declared, changed or dropped come back to the game's own `wing.game.json`, which its code and
  // tests read; the game's other fields stay as they are, and a slot keeps no address of the copy.
  const declared = readJson(path.join(dir, 'wing.game.json'));
  if (base && Array.isArray(declared?.slots) && JSON.stringify(declared) !== base.declared) {
    const own = readJson(path.join(target, 'wing.game.json')) || {};
    const { slots: _shown, ...fields } = declared;
    const slots = declared.slots.map(slot => {
      if (!slot || typeof slot !== 'object') return slot;
      const { url: _url, lastProvider: _provider, previewUrl: _preview, ...kept } = slot;
      return kept;
    });
    fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ ...fields, ...own, slots }, null, 2) + '\n');
    take('wing.game.json');
  }
  // The store page comes back as the agent wrote it; the ids and the link only the creator gives stay as they were.
  if (fs.existsSync(path.join(dir, RELEASE_FILE))) {
    const kept = path.join(target, RELEASE_FILE);
    const merged = mergeAgentRelease(
      fs.readFileSync(path.join(dir, RELEASE_FILE), 'utf8'),
      fs.existsSync(kept) ? fs.readFileSync(kept, 'utf8') : null
    );
    const page = readJsonText(merged);
    const joinedPage = meet(RELEASE_FILE, page, (held, now, edited) =>
      mergeSince(held, now, edited, { both: ([field]) => told(`商店页的${STORE_PAGE_FIELDS[field] || '内容'}`) })
    );
    fs.writeFileSync(
      path.join(dir, RELEASE_FILE),
      joinedPage === page ? merged : JSON.stringify(joinedPage, null, 2) + '\n'
    );
    take(RELEASE_FILE);
  }
  if (fs.existsSync(path.join(dir, JOURNAL_FILE))) take(JOURNAL_FILE);
  // What could not be read of a file goes once the agent has written that file: not every agent can remove one, and the
  // next would have put the old rows back over what was added since.
  for (const name of filesUnder(dir, UNREAD_DIR)) if (changes[path.posix.basename(name)]) take(name, true);
  let slots = [];
  try {
    slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots || [];
  } catch {}
  const prepared = {
    changed,
    yours: [],
    slots: slots.map(slot => (slot.url ? { ...slot, url: urlInGame(slot.url, previewId, projectId) } : slot))
  };
  if (finalizeSlots) {
    prepared.slots = meet('slots.json', { slots: finalizeSlots(prepared.slots) }, (held, now, edited) => ({
      slots: mergeSlots(held.slots ?? [], now.slots ?? [], edited.slots, told, base.pictures)
    })).slots;
    const before = editBytes(target, 'slots.json');
    if (editHash(before) !== begun('slots.json')) editConflict('slots.json');
    changes['slots.json'] = { before, after: Buffer.from(JSON.stringify({ slots: prepared.slots }, null, 2) + '\n') };
  }
  if (Object.keys(changes).length) {
    commitAgentEdit(target, { changes, kind: 'studio', agentIntent, inputProof: base?.inputProof ?? null, verify });
    for (const [name, change] of Object.entries(changes)) {
      base?.files.set(name, editHash(change.after));
      if (base && name !== 'tables.json' && MERGED_DOCUMENTS.includes(name))
        base.documents[name] = readJsonText(change.after?.toString('utf8'));
    }
  }
  // Only refresh derived store pictures after the file group commits.
  keepShots(dir, target);
  // What an agent left in the game's `.wing/` before, and more pictures or snapshots than the game keeps, go.
  cleanWingFolder(target);

  prepared.yours = [...yours];
  return prepared;
}

/** A JSON file as an agent wrote it, with or without a byte order mark; undefined when it is missing or not JSON. */
function readJson(file) {
  try {
    return readJsonText(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

/** What `readJson` reads of a file, of its text. */
function readJsonText(text) {
  try {
    return JSON.parse(String(text ?? '').replace(/^\uFEFF/, ''));
  } catch {
    return undefined;
  }
}

/** The text files of a game that an agent writes, as paths from its folder. */
function writtenTextFiles(dir) {
  const top = fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter(name => /\.(?:json|ts|mts|mjs)$/i.test(name))
        .filter(name => fs.statSync(path.join(dir, name)).isFile())
    : [];
  return [
    ...top,
    ...filesUnder(dir, 'src').filter(name => /\.(?:[cm]?[jt]s|json)$/i.test(name)),
    ...filesUnder(dir, 'assets').filter(name => /\.(?:json|svg|atlas)$/i.test(name))
  ];
}

/**
 * Takes the byte order mark off the text files an agent wrote. PowerShell on Windows writes one, and `JSON.parse` and
 * Wing's own readers refuse it: a plan that starts with one is not read at all. The file keeps the time the agent wrote
 * it at, by which a model exported from it since is known as current (`exportRecord`).
 */
export function stripByteOrderMarks(dir) {
  for (const name of writtenTextFiles(dir)) {
    const file = path.join(dir, name);
    const bytes = fs.readFileSync(file);
    if (bytes[0] !== 0xef || bytes[1] !== 0xbb || bytes[2] !== 0xbf) continue;
    const { atime, mtime } = fs.statSync(file);
    fs.writeFileSync(file, bytes.subarray(3));
    fs.utimesSync(file, atime, mtime);
  }
}

/** The text files of `dir` an agent may write, each with a hash of its bytes. */
function textHashes(dir) {
  return new Map(
    writtenTextFiles(dir).map(name => [
      name,
      crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(dir, name)))
        .digest('hex')
    ])
  );
}

/**
 * Records a turn of an agent in `record`, when `WING_STUDIO_RECORD` names a folder, for Wing's replay tests: the
 * text files it wrote or changed under `turn-<n>/`, as the repository keeps text (no byte order mark, LF line ends,
 * one final newline), and in `turn-<n>.json` what it was asked (the first line), its answer, the files it removed,
 * those it wrote with a byte order mark or CRLF line ends, and the pictures it drew, by name and size only.
 */
function recordTurn(record, index, dir, before, prompt, answer) {
  const after = textHashes(dir);
  const written = [...after].filter(([name, hash]) => before.get(name) !== hash).map(([name]) => name);
  const bom = [];
  const crlf = [];
  for (const name of written) {
    let bytes = fs.readFileSync(path.join(dir, name));
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      bom.push(name);
      bytes = bytes.subarray(3);
    }
    let text = bytes.toString('utf8');
    if (text.includes('\r\n')) crlf.push(name);
    text = text.replace(/\r\n?/g, '\n').replace(/\n*$/, '\n');
    const file = path.join(record, `turn-${index}`, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  const pictures = filesUnder(dir, 'assets')
    .filter(name => /\.(?:png|jpe?g|webp)$/i.test(name))
    .map(name => ({ name, bytes: fs.statSync(path.join(dir, name)).size }));
  fs.writeFileSync(
    path.join(record, `turn-${index}.json`),
    JSON.stringify(
      {
        asked:
          String(prompt)
            .split('\n')
            .find(line => line.trim()) || '',
        ok: Boolean(answer.ok),
        answer: answer.ok ? answer.text : answer.error,
        written,
        removed: [...before.keys()].filter(name => !after.has(name)),
        bom,
        crlf,
        pictures
      },
      null,
      2
    ) + '\n'
  );
}

/**
 * The file an agent named for a slot, as a path inside `assets/`: a picture, or a .glb for a 3D slot. Null for any
 * other.
 */
function assetFile(dir, slot) {
  const named = slot.file;
  if (typeof named !== 'string' || !named) return null;
  const relative = named.replace(/\\/g, '/').replace(/^\.\//, '');
  const file = path.resolve(dir, relative.startsWith('assets/') ? relative : 'assets/' + relative);
  const kind = PICTURE_FILE.test(file) || (isModelSlot(slot) && GLB_FILE.test(file));
  return kind && file.startsWith(path.resolve(dir, 'assets') + path.sep) ? file : null;
}

/** The .glb a 3D slot shows by its `file`, as a path from the game's folder; null where it shows none or a `glbUrl`. */
function slotModelFile(dir, slot) {
  const file = slot.glbUrl ? null : assetFile(dir, slot);
  return file && GLB_FILE.test(file) ? path.relative(dir, file).split(path.sep).join('/') : null;
}

/** The module a model was exported from, as its digest and when it last changed; null when the game has no such module. */
function exportSource(dir, named) {
  const file = typeof named === 'string' ? publicModule(dir, named.replace(/^\.\//, '')) : null;
  if (!file) return null;
  return { digest: editHash(fs.readFileSync(file)), changedAt: fs.statSync(file).mtimeMs };
}

/** What `slots.json` holds of the .glb exported for the slot `id` (`exportRecord`): of `file` alone, when it is given. */
function keptExport(dir, id, file) {
  const slots = readJson(path.join(dir, 'slots.json'))?.slots;
  const exported = Array.isArray(slots) ? slots.find(slot => slot?.id === id)?.exported : null;
  return exported && (!file || exported.file === file) ? exported : null;
}

/**
 * What `slots.json` keeps of a model the agent exported (`exported`): the file, and the digest its `source` had when
 * it was exported, by which a file that fell behind its module is known. A file written after its module's last change
 * is an export of the module as it is; otherwise the digest known before stands. Only the module the slot names counts,
 * not those it imports.
 */
function exportRecord(dir, slot, file) {
  const source = exportSource(dir, slot.source);
  if (!source) return { file };
  const current = fs.statSync(path.join(dir, file)).mtimeMs >= source.changedAt;
  return { file, source: current ? source.digest : (keptExport(dir, slot.id, file)?.source ?? '') };
}

/**
 * What the agent made, read from its folder, or `problem`, what is missing: an entry that is still the starting one
 * or does not start the game, or a `wing.game.json` without a title.
 */
export function readStudioResult(dir, { starter = '' } = {}) {
  const mainFile = path.join(dir, 'src', 'main.ts');
  const main = fs.existsSync(mainFile) ? fs.readFileSync(mainFile, 'utf8') : '';
  const code = main ? bundleModularTsProject(dir) : '';
  // `starter` is the game Wing started the folder with, as it bundles it.
  if (!main || (starter && (code === starter || main === starter))) {
    return { problem: 'The game is still the starting entry Wing wrote: it is not written yet.' };
  }
  if (!/\bwingPlay(?:3d)?\s*\(/.test(code)) return { problem: 'The game never calls wingPlay or wingPlay3d.' };
  const meta = readJson(path.join(dir, 'wing.game.json'));
  if (!meta || typeof meta !== 'object' || !String(meta.title || '').trim()) {
    return { problem: 'wing.game.json is missing, or it has no title.' };
  }
  const tuning = readJson(path.join(dir, 'tuning.json'));
  // Taken for a game without sliders, one written with a comma too many had lost them all.
  if (!tuning && fs.existsSync(path.join(dir, 'tuning.json')))
    return { problem: 'tuning.json cannot be read as JSON.' };
  let tables;
  try {
    tables = projectTables(dir);
  } catch (error) {
    return { problem: error.message };
  }
  const slots = (Array.isArray(meta.slots) ? meta.slots : [])
    .filter(slot => slot && typeof slot === 'object' && typeof slot.id === 'string' && slot.id.trim())
    .map(slot => {
      const file = assetFile(dir, slot);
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
      genre: typeof meta.genre === 'string' ? genreId(meta.genre) : '',
      genes: readGeneChoice(meta.genes),
      tuning: tuning && Array.isArray(tuning.parameters) ? tuning : { schemaVersion: 1, parameters: [], presets: [] },
      tables,
      slots,
      code,
      mode: code.includes('wingPlay3d') ? '3d' : '2d'
    }
  };
}

/** Makes a flat magenta background transparent, softening the edge and taking the magenta out of it. */
export function cutoutMagenta(file) {
  fs.writeFileSync(file, cutoutPixels(fs.readFileSync(file)));
}

function cutoutPixels(bytes) {
  const { width, height, data: rgba } = decodePng(bytes);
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
  return encodeRgbaToPng(width, height, rgba);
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
 * in the order it drew them; a slot marked `cutout` loses its magenta once; an SVG keeps only its shapes; a 3D slot
 * shows the .glb it names. Then writes `slots.json`, the files as the stage at `/games-live/<previewId>/` loads them.
 * Returns the slots.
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
    const model = slotModelFile(dir, slot);
    if (model) {
      // A file that cannot be shown leaves the slot its model in code, and `slotProblems` tells the agent why.
      slots.push(
        modelFileTrouble(dir, model)
          ? { ...slot, file: undefined, url: keptUrl(dir, slot.url, previewId) }
          : { ...slot, url: `/games-live/${previewId}/${model}`, exported: exportRecord(dir, slot, model) }
      );
      continue;
    }
    const file = assetFile(dir, slot);
    if (file && !fs.existsSync(file) && /\.(?:png|jpe?g|webp)$/i.test(file) && unused.length) {
      const picture = unused.shift();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.copyFileSync(picture, file);
      ledger.used.push(picture);
    }
    if (file && PICTURE_FILE.test(file) && fs.existsSync(file)) {
      const display = /\.png$/i.test(file) ? studioTexture(dir, file, slot.cutout ? cutoutPixels : null) : file;
      const name = path.relative(dir, display).split(path.sep).join('/');
      if (/\.svg$/i.test(file)) {
        const svg = cleanSvg(fs.readFileSync(file, 'utf8'));
        if (svg) fs.writeFileSync(file, svg);
      } else if (slot.cutout && display === file && /\.png$/i.test(file) && !hasPngManifest(fs.readFileSync(file))) {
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
      const url = keptUrl(dir, slot.url, previewId);
      // Under a model the creator put in the slot, the file its agent exported stays the slot's default.
      const exported = isModelSlot(slot) && (slot.glbUrl || url) ? keptExport(dir, slot.id) : null;
      slots.push({ ...slot, url, ...(exported && { exported }) });
    }
  }
  fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots }, null, 2) + '\n');
  return slots;
}

/** What the agent is told of a 3D slot whose file was exported before its `source` changed; empty for any other slot. */
function staleExport(dir, slot) {
  const file = slotModelFile(dir, slot);
  const source = file && exportSource(dir, slot.source);
  if (!source || (keptExport(dir, slot.id, file)?.source ?? source.digest) === source.digest) return '';
  return (
    `\`${slot.source}\` has changed since \`${file}\` was exported from it, and the slot \`${slot.id}\` shows ` +
    'the model as it was: export it again.'
  );
}

/** Every slot's `staleExport`. */
function staleExports(dir) {
  const slots = readJson(path.join(dir, 'wing.game.json'))?.slots;
  return (Array.isArray(slots) ? slots : [])
    .filter(slot => slot && typeof slot.id === 'string')
    .map(slot => staleExport(dir, slot))
    .filter(Boolean);
}

/**
 * What is wrong with the `role`, the `budget` and the file of a 3D slot, as sentences for the agent: a role or a
 * budget the model check would pass over, a file the stage cannot show, and one exported before its `source` changed.
 */
function modelSlotProblems(dir, slot) {
  const problems = [];
  const named = `The model slot \`${slot.id}\``;
  if (slot.role !== undefined && !Object.hasOwn(MODEL_ROLE_BUDGETS, slot.role)) {
    problems.push(`${named} has a \`role\` that is none of ${Object.keys(MODEL_ROLE_BUDGETS).join(', ')}.`);
  }
  if (slot.budget !== undefined && !(Number.isFinite(slot.budget) && slot.budget > 0)) {
    problems.push(`${named} has a \`budget\` that is no number of triangles.`);
  }
  // A model chosen for the slot (`glbUrl`) is not the agent's to export.
  if (!slot.file || slot.glbUrl) return problems;
  const file = slotModelFile(dir, slot);
  const trouble = file ? modelFileTrouble(dir, file) : assetFile(dir, slot) ? '' : 'which is no .glb in `assets/`';
  if (trouble) {
    problems.push(
      `${named} names the file \`${slot.file}\`, ${trouble}. Export it again, or take \`file\` away for the slot ` +
        'to show its model in code.'
    );
  } else if (file && slot.source) {
    if (!exportSource(dir, slot.source))
      problems.push(`${named} names the source \`${slot.source}\`, which is no module of the game.`);
    const stale = staleExport(dir, slot);
    if (stale) problems.push(stale);
  }
  return problems;
}

/**
 * What does not match between a game's art slots and its code, as sentences for the agent: a `wing.slot2d` or
 * `wing.slot3d` call given its slot's name in a variable, which Wing cannot read; a slot call that joins a thing's
 * name to its kind's with nothing between (`'tree' + i`); a slot the code shows that `wing.game.json` does not
 * declare, so that nothing can be made for it, a name in quotes always being a slot of its own; and a model slot
 * with no description for a 3D generation service to make it from, or with what `modelSlotProblems` names. Empty when
 * they match.
 */
export function slotProblems(dir) {
  const game = readJson(path.join(dir, 'wing.game.json'));
  const declared = Array.isArray(game?.slots) ? game.slots.filter(slot => slot && typeof slot.id === 'string') : [];
  const problems = [];
  const named = new Set();
  // A name given in a variable that a row of the tables holds is read there, as the template standard keeps names in
  // tables: a declared voice the tables name answers `wing.say(line.voice)`, a picture or model the others.
  const tabled = tableWords(readJson(path.join(dir, 'tables.json')));
  const voice = slot => slot.kind === 'audio_voice' || /^voice-/.test(slot.id);
  const readFromTables = call => declared.some(slot => tabled.has(slot.id) && voice(slot) === (call.call === 'say'));
  for (const file of filesUnder(dir, 'src').filter(name => /\.(?:ts|mts|js|mjs)$/.test(name))) {
    // Wing's own kit shows no slot: the call in one of its comments was told to the agent of every 3D game as a fault.
    if (file === MODEL_KIT_FILE) continue;
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    // The style picture is a sheet to draw from, with its palette and figures: a caravan game showed it as the backdrop
    // of its menus, and its players saw the swatches.
    const showsStyle =
      slotCalls(text).some(call => !call.unread && call.id === 'style') ||
      text
        .split('\n')
        .some(
          line => !/^\s*(?:\/\/|\*)/.test(line) && /['"`](?:\.\/)?assets\/style\.(?:png|jpe?g|webp|svg)['"`]/.test(line)
        );
    if (showsStyle) {
      problems.push(
        `\`${file}\` shows the style picture, assets/style.png, which is a sheet for drawing the other pictures and no ` +
          'picture of the game: its players see its swatches and figures. Draw the picture that screen needs, as a ' +
          'slot of its own in that style.'
      );
    }
    for (const call of slotCalls(text)) {
      if (call.id === 'style') continue;
      const where = '`' + text.slice(call.at + 1, call.at + 41).split('\n')[0] + '…` in `' + file + '`';
      if (call.unread) {
        if (!call.joined && readFromTables(call)) continue;
        if (call.joined) {
          const kind = call.joined.replace(/\W+$/, '') || 'army';
          problems.push(
            `${where} joins a name straight to \`${call.joined}\`, with no \`-\` between, so Wing cannot tell its ` +
              `slots from others. Write \`wing.${call.call}('${kind}-' + …)\` and declare the slot \`${kind}\`.`
          );
        } else if (call.call === 'say') {
          problems.push(
            `${where} says a line whose slot's name is in a variable, so Wing cannot tell which line it is. Write the ` +
              "name in the call, as `wing.say('voice-mei-pong')` or `wing.say('voice-' + who + '-pong')`."
          );
        } else if (call.call !== 'asset') {
          problems.push(
            `${where} takes its slot's name from a variable, so Wing cannot tell which slot it shows. Write the name ` +
              `in the call, as \`wing.${call.call}('army-' + unit.id, …)\`, and declare the slot \`army\`.`
          );
        }
        continue;
      }
      // A name in quotes is a slot of its own. A thing of a kind shows its kind's slot, or one of its own instead.
      if (named.has(call.id) || declared.some(slot => slotReached(slot.id, call))) continue;
      named.add(call.id);
      problems.push(
        call.call === 'say'
          ? `${where} says the line \`${call.id}\`, which wing.game.json does not declare: declare it as an ` +
              '`audio_voice` slot with its words as `line` and how the voice sounds as `prompt`.'
          : `${where} shows the slot \`${call.id}\`, which wing.game.json does not declare: declare it, with a label ` +
              'and a prompt that describes it fully.'
      );
    }
  }
  for (const slot of declared) {
    if ((slot.kind === 'audio_voice' || /^voice-/.test(slot.id)) && !String(slot.line ?? '').trim()) {
      problems.push(
        `The voice slot \`${slot.id}\` has no \`line\`: write the words the character says there, in the game's ` +
          'language, for a voice service to speak.'
      );
    }
    const prompt = String(slot.prompt ?? slot.description ?? '').trim();
    if (!isModelSlot(slot)) continue;
    if (!prompt || prompt === slot.id || prompt === String(slot.label ?? '').trim()) {
      problems.push(
        `The model slot \`${slot.id}\` has no description: write its prompt as what a 3D generation service makes ` +
          'it from, its shape, materials and colours, in the style of assets/style.png.'
      );
    }
    problems.push(...modelSlotProblems(dir, slot));
  }
  return problems;
}

/** What the agent is asked when the art slots do not match the code. */
function slotRepairPrompt(problems) {
  return [
    "Wing could not match the game's art slots to its code (see Art in AGENTS.md):",
    ...problems.slice(0, 12).map(problem => '- ' + problem),
    'Fix the code and wing.game.json, keep the game working, and reply with one line in Chinese.'
  ].join('\n');
}

/**
 * How long the milestones still to build this run may take, at the pace of the `done` built in `spent` milliseconds,
 * as the creator reads it after a step's title; empty before the first is built, or for the last.
 */
export function remainingTime(spent, done, total) {
  if (done < 1 || done >= total) return '';
  const minutes = Math.max(1, Math.round(((spent / done) * (total - done)) / 60000));
  return `（按前 ${done} 步的速度，剩下的 ${total - done} 步约需 ${minutes} 分钟）`;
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
  visit('tests');
  for (const file of ['wing.game.json', 'tuning.json', 'tables.json', 'design.md', RELEASE_FILE]) {
    if (fs.existsSync(path.join(dir, file))) hash.update(file).update(fs.readFileSync(path.join(dir, file)));
  }
  return hash.digest('hex');
}

/** What a turn may change: the work (`workFingerprint`) and the plan, which the plan's own turns write. */
function turnFingerprint(dir) {
  const plan = path.join(dir, 'plan.json');
  return `${workFingerprint(dir)}:${fs.existsSync(plan) ? crypto.createHash('sha256').update(fs.readFileSync(plan)).digest('hex') : ''}`;
}

/**
 * A turn's answer as the studio takes it, once Wing knows whether the turn changed the game (`changed`). An answer
 * that changed nothing and says the agent could not open or start its folder, or the like, failed for the environment
 * (`environment`); one asked to change the game (`quiet` false: a milestone, a build, a fix) that changed nothing failed
 * with `NO_CHANGE`. Codex had answered every turn after its sandbox broke that it could not open the project, and each
 * milestone counted as built. `mode` is the Codex sandbox mode, for what the creator is told to do.
 */
export function judgeTurn(answer, { changed, quiet = false, mode = 'auto' }) {
  if (!answer?.ok || changed) return answer;
  const said = answerLine(answer.text);
  const cause = environmentCause(answer.text);
  if (cause && cause !== 'stall' && ENVIRONMENT_CAUSES.has(cause)) {
    return {
      ...answer,
      ok: false,
      unchanged: true,
      environment: cause,
      error: environmentMessage(cause, { said, mode })
    };
  }
  if (quiet) return answer;
  return { ...answer, ok: false, unchanged: true, error: `${NO_CHANGE}${said ? `（它的回复：“${said}”）` : ''}` };
}

/** Whether a milestone's builder says that an earlier milestone had brought all of it (`stepBlocks`). */
const alreadyBuilt = text => /^[\s*_>#-]*前面已经做好/.test(String(text ?? ''));

/**
 * Removes what only the agent needed: the task files, the studio folder, whose last playtest's pictures the game
 * keeps as its screenshots for a store, and the agent's scratch work and leftovers in `.wing/` (`cleanWingFolder`).
 */
export function finishStudioWorkspace(dir) {
  keepShots(dir, dir);
  for (const file of ['AGENTS.md', 'CLAUDE.md']) fs.rmSync(path.join(dir, file), { force: true });
  fs.rmSync(path.join(dir, STUDIO_DIR), { recursive: true, force: true });
  cleanWingFolder(dir);
}

/** The game's style picture, `assets/style.png` (or `.jpg`, `.webp`), which every picture follows; null without one. */
export function stylePicture(dir) {
  return (
    ['style.png', 'style.jpg', 'style.jpeg', 'style.webp']
      .map(name => path.join(dir, 'assets', name))
      .find(file => fs.existsSync(file)) || null
  );
}

/**
 * A playtest's pictures as the creator sees them while the agent works: each small, with what it shows, and the
 * systems the playtest saw at work while the game played itself.
 */
function shownShots(seen) {
  return (seen.shots || [])
    .map(shot => ({ label: shot.label, picture: thumbnailOf(shot.file) }))
    .filter(shot => shot.picture)
    .concat(
      (seen.systems || []).length
        ? [
            {
              label: seen.systems
                .map(system => `${system.later ? '⏳' : system.ok ? '✅' : '❌'} ${system.name}`)
                .join(' '),
              picture: null
            }
          ]
        : []
    );
}

/**
 * Whether what a playtest found lies in the models and the looks alone. Reshaping a hero is a builder's work, and a fix
 * has neither the effort nor the time for it; a script error or a system at rest is a fix, whatever else was found.
 */
function looksAlone(seen) {
  const played = seen.autoplay ?? {};
  if ([seen, played].some(part => part.bootError || part.errors?.length)) return false;
  if (seen.systems?.some(system => !system.ok && !system.later)) return false;
  const { models } = played;
  return Boolean(
    models?.models?.some(model => shapeFaults(model.problems)) ||
      models?.sheets?.models.some(sheetFaults) ||
      models?.style?.off?.length
  );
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
 * `through` milestones (at least one), the rest left for the creator to ask for, one at a time, as edits. The request
 * of each is written as its turn comes, from the plan as the milestone before left it: a builder may put right the
 * cards of the milestones to come, and Wing holds the rest of the plan (`holdPlan`). What each was asked and answered
 * is kept with the game (`writeStepRecord`), and `steps` returns those records.
 *
 * Resolves with `{ ok: true, spec, engineProblems, engineChecked, rounds, playtests, answers }`, where `answers` are
 * the agent's one-line answers that came with a change and each playtest says whether the agent changed the game
 * after it (`fixed`); a last one Wing ran to check that change, shown to no agent, is `checkOnly`. A planned game adds
 * `plan` and `milestones`, each with its title, whether its turn finished (`done`) and what the agent said of it. An
 * edit that left every file as it was resolves with `unchanged: true` and is not played. With `{ ok: false, error, signedOut }` when the agent failed or left the game unwritten.
 *
 * With `freshSessions`, Codex and Claude Code work in sessions that each hold one part of the work, and hand it on
 * through the game's journal (`JOURNAL_FILE`), to which Wing adds a line after every turn: the plan's session, then
 * one for each milestone and the checks Wing runs after it, one for each check after the milestones and its own
 * repairs, the last milestone's again for the playtests, and one for each polish after the review. A session that
 * grew over a whole build had reached 600 MB of log, and its agent crashed. A milestone whose agent crashed is tried
 * once more in a new session; one that still fails is left for later, and the next is built. Without it, one session
 * runs from the plan to the last polish, as before.
 *
 * Unattended for hours, the studio does not take a turn that changed nothing for work done (`judgeTurn`): a milestone,
 * a build or a fix that changed no file fails with `NO_CHANGE`. A turn that failed for the environment (Codex's
 * sandbox, the sign-in, the quota, the network, the disk, a stall) is tried once more, unless `checkEnvironment()`
 * (a check that calls no model) finds the environment broken; a second failure in a row pauses the build until the
 * creator resumes it (`pauseBuild`), and the turn is tried again once the check passes. The build's first turn is
 * not retried: another agent may write the game instead. A session whose log passed `STUDIO_SESSION_MAX_BYTES` is
 * left for a new one, handed on through the journal, with or without fresh sessions. Every playtest, engine check and
 * test run has a deadline (`deadlines`), and the pictures an agent is shown are made small (`pictureForAgent`).
 */
export async function runStudio({
  dir,
  task,
  guidance = {},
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
  through = Infinity,
  built = null,
  completing = false,
  // The title of the milestone an edit builds, '' for any other edit. Its turn has to change the game, and of the plan
  // it may change only the cards of the milestones to come.
  building = '',
  // Who writes, as the creator is told, for the record of each milestone.
  writer = '',
  // Called before each milestone of a new game: a picture still being drawn when the build began may have come.
  beforeMilestone = null,
  // Runs the game's rule tests (`runGameTests`); null runs none. A new game, or an edit that builds a milestone, is
  // asked to write them when it has none (`writeTests`); another edit only keeps those it has passing.
  runTests = null,
  writeTests = !edit || Boolean(building),
  // A reviewer that did not build the game (`review(prompt, { images })`, a fresh session that only reads); null runs
  // no review.
  review = null,
  // What the heroes of a 3D game are looked at and improved with before the playtests (`polishHeroes`); null leaves
  // them as they were built.
  heroBench = null,
  // Whether the reviewer also reads the documents, data and tests against the code once the game is whole, and the
  // builder fixes what it lists (`studioConsistencyReview`: `whole`, `all` or `off`; `game-quality.mjs`).
  consistencyReview = CONSISTENCY_REVIEW_DEFAULT,
  // Sessions that each hold one part of the work, handed on through the journal; a model reached by its API, which
  // reads no task file of its own, keeps one session.
  freshSessions = false,
  // A check of the agent's environment that calls no model (`preflightCodexSandbox`), resolving with `{ ok, cause,
  // message }`; null checks nothing.
  checkEnvironment = null,
  // The Codex sandbox mode the agent runs in, for what the creator is told to do when it fails.
  sandboxMode = 'auto',
  // How long each await may take (`STUDIO_DEADLINES`).
  deadlines = STUDIO_DEADLINES
}) {
  // The returned checks describe what was requested. A replay needs its own evidence.
  const requested = new Set();
  const guideFor = phase => {
    if (!guidance[phase]) return '';
    requested.add(phase);
    return guidance[phase].text;
  };
  const drawn = [];
  let session = '';
  const fresh = Boolean(freshSessions) && STUDIO_AGENTS.includes(kind);
  const record = process.env.WING_STUDIO_RECORD ? path.join(process.env.WING_STUDIO_RECORD, previewId || 'studio') : '';
  let turns = 0;
  let asked = 0;
  // What the agent is told with its next request.
  let aside = '';
  // The model and effort of each turn, as the agent worked with them, by phase.
  const worked = [];
  // The agent's one-line answers that came with a change, and the milestones built, as far as the build got.
  const answers = [];
  const milestones = [];
  // Wing writes the journal with fresh sessions, and from the turn a session too large was left for a new one.
  let journaling = fresh;
  if (fresh) ensureJournal(dir);
  // The size of each session's log after its last turn, and each turn's, as the build reports it.
  const sessionSizes = new Map();
  const sessionLogs = [];
  // Turns in a row that failed for the environment rather than for the work.
  let environmentStreak = 0;
  const minutes = ms => Math.max(1, Math.round(ms / 60_000));
  // What a turn may change of the plan (`holdPlan`), null while the plan is being written, and the plan's text as Wing
  // last held it; `putBack` what Wing put back of it, by its kinds, until the next milestone's builder is told. What
  // came of it is told to the creator: the milestones whose cards a builder put right, and what Wing did not take.
  let hold = null;
  let heldText = '';
  let putBack = [];
  const kept = { cards: new Map(), own: new Set(), putBack: new Set(), refused: null };
  const holdTo = rule => {
    hold = rule;
    heldText = planText(dir);
  };
  const keepPlan = () => {
    if (!hold) return;
    const held = holdPlan(dir, heldText, hold);
    putBack = [...new Set([...putBack, ...held.putBack])];
    for (const kind of held.putBack) kept.putBack.add(kind);
    if (held.refused) kept.refused = { title: hold.step, ...held.refused };
    if (held.own) kept.own.add(hold.step);
    // Of a change the creator asked for the agent says itself what it made of the plan. Any other turn may put a later
    // card right, one that fills the scale or polishes the game as well as the one that builds: its first wording is
    // kept, for the creator to hear what became of it.
    for (const { title, card } of hold.free ? [] : held.changed) {
      if (title !== hold.step && !kept.cards.has(title)) kept.cards.set(title, card);
    }
    heldText = planText(dir);
  };
  // The titles of the milestones built so far, in this run and before it.
  const builtTitles = () => (edit ? built || [] : milestones.filter(entry => entry.done).map(entry => entry.title));

  /** Starts the journal for a session that takes over from one too large: what Wing knows was built so far. */
  const handOver = bytes => {
    ensureJournal(dir);
    const built = milestones.filter(milestone => milestone.done).map(milestone => milestone.title);
    const lines = [
      `The session before this one grew to ${Math.round(bytes / 1048576)} MB of log and was left; the next turn begins a new one.`,
      built.length ? `Milestones built so far: ${built.join(', ')}.` : '',
      answers.length ? `What the agent said of its work: ${answers.slice(-6).join(' / ')}` : ''
    ].filter(Boolean);
    appendJournal(dir, `## ${journalTime()} · Wing · a new session\n\n${lines.join('\n')}`);
  };

  /**
   * One turn of the agent. With fresh sessions, `begin` starts a session of its own and `resume` continues a session
   * kept for it; otherwise the turn continues the session of the turn before. `step` names the turn in the journal.
   * `quiet` is a turn that may answer without changing the game: a playtest, or an edit that may need no change.
   */
  const once = async (prompt, { begin = false, resume, step = '', quiet = false, guidePhase, ...options } = {}) => {
    let continued = fresh ? (resume !== undefined ? resume : begin ? '' : session) : session;
    // A session whose log has grown too large is left: the turn begins a new one, handed on through the journal.
    let handoff = false;
    const grown = continued ? sessionSizes.get(continued) || 0 : 0;
    if (grown > STUDIO_SESSION_MAX_BYTES && STUDIO_AGENTS.includes(kind)) {
      report(
        'session',
        `🧹 上一个会话的记录已有 ${Math.round(grown / 1048576)} MB，这一轮换一个新会话，靠游戏的开发日志（${JOURNAL_FILE}）交接…`
      );
      if (!journaling) handOver(grown);
      journaling = true;
      continued = '';
      handoff = true;
    }
    // Codex and a model are shown the game's style picture with every request once it exists, or with fresh sessions
    // with the first request of each; Claude Code reads it from assets/. Each picture is shown made small.
    const style = SEEING_AGENTS.includes(kind) && (!fresh || !continued) ? stylePicture(dir) : null;
    const given = options.images || [];
    const images = (style && !given.includes(style) ? [...given, style] : given).map(file =>
      pictureForAgent(file, dir)
    );
    const before = record ? textHashes(dir) : null;
    const phase = options.phase || 'fix';
    // A milestone is built when the game changed, not when only its plan did.
    const fingerprint = hold?.step && phase === 'build' ? workFingerprint : turnFingerprint;
    const was = fingerprint(dir);
    // A session begun after the first is told where the work stands.
    const note = handoff ? LARGE_SESSION_NOTE : fresh && !continued && asked ? NEW_SESSION_NOTE : '';
    const request = [note && !prompt.includes(JOURNAL_FILE) ? note : '', aside, prompt].filter(Boolean).join('\n\n');
    asked++;
    // A build the creator stopped takes no further turn, and an answer that comes after the stop is not used.
    throwIfStopped();
    const guide = guideFor(guidePhase);
    let answer = await withDeadline(
      run(request + guide, { ...options, phase, images, resume: continued, guide }),
      deadlines.turn,
      () => ({
        ok: false,
        crashed: true,
        error: `这一轮 ${minutes(deadlines.turn)} 分钟没有结束`
      })
    );
    throwIfStopped();
    if (record) recordTurn(record, ++turns, dir, before, request, answer);
    if (answer.ran) worked.push({ phase, ...answer.ran });
    const answered = answer.session || continued;
    if (Number.isFinite(answer.sessionBytes) && answered) {
      sessionSizes.set(answered, answer.sessionBytes);
      sessionLogs.push({ step: step || phase, session: answered, bytes: answer.sessionBytes });
      report('cli-activity', '', { sessionBytes: answer.sessionBytes });
    }
    if (answer.ok) {
      session = answered;
      drawn.push(...(answer.pictures || []));
      stripByteOrderMarks(dir);
      keepPlan();
      await settleStudioArt(dir, { previewId, drawn });
      answer = judgeTurn(answer, {
        changed: fingerprint(dir) !== was,
        quiet: quiet || (Boolean(hold?.step) && alreadyBuilt(answer.text)),
        mode: sandboxMode
      });
    } else {
      // A turn that failed may have written to the plan as well.
      keepPlan();
      if (fresh) session = continued;
    }
    // A turn that failed for the environment is done again, and told again.
    if (!answer.environment) aside = '';
    if (journaling) appendJournal(dir, journalLine(step || phase, answer));
    return answer;
  };

  /**
   * A turn, tried again when it failed for the environment: at once when the environment checks out, and after a pause
   * the creator ends when it fails twice in a row or the check finds it broken. The build's first turn answers as it
   * failed, so that another agent may write the game instead.
   */
  const turn = async (prompt, options = {}) => {
    const firstTurn = asked === 0;
    for (;;) {
      const answer = await once(prompt, options);
      if (!answer.environment) {
        environmentStreak = 0;
        return answer;
      }
      environmentStreak++;
      if (firstTurn) return answer;
      let message = answer.error;
      if (environmentStreak < 2) {
        const check = checkEnvironment ? await checkEnvironment() : null;
        if (!check || check.ok) {
          report('check', `⚠️ 这一轮因运行环境出错没有完成，正在重试一次：${answerLine(answer.error).slice(0, 120)}`);
          continue;
        }
        message = check.message;
      }
      // Paused until the creator resumes and the environment checks out; a stop ends the build here.
      for (;;) {
        const paused = pauseBuild({ cause: answer.environment, message: pauseMessage(message) });
        if (!paused) return answer;
        await paused;
        const check = checkEnvironment ? await checkEnvironment() : null;
        if (!check || check.ok) break;
        message = check.message;
      }
      environmentStreak = 0;
      report('check', '▶️ 已继续：正在重做暂停前没有完成的那一步…');
    }
  };

  // Wing's playtests and the reviewer's turns stop with the build, as the agent's turns do; each has a deadline.
  let previousCapture;
  const play = async round => {
    throwIfStopped();
    const seen = await withDeadline(playtest(round), deadlines.playtest, () => ({
      skipped: `试玩 ${minutes(deadlines.playtest)} 分钟没有结束，这一轮跳过`
    }));
    throwIfStopped();
    linkVisualRetest(seen, previousCapture);
    previousCapture = seen?.shots?.length && !seen.skipped ? seen : undefined;
    return seen;
  };
  const engineCheck = () =>
    withDeadline(checkEngine(dir), deadlines.engine, () => ({ problems: [], checked: false, timedOut: true }));
  const testRun = () =>
    withDeadline(runTests(dir), deadlines.tests, () => ({
      files: [],
      passed: 0,
      failed: [],
      timedOut: true,
      error: `规则测试 ${minutes(deadlines.tests)} 分钟没有跑完`
    }));
  // The reviewer's turns end in time, as the builder's do.
  const reviewTurn = async (prompt, options, ms = deadlines.review) => {
    const answer = await withDeadline(review(prompt, options), ms, () => ({
      ok: false,
      error: `评审 ${minutes(ms)} 分钟没有结束`
    }));
    if (answer?.ran) worked.push({ phase: 'review', ...answer.ran });
    return answer;
  };
  // The pictures of a playtest as the agent reaches them in its folder: made small, as it is shown them.
  const agentNames = files =>
    files.map(file => path.relative(dir, pictureForAgent(file, dir)).split(path.sep).join('/'));
  const start = turnFingerprint(dir);
  const startFiles = edit && heroBench ? textHashes(dir) : new Map();
  // Pictures to go by that were in the game's art before this edit: the creator has been told of them.
  const before = edit ? picturesInArt(dir).copied.map(picture => picture.file) : [];
  // The pictures the creator settled the game with, shown again to whoever builds a milestone. An SVG is read as the
  // file it is: no agent is handed one as a picture.
  const settled = () =>
    SEEING_AGENTS.includes(kind)
      ? picturesShown(dir, SETTLED_PICTURES)
          .map(picture => picture.path)
          .filter(file => !/\.svg$/i.test(file))
      : [];
  if (edit) {
    holdTo(
      building
        ? { step: building, done: builtTitles().filter(title => title !== building) }
        : { free: true, done: builtTitles() }
    );
  }
  // An edit is asked to fix only the art problems it brings: the creator may keep a game whose slots Wing cannot read.
  // A model file behind its module is asked for in any case, once a run: the agent makes it again with one command.
  const knownArt = new Set(edit ? slotProblems(dir) : []);
  for (const problem of staleExports(dir)) knownArt.delete(problem);
  const repairArt = async (problems, options) => {
    const art = problems.filter(problem => !knownArt.has(problem));
    if (!art.length) return;
    report('check', `🎨 有 ${art.length} 处美术槽位和代码对不上，正在请 AI 修正…`);
    await touchUp(slotRepairPrompt(art), { ...options, step: 'art slots', checked: true });
    for (const problem of staleExports(dir)) knownArt.add(problem);
  };
  // Only the plan comes of a new game's first turn, and the guide's checks are for what has been built.
  const first = await turn(task, {
    guidePhase: edit ? 'content' : '',
    images: building ? [...references, ...settled()] : references,
    creative: !edit || references.length > 0,
    phase: edit ? 'build' : 'plan',
    begin: true,
    step: edit ? 'the change' : 'the plan',
    // The plan is read below; an edit that builds a milestone has to change the game, another may answer without.
    quiet: !(edit && writeTests)
  });
  if (!first.ok) {
    return {
      ok: false,
      error: first.error,
      signedOut: Boolean(first.signedOut),
      ...(first.environment ? { environment: first.environment } : {})
    };
  }
  // The session that built the game: the first, or the last milestone's; the playtests continue it.
  let buildSession = session;
  answers.push(...[answerLine(first.text)].filter(Boolean));
  // The last milestone finishes the game. Of an agent that says an earlier one had brought it too, the whole game is
  // checked all the same: taken at its word, a game had been called done with no test, no playtest and no review.
  const broughtBefore = Boolean(building) && alreadyBuilt(first.text);
  const finishing = broughtBefore && readStudioPlan(dir)?.milestones.at(-1)?.title === building;
  if (edit && turnFingerprint(dir) === start && !finishing) {
    return {
      ok: true,
      unchanged: true,
      ...(broughtBefore ? { already: true } : {}),
      said: first.text,
      answers,
      rounds: 0,
      playtests: []
    };
  }

  // What a playtest saw of each system of the plan as it stands, while the game played itself. The systems of the
  // milestones not built yet are left for later: `done` is how many are built, or the titles of those built.
  const judge = (seen, done = built) => {
    if (seen?.autoplay) {
      const written = readStudioPlan(dir);
      seen.systems = checkSystems(written?.systems || [], seen.autoplay, { later: laterSystems(written, done) });
    }
    return seen;
  };

  // The engine's declarations, then what the agent fixed of them, for a few rounds. With `begin`, the rounds are a
  // session of their own; otherwise they continue the session of the work they check. Last, the model files the work
  // left behind their modules, which the game and its pictures would show as they were.
  const repairEngine = async (most = engineRounds, { begin = false } = {}) => {
    let checked = await engineCheck();
    for (let round = 1; checked.problems.length && round <= most; round++) {
      report(
        'check',
        `🔧 引擎检查发现 ${checked.problems.length} 处调用与白鹭引擎 7 的接口不符，正在请 AI 修正（第 ${round} 轮）…`
      );
      const fix = await turn(checked.prompt, { begin: begin && round === 1, step: `engine check ${round}` });
      // One that broke off may have changed the game too, which is told of as it is.
      checked = await engineCheck();
      if (!fix.ok) break;
    }
    await repairArt(staleExports(dir));
    return checked;
  };

  // The game's rule tests, and what the agent fixed of them, for a few rounds. The last run is the one the reply tells.
  let tests = null;
  // Asked once for tests and given none, an agent is not asked again in this run.
  let askedForTests = false;
  const repairTests = async (most, { final = false, begin = false } = {}) => {
    if (!runTests) return tests;
    let result = await testRun();
    for (let round = 1; round <= most && testsWanted(result); round++) {
      // Tests that ran out of time are told as they are, and not sent to the agent.
      if (result.timedOut) break;
      if (!result.files.length && (!writeTests || askedForTests)) break;
      if (!result.files.length) askedForTests = true;
      report(
        'check',
        result.error
          ? '🧪 规则测试没能运行，正在请 AI 修正…'
          : result.files.length
            ? `🧪 规则测试有 ${result.failed.length} 个没有通过，正在请 AI 修正（第 ${round} 轮）…`
            : '🧪 游戏还没有规则测试，正在请 AI 按设计文档补上…'
      );
      const fix = await turn(testsPrompt(result, { final }), {
        begin: begin && round === 1,
        step: `rule tests ${round}`
      });
      result = await testRun();
      if (!fix.ok) break;
    }
    tests = result;
    return result;
  };

  /** Why the game in the folder cannot be read, as a table with a comma too many; '' when it can. */
  const unreadable = () => readStudioResult(dir, { starter }).problem ?? '';

  /**
   * Has the agent change the game that was built, by what Wing, a playtest or a reviewer found of it (`options` as of
   * `turn`). A change that broke off halfway, or left a file of the game that cannot be read, is taken back: the game
   * had been tested without it, and hours of building had been thrown away with the last touch to it. Half a change
   * stays where the code and the rules are checked after it (`checked`). `mend` is what is asked before the game is
   * read. Resolves with the answer, and whether the game is `changed`.
   */
  const touchUp = async (prompt, { checked = false, mend, ...options }) => {
    const game = keepGame(dir);
    const before = workFingerprint(dir);
    try {
      const answer = await turn(prompt, options);
      if (answer.ok) await mend?.();
      const changed = workFingerprint(dir) !== before;
      const problem = answer.ok || checked ? unreadable() : answerLine(answer.error) || '中途断了';
      if (!changed || !problem) return { answer, changed };
      game.putBack();
      report('check', `↩️ AI 这一轮没有改成，已放回之前的样子：${problem.slice(0, 120)}`);
      return { answer, changed: false, takenBack: true };
    } finally {
      game.drop();
    }
  };

  // A check that counts the game's feedback or the self-play's steps passes whether or not its system works: the
  // plan is asked once for checks on the game's own values.
  const counted = edit ? [] : planCheckProblems(readStudioPlan(dir));
  if (counted.length) {
    report(
      'plan',
      `🧭 计划里有 ${counted.length} 个系统的检查只数了反馈或自动试玩的步数，正在请 AI 换成游戏自己的数值…`
    );
    await turn(planCheckPrompt(counted), { phase: 'plan', step: 'plan checks' });
  }
  // The design the milestones build to, read against the plan once: a section left out, a list of three pictures for
  // a game of forty people, a system no one can tell works.
  const planned = edit ? null : readStudioPlan(dir);
  const unwritten = planned ? designProblems(dir, planned) : [];
  if (unwritten.length) {
    const missing = missingMoments(dir);
    if (missing) unwritten.push(missing);
    report('plan', `📝 设计文档还缺 ${unwritten.length} 处，正在请 AI 补全…`);
    await turn(designPrompt(unwritten), { phase: 'plan', step: 'design.md' });
  }

  // A new game is built milestone by milestone, as the agent planned it, each in a turn of its own. Between two,
  // Wing checks the code and looks at the game, and the next milestone brings what it saw.
  let plan = edit ? null : readStudioPlan(dir);
  const steps = [];
  const plannedMoments = plan ? playerMoments(dir) : '';
  // How many milestones are built now: all of them, or the core alone with the rest left for the creator to ask for.
  const now = plan ? Math.max(1, Math.min(through, plan.milestones.length)) : 0;
  // The milestones built so far as a playtest judges them: `count` while none failed, else the titles of those built.
  const builtNow = count =>
    fresh && milestones.some(milestone => !milestone.done)
      ? milestones.filter(milestone => milestone.done).map(milestone => milestone.title)
      : count;
  if (plan) {
    // The game is built by its milestones' sessions, not the plan's.
    buildSession = '';
    answers.length = 0;
    const titles = plan.milestones.map(milestone => milestone.title);
    report(
      'plan',
      titles.length === 1
        ? `📋 这款游戏一步就能做完：「${titles[0]}」`
        : now < titles.length
          ? `📋 AI 把游戏分成 ${titles.length} 步：${titles.join(' → ')}。现在先做第 1 步「${titles[0]}」，其余的之后一步一步加`
          : `📋 AI 把游戏分成 ${titles.length} 步来做：${titles.join(' → ')}`,
      { milestones: titles }
    );
    // Where the build stands, for a build Wing is closed during to be taken up again: the plan, then each milestone.
    noteCheckpoint({ milestones: titles, through: now, built: [] });
    let look = '';
    let lookImages = [];
    let open = [];
    // How long the steps built so far took tells the creator how long the rest may: a whole game took an hour or two.
    const begun = Date.now();
    for (let index = 0; index < now; index++) {
      const label = `🧱 第 ${index + 1}/${titles.length} 步：${titles[index]}…`;
      report('milestone', label + remainingTime(Date.now() - begun, index, now), {
        milestone: index + 1,
        milestones: titles,
        through: now
      });
      const step = `milestone ${index + 1}/${titles.length} 「${titles[index]}」`;
      beforeMilestone?.();
      holdTo({ step: titles[index], done: builtTitles() });
      // A build Wing is closed during is taken up with the plan as Wing last held it, not as a turn half left it.
      noteCheckpoint({ building: titles[index], plan: heldText });
      // With fresh sessions, each milestone is a session of its own, which its checks below continue.
      // An interrupted builder may already have saved a new art direction in design.md.
      const buildPrompt = (retry = false) =>
        milestonePrompt(plan, index, {
          look,
          through: now,
          journal: fresh,
          retry,
          dir,
          open,
          putBack,
          shot: index === 0 ? [firstShotBrief(dir), missingMoments(dir)].filter(Boolean).join('\n') : ''
        });
      const request = buildPrompt();
      putBack = [];
      let answer = await turn(request, {
        creative: index === 0,
        guidePhase: index === 0 ? 'prototype' : 'content',
        images: [...settled(), ...lookImages],
        label,
        phase: 'build',
        begin: true,
        step
      });
      // An agent that crashed under way builds the milestone again in a new session, from what the first one left.
      if (fresh && !answer.ok && answer.crashed) {
        report('milestone', `⚠️ 第 ${index + 1} 步时 AI 意外退出（${answer.error}），正在开一个新会话重做这一步…`);
        answer = await turn(buildPrompt(true), {
          creative: index === 0,
          guidePhase: index === 0 ? 'prototype' : 'content',
          images: [...settled(), ...lookImages],
          label,
          phase: 'build',
          begin: true,
          step: `${step}, again`
        });
      }
      milestones.push({
        title: titles[index],
        done: answer.ok,
        said: answer.ok ? answerLine(answer.text) : '',
        ...(answer.ok ? {} : { error: answer.error, ...(answer.crashed ? { crashed: true } : {}) })
      });
      noteCheckpoint({ built: builtTitles() });
      // The cards as this milestone's builder left them. What the game is checked by, its systems and its scale, stays
      // as it was planned.
      plan = { ...plan, milestones: readStudioPlan(dir)?.milestones ?? plan.milestones };
      steps.push(
        writeStepRecord(dir, {
          number: index + 1,
          title: titles[index],
          milestone: plan.milestones[index],
          own: kept.own.has(titles[index]),
          writer,
          prompt: request,
          answer: answer.text,
          ok: answer.ok,
          error: answer.error
        })
      );
      if (!answer.ok) {
        // One session's failure need not end the build: the next milestone begins anew, and this one is left for the
        // creator to ask for again. An agent that is not signed in builds nothing more.
        if (!fresh || answer.signedOut) break;
        report('milestone', `⏭ 第 ${index + 1} 步「${titles[index]}」没有完成（${answer.error}），先接着搭建下一步`);
        continue;
      }
      buildSession = session;
      look = '';
      lookImages = [];
      // What the step added, as the agent said it, for the step's clip in the creator's replay of the build.
      const said = answerLine(answer.text);
      report('step-done', '', { stepDone: { index: index + 1, said: /^DONE\b/i.test(said) ? '' : said } });
      if (index === now - 1 || readStudioResult(dir, { starter }).problem) continue;
      await repairEngine(1);
      await repairTests(1);
      open = openProblems({ tests });
      if (tests) steps.push(writeStepRecord(dir, { ...steps.pop(), checks: [testsLine(tests)] }));
      // No playtests at all (`rounds` 0) means no look between milestones either.
      if (!rounds) continue;
      report('playtest', `🎮 第 ${index + 1} 步完成，正在浏览器里看一眼…`);
      const seen = judge(await play(`step-${index + 1}`), builtNow(index + 1));
      if (!seen.skipped) {
        const names = agentNames((seen.shots || []).map(shot => shot.file));
        look = describeLook(seen, { width, height, names });
        lookImages = SEEING_AGENTS.includes(kind) ? (seen.shots || []).map(shot => shot.file) : [];
        report('playtest', `🖼️ 第 ${index + 1} 步的试玩截图会随下一步交给 AI`, { shots: shownShots(seen) });
      }
    }
    holdTo({ done: builtTitles() });
    noteCheckpoint({ building: '', plan: heldText });
  }

  // With fresh sessions, each check after the milestones begins a session of its own, which only its own repairs
  // continue.
  let result = readStudioResult(dir, { starter });
  if (result.problem) {
    const again = await turn(`Your work is not finished: ${result.problem} Finish the game as AGENTS.md says.`, {
      begin: true,
      step: 'unfinished game'
    });
    if (!again.ok) {
      return {
        ok: false,
        error:
          again.unchanged && !again.environment ? `没有写完游戏：${result.problem}（${again.error}）` : again.error,
        ...(again.environment ? { environment: again.environment } : {})
      };
    }
    result = readStudioResult(dir, { starter });
    if (result.problem) return { ok: false, error: '没有写完游戏：' + result.problem };
  }
  // A game whose every milestone is built is held to its plan's scale, once: a strategy game planned with forty
  // cities that holds six is asked to fill its tables. An edit is held to it only when it builds the last milestone
  // (`completing`), so that a later change is not asked to refill a game the creator made smaller.
  const complete = plan
    ? milestones.length === plan.milestones.length && milestones.every(milestone => milestone.done)
    : completing;
  const short = complete ? scaleProblems(dir, readStudioPlan(dir)) : [];
  if (short.length) {
    report('check', `📏 游戏还没有达到计划的规模（${short.length} 处），正在请 AI 补足…`);
    // So large a rewrite of the tables is read back: a table that is no longer JSON would be read as none.
    const mend = async () => {
      const broken = jsonProblem(path.join(dir, 'tables.json'));
      if (broken) {
        await turn(
          `tables.json is no longer valid JSON: ${broken}. Fix it, keeping its rows, and reply with one line in Chinese.`,
          { step: 'tables.json' }
        );
      }
    };
    await touchUp(scalePrompt(short), { begin: true, step: 'scale', checked: true, mend });
  }
  // A whole game holds every picture its design lists: one round to draw those the game has no slot for.
  const undrawn = complete ? undrawnArt(dir) : [];
  if (undrawn.length) {
    report('check', `🎨 设计文档列出的 ${undrawn.length} 张图还没有做进游戏，正在请 AI 补上…`);
    await touchUp(undrawnArtPrompt(undrawn), { begin: true, step: 'undrawn art', checked: true });
  }
  // A model or picture made for a slot shows only when the slot agrees with the code: one round to make them agree.
  await repairArt(slotProblems(dir), { begin: true });
  // The heroes come before the checks and the playtests, which then see the models that stay.
  let heroes = null;
  if (heroBench && review && (!edit || writeTests)) {
    const style = stylePicture(dir);
    heroes = await polishHeroes({
      dir,
      slots: readJson(path.join(dir, 'slots.json'))?.slots ?? [],
      style: style && pictureForAgent(style, dir),
      bench: {
        ...heroBench,
        look: request =>
          withDeadline(heroBench.look(request), deadlines.look, () => ({ ok: false, error: 'It took too long.' }))
      },
      agent: kind,
      review: (prompt, options) => reviewTurn(prompt, options, deadlines.pictures),
      tell: text => (aside = text),
      build: (prompt, { images, step, label }) =>
        turn(prompt, {
          phase: 'build',
          begin: true,
          step,
          label,
          images: SEEING_AGENTS.includes(kind) ? images : []
        }),
      report,
      until: Date.now() + deadlines.heroes,
      changed: files => {
        const now = textHashes(dir);
        return files.some(file => now.get(file) !== startFiles.get(file));
      }
    });
  }
  report('check', '🔍 正在按白鹭引擎 7 的类型声明检查代码…');
  let engine = await repairEngine(engineRounds, { begin: true });
  if (runTests) report('check', '🧪 正在运行游戏的规则测试…');
  await repairTests(2, { final: true, begin: true });
  // What a game ready for players has, asked for once: the foundation of a game built in part, everything of a whole
  // one. An edit that builds no milestone is not asked: the creator asked for something else.
  if (!edit || writeTests) {
    const missing = readinessWanted(
      readiness(dir, { tests, plan: readStudioPlan(dir), undrawn: complete ? undrawnArt(dir) : [], complete }),
      { complete }
    );
    if (missing.length) {
      report(
        'check',
        `🚀 离可以上线还差 ${missing.length} 项（${missing.map(item => item.label).join('、')}），正在请 AI 补上…`
      );
      const asked = await touchUp(readinessPrompt(missing), { begin: true, step: 'readiness' });
      if (asked.changed) {
        engine = await repairEngine(1);
        await repairTests(1, { final: true });
      }
    }
  }

  const playtests = [];
  for (let round = 1; round <= rounds; round++) {
    report('playtest', `🎮 第 ${round} 轮试玩：正在浏览器里试玩并截图…`);
    const seen = judge(await play(round), plan ? builtNow(now) : built);
    if (seen.skipped) {
      playtests.push({ round, skipped: seen.skipped });
      report('playtest', `ℹ️ 跳过试玩截图：${seen.skipped}`);
      break;
    }
    playtests.push({ round, ...seen });
    if (seen.composition?.skipped) report('playtest', `ℹ️ 3D 高画质构图未核验：${seen.composition.skipped}`);
    report('playtest', `🖼️ 第 ${round} 轮试玩截图已交给 AI，正在按截图修改…`, { shots: shownShots(seen) });
    // Codex is handed the pictures; Claude Code reads them from the folder by their paths.
    const names = agentNames((seen.shots || []).map(shot => shot.file));
    // How far the game is built on its plan: an edit had been asked to build what the words on the screen still promised.
    const planned = plan ?? readStudioPlan(dir);
    const partial = planned
      ? { built: plan ? now : (built?.length ?? 0), of: planned.milestones.length, cards: hasCards(planned) }
      : {};
    // The playtests continue the session that built the game, from one round to the next. An agent that finds nothing
    // to fix answers DONE and changes nothing.
    const { answer, changed, takenBack } = await touchUp(
      describePlaytest(seen, { round, width, height, names, edit, completing, ...partial }),
      {
        guidePhase: 'delivery',
        images: SEEING_AGENTS.includes(kind) ? (seen.shots || []).map(shot => shot.file) : [],
        phase: looksAlone(seen) ? 'build' : 'fix',
        resume: buildSession,
        step: `playtest ${round}`,
        quiet: true
      }
    );
    buildSession = session;
    if (takenBack) playtests.at(-1).takenBack = true;
    if (!changed) break;
    playtests.at(-1).fixed = true;
    if (!/^\s*DONE\b/i.test(answer.text) && answerLine(answer.text)) answers.push(answerLine(answer.text));
    const after = readStudioResult(dir, { starter });
    if (after.problem) break;
    result = after;
    engine = await repairEngine();
    buildSession = session;
    if (/^\s*DONE\b/i.test(answer.text)) break;
  }
  // The agent changed the game after the last playtest it was shown: Wing plays it once more, asking nothing of the
  // agent, so that the reviewer judges, and the creator is told of, the game as it is. The reply of three games had
  // said their self-play never reached an end, of the version before the agent's last fix.
  const replay = async (doing, done) => {
    report('playtest', doing);
    const seen = judge(await play(playtests.length + 1), plan ? builtNow(now) : built);
    if (seen.skipped) {
      playtests.push({ round: playtests.length + 1, skipped: seen.skipped, checkOnly: true });
      report('playtest', '本次改动待复测。' + seen.skipped);
      return null;
    }
    playtests.push({ round: playtests.length + 1, ...seen, checkOnly: true });
    report('playtest', done, { shots: shownShots(seen) });
    if (seen.composition?.skipped) report('playtest', `ℹ️ 3D 高画质构图未核验：${seen.composition.skipped}`);
    return seen;
  };
  if (playtests.at(-1)?.fixed)
    await replay('🔁 AI 按截图改过了，正在再试玩一次，确认改后的结果…', '✅ 改后的版本已再试玩一次');
  // Someone who did not build the game plays the build: the agent judged its own pictures and found them done. Its
  // serious issues are polished by the builder; Wing plays the polished build and the reviewer checks it again, which
  // of its issues a player still meets and what the polish brought, and what is still open is polished once more.
  let reviewed = null;
  const currentPlay = () => (playtests.at(-1)?.skipped ? undefined : playtests.at(-1));
  const lastSeen = currentPlay();
  if (review && lastSeen && (!edit || writeTests)) {
    report('review', '🧐 正在请一位没有参与制作的独立评审试玩这一版并挑问题…');
    const shown = pictures => {
      const files = pictures.map(shot =>
        pictureForAgent(shot.file, dir, { refresh: Boolean(shot.reference || shot.visual?.digest) })
      );
      return {
        names: files.map(file => path.relative(dir, file).split(path.sep).join('/')),
        images: SEEING_AGENTS.includes(kind) ? files : []
      };
    };
    // Keep the original player intent through both repairs, even if a builder edits the design.
    const moments = plannedMoments || playerMoments(dir);
    const firstPictures = reviewPictures(lastSeen, moments);
    const first = shown(firstPictures);
    // The reviewer judges the milestones built, by what the latest promised, and the screen the creator chose. What a
    // whole game still needs is no fault of one whose later milestones are to come.
    const scope = options =>
      reviewScope(readStudioPlan(dir), builtTitles(), edit ? [building] : builtTitles(), [...kept.own], options);
    const agreed = picturesShown(dir, REVIEW_AGREED).filter(picture => picture.judged);
    const agreedNames = agreed.map(({ file, what }) => ({ file, what }));
    const agreedImages = () =>
      SEEING_AGENTS.includes(kind)
        ? agreed.filter(({ file }) => !/\.svg$/i.test(file)).map(picture => pictureForAgent(picture.path, dir))
        : [];
    const findings = [
      ...readinessWanted(readiness(dir, { tests, plan: readStudioPlan(dir), shell: stageReport(lastSeen), complete }), {
        complete
      }).map(item => `Not yet ready for players: ${item.label} (${item.saw}).`),
      ...journeyLines(lastSeen.journey).slice(1)
    ];
    const asked = await reviewTurn(
      reviewPrompt({
        seen: lastSeen,
        findings,
        measured: measuredLines(tests, lastSeen, { step: building }),
        names: first.names,
        moments,
        pictures: firstPictures,
        scope: scope(),
        agreed: agreedNames
      }) + guideFor('delivery'),
      { images: [...first.images, ...agreedImages()] }
    );
    throwIfStopped();
    reviewed = asked?.ok ? (readReview(asked.text) ?? { verdict: '', issues: [], unread: true }) : null;
    let serious = seriousIssues(reviewed);
    for (let pass = 0; serious.length && pass < REVIEW_POLISHES; pass++) {
      report(
        'review',
        pass
          ? `🛠️ 复核后还有 ${serious.length} 个问题没解决，正在请 AI 再打磨一轮…`
          : `🛠️ 评审提出 ${serious.length} 个重要问题，正在请 AI 按评审打磨…`
      );
      // Each polish is a session of its own, which its checks continue.
      const priorFixes = reviewed.recheck?.fixed || [];
      const protectedFixes = priorFixes.filter(issue => issue.keep);
      const {
        answer: polished,
        changed,
        takenBack
      } = await touchUp(
        polishPrompt(serious, { again: pass > 0, protectedCues: protectedFixes.map(issue => issue.keep) }),
        {
          guidePhase: 'delivery',
          phase: 'build',
          begin: true,
          step: `polish ${pass + 1}`
        }
      );
      if (takenBack) reviewed.takenBack = true;
      if (!changed) break;
      const priorBuild = currentPlay();
      const previousCheck = reviewed.recheck;
      delete reviewed.recheck;
      reviewed.polished = pass + 1;
      const said = answerLine(polished.text);
      if (said) answers.push(said);
      engine = await repairEngine(1);
      await repairTests(1, { final: true });
      const seen = await replay('🔁 正在试玩按评审打磨后的版本…', '✅ 打磨后的版本已再试玩一次');
      if (!seen) break;
      report('review', '🔎 正在请评审复核打磨后的版本…');
      // Append protected fixes so open issues keep their numbers. A regression can be reopened.
      const recheckIssues = [...serious, ...protectedFixes];
      const pictures = recheckPictures(seen, priorBuild, moments);
      const again = shown(pictures);
      const checked = await reviewTurn(
        recheckPrompt({
          issues: recheckIssues,
          seen,
          names: again.names,
          said,
          moments,
          pictures,
          measured: measuredLines(tests, seen, { step: building }),
          scope: scope({ again: true }),
          agreed: agreedNames
        }) + guideFor('delivery'),
        { images: [...again.images, ...agreedImages()] }
      );
      throwIfStopped();
      const recheck = checked?.ok ? readRecheck(checked.text, recheckIssues) : null;
      if (!recheck) break;
      // What the re-checks found, together: every issue fixed so far, and what the last one left.
      reviewed.recheck = {
        ...recheck,
        fixed: [...priorFixes.filter(issue => !issue.keep), ...recheck.fixed],
        unsure: [...(previousCheck?.unsure ?? []), ...recheck.unsure]
      };
      serious = [...recheck.open, ...recheck.fresh];
    }
  }
  // Once the game is whole, the reviewer reads its documents, data and tests against its code, from what Wing found
  // of them, and the builder fixes what it lists: one review and one fix at most (`game-quality.mjs`).
  // The fix of a whole game's documents may set the plan's words about its systems and its size right. Its milestones are
  // built: one more would stand on the roadmap as never done.
  if (complete) holdTo({ done: [...builtTitles(), building].filter(Boolean), sized: true });
  const consistency =
    review && consistencyWanted(consistencyReview, { edit, complete })
      ? await consistencyRound({
          dir,
          review,
          report,
          unreadable,
          // Every entry of the list may turn out to be wrong, or made already. What it says of a change to the plan
          // that Wing did not take is not what became of the game.
          fix: async prompt => {
            putBack = [];
            const answer = await turn(prompt, { phase: 'build', begin: true, step: 'consistency', quiet: true });
            return { ...answer, refused: putBack.length > 0 };
          },
          after: async () => {
            engine = await repairEngine(1);
            await repairTests(1, { final: true });
          }
        })
      : null;
  // A final consistency fix can also change rules or scene data after the independent review.
  if (consistency?.fixed && reviewed) reviewed.stale = true;
  if (consistency?.fixed && currentPlay()) await replay('正在复测一致性修正后的游戏…', '已记录一致性修正后的试玩结果');
  // A build stopped during its last steps keeps nothing of them.
  throwIfStopped();
  // What the playtest fixes left of the tests, told as it is.
  if (runTests && (playtests.some(round => round.fixed) || reviewed?.polished)) tests = await testRun();
  result = readStudioResult(dir, { starter });
  if (result.problem) return { ok: false, error: '没有写完游戏：' + result.problem };
  // An edit asks nothing of the pictures the creator wanted in the game: they were told of those when it was made.
  const theirs = picturesInArt(dir);
  return {
    ok: true,
    // The checks of a last milestone that was there before left nothing to change either.
    ...(finishing && turnFingerprint(dir) === start ? { unchanged: true, already: true } : {}),
    spec: result.spec,
    art: {
      ...theirs,
      ...(edit ? { missing: [], copied: theirs.copied.filter(picture => !before.includes(picture.file)) } : {})
    },
    guideChecks: [...requested].flatMap(phase => guidance[phase].checks),
    engineProblems: engine.problems,
    engineChecked: engine.checked,
    rounds: playtests.filter(round => !round.checkOnly).length,
    playtests,
    answers,
    worked: workedSummary(worked),
    // How large each session's log was after each turn, where Wing could find it.
    sessionLogs,
    design: designSummary(dir),
    ...(heroes ? { heroes } : {}),
    ...(reviewed ? { review: reviewed } : {}),
    ...(consistency ? { consistency } : {}),
    ...(!edit || writeTests
      ? {
          readiness: readiness(dir, {
            tests,
            plan: readStudioPlan(dir),
            undrawn: complete ? undrawnArt(dir) : [],
            shell: stageReport(currentPlay()),
            complete
          })
        }
      : {}),
    tests,
    complete: Boolean(complete),
    // The plan as the build left it: the milestones are those of `milestones`, in their order.
    ...(plan ? { plan: readStudioPlan(dir) ?? plan, milestones, steps } : {}),
    // What a milestone's builder put right in the cards of those to come, the milestones whose builder wrote how to tell
    // that they are done, and what Wing did not take of the plan (`holdPlan`).
    kept: {
      cards: changedCards(dir, kept.cards),
      own: [...kept.own],
      putBack: [...kept.putBack],
      ...(kept.refused ? { refused: kept.refused } : {})
    },
    // What an edit was answered in whole, for the record of the milestone it built.
    ...(edit ? { said: first.text } : {})
  };
}

/** How many measurements of the rule tests a reviewer is given. */
const MEASURED_FOR_REVIEW = 16;

/**
 * What Wing measured of a game, for a reviewer who holds it to the numbers its cards promise: its rule tests (`tests`)
 * and what they measured, first of the milestone under review (`step`, its title), the game playing itself and the
 * frames it drew (`seen`). A reviewer who was shown pictures alone had nothing to tell most of those lines by.
 */
export function measuredLines(tests, seen, { step = '' } = {}) {
  const all = tests?.error ? [] : [...(tests?.balance ?? []), ...(tests?.slices ?? [])];
  const ofStep = entry => Boolean(step) && titleText(entry.step) === titleText(step);
  const measured = [...all.filter(ofStep), ...all.filter(entry => !ofStep(entry))].slice(0, MEASURED_FOR_REVIEW);
  return [
    tests?.error ? `The rule tests could not run: ${tests.error}` : '',
    tests?.files?.length && !tests.error
      ? `Rule tests: ${tests.passed} passed, ${tests.failed.length} failed${
          tests.failed.length
            ? ` (${tests.failed
                .slice(0, 6)
                .map(failure => failure.name)
                .join('; ')})`
            : ''
        }${tests.skipped ? `, ${tests.skipped} skipped` : ''}${tests.todo ? `, ${tests.todo} pending` : ''}.`
      : '',
    measured.length ? `They measured: ${measured.map(entry => JSON.stringify(entry).slice(0, 240)).join('; ')}.` : '',
    Number.isFinite(seen?.fps) ? `Frames per second while Wing played: ${seen.fps}.` : '',
    ...selfPlayLines(seen?.autoplay, seen?.systems)
  ].filter(Boolean);
}

/**
 * What the last playtest's stage reported of the foundation, with the stand-ins it showed and the words it still showed
 * in Chinese once the game was in English, as readiness reads them; undefined without a walk.
 */
export function stageReport(seen) {
  if (!seen?.shell) return undefined;
  return {
    ...seen.shell,
    standIns: seen.art?.standIns ?? [],
    hanLeft: seen.journey?.language?.left ?? [],
    feel: seen.autoplay?.feel,
    // The names the game used while it was played, however its code wrote them: the moments it sent, its sounds.
    names: seen.names ?? undefined,
    phone: seen.journey?.phone,
    ui: seen.journey?.screens?.filter(screen => screen.ui).map(screen => ({ scene: screen.id, findings: screen.ui }))
  };
}

/**
 * What the agent worked with, phase by phase: the model and the effort of its turns of the phase and how many there
 * were, in the order the phases came; a phase whose turns changed model or effort is given each.
 */
export function workedSummary(worked) {
  const seen = new Map();
  for (const entry of worked) {
    const key = `${entry.phase}|${entry.model || ''}|${entry.effort || ''}|${entry.receipt || ''}`;
    const known = seen.get(key);
    if (known) known.turns += 1;
    else
      seen.set(key, {
        phase: entry.phase,
        model: entry.model || '',
        effort: entry.effort || '',
        ...(entry.receipt ? { receipt: entry.receipt } : {}),
        turns: 1
      });
  }
  return [...seen.values()];
}
