// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {
  GpuParticles3D,InstancedMesh3D,Mesh3D,Scene3D,createPerspectiveCamera3D,
  createQuadGeometry3D,createUnlitMaterial3D,createTrail3D
} from '@egret/engine/world3d';
import {createWingParticles} from './wing-particles.mjs';
import {nativeBillboardRow} from './world3d-billboard.mjs';

const routes=new Map([
  ['@egret/native-world3d','./portable-world3d.mjs'],
  ['@egret/native-world-pages','./native-world-pages.mjs']
]);
const hooks=registerHooks({resolve(specifier,context,next) {
  return routes.has(specifier)
    ? {url:new URL(routes.get(specifier),import.meta.url).href,shortCircuit:true}
    : next(specifier,context);
}});
let wingWorld;
try { ({wingWorld}=await import('./wing-world.mjs')); }
finally { hooks.deregister(); }

function hud(tick) {
  const bytes=new Uint8Array(24),data=new DataView(bytes.buffer);
  [0x32524745,tick,320,192,0,0].forEach((n,i)=>data.setUint32(4*i,n,true));
  return bytes;
}
for (const profile of ['android','ios']) {
  test('Wing '+profile+' adapts default bloom across thermal frame caps and respects authored levels',async()=>{
    const world=wingWorld({},320,192,()=>{});
    const app=await world.attach({canvas:{}}).ready;
    const post=app.renderer.postProcess, scene=new Scene3D();
    const geometry=createQuadGeometry3D(),material=createUnlitMaterial3D();
    scene.addChild(new Mesh3D(geometry,material));
    scene.background=[0,0,0];
    app.show(scene,createPerspectiveCamera3D().setPosition(0,0,6));
    post.enabled=true;
    const initial=post.bloomLevels;
    const native=world.compose(()=>world.world3D());
    let tick=0,rate=60,pressure=1;
    const clock={ms:0,profile,readFrameStatus(controller){controller.setNativeConditions(rate,pressure);}};
    function levels(bytes) {
      const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
      const word=offset=>view.getUint32(offset,true);
      const end=bytes.length-word(8),start=end-(word(16)>>>16);
      assert.equal(word(start),0x31584657);
      for(let offset=start+16;offset<end;offset+=8+word(offset+4)){
        if(word(offset)===0x31545350)return word(offset+16);
      }
      assert.fail('missing bloom packet');
    }
    function advance(count) {
      let bytes;
      for(let i=0;i<count;i++){
        clock.ms+=1000/rate;
        bytes=native.encode(hud(tick),new Map(),1,tick-1,undefined,clock);
        tick++;
      }
      return levels(bytes);
    }
    try {
      assert.equal(advance(65),initial);
      pressure=2;rate=30;
      assert.equal(advance(90),3,'warm');
      pressure=3;
      assert.equal(advance(90),2,'severe');
      assert.equal(levels(native.recover(1,tick-1)),2);
      app.renderer.postProcess={...post,bloomLevels:6};
      assert.equal(advance(1),6,'a replacement settings object belongs to the game');
      app.renderer.postProcess=post;
      assert.equal(advance(1),2);
      assert.equal(post.bloomLevels,initial,'automatic detail leaves authored settings intact');
      pressure=2;
      assert.equal(advance(455),2,'still warm');
      pressure=1;rate=60;
      assert.equal(advance(630),2,'no immediate upgrade with a higher target');
      assert.equal(advance(680),3);
      assert.equal(advance(620),initial);
      post.bloomLevels=initial;
      pressure=3;rate=30;
      assert.equal(advance(125),initial,'writing the default explicitly takes ownership');
      post.bloomLevels=1;
      assert.equal(advance(1),1);
    } finally {
      world.dispose();
      geometry.dispose();
      material.dispose();
    }
  });
}

function close(a,b) {
  assert.equal(a.length,b.length);
  for (let i=0; i<a.length; i++) assert.ok(Math.abs(a[i]-b[i])<1e-5,a[i]+' != '+b[i]);
}

test('Wing retains the original burst timeline, spin, alpha and world-space motion as CPU instances',()=>{
  const scene=new Scene3D(),camera=createPerspectiveCamera3D().setPosition(0,0,6);
  const adapter=createWingParticles(()=>{});
  for (const space of ['world','local']) {
    const cloud=scene.addChild(new GpuParticles3D({
      count:2,space,seed:299,loop:false,sorted:true,lifetime:1,speed:2,spread:0,
      gravity:[0,-4,0],startSize:1,endScale:0,spin:Math.PI,
      startOpacity:1,endOpacity:0,fadeIn:0,fadeOut:0,startColor:[1,0,0],endColor:[0,0,1]
    }));
    cloud.setPosition(1,0,0);
    cloud.update(.25);
    cloud.setPosition(3,0,0);
    cloud.update(.25);
    const source=cloud.instanceMatrices.slice(),shader=cloud.material.shader;
    const cleanup=[],set=(owner,key,value)=>{
      const saved=owner[key];
      cleanup.unshift(()=>{owner[key]=saved;});
      owner[key]=value;
    };
    try {
      assert.throws(()=>nativeBillboardRow({mesh:cloud,material:cloud.material}),/GPU particle/i);
      adapter(scene,camera,set,cleanup);
      assert.equal(cloud.count,0);
      const mesh=cloud.getChildAt(0);
      assert.ok(mesh instanceof InstancedMesh3D);
      assert.equal(mesh.count,2);
      const matrix=mesh.instanceMatrices;
      close(matrix.subarray(0,3),[0,.5,0]);
      close(matrix.subarray(4,7),[-.5,0,0]);
      close(mesh.instanceColors.subarray(0,4),[.5,0,.5,.5]);
      close(mesh.localToWorld([],matrix.subarray(12,15)),[space==='world'?1:3,.5,0]);
    } finally {
      for (const restore of cleanup) restore();
      cloud.removeFromParent();
      cloud.dispose();
    }
    assert.equal(cloud.numChildren,0);
    assert.equal(cloud.count,2);
    assert.equal(cloud.material.shader,shader);
    assert.deepEqual(cloud.instanceMatrices,source);
  }
});

