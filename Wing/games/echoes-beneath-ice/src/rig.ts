import { AnimationMixer3D, Bone3D, Mesh3D, Object3D, createAnimationClip3D, createAnimationStateMachine3D, createGeometry3D, createStandardMaterial3D, createUnlitMaterial3D, type Geometry3D, type Material3D, type Play3DGame } from '@egret/3d';
import { carving, heroModel, parentBone, pivots, poleModel, type Joint } from './models.ts';
import type { Painting, Vec3 } from './kit/model3d.ts';

import { guardianModels,backBellCenter,hinges,skeletons,type FigureJoint } from './guardians.ts';
import { printPlate } from './woodcut.ts';
type Fighter=string;
export type Pose='lowSleeve'|'lowSweep'|'highSleeve'|'highSweep'|'foldNeck'|'beakStrike'|'idle'|'walk'|'light'|'backhand'|'heavy'|'thrust'|'windSweep'|'windThrust'|'guard'|'dodge'|'hit'|'die'|'windLeap'|'windCharge'|'windShot'|'windGrab'|'drop'|'crush'|'cast'|'clasp'|'kneel'|'rise'|'parried'|'bind'|'sinkReed'|'waterRise'|'leftSet'|'rightSet'|'leftPoint'|'rightPoint'|'iceBalance'|'drawSword'|'finishCut'|'severed'|'ultimate';
type Turn=[number,number,number];
type Stance=Partial<Record<FigureJoint,Turn>>;
type Motion={time:number;loop?:boolean;frames: Stance[]; drop?:number[]};

