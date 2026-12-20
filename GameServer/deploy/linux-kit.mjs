// SPDX-License-Identifier: Apache-2.0
// Build on the target Linux architecture with trusted EGS and Node binaries.
// On receipt, authenticate inventory.json independently and check the hashes
// of bin/node and linux-kit.mjs with trusted tools BEFORE executing either.
// Keep the staging directory private and immutable through verification/install.
// Bootstrap example from that directory in a clean shell with trusted system
// sha256sum and jq. Supply digest over a separate authenticated channel.
//   set -eu
//   export PATH=/usr/bin:/bin
//   test ! -L bin && test ! -L inventory.json || exit 1
//   test "$(sha256sum < inventory.json | cut -d' ' -f1)" = "$digest"
//   for f in bin/node linux-kit.mjs; do
//     test -f "$f" && test ! -L "$f" || exit 1
//     want=$(jq -er --arg f "$f" '.files[$f]' inventory.json)
//     test "$(sha256sum < "$f" | cut -d' ' -f1)" = "$want"
//   done
//   env -i PATH="$PATH" ./bin/node ./linux-kit.mjs verify --dir . --digest "$digest"
// Only after success may the installation procedure run linux-host.mjs.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import { lstat, mkdir, open, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { parseArgs, promisify } from 'node:util';

const run = promisify(execFile);
const nodeVersion = '26.7.0';
const machines = { x64: 62, arm64: 183 };
const scripts = ['linux-kit.mjs', 'linux-host.mjs', 'linux-join.mjs'];
const binaries = ['bin/egs', 'bin/node'];
const digestPattern = /^[0-9a-f]{64}$/;
// Mirror project::collect(false) and Rules::load. Never copy a source tree.
const required = new Set([
  'game.json', 'worker.mjs', 'rules/index.ts', 'LICENSE', 'NOTICE',
  'third-party/robust-predicates-3.0.3.LICENSE', 'third-party/jsonc-parser-3.3.1.LICENSE',
  'public/play/index.html', 'public/play/style.css', 'public/play/main.mjs', 'public/play/board.mjs',
  'public/client/index.mjs', 'public/client/GameClient.mjs', 'public/client/scene.mjs',
  'public/client/engine.mjs'
]);

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function target() {
  check(process.platform === 'linux' && Object.hasOwn(machines, process.arch),
    'Use a native Linux x64 or arm64 build host or installation host');
}

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const jsonBytes = data => Buffer.from(JSON.stringify(data, null, 2) + '\n');
const compare = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));

async function realDirectory(path) {
  const root = resolve(path);
  check((await lstat(root)).isDirectory() && await realpath(root) === root, 'Expected a real directory');
  return root;
}

// Open only plain files. A Cargo executable can have a hard link in deps/,
// but no project member or delivered file may alias another file.
async function withFile(path, action, executableSource = false) {
  check((await lstat(path)).isFile() && await realpath(path) === path, 'Unsafe file path');
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    check(stat.isFile() && (executableSource || stat.nlink === 1), 'Expected an independent regular file');
    return await action(file, stat);
  } finally {
    await file.close();
  }
}

async function hashFile(path) {
  return withFile(path, async file => {
    const hash = createHash('sha256');
    for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk);
    return hash.digest('hex');
  });
}

async function checkElf(file) {
  const h = Buffer.alloc(64);
  const { bytesRead } = await file.read(h, 0, h.length, 0);
  check(bytesRead === h.length && h.subarray(0, 7).equals(Buffer.from([127, 69, 76, 70, 2, 1, 1]))
    && [0, 3].includes(h[7]) && [2, 3].includes(h.readUInt16LE(16))
    && h.readUInt16LE(18) === machines[process.arch] && h.readUInt32LE(20) === 1
    && h.readUInt16LE(52) === 64, 'Expected native Linux ELF64 executable');
}

function rulePath(path) {
  const parts = path.split('/');
  return parts[0] === 'rules' && parts.at(-1).endsWith('.ts')
    && parts.every(part => part && !part.startsWith('.') && !/[\\:\x00-\x1f\x7f\ufffd]/u.test(part)
      && part !== 'tests' && part !== 'node_modules');
}

