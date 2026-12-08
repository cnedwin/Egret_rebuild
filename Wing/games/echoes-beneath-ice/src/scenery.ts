import { defineModel, type ModelKind, type Vec3 } from './kit/model3d.ts';
import { dockModel, postModel, hallModel, shoreModel } from './models.ts';
import { hollowBell } from './guardians.ts';
import { Mesh3D,type Material3D,type Play3DGame,type PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { catalog,type arenaFor } from './data.ts';
import {iceInk,type IceStroke} from './lakeInk.ts';
import { landingRadius,postObscuresDuel,postOpacity,type StandingBounds,type ViewPoint } from './sightlines.ts';
const stone=0x59696c,tile=0x344955,shoreWood=0x785440,shoreGold=0xb58a54,white=0xa7b7ad;
const gauge=defineModel('gauge-post',m=>{
 const base=m.taper(.48,.34,.31,stone,7).ground().name('浸水脚');
 const stem=m.box(.41,2.55,.32,0x738784,{bevel:.041}).on(base).sink(.08).name('水尺石身');
 m.prism(.32,.11,shoreGold,6).on(stem).sink(.05).material('metal').name('铜表冠');
 m.box(.45,.080,.36,0xa9825c,{bevel:.014}).at(0,1.602,0).material('metal').name('涨水留环');
 for(let i=0;i<11;i++){const length=i%3===0?.26:.133;m.box(length,.031,.03,i%3===0?0xd4b680:0x334852).at(-.18+length*.5,.38+i*.188,.155).name('刻度'+i);}
});
const capstan=defineModel('capstan',m=>{
 const pad=m.prism(1.18,.22,stone,8).ground().name('绞盘石基');
 const base=m.taper(.73,.57,.35,0x594f43,8).on(pad).sink(.05).name('盘座');
 const hub=m.prism(.53,.85,shoreWood,10).on(base).sink(.09).name('木盘芯');
 const lid=m.prism(.83,.13,0x83775b,10).on(hub).name('压盘');
 const cable:Vec3[]=Array.from({length:40},(_,i)=>{
   const a=i*Math.PI/6;return [.55*Math.cos(a),.67+i*.014,.55*Math.sin(a)];
 });
 m.tube(cable,.064,0xab8b5c,5).name('绞盘上收紧的三股缆');
 for(let i=0;i<3;i++)m.box(2.4,.12,.13,0x72563f,{bevel:.018}).turn(0,i*60,0).on(lid).sink(.09).name('扳梢'+i);
 m.prism(.22,.16,shoreGold,8).on(lid).name('铜销');
});
const basin=defineModel('basin',m=>{
 const foot=m.prism(.85,.20,stone,6).ground().name('陶盏座');
 for(let i=0;i<3;i++){const a=i*Math.PI*2/3;m.limb([Math.cos(a)*.54,.18,Math.sin(a)*.54],[Math.cos(a)*.36,.80,Math.sin(a)*.36],.13,0x867864,{end:.10,sides:6}).name('三足'+i);}
 const cup=m.taper(.39,.92,.48,0x65968c,12).at(0,.92,0).name('青釉盏身');
 m.prism(.93,.081,0xbac5a9,12).on(cup).sink(.042).name('修补瓷口');
 m.prism(.85,.026,0x395a65,12).on(cup).move(0,.029,0).name('盏中积水');
 for(const d of [-1,1])m.tube([[d*.80,1.12,.29],[d*.75,1.07,.32],[d*.71,1.06,.37],[d*.67,1.01,.36]],.014,shoreGold,4).material('metal').name('缺口铜缮');
});
const gate=defineModel('gate',m=>{
 for(const x of [-1.78,1.78]){
   const base=m.box(.77,.48,.86,stone,{bevel:.06}).ground().move(x,0,0).name('门墩');
   m.box(.36,2.63,.47,shoreWood,{bevel:.03}).on(base).sink(.09).name('门柱');
 }
 const bar=m.box(4.25,.29,.61,0x745b48).at(0,3.01,0).name('门楣');
 const roof=m.wedge(4.96,.72,1.52,tile).on(bar).sink(.052).name('冰瓦门顶');
 m.box(4.87,.075,.11,white).on(roof).sink(.026).name('雪脊');
 m.box(1.21,.37,.12,0x526660,{bevel:.043}).beside(bar,'front').sink(.081).name('无字刻石');
});
const gallery=defineModel('gallery',m=>{
 const base=m.box(2.58,.28,5.92,stone,{bevel:.053}).ground().name('廊基');
 for(const z of [-2.36,2.36])for(const x of [-.85,.88]){
   const pad=m.taper(.28,.20,.21,0x788181,8).on(base,{x,z}).name('廊础');
   m.prism(.13,2.55,0x805743,8).on(pad).sink(.05).name('廊柱');
 }
 const beam=m.box(2.18,.20,5.7,shoreWood).at(0,3.04,0).name('廊梁');
 const lower=m.wedge(6.13,.57,3.25,tile).turn(0,90,-2).on(beam).sink(.09).name('外坡下檐');
 const upper=m.wedge(6.15,.46,2.05,0x425661).turn(0,90,2).on(lower,{x:-.23}).sink(.24).name('内坡上檐');
 m.box(.12,.081,6.06,white).on(upper).sink(.022).name('雪棱');
 for(const z of [-2.36,2.36])for(const x of [-.85,.88])
   m.limb([x,2.54,z],[x,2.98,z+(z>0?-.58:.58)],.094,0x92765a,{end:.080,sides:5}).name('廊柱斜撑');
});
const frame=defineModel('bell-frame',m=>{
 const plinth=m.box(5.72,.41,2.40,stone,{bevel:.09}).ground().name('殿后钟台');
 for(const x of [-1.93,1.93]){const pad=m.taper(.42,.32,.26,0x82877b,8).on(plinth,{x}).name('钟架础');m.prism(.23,3.41,shoreWood,8).on(pad).sink(.05).name('钟架梁柱');}
 const beam=m.box(4.78,.36,.48,0x845f41,{bevel:.036}).at(0,4.04,0).name('横轴');
 for(const sign of [-1,1]){
   m.limb([1.93*sign,3.08,0],[1.1*sign,3.96,0],.095,0x725842,{sides:6}).name('承钟八字撑');
   m.box(.30,.38,.51,0x9c7a50,{bevel:.025}).at(1.93*sign,4.04,0).material('metal').name('横轴铜箍');
 }
 m.limb([0,4,0],[0,3.37,0],.13,shoreGold,{sides:8}).name('悬索');
 hollowBell(m,0,2.62,0,2.22,0).name('钟瓣与悬舌');
});
const landmarkModels:Record<string,ModelKind>={'gauge-post':gauge,capstan,basin,gate,gallery,'bell-frame':frame,dock:dockModel,'reed-post':postModel,'bell-hall':hallModel};
type Arena=ReturnType<typeof arenaFor>;
const shoreAngles:Record<string,number[]>={pole:[-.92,-.52,.28,.77,1.32,2.74],heron:[-.80,-.42,.09,.51,1,2.27],winch:[-1.2,-.94,.2,.53,1.72,2.8],cup:[-.84,-.52,-.18,.22,.59,.87,1.36,2.03],eave:[-.41,-.04,.34,2.74,3.12],bell:[-.96,-.61,-.26,.18,.60,.97,1.42,2.55]};

/** 槽模型共用材质。每根柱只在半透明期间换上自己的副本，完整显示时仍参加原材质的批次。 */
function fadingPost(thing:PlayThing3D) {
 let opacity=1;
 const surfaces=new Map<Mesh3D,{solid:Mesh3D['material'];fade:Mesh3D['material'];shadow:boolean}>();
 const paints=new Map<Material3D,Material3D>();
 function translucent(solid:Material3D) {
   const known=paints.get(solid);
   if(known)return known;
   const fade=solid.clone();
   fade.alphaMode='blend';fade.depthWrite=false;
   paints.set(solid,fade);
   return fade;
 }
 return {
   update(blocked:boolean,dt:number){
     const next=postOpacity(opacity,blocked,dt);
     if(next===opacity)return;
     // 已换入的网格也可能在淡出半途才挂到槽节点。按实例登记，无须动其他桩的共享材质。
     if(next<1)thing.node.traverse(node=>{
       if(!(node instanceof Mesh3D)||surfaces.has(node))return;
       const solid=node.material;
       const fade=Array.isArray(solid)?solid.map(translucent):translucent(solid);
       surfaces.set(node,{solid,fade,shadow:node.castShadow});
       node.material=fade;node.castShadow=false;
     });
     if(opacity===1 || next===1)for(const [mesh,s] of surfaces){
       mesh.material=next===1?s.solid:s.fade;
       mesh.castShadow=next===1 && s.shadow;
     }
     opacity=next;
     thing.visible=opacity>0;
     for(const [original,fade] of paints)fade.opacity=original.opacity*opacity;
   },
   dispose(){
     for(const [mesh,s] of surfaces){mesh.material=s.solid;mesh.castShadow=s.shadow;}
     for(const material of paints.values())material.dispose();
   }
 };
}
export function shoreLayout(game:Play3DGame,w:WingContext<Play3DGame>,arena:Arena){
 const obstacles:(StandingBounds & {thing:PlayThing3D;post?:ReturnType<typeof fadingPost>})[]=[];
 const glints:{x:number;y:number;z:number;lamp:PlayThing3D;ink:ReturnType<typeof iceInk>}[]=[];
 function lightInk(lamp:PlayThing3D,x:number,y:number,z:number){
   const strokes:IceStroke[]=[];
   for(let i=0;i<19;i++){
     const u=i/18,shift=(Math.sin(i*4.31)+Math.sin(i*2.13))*.087;
     const width=(.09+.29*Math.sin(u*Math.PI))*(.43+.57*Math.abs(Math.cos(i*2.9)));
     const along=(u-.5)*2.16;
     strokes.push({path:[[shift-width,along],[shift,along+.012*Math.sin(i)],[shift+width*.94,along-.010]],
       width:t=>.003+(.016+.012*Math.sin(u*Math.PI))*Math.sin(t*Math.PI),color:i%4===2?0xffc57f:0xe98136});
   }
   const ink=iceInk('灯下水纹',strokes,.019,true);
   ink.material.opacity=.61;game.scene.addChild(ink.mesh);glints.push({x,y,z,lamp,ink});
 }
 for(const [i,p] of arena.landmarks.entries()){
   const m=landmarkModels[p.slot];if(!m)continue;
   const [width,height,depth]=m.size,opts={id:arena.id+'-'+p.slot+'-'+i,width,height,depth,fallback:()=>m.add(game)};
   // 字面槽名让 Wing 能逐型替换；位置、重复次数和选择均取自这一关的数据行。
   const thing=w.slot3d(p.slot,opts);
   thing.x=p.x;thing.z=p.z;thing.y=p.slot==='dock'?-.88:p.slot==='reed-post'?-.21:-.08;
   if('scale' in p && typeof p.scale==='number')thing.scale=p.scale;
   thing.rotationY=p.slot==='gallery'&&p.x<0?180:p.slot==='dock'&&arena.bossId==='winch'?31:p.slot==='bell-hall'?-10:0;
   if(p.slot==='reed-post')lightInk(thing,p.x,thing.y+1.55*thing.scale,p.z);
   if(p.slot==='bell-hall'){
     const a=thing.rotationY*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
     for(const x of [-1.85,1.85])lightInk(thing,p.x+(c*x+s*1.38)*thing.scale,thing.y+2.32*thing.scale,p.z+(c*1.38-s*x)*thing.scale);
   }
   obstacles.push({x:p.x,z:p.z,r:Math.hypot(width,depth)*.50*thing.scale,bottom:thing.y,top:thing.y+height*thing.scale,thing,
       post:p.slot==='gauge-post'||p.slot==='reed-post'?fadingPost(thing):undefined});
   if(['bell-hall','bell-frame','basin','gate','capstan'].includes(p.slot))game.lamp(0xeab67d,{x:p.x,y:1.7,z:p.z+.72},{range:4.6,intensity:p.slot==='bell-hall'?.64:1.75});
 }
 for(const [i,a] of (shoreAngles[arena.bossId]??shoreAngles.pole).entries()){
   const rock=w.slot3d('shore',{id:'shore-'+i,width:6.2,height:1,depth:3.07,fallback:()=>shoreModel.add(game)});
   rock.x=Math.sin(a)*(arena.halfX+4.7);rock.z=-Math.cos(a)*(arena.halfZ+4.9);rock.y=-.79+(i%3)*.046;rock.rotationY=18+i*37;rock.scaleX=1.15+i%3*.19;
   obstacles.push({x:rock.x,z:rock.z,r:Math.hypot(6.2*rock.scaleX,3.07)*.5,bottom:rock.y,top:rock.y+1,thing:rock});
 }
 return {obstacles,onIce:glints.map(g=>g.ink.mesh),clearView(camera:ViewPoint,hx:number,hz:number,bx:number,bz:number,dt:number,duel:boolean){
   const {x:cx,z:cz}=camera;
   const landing=landingRadius(catalog.playerStats[0]);
   // 镜头到剑手、首领各取一条逐渐加宽的通道，涵盖出刀距离和脚下的裂冰，包含相机落在建筑包围圆内的情形。
   const blocked=(o:typeof obstacles[number],x:number,z:number)=>{
     const dx=x-cx,dz=z-cz,len=Math.hypot(dx,dz)||1;
     const along=((o.x-cx)*dx+(o.z-cz)*dz)/len;
     if(along< -o.r||along>len+o.r*.35)return false;
     const t=Math.max(0,Math.min(1,along/len)),gap=Math.hypot(o.x-cx-dx*t,o.z-cz-dz*t);
     return gap<o.r+.55+1.65*t;
   };
   for(const o of obstacles){
     if(o.post && duel){
       o.post.update(postObscuresDuel(camera,o,hx,hz,bx,bz,landing),dt);
     }else o.thing.visible=!(blocked(o,hx,hz)||blocked(o,bx,bz));
   }
   // 镜像灯心到观察者的射线与冰面相交，短横纹顺着这一束暖光断续铺开。
   for(const g of glints){
     const t=g.y/Math.max(.1,camera.y+g.y);
     const px=g.x+(cx-g.x)*t,pz=g.z+(cz-g.z)*t;
     g.ink.mesh.visible=g.lamp.visible;
     g.ink.mesh.setPosition(px,0,pz);g.ink.mesh.setRotation(0,Math.atan2(cx-g.x,cz-g.z),0);
   }
 },dispose(){for(const o of obstacles)o.post?.dispose();for(const g of glints)g.ink.dispose();}};
}
