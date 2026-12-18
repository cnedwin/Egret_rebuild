// SPDX-License-Identifier: Apache-2.0
// The files a tool wrote into a folder that it shares with its user, and the rule that this record allows: the tool
// replaces or deletes a file only when the record lists it, and deletes a listed file only while its bytes are still
// the bytes the tool wrote. Everything else in the folder is the user's: not read, not touched.
//
// The record is a manifest inside the folder it describes, so that it travels with the folder:
//
//   {
//     "schema": "egret.owned-files/1",
//     "tool": "tools/vendor-game.mjs",
//     "state": "complete",
//     "source": { "commit": "<40 hex, or unknown>" },
//     "arguments": { "entries": ["@egret/engine"] },
//     "files": {
//       "engine/dist/index.js": { "sha256": "<64 hex>", "bytes": 4312 }
//     }
//   }
//
// The keys of `files` are paths below the folder in the spelling `logicalPath` of file-identity.mjs accepts, sorted by
// code unit. A hash is of the exact bytes written, with nothing normalized. The manifest does not list itself. `state`
// is "writing" from the moment a run claims its paths until it has recorded what it wrote, and a path that is claimed
// but not yet confirmed has "sha256": null. A manifest that cannot be read, has another schema or belongs to another
// tool stops the run: it is never taken for an absent one.
//
// A run is three calls, and nothing is written before the third:
//
//   const manifest = readOwned(folder, name, { tool });
//   const decisions = planOwned(folder, manifest, files);
//   applyOwned(folder, name, decisions, { tool, source, arguments });
//
//   | Planned | In the manifest | On disk            | Decision                                                  |
//   | ------- | --------------- | ------------------ | --------------------------------------------------------- |
//   | yes     | yes             | absent             | create                                                    |
//   | yes     | yes             | the planned bytes  | unchanged: nothing is written                             |
//   | yes     | yes             | the recorded bytes | replace                                                   |
//   | yes     | yes             | other bytes        | replaceChanged: written, and reported                     |
//   | yes     | no              | absent             | create                                                    |
//   | yes     | no              | the planned bytes  | adopt: recorded, nothing is written                       |
//   | yes     | no              | other bytes        | collisions: the run is refused                            |
//   | no      | yes             | absent             | dropped: the entry leaves the record                      |
//   | no      | yes             | the recorded bytes | remove                                                    |
//   | no      | yes             | other bytes        | keepChanged: kept, reported, and the user's from now on   |
//   | no      | no              | anything           | the user's: not read, not touched                         |
//
// A path that holds something other than a regular file, or that passes through a link or through a file where a
// folder should be, is `irregular` and refuses the run together with the collisions.
//
// A run that stops half way leaves "writing". The claim was written first, so that manifest lists every path the run
// could have touched. The next run goes by the same table, except that a listed file with unexpected bytes is a file
// the stopped run left half written: it is written again or removed, and reported under `unfinished`, not kept as a
// change of the user's.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { fingerprintFile, logicalPath, samePhysicalPath } from './file-identity.mjs';

export const OWNED_SCHEMA = 'egret.owned-files/1';

/** A refusal: `code` is OWNED_MANIFEST_UNREADABLE, OWNED_FOLDER_IRREGULAR or OWNED_FILES_REFUSED. */
export class OwnedFilesError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'OwnedFilesError';
    this.code = code;
  }
}

const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const physical = (root, file) => path.join(root, ...file.split('/'));
const ABSENT = Object.freeze({ kind: 'absent' });
/** The row of a path that a run has claimed and whose bytes it has not confirmed yet. */
const CLAIMED = Object.freeze({ sha256: null, bytes: null });
/** The manifests `readOwned` gave, and what `planOwned` keeps of a plan beside the decisions it returns. */
const MANIFESTS = new WeakSet();
const PLANS = new WeakMap();

function isLogical(file) {
  try {
    logicalPath(file);
    return true;
  } catch {
    return false;
  }
}

/** The manifest is named by one file name of the folder. */
function manifestName(name) {
  if (typeof name !== 'string' || name.includes('/')) throw new TypeError('A manifest is one file name of its folder');
  return logicalPath(name);
}