async function manifest(project) {
  const bytes = await withFile(join(project, 'manifest.json'), file => file.readFile());
  const plan = JSON.parse(bytes);
  check(plan?.version === 1 && plan.protocol === 1 && plan.node === nodeVersion
    && typeof plan.egs === 'string' && /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/.test(plan.egs)
    && plan.files && typeof plan.files === 'object' && !Array.isArray(plan.files),
    'Invalid egs build manifest or Node version');
  const names = Object.keys(plan.files).sort(compare);
  check([...required].every(name => Object.hasOwn(plan.files, name)), 'Incomplete egs build manifest');
  for (const name of names) {
    check(required.has(name) || rulePath(name), 'Unexpected project path in manifest');
    check(typeof plan.files[name] === 'string' && digestPattern.test(plan.files[name]), 'Invalid project hash');
  }

  // Rust sorts the files map by UTF-8 bytes, but sorts rule PathBufs by
  // component. For example rules/a/x.ts precedes rules/a.ts in rulesHash.
  const pair = name => [name, plan.files[name]];
  const rules = names.filter(name => name === 'worker.mjs' || name.startsWith('rules/'));
  rules.sort((a, b) => compare(a.replaceAll('/', '\0'), b.replaceAll('/', '\0')));
  const files = Object.fromEntries(names.map(pair));
  const buildHash = sha(JSON.stringify(files));
  const rulesHash = sha(JSON.stringify(rules.map(pair)));
  // egs build writes a pretty, sorted serde_json map with a single final LF.
  // Reconstructing it also rejects duplicate keys and unknown fields.
  const expected = { buildHash, egs: plan.egs, files, node: nodeVersion, protocol: 1, rulesHash, version: 1 };
  check(bytes.equals(jsonBytes(expected)), 'Deployment manifest mismatch');
  return { bytes, names, plan };
}

// Reject extra entries, including empty directories, special files and links.
// Each parent is checked before descending. Never trust paths in inventory.json.
async function checkTree(root, names) {
  const entries = new Map([['.', true]]);
  for (const name of names) {
    entries.set(name, false);
    for (let parent = dirname(name); parent !== '.'; parent = dirname(parent)) {
      check(entries.get(parent) !== false, 'Conflicting inventory paths');
      entries.set(parent, true);
    }
  }
  const pending = ['.'];
  while (pending.length) {
    const name = pending.pop();
    const path = join(root, name);
    check(entries.has(name), 'Unexpected kit entry');
    const isDirectory = entries.get(name);
    entries.delete(name);
    const stat = await lstat(path);
    check(!(stat.mode & 0o7022), 'Unsafe kit permissions');
    if (isDirectory) {
      check(stat.isDirectory(), 'Expected a kit directory');
      for (const child of await readdir(path)) pending.push(join(name, child));
    } else {
      check(stat.isFile() && stat.nlink === 1, 'Unexpected link or non-file in kit');
      check(binaries.includes(name) ? (stat.mode & 0o100) : !(stat.mode & 0o111), 'Wrong executable mode');
    }
  }
  check(entries.size === 0, 'Missing kit entry');
}

async function inventory(root, sealed) {
  const project = await realDirectory(join(root, 'project'));
  const { bytes, names, plan } = await manifest(project);
  const paths = [...binaries, ...scripts, 'project/manifest.json', ...names.map(name => 'project/' + name)];
  await checkTree(root, sealed ? [...paths, 'inventory.json'] : paths);
  for (const path of binaries) await withFile(join(root, path), checkElf);
  const files = {};
  for (const path of paths.sort(compare)) files[path] = await hashFile(join(root, path));
  check(files['project/manifest.json'] === sha(bytes), 'Manifest changed during verification');
  for (const name of names) {
    check(files['project/' + name] === plan.files[name], 'Project file hash mismatch');
  }
  const game = await withFile(join(project, 'game.json'), async file => JSON.parse(await file.readFile()));
  check(game?.version === 1 && typeof game.game === 'string' && game.game
    && game.config && typeof game.config === 'object' && !Array.isArray(game.config), 'Invalid game.json');
  const { egs, node, buildHash, rulesHash } = plan;
  return { version: 1, platform: 'linux', arch: process.arch, egs, node, buildHash, rulesHash, files };
}

// The caller supplies the separately authenticated SHA-256 of inventory.json.
// This path never launches a program, imports a bundled module or loads rules.
export async function verifyKit(directory, digest) {
  target();
  check(typeof digest === 'string' && digestPattern.test(digest), 'Expected a trusted SHA-256 digest');
  const root = await realDirectory(directory);
  check(await hashFile(join(root, 'inventory.json')) === digest, 'Inventory digest mismatch');
  const result = await inventory(root, true);
  check(sha(jsonBytes(result)) === digest, 'Kit contents differ from trusted inventory');
  return result;
}

