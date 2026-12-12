import {session} from './session.ts';
import {InstancedMesh3D, Mesh3D, Object3D, type Play3DGame} from '@egret/3d';
import type {WingContext} from '@egret/wing/runtime';
import {defineModel} from './kit/model3d.ts';
import {firModel,willowModel} from './models.ts';
import {angleDelta,clamp,sampleCourse,type Course} from './course.ts';
import {obscures,type ViewPoint,type SceneryBox} from './sightline.ts';

/**
 * Spectators split garment mesh ('matte', tinted with warm festival silk colours)
 * from skin & gilded props ('gem'/'glow', never darkened by instance tint!),
 * completely preventing cyan/grey faces while keeping 2-3 batched draws per stand.
 */
const spectatorGarment=(waving:boolean)=>defineModel(waving?'bank-wavers-coat':'bank-folders-coat',m=>{
  // Natural two-legged standing stance
  for(const s of [-1,1]){
    const boot=m.box(.13,.16,.22,0x272428,{bevel:.03}).ground().move(s*.11,0,.02).name('boot');
    m.limb([s*.11,.12,0],[s*.10,.56,0],.082,0x2f3f4a,{end:.092,sides:7}).on(boot).sink(.05).name('trouser-leg');
  }
  const hips=m.box(.36,.16,.24,0x2b3a44,{bevel:.04}).at(0,.56,0).name('hips');
  const coat=m.taper(.27,.23,.48,0xf6e6cf,9).scale(1,1,.82).on(hips).sink(.05).name('festival-coat');
  m.taper(.26,.26,.10,0xb84636,9).scale(1,1,.84).on(hips,{y:.08}).sink(.04).name('waist-sash');
  if(waving){
    m.limb([.18,.94,0],[.38,1.30,.08],.068,0xf6e6cf,{end:.056,sides:7}).name('lifted-sleeve');
    m.limb([-.18,.94,0],[-.30,.72,.10],.068,0xf6e6cf,{end:.056,sides:7}).name('resting-sleeve');
  }else{
    m.limb([.18,.94,0],[.26,1.16,.18],.068,0xf6e6cf,{end:.056,sides:7}).name('fan-sleeve-r');
    m.limb([-.18,.94,0],[-.18,.76,.18],.068,0xf6e6cf,{end:.056,sides:7}).name('fan-sleeve-l');
  }
});

const spectatorHeadAndProp=(waving:boolean)=>defineModel(waving?'bank-wavers-head':'bank-folders-head',m=>{
  const skin=0xf0b589, hair=0x231e22;
  const neck=m.prism(.068,.12,skin,8).at(0,1.02,0).name('neck');
  const head=m.ball(.165,skin,1).scale(.94,1.05,.94).on(neck).sink(.04).name('face');
  m.ball(.17,hair,1).scale(1,.78,1).on(head,{z:-.02}).sink(.12).name('hair');
  if(waving){
    // Woven bamboo conical douli hat + warm hands + vibrant crimson-gold swallow pennant / mini-kite!
    const hat=m.cone(.32,.16,0xd6a461,10).on(head).sink(.06).name('bamboo-hat');
    m.prism(.32,.022,0x986938,10).under(hat).sink(.015).name('hat-rim');
    m.ball(.048,skin,0).at(.39,1.32,.09).name('hand-up');
    m.ball(.046,skin,0).at(-.30,.70,.11).name('hand-low');
    const staff=m.limb([.38,1.18,.08],[.44,1.76,.10],.022,0xc88d48,{sides:5}).name('flag-staff');
    m.extrude([[0,0],[.42,.12],[.28,.24],[.44,.38],[0,.34]],.032,0xe64d35)
      .on(staff,{x:.20,y:-.12}).sink(.22).glow().name('cheering-pennant');
  }else{
    // Folded saffron headwrap + warm hands + round painted silk fan / diamond mini-kite!
    m.wedge(.30,.13,.28,0xe69f3b,{ridge:'back'}).on(head).sink(.06).name('cloth-kerchief');
    m.ball(.048,skin,0).at(.27,1.18,.20).name('hand-r');
    m.ball(.046,skin,0).at(-.18,.75,.19).name('hand-l');
    const fan=m.prism(.17,.03,0xf6c96b,10).turn(75,15,0).at(.31,1.31,.24).glow().name('round-silk-fan');
    m.prism(.08,.036,0xd94b38,8).turn(75,15,0).at(.31,1.31,.245).glow().name('fan-emblem');
    void fan;
  }
});

const GARMENT_PALETTE:[number,number,number][]=[
  [0.96, 0.52, 0.38], // Sunset vermilion-coral
  [0.98, 0.78, 0.44], // Golden ochre silk
  [0.36, 0.68, 0.68], // River jade-teal
  [0.32, 0.48, 0.66], // Indigo dye-cloth
  [0.86, 0.44, 0.48], // Lotus rose-crimson
  [0.54, 0.74, 0.56]  // Bamboo celadon
];

const folderCoat=spectatorGarment(false), folderHead=spectatorHeadAndProp(false);
const waverCoat=spectatorGarment(true), waverHead=spectatorHeadAndProp(true);