/**
 * Two paths that one folder cannot hold together: spellings that differ only in case, which are one entry wherever the
 * file system folds case, and a path that is a file of one row and a folder of another. The fold here only refuses.
 * It never stands for the identity of a file.
 */
function clash(paths) {
  const spelled = new Map();
  const files = new Set(paths);
  for (const file of paths)
    for (let end = file.indexOf('/'); ; end = file.indexOf('/', end + 1)) {
      const prefix = end === -1 ? file : file.slice(0, end);
      const seen = spelled.get(prefix.toLowerCase());
      if (seen === undefined) spelled.set(prefix.toLowerCase(), prefix);
      else if (seen !== prefix) return [seen, prefix];
      if (end === -1) break;
      if (files.has(prefix)) return [prefix, file];
    }
  return undefined;
}

/** The folder as the file system names it, or undefined when nothing is there yet. */
function existingFolder(folder) {
  const resolved = path.resolve(folder);
  const irregular = why => new OwnedFilesError('OWNED_FOLDER_IRREGULAR', `${resolved} ${why}. Nothing was written.`);
  let stat;
  try {
    stat = fs.statSync(resolved, { throwIfNoEntry: false });
  } catch (error) {
    throw irregular('cannot be reached (' + error.code + ')');
  }
  if (stat === undefined) {
    let link;
    try {
      link = fs.lstatSync(resolved, { throwIfNoEntry: false });
    } catch (error) {
      throw irregular('cannot be reached (' + error.code + ')');
    }
    if (link !== undefined) throw irregular('is a link that leads nowhere');
    return undefined;
  }
  if (!stat.isDirectory()) throw irregular('is not a folder');
  return fs.realpathSync(resolved);
}

/**
 * What `root` holds at a path below it: nothing, a regular file with its exact bytes, something a tool must not write
 * through, or the name under another spelling. Spelling is what the folder's own listing says, so a file system that
 * folds case never makes two paths one here.
 */
function prober(root) {
  const listings = new Map();
  const names = directory => {
    let found = listings.get(directory);
    if (found === undefined) listings.set(directory, (found = new Set(fs.readdirSync(directory))));
    return found;
  };
  const identity = file => fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
  return file => {
    const parts = file.split('/');
    let current = root;
    for (let index = 0; index < parts.length; index++) {
      const last = index === parts.length - 1;
      const next = path.join(current, parts[index]);
      const here = parts.slice(0, index + 1).join('/');
      if (!names(current).has(parts[index])) {
        // Not listed under this spelling. The file system may still answer for the name where it folds case or
        // composes characters: an entry of another spelling holds it then.
        const held = identity(next);
        if (held === undefined) return ABSENT;
        if (!last) return { kind: 'irregular', reason: here + ' exists under another spelling' };
        const holder =
          held.ino === 0n
            ? undefined
            : [...names(current)].find(name => {
                const other = identity(path.join(current, name));
                return other !== undefined && other.dev === held.dev && other.ino === held.ino;
              });
        return { kind: 'respelled', holder: holder && [...parts.slice(0, index), holder].join('/') };
      }
      const stat = fs.lstatSync(next);
      if (stat.isSymbolicLink()) return { kind: 'irregular', reason: here + ' is a symbolic link' };
      if (!last && !stat.isDirectory()) return { kind: 'irregular', reason: here + ' is not a folder' };
      if (last && !stat.isFile())
        return { kind: 'irregular', reason: here + (stat.isDirectory() ? ' is a folder' : ' is not a regular file') };
      current = next;
    }
    const found = fingerprintFile(root, file);
    return { kind: 'file', sha256: found.sha256, bytes: found.bytes };
  };
}

/** Every entry below a folder that is not itself a folder, by its path with forward slashes. Links are not followed. */
function entriesBelow(root) {
  const found = [];
  const visit = (directory, prefix) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) visit(path.join(directory, entry.name), prefix + entry.name + '/');
      else found.push({ path: prefix + entry.name, regular: entry.isFile() });
    }
  };
  visit(root, '');
  return found.sort((a, b) => byCodeUnit(a.path, b.path));
}

