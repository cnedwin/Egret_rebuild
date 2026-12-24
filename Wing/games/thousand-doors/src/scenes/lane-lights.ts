import type {Graphics,PlayGame} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';
import {content} from '../data.ts';
import {state} from '../state.ts';
import {sound} from '../audio.ts';
import {wickFrame,wickBeat} from '../signature-timing.ts';
import {mountPrint} from './prints.ts';
import {glowing} from './street.ts';

/** A wick and the light around it. The light is one gradient that is added to the street: it warms the paper of the
 * lantern and the wall behind it, and its edge cannot be seen. */
function wick(g:Graphics,hue:number,reach:number,strength:number,flame:boolean) {
  glowing(g,hue,strength,reach);
  if(!flame) return;
  g.beginFill(0xfff2b8).moveTo(0,-12).cubicCurveTo(1,-4,8,-1,6,5).cubicCurveTo(4,11,-8,10,-6,2)
    .cubicCurveTo(-5,-2,-1,-5,0,-12).endFill().lineStyle(1.6,0xffe6a1,.8);
  for(let i=0;i<8;i++) {
    const a=(i+.5)*Math.PI/4,x=Math.cos(a),y=Math.sin(a);
    g.moveTo(x*16,y*16).lineTo(x*26,y*26);
  }
  g.lineStyle();
}

/** All twelve wicks read one shot event. The hanging prints are scenery;
 * the two larger prints use the lantern bodies already mounted in the lane. */
export function makeLaneLights(game:PlayGame,w:WingContext) {
  const glows=game.sprite();
  const points=content.arena.lights.map((p,i)=>{
    const collider=content.arena.obstacles.find(o=>o.kind==='lantern' && o.x===p.x && o.y===p.y);
    if(!collider) {
      const lamp=mountPrint(game,w,'prop-lantern',{...p,width:16,height:24,role:'eave-lamp',
        id:'eave-lamp-'+i});
      lamp.alpha=.72;
    }
    const glow=game.sprite(undefined,glows);
    glow.x=p.x;glow.y=p.y;glow.blendMode='add';
    const core=mountPrint(game,w,'lantern-core',{x:p.x,y:p.y,width:collider?12:7,height:collider?16:10,
      layer:glows,id:'printed-wick-'+i,role:'wick'});
    core.alpha=.3;
    w.tag(glow,{id:'temple-wick-'+i,role:'lamp-light'});
    return {glow,core,reach:collider?44:30,phase:i*2.4};
  });
  // Overlay every wick after the illustrations, including newly mounted prints.
  game.world.addChild(glows);
  let last='',time=0;
  const beat=wickBeat(state.shot?.ignitionId);
  function update(real=0) {
    beat.step(real);time+=real;
    const ignition=beat.current(state.shot?.ignitionId);
    const frame=wickFrame(!!ignition,state.lanternLit,beat.remaining(),game.reducedMotion);
    const full=!!ignition,warm=state.lanternLit || full;
    for(const {glow,phase} of points) {
      glow.scaleX=glow.scaleY=frame.scale;
      // Each flame has a breath of its own; with less motion asked for, all stand still.
      glow.alpha=game.reducedMotion?.9:.86+.14*Math.sin(time*3.1+phase);
    }
    const mode=ignition?(game.reducedMotion?'calm-':'lit-')+ignition:state.lanternLit?'warm':'dim';
    if(mode===last) return;
    last=mode;
    const hue=full?(content.evolvedTubes[ignition!]?.lampColor??0xffbb56):0xff9d42;
    for(const {glow,core,reach} of points) {
      core.alpha=frame.alpha;
      glow.graphics.clear();
      wick(glow.graphics,hue,reach*(full?1.9:warm?1.5:1),full?.95:warm?.8:.4,full && !game.reducedMotion);
    }
  }
  return {update,remaining:beat.remaining,launch(){
    if(state.shot?.ignitionId) {
      beat.strike(state.shot.ignitionId);
    }
    update();
    if(state.shot?.ignitionId) {
      for(const pitch of [1,1.25,1.5]) sound(game,'kindle',pitch);
    }
  }};
}
