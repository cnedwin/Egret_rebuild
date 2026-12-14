// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, inspectProject } from './egret-guide.mjs';

const read = file => fs.readFileSync(path.join(ROOT, file));
const present = file => fs.lstatSync(file, { throwIfNoEntry: false });
const version = JSON.parse(read('engine-version.json')).version;

function instructions() {
  return [
    '# Building this game with Egret',
    '',
    'Use the installed game version. The offline reference is Egret ' +
      version +
      '. Read .egret/llms.txt for API names.',
    'From the project root run `node .egret/tools/guide-cli.mjs --card first-playable-world` before designing the opening.',
    'Search by error, intent or API name with `node .egret/tools/guide-cli.mjs "game.touchButton" --budget 800`.',
    'For a genre run `node .egret/tools/guide-cli.mjs --area genre "side scroller"`.',
    'List real examples with `node .egret/tools/guide-cli.mjs --cases`. For polish, query `--phase content` with `--genre driving` or your genre.',
    'Use `node .egret/tools/guide-cli.mjs --case "云灯守望"` for an example with source links.',
    'Use a single appropriate recipe and inspect actual exports if versions differ. Keep game code out of .egret.',
    'Play in a browser. Check a visible effect on the first action, release, the next action and a restart.',
    '',
    '先核实项目实际版本。按玩法、API 或错误检索一张相关卡片。实际试玩首次操作、松手、再次操作和重开，核对场景变化。',
    ''
  ].join('\n');
}

/** Only explicit initialization writes to a game. Keep every existing instruction byte for byte. */
export function installGuide(directory) {
  const root = fs.realpathSync(directory);
  const target = path.join(root, '.egret');
  const project = inspectProject(root);
  if (present(target)) throw new Error('.egret already exists. No files changed. Run egret-guide directly.');
  const prepared = fs.mkdtempSync(path.join(root, '.egret-guide-'));
  const added = [];
  try {
    fs.mkdirSync(path.join(prepared, 'tools'));
    const files = [
      'guide',
      'tools/guide-cli.mjs',
      'tools/install.mjs',
      'tools/egret-guide.mjs',
      'engine-version.json',
      'LICENSE',
      'NOTICE',
      'llms.txt'
    ];
    for (const file of files) {
      fs.cpSync(path.join(ROOT, file), path.join(prepared, file), {
        recursive: true,
        errorOnExist: true,
        force: false
      });
    }
    const hint = instructions();
    for (const name of ['AGENTS.md', 'CLAUDE.md', 'llms.txt']) {
      const destination = path.join(root, name);
      if (present(destination)) {
        console.warn('Preserved ' + name + '. Link the local guide from your existing instructions if needed.');
        continue;
      }
      fs.writeFileSync(destination, name === 'llms.txt' ? read(name) : hint, { flag: 'wx' });
      added.push(destination);
    }
    if (present(target)) throw new Error('Another process created .egret during initialization.');
    fs.renameSync(prepared, target);
  } catch (error) {
    for (const file of added) fs.unlinkSync(file);
    fs.rmSync(prepared, { recursive: true, force: true });
    throw error;
  }
  if (present(path.join(root, 'AGENTS.override.md')))
    console.warn('AGENTS.override.md takes precedence. Keep your existing instructions and link the guide there.');
  console.log('Reference ' + version + '. ' + project.summary + '.');
  console.log('Try: node .egret/tools/guide-cli.mjs --card first-playable-world');
}
