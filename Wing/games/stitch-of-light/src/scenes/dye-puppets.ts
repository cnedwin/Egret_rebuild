import { Bitmap, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { rows, tune } from '../content.ts';
import type { Enemy } from '../data.ts';
import type { Pose } from './puppets.ts';

interface Hinge {name: string; rect: number[]; pivot: number[]}
interface DyeRig {id: string; width: number; height: number; pieces: Hinge[]}

/** Source rectangles belong to the replaceable portrait. Outer plates turn on
 * their inner copper pins; all hinges and both warning shapes share the feet. */
export function dyePuppet(game: PlayGame, w: WingContext, layer: Sprite, id: string, def: Enemy) {
  const rig = rows<DyeRig>(w, 'rigs').find(row => row.id === id)!;
  const moth = def.behavior === 'fly';
  const root = game.sprite(undefined, layer), {width, height} = rig;
  const shadow = game.sprite(g => g.beginFill(0x332335,.4).drawEllipse(-width*.38,-4,width*.72,8).endFill(), root);
  const turn = game.sprite(undefined,root);
  game.sprite(g=>g.lineStyle(1,0x5c4437,.7).moveTo(0,-height*.45).lineTo(-width*.7,6), turn);
  const shadowOffset = moth ? (height-def.height)/2 : 0;
  const slot = w.slot2d('foe-' + id.slice(4),{role:'puppet',x:0,y:-height/2+shadowOffset,width,height,layer:turn,fallbackDraw(){}});
  const bones = game.sprite(undefined,slot), joints: Record<string,Sprite> = {};
  const guide = game.sprite(g => {
    if (moth) {
      for (let x=0;x<def.reach;x+=11) g.lineStyle(2,0xb44028,.94).moveTo(x,0).lineTo(Math.min(def.reach,x+7),0);
      g.beginFill(0xffcb77).lineStyle(1,0x752926).drawCircle(def.reach,0,3).endFill();
    } else {
      g.lineStyle(1.5,0xb73527,.9).beginFill(0xff8045,.12).drawCircle(0,0,def.reach).endFill();
      for (let i=0;i<12;i++) {
        const a=i*Math.PI/6;
        g.lineStyle(2,0x923a2c,.85).moveTo(Math.cos(a)*(def.reach-5),Math.sin(a)*(def.reach-5))
          .lineTo(Math.cos(a)*def.reach,Math.sin(a)*def.reach);
      }
    }
  },root);
  guide.visible=false;guide.y=-def.height/2;
  let seenUrl='', seenChildren=-1, mounted=false;
  function load(url:string) {
    seenUrl=url; mounted=false;
    for (let i=0;i<slot.numChildren;i++) slot.getChildAt(i).visible=slot.getChildAt(i)!==bones;
    game.browser.loadTexture(url).then(raw => {
      const lease=game.scope.use(raw);
      if (seenUrl!==url || root.isDisposed) return;
      const tex=lease.value;
      for (const p of rig.pieces) {
        const [l,t,r,b]=p.rect,[px,py]=p.pivot;
        const x=Math.round(l*tex.width),y=Math.round(t*tex.height);
        const hinge=joints[p.name] ?? (joints[p.name]=game.sprite(undefined,bones));
        const cut=hinge.numChildren ? hinge.getChildAt(0) as Bitmap : new Bitmap(lease);
        cut.textureLease=lease;
        cut.sourceRect={x,y,width:Math.round(r*tex.width)-x,height:Math.round(b*tex.height)-y};
        cut.scaleX=width/tex.width;cut.scaleY=height/tex.height;
        hinge.x=(px-.5)*width;hinge.y=(py-.5)*height;
        cut.x=x*cut.scaleX-px*width;cut.y=y*cut.scaleY-py*height;
        if (!hinge.numChildren) hinge.addChild(cut);
      }
      seenChildren=-1; mounted=true;
    }).catch(()=>{ /* The original slot remains visible if a replacement cannot be cut. */ });
  }
  const ivory={colorMatrix:[0,0,0,0,255,0,0,0,0,242,0,0,0,0,204,0,0,0,1,0]};
  const hot={glow:{color:0xf64624,blur:6,strength:1.4}};
  let flash=0, shown:typeof ivory|typeof hot|undefined;
  function act(name:string){ w.act(slot,name);if(name==='hit')flash=tune(w,'hitFlashSeconds'); }
  function pose(p:Pose,time:number,dt:number) {
    root.x=p.x;root.y=p.y;root.visible=!p.dead;
    const url=w.asset('foe-' + id.slice(4));
    if(url && seenUrl!==url)load(url);
    if(mounted && seenChildren!==slot.numChildren){
      for(let i=0;i<slot.numChildren;i++)slot.getChildAt(i).visible=slot.getChildAt(i)===bones;
      seenChildren=slot.numChildren;
    }
    const f=p.foe!;
    const lit=f.intent==='fuse', aim=f.intent==='sight', dive=f.intent==='dive';
    guide.visible=aim||lit;
    const charge=lit?1-f.clock/def.windup:0;
    if(aim && f.flight){
      const a=f.flight;guide.rotation=Math.atan2(a.to.y-a.from.y,a.to.x-a.from.x)*180/Math.PI;
    }
    guide.alpha=game.reducedMotion?1:.68+.32*Math.abs(Math.sin(time*(9+charge*5)));
    turn.scaleX=p.facing<0?-1:1;
    const pulse=lit && !game.reducedMotion?Math.sin(time*(10+charge*8))*.045:0;
    slot.scaleX=1+.16*charge+pulse;slot.scaleY=1+.16*charge-pulse;
    slot.rotation=moth?(dive?Math.max(-38,Math.min(38,(p.verticalSpeed??0)/8)):aim?10:0)
      :lit?0:(p.x-f.homeX)*2.2*turn.scaleX;
    const beat=game.reducedMotion ? .45 : 1;
    if(mounted){
      const swing=(moth ? (aim?5:dive?12:25)*Math.sin(time*(aim?11:16)) : 12*Math.sin(time*(lit?19:8)))*beat;
      joints.left.rotation=swing;joints.right.rotation=-swing;
    }
    const effect=flash>0 && !game.reducedMotion?ivory:lit?hot:undefined;
    // An effect is copied as it is set, so what is shown is remembered here, not read back.
    if(shown!==effect)slot.renderEffect=shown=effect;
    flash=Math.max(0,flash-dt);
  }
  return {root,shadow,act,pose,width,height,shadowOffset};
}
