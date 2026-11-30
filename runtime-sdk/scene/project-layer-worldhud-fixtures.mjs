// SPDX-License-Identifier: Apache-2.0
// Real shared World3D/2D captures. The analytic probes specify authored stage
// colors and painter order; no expected image is obtained from the GPU.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Sprite,createEngine} from '@egret/engine';
import {Mesh3D,Scene3D,createPerspectiveCamera3D,createPlaneGeometry3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {captureHost} from './scene.mjs';
import {encodeProjectFrame} from './project-frame.mjs';
import {encodeLayerBake,encodeLayerWorldHud,encodeLayerRelease,encodeLayerFrame} from './project-static-layers.mjs';
import {createSpineTintProbe,spineTintProbes,LOGICAL,BACKGROUND} from './project-spine-tint-probe.mjs';
import {createPortableWorld3D,nativeWorldSceneScale} from '../project/portable-world3d.mjs';

const physical=[64,48],logical=[32,24],tile=64;
const probe=(x,y,rgb,tolerance=1)=>[x,y,...rgb,tolerance];
const blue=[0,0,255],red=[255,0,0],cyan=[0,255,255],greenBlue=[0,188,187],magenta=[255,0,255];
const original=[probe(0,0,blue),probe(6,6,red),probe(17,6,greenBlue,2),probe(13,9,magenta)];
const replacement=[probe(0,0,blue),probe(6,6,cyan),probe(17,6,greenBlue,2),probe(13,9,magenta)];
const foreground=(id,revision=1)=>({id,revision,x:2,y:2,width:8,height:8});

async function captures(){
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
  try{
    const sprite=engine.stage.addChild(scope.use(new Sprite()));
    const bake=(revision,color)=>{
      sprite.graphics.clear().beginFill(color).drawRect(0,0,2,4).endFill();
      sprite.graphics.beginFill(0x00ff00,.5).drawRect(2,0,2,4).endFill();
      const frame=engine.captureSharedFrame({width:4,height:4,clearColor:0,clearAlpha:0,outputAlpha:'premultiplied'});
      return encodeLayerBake(frame,1,revision,new Map());
    };
    const first=bake(1,0xff0000),second=bake(2,0x00ffff);
    sprite.graphics.clear().beginFill(0xff00ff).drawRect(6,4,2,2).endFill();
    const hud=engine.captureSharedFrame({width:logical[0],height:logical[1],clearColor:0,clearAlpha:0,outputAlpha:'premultiplied'});
    return {first,second,hud};
  }finally{scope.dispose();await engine.dispose();}
}

export async function writeLayeredWorldFixtures(dir){
  const {first,second,hud}=await captures();
  // One real resident plane remains in the center, outside the analytical
  // upper-left probes. Its geometry has to survive HUD-only changes.
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:4/3,fov:60,near:.1,far:40}).setPosition(0,0,6);
  scene.background=[0,0,1];
  scene.addChild(new Mesh3D(createPlaneGeometry3D({width:1.2,height:1.2}),createUnlitMaterial3D({color:[.35,.15,.1]})));
  let post,sceneScale;
  const world=createPortableWorld3D(()=>({scene,camera,post,sceneScale}),{
    composableWorld3D:true,composableLayeredHud:true,composablePost:true,composableSceneScale:true,
    residentGeometry:true,streamGeometry:true
  });
  const operations=[];
  let committed=0,next=0;
  function write(name,packet){
    const file=name+'.bin';
    writeFileSync(join(dir,file),packet);
    return file;
  }
  function step(name,op,bytes,ready,extra={}){
    operations.push({name,op,bytes,ready,accept:true,...extra});
  }
  function bake(name,packet,bytes,ready){
    step(name,'bake',bytes,ready,{file:write(name,packet)});
  }
  function save(name,id,packet,rows,bytes,ready,extra={}){
    const data=Buffer.from(packet),batches=data.readUInt32LE(168);
    assert.equal(data.toString('ascii',0,4),'E3DB');
    for(let i=0;i<batches;i++)writeFileSync(join(dir,name+'.batch'+i),world.geometryBatch(1,id,i));
    step(name,'draw',bytes,ready,{file:write(name,data),batches,drawCalls:rows.length,...extra});
  }
  function draw(name,rows,bytes,ready,extra={}){
    const id=++next,front=encodeProjectFrame(hud,id,new Map()),packet=world.encode(encodeLayerWorldHud(front,rows),new Map(),1,committed);
    save(name,id,packet,rows,bytes,ready,extra);
    if(extra.accept!==false)committed=id;
    return id;
  }
  const a=foreground(1),a2=foreground(1,2);
  draw('world-control',[],0,0,{probes:[probe(0,0,blue),probe(6,6,blue),probe(13,9,magenta)]});
  bake('bake-a1',first,tile,1);
  draw('world-layered',[a],tile,1,{probes:original});
  draw('world-layer-reuse',[a],tile,1,{sameAs:'world-layered',probes:original});
  const lit={...a,effect:{bounds:{x:2,y:2,width:4,height:4},multiply:[.5,1,1],add:[0,0,.25]}};
  draw('world-layer-light',[lit],tile,1,{probes:[probe(6,6,[188,0,137],2),probe(17,6,greenBlue,2),probe(13,9,magenta)]});
  bake('bake-a2',second,tile,1);
  draw('stale-world-layer',[a],tile,1,{accept:false,unchanged:'world-layer-light'});
  draw('replacement-world-layer',[a2],tile,1,{probes:replacement});
  const recovered=draw('world-recovery-reference',[a2],tile,1,{sameAs:'replacement-world-layer'});
  // Full exact same-tick recovery contains both the world geometry and the
  // same layered envelope; no 2D owner texture is synthesized on the CPU.
  const recovery=world.recover(1,recovered);
  step('reset-world','reset',0,0);
  save('world-missing-layer',recovered,recovery,[a2],0,0,{accept:false});
  bake('restore-a2',second,tile,1);
  save('recover-world-layer',recovered,recovery,[a2],tile,1,{sameAs:'world-recovery-reference',probes:replacement});
  post={brightness:.5,bloom:{levels:3,intensity:.7},fxaa:true};
  draw('post-control',[],tile,1,{probes:[probe(13,9,magenta)]});
  const postChecks=[probe(6,6,cyan),probe(13,9,magenta)];
  const checkEqual=state=>[{state,x:0,y:0,tolerance:1},{state,x:25,y:6,tolerance:1},{state,x:31,y:24,tolerance:1}];
  draw('post-layered',[a2],tile,1,{probes:postChecks,equalPixels:checkEqual('post-control')});
  // Scene scaling is an independent GLES capability. Existing Metal backend
  // explicitly refuses RSL1 and its harness skips only these two cases.
  sceneScale=nativeWorldSceneScale({width:32,height:24,pixelWidth:64,pixelHeight:48,pixelRatio:2},1);
  draw('scaled-post-control',[],tile,1,{glesOnly:true,probes:[probe(13,9,magenta)]});
  draw('scaled-post-layered',[a2],tile,1,{glesOnly:true,probes:postChecks,equalPixels:checkEqual('scaled-post-control')});
  sceneScale=undefined;post=undefined;
  // Full fallback after GLES-only states lets the Metal checker continue
  // from the shared post state without inheriting a skipped predecessor.
  committed=0;
  draw('clear-world-layer',[],tile,1,{probes:[probe(0,0,blue),probe(6,6,blue),probe(13,9,magenta)]});
  step('release-a2','release',0,0,{file:write('release-a2',encodeLayerRelease(1,2))});
  assert.ok(operations[0].batches>0);
  writeFileSync(join(dir,'native-layered-world-hud.json'),JSON.stringify({physical,logical,operations}));
}