test('Wing projects the particles a browser draws when count is beyond the capacity or not whole, or colors are short',()=>{
  const scene=new Scene3D(),camera=createPerspectiveCamera3D().setPosition(0,0,6);
  const adapter=createWingParticles(()=>{});
  const cloud=scene.addChild(new GpuParticles3D({
    count:2,space:'local',seed:299,loop:false,sorted:true,lifetime:1,speed:2,spread:0,
    gravity:[0,-4,0],startSize:1,endScale:0,spin:Math.PI,
    startOpacity:1,endOpacity:0,fadeIn:0,fadeOut:0,startColor:[1,0,0],endColor:[0,0,1]
  }));
  cloud.update(.25);
  cloud.update(.25);
  try {
    // A larger value, Infinity included, draws the capacity, a fraction its whole part, a negative value or NaN none.
    for (const [written,shown] of [[5,2],[Infinity,2],[1.5,1],[.5,0],[-1,0],[NaN,0]]) {
      cloud.count=written;
      const cleanup=[],set=(owner,key,value)=>{
        const saved=owner[key];
        cleanup.unshift(()=>{owner[key]=saved;});
        owner[key]=value;
      };
      try {
        adapter(scene,camera,set,cleanup);
        assert.equal(cloud.numChildren,shown?1:0,String(written));
        if (shown) assert.equal(cloud.getChildAt(0).count,shown,String(written));
      } finally {
        for (const restore of cleanup) restore();
      }
      assert.equal(cloud.numChildren,0);
      assert.ok(Object.is(cloud.count,written),String(written));
    }
    // Colors that hold one particle draw one, as the browsers draw no row past their end.
    const colors=cloud.instanceColors,cleanup=[],set=(owner,key,value)=>{
      const saved=owner[key];
      cleanup.unshift(()=>{owner[key]=saved;});
      owner[key]=value;
    };
    cloud.count=2;
    cloud.instanceColors=colors.slice(0,4);
    try {
      adapter(scene,camera,set,cleanup);
      assert.equal(cloud.getChildAt(0).count,1);
      assert.ok(cloud.getChildAt(0).instanceColors.subarray(0,4).every(Number.isFinite));
    } finally {
      for (const restore of cleanup) restore();
      cloud.instanceColors=colors;
    }
  } finally {
    cloud.removeFromParent();
    cloud.dispose();
  }
});

test('Wing submits real E3DB particle, projected decal and HDR accent draws and restores after refusal',async()=>{
  const scene=new Scene3D(),camera=createPerspectiveCamera3D().setPosition(0,0,6);
  const cloud=scene.addChild(new GpuParticles3D({count:8,seed:816,loop:false,duration:.02}));
  const trail=scene.addChild(createTrail3D({points:24,color:[.28,1.46,1.20],opacity:.94}));
  const build=trail.beforeRender;
  trail.push(0,0,0);
  trail.update(.05);
  trail.push(.4,.5,.6);
  const shape=createQuadGeometry3D();
  const decal=createUnlitMaterial3D({depthWrite:false,alphaMode:'blend',opacity:.4});
  const glow=createUnlitMaterial3D({color:[.18,1.48,1.28]});
  scene.addChild(new Mesh3D(shape,decal));
  scene.addChild(new Mesh3D(shape,glow));
  const offset=decal.polygonOffset=[-2,-4],rgb=glow.color,shader=cloud.material.shader;
  const events=new Set(),world=wingWorld({},320,192,name=>events.add(name));
  const app=await world.attach({canvas:{}}).ready;
  app.show(scene,camera);
  const encoder=world.compose(()=>world.world3D());
  try {
    cloud.update(.12);
    const first=encoder.encode(hud(0),new Map(),1,-1);
    assert.equal(Buffer.from(first).toString('ascii',0,4),'E3DB');
    assert.ok(new DataView(first.buffer).getUint32(168,true)>0);
    assert.ok(events.has('trail-hdr-as-tint'));
    assert.equal(trail.beforeRender,build);
    close(trail.material.color,[1,1,1]);
    close(trail.geometry.getAttribute('color').data.subarray(0,4),[.28,1.46,1.2,.94]);
    assert.ok(events.has('particles-as-cpu-instances'));
    assert.ok(events.has('geometric-depth-offset'));
    assert.ok(events.has('unlit-hdr-as-emission'));
    const replay=encoder.recover(1,0);
    cloud.update(.01);
    assert.deepEqual(encoder.recover(1,0),replay);
    assert.throws(()=>encoder.encode(new Uint8Array(),new Map(),1,0),/HUD/);
    assert.equal(cloud.numChildren,0);
    assert.equal(cloud.count,8);
    assert.equal(cloud.material.shader,shader);
    assert.equal(decal.polygonOffset,offset);
    assert.equal(glow.shading,'unlit');
    assert.equal(glow.color,rgb);
    assert.deepEqual([...glow.emissive],[0,0,0]);
    cloud.update(3);
    encoder.encode(hud(1),new Map(),1,0);
  } finally {
    world.dispose();
    cloud.dispose();
    trail.dispose();
    shape.dispose();
    decal.dispose();
    glow.dispose();
  }
});
