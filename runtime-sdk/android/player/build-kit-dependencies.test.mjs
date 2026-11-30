// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFile,mkdir,mkdtemp,rm,symlink,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {collectBuildKitDependencies} from './build-kit-dependencies.mjs';

async function pkg(base,name,version,dependencies={},source='module.exports=42'){
  await mkdir(base,{recursive:true});
  await writeFile(path.join(base,'package.json'),JSON.stringify({name,version,main:'index.js',license:'MIT',dependencies}));
  await writeFile(path.join(base,'index.js'),source);
  await writeFile(path.join(base,'LICENSE'),'MIT fixture');
  return base;
}
async function owner(directory){
  await writeFile(path.join(directory,'package.json'),'{"name":"qa"}');
  const install=path.join(directory,'node_modules');await mkdir(install,{recursive:true});return install;
}
async function temporary(run){
  const folder=await mkdtemp(path.join(tmpdir(),'egret-offline-closure-'));
  try{return await run(folder);}finally{await rm(folder,{recursive:true,force:true});}
}
async function materialize(closure,destination){
  await mkdir(destination,{recursive:true});
  await writeFile(path.join(destination,'package.json'),'{"name":"offline-qa"}');
  for(const row of closure)for(const entry of row.files){
    const output=path.join(destination,'node_modules',row.name,entry.path);
    await mkdir(path.dirname(output),{recursive:true});await copyFile(entry.source,output);
  }
  return createRequire(path.join(destination,'package.json'));
}
test('collect the actual required package/data closure from each declaring owner, without nested caches',()=>temporary(async root=>{
  const install=await owner(root);
  const top=await pkg(path.join(install,'helper'),'helper','1.0.0',{'@scope/data':'^2.0.0'},'module.exports=require("@scope/data")');
  const data=await pkg(path.join(top,'node_modules','@scope','data'),'@scope/data','2.1.3',{},'module.exports=require("./tables/value.json").answer');
  await mkdir(path.join(data,'tables'));await writeFile(path.join(data,'tables','value.json'),'{"answer":73}');
  await mkdir(path.join(data,'.cache'));await writeFile(path.join(data,'.cache','unrelated.bin'),'not a delivered input');
  const closure=await collectBuildKitDependencies({owner:path.join(root,'package.json'),installRoot:install,roots:[['helper','1.0.0']]});
  assert.deepEqual(closure.map(row=>[row.name,row.version]),[['@scope/data','2.1.3'],['helper','1.0.0']]);
  assert.deepEqual(closure[0].files.map(file=>file.path),['LICENSE','index.js','package.json','tables/value.json']);
  assert.deepEqual(closure[1].files.map(file=>file.path),['LICENSE','index.js','package.json']);
  assert.equal((await materialize(closure,path.join(root,'detached')))('helper'),73);
}));
test('reject an incompatible duplicate flat name resolved from different owners',()=>temporary(async root=>{
  const install=await owner(root);
  for(const [name,version] of [['one','1.0.0'],['two','2.0.0']]){
    const parent=await pkg(path.join(install,name),name,'1.0.0',{dup:version});
    await pkg(path.join(parent,'node_modules','dup'),'dup',version);
  }
  await assert.rejects(collectBuildKitDependencies({owner:path.join(root,'package.json'),installRoot:install,roots:[['one','1.0.0'],['two','1.0.0']]}),/duplicate.*dup/i);
}));
test('reject package resolution and file trees escaping the installed regular package roots',()=>temporary(async root=>{
  const install=await owner(root);
  const elsewhere=await pkg(path.join(root,'private'),'escape','1.0.0');
  await symlink(elsewhere,path.join(install,'escape'),process.platform==='win32'?'junction':'dir');
  await assert.rejects(collectBuildKitDependencies({owner:path.join(root,'package.json'),installRoot:install,roots:[['escape','1.0.0']]}),/outside/i);
  const local=await pkg(path.join(install,'local'),'local','1.0.0');
  await symlink(elsewhere,path.join(local,'linked-data'),process.platform==='win32'?'junction':'dir');
  await assert.rejects(collectBuildKitDependencies({owner:path.join(root,'package.json'),installRoot:install,roots:[['local','1.0.0']]}),/non-regular/i);
}));
test('exact installed Acorn and regexpu closure can actually transform Unicode properties in a detached offline kit',()=>temporary(async destination=>{
  const root=fileURLToPath(new URL('../../../',import.meta.url));
  const closure=await collectBuildKitDependencies({owner:path.join(root,'package.json'),installRoot:path.join(root,'node_modules'),
    roots:[['acorn','8.19.0'],['regexpu-core','6.5.3']]});
  assert(closure.length>2);assert(closure.some(value=>value.name==='regenerate-unicode-properties'&&value.files.some(entry=>entry.path.includes('Script/'))));
  const require=await materialize(closure,destination),acorn=require('acorn'),rewrite=require('regexpu-core');
  const syntax=acorn.parse('const letters=/\\p{Script=Han}+/u;', {ecmaVersion:'latest'});
  assert.equal(syntax.body[0].declarations[0].init.regex.pattern,'\\p{Script=Han}+');
  const output=rewrite('\\p{Script=Han}+','u',{unicodePropertyEscapes:'transform',unicodeFlag:'transform'});
  assert(!output.includes('\\p{'));const rx=new RegExp(output);
  assert(rx.test('白鹭'));assert(!rx.test('123ABC'));
  const installed=JSON.parse(await readFile(path.join(destination,'node_modules','regexpu-core','package.json'),'utf8'));
  assert.equal(installed.version,'6.5.3');
}));
