// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {bundleSharedBrowserPage} from './browser-bundle.mjs';

/** The manifest that a page gets with a game, from a bundler that only asks the plugin for it. */
async function manifestOf(project,entry) {
  let load;
  const builder={onResolve(){},onLoad(filter,callback){assert.equal(filter.namespace,'shared-manifest');load=callback;}};
  await bundleSharedBrowserPage({async build({plugins}){for(const {setup} of plugins)await setup(builder);}},
    {page:'page.mjs',outfile:'page.js',project,entry});
  return JSON.parse(load().contents);
}

test('a page mixes the colours of a 2D game of Wing as the web build does, and those of any other game as a player',async t=>{
  const folder=mkdtempSync(path.join(tmpdir(),'egret-browser-bundle-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const entry=path.join(folder,'main.mjs');
  const flat={width:320,height:200,nativeCapabilities:{required:['ui']}},deep={...flat,nativeCapabilities:{required:['ui','world3d']}};
  const spaceOf=async(project,code)=>{
    writeFileSync(entry,code);
    const {blendSpace,...rest}=await manifestOf(project,entry);
    assert.deepEqual(rest,project);
    return blendSpace;
  };
  assert.equal(await spaceOf(flat,'export {openGame};'),'linear');
  assert.equal(await spaceOf({width:320,height:200},'export {openGame};'),'linear');
  writeFileSync(path.join(folder,'wing-session.mjs'),'');
  assert.equal(await spaceOf(flat,"await play({width:320, height:200, setup});"),'srgb');
  assert.equal(await spaceOf(flat,"await play({width:320, height:200, blendSpace: 'linear', setup});"),'linear');
  assert.equal(await spaceOf(flat,'play({blendSpace:"linear"})'),'linear');
  assert.equal(await spaceOf(flat,'play({blendSpace:"srgb"})'),'srgb');
  assert.equal(await spaceOf(deep,'await play3d({setup});'),'linear');
});
