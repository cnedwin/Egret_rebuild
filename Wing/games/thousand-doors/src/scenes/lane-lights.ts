import {Bitmap,type PlayGame} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';
import {content} from '../data.ts';
import {state} from '../state.ts';
import {sound} from '../audio.ts';
import {wickFrame,wickBeat} from '../signature-timing.ts';

/** All twelve wicks read one shot event. The hanging prints are scenery;
 * the two larger prints use the lantern bodies already mounted in the lane. */
export function makeLaneLights(game:PlayGame,w:WingContext) {
  const glows=game.sprite();
  const points=content.arena.lights.map((p,i)=>{
    const collider=content.arena.obstacles.find(o=>o.kind==='lantern' && o.x===p.x && o.y===p.y);
    if(!collider) {
      const lamp=w.slot2d('prop-lantern',{...p,width:16,height:24,role:'eave-lamp',
        id:'eave-lamp-'+i});
      lamp.alpha=.72;
    }
    const glow=game.sprite(undefined,glows);
    glow.x=p.x;glow.y=p.y;
    const core=w.slot2d('lantern-core',{x:p.x,y:p.y,width:collider?12:7,height:collider?16:10,
      layer:glows,id:'printed-wick-'+i,role:'wick'});
    core.alpha=.3;
    w.tag(glow,{id:'temple-wick-'+i,role:'lamp-light'});
    return {glow,core,radius:collider?32:22};
  });
  // Overlay every wick after the illustrations, including newly mounted prints.
  game.world.addChild(glows);
  let last='';
  const beat=wickBeat(state.shot?.ignitionId);
  let closed=false;
  type Lease=Awaited<ReturnType<PlayGame['browser']['textureFromCanvas']>>;
  const textures=new Map<string,Promise<Lease>>();
  const bitmaps:Bitmap[]=[];
  function bake(hue:number,full:boolean) {
    const sheet=document.createElement('canvas');
    sheet.width=sheet.height=96;
    const ctx=sheet.getContext('2d')!;
    ctx.translate(48,48);
    const color='#'+hue.toString(16).padStart(6,'0');
    const glow=ctx.createRadialGradient(0,0,0,0,0,47);
    glow.addColorStop(0,color+(full?'ed':'a0'));
    glow.addColorStop(.45,color+(full?'87':'39'));
    glow.addColorStop(1,color+'00');
    ctx.fillStyle=glow;ctx.fillRect(-48,-48,96,96);
    ctx.fillStyle='#fff2b8';ctx.beginPath();ctx.moveTo(0,-14);
    ctx.bezierCurveTo(1,-5,9,-1,7,6);ctx.bezierCurveTo(5,13,-9,12,-7,2);
    ctx.closePath();ctx.fill();
    if(full) {
      ctx.strokeStyle='#ffe6a1';ctx.lineWidth=1.8;ctx.beginPath();
      for(let i=0;i<8;i++){
        const a=(i+.5)*Math.PI/4,x=Math.cos(a),y=Math.sin(a);
        ctx.moveTo(x*19,y*19);ctx.lineTo(x*32,y*32);
      }
      ctx.stroke();
    }
    return game.browser.textureFromCanvas(sheet);
  }
  function update(real=0) {
    beat.step(real);
    const ignition=beat.current(state.shot?.ignitionId);
    const frame=wickFrame(!!ignition,state.lanternLit,beat.remaining(),game.reducedMotion);
    for(const {glow} of points) glow.scaleX=glow.scaleY=frame.scale;
    const mode=ignition?(game.reducedMotion?'calm-':'lit-')+ignition:state.lanternLit?'warm':'dim';
    if(mode===last) return;
    last=mode;
    const full=!!ignition,warm=state.lanternLit || full;
    const hue=full?(content.evolvedTubes[ignition!]?.lampColor??0xffbb56):0xffac57;
    for(const b of bitmaps.splice(0)) b.dispose();
    // Immediate same-frame core, including before a texture upload completes.
    for(const {glow,core} of points) {
      core.alpha=frame.alpha;
      const k=full?4:warm?2.6:1.7;
      glow.graphics.clear().lineStyle(0).beginFill(warm?0xffdf86:0x8e6957)
        .moveTo(0,-1.7*k).lineTo(k,0).lineTo(0,1.3*k).lineTo(-k,0).lineTo(0,-1.7*k).endFill();
    }
    if(!warm) return;
    // Twelve vector radial gradients exceed the engine's per-frame mesh budget.
    // Upload a single ink stamp once and reuse its two triangles at each wick.
    const texture=textures.get(mode)??bake(hue,full && !game.reducedMotion);
    textures.set(mode,texture);
    void texture.then(lease=>{
      if(closed || last!==mode) return;
      for(const {glow,radius} of points){
        const picture=new Bitmap(lease);
        picture.anchorOffsetX=picture.anchorOffsetY=48;
        picture.scaleX=picture.scaleY=radius*(full?1.45:.78)/48;
        glow.addChild(picture);bitmaps.push(picture);
      }
    }).catch(()=>{});
  }
  return {update,remaining:beat.remaining,launch(){
    if(state.shot?.ignitionId) {
      beat.strike(state.shot.ignitionId);
    }
    update();
    if(state.shot?.ignitionId) {
      for(const pitch of [1,1.25,1.5]) sound(game,'kindle',pitch);
    }
  },dispose(){
    closed=true;
    for(const b of bitmaps.splice(0)) b.dispose();
    for(const tex of textures.values()) void tex.then(t=>t.release(),()=>{});
  }};
}
