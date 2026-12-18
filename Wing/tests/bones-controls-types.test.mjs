// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expressionFixture } from './retro-expression-fixture.mjs';
import { bonesGuide, portableBonesGuide } from '../server/bones-guide.mjs';
import { ensureTsToolingFiles } from '../server/ts-modular.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

test('a new Wing project accepts rig controls and rejects malformed IK or masks', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-control-types-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ mode: '2d' }));
  ensureTsToolingFiles(dir);
  fs.writeFileSync(
    path.join(dir, 'src/main.ts'),
    `import type { WingContext, WingBoneConstraint, WingAnimationLayer } from '@egret/wing/runtime';
declare const wing: WingContext;
const hero = wing.slot2d('hero');
const rules: readonly WingBoneConstraint[] = [
 {type:'offset',bone:'head',rotate:5},
 {type:'limit',bone:'head',min:-20,max:45},
 {type:'ik',bone:'arm',child:'elbow',tip:'wrist',x:4,y:20,bend:1},
 {type:'ik',bone:'arm',child:'elbow',axis:90,length:12,x:4,y:20},
 {type:'follow',bone:'ear',target:'head',scale:true},
 {type:'path',bone:'head',points:[[0,0],[1,2]],t:.2},
 {type:'surface',bone:'head',points:[[0,0],[1,0],[0,1],[1,1]],u:.3,v:.5},
 {type:'spring',bone:'hair',frequency:3,damping:.65}
];
const layers:readonly WingAnimationLayer[]=[{animation:'wave',mask:['arm'],additive:true,speed:2,weight:.8}];
const applied:boolean=wing.setAnimationState(hero,'greet',{loop:false,mix:0});
wing.setBoneConstraints(hero,rules);
wing.setAnimationLayers(hero,layers);
wing.setAnimationState(hero,null);
wing.setAnimationLayers(hero,null);
wing.setBoneConstraints(hero,null);
// @ts-expect-error a tip and an explicit length are mutually exclusive
wing.setBoneConstraints(hero,[{type:'ik',bone:'arm',child:'elbow',tip:'wrist',length:20,x:1,y:1}]);
// @ts-expect-error a mask holds bone names, never positional indices
wing.setAnimationLayers(hero,[{animation:'wave',mask:[1]}]);`
  );
  const examples = Object.values(bonesGuide.api)
    .map(m => m.example)
    .join(';\n');
  assert.ok(examples.length);
  fs.writeFileSync(
    path.join(dir, 'src/guide.ts'),
    `import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
export function setup(game: PlayGame, wing: WingContext) {
  ${examples};
}
`
  );
  const { document, atlasText } = expressionFixture();
  const clip = '问候 "晴" </script>\n';
  document.events = { chime: {} };
  document.animations[clip] = {
    ...document.animations.idle,
    events: [{ name: 'chime', time: 0.5, string: 'private recording' }]
  };
  const guide = portableBonesGuide(document, atlasText);
  const selected = Object.values(guide.api)
    .map(v => v.example)
    .join(';\n');
  assert.doesNotMatch(selected, /<\/script>|private recording/);
  assert.match(selected, /chime/);
  assert.match(selected, /问候/);
  fs.writeFileSync(
    path.join(dir, 'src/selected.ts'),
    "import type { WingContext } from '@egret/wing/runtime';\ndeclare const wing: WingContext;\n" + selected
  );
  const tsc = path.resolve(import.meta.dirname, '../node_modules/typescript/bin/tsc');
  const result = spawnSync(process.execPath, [tsc, '-p', dir, '--strict', '--noEmit', '--pretty', 'false'], {
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