/**
 * The manifest `name` of `folder`, or null when there is none. Throws OWNED_MANIFEST_UNREADABLE when a manifest is
 * there and cannot be used: not a regular file, not JSON, another schema, another tool than `tool`, or rows that are
 * not rows of this schema. An unreadable manifest is never an absent one, since without it the tool would take its own
 * files for the user's and the user's for collisions.
 */
export function readOwned(folder, name, { tool } = {}) {
  const record = manifestName(name);
  const root = existingFolder(folder);
  if (root === undefined) return null;
  const file = path.join(root, record);
  const listed = fs.readdirSync(root).includes(record);
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!listed && stat === undefined) return null;
  const unreadable = why =>
    new OwnedFilesError(
      'OWNED_MANIFEST_UNREADABLE',
      `${file} is the record of the files written into this folder, and it cannot be used: ${why}. ` +
        'Nothing was written. Restore the file from version control, or repair it by hand.'
    );
  if (!listed) throw unreadable('the folder holds it under another spelling');
  if (stat.isSymbolicLink() || !stat.isFile()) throw unreadable('it is not a regular file');
  let value;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file)));
  } catch (error) {
    throw unreadable('it is not JSON (' + error.message + ')');
  }
  if (!isRecord(value)) throw unreadable('it is not an object');
  if (value.schema !== OWNED_SCHEMA)
    throw unreadable(`its schema is ${JSON.stringify(value.schema)}, and this tool reads ${OWNED_SCHEMA}`);
  if (typeof value.tool !== 'string' || value.tool === '') throw unreadable('it names no tool');
  if (tool !== undefined && value.tool !== tool) throw unreadable(`it is the record of ${value.tool}, not of ${tool}`);
  if (value.state !== 'writing' && value.state !== 'complete')
    throw unreadable('its state is neither "writing" nor "complete"');
  if (!isRecord(value.files)) throw unreadable('it has no "files" object');
  const files = new Map();
  for (const key of Object.keys(value.files).sort(byCodeUnit)) {
    if (!isLogical(key)) throw unreadable(`${JSON.stringify(key)} is not a path below the folder`);
    if (key === record) throw unreadable('it lists itself');
    const row = value.files[key];
    const confirmed =
      isRecord(row) &&
      typeof row.sha256 === 'string' &&
      /^[0-9a-f]{64}$/.test(row.sha256) &&
      Number.isSafeInteger(row.bytes) &&
      row.bytes >= 0;
    const claimed = isRecord(row) && row.sha256 === null && (row.bytes === null || row.bytes === undefined);
    if (confirmed) files.set(key, Object.freeze({ sha256: row.sha256, bytes: row.bytes }));
    else if (claimed && value.state === 'writing') files.set(key, CLAIMED);
    else throw unreadable(`the row of ${JSON.stringify(key)} is not a hash and a length`);
  }
  const twin = clash([...files.keys()]);
  if (twin) throw unreadable(`one folder cannot hold both ${twin[0]} and ${twin[1]}`);
  const manifest = Object.freeze({
    schema: OWNED_SCHEMA,
    tool: value.tool,
    state: value.state,
    source: isRecord(value.source) ? value.source : {},
    arguments: isRecord(value.arguments) ? value.arguments : {},
    files
  });
  MANIFESTS.add(manifest);
  return manifest;
}

/**
 * Sorts every path of the plan and of the manifest into one list of the decisions (see the table above) and touches
 * nothing. `files` gives the bytes of every path the run would write, as a Map or as pairs; `manifest` is what
 * `readOwned` gave.
 *
 * `legacy` serves a folder that an earlier version of the tool made before it kept a record, and counts only where
 * there is no manifest. `legacy.wrote(path)` says that the earlier version could have written the path, so a planned
 * path there is replaced without a record of its bytes. `legacy.removed(path)` says that the earlier version removed
 * such a file when no plan had it, so it is removed now. The decisions then carry `legacy.claimed`, the number of
 * files the folder held that the run took over or removed, and `legacy.untouched`, every other file of the folder.
 * Nothing outside the two answers is replaced or removed.
 *
 * The decisions also carry `record`: "complete" or "writing" as the manifest said, "legacy", or "none".
 */
