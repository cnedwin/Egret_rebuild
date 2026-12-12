// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp,readFile,writeFile,rm,access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { binary } from './support.mjs';

test('fork applies a validated plan to a fresh project and detects intervening edits',async t=>{
  const lab=await mkdtemp(join(tmpdir(),'egs-fork-'));
  t.after(()=>rm(lab,{recursive:true,force:true}));
  const source=join(lab,'original');
  const target=join(lab,'new');
  const config=join(source,'game.json');
  const command=(...args)=>JSON.parse(execFileSync(binary,args,{stdio:['ignore','pipe','pipe'],
    env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}}));
  const run=(...args)=>command('--project',source,...args);
  command('new',source);
  const original=await readFile(config,'utf8');
  const patch=JSON.stringify({targetScore:3,lockOnWrong:true});
  const proposal=run('plan','--patch',patch);
  const fork=(hash,body=patch)=>run('fork','--patch',body,'--source-id',hash,'--output',target);
  assert.throws(()=>fork('unrelated'));
  assert.throws(()=>fork(proposal.sourceId,'{"targetScore":9,"targetScore":3}'));
  assert.throws(()=>fork(proposal.sourceId,'{"targetScore":3}'+ ' '.repeat(1024)));
  await writeFile(config,JSON.stringify({...JSON.parse(original),config:{targetScore:6}}));
  assert.throws(()=>fork(proposal.sourceId),/changed/);
  await assert.rejects(access(target),{code:'ENOENT'});
  const extended=JSON.stringify({...JSON.parse(original),'private-fixture':'author-only-data'});
  await writeFile(config,extended);
  assert.throws(()=>fork(proposal.sourceId),error=>{
    assert.doesNotMatch(error.stderr.toString(),/private-fixture|author-only-data/);
    return true;
  });
  assert.equal(await readFile(config,'utf8'),extended);
  await assert.rejects(access(target),{code:'ENOENT'});
  await writeFile(config,original);
  const result=fork(proposal.sourceId);
  const modules=['cloud.mjs','cloud.d.mts','cloud-native.mjs','cloud-native.d.mts'];
  for (const file of modules) {
    assert.deepEqual(await readFile(join(source,'client',file)),await readFile(join(target,'client',file)));
  }
  const legacy=join(lab,'legacy');
  const copy=()=>run('fork','--patch',patch,'--source-id',proposal.sourceId,'--output',legacy);
  for (const [index,file] of modules.entries()) {
    await rm(join(source,'client',file));
    if(index===0)assert.throws(copy,/cloud.mjs/);
  }
  copy();
  await assert.rejects(access(join(legacy,'client','cloud.mjs')),{code:'ENOENT'});
  assert.deepEqual(result.after,proposal.after);
  assert.deepEqual(result.warnings,[]);
  assert.deepEqual(JSON.parse(await readFile(join(target,'game.json'),'utf8')),proposal.after);
  assert.equal(await readFile(config,'utf8'),original);
  assert.equal(command('--project',target,'test').steps,8);
  assert.equal(command('--project',target,'inspect').rulesHash,proposal.rulesHash);
  const packageDir=join(lab,'package');
  run('build','--output',packageDir);
  const deployed=(...args)=>command('--project',packageDir,...args);
  const capabilities=deployed('inspect').capabilities;
  assert.equal(capabilities.plan,true);
  assert.equal(capabilities.fork,false);
  const review=deployed('plan','--patch',patch);
  assert.throws(()=>deployed('fork','--patch',patch,'--source-id',review.sourceId,
    '--output',join(lab,'from-package')),/Cannot fork a deployment/);
  assert.throws(()=>fork(proposal.sourceId));
  assert.equal(await readFile(config,'utf8'),original);
});

test('firefly fork keeps the original, records seat choices and replays a bounded match', async t => {
  const root = await mkdtemp(join(tmpdir(), 'egs-firefly-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const command = (...args) => JSON.parse(execFileSync(binary, args, {
    stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }
  }));
  const original = join(root, 'original');
  const target = join(root, 'variant');
  const log = join(root, 'match.egs');
  command('new', original, '--template', 'firefly');
  const run = (...args) => command('--project', original, ...args);
  const configPath = join(original, 'game.json');
  const before = await readFile(configPath, 'utf8');
  const config = { length: 13, maxStep: 4, noRepeat: true, misere: true };
  const patch = JSON.stringify(config);
  const plan = run('plan', '--patch', patch);
  const apply = source => run('fork', '--source-id', source, '--patch', patch, '--output', target);
  assert.throws(() => apply('stale'), /changed/);
  await assert.rejects(access(target), { code: 'ENOENT' });
  assert.deepEqual(apply(plan.sourceId).check, plan.check);
  assert.equal(await readFile(configPath, 'utf8'), before);
  const variant = (...args) => command('--project', target, ...args);
  assert.deepEqual(variant('inspect').effectiveConfig, config);
  assert.deepEqual(variant('test', '--games', '2').wins, plan.check.wins);
  const match = variant('test', '--record', log);
  const replay = variant('replay', log);
  assert.equal(replay.steps, match.steps);
  const actions = (await readFile(log, 'utf8')).trim().split('\n').slice(3).map(line => JSON.parse(line).input);
  assert.ok(actions.length <= config.length);
  let remaining = config.length;
  let previous;
  for (const [index, input] of actions.entries()) {
    assert.equal(input.type, 'light');
    assert.equal(input.seat, index % 2 === 0 ? 'p1' : 'p2');
    const legal = [1, 2, 3, 4].filter(n => n <= remaining && (remaining === 1 || n !== previous));
    const count = input.payload.count;
    assert.equal(count, input.seat === 'p1' ? legal.at(-1) : legal[0]);
    remaining -= count;
    previous = count;
  }
  assert.equal(remaining, 0);
  assert.equal(replay.winner, actions.at(-1).seat === 'p1' ? 'p2' : 'p1');
});
