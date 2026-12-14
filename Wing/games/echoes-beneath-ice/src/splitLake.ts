import { tune } from './tuning.ts';
import { PlanarReflection3D,createGeometry3D,createStandardMaterial3D,Mesh3D, type Material3D, type Play3DGame, type Water3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { defineModel } from './kit/model3d.ts';
import { iceInk, type IceStroke } from './lakeInk.ts';
import { groundPrintUVs,iceNormalPlate,printPlate } from './woodcut.ts';

type Point=[number,number];
const clampIceFraction=(x:number)=>Math.max(0,Math.min(1,x));
const smooth=(x:number)=>{const u=clampIceFraction(x);return u*u*(3-2*u);};
const border:Point[]=[[-.97,-.37],[-.83,-.68],[-.65,-.79],[-.42,-.96],[-.16,-.94],[.12,-1],[.43,-.92],[.75,-.78],[.84,-.61],[1,-.34],[.95,-.12],[1,.14],[.90,.48],[.68,.76],[.39,.83],[.16,.99],[-.16,.94],[-.44,1],[-.64,.83],[-.86,.65],[-.95,.35],[-1,.09],[-.93,-.12]];

function trim(poly:Point[],nx:number,nz:number,limit:number):Point[]{
  const out:Point[]=[];
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],u=a[0]*nx+a[1]*nz-limit,v=b[0]*nx+b[1]*nz-limit;
    if(u<=.000001)out.push(a);
    if((u<0)!==(v<0)){const t=u/(u-v);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}
  }
  return out;
}
function crooked(a:Point,b:Point){
  const reverse=a[0]>b[0]+.00001||Math.abs(a[0]-b[0])<.00001&&a[1]>b[1],p=reverse?b:a,q=reverse?a:b;
  const dx=q[0]-p[0],dz=q[1]-p[1],d=Math.hypot(dx,dz),bend=Math.sin((p[0]+q[1])*2.7)*Math.min(.39,d*.10);
  const at=(t:number,n:number):Point=>[p[0]+dx*t-dz/(d||1)*n,p[1]+dz*t+dx/(d||1)*n];
  const line=d>1.4?[p,at(.34,bend),at(.48,-bend*.73),at(.70,bend*.35),q]:[p,q];
  return reverse?line.reverse():line;
}
/** 从关卡表的板芯裁出共边多边形；同一条边两侧用完全相同的弯折点。坐标使用冰面的米。 */
function iceLayout(seeds:readonly (readonly number[])[],radius:number,halfX=radius,halfZ=radius,shape='circle'){
  const outline:Point[]=shape==='rect'?[[-1,-.86],[-.91,-1],[.88,-1],[1,-.90],[1,.90],[.92,1],[-.89,1],[-1,.87]]:border;
  const margin=shape==='rect'?1.08:1.25;
  const rim=outline.map(([x,z]):Point=>[x*halfX*margin,z*halfZ*margin]);
  return seeds.map(([x,z],i)=>{
    let poly=rim;
    for(const [j,[xx,zz]] of seeds.entries()){
      if(i===j)continue;
      poly=trim(poly,xx-x,zz-z,(xx*xx+zz*zz-x*x-z*z)*.5);
    }
    const ring:Point[]=[];
    for(let n=0;n<poly.length;n++)ring.push(...crooked(poly[n],poly[(n+1)%poly.length]).slice(0,-1));
    return {x,z,ring};
  }).filter(p=>p.ring.length>=3);
}
export function splitLake(game:Play3DGame,wing:WingContext<Play3DGame>,seeds:readonly (readonly number[])[],radius:number,water:Water3D,halfX=radius,halfZ=radius,shape='circle'){
  const patches=iceLayout(seeds,radius,halfX,halfZ,shape),materials=new Set<Material3D>(),strokes:IceStroke[]=[];
  // Solid ice and moving water cannot share one screen-space mirror plane.
  const iceMirror=new PlanarReflection3D(game.app.quality==='low'?{width:320,height:240}:{width:512,height:384});
  iceMirror.shadows=false;
  // Use the scene mirror for reflections. Frost scatters the directional highlight across the plate.
  let reflectionStrength=tune(wing,'iceReflection')*.90;
  const iceMap=printPlate('ice'),iceNormals=iceNormalPlate();
  const applyIceSurface=(thing:ReturnType<typeof wing.slot3d>,cx:number,cz:number)=>{
    thing.node.traverse(node=>{if(node instanceof Mesh3D)for(const mat of Array.isArray(node.material)?node.material:[node.material]){
      groundPrintUVs(node.geometry,cx,cz);
      mat.map=iceMap;mat.normalMap=iceNormals;mat.normalScale=.16;
      materials.add(mat);
      mat.reflectionMap=iceMirror.texture;
      mat.reflectionStrength=reflectionStrength;mat.reflectionDistortion=.009;
      mat.roughness=.62;mat.metallic=0;
      mat.touch();
    }});
  };
  const seen=new Set<string>();
  const floes=patches.map(({x,z,ring},i)=>{
    const xs=ring.map(v=>v[0]),zs=ring.map(v=>v[1]),cx=(Math.min(...xs)+Math.max(...xs))/2,cz=(Math.min(...zs)+Math.max(...zs))/2;
    const local=ring.map(([px,pz]):Point=>[px-cx,cz-pz]);
    const w=Math.max(...xs)-Math.min(...xs),d=Math.max(...zs)-Math.min(...zs);
    // A blue stratum between the dark bed and white frost shows through the split. Keep the surface at y=0.
    const key=local.map(p=>p.map(v=>v.toFixed(2)).join('_')).join('-');
    const model=defineModel('wharf-floe-'+i+'-'+hash(key),m=>{
      const bed=m.extrude(local,.241,0x15405b).turn(-90,0,0).ground().name('深色冰床');
      const edge=m.extrude(local,.089,0x60b7b7).turn(-90,0,0).on(bed).sink(.012).name('透青冰芯');
      m.extrude(local,.054,[0x557787,0x618591,0x527988,0x648891][i%4]).turn(-90,0,0).on(edge).sink(.012).name('雾面霜层');
    });
    const thing=wing.slot3d('ice-plate',{id:'wharf-floe-'+i,width:w,height:.36,depth:d,fallback:()=>model.add(game)});
    thing.x=cx;thing.y=-.36;thing.z=cz;
    applyIceSurface(thing,cx,cz);
    for(let n=0;n<ring.length;n++){
      const a=ring[n],b=ring[(n+1)%ring.length],key=[a,b].map(p=>p.map(v=>v.toFixed(3)).join(',')).sort().join('/');
      if(seen.has(key))continue;seen.add(key);
      const progress=Math.min(.72,Math.hypot((a[0]+b[0])*.5,(a[1]+b[1])*.5)/14);
      strokes.push({path:[a,b],color:i%3?0x92dcdf:0xc1f4e8,width:.021,begin:progress,end:Math.min(1,progress+.31)});
    }
    // 每块冰内的冻气、细平行刮痕和乳白透镜随板同浮同沉，裂开以后仍服帖于各自的冰皮。
    const needles:IceStroke[]=[];
    // Taper frost strokes towards the cracks. They share the plate's ink mesh and tilt with it.
    for(let j=0;j<ring.length;j++){
      const a=ring[j],b=ring[(j+1)%ring.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
      if(len<.44)continue;
      const edge=(t:number,inset:number):Point=>[a[0]+t*dx-cx-inset*dz/len,a[1]+t*dz-cz+inset*dx/len];
      const broken=.5+.18*Math.sin(2.349*j+i);
      needles.push({path:[edge(.07,.018),edge(broken,.026),edge(.95,.019)],
        width:t=>.003+.024*Math.sin(Math.PI*t),color:(j+i)%3?0xd4eeea:0x9cddd9});
      if(len>1.1&&(j+i)%3===0){
        needles.push({path:[edge(broken,.035),edge(broken+.06,.094),edge(broken+.10,.106),edge(broken+.16,.25)],
          width:t=>.012*(1-t),color:0x9ddadf});
      }
    }
    for(let j=0;j<17;j++){
      const a=ring[(j*7+i)%ring.length],b=ring[(j*7+i+1)%ring.length],u=.19+((j*19)%79)/100,t=.21+(j%5)*.105;
      const px=x+(a[0]*(1-u)+b[0]*u-x)*t-cx,pz=z+(a[1]*(1-u)+b[1]*u-z)*t-cz;
      const tilt=.13+.15*Math.sin(i),length=.078+.035*((j*13)%15),offset=.045*Math.sin(j*1.7+i);
      needles.push({path:[[px,pz],[px+length*.54,pz-tilt*length*.54+offset],[px+length,pz-tilt*length]],width:.004+(j%4)*.0018,color:[0x56818b,0x345a67,0x477681,0x6b8c90][j%4]});
      if(j%4===0)needles.push({path:[[px,pz],[px+length*.54,pz-tilt*length*.54-.025],[px+length,pz-tilt*length]],width:u=>.018*Math.sin(Math.PI*u)+.003,color:0xc5c6b8});
    }
    const grain=iceInk('冰皮 · 冻气走向',needles,.365,false,true);grain.material.opacity=.39;thing.node.addChild(grain.mesh);
    return {thing,cx,cz,x,z,i,ring,grain};
  });
  // 浮冰裂开后，水沫在可步行范围内凝成一层带真实高光与倒影的半透明新凝青冰。
  const positions:number[]=[],colors:number[]=[],glazeNormals:number[]=[];
  const frost=(x:number,z:number,shade:number)=>{
    positions.push(x,-.002,z);
    glazeNormals.push(0,1,0);
    colors.push(.102*shade,.291*shade,.351*shade);
  };
  for(const patch of patches){
    for(let i=0;i<patch.ring.length;i++){
      const a=patch.ring[i],b=patch.ring[(i+1)%patch.ring.length];
      frost(patch.x,patch.z,.76);
      frost(a[0],a[1],.96+.06*Math.sin(a[0]*5+a[1]*3));
      frost(b[0],b[1],.96+.06*Math.sin(b[0]*5+b[1]*3));
    }
  }
  const glazeGeometry=createGeometry3D({positions,colors,normals:glazeNormals});
  groundPrintUVs(glazeGeometry,0,0);
  const glazeMaterial=createStandardMaterial3D({
    vertexColors:true,side:'double',map:iceMap,normalMap:iceNormals,normalScale:.18,
    roughness:.56,metallic:0,alphaMode:'blend',opacity:.84
  });
  glazeMaterial.reflectionMap=iceMirror.texture;
  glazeMaterial.reflectionStrength=reflectionStrength*.82;
  glazeMaterial.reflectionDistortion=.007;
  glazeMaterial.touch();
  // Ice at rest skips its transform update. Apply edits to both reflective layers immediately.
  const stopReflection=wing.onTune('iceReflection',value=>{
    if(typeof value!=='number'||!Number.isFinite(value))return;
    reflectionStrength=value*.90;
    for(const mat of materials){mat.reflectionStrength=reflectionStrength;mat.touch();}
    glazeMaterial.reflectionStrength=reflectionStrength*.82;
    glazeMaterial.touch();
  });
  const glaze=new Mesh3D(glazeGeometry,glazeMaterial);
  glaze.name='板间新凝的青冰';glaze.receiveShadow=true;glaze.visible=false;game.scene.addChild(glaze);
  // 主冰片下沉时，脚下原地裂出一片浮冰，托住剑手滑往复位岸标。
  const scaleModel=defineModel('wharf-footing',m=>{
    const rim:Point[]=[[-.79,-.26],[-.70,-.57],[-.30,-.67],[-.06,-.62],[.33,-.71],[.72,-.34],[.80,.17],[.54,.44],[.28,.43],[.09,.66],[-.39,.63],[-.51,.39],[-.75,.27]];
    const edge=m.extrude(rim,.215,0x347688).turn(-90,0,0).ground().name('浮冰蓝断面');
    m.extrude(rim,.06,0x4d7b99).turn(-90,0,0).on(edge).sink(.014).name('脚下带霜冰皮');
  });
  const foothold=wing.slot3d('ice-plate',{id:'travelling-shard',width:1.59,height:.261,depth:1.37,fallback:()=>scaleModel.add(game)});
  applyIceSurface(foothold,0,0);
  foothold.visible=false;
  const lightning=iceInk('换相 · 全湖冰脉',strokes,.044,true);lightning.mesh.visible=false;game.scene.addChild(lightning.mesh);
  let lastPhase=1,wasBreaking=false;
  function draw(phase:number,frame:number,under:boolean,bx:number,bz:number,hx:number,hz:number,quiet:boolean){
    if(!under&&!wasBreaking&&phase===lastPhase)return;
    wasBreaking=under;lastPhase=phase;
    const elapsed=under?frame:96;
    const open=phase===2?smooth((elapsed-3)/24):0;
    glaze.visible=phase===2 && (!under || frame>=76);
    if(glaze.visible)glaze.setPosition(0,under?-.38*(1-smooth((frame-76)/16)):0,0);
    const heave=under?Math.sin(Math.PI*clampIceFraction((frame-4)/84)):0;
    const drain=under?smooth((frame-15)/18)*(1-smooth((frame-60)/36)):0;
    // 同一深水口可以跨过两板共边，板芯随与水口的距离连续起伏。
    let closest=Infinity;
    for(const f of floes)closest=Math.min(closest,Math.hypot(f.x-bx,f.z-bz));
    for(const f of floes){
      const {thing,x,z,i}=f,dist=Math.hypot(x,z)||1,delay=Math.min(9,dist*.8);
      const kick=under?Math.sin(Math.PI*clampIceFraction((frame-delay-3)/75)):0;
      const distBoss=Math.hypot(x-bx,z-bz),length=distBoss||1;
      const dx=(x-bx)/length,dz=(z-bz)/length;
      const immersion=1-smooth((distBoss-closest)/1.6);
      const spread=open*(.14+dist*.027)+(quiet?.19:.54)*kick;
      thing.x=f.cx+x/dist*spread+dx*drain*(.18+.54*immersion);
      thing.z=f.cz+z/dist*spread+dz*drain*(.18+.54*immersion);
      const lost=drain*immersion*1.30;
      thing.y=-.36+kick*Math.sin(i*1.71+.9)*(quiet?.08:.26)-lost;
      thing.rotationX=kick*(quiet?2:8)*Math.sin(i*2.39+.7);
      thing.rotationZ=kick*(quiet?2:9)*Math.cos(i*1.58+.4);
      thing.scaleX=thing.scaleZ=1-.072*open-.058*kick;
    }
    foothold.visible=under&&frame>2&&frame<96;
    if(foothold.visible){
      foothold.x=hx;foothold.z=hz;
      foothold.y=-.32+.062*smooth((frame-4)/12)-.25*smooth((frame-84)/12);
      foothold.rotationZ=(quiet?.4:1.9)*Math.sin(frame*.069)*heave;
      foothold.rotationY=-11+3*heave;
    }
    lightning.mesh.visible=under&&frame>=1&&frame<40;
    if(lightning.mesh.visible){lightning.reveal(Math.max(.07,clampIceFraction(frame/24)));lightning.material.opacity=(1-smooth((frame-23)/17))*(quiet?.56:.93);}
    // 平静模式保留蓝色水隙、下潜和出水三种读点，收低水浪和板块的摆幅。
    water.amplitude=.029+.062*open+(quiet?.08:.36)*heave;
    water.setPosition(0,-.32+(quiet?.05:.13)*heave,0);
  }
  return {iceMirror,glaze,floes:[...floes.map(f=>f.thing),foothold],seam:lightning.mesh,draw,dispose(){
    stopReflection();glaze.removeFromParent();glazeGeometry.dispose();glazeMaterial.dispose();
    lightning.dispose();floes.forEach(f=>f.grain.dispose());for(const m of materials){m.reflectionMap=undefined;m.normalMap=undefined;m.roughness=.8;m.touch();}
    iceMirror.dispose();
  }};
}
function hash(s:string){let h=17;for(let i=0;i<s.length;i++)h=Math.imul(h,31)+s.charCodeAt(i)|0;return (h>>>0).toString(36);}
