import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { content, gameRows, type Point } from '../data.ts';
import { drumBeat, drumShell, drumWindow, enemyPoint, frontRank } from '../projectiles.ts';
import { state, type Projectile } from '../state.ts';
import { foot } from './screen-fit.ts';
import { lampLight } from './light.ts';
import { cream, gold, label } from './street.ts';

export const firePad={x:354,y:665,width:168,height:76};
type Cue='idle'|'listen'|'open'|'locked';
type Copy={id:string} & Record<`${'beat'|'set'|'listen'|'practice'|'choose'|'locked'}${'Zh'|'En'}`,string>;

/** A lacquered drum in the fire button's footprint. Its tap surface exists
 * only for the second half of one flight, separate from the launch gesture. */
export function mountSaluteDrum(game:PlayGame,w:WingContext,onBeat:()=>void) {
  const copy=gameRows<Copy>(w,'strings').find(row=>row.id==='rowSalute')!;
  const en=w.language==='en';
  const action=en?copy.beatEn:copy.beatZh;
  const {rules}=content;
  const rim=0x581e24;
  const panel=game.sprite(g=>{
    g.beginFill(0x351826).drawRoundRect(-84,-34,168,72,16).endFill();
    g.lineStyle(2,gold).beginLinearGradientFill(0,-37,0,35,[
      {offset:0,color:0xd94d2b},{offset:.55,color:0xa92a21},{offset:1,color:0x741923}
    ]).drawRoundRect(-83,-37,166,71,16).endFill();
    g.lineStyle(1,0xf59e4a).drawRoundRect(-79,-33,158,63,12);
    g.lineStyle(1.5,gold).moveTo(3,16).lineTo(26,16).moveTo(42,16).lineTo(65,16);
    g.beginFill(gold).moveTo(29,16).lineTo(34,12).lineTo(39,16).lineTo(34,20).lineTo(29,16).endFill();
  });
  // The drum is lit from behind while it can be struck.
  const call=lampLight(game,foot(game),firePad.x,firePad.y,132,82,.85,0xffb23c);
  call.visible=false;
  foot(game).addChild(panel);
  panel.x=firePad.x;panel.y=firePad.y;panel.visible=false;
  const skin=game.sprite(g=>{
    g.lineStyle(2,rim).beginFill(0x702327).drawCircle(0,2,32).endFill();
    g.lineStyle(1.6,gold).beginFill(0xbb3820).drawCircle(0,0,32).endFill();
    g.lineStyle(0).beginFill(cream);
    for(let i=0;i<16;i++){
      const a=i*Math.PI/8;
      g.drawCircle(28.5*Math.cos(a),28.5*Math.sin(a),1.5);
    }
    g.endFill().lineStyle(1.4,rim).beginFill(0xffda86).drawCircle(0,0,25).endFill();
    g.lineStyle(1,0xb46b32).drawCircle(0,0,22);
    // Eight folded petals and a pair of tipped drumsticks, cut from the same print.
    for(let i=0;i<8;i++){
      const u=Math.cos(i*Math.PI/4),v=Math.sin(i*Math.PI/4);
      g.lineStyle(0).beginFill(0xad3021).moveTo(4*u,4*v).lineTo(11*u-3*v,11*v+3*u)
        .lineTo(19*u,19*v).lineTo(11*u+3*v,11*v-3*u).lineTo(4*u,4*v).endFill();
    }
    for(const side of [-1,1]){
      g.lineStyle(5,rim).moveTo(side*25,26).lineTo(side*6,0);
      g.lineStyle(2.6,cream).moveTo(side*25,26).lineTo(side*6,0);
      g.lineStyle(1.4,rim).beginFill(cream).drawCircle(side*6,0,4.3).endFill();
    }
  },panel);
  skin.x=-43;skin.y=-2;
  const caption=label(game,action,34,-7,en?21:25,cream,true,panel);
  const pad=game.sprite(g=>g.beginFill(0,.001).drawRect(-84,-38,168,76).endFill(),panel);
  pad.hitArea={x:-firePad.width/2,y:-firePad.height/2,width:firePad.width,height:firePad.height};
  pad.visible=false;
  game.onTap(pad,onBeat,{name:action});

  const thread=game.sprite(undefined,game.world);
  const faces:Point[]=[];
  let cue:Cue='idle',message='',recoil=0;
  function trace(p:Projectile) {
    const row=p.drumRow??frontRank(state.enemies);
    const y=rules.rowY+rules.rowPitch*row;
    const g=thread.graphics;
    const locked=p.drumRow!==undefined;
    if(locked) {
      // Freeze the last four actual rail contacts at the beat. After a resume
      // there is no history to invent, so bend directly from the saved shell.
      const start=faces[0]??p;
      const elbow=faces.at(-1)??p;
      const end=content.arena.corridor.direction>0?game.width-16:16;
      for(const [width,color] of [[5,0x421d1c],[2.6,gold],[1,cream]]) {
        g.lineStyle(width,color).moveTo(start.x,start.y);
        for(let i=1;i<faces.length;i++) g.lineTo(faces[i].x,faces[i].y);
        g.lineTo(elbow.x,y).lineTo(end,y);
      }
      g.lineStyle(1.5,rim).beginFill(cream).drawCircle(elbow.x,elbow.y,4).endFill();
    }
    for(const e of state.enemies) {
      if(e.row!==row) continue;
      const {x}=enemyPoint(e);
      g.lineStyle(1.6,locked?cream:gold).beginFill(locked?gold:rim)
        .moveTo(x-6,y+23).lineTo(x,y+19).lineTo(x+6,y+23)
        .lineTo(x,y+27).lineTo(x-6,y+23).endFill();
    }
  }
  return {
    action,
    cue:()=>cue,
    message:()=>message,
    contact(p:Projectile,face?:Point) {
      if(!face || !p.guided || p.drumRow!==undefined) return;
      if(faces.length===4) faces.shift();
      faces.push(face);
    },
    update(real:number) {
      const p=drumShell();
      const next:Cue=!p?'idle':p.drumRow!==undefined?'locked':drumWindow(p)?'open':'listen';
      if(next!==cue) {
        panel.visible=next==='open'||next==='locked';
        call.visible=next==='open';
        pad.visible=next==='open';
        thread.graphics.clear();
        if(!p) faces.length=0;
        if(p && panel.visible) trace(p);
        const locked=next==='locked';
        caption.text=locked?(en?copy.setEn:copy.setZh):action;
        panel.alpha=locked?.86:1;
        recoil=locked && cue==='open' && !game.reducedMotion ? .18 : 0;
        skin.scaleX=skin.scaleY=1;
        if(next==='listen') message=(en?copy.listenEn:copy.listenZh).replace('{n}',String(drumBeat()));
        else if(locked) message=(en?copy.lockedEn:copy.lockedZh).replace('{n}',String(rules.maxBounces));
        else if(next==='open') {
          const single=state.enemies.every(e=>e.row===state.enemies[0].row);
          message=single?(en?copy.practiceEn:copy.practiceZh):(en?copy.chooseEn:copy.chooseZh);
        } else message='';
        cue=next;
      }
      if(call.visible) call.alpha=game.reducedMotion?.8:.72+.28*Math.sin(game.time*9);
      if(recoil>0) {
        recoil=Math.max(0,recoil-real);
        skin.scaleX=skin.scaleY=1-.16*(recoil/.18)**2;
      }
    }
  };
}