/** Integration seam: a real EGR8 foreground retains both parameters and
 * screen policy while an independently baked old rectangle layer is placed. */
export async function writeLayeredTintIntegrationFixtures(dir){
  const {first}=await captures(),source=await createSpineTintProbe('world-hud');
  const operations=[],rows=[{id:1,revision:1,x:0,y:0,width:4,height:4}];
  const save=(name,op,packet,bytes,ready,extra={})=>{
    const file=packet?name+(op==='upload'?'.rgba':'.bin'):undefined;
    if(file)writeFileSync(join(dir,file),packet);
    operations.push({name,op,bytes,ready,accept:true,...(file&&{file}),...extra});
  };
  const setup=suffix=>{
    save('tint-layer-bake'+suffix,'bake',first,64,1);
    for(const {slot,width,height,pixels} of source.uploads)
      save('tint-page-'+slot+suffix,'upload',pixels,64,1,{slot,width,height});
  };
  try{
    setup('');
    const checks=spineTintProbes('world-hud');
    const stageProbe=probe(1,1,red),others=checks.slice(1);
    const standalone=encodeProjectFrame(source.capture(false),41,source.pages,{affineClip:true,spineTintScreen:true});
    assert.equal(Buffer.from(standalone).toString('ascii',0,4),'EGR8');
    save('tint-standalone-layer','draw',encodeLayerFrame(standalone,rows),64,1,{batches:0,drawCalls:1,
      probes:[stageProbe,...others.slice(0,2),probe(23,15,BACKGROUND,2)]});
    const scene=new Scene3D();scene.background=[1,1,0];
    const camera=createPerspectiveCamera3D({aspect:LOGICAL[0]/LOGICAL[1]}).setPosition(0,0,4).lookAt(0,0,0);scene.addChild(camera);
    const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,composableLayeredHud:true,
      streamGeometry:true,residentGeometry:true});
    const transparent=encodeProjectFrame(source.capture(true),42,source.pages,{affineClip:true,spineTintScreen:true});
    const packet=world.encode(encodeLayerWorldHud(transparent,rows),new Map(),1,-1);
    const recovery=world.recover(1,42);
    for(const [name,data] of [['tint-world-layer',packet],['tint-world-recovery',recovery]]){
      if(name==='tint-world-recovery'){save('tint-fresh-reset','reset',null,0,0);setup('-recovery');}
      const count=new DataView(data.buffer,data.byteOffset,data.byteLength).getUint32(168,true);
      for(let i=0;i<count;i++)writeFileSync(join(dir,name+'.batch'+i),world.geometryBatch(1,42,i));
      save(name,'draw',data,64,1,{batches:count,drawCalls:1,probes:[stageProbe,...others],
        ...(name==='tint-world-recovery'&&{sameAs:'tint-world-layer'})});
    }
    save('tint-layer-release','release',encodeLayerRelease(1,1),0,0);
  }finally{await source.close();}
  writeFileSync(join(dir,'native-layered-tint-integration.json'),JSON.stringify({physical:LOGICAL,logical:LOGICAL,bakeCount:2,refusals:0,operations}));
}