export function planOwned(folder, manifest, files, { legacy } = {}) {
  if (manifest !== null && !MANIFESTS.has(manifest))
    throw new TypeError('A manifest of readOwned, or null, is required');
  const planned = new Map();
  for (const [file, bytes] of files) {
    logicalPath(file);
    if (!(bytes instanceof Uint8Array)) throw new TypeError('The bytes of ' + file + ' are required');
    if (planned.has(file)) throw new TypeError('Planned twice: ' + file);
    planned.set(file, bytes);
  }
  const paths = [...planned.keys()].sort(byCodeUnit);
  const twin = clash(paths);
  if (twin) throw new TypeError(`One folder cannot hold both ${twin[0]} and ${twin[1]}`);
  const previous = manifest === null ? new Map() : manifest.files;
  const interrupted = manifest !== null && manifest.state === 'writing';
  const claim = manifest === null && legacy ? legacy : undefined;
  const root = existingFolder(folder);
  const probe = root === undefined ? () => ABSENT : prober(root);
  const lists = {
    create: [],
    replace: [],
    replaceChanged: [],
    adopt: [],
    unchanged: [],
    remove: [],
    keepChanged: [],
    dropped: [],
    unfinished: [],
    collisions: [],
    irregular: []
  };
  // First the paths of the record that no plan has any more.
  for (const file of [...previous.keys()].sort(byCodeUnit)) {
    if (planned.has(file)) continue;
    const found = probe(file);
    if (found.kind === 'irregular') lists.irregular.push(Object.freeze({ path: file, reason: found.reason }));
    // Under another spelling the name is held by an entry the record does not describe: never removed through it.
    else if (found.kind !== 'file') lists.dropped.push(file);
    else if (found.sha256 === previous.get(file).sha256) lists.remove.push(file);
    else if (interrupted) lists.remove.push(file) && lists.unfinished.push(file);
    else lists.keepChanged.push(file);
  }
  // Without a record, what an earlier version of the tool would have removed itself.
  let claimed = 0;
  const untouched = [];
  if (claim !== undefined && root !== undefined)
    for (const entry of entriesBelow(root)) {
      if (planned.has(entry.path)) continue;
      if (entry.regular && isLogical(entry.path) && claim.removed(entry.path))
        claimed += lists.remove.push(entry.path) && 1;
      else untouched.push(entry.path);
    }
  const removing = new Set(lists.remove);
  const early = new Set();
  const record = new Map();
  for (const file of paths) {
    const wanted = Object.freeze({ sha256: sha256(planned.get(file)), bytes: planned.get(file).length });
    record.set(file, wanted);
    const row = previous.get(file);
    let found = probe(file);
    if (found.kind === 'respelled') {
      // The name is held under another spelling. Where the holder is a file this run removes, that removal comes
      // first and the name is then free; any other holder is not the tool's to rename.
      if (found.holder !== undefined && removing.has(found.holder)) early.add(found.holder);
      else
        lists.irregular.push(
          Object.freeze({ path: file, reason: 'exists as ' + (found.holder ?? 'another spelling') })
        );
      if (!early.has(found.holder)) continue;
      found = ABSENT;
    }
    if (found.kind === 'irregular') lists.irregular.push(Object.freeze({ path: file, reason: found.reason }));
    else if (found.kind === 'absent') lists.create.push(file);
    else if (row !== undefined) {
      if (found.sha256 === wanted.sha256) lists.unchanged.push(file);
      else if (found.sha256 === row.sha256) lists.replace.push(file);
      else if (interrupted) lists.replace.push(file) && lists.unfinished.push(file);
      else lists.replaceChanged.push(file);
    } else if (found.sha256 === wanted.sha256) claimed += lists.adopt.push(file) && 1;
    else if (claim?.wrote(file)) claimed += lists.replace.push(file) && 1;
    else lists.collisions.push(file);
  }
  lists.remove.sort(byCodeUnit);
  lists.unfinished.sort(byCodeUnit);
  lists.irregular.sort((a, b) => byCodeUnit(a.path, b.path));
  // The claim: the rows of the record this run still stands for, and every new path with its bytes unconfirmed. A
  // file kept because it was changed is released here already, so that a stopped run cannot take it back.
  const released = new Set([...lists.keepChanged, ...lists.dropped]);
  const claims = new Map();
  for (const [file, row] of previous) if (!released.has(file)) claims.set(file, row);
  for (const file of lists.adopt) claims.set(file, record.get(file));
  for (const file of [...lists.create, ...lists.replace, ...lists.remove])
    if (!claims.has(file)) claims.set(file, CLAIMED);
  const decisions = Object.freeze({
    record: manifest !== null ? manifest.state : claim !== undefined ? 'legacy' : 'none',
    ...Object.fromEntries(Object.entries(lists).map(([list, rows]) => [list, Object.freeze(rows)])),
    legacy: claim === undefined ? undefined : Object.freeze({ claimed, untouched: Object.freeze(untouched) })
  });
  PLANS.set(decisions, {
    requested: path.resolve(folder),
    root,
    planned,
    record,
    claims,
    early,
    writes: [...lists.create, ...lists.replace, ...lists.replaceChanged].sort(byCodeUnit),
    applied: false
  });
  return decisions;
}