async function copy(source, destination, binary = false) {
  await withFile(resolve(source), async file => {
    if (binary) await checkElf(file);
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    await pipeline(file.createReadStream({ start: 0 }), createWriteStream(destination, {
      flags: 'wx', mode: binary ? 0o700 : 0o600
    }));
  }, binary);
}

async function versions(root, egs) {
  const bin = join(root, 'bin');
  const probe = async (name, args, expected) => {
    const { stdout } = await run(join(bin, name), args, {
      cwd: root, env: { PATH: bin, LANG: 'C' }, timeout: 10_000, killSignal: 'SIGKILL', maxBuffer: 4096
    }).catch(() => { throw new Error('Failed to probe bundled ' + name); });
    check(stdout.trim() === expected, 'Incompatible ' + name + ' version or platform');
  };
  await probe('node', ['-p', '[process.platform,process.arch,process.versions.node].join("/")'],
    'linux/' + process.arch + '/' + nodeVersion);
  await probe('egs', ['--version'], 'egret-game-server ' + egs);
}

// An extra .ts file changes Rules::load even if someone left the old manifest.
// Ignore unrelated files outside the manifest, never copy them.
async function checkRules(project, files) {
  const pending = ['rules'];
  while (pending.length) {
    const relative = pending.pop();
    const dir = await realDirectory(join(project, relative));
    for (const item of await readdir(dir, { withFileTypes: true })) {
      const path = join(relative, item.name);
      check(!item.isSymbolicLink() && !item.name.includes('\\'), 'Unsafe rules path');
      if (item.isDirectory() && item.name !== 'tests') pending.push(path);
      if (item.isFile() && item.name.endsWith('.ts')) {
        check(Object.hasOwn(files, path), 'Unlisted TypeScript rule');
      }
    }
  }
}

async function pack({ binary, node, project, out }) {
  target();
  const source = await realDirectory(project);
  const { bytes, names, plan } = await manifest(source);
  await checkRules(source, plan.files);
  const root = resolve(out);
  await realDirectory(dirname(root));
  check(!root.startsWith(source + sep), 'Choose an output outside the project');
  // Exclusive creation is outside the cleanup block. Never overlay a kit.
  await mkdir(root, { mode: 0o700 });
  const created = await lstat(root, { bigint: true });
  try {
    await copy(binary, join(root, 'bin/egs'), true);
    await copy(node, join(root, 'bin/node'), true);
    await versions(root, plan.egs);
    for (const name of scripts) await copy(join(import.meta.dirname, name), join(root, name));
    for (const name of names) await copy(join(source, name), join(root, 'project', name));
    await writeFile(join(root, 'project/manifest.json'), bytes, { flag: 'wx', mode: 0o600 });
    const data = jsonBytes(await inventory(root, false));
    await writeFile(join(root, 'inventory.json'), data, { flag: 'wx', mode: 0o600 });
    return { digest: sha(data), arch: process.arch, egs: plan.egs, node: nodeVersion, buildHash: plan.buildHash };
  } catch (error) {
    const current = await lstat(root, { bigint: true }).catch(() => null);
    if (current?.isDirectory() && current.dev === created.dev && current.ino === created.ino) {
      await rm(root, { recursive: true, force: true });
    }
    throw error;
  }
}

async function main([command, ...args]) {
  const usage = 'pack --binary EGS --node NODE --project BUILD --out NEW_DIR | verify --dir KIT --digest SHA256';
  check(command === 'pack' || command === 'verify', usage);
  const keys = command === 'pack' ? ['binary', 'node', 'project', 'out'] : ['dir', 'digest'];
  const options = Object.fromEntries(keys.map(name => [name, { type: 'string', multiple: true }]));
  const { values } = parseArgs({ args, options });
  check(keys.every(key => values[key]?.length === 1 && values[key][0]), usage);
  const input = Object.fromEntries(keys.map(key => [key, values[key][0]]));
  if (command === 'pack') return pack(input);
  const { arch, egs, node, buildHash } = await verifyKit(input.dir, input.digest);
  return { digest: input.digest, arch, egs, node, buildHash };
}

if (import.meta.main) {
  try {
    console.log(JSON.stringify(await main(process.argv.slice(2))));
  } catch (error) {
    console.error('linux-kit:', error instanceof SyntaxError ? 'Invalid project JSON' : error.message);
    process.exitCode = 1;
  }
}
