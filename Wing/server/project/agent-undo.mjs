// SPDX-License-Identifier: Apache-2.0
// One reversible intent per physical project. Its cursor and bytes move in the same SQLite transaction as the receipt.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { commitProjectSync, readLedger } from './commit.mjs';

const maxBytes = 8 * 1024 * 1024;
const maxFiles = 256;
const conflict = () => {
  throw Object.assign(new Error('工程已变化，无法安全地整组撤销或重做。请保留当前内容并重新检查差异。'), {
    status: 409,
    code: 'PROJECT_CONFLICT'
  });
};
const encode = bytes => (bytes === null ? null : Buffer.from(bytes).toString('base64'));
const decode = value => (value === null ? null : Buffer.from(value, 'base64'));
const seal = text => createHash('sha256').update(text).digest('hex');

// A later level may use a computed path to a new asset. Require the complete authored tree
// to match the corresponding side, including newly created files, rather than guessing imports.
// Wing's private output, installed dependencies and VCS data are not game inputs. Actual changed
// files under .wing (journal, history) still require byte-for-byte equality at commit.
export function agentInputProof(dir) {
  const hash = createHash('sha256');
  let entries = 4096,
    remaining = 32 * 1024 * 1024;
  function visit(base, sub) {
    for (const name of fs.readdirSync(base).sort()) {
      if (!sub && ['.git', 'node_modules'].includes(name)) continue;
      if (sub === '.wing/' && !['pins.json', 'bible.md'].includes(name)) continue;
      if (--entries < 0) return false;
      const file = path.join(base, name);
      const info = fs.lstatSync(file);
      const relative = sub + name;
      if (info.isDirectory()) {
        if (!visit(file, relative + '/')) return false;
      } else {
        if (!info.isFile() || info.nlink !== 1 || (remaining -= info.size) < 0) return false;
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

export function agentChange(dir) {
  return readLedger(dir, db => {
    const row = latest(db);
    return row ? { operationId: row.id, seq: row.seq, direction: row.direction, files: JSON.parse(row.files) } : null;
  });
}

function unpack(row) {
  if (!row || seal(JSON.stringify([row.id, row.original, row.edited, row.data])) !== row.digest) conflict();
  return new Map(JSON.parse(row.data));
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
          if (size > maxBytes) {
            items = null;
            return;
          }
          const from = encode(previous);
          const to = encode(candidate);
          const prior = items.get(file);
          if (prior && prior[1] !== from) {
            items = null;
            return;
          }
          const first = prior ? prior[0] : from;
          if (first === to) items.delete(file);
          else items.set(file, [first, to]);
        }
      },
      after(db, seq) {
        db.exec(
          'CREATE TABLE IF NOT EXISTS agent_change (id TEXT, seq INTEGER, direction TEXT, files TEXT, original TEXT, edited TEXT, data TEXT, digest TEXT); DELETE FROM agent_change;'
        );
        if (!items?.size || items.size > maxFiles) return;
        const data = JSON.stringify([...items]);
        if (Buffer.byteLength(data) > Math.ceil((maxBytes * 4) / 3)) return;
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
    changes[file] = { before: decode(inverse ? last : first), after: decode(inverse ? first : last) };
  }
  commitProjectSync(dir, {
    kind: 'agent-' + row.direction,
    key: row.id,
    changes,
    verify,
    ledger: {
      before(db) {
        const active = latest(db, true);
        if (
          !matches(active) ||
          active.digest !== row.digest ||
          agentInputProof(dir) !== (inverse ? row.edited : row.original)
        )
          conflict();
      },
      after(db, seq) {
        if (agentInputProof(dir) !== (inverse ? row.original : row.edited)) conflict();
        db.prepare('UPDATE agent_change SET seq=?, direction=?').run(seq, inverse ? 'redo' : 'undo');
      }
    }
  });
  return agentChange(dir);
}
