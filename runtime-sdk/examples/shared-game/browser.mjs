// SPDX-License-Identifier: Apache-2.0
import {createSharedWebGL2Host} from '@egret/engine/webgl2';
import {createSharedWebGPUHost} from '@egret/engine/webgpu';
import {createWebGL2Renderer3D} from '@egret/engine/webgl2/world3d';
import {createWebGPURenderer3D} from '@egret/engine/webgpu/world3d';
import {openGame} from 'egret-shared:game';
import project from 'egret-shared:manifest';
import {createReferenceBrowserHost,drawReferenceWorld,referenceShadowAtlasSize,referenceStageHeight,referenceWorldOutput,createReferenceLinearWorldOutput} from './browser-host.mjs';

const stage=document.querySelector('#stage'),hud=document.querySelector('#hud'),world=document.querySelector('#world');
const status=document.querySelector('#status'),start=document.querySelector('#start'),stop=document.querySelector('#stop');
const query=new URLSearchParams(location.search);
const backend=query.get('backend')??'webgl2';
const shadowAtlasSize=referenceShadowAtlasSize(query.get('shadowAtlasSize'));
if(!['webgl2','webgpu'].includes(backend))throw Error('Choose webgl2 or webgpu');
const worldMode=project.nativeCapabilities.required.includes('world3d');
const worldOutput=referenceWorldOutput(query.get('worldOutput'),backend,worldMode);
stage.style.aspectRatio=project.width+' / '+project.height;
stage.style.height=referenceStageHeight(project);
world.hidden=!worldMode;
let current,closing;
const observe={phase:'idle',frames:0,state:null,backend,...(worldOutput!=='direct'&&{worldOutput})};
globalThis.sharedGameExample=observe;
function report(error) {observe.phase='failed';status.textContent=String(error);console.error(error);}
async function launch() {
  if(current||closing)return;
  start.disabled=true;stop.disabled=false;observe.phase='opening';observe.frames=0;observe.state=null;
  const life=new AbortController();const run={life};current=run;
  const contacts=new Map();let frameId=0,request=0,frameView;
  function cancel() {
    const held=[...contacts];contacts.clear();
    for(const [id,p] of held)run.game?.input?.({type:'cancel',id,...p,dx:0,dy:0});
  }
  async function close() {
    if(closing)return closing;
    closing=Promise.resolve().then(async()=>{
      cancelAnimationFrame(request);
      const failures=[];
      try {cancel();}catch(error){failures.push(error);}
      try {await run.game?.close();}catch(error){failures.push(error);}
      life.abort();
      try {await run.adapter?.close();}catch(error){failures.push(error);}
      try {await run.hud?.close();}catch(error){failures.push(error);}
      try {run.output?.dispose();}catch(error){failures.push(error);}
      try {await run.renderer?.dispose();}catch(error){failures.push(error);}
      current=undefined;closing=undefined;stop.disabled=true;start.disabled=false;
      if(failures.length)throw new AggregateError(failures,'Shared browser example cleanup failed');
      observe.phase='closed';status.textContent='Closed';
    });
    return closing;
  }
  run.close=close;
  try {
    run.adapter=await createReferenceBrowserHost(project,life.signal,new URL('./',location.href),backend);
    life.signal.throwIfAborted();
    const alpha=worldMode?'premultiplied':'opaque';
    const options={canvas:hud,pixelRatio:1,outputAlpha:alpha,blendSpace:project.blendSpace,enableEffects:project.enableEffects,enableReadback:true};
    run.hud=backend==='webgpu'?createSharedWebGPUHost(options):createSharedWebGL2Host(options);
    await run.hud.start();
    life.signal.throwIfAborted();
    const capabilities=[...run.adapter.host.capabilities,...(project.blendSpace==='srgb'?['ui.srgbBlend']:[])];
    run.game=await openGame(run.adapter.host,{capabilities,...(worldMode&&{world3D:{kind:'browser'}}),
      // A host of the engine draws the frames as they are captured. A Wing game changes its own for a native player.
      // Reading the live Wing camera twice would also advance its frame counter twice.
      present:(frame,view)=>{frameView=view;return frame;},
      state:value=>{observe.state=structuredClone(value);}});
    life.signal.throwIfAborted();
    if(worldMode) {
      const view=run.game.currentWorld3D();
      const opts={canvas:world,shadows:Boolean(view.shadows),antialias:false,toneMapping:'aces',...(shadowAtlasSize!==undefined&&{shadowAtlasSize})};
      run.renderer=backend==='webgpu'?await createWebGPURenderer3D(opts):createWebGL2Renderer3D(opts);
      life.signal.throwIfAborted();
      run.renderer.setSize(project.width,project.height);
      if(worldOutput==='linear-srgb')run.output=createReferenceLinearWorldOutput(project);
      // Comparison scenes explicitly contrast authored instancing with ordinary draws.
      if(project.nativeCapabilities.required.includes('world3d.instancing'))run.renderer.autoInstancing=false;
    }
    for(const type of ['down','move','up','cancel'])stage.addEventListener('pointer'+type,event=>{
      if(type==='down'&&event.button!==0)return;
      event.preventDefault();
      const id=event.pointerId,rect=stage.getBoundingClientRect();
      const point={x:(event.clientX-rect.left)*project.width/rect.width,y:(event.clientY-rect.top)*project.height/rect.height};
      const before=contacts.get(id);
      if(type==='down'){if(before)return;stage.setPointerCapture(id);contacts.set(id,point);}
      else if(!before)return;
      else if(type==='move')contacts.set(id,point);else contacts.delete(id);
      run.game.input?.({type,id,...point,dx:before?point.x-before.x:0,dy:before?point.y-before.y:0});
    },{signal:life.signal});
    function visibility() {
      try {
        if(document.hidden){cancel();run.game.pause?.();void run.adapter.pause()?.catch(report);}
        else {run.game.resume?.();void run.adapter.resume()?.catch(report);}
      } catch(error){void close().finally(()=>report(error));}
    }
    document.addEventListener('visibilitychange',visibility,{signal:life.signal});
    addEventListener('blur',()=>{try{cancel();}catch(error){void close().finally(()=>report(error));}},{signal:life.signal});
    addEventListener('pagehide',event=>{if(!event.persisted)void close().catch(report);},{signal:life.signal});
    function draw() {
      if(current!==run||closing)return;
      request=requestAnimationFrame(draw);
      if(document.hidden||run.hud.getStatus().pendingFrames!==0)return;
      try {
        run.adapter.tick();
        frameView=undefined;
        const id=frameId++,captured=run.game.present?.(id)??run.game.capture(id);
        let worldAccepted=true;
        if(run.renderer) {
          const drawn=drawReferenceWorld(run.renderer,frameView??run.game.currentWorld3D(),project,run.output);
          // A transient unavailable world renderer must not inflate benchmark counts.
          // Keep the prior HUD submission behavior; this counter is not presentation FPS.
          worldAccepted=drawn!==undefined;
          if(drawn){const {world,resolve}=drawn;
            observe.renderer={drawCalls:world.drawCalls,triangles:world.triangles,geometries:world.geometries,textures:world.textures,
              ...(resolve&&{resolveDrawCalls:resolve.drawCalls,resolveTriangles:resolve.triangles})};}
        }
        run.hud.renderSharedFrame(captured);if(worldAccepted)observe.frames++;
      } catch(error) {void close().finally(()=>report(error));}
    }
    observe.phase='ready';status.textContent=backend;stop.disabled=false;
    draw();
  } catch(error) {const canceled=life.signal.aborted;await close();if(!canceled)throw error;}
}
start.addEventListener('click',()=>{void launch().catch(report);});
stop.addEventListener('click',()=>{
  if(observe.phase==='opening'){current?.life.abort();return;}
  void current?.close().catch(report);
});
