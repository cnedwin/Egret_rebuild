import { stageTexture } from './curtain-art.ts';
import { paperGlyph } from './paper-glyph.ts';
import { Bitmap, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { rows, tune } from '../content.ts';
import { enemyOf, bossMoveOf, bossOf, type BossMove } from '../data.ts';
import type { Boss } from '../boss.ts';
import { currentLevel, state } from '../state.ts';
import { board, cream, gauge, label, page } from './chrome.ts';
import { onScreen, safeEdges } from './screen-fit.ts';
import type { StageWorld } from './stage-world.ts';

interface Bone {name:string;rect?:number[];rects?:number[][];pivot:number[]}
interface Form {slot:string;width:number;height:number;pieces:Bone[]}
interface DrumRig {style:string;id:string;forms:Form[];facing?:number}
type Words={nameZh:string;nameEn:string;turnZh:string;turnEn:string;fallenZh:string;fallenEn:string};
type Look=Sprite['renderEffect'];
const clamp=(n:number)=>Math.max(0,Math.min(1,n));

/** Both faces are actual actor slots. Each piece reads its own region of that slot's
 * texture; shoulder, head and legs turn about the copper pivots from the rig table. */
async function mountForm(game:PlayGame,w:WingContext,parent:Sprite,form:Form){
  const root=game.sprite(undefined,parent);
  const opts={x:0,y:-form.height/2,width:form.width,height:form.height,layer:root,role:'boss',fallbackDraw(){}};
  const skin=w.slot2d('boss-' + form.slot.slice(5),opts);
  const lease=await stageTexture(game,w,w.asset('boss-' + form.slot.slice(5)));
  const bones=game.sprite(undefined,skin),joints:Record<string,Sprite>={};
  const tex=lease.value;
  for(const p of form.pieces){
    const [px,py]=p.pivot;
    const hinge=game.sprite(undefined,bones);
    hinge.x=(px-.5)*form.width;hinge.y=(py-.5)*form.height;
    for(const [l,t,r,b] of p.rects??[p.rect!]){
      const x=Math.round(l*tex.width),y=Math.round(t*tex.height);
      const cut=new Bitmap(lease);
      cut.sourceRect={x,y,width:Math.round(r*tex.width)-x,height:Math.round(b*tex.height)-y};
      cut.scaleX=form.width/tex.width;cut.scaleY=form.height/tex.height;
      cut.x=x*cut.scaleX-px*form.width;cut.y=y*cut.scaleY-py*form.height;
      hinge.addChild(cut);
    }
    joints[p.name]=hinge;
  }
  let lastChildren=-1;
  const reconcile=()=>{
    if(skin.numChildren===lastChildren)return;
    for(let i=0;i<skin.numChildren;i++)skin.getChildAt(i).visible=skin.getChildAt(i)===bones;
    lastChildren=skin.numChildren;
  };
  root.visible=false;
  return {root,skin,joints,reconcile,form};
}

/** Both register marks remain pinned to their sampled world columns. The second
 * warning begins during the first warning, giving each stencil a full lead-in. */
function silkMarks(game:PlayGame,w:WingContext,stage:StageWorld){
  const tracks=[0xc25137,0x35726c].map(ink=>{
    const root=game.sprite(undefined,stage.world);
    const zone=game.sprite(g=>g.beginFill(ink,.1).drawRect(-.5,-1,1,1).endFill(),root);
    const threads=[-1,1].map(side=>({side,pin:game.sprite(g=>g.beginFill(ink,.9).drawRect(-.75,-1,1.5,1).endFill(),root)}));
    const foot=game.sprite(g=>g.beginFill(ink).moveTo(-1,0).lineTo(-.8,-5).lineTo(.8,-5)
      .lineTo(1,0).lineTo(-1,0).endFill(),root);
    const silk=w.slot2d('dye-ribbon',{x:0,y:0,width:160,height:31,layer:root,role:'stencil',fallbackDraw(){}});
    silk.rotation=90;
    return {root,zone,threads,foot,silk};
  });
  return (b:Boss|null,move:BossMove|undefined)=>{
    for(const [i,a] of tracks.entries()){
      const x=b?.marks?.[i];
      a.root.visible=false;
      if(!b || !move || x===undefined || (b.intent!=='active' && b.intent!=='windup'))continue;
      // The second windup clock contains only the rest between the two blows.
      const age=b.strikeIndex===0
        ? (b.intent==='windup'?move.windup-b.clock:move.windup+move.active-b.clock)
        : move.windup+move.gap+(b.intent==='windup'?-b.clock:move.active-b.clock);
      const elapsed=age-i*move.gap;
      if(elapsed<0 || elapsed>move.windup+move.active+1e-8)continue;
      a.root.visible=true;a.root.x=x;a.root.y=b.y;
      const active=b.intent==='active' && b.strikeIndex===i;
      const charge=clamp(elapsed/move.windup),width=move.reach*2;
      a.zone.scaleX=width;a.zone.scaleY=move.height;a.zone.alpha=active?1:.25+.75*charge;
      for(const {side,pin} of a.threads){
        pin.x=side*move.reach;pin.scaleY=move.height;pin.alpha=.2+.35*charge;
      }
      a.foot.scaleX=move.reach;a.foot.alpha=.55+.45*charge;
      const length=active?move.height:30+charge*34;
      a.silk.scaleX=length/160;a.silk.scaleY=(active?width:width*.52)/31;
      a.silk.y=-move.height+length/2;a.silk.alpha=active?1:.85;
    }
  };
}


/** Stage marks share the exact columns and heights sampled by the fixed-step rules. */
function seamerMarks(game:PlayGame,w:WingContext,stage:StageWorld,level:ReturnType<typeof currentLevel>){
  const root=game.sprite(undefined,stage.world);
  const seams=game.sprite(undefined,root);
  const pins=Array.from({length:3},()=>paperGlyph(game,w,root,'missiles',1,0,0,36,70));
  const bobbin=paperGlyph(game,w,root,'missiles',2,0,0,50,15);
  const jaws=[-1,1].map(()=>paperGlyph(game,w,root,'missiles',3,0,0,23,110));
  const ink=0x963a28,light=0xffe6a3,shadow=0x482f33;
  return (b:Boss|null,move:BossMove|undefined)=>{
    root.visible=!!(b && move && (b.intent==='active'||b.intent==='windup'));
    if(!root.visible || !b || !move)return;
    const g=seams.graphics;g.clear();
    pins.forEach(p=>p.visible=false); jaws.forEach(j=>j.visible=false); bobbin.visible=false;
    const active=b.intent==='active',age=clamp(1-b.clock/(active?move.active:move.windup));
    const y=b.y,f=b.facing,alpha=active?.91:.44+.45*age;
    if(move.kind==='pins'){
      for(const [i,x] of b.marks!.entries()){
        const r=move.reach,tip=active?move.height*(.7+.3*Math.sin(Math.PI*age)):6+9*age;
        const pin=pins[i];pin.visible=true;pin.x=x;pin.y=y-tip/2;pin.scaleY=tip/70;
        g.beginFill(ink,.2).drawRect(x-r,y-move.height,r*2,move.height).endFill();
        g.lineStyle(1.5,ink,.8).moveTo(x-r,y-3).lineTo(x+r,y-3);
        g.lineStyle(1.5,light,.95).beginFill(ink,alpha).moveTo(x-r,y)
          .lineTo(x-r*.38,y-tip*.7).lineTo(x,y-tip).lineTo(x+r*.42,y-tip*.5).lineTo(x+r,y).lineTo(x-r,y).endFill();
      }
    }else if(move.kind==='weft'){
      const start=b.x,end=start+move.distance*f;
      for(let i=b.strikeIndex;i<2;i++){
        const row=y-(i?move.highLine!:0)-move.height*.5;
        g.lineStyle(i===b.strikeIndex?2:1,ink,i===b.strikeIndex?.75:.35).moveTo(start,row).lineTo(end,row);
        if(active && i===b.strikeIndex){
          const x=start+f*age*move.distance;
          bobbin.visible=true;bobbin.x=x;bobbin.y=row;bobbin.scaleX=f;
          g.lineStyle(move.height*.55,light,.9).moveTo(x-f*17,row).lineTo(x,row);
          g.lineStyle(1,shadow).beginFill(ink).moveTo(x-9,row).lineTo(x,row-7)
            .lineTo(x+9,row).lineTo(x,row+7).lineTo(x-9,row).endFill();
        }
      }
    }else if(move.kind==='close'){
      const center=b.marks![0],r=move.reach,top=y-move.height,arena=level.arena!;
      g.lineStyle(1.3,light,.85).beginFill(light,.15).drawRect(center-r,top,r*2,move.height).endFill();
      for(const side of [-1,1]){
        const wall=side<0?arena.entryX:level.goal.x;
        const edge=wall+(center+side*r-wall)*(active?1:age);
        const jaw=jaws[side<0?0:1];jaw.visible=true;jaw.x=edge+side*10;jaw.y=(y+top)/2;
        jaw.scaleX=side;jaw.scaleY=move.height/110;
        g.lineStyle(0,ink,0).beginFill(shadow,active?.67:.27).drawRect(Math.min(edge,wall),top,Math.abs(edge-wall),move.height).endFill();
        g.lineStyle(1.5,ink,.94);
        for(let yy=y;yy>top;yy-=24)g.beginFill(ink,alpha).moveTo(edge+side*8,yy)
          .lineTo(edge,yy-12).lineTo(edge+side*8,yy-23).lineTo(edge+side*8,yy).endFill();
      }
    }else if(move.kind==='measure'&&!active){
      const tip=b.x+move.distance*f;
      g.lineStyle(3,ink,alpha).moveTo(b.x,y-4).lineTo(tip,y-4);
      for(let i=0;i<=8;i++){
        const x=b.x+f*move.distance*i/8;
        g.lineStyle(2,ink,alpha).moveTo(x,y-4).lineTo(x,y-(i%2?9:15));
      }
    }
  };
}

export async function drumScene(game:PlayGame,w:WingContext,stage:StageWorld){
  const level=currentLevel(),arena=level.arena;
  if(!arena)return undefined;
  const zh=w.language==='zh',def=bossOf(arena.bossId);
  const names=def as typeof def & Words;
  const rig=rows<DrumRig>(w,'rigs').find(r=>r.id===def.slot)!;
  const planted=game.sprite(undefined,stage.actors),turn=game.sprite(undefined,planted);
  stage.actors.setChildIndex(planted,0);
  const forms=await Promise.all(rig.forms.map(f=>mountForm(game,w,turn,f)));
  // The cut edge of the second form and the ivory flash of a hit are one filter, and leave a level of nesting to the panel
  // that softens the whole stage: a filter within a filter goes four deep.
  const ivory=[0,0,0,0,255,0,0,0,0,238,0,0,0,0,191,0,0,0,1,0];
  const looks:(Look)[]=[undefined,{outline:{color:0x632b25,width:2.2}}];
  const struck:Look[]=looks.map(look=>({...look,colorMatrix:ivory}));
  const lit={glow:{color:0xffbd54,blur:5,strength:1.15}};
  for(const {form,root} of forms)stage.light?.cast(form.slot,form.width,form.height,()=>({
    x:planted.x,y:planted.y,facing:(rig.facing??-1)*Math.sign(state.boss?.facing??-1),visible:planted.visible && root.visible,
    scaleX:Math.abs(turn.scaleX),rotation:turn.rotation
  }),true);
  const thread=game.sprite(g=>g.lineStyle(1.5,0x8a2d23,.87).moveTo(0,0)
    .lineTo(40,7).lineTo(83,10).lineTo(122,7).lineTo(160,0),stage.world);
  const captives=[1,2].map((n)=>{
    const stand=n===1?arena.firstPeg.x:arena.spawn.x-85;
    const pin=game.sprite(undefined,stage.world);
    pin.x=stand;pin.y=arena.spawn.y-(n===1?236:268);
    game.sprite(g=>g.lineStyle(2,0x442a21,.86).moveTo(0,-125).lineTo(0,0)
      .beginFill(0xddbb77).drawCircle(0,0,4).endFill(),pin);
    w.slot2d('foe-' + enemyOf(def.minionKind).slot.slice('foe-'.length),{x:0,y:24,width:40,height:43,layer:pin,role:'tied-guard',fallbackDraw(){}});
    stage.light?.cast(enemyOf(def.minionKind).slot,40,43,()=>({x:pin.x,y:pin.y+45,visible:pin.visible}),true);
    return pin;
  });
  const telegraph=game.sprite(g=>g.beginFill(0xaa3425,.85).drawRect(0,-4,1,4).endFill(),stage.world);
  const mark=rig.style==='stencil'?silkMarks(game,w,stage):undefined;
  const stitch=rig.style==='sky-wheel'?seamerMarks(game,w,stage,level):undefined;
  const sash=rig.style==='stencil'?w.slot2d('dye-ribbon',{width:104,height:30,layer:stage.actors,role:'dye-sweep',fallbackDraw(){}}):undefined;
  const wavePics=new Map<string,{pic:Sprite;shadow:Sprite|undefined}>();
  // The boss's board hangs between those of the lead and of the wicks. The mark halfway is where it changes its form.
  const bar=game.sprite(g=>board(g,0,0,288,82),page(game));
  onScreen(()=>{ const {left,right,top}=safeEdges(game); bar.x=(left+right-86)/2-144; bar.y=top+12; });
  const life=gauge(game,bar,12,31,264,20,0xffc07a,0xb8301f);
  game.sprite(g=>g.lineStyle(1,0x3a1210).beginFill(0xffe08a).moveTo(132,-3).lineTo(137,10).lineTo(132,23)
    .lineTo(127,10).lineTo(132,-3).endFill(),life.track);
  const name=label(game,zh?names.nameZh:names.nameEn,14,18,22,0xffe2a2,'left',true,bar);
  // The figures at the other end of the line keep their place, so a long English name is drawn narrower.
  name.scaleX=Math.min(1,166/name.width);
  const health=label(game,'',274,18,21,cream,'right',false,bar,true);
  const cue=label(game,'',144,66,21,0xffcf7c,'center',false,bar);
  let hitTime=0,lastForm=-1,lastLook:Look;
  function hit(){hitTime=tune(w,'hitFlashSeconds');const active=forms.find(f=>f.root.visible);if(active)w.act(active.skin,'hit');}
  function update(dt:number){
    const b=state.boss, t=state.elapsed;
    const living=!!b && b.hp>0;
    planted.x=b?.x??arena.spawn.x;planted.y=b?.y??arena.spawn.y;
    planted.visible=!b || living;
    bar.visible=!!b;
    const flip=b?.intent==='flip',age=b?.phaseAge??0;
    const opened=b?.phase===2 && (!flip || age>=def.flipTime*.44);
    const form=opened?1:0,skin=forms[form],height=skin.form.height;
    if(lastForm!==form){
      forms.forEach((f,i)=>f.root.visible=i===form);
      turn.renderEffect=form===1?lit:undefined;lastForm=form;
    }
    skin.reconcile();
    const facing=b?.facing??-1;
    const spec=b?.moveId?bossMoveOf(b.moveId):undefined;
    const pre=b?.intent==='windup' && spec?clamp(1-b.clock/spec.windup):0;
    const active=b?.intent==='active' && spec?clamp(1-b.clock/spec.active):0;
    const roll=spec?.kind==='roll' && b?.intent==='active';
    const drumbeat=b?.intent==='active' && !roll ? Math.sin(Math.PI*(.15+active*.83)):0;
    const bend=flip && !game.reducedMotion?Math.abs(Math.cos(Math.PI*clamp(age/(def.flipTime*.88)))):1;
    turn.scaleX=(rig.facing??-1)*facing*Math.max(.12,bend);
    turn.scaleY=roll ? .71 : 1+Math.sin(t*3.92)*.012-.06*drumbeat;
    // Rotate a rolling drum around its belly; its bottom remains on the floor.
    turn.rotation=roll && !game.reducedMotion?facing*active*360:0;
    turn.y=roll && !game.reducedMotion?-(height*.38)*(1-Math.cos(active*Math.PI*2)):0;
    skin.joints.head.rotation=-4*pre+4*drumbeat;
    skin.joints.belly.rotation=3*pre-6*drumbeat;
    const flutter=opened && !game.reducedMotion?Math.sin(t*(flip?17:5))*4:0;
    skin.joints.left.rotation=flutter+pre*9-drumbeat*12;
    skin.joints.right.rotation=-flutter-pre*9+drumbeat*12;
    skin.joints.nearLeg.rotation=2*Math.sin(t*4)-3*pre;
    skin.joints.farLeg.rotation=-skin.joints.nearLeg.rotation;
    if(mark){
      mark(b,spec);
      const twist=spec?.kind==='twist',drop=spec?.kind==='drop'||spec?.kind==='register';
      skin.joints.left.rotation=flutter+(drop?12:twist?10:8)*pre+(twist?-17:-12)*drumbeat;
      skin.joints.right.rotation=-flutter+(drop?-15:twist?-13:-9)*pre+(twist?21:16)*drumbeat;
      skin.joints.head.rotation=pre*(drop?-7:5)-drumbeat*4;
      if(sash){
        sash.visible=!!(living && b && spec && (twist || spec.kind==='ribbon') &&
          (b.intent==='windup'||(twist && b.intent==='active')));
        sash.x=planted.x+facing*(twist && b?.intent==='active'?52:21);
        sash.y=planted.y-(twist?44:23);
        sash.rotation=facing*(twist?(-28+32*pre-12*drumbeat):-9);
        sash.scaleX=facing*(b?.intent==='active'?1:.25+.35*pre);
      }
    }
    if(stitch){
      stitch(b,spec);
      const drive=spec?.kind==='measure'?1:0;
      skin.joints.belly.rotation=drive*(pre*8+drumbeat*11);
      skin.joints.head.rotation=-6*pre+drumbeat*8;
      skin.joints.left.rotation=flutter+pre*11-drumbeat*16;
      skin.joints.right.rotation=-flutter-pre*10+drumbeat*15;
    }
    const look=(hitTime>0 && !game.reducedMotion?struck:looks)[form];
    if(look!==lastLook)skin.root.renderEffect=lastLook=look;
    hitTime=Math.max(0,hitTime-dt);
    captives[0].visible=!b;captives[1].visible=!b || b.phase===1;
    thread.visible=!b || living;
    thread.x=planted.x;thread.y=planted.y-height*.50;
    const dx=stage.goal.x-thread.x,dy=stage.goal.y-thread.y;
    thread.scaleX=Math.hypot(dx,dy)/160;thread.rotation=Math.atan2(dy,dx)*180/Math.PI;
    telegraph.visible=!stitch && pre>0 && !b?.marks;telegraph.x=planted.x;telegraph.y=planted.y;
    telegraph.scaleX=facing*(spec?.distance || spec?.reach || 82);telegraph.alpha=.4+.6*pre;
    if(b){
      const value=b.hp+'/'+b.maxHp;if(health.text!==value){health.text=value;life.fill(b.hp/b.maxHp);}
      const m=spec as (typeof spec & Words)|undefined;
      const words=b.hp===0?(zh?names.fallenZh:names.fallenEn):flip?(zh?names.turnZh:names.turnEn):
        m?(zh?m.nameZh:m.nameEn):'';
      if(cue.text!==words)cue.text=words;
    }
    for(const [id,art] of wavePics)if(!state.windShots.some(shot=>shot.id===id)){
      game.remove(art.pic);stage.light?.release(art.shadow);wavePics.delete(id);
    }
    for(const s of state.windShots){
      let art=wavePics.get(s.id);
      if(!art){
        const move=bossMoveOf(s.moveId),slot=move.slot??'drum-wave';
        const width=move.kind==='ribbon'?48:58,height=move.kind==='ribbon'?27:22;
        const pic=move.kind==='ribbon' ? paperGlyph(game,w,stage.actors,'missiles',0,0,0,width,height)
            : w.slot2d('drum-' + slot.slice(5),{width,height,layer:stage.actors,role:'boss-projectile',fallbackDraw(){}});
        const shadow=stage.light?.cast(slot,width,height,()=>({x:pic.x,y:pic.y+height/2,facing:pic.scaleX}));
        art={pic,shadow};wavePics.set(s.id,art);
      }
      art.pic.x=s.x;art.pic.y=s.y-(s.leg?14:11);art.pic.scaleX=s.facing;
      if(s.leg)art.pic.rotation=Math.sin(t*22)*7*s.facing;
    }
  }
  update(0);
  return {hit,update,attack(){w.act(forms[Math.max(0,lastForm)].skin,'attack');}};
}
