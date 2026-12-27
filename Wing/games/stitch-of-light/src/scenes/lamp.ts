import { stageTexture } from './curtain-art.ts';
import { Bitmap, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { rows } from '../content.ts';
import { bossOf, type Level } from '../data.ts';
import { state } from '../state.ts';
import { lampMotion } from '../lamp-motion.ts';
import { acrossScreen } from './screen-fit.ts';

interface ShadowFrame {id:string;x:number;y:number;width:number;height:number}
interface Foot {x:number;y:number;facing?:number;visible?:boolean;rotation?:number;scaleX?:number}

/** `view` is the window onto the stage that holds `world`: the lamp and the dusk hang behind it. */
export async function hangLamp(game:PlayGame,w:WingContext,world:Sprite,view:Sprite,level:Level,glow:Sprite) {
  if(!level.arena) return undefined;
  const spec=bossOf(level.arena.bossId);
  const frames=new Map(rows<ShadowFrame>(w,'shadowParts').map(r=>[r.id,r]));
  const lease=await stageTexture(game,w,w.asset('shadow-atlas'));
  const layer=game.sprite(undefined,world);
  const entries:{node:Sprite;sample:()=>Foot}[]=[];
  function release(node:Sprite|undefined) {
    if(!node)return;
    const index=entries.findIndex(p=>p.node===node);
    if(index>=0)entries.splice(index,1);
    game.remove(node);
  }
  function cast(id:string,width:number,height:number,sample:()=>Foot,rods=false) {
    const frame=frames.get(id);
    if(!frame) return;
    const node=game.sprite(undefined,layer),art=new Bitmap(lease);
    art.sourceRect={x:frame.x,y:frame.y,width:frame.width,height:frame.height};
    art.scaleX=width/frame.width;art.scaleY=height/frame.height;
    art.x=-width/2;art.y=-height;
    node.addChild(art);
    if(rods) game.sprite(g=>g.lineStyle(1.5,0x281f27).moveTo(0,-height*.5).lineTo(-width*.42,4)
      .moveTo(width*.27,-height*.53).lineTo(width*.6,6),node);
    entries.push({node,sample});
    return node;
  }
  // Exposed tile ledges are long cut pieces. Recessed tiles share their upper edge's projection.
  for(const [r,line] of level.map.entries()){
    for(let c=0;c<line.length;){
      if(line[c]==='.' || (line[c]==='#' && level.map[r-1]?.[c]==='#')){c++;continue;}
      const first=c++,kind=line[first];
      while(c<line.length && line[c]===kind && !(kind==='#' && level.map[r-1]?.[c]==='#'))c++;
      const length=(c-first)*level.tileSize;
      const node=game.sprite(g=>g.beginFill(0x31242a).moveTo(0,0).lineTo(0,-10).lineTo(length-5,-10)
        .lineTo(length,-6).lineTo(length,0).endFill(),layer);
      entries.push({node,sample:()=>({x:first*level.tileSize,y:r*level.tileSize})});
    }
  }
  const veil=acrossScreen(game,game.world,({graphics},x,y,width,height)=>{
    graphics.beginFill(0x382331).drawRect(x,y,width,height).endFill();
  });
  game.world.setChildIndex(veil,game.world.getChildIndex(view));
  const hanger=game.sprite(undefined,game.world);
  game.world.setChildIndex(hanger,game.world.getChildIndex(view));
  hanger.x=672;hanger.y=-8;
  game.sprite(g=>g.lineStyle(2,0x593623).moveTo(0,0).lineTo(0,75),hanger);
  const pan=w.slot2d('oil-lamp',{x:0,y:111,width:76,height:102,layer:hanger,role:'lamp',fallbackDraw(){}});
  const reflection=game.sprite(g=>g.lineStyle(1.7,0xffe795,.86).moveTo(-10,0).lineTo(10,0),hanger);
  reflection.y=114;
  let current=lampMotion(-1,spec,false);
  function update(viewX:number,viewWidth:number) {
    const b=state.boss;
    const age=b && b.flipTick>=0 ? state.elapsed-b.flipTick/60 : -1;
    const light=lampMotion(age,spec,game.reducedMotion);current=light;
    hanger.rotation=light.angle;
    pan.rotation=game.reducedMotion?0:-light.angle*.27;
    reflection.rotation=game.reducedMotion?0:-light.angle*.7;
    veil.alpha=.035+Math.abs(light.tilt/spec.lamp.tilt)*.19;
    glow.x=490-light.angle*6.4;
    glow.y=244+Math.abs(light.angle)*1.3;
    for(const {node,sample} of entries) {
      const p=sample();
      node.visible=p.visible!==false;
      if(!node.visible) continue;
      // Keep long tile shadows even when their left endpoint lies beyond the camera.
      if(node.numChildren && (p.x<viewX-220 || p.x>viewX+viewWidth+220)){node.visible=false;continue;}
      node.x=p.x;node.y=p.y;
      node.scaleX=(p.facing??1)*(p.scaleX??1);
      node.scaleY=.80*light.stretch;
      node.skewX=-13+light.tilt;
      node.rotation=p.rotation??0;
      node.alpha=.36+.24*Math.min(1,Math.abs(light.tilt/spec.lamp.tilt));
    }
  }
  return {cast,release,update,get pose(){return current;}};
}
