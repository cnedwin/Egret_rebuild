// SPDX-License-Identifier: Apache-2.0
/**
 * A game's `.wing/` folder, kept to what Wing writes there for itself. Agents had left their scratch work in it: Python
 * and Node helper scripts, hundreds of screenshots of their own checks, even recordings of the system's voice; one
 * game's `.wing/` held more than 200 files, which a developer copying the game copied with it. The task asks an agent
 * to keep its scratch work in `.wing/scratch/`, and when a build or an edit finishes, Wing removes that folder and every
 * script, picture, sound, video and log an agent left elsewhere under `.wing/`. What Wing writes for itself stays:
 *
 * - `studio/`, the studio's working folder (`game-studio.mjs`, removed with the task once a game is made; a slot's
 *   model made by a command-line tool is kept under it, `model-cli.mjs`);
 * - `shots/`, the pictures of the last playtest kept for a store (`release-kit.mjs`), at most `KEPT_SHOTS`;
 * - `backups/`, the snapshots of the hub (`workspace-manager.mjs`), rotated only by their owner;
 * - `live/`, the players' reports (`live-insights.mjs`);
 * - `models/`, the code of the models made in the design dialog (`model-design.mjs`);
 * - `film/`, the pictures and clips of the game's last builds (`build-film.mjs`), which never ship;
 * - `steps/`, what was asked for each milestone of the game and what came of it (`step-cards.mjs`), which never ships;
 * - `journal.md` (`game-studio.mjs`), `health.json` (`game-health.mjs`), `revisions.json` (`play-preview.mjs` and
 *   `memory-engine.mjs`) and the memory's `bible.md`, `chat.json`, `genes.json`, `pins.json` and `sparks.json`.
 *
 * Other data, JSON or Markdown, is left where it is: it may be Wing's in a later version.
 */
import fs from 'node:fs';
import path from 'node:path';

/** Where an agent keeps its own scratch work, inside the game's folder. */
export const SCRATCH_DIR = '.wing/scratch';

/** The folders of `.wing/` that are Wing's own. */
export const WING_OWN_FOLDERS = ['studio', 'shots', 'backups', 'live', 'models', 'film', 'steps'];

/** The files of `.wing/` that are Wing's own. */
export const WING_OWN_FILES = [
  'journal.md',
  'health.json',
  'revisions.json',
  'bible.md',
  'chat.json',
  'genes.json',
  'pins.json',
  'sparks.json'
];

/** How many snapshots of the hub a game keeps, the latest, as the hub keeps them. */
export const KEPT_BACKUPS = 10;

/** How many pictures of the last playtest a game keeps, the first in their order, which the store and the hub use. */
export const KEPT_SHOTS = 24;

/** What an agent leaves that Wing never writes outside its own folders: scripts, pictures, sounds, videos and logs. */
const LEFTOVER_FILE =
  /\.(?:py|pyc|ipynb|mjs|cjs|js|ts|mts|sh|ps1|bat|cmd|png|jpe?g|webp|gif|bmp|svg|wav|mp3|ogg|m4a|aac|flac|aiff?|mp4|webm|mov|log)$/i;

/** Folders of tools an agent installs or runs, removed whole. */
const TOOL_FOLDERS = new Set(['node_modules', '__pycache__', '.venv', 'venv', '.cache', '.pytest_cache']);

/** What the task tells the agent of its scratch work. */
export const SCRATCH_RULE = `Keep your own scratch work, the helper scripts you run, the pictures you take to check the game, notes and recordings, in \`${SCRATCH_DIR}/\` and nowhere else in the folder: Wing removes it when the work ends, with every script, picture and sound left elsewhere under \`.wing/\`.`;

/** Removes `file`, a file or a folder; returns the files it held, as paths from `root` with forward slashes. */
function remove(root, file) {
  let files = [];
  try {
    const stat = fs.lstatSync(file);
    files = stat.isDirectory()
      ? fs
          .readdirSync(file, { recursive: true, withFileTypes: true })
          .filter(entry => !entry.isDirectory())
          .map(entry => path.join(entry.parentPath ?? entry.path, entry.name))
      : [file];
    fs.rmSync(file, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    return [];
  }
  return files.map(name => path.relative(root, name).split(path.sep).join('/'));
}

/** The leftovers of a folder of `.wing/` that is not Wing's: its scripts, pictures and sounds, and its tools' folders. */
function sweep(root, folder, removed) {
  let entries = [];
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(folder, entry.name);
    if (entry.isSymbolicLink()) removed.push(...remove(root, full));
    else if (entry.isDirectory()) {
      if (TOOL_FOLDERS.has(entry.name)) removed.push(...remove(root, full));
      else {
        sweep(root, full, removed);
        try {
          if (!fs.readdirSync(full).length) fs.rmdirSync(full);
        } catch {}
      }
    } else if (LEFTOVER_FILE.test(entry.name)) removed.push(...remove(root, full));
  }
}

/** Keeps the `most` names of `folder` that `pick` chooses from those `filter` takes, sorted; removes the rest. */
function cap(root, folder, filter, most, pick, removed) {
  let names = [];
  try {
    names = fs
      .readdirSync(folder)
      .filter(filter)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  } catch {
    return;
  }
  const kept = new Set(pick(names, most));
  for (const name of names) if (!kept.has(name)) removed.push(...remove(root, path.join(folder, name)));
}

/**
 * Cleans the `.wing/` folder of the game in `dir`: removes `.wing/scratch/` and what agents left elsewhere in it (see
 * the module's description), leaves snapshots to their owner, keeps the first `KEPT_SHOTS` pictures of the last
 * playtest, and never touches what Wing writes for itself. Returns the files it removed, as paths from `.wing/`.
 */
export function cleanWingFolder(dir) {
  const root = path.join(dir, '.wing');
  const removed = [];
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return removed;
  }
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isSymbolicLink()) removed.push(...remove(root, full));
    else if (entry.isDirectory()) {
      if (WING_OWN_FOLDERS.includes(entry.name)) continue;
      if (entry.name === 'scratch' || TOOL_FOLDERS.has(entry.name)) removed.push(...remove(root, full));
      else {
        sweep(root, full, removed);
        try {
          if (!fs.readdirSync(full).length) fs.rmdirSync(full);
        } catch {}
      }
    } else if (!WING_OWN_FILES.includes(entry.name) && LEFTOVER_FILE.test(entry.name)) {
      removed.push(...remove(root, full));
    }
  }
  // Never infer backup ownership from an extension, timestamp or filename.
  cap(
    root,
    path.join(root, 'shots'),
    name => /\.png$/i.test(name),
    KEPT_SHOTS,
    (names, most) => names.slice(0, most),
    removed
  );
  return removed;
}
