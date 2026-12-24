// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, inspectProject } from './egret-guide.mjs';

const read = file => fs.readFileSync(path.join(ROOT, file));
const present = file => fs.lstatSync(file, { throwIfNoEntry: false });
const version = JSON.parse(read('engine-version.json')).version;

/** The 2D shader tool and its effects. The guide inside the engine package has neither. */
const SHADER_TOOL = ['tools/shader-2d', 'examples/shader-effects'].filter(entry => present(path.join(ROOT, entry)));

function instructions(engine) {
  return [
    '# Building this game with Egret',
    '',
    'Use the installed game version. The offline reference is Egret ' +
      version +
      '. Read .egret/llms.txt for API names.',
    (engine ? 'This game uses Egret ' + engine + ', which' : 'Its Egret') +
      ' may be newer than the Egret you remember. Before relying on a remembered API, search it with `node .egret/tools/guide-cli.mjs "<API name>"`; after an engine upgrade ask `node .egret/tools/guide-cli.mjs "what changed"`.',
    'From the project root run `node .egret/tools/guide-cli.mjs --card first-playable-world` before designing the opening.',
    'Search by error, intent or API name with `node .egret/tools/guide-cli.mjs "game.touchButton" --budget 800`.',
    'For a genre run `node .egret/tools/guide-cli.mjs --area genre "side scroller"`.',
    'List real examples with `node .egret/tools/guide-cli.mjs --cases`. For polish, query `--phase content` with `--genre driving` or your genre.',
    'Use `node .egret/tools/guide-cli.mjs --case "云灯守望"` for an example with source links.',
    ...(SHADER_TOOL.length > 0
      ? [
          'For a hit flash, shine, dissolve, water, fire, outline, shield or another 2D effect, read .egret/tools/shader-2d/skill/SKILL.md first. It has finished effects, and `node .egret/tools/shader-2d/check.mjs <file>` checks and previews a shader. Do not use picture sequences or pixels written every frame for these.'
        ]
      : []),
    'Use a single appropriate recipe and inspect actual exports if versions differ. Keep game code out of .egret.',
    'Play in a browser. Check a visible effect on the first action, release, the next action and a restart.',
    '',
    '先核实项目实际版本。引擎可能比你记得的更新：使用记忆中的 API 前先检索它，升级引擎后先查 "what changed"。按玩法、API 或错误检索一张相关卡片。实际试玩首次操作、松手、再次操作和重开，核对场景变化。' +
      (SHADER_TOOL.length > 0
        ? '做闪白、流光、溶解、水面、火焰、描边、护盾这类 2D 效果前，先读 .egret/tools/shader-2d/skill/SKILL.zh-CN.md。'
        : ''),
    ''
  ].join('\n');
}

/** The exact @egret/engine version the game's package.json declares, as a new game has it before installation. */
function declaredEngine(root) {
  try {
    const declared = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies?.[
      '@egret/engine'
    ];
    return typeof declared === 'string' && /^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(declared) ? declared : undefined;
  } catch {
    return undefined;
  }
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
      'llms.txt',
      ...SHADER_TOOL
    ];
    for (const file of files) {
      fs.cpSync(path.join(ROOT, file), path.join(prepared, file), {
        recursive: true,
        errorOnExist: true,
        force: false
      });
    }
    const hint = instructions(project.engine ?? declaredEngine(root));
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
