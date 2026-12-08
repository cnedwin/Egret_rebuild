import {session} from './session.ts';
import {InstancedMesh3D, Mesh3D, Object3D, type Play3DGame} from '@egret/3d';
import type {WingContext} from '@egret/wing/runtime';
import {defineModel} from './kit/model3d.ts';
import {firModel,willowModel} from './models.ts';
import {sampleCourse,type Course} from './course.ts';
import {obscures,type ViewPoint,type SceneryBox} from './sightline.ts';

const audience=(waving:boolean)=>defineModel(waving?'bank-wavers':'bank-folders',m=>{
  const legs=m.box(.34,.51,.27,0x36424b).ground().name('trousers');
  const fabric=waving?0xf0ce96:0x829a76;
  const coat=m.taper(.29,.22,.54,fabric,7).on(legs).sink(.07).name('jacket');
  const head=m.ball(.2,0xc68d5a,1).on(coat).sink(.07).name('face');
  m.taper(.33,.07,.15,0xa96941,7).on(head).sink(.09).name('reed-hat');
  if(waving){
    const arm=m.limb([.16,.89,0],[.38,1.26,.03],.082,fabric).name('lifted-sleeve');
    m.box(.26,.17,.042,0xdf714f).on(arm,{x:.09}).sink(.05).name('silk-pennant');
    m.limb([-.16,.89,0],[-.27,.66,.08],.082,fabric).name('lowered-sleeve');
  }else{
    const arm=m.limb([.16,.89,0],[.14,.72,.20],.082,fabric).name('sleeve');m.mirror('x',arm);
    m.box(.31,.08,.24,0xffdc93).on(legs,{z:.18,y:.16}).name('folded-paper');
  }
});
const folders=audience(false),wavers=audience(true);
/** A replaceable bank slot includes the whole row. The fallback submits one instanced draw
 * per material, sharing the modelling kit geometry across all spectators or treetops. */
export function createBanks(game:Play3DGame,wing:WingContext<Play3DGame>,course:Course,height:(x:number,z:number)=>number){
  const rows=session.data.banks;
  const local=rows.filter(b=>b.track===course.track.id);
  const objects=(local.length?local:rows.filter(b=>!b.track)).map(bank=>{
    const origin=sampleCourse(course,bank.at*course.lengthM,bank.offset);
    const baseY=height(-origin.x,origin.z);
    const volumes:SceneryBox[]=[];
    const instances=Array.from({length:bank.count},(_,i)=>{
      const scale=bank.trees?.89+(i*7%8)*.09:.91+(i%4)*.05;
      const s=bank.at*course.lengthM+Math.floor(i/2)*(bank.trees?3.3:1.05);
      const side=bank.offset+(i%2)*(bank.trees?4.2:1.22);
      const p=sampleCourse(course,s,side),angle=bank.trees?i*2.39:-p.yaw+Math.PI/2;
      const y=height(-p.x,p.z);
      volumes.push({x:-p.x,y,z:p.z,radius:scale*(bank.trees?1.85:.5),height:scale*(bank.trees?5.2:1.6)});
      return {position:[origin.x-p.x,y-baseY,p.z-origin.z],rotation:[0,Math.sin(angle/2),0,Math.cos(angle/2)],scale};
    });
    const batches:InstancedMesh3D[]=[];
    function crowd(){
      const source=(bank.trees?(course.track.theme==='hill'?firModel:willowModel):bank.offset<0?folders:wavers).object();
      const root=new Object3D();
      for(const part of source.children){
        if(!(part instanceof Mesh3D))continue;
        const batch=new InstancedMesh3D(part.geometry,part.material,bank.count);batch.receiveShadow=true;
        for(let i=0;i<bank.count;i++){
          const {position,rotation,scale}=instances[i];
          batch.setTransformAt(i,position,rotation,scale);
          if(!bank.trees)batch.setColorAt(i,1-(i%3)*.21,.62+(i*2%5)*.08,.52+(i%4)*.16);
        }
        root.addChild(batch);batches.push(batch);
      }
      return game.add(root);
    }
    const obj=bank.trees?wing.slot3d('grove-bank',{width:9,height:5,depth:39,fallback:crowd}):
      wing.slot3d('stand-bank',{width:4,height:2,depth:11,fallback:crowd});
    obj.x=-origin.x;obj.y=baseY;obj.z=origin.z;
    return {obj,batches,instances,volumes,hidden:new Set<number>()};
  });
  return {
    clearView(eye:ViewPoint,targets:ViewPoint[]){
      for(const group of objects){
        let obstructed=false;
        group.volumes.forEach((box,i)=>{
          const hide=targets.some(target=>obscures(eye,target,box));
          obstructed ||=hide;
          if(hide===group.hidden.has(i))return;
          if(hide)group.hidden.add(i);else group.hidden.delete(i);
          const {position,rotation,scale}=group.instances[i];
          for(const batch of group.batches)batch.setTransformAt(i,position,rotation,hide?0:scale);
        });
        if(!group.batches.length)group.obj.visible=!obstructed;
      }
    },
    dispose(){objects.forEach(({obj})=>game.remove(obj));}
  };
}
