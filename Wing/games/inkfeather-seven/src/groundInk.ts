import { createGeometry3D, createUnlitMaterial3D, InstancedMesh3D, Texture3D, loadTexture3D, type Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { mobilePresentation } from './stage.ts';
import type { Run } from './state.ts';

function wetInk() {
  const size=64, data=new Uint8Array(size*size*4);
  const drops=[[0,0,.62,.43],[-.44,.19,.31,.14],[.49,-.16,.32,.21],[.73,-.42,.105,.064],
    [.77,.28,.065,.06],[-.71,-.24,.095,.07],[.12,-.61,.085,.075],[-.88,.32,.055,.035]];
  let seed=317;
  for(let row=0;row<size;row++) for(let col=0;col<size;col++) {
    const x=2*col/(size-1)-1, z=2*row/(size-1)-1;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const grain=seed/4294967296;
    let distance=2;
    for (const [cx,cz,rx,rz] of drops) {
      const dx=(x-cx)/rx, dz=(z-cz)/rz, a=Math.atan2(dz,dx);
      const r=Math.hypot(dx,dz)/(1+.13*Math.sin(3*a+.4)+.10*Math.sin(7*a+z*3));
      distance=Math.min(distance,r);
    }
    const bristle=Math.sin(z*104+x*14+Math.sin(x*15))*.06;
    const edge=distance+bristle+(grain-.5)*.15;
    const coverage=Math.min(1,Math.max(0,(1-edge)*8));
    const rim=Math.exp(-((edge-.84)**2)/.0045);
    const tint=Math.round(46+35*(1-rim)+12*Math.sin(x*13+z*8)+20*grain);
    const at=4*(row*size+col);
    data[at]=tint; data[at+1]=tint+2; data[at+2]=tint+1;
    data[at+3]=Math.round(255*coverage*(.36+.4*rim+.15*grain));
  }
  return new Texture3D({width:size,height:size,data},{name:'ink drying on paper',colorSpace:'srgb',mipmaps:true,
    minFilter:'linear',magFilter:'linear'});
}

// The same atlas impression makes the pooled ink and its smaller satellite
// droplets. They share one instance row, so every drop lifts in the finale.
function stainCluster(brush:number, atlas:boolean, simple:boolean) {
  const positions:number[]=[], indices:number[]=[], uvs:number[]=[];
  const u=atlas?(brush%5)/5:0, v=atlas?1-Math.floor(brush/5)/2:1;
  const du=atlas ? .2 : 1, dv=atlas ? .5 : 1;
  const hand=brush%2 ? 1 : -1;
  const impressions = [[0,0,.88,1.04],[hand*.5,.83,.26,.35],[-hand*.37,1.13,.13,.20],
    [hand*.69,1.47,.10,.135],[hand*.84,1.66,.047,.062],[-hand*.74,-.60,.10,.085]];
  for (const [x,z,rx,rz] of simple ? impressions.slice(0,2) : impressions) {
    const first=positions.length/3;
    positions.push(x-rx,0,z-rz,x+rx,0,z-rz,x+rx,0,z+rz,x-rx,0,z+rz);
    indices.push(first,first+2,first+1,first,first+3,first+2);
    uvs.push(u,v,u+du,v,u+du,v-dv,u,v-dv);
  }
  return createGeometry3D({positions,indices,uvs});
}

/** Write a kill once, in world metres. Each brush shares a material and UV box
 * across its instance pages, including prints restored from a save. */
export function groundInk(g:Play3DGame,w:WingContext<Play3DGame>,run:Run) {
  const scope=w.scenes.scope, request=new AbortController();
  const simple = mobilePresentation();
  const pageSize = simple ? 1024 : 256;
  // At phone scale pair adjacent atlas impressions. All kills retain their own
  // transform, colour and row for the ascent at the end of the battle.
  const brushStride = simple ? 2 : 1;
  const groups=Array.from({length:8 / brushStride},(_,group)=>{
    const brush = group * brushStride;
    const geometry=scope.use(stainCluster(brush,true,simple));
    return {geometry,pages:[] as InstancedMesh3D[]};
  });
  const fallback=scope.use(stainCluster(0,false,simple));
  let ready=false, drawn=0;
  const pages = new Set<InstancedMesh3D>();
  const rows: { mesh: InstancedMesh3D; at: number }[] = [];
  const wash=scope.use(createUnlitMaterial3D({map:scope.use(wetInk()),side:'double',alphaMode:'blend',depthWrite:false}));
  const marks=w.asset('ink-marks');
  if (marks) void loadTexture3D(marks,{signal:request.signal,colorSpace:'srgb',mipmaps:true}).then(texture=>{
    if(request.signal.aborted){texture.dispose();return;}
    wash.map=scope.use(texture);
    ready=true;
    for(const group of groups)for(const mesh of group.pages)mesh.geometry=group.geometry;
  }).catch(()=>{ /* The local pigment mask also works offline. */ });
  scope.use({dispose(){request.abort();for(const group of groups)for(const mesh of group.pages)mesh.removeFromParent();}});
  function draw() {
    while(drawn<run.marks.length) {
      const index=drawn++, mark=run.marks[index], group=groups[Math.floor(mark.brush / brushStride)];
      let mesh=group.pages[group.pages.length-1];
      if(!mesh || mesh.count===mesh.capacity) {
        mesh=new InstancedMesh3D(ready?group.geometry:fallback,wash,pageSize,4);
        mesh.name='岸上留墨 · '+mark.brush;
        mesh.count=0;mesh.receiveShadow=mesh.castShadow=mesh.pickable=false;
        g.scene.addChild(mesh);group.pages.push(mesh);pages.add(mesh);
      }
      const at=mesh.count, a=mark.angle*.5;
      mesh.setTransformAt(at,[mark.x,.012+.0004*(index%7),mark.z],[0,Math.sin(a),0,Math.cos(a)],[mark.radius,1,mark.radius]);
      mesh.setColorAt(at,1,1,1,.81+(index%5)*.04);
      mesh.count=at+1;
      rows.push({mesh,at});
    }
  }
  // Keep the actual instance row for each recorded kill. The finale lifts
  // these pages in place; the frozen run retains its original ground metres.
  return { draw, rows, pages };
}
