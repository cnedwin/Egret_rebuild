import {session} from './session.ts';
import {InstancedMesh3D, Mesh3D, Object3D, type Play3DGame} from '@egret/3d';
import type {WingContext} from '@egret/wing/runtime';
import {defineModel} from './kit/model3d.ts';
import {firModel,willowModel} from './riverside.ts';
import {angleDelta,clamp,sampleCourse,type Course} from './course.ts';
import {obscures,type ViewPoint,type SceneryBox} from './sightline.ts';

// A single tinted coat batch is shared by both poses. Skin, hair and the two
// gestures stay in untinted batches, giving each stand just three draws.
export const bankCloth=defineModel('bank-cloth',m=>{
  for(const s of [-1,1]){
    const z=s*.036;
    m.loft([[s*.119,0,z+.03,.075,.12],[s*.12,.068,z+.033,.082,.132],[s*.111,.146,z,.058,.066]],
      0x343143,{steps:1,sides:6}).ground().move(s*.119,0,z+.033).name('cloth-boot');
    m.limb([s*.108,.10,z],[s*.10,.56,0],.065,0x405765,{end:.115,sides:6}).name('gathered-trouser');
  }
  m.loft([[0,.35,0,.259,.181],[0,.51,0,.228,.16],[0,.66,.015,.175,.134],
    [0,.91,.02,.221,.152],[0,1,.016,.17,.115],[0,1.03,.016,.105,.077]],
    0xffefe1,{steps:1,sides:8}).ground(.35).name('flared-robe');
  m.taper(.263,.253,.04,0xffc25d,8).scale(1,1,.709).at(0,.364,0).name('woven-hem');
  m.taper(.213,.193,.091,0x7e3951,8).scale(1,1,.82).at(0,.626,.018).name('wide-sash');
  m.box(.063,.35,.022,0xffd37f).turn(-4,0,-33).at(-.032,.837,.152).name('lapel');
  m.box(.067,.163,.021,0xffdf95).turn(-4,0,32).at(-.072,.93,.143).name('underlap');
});

export function bankGesture(waver:boolean){
  return defineModel(waver?'bank-wavers-head':'bank-folders-head',m=>{
    const skin=waver?0xf8bc7e:0xffcc99, ink=0x221b2c, red=0xe2452a, gold=0xffc244;
    m.taper(.189,.094,.097,0xfecc78,7).scale(1,1,.91).at(0,.997,.031).name('wrap-collar');
    m.prism(.083,.176,skin,7).at(0,1.06,.04).name('neck');
    m.loft([[0,1.06,.08,.073,.094],[0,1.129,.06,.167,.152],[0,1.245,.052,.197,.177],
      [0,1.35,.037,.184,.181],[0,1.416,.014,.088,.111]],skin,{steps:1,sides:10}).at(0,1.238,.052).name('cheeks');
    m.lathe([[.149,0],[.219,.17],[.216,.259],[.164,.331],[.043,.375]],ink,9)
      .scale(1,1,.91).turn(-32,0,0).at(0,1.293,-.008).name('swept-hair');
    for(const side of [-1,1]){
      m.ball(.049,skin,0).scale(.74,1,.85).at(.183*side,1.207,.072).name('ear');
      m.ball(.034,ink,0).scale(.91,1.36,.64).at(.079*side,1.224,.209).name('painted-eye');
      m.ball(.033,0xe97961,0).scale(1.18,.61,.55).at(.108*side,1.175,.177).name('rouge');
      m.limb([side*.142,1.36,.131],[side*.177,1.20,.121],.071,ink,{end:.025,sides:5}).name('side-lock');
      const raised=waver?side>0:side<0;
      const elbow:[number,number,number]=[side*(raised?.33:.305),raised?1.075:.81,.089];
      const palm:[number,number,number]=[side*(raised?.379:.207),raised?1.292:(waver?.761:.975),raised?.154:.256];
      const cloth=waver?0xf1a93e:0xe36755;
      m.limb([side*.143,.937,.018],elbow,.104,cloth,{end:.079,sides:6}).name('over-sleeve');
      m.limb(elbow,palm,.105,cloth,{end:.079,sides:6}).name('fan-sleeve');
      m.limb(elbow,palm,.058,0xffeed7,{end:.093,sides:6}).scale(.96,.85,.92).move(0,.017,.015).name('cuff');
      m.ball(.069,skin,0).scale(.92,1.16,1).at(...palm).name('mitten');
    }
    m.extrude([[-.053,.018],[.053,.018],[.027,-.029],[-.025,-.029]],.024,0x982e39)
      .at(0,1.151,.217).name('cheer');
    m.extrude([[-.11,.08],[.132,.055],[.024,-.058],[-.008,-.012],[-.077,-.049]],.075,ink)
      .at(-.033,1.345,.168).name('fringe');
    if(waver){
      m.lathe([[.315,0],[.311,.03],[.119,.144],[.042,.16]],0xf2b058,10).turn(-7,0,-6)
        .at(-.018,1.439,0).name('reed-hat');
      m.taper(.154,.092,.042,red,9).turn(-7,0,-6).at(-.012,1.512,-.003).name('hat-ribbon');
      m.limb([.377,1.145,.154],[.402,1.64,.161],.025,0x824734).name('pennant-staff');
      m.extrude([[0,0],[.312,.013],[.216,.135],[.343,.24],[0,.205]],.027,red)
        .at(.555,1.513,.161).name('swallow-flag');
      m.box(.095,.095,.045,0xffde86).turn(0,0,45).at(.51,1.503,.161).name('gold-print');
    }else{
      for(const side of [-1,1]){
        m.ball(.104,ink,0).scale(1,1.12,.88).at(.169*side,1.397,-.018).name('double-bun');
        m.ball(.054,red,0).at(side*.161,1.423,.067).name('plum-pin');
      }
      m.limb([-.355,1.19,.153],[-.406,1.42,.183],.021,0xb17242).name('fan-handle');
      const leaf=m.extrude([[-.218,.167],[-.132,.253],[-.035,.281],[.082,.257],[.192,.191],[.224,.115],[0,0]],
        .04,0xffdf91).turn(0,0,13).at(-.434,1.491,.18).name('folded-paper-fan');
      m.prism(.061,.058,red,8).turn(90).at(-.435,1.51,.18).name('sun-mark');
      for(const x of [-.14,.14])m.limb([-.401,leaf.bottom,.182],[-.426+x,1.54+x*.24,.185],
        .012,gold,{sides:4}).name('fan-stave');
    }
  },{floats:true,shade:.09});
}
const folderHead=bankGesture(false),waverHead=bankGesture(true);
const GARMENT_PALETTE:[number,number,number][]=[
  [.96,.19,.095],[.98,.61,.13],[.10,.54,.55],[.07,.22,.40],[.88,.22,.30],[.31,.65,.37]
];

