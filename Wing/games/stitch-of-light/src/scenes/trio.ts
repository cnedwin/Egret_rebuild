import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { rows } from '../content.ts';
import { content, heroOf, ultimateOf, type Point } from '../data.ts';
import { trioMotion } from '../ultimate.ts';
import { state } from '../state.ts';
import { W } from '../stage.ts';
import { titleFace, edgeOf } from './chrome.ts';
import { acrossScreen, onScreen } from './screen-fit.ts';
import { makePuppet } from './puppets.ts';
import type { StageWorld } from './stage-world.ts';

const clamp=(v:number)=>Math.max(0,Math.min(1,v));
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;

/** The three entrance tracks live in screen space so the actors always start behind a wing.
 * The crossing and the ink impression stay registered to the actual world-space damage box. */
export function trioScene(game:PlayGame,w:WingContext,stage:StageWorld) {
  const root=game.sprite(undefined,game.world);
  root.visible=false;
  const veil=acrossScreen(game,root,({graphics},x,y,width,height)=>{
    graphics.beginFill(0x321924,.48).drawRect(x,y,width,height).endFill();
  });
  const lead=heroOf(state.heroId);
  const spec=ultimateOf(lead.ultimateId);
  const weave=spec.weave;
  const ribbon=game.sprite(undefined,root);
  const opts={width:weave.size[0],height:weave.size[1],layer:ribbon,role:'trio-trail',fallbackDraw(){}};
  const ink=w.slot2d('trail-' + spec.trail.slice(6),opts);
  // Narrow filters on the paper ornament only, with a strong edge at reduced motion.
  ink.renderEffect={outline:{color:0x762b25,width:1.8}};
  ribbon.renderEffect={glow:{color:0xffdd73,blur:6,strength:1.4}};
  const cast=[...content.heroes.filter(h=>h.id!==lead.id).slice(0,2),lead].map(h=>makePuppet(game,w,root,h.slot));
  const plaque=game.sprite(g=>g.beginFill(0x392127,.93)
    .moveTo(-240,-31).lineTo(240,-31).lineTo(248,0).lineTo(240,31).lineTo(-240,31)
    .lineTo(-248,0).lineTo(-240,-31).endFill()
    .lineStyle(1,0xe0b36a,.88).moveTo(-120,-24).lineTo(120,-24),root);
  plaque.x=W/2;
  onScreen(()=>{plaque.y=game.screen.y+132;});
  const voice=rows<{id:string;zh:string;en:string}>(w,'voices').find(v=>v.id==='voice-'+lead.id+'-trio');
  game.text(w.language==='zh'?spec.nameZh:spec.nameEn,{x:0,y:-12,size:26,bold:true,baseline:'middle',align:'center',color:0xffdd8f,...edgeOf(0xffdd8f,26),
    fontFamily:titleFace(w.language==='zh'?spec.nameZh:spec.nameEn),layer:plaque});
  if(voice) game.text(w.language==='zh'?voice.zh:voice.en,{x:0,y:15,size:21,align:'center',baseline:'middle',color:0xffe8cc,
    ...edgeOf(0xffe8cc,21),layer:plaque});
  let beat=-1;
  return (dt:number)=>{
    const u=state.ultimate;
    root.visible=!!u;
    if(!u){beat=-1;return;}
    const age=u.age, dir=u.facing;
    const foot=stage.at(u.x,u.y), {screen}=game;
    const center=stage.at(u.x+dir*(spec.front-spec.back)*.38,u.y);
    const enter=clamp(age/spec.entryEnd);
    const sweep=clamp((age-spec.entryEnd)/(spec.guardEnd-spec.entryEnd));
    const release=clamp((age-spec.guardEnd)/(spec.duration-spec.guardEnd));
    const opacity=1-release*release;
    veil.alpha=(game.reducedMotion ? 0.52 : 0.93)*Math.min(1,enter*2)*opacity;
    plaque.alpha=opacity;
    ribbon.x=center.x;ribbon.y=center.y-spec.height*.53;
    ribbon.rotation=dir*weave.tilt;
    const reveal=clamp((age-spec.entryEnd+.05)/.34);
    const motion=trioMotion(game.reducedMotion);
    ribbon.scaleX=dir*(motion.travel ? .2+.8*reveal : 1);
    ribbon.scaleY=motion.travel ? .69+.31*reveal : 1;
    ribbon.alpha=reveal*opacity;
    const changed=beat!==u.nextHit;
    beat=u.nextHit;
    cast.forEach((actor,i)=>{
      const path=weave.passes[i];
      const mark=(j:number):Point=>({x:center.x+path[j][0]*dir,y:center.y+path[j][1]});
      const origin=spec.entries[i]==='left'?{x:screen.x-100,y:screen.y+screen.height*.56}
        :spec.entries[i]==='right'?{x:screen.x+screen.width+100,y:screen.y+screen.height*.61}:{x:center.x,y:screen.y-50};
      let start=origin,end=mark(0),t=enter,lift=36;
      if(age>=spec.guardEnd){
        start=mark(2);end=i===2?foot:{x:start.x+(i===0?-78:78)*dir,y:start.y-30};
        t=release;lift=16;
      }else if(age>=spec.entryEnd){
        const half=sweep<.5?0:1;
        start=mark(half);end=mark(half+1);t=sweep*2-half;lift=half===0?22:9;
      }
      if(!motion.travel) {
        // Place all three shadow prints at stable anchors; successive beats change
        // their joint pose and the cut trail, without jumping between screen edges.
        start=end=mark(1);t=1;lift=0;
      }
      const eased=clamp(t)*(2-clamp(t));
      const x=mix(start.x,end.x,eased),y=mix(start.y,end.y,eased)-Math.sin(t*Math.PI)*lift;
      const facing=i===1?-dir:dir;
      actor.pose({x,y,facing,speed:0,air:true,attack:'heavy',attackTime:.06+.32*sweep},age,dt);
      actor.root.scaleX=actor.root.scaleY=(i===2?1.42:1.22)*(1-.12*release);
      actor.root.rotation=!motion.travel?0:(1-sweep)*(i===0?12:i===1?-12:6)*dir;
      actor.root.alpha=i===2?1-.65*release:opacity;
      if(stage.light){actor.shadow.skewX=stage.light.pose.tilt;actor.shadow.scaleY=stage.light.pose.stretch;}
      if(changed) actor.act(beat===0?'jump':'attack');
    });
  };
}
