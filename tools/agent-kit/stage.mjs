// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listAreas, loadCards } from '../egret-guide.mjs';
import { fingerprintFile } from '../lib/file-identity.mjs';

const source = fileURLToPath(new URL('../..', import.meta.url));
export const AGENT_PACKAGES = Object.freeze(['@egret/guide', 'create-egret']);

/** Pack only the reviewed card set and case catalog. Private harvests and comparison drafts never enter a package. */
export function stageGuide(directory, version, guide) {
  const cards = loadCards();
  function copy(file, destination = file) {
    fingerprintFile(source, file);
    const target = path.join(directory, destination);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(source, file), target);
  }
  for (const file of ['LICENSE', 'NOTICE', 'guide/index.txt', 'guide/cases.json', 'tools/egret-guide.mjs']) copy(file);
  for (const area of listAreas()) copy('guide/areas/' + area + '.txt');
  for (const card of cards) copy('guide/' + card.file);
  for (const file of ['guide-cli.mjs', 'install.mjs']) copy('tools/agent-kit/' + file, 'tools/' + file);
  fs.writeFileSync(path.join(directory, 'llms.txt'), guide.bytes);
  const info = { version, sourceCommit: guide.sourceCommit, cards: cards.length };
  fs.writeFileSync(path.join(directory, 'engine-version.json'), JSON.stringify(info, null, 2) + '\n');
  return copy;
}

/** The 2D shader tool with its skill, and the effects it starts from, at the paths that they have in the repository. */
const SHADER_TOOL = Object.freeze([
  'tools/shader-2d',
  'examples/shader-effects/effects',
  'examples/shader-effects/effects.json'
]);
function stageShaderTool(copy) {
  const visit = entry => {
    const full = path.join(source, entry);
    if (!fs.statSync(full).isDirectory()) return copy(entry);
    for (const name of fs.readdirSync(full).sort()) visit(entry + '/' + name);
  };
  for (const entry of SHADER_TOOL) visit(entry);
}

export function stageAgentTool(directory, name, version, guide) {
  if (!AGENT_PACKAGES.includes(name)) throw new TypeError('Unknown guide package');
  const starter = name === 'create-egret';
  fs.mkdirSync(directory);
  const copy = stageGuide(directory, version, guide);
  stageShaderTool(copy);
  for (const file of ['README.md', 'README.zh-CN.md']) copy('tools/agent-kit/' + file, file);
  if (starter) {
    copy('tools/agent-kit/create.mjs', 'tools/create.mjs');
    copy('examples/starter/release/package.json', 'starter/package.json');
    for (const [kind, game] of [
      ['2d', 'breakout'],
      ['3d', 'roll3d']
    ]) {
      copy('tools/agent-kit/index.html', 'starter/' + kind + '/index.html');
      copy('examples/play/' + game + '.mjs', 'starter/' + kind + '/main.mjs');
    }
  }
  return {
    name,
    version,
    type: 'module',
    license: 'Apache-2.0',
    description: starter
      ? 'Create a playable Egret game with an offline agent guide'
      : 'Offline Egret game development guide and project setup',
    repository: { type: 'git', url: 'git+https://github.com/cnedwin/Egret_rebuild.git' },
    engines: { node: '>=26.7.0' },
    bin: starter ? { 'create-egret': './tools/create.mjs' } : { 'egret-guide': './tools/guide-cli.mjs' }
  };
}