// 各姿势都是关节局部空间角度（度）。以手腕持剑，肩、肘与脊柱同时转，刃尖可沿真实世界轨迹采样。
const poses:Record<Pose,Motion>={
 lowSleeve:{time:.44,drop:[0,-.14],frames:[{},{spine:[16,28,-12],armR:[-18,48,-45],elbowR:[-38,2,9],armL:[-12,0,12]}]},
 lowSweep:{time:.24,drop:[-.14,-.10,-.04],frames:[{spine:[16,28,-12],armR:[-18,48,-45]},{spine:[8,-16,-10],armR:[-44,-28,-55]},{spine:[4,-37,3],armR:[-12,-64,-39]}]},
 highSleeve:{time:.28,frames:[{spine:[4,-37,3],armR:[-12,-64,-39]},{spine:[-9,-26,15],armL:[-58,-47,71],elbowL:[-44,-6,-16],armR:[11,-10,-14]}]},
 highSweep:{time:.28,drop:[0,-.12,-.06],frames:[{spine:[-9,-26,15],armL:[-58,-47,71]},{spine:[8,18,12],armL:[-40,28,58]},{spine:[17,39,4],armL:[-18,65,36]}]},
 foldNeck:{time:.32,drop:[0,-.12],frames:[{}, {spine:[-16,0,0],neck:[-22,0,0],head:[45,0,0],armR:[8,5,-43],armL:[8,-5,43],thighL:[-26,0,0],shinL:[43,0,0]}]},
 beakStrike:{time:.18,drop:[-.12,-.20,-.08],frames:[{spine:[-16,0,0],neck:[-22,0,0],head:[45,0,0]}, {spine:[53,0,0],neck:[19,0,0],head:[-40,0,0],armR:[-22,0,-52],armL:[-22,0,52]}, {spine:[22,0,0],neck:[7,0,0],head:[-19,0,0]}]},
 drawSword:{time:.40,drop:[-.05,-.12],frames:[{spine:[5,-13,0],armR:[-16,-33,10],elbowR:[-35,0,0]},{spine:[14,-48,-8],armR:[-36,-74,17],elbowR:[-47,13,0],armL:[-34,19,-22],thighL:[-23,0,0]}]},
 finishCut:{time:.26,drop:[-.12,-.16,-.04],frames:[{spine:[14,-48,-8],armR:[-36,-74,17],elbowR:[-47,13,0]},{spine:[14,19,-6],armR:[-47,9,4],armL:[-8,0,-24],thighL:[-19,0,0]},{spine:[1,55,3],armR:[-24,82,14],armL:[12,-8,-28]}]},
 severed:{time:.60,drop:[-.50,-.66,-.78],frames:[{spine:[22,1,0],thighL:[-41,0,0],shinL:[67,0,0]},{spine:[-12,31,-11],armL:[-28,0,-34],armR:[-17,0,31]},{spine:[24,37,-33],head:[18,13,16],thighL:[-45,0,0],shinL:[86,0,0]}]},
 ultimate:{time:.76,drop:[-.1,.10,-.11,0],frames:[{spine:[10,-51,0],armR:[-89,-51,-9]},{spine:[-8,13,2],armR:[-103,13,8]},{spine:[23,48,7],armR:[13,79,13]},{spine:[3,29,0],armR:[-12,30,9]}]},
 idle:{time:1.45,loop:true,frames:[{spine:[-3,-4,0],armR:[-9,-8,-4],elbowR:[-13,0,0]},{spine:[0,-2,1],armR:[-5,-9,-3],elbowR:[-9,0,0]},{spine:[-3,-4,0],armR:[-9,-8,-4],elbowR:[-13,0,0]}]},
 walk:{time:.54,loop:true,frames:[{thighR:[24,0,0],thighL:[-25,0,0],shinR:[-18,0,0],armL:[18,0,0],spine:[5,-7,0]},{thighR:[-25,0,0],thighL:[24,0,0],shinL:[-18,0,0],armL:[-18,0,0],spine:[5,7,0]},{thighR:[24,0,0],thighL:[-25,0,0],shinR:[-18,0,0],armL:[18,0,0],spine:[5,-7,0]}]},
 light:{time:.36,frames:[{spine:[2,-27,0],armR:[-17,-52,-10],elbowR:[-20,0,0]},{spine:[9,20,1],armR:[-37,35,13],elbowR:[17,0,-12]},{spine:[5,36,0],armR:[-10,81,13]}]},
 backhand:{time:.36,frames:[{spine:[4,37,0],armR:[-23,79,15]},{spine:[7,3,0],armR:[-35,5,8]},{spine:[5,-32,-3],armR:[-8,-61,-5]}]},
 heavy:{time:.68,frames:[{spine:[-12,-20,-5],armR:[-74,-29,-6],elbowR:[-52,0,0]},{spine:[-18,-21,0],armR:[-106,-19,-4],elbowR:[-40,0,0]},{spine:[24,25,6],armR:[13,29,8],elbowR:[8,0,0]},{spine:[16,31,3],armR:[33,28,0]}]},
 thrust:{time:.36,frames:[{spine:[-6,-32,0],armR:[-19,-23,16],elbowR:[-51,0,0]},{spine:[26,30,-8],armR:[-47,4,12],elbowR:[25,0,0]},{spine:[14,23,-5],armR:[-38,0,10]}]},
 windSweep:{time:.68,frames:[{spine:[0,-8,0]},{spine:[-6,-41,-13],armR:[-25,-68,4],armL:[-43,14,-9],head:[0,25,0]}]},
 windThrust:{time:.57,frames:[{spine:[0,-9,0]},{spine:[-13,-50,10],armR:[19,-20,10],elbowR:[-46,0,0],head:[0,34,0]}]},
 windLeap:{time:.86,drop:[0,-.18,.08,0],frames:[{spine:[9,-15,0]}, {spine:[34,-14,0],thighR:[-47,0,3],shinR:[72,0,0],thighL:[-37,0,-4],shinL:[58,0,0],armR:[18,0,0]}, {spine:[-12,8,0],thighR:[-49,0,4],shinR:[72,0,0],thighL:[-24,0,-4],shinL:[54,0,0],armR:[-117,-4,-8],elbowR:[-33,0,0]}, {spine:[-8,15,0],armR:[-108,-6,-10],armL:[-68,19,14]}]},
 windCharge:{time:1.12,drop:[0,-.05,-.16],frames:[{}, {spine:[21,-38,-14],armR:[23,-42,-8],elbowR:[-8,-3,-19],thighR:[-21,0,0],shinR:[32,0,0]}, {spine:[34,-52,-22],armR:[32,-51,-11],elbowR:[4,-6,-26],armL:[-39,24,15],thighR:[-41,0,2],shinR:[63,0,0],head:[-14,38,0]}]},
 windShot:{time:.78,frames:[{}, {spine:[-6,-28,1],armR:[-57,-32,-18],elbowR:[-54,0,-4],armL:[-61,-11,8]}, {spine:[-16,-47,6],armR:[-82,-60,-22],elbowR:[-66,11,0],armL:[-69,-14,-17],head:[1,46,0]}]},
 windGrab:{time:.84,frames:[{}, {spine:[17,0,0],armR:[-45,-35,-24],armL:[-45,35,24],elbowR:[-21,-15,-18],elbowL:[-21,15,18]}, {spine:[29,-2,0],armR:[-53,-60,-24],armL:[-51,60,23],elbowR:[-34,-15,-18],elbowL:[-34,15,18]}]},
 drop:{time:.29,drop:[.03,-.14,-.04],frames:[{armR:[-107,-6,-10],spine:[-10,-12,0]}, {spine:[49,18,0],armR:[21,8,7],elbowR:[29,0,-5],thighR:[-42,0,0],shinR:[59,0,0]}, {spine:[34,26,2],armR:[39,22,3]}]},
 crush:{time:.32,frames:[{spine:[25,-51,-9],armR:[20,-49,-12]}, {spine:[31,21,6],armR:[-22,41,16],armL:[17,-23,-8]}, {spine:[15,55,15],armR:[-62,72,8],armL:[-12,-16,0]}]},
 cast:{time:.28,frames:[{spine:[-14,-37,6],armR:[-78,-55,-19],elbowR:[-61,6,0]}, {spine:[26,25,-4],armR:[-64,11,13],elbowR:[31,0,0]}, {spine:[24,39,-7],armR:[-33,54,13]}]},
 clasp:{time:.33,frames:[{spine:[21,0,0],armR:[-41,-57,-24],armL:[-41,57,24]}, {spine:[36,4,0],armR:[-58,37,-2],armL:[-58,-37,2]}, {spine:[22,2,0],armR:[-41,59,3],armL:[-41,-59,-3]}]},
 kneel:{time:.30,drop:[0,-.17,-.32],frames:[{}, {spine:[22,-8,12],head:[18,-3,0],thighR:[-51,0,0],shinR:[79,0,0],thighL:[14,0,0],shinL:[67,0,0]}, {spine:[35,-12,11],head:[23,8,-5],thighR:[-65,0,0],shinR:[98,0,0],thighL:[12,0,1],shinL:[92,0,0],armR:[15,-26,-11],armL:[9,12,10]}]},
 rise:{time:.32,drop:[-.32,-.17,0],frames:[{spine:[35,-12,11],head:[23,8,-5],thighR:[-65,0,0],shinR:[98,0,0],thighL:[12,0,1],shinL:[92,0,0]}, {spine:[21,-8,9],thighR:[-37,0,0],shinR:[58,0,0],thighL:[14,0,0],shinL:[39,0,0]},{}]},
 parried:{time:.30,frames:[{spine:[-15,-6,-5],armR:[-63,-30,-15]}, {spine:[-26,-27,-12],armR:[-92,-62,-22],elbowR:[-32,-20,3],armL:[-44,29,18],head:[-11,13,0]}]},
 bind:{time:.13,frames:[{spine:[8,-3,-2],armR:[-44,21,10]}, {spine:[3,27,-9],armR:[-66,62,10],elbowR:[-43,-17,-5],armL:[-48,-11,-10]}]},
 iceBalance:{time:.81,loop:true,drop:[-.13,-.16,-.13],frames:[{spine:[10,9,-9],armR:[-32,-21,-16],armL:[-20,44,28],thighR:[-24,0,-9],shinR:[35,0,0],thighL:[-19,0,7],shinL:[29,0,0]}, {spine:[13,-7,7],armR:[-28,-34,-19],armL:[-27,35,23],thighR:[-29,0,-9],shinR:[39,0,0],thighL:[-23,0,7],shinL:[33,0,0]}, {spine:[10,9,-9],armR:[-32,-21,-16],armL:[-20,44,28],thighR:[-24,0,-9],shinR:[35,0,0],thighL:[-19,0,7],shinL:[29,0,0]}]},
 sinkReed:{time:.82,drop:[0,-.16,-.39],frames:[{}, {spine:[23,-18,3],armR:[-51,-12,-17],armL:[-38,24,21],thighR:[-42,0,0],shinR:[62,0,0]}, {spine:[64,-14,9],head:[27,11,-6],armR:[18,15,-5],armL:[20,-7,12],thighR:[-68,0,0],shinR:[89,0,0],thighL:[-64,0,0],shinL:[92,0,0]}]},
 waterRise:{time:.61,drop:[-.39,-.19,0],frames:[{spine:[61,-14,7],head:[29,0,0],armR:[22,14,-5],armL:[24,-11,10],thighR:[-64,0,0],thighL:[-62,0,0],shinL:[83,0,0],shinR:[88,0,0]}, {spine:[32,22,-12],armR:[-38,-52,-20],armL:[-37,48,21],thighR:[-37,0,0],shinR:[57,0,0]}, {spine:[-4,17,-7],head:[-8,-14,2],armR:[-78,-29,-18],armL:[-21,31,14]}]},
 leftSet:{time:.56,frames:[{}, {spine:[12,-41,-14],armR:[-27,-58,-9],elbowR:[-46,32,-14],armL:[-37,29,11],head:[-4,32,0]}]},
 leftPoint:{time:.26,frames:[{spine:[8,-40,-12],armR:[-25,-54,0]}, {spine:[26,18,-15],armR:[-67,17,11],elbowR:[33,0,0]}, {spine:[9,23,3],armR:[-50,38,16]}]},
 rightSet:{time:.25,frames:[{spine:[21,24,-10],armR:[-53,28,15]}, {spine:[-11,45,13],armR:[-65,61,14],elbowR:[-52,-32,9],head:[4,-36,0]}]},
 rightPoint:{time:.29,frames:[{spine:[-7,44,11],armR:[-63,62,12]}, {spine:[32,-26,13],armR:[-49,-18,-15],elbowR:[22,-4,0]}, {spine:[37,-32,9],armR:[-37,-37,-8]}]},
 guard:{time:.15,frames:[{armR:[-18,20,0]},{spine:[3,14,0],armR:[-57,52,21],elbowR:[-40,-7,0],armL:[-45,-24,-13]}]},
 dodge:{time:.36,frames:[{}, {spine:[33,-22,-28],head:[-16,13,4],armR:[-34,16,-17],thighR:[-59,0,0],shinL:[-56,0,0]},{}]},
 hit:{time:.21,frames:[{}, {spine:[-21,-15,-14],head:[-11,4,7],armR:[-30,-30,-8],armL:[-19,35,11]},{}]},
 die:{time:.62,frames:[{}, {spine:[20,0,12],thighL:[-44,0,0],shinL:[68,0,0]}, {root:[-70,0,24],spine:[18,10,10],armR:[-18,-42,-15],armL:[0,15,22]}]}
};
const bodyJoints=Object.keys(pivots) as Joint[];
function figureBones(kind:Fighter){
  const anchors=skeletons[kind]??pivots;
  const result=new Map<FigureJoint,{parent?:FigureJoint;at:readonly number[]}>();
  for(const id of bodyJoints){
    result.set(id,{parent:id==='head'&&kind==='heron'?'neck':parentBone[id],at:anchors[id]});
    for(const hinge of hinges[kind]??[])if(hinge.parent===id)result.set(hinge.id,hinge);
  }
  return result;
}
/** 一个关节上同一种受光、同为手持或不是的部件：一份几何，按设定图上色后另有一份带贴图坐标的几何。 */
type BankEntry={g:Geometry3D;surface:number;held:boolean;origin:Vec3;positions:number[];normals:number[];painted?:Geometry3D};
const jointMeshes:Partial<Record<Fighter,Map<FigureJoint,BankEntry[]>>>= {};
function rigColorChannel(n:number){const t=n/255;return t<=.04045?t/12.92:((t+.055)/1.055)**2.4;}
/** 角色的建模种类：同一次雕刻既是骨骼网格的部件，也是设定图上色与轮廓比对的模型。 */
const figureModel=(kind:Fighter)=>kind==='hero'?heroModel:guardianModels[kind]??poleModel;
/** 设定图读好之前造出的角色，读好后一并上色。 */
const waitingPaint=new Map<Fighter,Set<()=>void>>();
/** 用角色的设定图给它上色：读图在后台进行，之前和之后造出的这类角色都会上色。读不出时保持原色。 */
export function paintFigure(kind:Fighter,sheet:string|null){
  if(!sheet)return;
  void figureModel(kind).paint(sheet).then(painted=>{
    const waiting=waitingPaint.get(kind);waitingPaint.delete(kind);
    if(painted)for(const paint of waiting??[])paint();
  });
}
function meshBank(kind:Fighter,layout:ReturnType<typeof figureBones>){
  if(jointMeshes[kind])return jointMeshes[kind]!;
  // 读取建模器同一次雕刻的命名部件；几何按种类缓存，每位角色只分配骨架、姿势与受击材质。
  void figureModel(kind).triangles;
  const parts=carving[kind]!;
  const bank=new Map<FigureJoint,BankEntry[]>();
  for(const [joint,{at:origin}] of layout){
    const batch:BankEntry[]=[];
    const jointParts=parts.filter(p=>p.name.startsWith(joint+'/'));
    const surfaceOf=(p:typeof parts[number])=>p.glow?1:p.material==='metal'?2:
      kind==='hero'&&['head/脸','head/鼻梁','handL/掌','handR/掌'].includes(p.name)?3:
      kind==='pole'&&(p.name.startsWith('head/面')||p.name.startsWith('handR/')&&p.name!=='handR/掌')?5:
      kind==='pole'&&/蓑|箬|帽|篾|草梢|芦/.test(p.name)?4:0;
    // 手持物（`.held()`）单独成网格：设定图不画它，上色时保留原色。
    const keyOf=(p:typeof parts[number])=>surfaceOf(p)+(p.held?':held':'');
    for(const key of new Set(jointParts.map(keyOf))){
      const surface=Number(key.split(':')[0]),held=key.endsWith(':held');
      const pos:number[]=[],color:number[]=[],uvs:number[]=[],normals:number[]=[];
      for(const part of jointParts.filter(p=>keyOf(p)===key)){
        const rgb=[rigColorChannel(part.color>>16),rigColorChannel((part.color>>8)&255),rigColorChannel(part.color&255)];
        for(let i=0;i<part.points.length;i++){pos.push(part.points[i]-origin[i%3]);color.push(rgb[i%3]);}
        for(let i=0;i<part.points.length;i+=9){
          const p=part.points,ax=p[i+3]-p[i],ay=p[i+4]-p[i+1],az=p[i+5]-p[i+2],bx=p[i+6]-p[i],by=p[i+7]-p[i+1],bz=p[i+8]-p[i+2];
          const dx=ay*bz-az*by,dy=az*bx-ax*bz,dz=ax*by-ay*bx,inverse=1/(Math.hypot(dx,dy,dz)||1);
          const nx=Math.abs(dx),ny=Math.abs(dy),nz=Math.abs(dz);
          for(let j=0;j<3;j++)normals.push(dx*inverse,dy*inverse,dz*inverse);
          for(let j=i;j<i+9;j+=3)uvs.push((nx>nz?p[j+2]:p[j])*2.8,(ny>nx&&ny>nz?p[j+2]:p[j+1])*2.8);
        }
      }
      if(pos.length)batch.push({g:createGeometry3D({positions:pos,colors:color,normals,uvs}),surface,held,origin:[origin[0],origin[1],origin[2]],positions:pos,normals});
    }
    bank.set(joint,batch);
  }
  jointMeshes[kind]=bank;
  return bank;
}
/** 按设定图上色的几何：位置与法线不变，颜色只留明暗交给贴图，贴图坐标按骨骼原点回到模型空间算出。 */
function paintedGeometry(entry:BankEntry,painting:Painting){
  entry.painted??=createGeometry3D({positions:entry.positions,normals:entry.normals,colors:new Array(entry.positions.length).fill(1),uvs:painting.uvs(entry.positions,entry.origin)});
  return entry.painted;
}
function quat([a,b,c]:Turn){
 const k=Math.PI/360, x=Math.sin(a*k),y=Math.sin(b*k),z=Math.sin(c*k), w=Math.cos(a*k),v=Math.cos(b*k),u=Math.cos(c*k);
 return [x*v*u+w*y*z,w*y*u-x*v*z,w*v*z+x*y*u,w*v*u-x*y*z];
}
export function makeFighter(g:Play3DGame,kind:Fighter){
 const root=new Object3D(), bones=new Map<FigureJoint,Bone3D>();
 root.name='model3d:'+(kind==='hero'?'hero':'boss-'+kind);
 const anchors=skeletons[kind]??pivots;
 const layout=figureBones(kind),bank=meshBank(kind,layout);
 const solid=createStandardMaterial3D({vertexColors:true,map:printPlate('cloth'),roughness:.69});
 const glow=createUnlitMaterial3D({vertexColors:true});
 const metal=createStandardMaterial3D({vertexColors:true,metallic:.34,roughness:.30});
 const skin=kind==='hero'?createStandardMaterial3D({vertexColors:true,roughness:.82}):solid;
 const reed=kind==='pole'?createStandardMaterial3D({vertexColors:true,map:printPlate('reed'),roughness:.89}):solid;
 const wood=kind==='pole'?createStandardMaterial3D({vertexColors:true,roughness:.52}):solid;
 const palette:Material3D[]=[solid,glow,metal,skin,reed,wood];
 const litSurfaces=[{mat:solid,bounce:0},{mat:metal,bounce:.028}];
 if(kind==='hero')litSurfaces.push({mat:skin,bounce:.074});
 if(kind==='pole')litSurfaces.push({mat:reed,bounce:0},{mat:wood,bounce:0});
 const meshes:{mesh:Mesh3D;entry:BankEntry}[]=[];
 for(const [id,{at,parent:p}] of layout){
   const parent=p?bones.get(p)!:root,prev=p?layout.get(p)!.at:[0,0,0];
   const joint=new Bone3D(); joint.name=id;joint.setPosition(at[0]-prev[0],at[1]-prev[1],at[2]-prev[2]);parent.addChild(joint);bones.set(id,joint);
   for(const part of bank.get(id)!){const mesh=new Mesh3D(part.g,palette[part.surface]);mesh.castShadow=true;mesh.receiveShadow=true;joint.addChild(mesh);meshes.push({mesh,entry:part});}
 }
 // 设定图读好后，身体换成带画稿的几何与材质；材质沿用各自的粗糙、金属度与微光，入水变湿、受击泛白也照旧。
 const model=figureModel(kind),paintedMaterials=new Map<Material3D,Material3D>();
 const paint=()=>{
   const painting=model.painting;if(!painting)return;
   for(const {mesh,entry} of meshes){
     if(entry.held||entry.surface===1)continue;
     const base=palette[entry.surface];
     let material=paintedMaterials.get(base);
     if(!material){material=createStandardMaterial3D({vertexColors:true,map:painting.texture,roughness:base.roughness,metallic:base.metallic});paintedMaterials.set(base,material);litSurfaces.push({mat:material,bounce:litSurfaces.find(s=>s.mat===base)?.bounce??0});}
     mesh.geometry=paintedGeometry(entry,painting);mesh.material=material;
   }
 };
 if(model.painting)paint();
 else{const waiting=waitingPaint.get(kind)??new Set();waiting.add(paint);waitingPaint.set(kind,waiting);}
 const grip=bones.get(kind==='heron'?'head':'handR')!; const tip=new Object3D();tip.name='weaponTip';
 const shell=kind==='bell'?new Object3D():undefined;
 if(shell){const at=layout.get('bellYoke')!.at;shell.setPosition(backBellCenter[0]-at[0],backBellCenter[1]-at[1],backBellCenter[2]-at[2]);bones.get('bellYoke')!.addChild(shell);}
 const length=kind==='pole'?1.48:kind==='winch'?.52:kind==='cup'?.66:kind==='bell'?.69:kind==='eave'?.80:1.01;
 tip.setPosition(0,kind==='heron'?-.04:kind==='winch'?.08:.27,length);grip.addChild(tip);
 const sleeveTip=kind==='eave'?new Object3D():undefined;
 if(sleeveTip){sleeveTip.setPosition(.12,.12,.53);bones.get('handL')!.addChild(sleeveTip);}
 const machine=createAnimationStateMachine3D(new AnimationMixer3D(root));
 for(const key of Object.keys(poses) as Pose[]){
   const def=poses[key],times=def.frames.map((_,i)=>i*def.time/(def.frames.length-1));
   const rotation=(joint:FigureJoint,stance:Stance,i:number):Turn=>{
     if(joint==='jawR'||joint==='jawL'){
       const sign=joint==='jawR'?-1:1;
       const gape=key==='windGrab'?36*i/(def.frames.length-1):key==='clasp'?(i===0?36:-9):0;
       return [0,sign*gape,0];
     }
     if(joint==='bellYoke'){
       const [pitch,yaw,roll]=stance.spine??[0,0,0];
       return [-pitch*.36,-yaw*.23,-roll*.38];
     }
     return stance[joint]??[0,0,0];
   };
   // 低伏的缆腹螯髋高仅半米；屈膝、落刀按各自髋高下沉，甲壳仍贴着冰面。
   const dropScale=key==='severed'||key==='kneel'?anchors.root[1]/pivots.root[1]:1;
   const tracks=[...Array.from(layout.keys(),j=>({targetName:j,path:'quaternion' as const,times,values:def.frames.flatMap((f,i)=>quat(rotation(j,f,i)))})),
      {targetName:'root',path:'position' as const,times,values:def.frames.flatMap((_,i)=>[anchors.root[0],anchors.root[1]+dropScale*(def.drop?.[i]??0),anchors.root[2]])}];
   machine.addState(key,{loop:!!def.loop,clip:createAnimationClip3D({name:key,tracks,duration:def.time})});
 }
 machine.play('idle'); const thing=g.add(root);
 const foot=new Object3D();foot.name='plantedSole';foot.setPosition(.013,-anchors.shinL[1]+.018,.052);bones.get('shinL')!.addChild(foot);
 return {thing,tip,sleeveTip,grip,shell,elbow:bones.get('elbowR')!,chest:bones.get('head')!,foot,apply(pose:Pose,dt:number,white:number,wet=0){
   if(machine.current!==pose)machine.play(pose,pose==='die'?.035:.064);
   machine.update(dt);
   solid.roughness=.91-.24*wet;metal.roughness=.32-.09*wet;
   if(kind==='pole')reed.roughness=.90-.20*wet;
   for(const [base,painted] of paintedMaterials)painted.roughness=base.roughness;
   for(const {mat,bounce} of litSurfaces){
     mat.emissive.set([bounce+white,bounce*.65+white*.91,bounce*.36+white*.75]);
     mat.emissiveIntensity=1.1;
   }
 },dispose(){waitingPaint.get(kind)?.delete(paint);new Set([...palette,...paintedMaterials.values()]).forEach(m=>m.dispose());}};
}
