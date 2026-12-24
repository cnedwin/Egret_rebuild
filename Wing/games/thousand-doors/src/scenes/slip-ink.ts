import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { trailInk } from './tube-effects.ts';
import { page } from './screen-fit.ts';
import { lampLight } from './light.ts';
import { label, gold } from './street.ts';
import type { slipPairings } from '../slip-pairings.ts';

type Pair=ReturnType<typeof slipPairings>[number];

/** The chosen slip comes forward into the light of a lamp, in a gilded frame and with a seal. The three touch areas and
 * the digit shortcuts never move. */
export function selection(g:PlayGame,leaves:Sprite[]) {
  // One light for all three, under the paper, so that it never washes over a neighbour.
  const lamp=lampLight(g,page(g),0,300,150,196,1,0xffa838);
  page(g).setChildIndex(lamp,page(g).getChildIndex(leaves[0]));
  const frame=g.sprite(p=>{
    p.lineStyle(3,gold).drawRoundRect(-64,-125,128,251,20);
    for(const sx of [-1,1])for(const sy of [-1,1]) {
      p.lineStyle(1.5,0xfff3c5).moveTo(sx*32,sy*128).lineTo(sx*57,sy*128)
        .lineTo(sx*66,sy*117).lineTo(sx*66,sy*95);
    }
  });
  const flower=g.sprite(p=>{
    p.beginFill(0x691313).drawCircle(0,0,16).endFill();
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6;
      p.beginFill(i%2?0xe0a03c:0xffe5a5).drawCircle(13*Math.cos(a),13*Math.sin(a),3).endFill();
    }
    p.lineStyle(3,0xfff2bf).moveTo(-6,0).lineTo(-1,5).lineTo(7,-5);
  },frame);
  flower.x=47;flower.y=-109;frame.touchEnabled=flower.touchEnabled=false;
  return (index:number)=>{
    const chosen=leaves[index];
    lamp.visible=frame.visible=!!chosen;
    if(chosen) {chosen.addChild(frame);lamp.x=chosen.x;}
    for(const leaf of leaves) {
      const size=leaf===chosen?1.05:1;
      if(g.reducedMotion) leaf.scaleX=leaf.scaleY=size;
      else g.tween(leaf).to({scaleX:size,scaleY:size},.16,'backOut');
    }
    if(chosen&&!g.reducedMotion){
      flower.scaleX=flower.scaleY=.4;
      g.tween(flower).to({scaleX:1,scaleY:1},.18,'backOut');
    }
  };
}

export function prediction(w:WingContext,entry:Pair) {
  const en=w.language==='en';
  if(entry.owned)return en?'Already crafted':'已合成';
  if(entry.blocked)return en?'Rack full':'竹筒已满';
  if(entry.ready)return (en?'Ready · ':'可合 · ')+entry.result[w.language];
  return en?entry.steps+' more '+(entry.steps===1?'rank':'ranks'):'还差 '+entry.steps+' 级';
}

/** Show which recipe the slip advances before asking the player to spend the reward. */
export function pairLabel(g:PlayGame,w:WingContext,entry:Pair,x:number,width:number){
  const color=entry.ready?0x9bffda:entry.owned?0xebc79a:trailInk[entry.result.id]??gold;
  const text=label(g,prediction(w,entry),x,610,18,color,true);
  text.scaleX=Math.min(1,width/Math.max(1,text.width));
  return text;
}
