// SPDX-License-Identifier: Apache-2.0
// One reversible intent per physical project. Its cursor and bytes move in the same SQLite transaction as the receipt.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';
import { commitProjectSync, projectBytes, readLedger } from './commit.mjs';

/** The most an edit may take as it is kept, and as its files are. */
const maxBytes = 8 * 1024 * 1024;
const maxRead = 128 * 1024 * 1024;
const maxFiles = 256;
const conflict = () => {
  throw Object.assign(new Error('游戏在这之后又改过，不能一起撤销或重做了。现在的内容没有动，刷新后再看一眼。'), {
    status: 409,
    code: 'PROJECT_CONFLICT'
  });
};
const same = (one, other) => one === other || (one !== null && other !== null && one.equals(other));
const seal = text => createHash('sha256').update(text).digest('hex');

const PACKED = 'br:';

/**
 * What an edit changed, as kept: the bytes each file had first and last, `[file, [first, last]]`, null where there was
 * none, compressed. A game's history holds its whole source for each version, and an edit changes that file too: kept
 * as it was, a game of 300 KB had no way back from its eighth version on.
 */
function pack(items) {
  const index = [...items].map(([file, pair]) => [file, pair.map(bytes => bytes?.length ?? null)]);
  const bytes = [...items.values()].flat().filter(part => part !== null);
  const raw = Buffer.concat([Buffer.from(JSON.stringify(index) + '\n'), ...bytes]);
  const params = {
    [constants.BROTLI_PARAM_QUALITY]: 5,
    [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS
  };
  return PACKED + brotliCompressSync(raw, { params }).toString('base64');
}

/** What `pack` kept; Wing 1.6 and earlier kept a list with the bytes of each file in Base64. */
function unpacked(data) {
  if (!data.startsWith(PACKED)) {
    const decode = value => (value === null ? null : Buffer.from(value, 'base64'));
    return new Map(JSON.parse(data).map(([file, pair]) => [file, pair.map(decode)]));
  }
  const raw = brotliDecompressSync(Buffer.from(data.slice(PACKED.length), 'base64'), { maxOutputLength: 2 * maxRead });
  let at = raw.indexOf(10) + 1;
  return new Map(
    JSON.parse(raw.toString('utf8', 0, at)).map(([file, pair]) => [
      file,
      pair.map(length => (length === null ? null : raw.subarray(at, (at += length))))
    ])
  );
}

// A later level may use a computed path to a new asset. Require the complete authored tree
// to match the corresponding side, including newly created files, rather than guessing imports.
// Wing's private output, installed dependencies, VCS data and the design folder, whose pictures no game loads and
// nothing ships, are not game inputs. Actual changed
// files under .wing (journal, history) still require byte-for-byte equality at commit. Wing 1.6 and earlier counted the
// design folder, and an edit it recorded is still told by that proof (`whole`). Without `contents`, the files are told
// by their size and time alone, which says whether any was written since.
export function agentInputProof(dir, { whole = false, contents = true } = {}) {
  const hash = createHash('sha256');
  let entries = 4096,
    remaining = 32 * 1024 * 1024;
  function visit(base, sub) {
    for (const name of fs.readdirSync(base).sort()) {
      if (!sub && (['.git', 'node_modules'].includes(name) || (name === 'design' && !whole))) continue;
      // The inverse also writes private history, journals and the records of unread documents. Watch those
      // files for the undo button without changing the proof recorded for an edit.
      if (sub === '.wing/' && !['pins.json', 'bible.md'].includes(name)) {
        if (contents || !['revisions.json', 'journal.md', 'unread'].includes(name)) continue;
      }
      if (--entries < 0) return false;
      const file = path.join(base, name);
      const info = fs.lstatSync(file);
      const relative = sub + name;
      if (info.isDirectory()) {
        if (!visit(file, relative + '/')) return false;
      } else {
        if (!info.isFile() || info.nlink !== 1 || (contents && (remaining -= info.size) < 0)) return false;
        if (!contents) {
          hash.update(JSON.stringify([relative, info.size, info.mtimeMs, info.ctimeMs, info.ino]));
          continue;
        }
        const bytes = fs.readFileSync(file);
        if (bytes.length !== info.size) return false;
        hash.update(JSON.stringify([relative, bytes.length])).update(bytes);
      }
    }
    return true;
  }
  try {
    return visit(dir, '') ? hash.digest('hex') : null;
  } catch {
    return null;
  }
}

/** Whether the game in `dir` is the one `proof` was taken of. */
const proves = (dir, proof) => agentInputProof(dir) === proof || agentInputProof(dir, { whole: true }) === proof;

function latest(db, full = false) {
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='agent_change'").get()) return null;
  return (
    db
      .prepare(
        'SELECT ' +
          (full ? '*' : 'id,seq,direction,files') +
          ' FROM agent_change WHERE seq=(SELECT max(seq) FROM operations)'
      )
      .get() ?? null
  );
}

function unpack(row) {
  if (!row || seal(JSON.stringify([row.id, row.original, row.edited, row.data])) !== row.digest) conflict();
  return unpacked(row.data);
}

/** What was found of each game's last change, by the state of its files then. */
const found = new Map();

/** Whether `row`, the last change of the game in `dir`, still has the game as it left it, to be taken back or redone. */
function stands(dir, db, { id, seq, direction }) {
  // The proof deliberately skips private history and journals. When the inverse itself writes them, their
  // fingerprints must still invalidate this cache. An unavailable proof cannot form a reusable cache key.
  const tree = agentInputProof(dir, { whole: true, contents: false });
  const state = JSON.stringify([id, seq, direction, tree]);
  if (!tree || found.get(dir)?.state !== state) {
    let still = false;
    try {
      const row = latest(db, true);
      const undo = row.direction === 'undo';
      still =
        proves(dir, undo ? row.edited : row.original) &&
        [...unpack(row)].every(([file, [first, last]]) => same(projectBytes(dir, file), undo ? last : first));
    } catch {}
    found.set(dir, { state, still });
  }
  return found.get(dir).still;
}

/**
 * The last change an agent made to the game in `dir`, to be undone, or redone, in one go; null when there is none, or
 * when the game was changed since: the button had stayed, and every press of it was refused.
 */
export function agentChange(dir) {
  return readLedger(dir, db => {
    const row = latest(db);
    return row && stands(dir, db, row)
      ? { operationId: row.id, seq: row.seq, direction: row.direction, files: JSON.parse(row.files) }
      : null;
  });
}

export function commitAgentEdit(dir, { agentIntent = {}, inputProof, ...plan }) {
  const id = (agentIntent.id ??= randomUUID());
  let original, items;
  const result = commitProjectSync(dir, {
    ...plan,
    ledger: {
      before(db, rows) {
        if (rows.length > maxFiles) return;
        const current = agentInputProof(dir);
        // Concurrent additions can already refer to a picture that the Studio pass is about
        // to introduce. Merge independent edits, but never offer an unsafe inverse.
        if (!current || (inputProof !== undefined && inputProof !== current)) return;
        original = current;
        items = new Map();
        if (agentIntent.studioSeq !== undefined) {
          const last = latest(db, true);
          if (
            !last ||
            last.id !== id ||
            last.seq !== agentIntent.studioSeq ||
            last.direction !== 'undo' ||
            last.edited !== current
          ) {
            items = null;
            return;
          }
          original = last.original;
          items = unpack(last);
        }
        let size = 0;
        for (const { file, previous, candidate } of rows) {
          size += (previous?.length ?? 0) + (candidate?.length ?? 0);
          if (size > maxRead) {
            items = null;
            return;
          }
          const from = previous ?? null;
          const to = candidate ?? null;
          const prior = items.get(file);
          if (prior && !same(prior[1], from)) {
            items = null;
            return;
          }
          const first = prior ? prior[0] : from;
          if (same(first, to)) items.delete(file);
          else items.set(file, [first, to]);
        }
      },
      after(db, seq) {
        db.exec(
          'CREATE TABLE IF NOT EXISTS agent_change (id TEXT, seq INTEGER, direction TEXT, files TEXT, original TEXT, edited TEXT, data TEXT, digest TEXT); DELETE FROM agent_change;'
        );
        if (!items?.size || items.size > maxFiles) return;
        const data = pack(items);
        if (data.length > Math.ceil((maxBytes * 4) / 3)) return;
        const edited = agentInputProof(dir);
        if (!edited) return;
        const digest = seal(JSON.stringify([id, original, edited, data]));
        db.prepare("INSERT INTO agent_change VALUES(?,?,'undo',?,?,?,?,?)").run(
          id,
          seq,
          JSON.stringify([...items.keys()].sort()),
          original,
          edited,
          data,
          digest
        );
      }
    }
  });
  if (plan.kind === 'studio') agentIntent.studioSeq = result.seq;
  return result;
}

export function applyAgentChange(dir, request, verify) {
  const matches = row =>
    row && row.id === request?.operationId && row.direction === request.direction && row.seq === request.seq;
  const row = readLedger(dir, db => latest(db, true));
  if (!matches(row)) conflict();
  const inverse = row.direction === 'undo';
  const changes = Object.create(null);
  for (const [file, [first, last]] of unpack(row)) {
    changes[file] = { before: inverse ? last : first, after: inverse ? first : last };
  }
  commitProjectSync(dir, {
    kind: 'agent-' + row.direction,
    key: row.id,
    changes,
    verify,
    ledger: {
      before(db) {
        const active = latest(db, true);
        if (!matches(active) || active.digest !== row.digest || !proves(dir, inverse ? row.edited : row.original))
          conflict();
      },
      after(db, seq) {
        if (!proves(dir, inverse ? row.original : row.edited)) conflict();
        db.prepare('UPDATE agent_change SET seq=?, direction=?').run(seq, inverse ? 'redo' : 'undo');
      }
    }
  });
  return agentChange(dir);
}