/**
 * The refusal of decisions that hold a collision or an irregular path, naming every one, or undefined when the run may
 * go on. `hint` is a last line of the tool's own.
 */
export function refusalOf(decisions, hint = '') {
  if (decisions.collisions.length === 0 && decisions.irregular.length === 0) return undefined;
  const lines = ['Refused, and nothing was written.'];
  if (decisions.collisions.length > 0)
    lines.push(
      'These paths hold a file that the record does not list, with other bytes than the ones to write:',
      ...decisions.collisions.map(file => '  ' + file)
    );
  if (decisions.irregular.length > 0)
    lines.push(
      'These paths cannot be written or checked as regular files:',
      ...decisions.irregular.map(row => `  ${row.path}: ${row.reason}`)
    );
  if (hint) lines.push(hint);
  const error = new OwnedFilesError('OWNED_FILES_REFUSED', lines.join('\n'));
  error.decisions = decisions;
  return error;
}

const RENAME_ATTEMPTS = 10;
const RENAME_PAUSE_MS = 20;
const pauseFor = ms => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Renames a finished temporary file over the file it replaces. On Windows a scanner or an editor that holds the target
 * open for a moment fails the rename with EPERM, EACCES or EBUSY; there it is tried again, for about a second in all,
 * before the failure is given. `rename`, `platform` and `pause` are for tests.
 */
export function renameOver(from, to, { rename = fs.renameSync, platform = process.platform, pause = pauseFor } = {}) {
  for (let attempt = 1; ; attempt++)
    try {
      return rename(from, to);
    } catch (error) {
      if (platform !== 'win32' || attempt >= RENAME_ATTEMPTS || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code))
        throw error;
      pause(RENAME_PAUSE_MS * attempt);
    }
}

/** JSON on one line, with a space after each colon and comma, as the manifest writes a row. */
function inline(value) {
  if (Array.isArray(value)) return '[' + value.map(inline).join(', ') + ']';
  if (!isRecord(value)) return JSON.stringify(value);
  const rows = Object.keys(value).map(key => JSON.stringify(key) + ': ' + inline(value[key]));
  return rows.length === 0 ? '{}' : '{ ' + rows.join(', ') + ' }';
}

/** The manifest's text: two spaces of indentation, one row a file, LF and one final newline. */
function manifestText(head, state, files) {
  const rows = [...files]
    .sort(([a], [b]) => byCodeUnit(a, b))
    .map(([file, row]) => `    ${JSON.stringify(file)}: ${inline({ sha256: row.sha256, bytes: row.bytes })}`);
  return [
    '{',
    `  "schema": ${JSON.stringify(OWNED_SCHEMA)},`,
    `  "tool": ${JSON.stringify(head.tool)},`,
    `  "state": ${JSON.stringify(state)},`,
    `  "source": ${inline(head.source)},`,
    `  "arguments": ${inline(head.arguments)},`,
    rows.length === 0 ? '  "files": {}' : '  "files": {\n' + rows.join(',\n') + '\n  }',
    '}',
    ''
  ].join('\n');
}