type InstancePose = {
  basePos:[number,number,number];
  worldX:number;
  worldZ:number;
  baseAngle:number;
  scale:number;
  phase:number;
  freq:number;
  vis:number;
  obscured:boolean;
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
      const s=bank.at*course.lengthM+Math.floor(i/2)*(bank.trees?3.3:1.08);
      const side=bank.offset+(i%2)*(bank.trees?4.2:1.24);
      const p=sampleCourse(course,s,side);
      const baseAngle=bank.trees?i*2.39:-p.yaw+(bank.offset<0?-Math.PI/2:Math.PI/2);
      const y=height(-p.x,p.z);
      volumes.push({x:-p.x,y,z:p.z,radius:scale*(bank.trees?1.85:.52),height:scale*(bank.trees?5.2:1.68)});
      return {
        basePos:[origin.x-p.x,y-baseY,p.z-origin.z],
        worldX:-p.x,
        worldZ:p.z,
        baseAngle,
        scale,
        phase:i*1.73+bankIdx*2.17,
        freq:bank.trees?1.4+(i%3)*.25:5.4+(i%4)*.68,
        vis:1,
        obscured:false
      };
    });
    const batches:InstancedMesh3D[]=[];
    function crowd(){
      const root=new Object3D();
      if(bank.trees){
        const source=(course.track.theme==='hill'?firModel:willowModel).object();
        for(const part of source.children){
          if(!(part instanceof Mesh3D))continue;
          const batch=new InstancedMesh3D(part.geometry,part.material,bank.count);
          batch.castShadow=true;batch.receiveShadow=true;
          for(let i=0;i<bank.count;i++){
            const inst=instances[i]!;
            batch.setTransformAt(i,inst.basePos,eulerYToQuat(inst.baseAngle),inst.scale);
          }
          root.addChild(batch);batches.push(batch);
        }
      }else{
        const waving=bank.offset>=0;
        const coatObj=(waving?waverCoat:folderCoat).object();
        const headObj=(waving?waverHead:folderHead).object();
        const addSource=(src:Object3D,tintGarment:boolean)=>{
          for(const part of src.children){
            if(!(part instanceof Mesh3D))continue;
            const batch=new InstancedMesh3D(part.geometry,part.material,bank.count);
            batch.castShadow=true;batch.receiveShadow=true;
            for(let i=0;i<bank.count;i++){
              const inst=instances[i]!;
              batch.setTransformAt(i,inst.basePos,eulerYToQuat(inst.baseAngle),inst.scale);
              if(tintGarment){
                const [cr,cg,cb]=GARMENT_PALETTE[(i+bankIdx*2)%GARMENT_PALETTE.length]!;
                batch.setColorAt(i,cr,cg,cb);
              }
            }
            root.addChild(batch);batches.push(batch);
          }
        };
        addSource(coatObj,true);
        addSource(headObj,false);
      }
      return game.add(root);
    }
    const obj=bank.trees?wing.slot3d('grove-bank',{width:9,height:5,depth:39,fallback:crowd}):
      wing.slot3d('stand-bank',{width:4,height:2,depth:11,fallback:crowd});
    obj.x=-origin.x;obj.y=baseY;obj.z=origin.z;
    return {trees:Boolean(bank.trees),obj,batches,instances,volumes};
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
          inst.obscured=hide;
          if(!hide)allObstructed=false;
          const targetVis=hide?0:1;
          inst.vis+=(targetVis-inst.vis)*blend;
          if(Math.abs(targetVis-inst.vis)<.004)inst.vis=targetVis;
        });
        if(!group.batches.length){
          group.obj.visible=!allObstructed;
          continue;
        }
        // Only update transforms for nearby stands/groves or transitioning visibility to stay super fast on mobile!
        const first=group.instances[0];
        const distToEye=first?Math.hypot(first.worldX-eye.x,first.worldZ-eye.z):0;
        const animate=!group.trees ? distToEye<95 : (live && distToEye<70);
        group.instances.forEach((inst,i)=>{
          const transitioning=inst.vis>0 && inst.vis<1;
          if(!animate && !transitioning && inst.vis===(inst.obscured?0:1)){
            if(inst.vis===0){
              for(const batch of group.batches)batch.setTransformAt(i,inst.basePos,[0,0,0,1],0);
            }
            return;
          }
          const s=inst.scale*inst.vis;
          if(s<=.003){
            for(const batch of group.batches)batch.setTransformAt(i,inst.basePos,[0,0,0,1],0);
            return;
          }
          let yaw=inst.baseAngle, roll=0, dy=-(1-inst.vis)*.55;
          if(!group.trees){
            if(player){
              const dx=player.x-inst.worldX, dz=player.z-inst.worldZ;
              const d2=dx*dx+dz*dz;
              if(d2<3600 && d2>.25){
                const lookYaw=Math.atan2(dx,dz);
                const proximity=1-Math.sqrt(d2)/60;
                yaw+=clamp(angleDelta(lookYaw,inst.baseAngle),-.52,.52)*proximity;
              }
            }
            if(live){
              const wave=Math.sin(clock*inst.freq+inst.phase);
              dy+=Math.max(0,wave)*.135;
              roll=Math.sin(clock*inst.freq*.5+inst.phase)*.095;
            }
          }else if(live){
            roll=Math.sin(clock*inst.freq+inst.phase)*.022;
          }
          const pos:[number,number,number]=[inst.basePos[0],inst.basePos[1]+dy,inst.basePos[2]];
          const rot=eulerYToQuat(yaw,roll);
          for(const batch of group.batches)batch.setTransformAt(i,pos,rot,s);
        });
      }
    },
    dispose(){objects.forEach(({obj})=>game.remove(obj));}
  };
}
