// SPDX-License-Identifier: Apache-2.0
// Real browser, public 3D and UI entries: native marker hit routing, foreground UI, semantic projection and reflow.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const [pw]=process.argv.slice(2);
if(!pw||!path.isAbsolute(pw))throw Error('Usage: node tests/world3d/world3d-marker-interaction-browser.mjs <absolute Playwright index.mjs>');
const root=fileURLToPath(new URL('../..',import.meta.url));
const map=file=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
const imports={...map('examples/world3d/overlay.html'),...map('examples/play/index.html')};
const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="icon" href="data:,">'+
'<style>html,body{margin:0;height:100%;overflow:hidden}#holder{position:fixed;inset:0}#scene{position:absolute;inset:0;width:100%;height:100%}</style><script type="importmap">'+JSON.stringify({imports})+'</script><div id="holder"><canvas id="scene"></canvas></div><script type="module">'+String.raw`
import {Sprite} from '@egret/engine';
import {createActionControl} from '@egret/engine/ui';
import {createUiSemantics} from '@egret/engine/ui/semantics';
import {createBrowserSemantics} from '@egret/engine/web/semantics';
import {createWorld3DOverlay,createNativeScreenMarkers3D,createOverlayScreenMarkers3D,play3dAttached,createWebGL2Renderer3D} from '@egret/engine/webgl2/world3d';
import {Scene3D,createPerspectiveCamera3D} from '@egret/engine/world3d';
const holder=document.querySelector('#holder'),sceneCanvas=document.querySelector('#scene'),mode=new URLSearchParams(location.search).get('mode');
const semantic=createUiSemantics(), camera=createPerspectiveCamera3D({fov:90,near:.1,far:100});
let overlay,session,play,renderer,game,canvas,roster,marks,bridge,modal,foreground,frontControl,frontCount=0,count=0,sceneCount=0,name='City',display;
const world=[0,0,-10];
function paint(x,y,w,h,color=0x67cc8a){const s=new Sprite();s.graphics.beginFill(color).drawRect(x,y,w,h).endFill();return s;}
function arrange(){const r=sceneCanvas.getBoundingClientRect();camera.aspect=r.width/r.height;camera.updateProjectionMatrix();marks?.update();if(bridge)bridge.sync({width:game.screen.width,height:game.screen.height});semantic.publish();}
if(mode==='attached'){
 renderer=await createWebGL2Renderer3D({canvas:sceneCanvas,antialias:false,shadows:false});renderer.postProcess.enabled=false;renderer.setSize(sceneCanvas.clientWidth,sceneCanvas.clientHeight,1);
 const scene=new Scene3D();scene.background=[.05,.1,.2];
 session=await play3dAttached({parent:holder,width:800,height:450,portrait:{width:450,height:800},fit:'expand',backend:'webgl2',audio:false,renderMode:'on-demand',semantics:semantic,world:()=>({renderer,scene,camera,autoResize:true})});
 play=session.game; game=play.browser;canvas=play.canvas;
 marks=createNativeScreenMarkers3D({game,canvas,sceneCanvas,camera,parent:play.ui,semantics:semantic});
}else{
 const ctx=sceneCanvas.getContext('2d');ctx.fillStyle='#243653';ctx.fillRect(0,0,sceneCanvas.width,sceneCanvas.height);
 sceneCanvas.addEventListener('pointerdown',()=>sceneCount++);
 overlay=await createWorld3DOverlay(sceneCanvas,{width:800,height:450,portrait:{width:450,height:800},fit:'expand',backend:'webgl2',renderMode:'on-demand'});
 game=overlay.game;canvas=overlay.canvas;
 marks=createOverlayScreenMarkers3D({overlay,sceneCanvas,camera,semantics:semantic});
}
display=paint(-10,-8,20,16);const action=marks.add(display,{target:new Float32Array(world),interaction:{id:'city-slot',name:()=>name,onActivate:()=>count++,...(play?{onFocus:()=>roster.focus('city-row')}:{})}});
const passive=marks.add(paint(-8,-8,16,16,0x38aada),{target:[0,0,-10]});
if(play){roster=play.show({root:{type:'panel',layout:'column',anchor:'top-left',width:130,height:64,children:[{type:'button',name:'city-row',text:'City roster',width:122,height:54}]}},{bind:{'city-row':{tap:()=>count++}}});await roster.ready;}
bridge=createBrowserSemantics({semantics:semantic,canvas,width:game.screen.width,height:game.screen.height,label:'Marker test'});
const off=game.onScreenChange(arrange);arrange();
function receipt(){arrange();const p=action.point,r=canvas.getBoundingClientRect(),f=marks.projectFrame(),n=semantic.snapshot.nodes.find(n=>n.id==='city-slot');return {mode,count,frontCount,sceneCount,keyboard:!!game.keyboard,hit:marks.hitTest(p.x,p.y)===action,visible:action.visible,point:{...p},bounds:n?.bounds,focused:semantic.snapshot.focused,enabled:!n?.disabled,inert:!!n?.inert,name:n?.name,frame:f&&{safe:f.safe,scale:f.unitsPerCssPixel},client:{x:r.left+p.x*r.width/game.screen.width,y:r.top+p.y*r.height/game.screen.height},world:session?.view!==undefined,passive:passive.visible};}
function cover(on){
 if(play){if(on){modal=play.show({label:'Foreground modal',modal:true,root:{type:'panel',width:180,height:120,anchor:'center',layout:'column',children:[{type:'button',name:'front',text:'Foreground',width:150,height:64}]}},{bind:{front:{tap:()=>frontCount++}}});return modal.ready;}else{modal?.close();modal=undefined;}}
 else if(on){foreground=paint(-50,-50,100,100,0xaa5349);foreground.hitArea={x:-50,y:-50,width:100,height:100};foreground.touchEnabled=true;foreground.x=action.point.x;foreground.y=action.point.y;game.stage.addChild(foreground);frontControl=createActionControl({input:game.pointer,target:foreground,onActivate:()=>frontCount++});}else{frontControl?.dispose();foreground?.dispose();}
 arrange();
}
window.markerTest={receipt,cover,focus(){bridge.elementOf('city-slot').focus();},accessibleClick(){bridge.elementOf('city-slot').click();},hide(){action.setVisible(false);semantic.publish();},show(){name='New city';action.retarget(new Float32Array(world));action.setVisible(true);arrange();},async close(){off();marks.dispose();semantic.publish();const result={detached:display.parent===undefined,live:!display.isDisposed,removed:!semantic.snapshot.nodes.some(n=>n.id==='city-slot'),keyboardTargets:game.keyboard?.getSnapshot().targetCount??0};bridge.dispose();if(overlay)await overlay.dispose();else{await play.dispose();renderer.dispose();}semantic.dispose();return result;}};
`+'</script>';
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost');if(u.pathname==='/'){res.writeHead(200,{'content-type':'text/html'});res.end(html);return;}const file=path.join(root,decodeURIComponent(u.pathname));try{if(path.relative(root,file).startsWith('..')||!fs.statSync(file).isFile())throw Error('missing');res.writeHead(200,{'content-type':/\.(m?js)$/.test(file)?'text/javascript':file.endsWith('.json')?'application/json':'application/octet-stream'});res.end(fs.readFileSync(file));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const {chromium}=await import(pathToFileURL(pw).href),browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
const receipts=[];
try{
 for(const mode of ['overlay','attached']){
  const context=await browser.newContext({viewport:{width:852,height:393},hasTouch:true}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>{errors.push(String(e));console.error(mode,'pageerror',e.message);});page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(mode,'console',m.text());}});
  await page.goto('http://127.0.0.1:'+server.address().port+'/?mode='+mode);await page.waitForFunction(()=>!!window.markerTest,undefined,{timeout:20000});
  const read=()=>page.evaluate(()=>markerTest.receipt());const tap=async()=>{const r=await read();await page.touchscreen.tap(r.client.x+14,r.client.y);};
  let r=await read();assert.equal(r.hit,true);assert.equal(r.passive,true);assert.equal(r.bounds.width/r.frame.scale.x>=44,true);assert.equal(r.bounds.height/r.frame.scale.y>=44,true);if(mode==='attached')assert.equal(r.world,true);
  await tap();assert.equal((await read()).count,1,'actual touchscreen claims expanded marker hit');
  await page.evaluate(()=>markerTest.accessibleClick());assert.equal((await read()).count,2,'projected semantic button shares the action');
  await page.evaluate(()=>markerTest.focus());await page.keyboard.press('Enter');assert.equal((await read()).count,3,'physical Enter through existing native focus path');
  r=await read();await page.mouse.move(r.client.x,r.client.y);await page.mouse.down();
  await page.evaluate(()=>markerTest.cover(true));await page.waitForTimeout(200);await page.mouse.up();assert.equal((await read()).count,3,'foreground appearing during a held native mouse contact blocks its captured release');r=await read();assert.equal(r.hit,false,'foreground UI must win actual native hit testing');if(mode==='attached')assert.equal(r.inert,true,'published modal makes marker semantic inert');
  await page.touchscreen.tap(r.client.x,r.client.y);assert.equal((await read()).count,3,'foreground UI may not leak into marker callback');
  await page.evaluate(()=>markerTest.cover(false));await page.waitForTimeout(100);await page.setViewportSize({width:393,height:852});await page.waitForTimeout(150);r=await read();assert.equal(r.hit,true);assert.equal(r.visible,true);assert.ok(r.bounds.width/r.frame.scale.x>=44-1e-6&&r.bounds.height/r.frame.scale.y>=44-1e-6);
  await tap();assert.equal((await read()).count,4,'same retained action after rotation');
  await page.evaluate(()=>markerTest.hide());assert.equal((await read()).visible,false);assert.equal((await read()).hit,false);
  await page.evaluate(()=>markerTest.show());r=await read();assert.equal(r.name,'New city');await tap();assert.equal((await read()).count,5);
  const done=await page.evaluate(()=>markerTest.close());assert.deepEqual(done,{detached:true,live:true,removed:true,keyboardTargets:0});assert.deepEqual(errors,[]);
  receipts.push({mode,activationCount:5,foreground:true,modalInert:mode==='attached',keyboardRoute:mode==='attached'?'managed roster':'native keyboard focus',safe:r.frame.safe,scale:r.frame.scale,disposed:done});await context.close();
 }
 console.log(JSON.stringify({result:'pass',receipts,scope:'real browser; touch emulation and desktop keyboard, not mobile hardware or GPU timing'}));
}finally{await browser.close();server.close();}
