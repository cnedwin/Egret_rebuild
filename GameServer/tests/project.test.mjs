// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile, readFile, readdir, symlink, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { binary, server, connect } from './support.mjs';

function run(...args) {
  return JSON.parse(execFileSync(binary,args,{stdio:['ignore','pipe','pipe'],env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}}));
}

test('independent editable game, reproducible private package and public allowlist',async t=>{
  const tmp=await mkdtemp(join(tmpdir(),'egs-test-'));
  t.after(()=>rm(tmp,{recursive:true,force:true}));
  const project=join(tmp,'quiz');
  const dist=join(tmp,'pkg');
  const play=(...args)=>run('--project',project,...args);
  run('new',project,'--template','buzzer');
  assert.throws(()=>run('new',project));
  // New projects inherit the matching engine and client. Rebuilding keeps local edits to all three.
  const clientModule = name => import(pathToFileURL(join(project, 'client', name)).href);
  const studio = await clientModule('engine.mjs');
  const { GameRoom } = await clientModule('GameClient.mjs');
  for (const name of ['Event', 'EventDispatcher', 'EgretError', 'createEventType']) {
    assert.equal(typeof studio[name], 'function', name);
  }
  assert.ok(GameRoom.prototype instanceof studio.EventDispatcher);
  const customized = new Map();
  for (const name of ['engine.mjs', 'GameClient.mjs', 'scene.mjs']) {
    const source = name === 'engine.mjs' ? '../vendor/egret2d.mjs' : '../client/' + name;
    const stock = await readFile(new URL(source, import.meta.url));
    const file = join(project, 'client', name);
    assert.deepEqual(await readFile(file), stock);
    customized.set(name, Buffer.concat([stock, Buffer.from('\n// Project-local change.\n')]));
    await writeFile(file, customized.get(name));
  }
  const guide=await readFile(join(project,'AGENTS.md'),'utf8');
  assert.match(guide,/egs inspect/);
  assert.match(guide,/joinGameRoom/);
  assert.match(guide,/createGameCloud/);
  for (const name of ['cloud.mjs','cloud.d.mts','cloud-native.mjs','cloud-native.d.mts']) {
    assert.deepEqual(await readFile(join(project,'client',name)),await readFile(new URL('../client/'+name,import.meta.url)));
  }
  assert.equal(await readFile(join(project,'CLAUDE.md'),'utf8'),guide);
  assert.match(await readFile(join(project,'AGENTS.zh-CN.md'),'utf8'),/egs inspect/);
  const trace=join(tmp,'old.egs');
  assert.equal(play('test','--record',trace).wins.p1,1);
  await writeFile(join(project,'.env'),'test_only_secret');
  await writeFile(join(project,'play','hidden.map'),'test_only_secret');
  const build=play('build','--output',dist);
  for (const [name, bytes] of customized) {
    assert.deepEqual(await readFile(join(project, 'client', name)), bytes);
    assert.deepEqual(await readFile(join(dist, 'public', 'client', name)), bytes);
  }
  assert.equal(build.buildHash,play('build','--output',join(tmp,'dist2')).buildHash);
  assert.throws(()=>play('build','--output',dist));
  assert.deepEqual((await readdir(join(dist,'public'),{recursive:true,withFileTypes:true})).filter(x=>x.isFile()).map(x=>x.name).sort(),
    ['GameClient.mjs','board.mjs','engine.mjs','index.html','index.mjs','main.mjs','scene.mjs','style.css']);
  const deployed=await readdir(dist,{recursive:true});
  assert.ok(!deployed.some(file=>/AGENTS|CLAUDE/.test(file)));
  const instance=await server(t,['--project',dist]);
  assert.equal((await connect(t,instance,'p1')).current.view.phase,'waiting');
  assert.equal((await fetch(instance.url+'/play/hidden.map')).status,404);
  assert.equal(run('--project',dist,'replay',trace).winner,'p1');
  const game=join(project,'game.json');
  const data=JSON.parse(await readFile(game));
  data.config.targetScore=3;
  await writeFile(game,JSON.stringify(data));
  assert.throws(()=>play('replay',trace,'--compare'),/sequence 1/);
  assert.equal(play('replay',trace).winner,'p1');
  await writeFile(join(dist,'public','play','index.html'),'bad');
  assert.throws(()=>run('--project',dist,'test'),/manifest/i);
  if(process.platform!=='win32'){
    const entry=join(project,'play','index.html');
    await unlink(entry);
    await symlink(game,entry);
    assert.throws(()=>play('build','--output',join(tmp,'leak')),/Invalid project path/);
  }
  const dribble=join(tmp,'team');
  run('new',dribble,'--template','dribble');
  assert.equal(run('--project',dribble,'test').wins.team,1);
});
