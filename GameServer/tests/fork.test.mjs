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