/** Writes the manifest through a temporary file of this call's own and a rename, so a reader sees one or the other. */
function writeManifest(root, name, text) {
  const target = path.join(root, name);
  if (fs.lstatSync(target, { throwIfNoEntry: false })?.isFile() && fs.readFileSync(target, 'utf8') === text) return;
  const temporary = path.join(root, `${name}.${randomBytes(6).toString('hex')}.tmp`);
  const handle = fs.openSync(temporary, 'wx');
  try {
    try {
      fs.writeFileSync(handle, text);
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
    renameOver(temporary, target);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}

/**
 * Carries the decisions out in `folder`: claims every path in the manifest `name` with the state "writing", writes the
 * planned files, removes the files the decisions allow and the folders that emptied, and records what the folder now
 * holds of the tool's with the state "complete". Throws OWNED_FILES_REFUSED, before any write, when the decisions hold
 * a collision or an irregular path. `meta` gives the manifest's `tool`, `source` and `arguments`.
 *
 * An error half way is an interrupted run: nothing is repaired here, and the next run completes it from the claim.
 * `before(step, path)`, when given, is called ahead of the claim, of every write and removal and of the record. Tests
 * stop a run with it; no tool passes it.
 */
export function applyOwned(folder, name, decisions, meta, { before } = {}) {
  const plan = PLANS.get(decisions);
  if (plan === undefined) throw new TypeError('Decisions of planOwned are required');
  const refusal = refusalOf(decisions);
  if (refusal !== undefined) throw refusal;
  const record = manifestName(name);
  if (plan.planned.has(record)) throw new TypeError('The manifest does not list itself');
  if (!samePhysicalPath(path.resolve(folder), plan.requested))
    throw new TypeError('The decisions are for another folder');
  if (plan.applied) throw new TypeError('These decisions were carried out already');
  if (!isRecord(meta) || typeof meta.tool !== 'string' || meta.tool === '') throw new TypeError('The tool is required');
  const head = {
    tool: meta.tool,
    source: JSON.parse(JSON.stringify(meta.source ?? {})),
    arguments: JSON.parse(JSON.stringify(meta.arguments ?? {}))
  };
  if (!isRecord(head.source) || !isRecord(head.arguments)) throw new TypeError('Source and arguments are objects');
  plan.applied = true;
  fs.mkdirSync(folder, { recursive: true });
  const root = fs.realpathSync(folder);
  if (plan.root !== undefined && !samePhysicalPath(root, plan.root)) throw new TypeError('The folder was replaced');
  const remove = file => {
    before?.('remove', file);
    fs.unlinkSync(physical(root, file));
  };
  // A run with no file to write or remove has nothing to claim: its record is one rename.
  if (plan.writes.length > 0 || decisions.remove.length > 0) {
    before?.('claim', record);
    writeManifest(root, record, manifestText(head, 'writing', plan.claims));
  }
  // What holds a planned name under another spelling goes first, or the write would land in it.
  for (const file of decisions.remove) if (plan.early.has(file)) remove(file);
  for (const file of plan.writes) {
    before?.('write', file);
    fs.mkdirSync(path.dirname(physical(root, file)), { recursive: true });
    fs.writeFileSync(physical(root, file), plan.planned.get(file));
  }
  for (const file of decisions.remove) if (!plan.early.has(file)) remove(file);
  // Folders that held a removed file and hold nothing now go too, deepest first, and never recursively.
  const folders = new Set();
  for (const file of decisions.remove)
    for (let end = file.lastIndexOf('/'); end !== -1; end = file.lastIndexOf('/', end - 1))
      folders.add(file.slice(0, end));
  for (const emptied of [...folders].sort((a, b) => b.length - a.length || byCodeUnit(a, b)))
    try {
      if (fs.readdirSync(physical(root, emptied)).length === 0) fs.rmdirSync(physical(root, emptied));
    } catch (error) {
      // A folder that is gone, in use or filled again in the meantime stays as it is: leaving one is harmless.
      if (!['ENOENT', 'ENOTEMPTY', 'EEXIST', 'EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error;
    }
  before?.('record', record);
  writeManifest(root, record, manifestText(head, 'complete', plan.record));
}
