// SPDX-License-Identifier: Apache-2.0
// node /path/to/tiles/install.mjs <fresh-eight-seat-quest> <new-directory>
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync,
  readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const replacements = new Map([
  ['rules/quest.ts', 'quest.ts'], ['rules/tests/rules.test.mjs', 'check-turn.mjs'], ['play/main.mjs', 'main.mjs'],
  ['play/index.html', 'index.html'], ['play/style.css', 'style.css']
]);
const required = [
  ...replacements.keys(), 'game.json', 'worker.mjs', 'play/board.mjs',
  'AGENTS.md', 'AGENTS.zh-CN.md', 'CLAUDE.md', 'LICENSE', 'NOTICE',
  'third-party/robust-predicates-3.0.3.LICENSE', 'third-party/jsonc-parser-3.3.1.LICENSE',
  'client/index.mjs', 'client/index.d.mts', 'client/GameClient.mjs', 'client/engine.mjs',
  'client/scene.mjs', 'client/scene.d.mts', 'client/native.mjs', 'client/native.d.mts',
  'rules/index.ts', 'rules/input.ts', 'rules/GameRules.ts', 'rules/questDesign.ts',
  'rules/buzzer.ts', 'rules/dribble.ts', 'rules/firefly.ts', 'rules/fireflyCounts.ts',
  'rules/agents/quest.ts', 'rules/agents/firefly.ts'
];
const cloud = ['client/cloud.mjs', 'client/cloud.d.mts', 'client/cloud-native.mjs', 'client/cloud-native.d.mts'];
const directories = ['client', 'play', 'rules', 'rules/agents', 'rules/tests', 'third-party'];

class InstallError extends Error {}
function check(condition, message) {
  if (!condition) throw new InstallError(message);
}

// Resolve existing parents component by component. Never follow a link, including a junction.
function directory(path) {
  const root = parse(path).root;
  let current = root;
  for (const name of path.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, name);
    check(lstatSync(current).isDirectory() && relative(current, realpathSync.native(current)) === '',
      'Use real directories without links.');
  }
  return path;
}

function argument(value) {
  check(value && !/^[\\/]{2}|^[a-z]:(?![\\/])/i.test(value) &&
    !value.slice(parse(value).root.length).split(/[\\/]/).some(name =>
      name === '..' || name.includes(':') || (name !== '.' && /[. ]$/.test(name))),
    'Use a local path without traversal or aliases.');
  return resolve(value);
}

function read(path) {
  const before = lstatSync(path, { bigint: true });
  check(before.isFile() && before.nlink === 1n, 'Only regular unlinked files are accepted.');
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = fstatSync(fd, { bigint: true });
    check(opened.isFile() && opened.dev === before.dev && opened.ino === before.ino && opened.nlink === 1n,
      'A source file changed during installation.');
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function manifest(bytes) {
  const game = JSON.parse(bytes.toString('utf8'));
  const config = game?.config;
  check(game?.version === 1 && game.game === 'quest' && Object.keys(game).length === 3 &&
    config?.playerCount === 8 && config.targetScore === 7 &&
    Object.keys(config).every(key => ['playerCount', 'targetScore', 'fullRounds', 'minPlayers', 'teamCount'].includes(key)) &&
    (!Object.hasOwn(config, 'fullRounds') || config.fullRounds === true) &&
    (!Object.hasOwn(config, 'teamCount') || config.teamCount === 0) &&
    (!Object.hasOwn(config, 'minPlayers') ||
      (Number.isInteger(config.minPlayers) && config.minPlayers >= 2 && config.minPlayers <= 8)),
    'Expected a fresh Quest template created with --players 8 and no design.');
  return JSON.stringify({ version: 1, game: 'quest', config: {
    playerCount: 8, minPlayers: 8, teamCount: 0, fullRounds: true, turnLimit: 16, targetScore: 7,
    turnActionV1: { name: 'place', field: 'cell', minimum: 0, maximum: 15, counter: 'round', tickMs: 100 }
  } }, null, 2) + '\n';
}

function install(source, destination) {
  const root = directory(argument(source)), output = argument(destination);
  directory(dirname(output));
  const child = relative(root, output);
  check(child.startsWith('..' + sep) || child === '..' || parse(child).root,
    'The destination must be outside the source.');
  check(!lstatSync(output, { throwIfNoEntry: false }), 'Destination already exists.');

  // Validate the entire editable project before reserving the output. Never execute source code.
  const files = new Map();
  for (const folder of ['', ...directories]) {
    const path = directory(join(root, folder));
    for (const name of readdirSync(path)) {
      const key = folder ? folder + '/' + name : name;
      if (directories.includes(key)) continue;
      check(required.includes(key) || cloud.includes(key), 'Unexpected project entry. Use a clean template.');
      files.set(key, read(join(path, name)));
    }
  }
  check(required.every(name => files.has(name)) && (!cloud.some(name => files.has(name)) ||
    cloud.every(name => files.has(name))), 'Incomplete Quest project.');
  files.set('game.json', manifest(files.get('game.json')));
  const example = directory(dirname(fileURLToPath(import.meta.url)));
  for (const [key, name] of replacements) files.set(key, read(join(example, name)));

  mkdirSync(output, { mode: 0o700 });
  for (const folder of directories) mkdirSync(join(output, folder));
  for (const [name, bytes] of files) {
    const path = join(output, name);
    directory(dirname(path));
    writeFileSync(path, bytes, { flag: 'wx' });
  }
}

try {
  check(process.argv.length === 4, 'Usage: node install.mjs <source> <dest>');
  install(process.argv[2], process.argv[3]);
  console.log('星桥已安装 · Starspan installed. Run EGS from the new project directory.');
} catch (error) {
  // Never echo JSON fragments, private filenames or operating system paths.
  console.error(error instanceof InstallError ? error.message : 'Cannot install. Check the source and destination.');
  process.exitCode = 1;
}
