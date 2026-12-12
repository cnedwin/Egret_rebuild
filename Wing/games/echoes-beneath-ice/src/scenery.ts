import { defineModel, type ModelKind, type Vec3 } from './kit/model3d.ts';
import { dockModel, postModel, hallModel, shoreModel } from './models.ts';
import { hollowBell } from './guardians.ts';
import { createGeometry3D,createUnlitMaterial3D,Mesh3D,type Material3D,type Play3DGame,type PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { catalog,type arenaFor } from './data.ts';
import { landingRadius,postObscuresDuel,postOpacity,type StandingBounds,type ViewPoint } from './sightlines.ts';
const stone=0x59696c,tile=0x344955,shoreWood=0x785440,shoreGold=0xc29258,white=0xd6e6ee;
const gauge=defineModel('gauge-post',m=>{
 const plinth=m.prism(.52,.13,0x4e5d60,10).ground().name('十角浸水基座');
 const base=m.taper(.45,.33,.21,stone,10).on(plinth).sink(.02).name('覆莲水尺础');
 m.box(.26,.046,.26,white).on(plinth,{x:.24,z:.20}).sink(.012).name('础肩积雪');
 const stem=m.box(.41,2.52,.32,0x738784,{bevel:.048}).on(base).sink(.06).name('水尺青石身');
 m.box(.46,.082,.37,0xb3895e,{bevel:.018}).at(0,1.602,0).material('metal').name('涨水青铜留环');
 for(const s of [-1,1])m.prism(.036,.045,shoreGold,8).turn(0,0,90).at(s*.24,1.602,0).material('metal').name('铜环铆耳'+s);
 for(let i=0;i<11;i++){
   const major=i%3===0,length=major?.27:.14;
   m.box(length,.032,.034,major?0xdcb97e:0x334852,{bevel:.005}).at(-.18+length*.5,.38+i*.188,.158).material(major?'metal':'matte').name('水尺刻度'+i);
 }
 const neck=m.box(.47,.075,.38,shoreGold,{bevel:.016}).on(stem).sink(.03).material('metal').name('柱头铜斗口');
 const cap=m.taper(.38,.12,.16,0x9e7449,4).turn(0,45,0).on(neck).sink(.015).material('metal').name('四阿铜表冠');
 m.box(.42,.036,.34,white,{bevel:.012}).on(neck,{x:-.04}).sink(.01).name('冠沿薄雪');
 m.ball(.062,0xdfb174,1).on(cap).sink(.015).material('metal').name('表冠铜宝珠');
});
const capstan=defineModel('capstan',m=>{
 const pad=m.prism(1.20,.22,stone,12).ground().name('绞盘条石基');
 m.box(.54,.045,.42,white,{bevel:.015}).on(pad,{x:-.46,z:.35}).sink(.01).name('石基覆雪');
 const base=m.taper(.76,.58,.34,0x594f43,12).on(pad).sink(.05).name('覆盆盘座');
 m.ring(12,.64,i=>m.box(.09,.07,.12,0x49585e,{bevel:.012}).on(pad).sink(.01).material('metal').name('止退铁棘齿'+i));
 const hub=m.prism(.53,.86,shoreWood,14).on(base).sink(.09).name('圆木盘芯');
 m.prism(.555,.065,shoreGold,14).on(base,{y:.06}).material('metal').name('下盘青铜箍');
 m.prism(.555,.065,shoreGold,14).on(hub).sink(.12).material('metal').name('上盘青铜箍');
 const lid=m.prism(.84,.13,0x83775b,12).on(hub).sink(.02).name('十角压盘');
 const cable:Vec3[]=Array.from({length:40},(_,i)=>{
   const a=i*Math.PI/6;return [.56*Math.cos(a),.67+i*.014,.56*Math.sin(a)];
 });
 m.tube(cable,.062,0xb08f5e,8).name('绞盘上收紧的三股缆');
 for(let i=0;i<3;i++){
   m.box(2.40,.115,.128,0x72563f,{bevel:.022}).turn(0,i*60,0).on(lid).sink(.085).name('扳梢横木'+i);
   for(const s of [-1,1]){
     const a=(i*60)*Math.PI/180;
     m.box(.14,.128,.142,shoreGold,{bevel:.016}).turn(0,i*60,0).at(Math.cos(a)*1.14*s,1.345,-Math.sin(a)*1.14*s).material('metal').name('扳梢铜护套'+i+'-'+s);
   }
 }
 const pin=m.taper(.23,.18,.16,shoreGold,12).on(lid).sink(.02).material('metal').name('主轴青铜销');
 m.dome(.17,white,10).on(pin).sink(.03).name('轴顶积雪');
});
const basin=defineModel('basin',m=>{
 const foot=m.prism(.88,.18,stone,8).ground().name('八角青石承盘');
 m.taper(.74,.62,.08,0x4b595c,8).on(foot).sink(.015).name('承盘束腰座');
 m.box(.38,.042,.32,white,{bevel:.014}).on(foot,{x:.36,z:-.28}).sink(.01).name('承盘积雪');
 for(let i=0;i<3;i++){
   const a=i*Math.PI*2/3;
   m.limb([Math.cos(a)*.55,.18,Math.sin(a)*.55],[Math.cos(a)*.37,.86,Math.sin(a)*.37],.128,0x7d705e,{end:.098,sides:10}).name('三足兽腿'+i);
   m.prism(.115,.045,shoreGold,10).at(Math.cos(a)*.45,.54,Math.sin(a)*.45).material('metal').name('足节铜箍'+i);
 }
 const cup=m.lathe([[0,.78],[.34,.79],[.58,.88],[.79,1.04],[.92,1.24],[.96,1.38],[.90,1.39],[.84,1.25],[.67,1.08],[0,1.06]],0x649a90,16).at(0,1.09,0).material('gem').name('影青釉弧腹大盏');
 m.prism(.84,.032,0x274e5c,16).at(0,1.24,0).material('gem').name('盏中寒泉');
 m.prism(.22,.024,0xd9f0f7,7).at(.24,1.255,-.14).material('gem').name('盏内浮冰');
 m.lathe([[.89,1.34],[.97,1.35],[.97,1.40],[.89,1.40]],0xc7ceb6,16).at(0,1.37,0).name('修补白釉口沿');
 for(const d of [-1,1])m.tube([[d*.82,1.38,.36],[d*.76,1.30,.41],[d*.70,1.22,.43],[d*.64,1.14,.40]],.016,shoreGold,6).material('metal').name('金缮铜锔纹'+d);
 void cup;
});
const gate=defineModel('gate',m=>{
 for(const x of [-1.78,1.78]){
   const plinth=m.box(.84,.24,.92,0x4c5b5e,{bevel:.05}).ground().move(x,0,0).name('须弥门墩座');
   const base=m.taper(.42,.33,.26,stone,10).on(plinth).sink(.02).name('覆盆石柱础');
   m.box(.26,.042,.30,white).on(plinth,{x:x>0?.26:-.26,z:.28}).sink(.01).name('门墩覆雪');
   const post=m.prism(.21,2.38,shoreWood,12).on(base).sink(.06).name('朱漆圆门柱');
   m.prism(.228,.075,shoreGold,12).on(base,{y:.08}).material('metal').name('柱根包铜箍');
   const capBlock=m.box(.50,.15,.58,0x6a4b39,{bevel:.02}).on(post).sink(.02).name('柱头栌斗');
   m.box(.74,.14,.80,0x946a4c,{bevel:.02}).on(capBlock).sink(.015).name('十字华栱');
 }
 const tie=m.box(3.96,.20,.34,0x6b4f3d,{bevel:.025}).at(0,2.62,0).name('穿插额枋');
 for(const s of [-1,1]){
   m.wedge(.46,.22,.26,0x966e50,{ridge:'back'}).turn(0,s>0?-90:90,0).at(s*1.34,2.46,0).name('雕花雀替'+s);
 }
 const bar=m.box(4.36,.26,.60,0x785d49,{bevel:.03}).at(0,3.16,0).name('承檐大梁');
 for(const s of [-1,1])m.box(.16,.28,.64,shoreGold,{bevel:.016}).at(s*2.14,3.16,0).material('metal').name('梁头包铜件'+s);
 const roof=m.wedge(4.86,.66,1.62,tile).on(bar).sink(.04).name('青瓦主屋坡');
 for(const sz of [-1,1])m.box(4.78,.058,.14,white,{bevel:.018}).at(0,3.30,sz*.78).name('前后檐口积雪'+sz);
 for(const s of [-1,1]){
   const wingTip=m.wedge(.74,.30,1.70,0x3c5361).turn(0,0,s*14).at(s*2.54,3.50,0).name('飞檐翘角'+s);
   m.box(.58,.055,1.58,white,{bevel:.016}).turn(0,0,s*14).on(wingTip).sink(.07).name('飞檐覆雪'+s);
   m.taper(.08,.035,.22,shoreGold,6).at(s*2.38,3.94,0).material('metal').name('脊端铜吻兽'+s);
 }
 m.box(4.76,.095,.17,white,{bevel:.03}).on(roof).sink(.03).name('覆雪正脊');
 const tablet=m.box(1.24,.38,.14,0x495c57,{bevel:.04}).beside(bar,'front',{y:-.18}).sink(.04).name('无字寒玉匾');
 m.box(1.32,.052,.16,shoreGold).beside(tablet,'front',{y:.16}).sink(.11).material('metal').name('匾额铜压边');
 void tie;
});
const gallery=defineModel('gallery',m=>{
 const base=m.box(2.62,.28,5.94,stone,{bevel:.055}).ground().name('青石廊台基');
 for(const z of [-2.36,2.36])for(const x of [-.85,.88]){
   const pad=m.taper(.29,.20,.22,0x788181,10).on(base,{x,z}).name('覆盆廊柱础');
   const col=m.prism(.142,2.52,0x805743,12).on(pad).sink(.05).name('朱褐圆廊柱');
   m.prism(.156,.06,shoreGold,12).on(pad,{y:.05}).material('metal').name('廊柱铜束脚');
   m.box(.36,.15,.40,0x6c4a38,{bevel:.018}).on(col).sink(.03).name('廊柱斗栱');
 }
 for(const s of [-1,1]){
   m.box(.12,.32,4.48,0x674938,{bevel:.018}).at(s*.86,.56,0).name('美人靠栏槛'+s);
 }
 const beam=m.box(2.22,.22,5.76,shoreWood,{bevel:.025}).at(0,3.04,0).name('纵横廊梁');
 const lower=m.wedge(6.16,.56,3.28,tile).turn(0,90,-2).on(beam).sink(.09).name('外坡青瓦下檐');
 const upper=m.wedge(6.18,.46,2.08,0x425661).turn(0,90,2).on(lower,{x:-.23}).sink(.24).name('内坡青瓦上檐');
 for(const sz of [-1,1]){
   m.wedge(.64,.24,3.34,0x3d5463).turn(0,90,-2).turn(sz*-11,0,0).at(0,3.34,sz*3.08).name('廊端飞檐翼'+sz);
   m.prism(.065,.18,shoreGold,6).at(-.23,3.82,sz*3.02).material('metal').name('廊脊铜脊兽'+sz);
 }
 m.box(.16,.092,6.08,white,{bevel:.028}).on(upper).sink(.024).name('廊顶覆雪主脊');
 m.box(.14,.055,6.06,white,{bevel:.02}).at(1.52,3.16,0).name('外檐口积雪');
 for(const z of [-2.36,2.36])for(const x of [-.85,.88])
   m.limb([x,2.52,z],[x,2.98,z+(z>0?-.58:.58)],.092,0x92765a,{end:.078,sides:8}).name('廊柱雀替斜撑');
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
// The bank carries its own reed bed. Root deltas are zero, even in the strongest gust.
// Morph targets keep the geometry resident while the entire shore shares two wind weights.
function winterReeds(){
 const positions:number[]=[],colors:number[]=[],bend:number[]=[],flutter:number[]=[];
 const vertex=(x:number,y:number,z:number,weight:number,hue:number,variation:number)=>{
   positions.push(x,y,z);
   const tint=(hue>>16&255)/255,green=(hue>>8&255)/255,blue=(hue&255)/255;
   colors.push(tint**2.2,green**2.2,blue**2.2);
   bend.push(.148*weight,-.031*weight,-.049*weight);
   flutter.push(.064*variation*weight,0,.051*variation*weight);
 };
 for(const [k,[cx,cz]] of [[-.93,.38],[-1.43,-.15],[.82,-.39],[1.55,-.08]].entries()){
   for(let j=0;j<23;j++){
     const a=j*2.4+k*2,dx=Math.cos(a),dz=Math.sin(a);
     const x=cx+dx*(.1+.16*(j%6)/5),z=cz+dz*.19;
     const h=(.42+.59*(.5+.5*Math.sin(j*38.1+k)))*(k===3?.75:1);
     const w=j%3===0?.041:.025;
     const reed=(u:number,side:number,width:number,tint:number)=>{
       const sway=u*u,wide=width*side;
       vertex(x+(.16+dx*.28)*sway-dz*wide,.91+h*u,z+dz*.26*sway+dx*wide,sway,tint,dx);
     };
     const stalk=j%4===0,tip=stalk?0xf2cd8a:j%3?0xa58458:0xcab67c;
     reed(0,-1,w,0x473e39);reed(0,1,w,0x473e39);reed(.61,-1,w*.57,0x97714d);
     reed(.61,-1,w*.57,0x97714d);reed(0,1,w,0x473e39);reed(.61,1,w*.57,0xb29361);
     reed(.61,-1,w*.57,0x967342);reed(.61,1,w*.57,0xb1975e);reed(1,0,0,tip);
     if(stalk){
       reed(.86,0,0,0x9a7144);reed(1,-1,.045,tip);reed(1,1,.045,tip);
       reed(1,-1,.045,tip);reed(1,1,.045,tip);reed(1.19,0,0,0xffedc0);
     }
   }
 }
 const geometry=createGeometry3D({positions,colors});
 geometry.setMorphTargets([{name:'wind',position:new Float32Array(bend)},{name:'gust',position:new Float32Array(flutter)}]);
 const material=createUnlitMaterial3D({vertexColors:true,side:'double'});
 const clumps:Mesh3D[]=[];
 let clock=0;
 return {
   plant(bank:PlayThing3D){
     const clump=new Mesh3D(geometry,material);
     clump.name='风苇';clump.castShadow=true;
     bank.node.addChild(clump);clumps.push(clump);
   },
   sway(dt:number,quiet:boolean){
     if(!quiet)clock+=dt;
     for(let i=0;i<clumps.length;i++){
       const phase=clock*1.68+i*1.81;
       clumps[i].morphWeights[0]=quiet?.24:.45+.24*Math.sin(phase)+.21*Math.sin(phase*.63);
       clumps[i].morphWeights[1]=quiet?0:.49+.45*Math.sin(phase*2.81);
     }
   },
   dispose(){for(const clump of clumps)clump.removeFromParent();geometry.dispose();material.dispose();}
 };
}
export function shoreLayout(game:Play3DGame,w:WingContext<Play3DGame>,arena:Arena){
 const obstacles:(StandingBounds & {thing:PlayThing3D;post?:ReturnType<typeof fadingPost>})[]=[];
 const grass=winterReeds();
 for(const [i,p] of arena.landmarks.entries()){
   const m=landmarkModels[p.slot];if(!m)continue;
   const [width,height,depth]=m.size,opts={id:arena.id+'-'+p.slot+'-'+i,width,height,depth,fallback:()=>m.add(game)};
   // 字面槽名让 Wing 能逐型替换；位置、重复次数和选择均取自这一关的数据行。
   const thing=w.slot3d(p.slot,opts);
   thing.x=p.x;thing.z=p.z;thing.y=p.slot==='dock'?-.88:p.slot==='reed-post'?-.21:-.08;
   if('scale' in p && typeof p.scale==='number')thing.scale=p.scale;
   thing.rotationY=p.slot==='gallery'&&p.x<0?180:p.slot==='dock'&&arena.bossId==='winch'?31:p.slot==='bell-hall'?-10:0;
   obstacles.push({x:p.x,z:p.z,r:Math.hypot(width,depth)*.50*thing.scale,bottom:thing.y,top:thing.y+height*thing.scale,thing,
       post:p.slot==='gauge-post'||p.slot==='reed-post'?fadingPost(thing):undefined});
   if(['bell-hall','bell-frame','basin','gate','capstan'].includes(p.slot))game.lamp(0xeab67d,{x:p.x,y:1.7,z:p.z+.72},{range:4.6,intensity:p.slot==='bell-hall'?.64:1.75});
 }
 for(const [i,a] of (shoreAngles[arena.bossId]??shoreAngles.pole).entries()){
   const rock=w.slot3d('shore',{id:'shore-'+i,width:6.2,height:1,depth:3.07,fallback:()=>shoreModel.add(game)});
   rock.x=Math.sin(a)*(arena.halfX+4.7);rock.z=-Math.cos(a)*(arena.halfZ+4.9);rock.y=-.79+(i%3)*.046;rock.rotationY=18+i*37;rock.scaleX=1.15+i%3*.19;
   if(!w.asset('shore'))grass.plant(rock);
   obstacles.push({x:rock.x,z:rock.z,r:Math.hypot(6.2*rock.scaleX,3.07)*.5,bottom:rock.y,top:rock.y+1,thing:rock});
 }
 return {obstacles,sway:grass.sway,clearView(camera:ViewPoint,hx:number,hz:number,bx:number,bz:number,dt:number,duel:boolean){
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
 },dispose(){for(const o of obstacles)o.post?.dispose();grass.dispose();}};
}
