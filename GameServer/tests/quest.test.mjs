// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { binary } from './support.mjs';

const design = {
  "title": "海岛邮差",
  "targetScore": 7,
  "turnLimit": 12,
  "energy": 2,
  "palette": "ocean",
  "strategy": "greedy",
  "scenes": [
    {
      "name": "灯塔",
      "moves": [
        {
          "label": "扬帆",
          "energy": -2,
          "points": 3,
          "next": 1
        },
        {
          "label": "补给",
          "energy": 2,
          "points": 1,
          "next": 0
        }
      ]
    },
    {
      "name": "礁湾",
      "moves": [
        {
          "label": "送信",
          "energy": 0,
          "points": 2,
          "next": 0
        },
        {
          "label": "抄近道",
          "energy": -1,
          "points": 4,
          "next": 1
        }
      ]
    }
  ]
};
const run = (...args) => JSON.parse(execFileSync(binary, args, {stdio:'pipe',
  env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}}));
async function fresh(t) {
  const dir = await mkdtemp(join(tmpdir(),'egs-quest-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  return dir;
}
test('a private graph produces playable rules, a test and a forkable multiplayer project', async t => {
  const dir = await fresh(t);
  const root = join(dir,'project');
  const result = run('new',root,'--design',JSON.stringify(design),'--players','12','--min-players','2');
  assert.equal(result.game,'quest');
  assert.equal(result.room.playerCount,12);
  assert.equal(result.design.scenes,2);
  assert.doesNotMatch(JSON.stringify(result),/邮差/);
  const cli = (...args) => run('--project',root,...args);
  const before = cli('inspect');
  const patch = '{"turnLimit":4}';
  const plan = cli('plan','--patch',patch);
  assert.equal(plan.check.steps,12);
  cli('fork','--patch',patch,'--source-id',before.sourceId,'--output',join(dir,'edited'));
  assert.equal(run('--project',join(dir,'edited'),'test','--games','2').steps,12);
  const evidence = execFileSync(process.execPath,['--test','--test-reporter=tap','rules/tests/generated.test.mjs'],
    {cwd:root,env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}});
  assert.match(String(evidence),/# pass 1/);
  const out = join(dir,'deploy');
  cli('build','--output',out);
  const deployment = run('--project',out,'inspect');
  assert.equal(deployment.capabilities.fork,false);
  assert.throws(()=>run('--project',out,'new',join(dir,'from-package')),/source kit/);
  assert.match(await readFile(join(root,'rules/questDesign.ts'),'utf8'),/海岛邮差/);
  for (const path of (await readdir(join(out,'public'),{recursive:true})).filter(s=>s.includes('.'))) {
    assert.doesNotMatch(await readFile(join(out,'public',path),'utf8'),/邮差|抄近道/);
  }
});
test('invalid graphs never create a partial tree',async t=>{
  const dir = await fresh(t);
  const [a,b] = design.scenes;
  for (const change of [{script:'x'},{energy:30},{palette:'blue'},{scenes:[]},
    {scenes:[a]},{scenes:[a,b,{...b,name:'isolated'}]},
    {scenes:[{...a,moves:[a.moves[0],{...a.moves[1],energy:-1}]},b]}]) {
    assert.throws(()=>run('new',join(dir,'bad'),'--design',JSON.stringify({...design,...change})),/Invalid quest/);
  }
  for (const bad of [
    '["t",2,7,12,"ocean","greedy",[["scene",[["a",1,0,0],["b",1,0,0]]]]]',
    JSON.stringify({...design,scenes:[['x',a.moves],b]}),
    JSON.stringify({...design,scenes:[{...a,moves:[['x',1,0,0],a.moves[0]]},b]}),
    JSON.stringify(design).replace('"energy":2','"energy":2,"energy":0'),
  ]) assert.throws(()=>run('new',join(dir,'bad'),'--design',bad),/Invalid quest/);
  assert.deepEqual(await readdir(dir),[]);
});
