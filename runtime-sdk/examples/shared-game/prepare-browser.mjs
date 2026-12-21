// SPDX-License-Identifier: Apache-2.0
// Bundle the same prepared portable game entry for a browser; native exporters
// still use their existing project.json and platform entry points.
import {copyFile,lstat,mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {inputFile,relativeName} from '../../project/input-files.mjs';
import {bundleSharedBrowserPage} from './browser-bundle.mjs';
const root=fileURLToPath(new URL('../../..',import.meta.url));
const {values}=parseArgs({options:{project:{type:'string'},esbuild:{type:'string'},out:{type:'string'}}});
if(!values.project||!values.esbuild||!values.out)throw Error('Supply --project <prepared game> --esbuild <module> --out <new path>');
const source=path.resolve(values.project),output=path.resolve(values.out);
try{await lstat(output);throw Error('Use a new output directory');}catch(error){if(error.code!=='ENOENT')throw error;}
const project=JSON.parse(await readFile(await inputFile(source,'project.json'),'utf8'));
if(!project.portableEntry||!Array.isArray(project.nativeCapabilities?.required))throw Error('Expected an opted-in shared native game project');
const entry=await inputFile(source,project.portableEntry);
const require=createRequire(import.meta.url),bundler=require(path.resolve(values.esbuild));
await mkdir(path.dirname(output),{recursive:true});
const temp=await mkdtemp(path.join(path.dirname(output),'.shared-browser-'));
try {
  const names=[...new Set([...(project.assets??[]),...(project.pages??[]).map(page=>page.src)])];
  for(const name of names) {
    relativeName(name);
    await mkdir(path.dirname(path.join(temp,name)),{recursive:true});
    await copyFile(await inputFile(source,name),path.join(temp,name));
  }
  await bundleSharedBrowserPage(bundler,{page:fileURLToPath(new URL('browser.mjs',import.meta.url)),
    outfile:path.join(temp,'game.js'),project,entry});
  // Preserve the upstream Spine license beside every reference browser bundle that may use it.
  await copyFile(path.join(root,'third-party/spine-core-4.3.13.LICENSE'),path.join(temp,'spine-core.LICENSE'));
  await writeFile(path.join(temp,'index.html'),`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Egret shared game</title><link rel="icon" href="data:,">
<style>body{margin:0;background:#101018;color:#eee;display:grid;place-items:center;height:100dvh;overflow:hidden;font:16px sans-serif}#stage{position:relative;width:auto;max-width:100vw;max-height:100vh;touch-action:none;overflow:hidden}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}canvas[hidden]{display:none}aside{position:fixed;top:4px;right:4px;z-index:3}button{padding:8px}</style>
<div id="stage"><canvas id="world" width="${project.width}" height="${project.height}"></canvas><canvas id="hud" width="${project.width}" height="${project.height}"></canvas></div><aside><button id="start">Open</button><button id="stop" disabled>Close</button><span id="status">Ready</span></aside><script type="module" src="./game.js"></script></html>\n`);
  await rename(temp,output);
}finally{await rm(temp,{recursive:true,force:true});}