type InstancePose = {
  basePos:[number,number,number];
  worldX:number;
  worldZ:number;
  baseAngle:number;
  scale:number;
  phase:number;
  freq:number;
  vis:number;
  visibilityChanged:boolean;
};

function eulerYToQuat(yaw:number,roll=0):[number,number,number,number]{
  const hy=yaw*.5, hr=roll*.5;
  const sy=Math.sin(hy), cy=Math.cos(hy), sr=Math.sin(hr), cr=Math.cos(hr);
  return [sy*sr, sy*cr, cy*sr, cy*cr];
}

/** A replaceable bank slot includes the whole row. The fallback submits instanced draws
 * sharing the modelling kit geometry across all spectators or treetops, with live cheering! */
export function createBanks(game:Play3DGame,wing:WingContext<Play3DGame>,course:Course,height:(x:number,z:number)=>number){
  const rows=session.data.banks;
  const local=rows.filter(b=>b.track===course.track.id);
  let clock=0;
  const objects=(local.length?local:rows.filter(b=>!b.track)).map((bank,bankIdx)=>{
    const origin=sampleCourse(course,bank.at*course.lengthM,bank.offset);
    const baseY=height(-origin.x,origin.z);
    const volumes:SceneryBox[]=[];
    const instances:InstancePose[]=Array.from({length:bank.count},(_,i)=>{
      const scale=bank.trees?.89+(i*7%8)*.09:.92+(i%4)*.05;
      const s=bank.at*course.lengthM+Math.floor(i/2)*(bank.trees?3.3:1.08)+(bank.trees?0:(i%2)*.49);
      const side=bank.offset+(i%2)*(bank.trees?4.2:1.24);
      const p=sampleCourse(course,s,side);
      const baseAngle=bank.trees?i*2.39:-p.yaw+(bank.offset<0?-Math.PI/2:Math.PI/2);
      const y=height(-p.x,p.z);
      volumes.push({x:-p.x,y,z:p.z,radius:scale*(bank.trees?1.85:.73),height:scale*(bank.trees?5.2:1.68)});
      return {
        basePos:[origin.x-p.x,y-baseY,p.z-origin.z],
        worldX:-p.x,
        worldZ:p.z,
        baseAngle:baseAngle+(bank.trees?0:Math.sin(i*2.427)*.12),
        scale,
        phase:i*1.73+bankIdx*2.17,
        freq:bank.trees?1.4+(i%3)*.25:5.4+(i%4)*.68,
        vis:1,
        visibilityChanged:false
      };
    });
    const batches:InstancedMesh3D[]=[];
    const transforms=instances.map(()=>[] as {batch:InstancedMesh3D;slot:number}[]);
    function crowd(){
      const root=new Object3D();
      const indices=instances.map((_,i)=>i);
      const addBatch=(src:Object3D,selected:number[],tint:'trees'|'robes'|'plain')=>{
        if(!selected.length)return;
        for(const part of src.children){
          if(!(part instanceof Mesh3D))continue;
          const batch=new InstancedMesh3D(part.geometry,part.material,selected.length);
          batch.castShadow=true;batch.receiveShadow=true;
          selected.forEach((i,slot)=>{
            const inst=instances[i]!;
            batch.setTransformAt(slot,inst.basePos,eulerYToQuat(inst.baseAngle),inst.scale);
            if(tint==='robes')batch.setColorAt(slot,...GARMENT_PALETTE[(i+bankIdx*2)%GARMENT_PALETTE.length]!);
            if(tint==='trees'){
              const light=.78+.052*((5*i+bankIdx)%6);
              batch.setColorAt(slot,light,light,1.19-light*.23);
            }
            transforms[i]!.push({batch,slot});
          });
          root.addChild(batch);batches.push(batch);
        }
      };
      if(bank.trees){
        addBatch((course.track.theme==='hill'?firModel:willowModel).object(),indices,'trees');
      }else{
        // Both poses appear on either bank, even on tracks with only positive offsets.
        const wave=(i:number)=>(i+Math.floor(i/2)+bankIdx)%2===0;
        addBatch(bankCloth.object(),indices,'robes');
        addBatch(waverHead.object(),indices.filter(wave),'plain');
        addBatch(folderHead.object(),indices.filter(i=>!wave(i)),'plain');
      }
      return game.add(root);
    }
    const obj=bank.trees?wing.slot3d('grove-bank',{width:9,height:5,depth:39,fallback:crowd}):
      wing.slot3d('stand-bank',{width:4,height:2,depth:11,fallback:crowd});
    obj.x=-origin.x;obj.y=baseY;obj.z=origin.z;
    return {trees:Boolean(bank.trees),obj,batches,transforms,instances,volumes,wasAnimated:false};
  });
  return {
    clearView(eye:ViewPoint,targets:ViewPoint[],dt=1/60,player?:{x:number;z:number}){
      clock+=Math.max(0,Math.min(dt,.1));
      const blend=dt<=0?1:1-Math.exp(-Math.max(.001,dt)*14);
      const live=!game.reducedMotion;
      for(const group of objects){
        let allObstructed=true;
        group.volumes.forEach((box,i)=>{
          const hide=targets.some(target=>obscures(eye,target,box));
          const inst=group.instances[i]!;
          const previous=inst.vis;
          if(!hide)allObstructed=false;
          const targetVis=hide?0:1;
          inst.vis+=(targetVis-inst.vis)*blend;
          if(Math.abs(targetVis-inst.vis)<.004)inst.vis=targetVis;
          inst.visibilityChanged=inst.vis!==previous;
        });
        if(!group.batches.length){
          group.obj.visible=!allObstructed;
          continue;
        }
        // On a camera cut the blend can settle in one step. Apply that last
        // visibility change, and bring distant instances back to their rest pose.
        const first=group.instances[0];
        const distToEye=first?Math.hypot(first.worldX-eye.x,first.worldZ-eye.z):0;
        const animate=!group.trees ? distToEye<95 : (live && distToEye<70);
        const restore=group.wasAnimated&&!animate;
        group.wasAnimated=animate;
        group.instances.forEach((inst,i)=>{
          if(!inst.visibilityChanged&&(!inst.vis||(!animate&&!restore)))return;
          const s=inst.scale*inst.vis;
          if(s<=.003){
            for(const {batch,slot} of group.transforms[i]!)batch.setTransformAt(slot,inst.basePos,[0,0,0,1],0);
            return;
          }
          let yaw=inst.baseAngle, roll=0, dy=-(1-inst.vis)*.55;
          if(!group.trees){
            if(animate&&player){
              const dx=player.x-inst.worldX, dz=player.z-inst.worldZ;
              const d2=dx*dx+dz*dz;
              if(d2<3600 && d2>.25){
                const lookYaw=Math.atan2(dx,dz);
                const proximity=1-Math.sqrt(d2)/60;
                yaw+=clamp(angleDelta(lookYaw,inst.baseAngle),-.52,.52)*proximity;
              }
            }
            if(live&&animate){
              const wave=Math.sin(clock*inst.freq+inst.phase);
              dy+=Math.max(0,wave)*.135;
              roll=Math.sin(clock*inst.freq*.5+inst.phase)*.095;
            }
          }else if(animate){
            roll=Math.sin(clock*inst.freq+inst.phase)*.022;
          }
          const pos:[number,number,number]=[inst.basePos[0],inst.basePos[1]+dy,inst.basePos[2]];
          const rot=eulerYToQuat(yaw,roll);
          for(const {batch,slot} of group.transforms[i]!)batch.setTransformAt(slot,pos,rot,s);
        });
      }
    },
    dispose(){objects.forEach(({obj})=>game.remove(obj));}
  };
}
