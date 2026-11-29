// SPDX-License-Identifier: Apache-2.0
// Faults affect only test-owned copies; the user's prepared game and source stay intact.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {cp,mkdir,mkdtemp,readFile,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {fingerprintFile} from '../../../tools/lib/file-identity.mjs';

const [prepared,input]=process.argv.slice(2);
if (!prepared || !input) throw Error('Usage: node check-full-playtest-preparation.mjs <prepared-full-project> <pinned-SnowTemple>');
const tool=fileURLToPath(new URL('./prepare-full-playtest.mjs',import.meta.url));
const temp=await realpath(await mkdtemp(path.join(tmpdir(),'egret-qa-admission-')));
try {
  const project=path.join(temp,'game'),source=path.join(temp,'pinned'),out=path.join(temp,'diagnostic');
  await mkdir(project); await mkdir(source);
  const inputs=['project.json','main.mjs','full-scene.mjs','original'];
  if (existsSync(path.join(prepared,'source-lock.json'))) inputs.push('source-lock.json');
  for (const name of inputs) await cp(path.join(prepared,name),path.join(project,name),{recursive:true});
  await mkdir(path.join(source,'src'));
  await cp(path.join(input,'src/rules'),path.join(source,'src/rules'),{recursive:true});
  await mkdir(path.join(source,'test'));
  const bot=path.join(source,'test/bot.mjs');
  await cp(path.join(input,'test/bot.mjs'),bot);
  const go=(p=project,s=source,d=out)=>spawnSync(process.execPath,[tool,p,s,d],{encoding:'utf8'});
  const refuses=async(pattern,p=project,s=source,d=out)=>{
    const run=go(p,s,d);assert.notEqual(run.status,0);assert.match(run.stderr,pattern);
    await assert.rejects(readFile(path.join(d,'full-test-bot.mjs')),e=>e.code==='ENOENT');
  };
  let result=go();assert.equal(result.status,0,result.stderr);
  const newManifest=JSON.parse(await readFile(path.join(out,'project.json')));
  assert.equal(newManifest.portableEntry,'full-playtest.mjs');
  assert.equal(newManifest.script,'main.mjs');
  const launcher=await readFile(path.join(prepared,'main.mjs'),'utf8');
  assert.ok(launcher.includes("'./full-scene.mjs'"));
  assert.equal(await readFile(path.join(project,'main.mjs'),'utf8'),launcher);
  assert.equal(await readFile(path.join(out,'main.mjs'),'utf8'),launcher.replace("'./full-scene.mjs'","'./full-playtest.mjs'"));
  if (inputs.includes('source-lock.json'))
    assert.deepEqual(fingerprintFile(project,'source-lock.json'),fingerprintFile(out,'source-lock.json'));
  assert.deepEqual(fingerprintFile(project,'full-scene.mjs'),fingerprintFile(out,'full-scene.mjs'));
  assert.deepEqual(fingerprintFile(project,'original/rules/game.mjs'),fingerprintFile(out,'original/rules/game.mjs'));
  const duplicate=go();assert.notEqual(duplicate.status,0);assert.match(duplicate.stderr,/new output/);
  await rm(out,{recursive:true});
  await cp(path.join(input,'test/bot.mjs'),path.join(source,'bot.mjs'));
  await writeFile(bot,'// wrong owner-relative input\n');
  await refuses(/original SnowTemple test player/);
  await cp(path.join(input,'test/bot.mjs'),bot);
  const rule='src/rules/game.mjs',gameRule=path.join(project,'original/rules/game.mjs');
  const authentic=await readFile(path.join(source,rule));
  await writeFile(gameRule,'// mismatched prepared rule\n');
  await refuses(/game.*rules/);
  await writeFile(path.join(source,rule),'// matching but unpinned\n');await cp(path.join(source,rule),gameRule);
  await refuses(/game.*rules/);
  await writeFile(path.join(source,rule),authentic);await writeFile(gameRule,authentic);
  const alias=path.join(temp,'project-alias');await symlink(project,alias,'dir');
  await refuses(/symbolic|symlink/i,alias);
  await symlink(bot,path.join(project,'borrowed.mjs'));
  await refuses(/symbolic|regular files/i);
  await rm(path.join(project,'borrowed.mjs'));
  result=go();assert.equal(result.status,0,result.stderr);
  console.log('Prepared project, existing-output preservation, pinned source/rule digests and rejected symlinks verified.');
} finally {await rm(temp,{recursive:true,force:true});}
