// SPDX-License-Identifier: Apache-2.0
// Package a committed CLI source tree. Compilers, dependencies and build products stay local.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprintFile, logicalPath, ownerRelativePath, samePhysicalPath } from '../../tools/lib/file-identity.mjs';

const required = [
  '.cargo/config.toml', 'LICENSE', 'NOTICE', 'third-party/robust-predicates-3.0.3.LICENSE',
  'third-party/jsonc-parser-3.3.1.LICENSE', 'Wing/vendor/egret2d/egret2d.mjs',
  'Wing/vendor/egret2d/README.md', 'Wing/vendor/egret2d/README.zh-CN.md', 'tools/lib/file-identity.mjs'
];
const data = new Set([
  'GameServer/.gitignore', 'GameServer/deploy/Dockerfile', 'GameServer/deploy/Dockerfile.dockerignore',
  'GameServer/deploy/compose.yaml', 'GameServer/Cargo.lock', 'GameServer/Cargo.toml',
  'GameServer/compute/Cargo.lock', 'GameServer/compute/Cargo.toml', 'GameServer/game.json',
  'GameServer/native/network-profile.json', 'GameServer/native/project.json',
  // Admit the playable example by exact name. Recordings and local projects stay private.
  'GameServer/examples/table-rotation/README.md', 'GameServer/examples/table-rotation/README.zh-CN.md',
  'GameServer/examples/table-rotation/table.mjs', 'GameServer/examples/table-rotation/quest.mjs',
  'GameServer/examples/table-rotation/demo.mjs',
  'GameServer/examples/referee/quest.ts', 'GameServer/examples/referee/game.json',
  'GameServer/examples/tiles/check-turn.mjs', 'GameServer/examples/tiles/index.html',
  'GameServer/examples/tiles/install.mjs', 'GameServer/examples/tiles/main.mjs',
  'GameServer/examples/tiles/quest.ts', 'GameServer/examples/tiles/style.css',
  'GameServer/deploy/recovery.json', 'GameServer/deploy/recovery-m3.json',
  'GameServer/deploy/recovery-current.json', 'GameServer/deploy/recovery-precheck.json'
]);
const guides = /^(?:MILESTONES|README|authoring\/AGENTS|deploy\/(?:README|postgres-failover|verification)|docs\/(?:agent-workflow|compute-and-models|dependencies|density|design|multiplayer|player-services|quest|live-lobby|referee|stability|stateless-rules|table-generations|world|world-evaluation)|examples\/lobby\/README|extensions\/README|release\/(?:README|study)|wing\/README)(?:\.zh-CN)?\.md$/;
const code = /^(?:worker\.mjs|(?:client|compute|deploy|examples\/lobby|extensions|native|play|release|rules|src|storage|tests|wing)\/[a-zA-Z0-9_./-]+\.(?:rs|sql|ts|mts|mjs|html|css))$/;

export function acceptsSource(path) {
  if (required.includes(path) || data.has(path)) return true;
  if (!path.startsWith('GameServer/') || /\/(?:\.|target\/|node_modules\/|dist\/|work\/|generation\/)/i.test(path)) return false;
  const name = path.slice('GameServer/'.length);
  return guides.test(name) || code.test(name);
}

export function createSourceKit(repository, output) {
  const root = realpathSync(repository);
  const git = args => execFileSync('git', args, { cwd: root, maxBuffer: 32 * 1024 * 1024 });
  if (!samePhysicalPath(root, realpathSync(git(['rev-parse', '--show-toplevel']).toString().trim()))) {
    throw new Error('Run from the repository root');
  }
  const commit = git(['rev-parse', '--verify', 'HEAD^{commit}']).toString().trim();
  const paths = [...required, 'GameServer'];
  const rows = git(['ls-tree', '-rz', '--full-tree', commit, '--', ...paths]).toString().split('\0').filter(Boolean);
  const entries = new Map();
  const names = rows.map(row => {
    const [, mode, id, path] = /^(100(?:644|755)) blob ([0-9a-f]+)\t(.+)$/.exec(row) ?? [];
    if (!mode) throw new Error('Source kits accept regular files only');
    logicalPath(path);
    if (!acceptsSource(path)) {
      throw new Error('Review the additional source path ' + path);
    }
    entries.set(path, id);
    return path;
  });
  for (const name of [...required, 'GameServer/Cargo.lock', 'GameServer/Cargo.toml', 'GameServer/game.json',
    'GameServer/src/main.rs', 'GameServer/release/kit.mjs', 'GameServer/release/study.mjs']) {
    if (!names.includes(name)) throw new Error('Missing source ' + name);
  }
  const bytes = git(['archive', '--format=tar.gz', commit, '--', ...paths]);
  // Compare every archive member to its Git object, even when the checkout has pending edits.
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'egs-kit-')));
  try {
    execFileSync('tar', ['-xzf', '-', '-C', scratch], { input: bytes });
    for (const entry of readdirSync(scratch, { recursive: true, withFileTypes: true })) {
      if (entry.isDirectory()) continue;
      const name = ownerRelativePath(scratch, join(entry.parentPath, entry.name));
      const identity = fingerprintFile(scratch, name);
      if (identity.bytes > 2 * 1024 * 1024) throw new Error('Review large source ' + name);
      const original = git(['cat-file', 'blob', entries.get(name)]);
      if (createHash('sha256').update(original).digest('hex') !== identity.sha256) {
        throw new Error('Archive differs from commit at ' + name);
      }
      entries.delete(name);
    }
    if (entries.size) throw new Error('Archive omitted a committed source');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const dir = realpathSync(dirname(resolve(output)));
  const target = join(dir, ownerRelativePath(dirname(resolve(output)), resolve(output)));
  if (!target.endsWith('.tar.gz')) throw new Error('Expected a new .tar.gz file');
  writeFileSync(target, bytes, { flag: 'wx', mode: 0o600 });
  return { format: 1, commit, files: names.length, bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex') };
}

if (import.meta.main) {
  if (process.argv.length !== 3) throw new Error('Expected one output file');
  console.log(JSON.stringify(createSourceKit(fileURLToPath(new URL('../../', import.meta.url)), process.argv[2])));
}
