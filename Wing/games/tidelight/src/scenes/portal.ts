import { mountArt } from './art-slots.ts';
import { optic } from '../content.ts';
import type {PlayGame,Sprite} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';
import type {Segment,Trace} from '../rules.ts';
import {lightColor,stroke} from './beam.ts';
import {createLamp} from './light.ts';
import {broad} from './pen.ts';

type Point={x:number;y:number};
type Words={pair:string;otherEnd:string;portalDark:string;input:string;output:string};
const dx=[0,1,0,-1],dy=[-1,0,1,0],arrows=['↑','→','↓','←'];

export function createPortalPair(game:PlayGame,wing:WingContext,actors:Sprite,pair:[number,number],
    index:number,size:number,pitch:number,center:(cell:number)=>Point,words:Words,colorName:(mask:number)=>string) {
  const numeral=index===0 ? 'I' : 'II';
  const metal=index===0 ? 0xffdc91 : 0xb5e6e1;
  const ends=pair.map(cell=>{
    const p=center(cell);
    mountArt(game,wing,optic(wing,'portal').slot,{...p,width:pitch*.84,height:pitch*.84,layer:actors,id:'gate-'+cell,role:'portal',fallbackDraw(){}});
    // The engraved badge and its numeral keep pairs distinguishable in dim light.
    const y=p.y+pitch*.32, x=p.x+pitch*.12, w=Math.max(38,pitch*.52),h=Math.max(20,pitch*.24);
    game.sprite(g=>{
      g.beginFill(metal).drawRoundRect(x-w/2-.4,y-h/2-.4,w+.8,h+.8,4.8).endFill();
      broad(g).beginFill(0x0b222c).drawRoundRect(x-w/2+.5,y-h/2+.5,w-1,h-1,3).endFill();
    },actors);
    const emblem={x:x-w*.20,y,width:h*.96,height:h*.96,layer:actors,role:'portal-mark',fallbackDraw(){}};
    mountArt(game,wing,optic(wing,'portal').shellSlots![index],emblem);
    game.text(numeral,{x:x+w*.20,y,size:Math.max(wing.ui.tokens.font.caption,h*.86),bold:true,color:metal,align:'center',baseline:'middle',fontFamily:'Georgia',layer:actors});
    return {cell,p};
  });
  const shine=createLamp(game,actors,false), sheen=game.sprite(undefined,actors), focus=game.sprite(undefined,actors);
  sheen.graphics.smoothing=0; focus.graphics.smoothing=0;
  let jumps:Segment[]=[];
  let selectedUntil=0;

  function setTrace(trace:Trace) {
    jumps=trace.segments.filter(s=>s.kind==='portal' && s.portalIndex===index);
    selectedUntil=0;
  }

  function reading(cell:number) {
    const other=pair[0]===cell ? pair[1] : pair[0];
    const coord=wing.text('hintCoord',{row:Math.floor(other/size)+1,col:other%size+1});
    const colors=[...new Set(jumps.map(edge=>(edge.from===cell ? words.input : words.output)+' '+colorName(edge.color)+' '+arrows[edge.dir]))];
    return words.pair+' '+numeral+' · '+words.otherEnd+' '+coord+' · '+(colors.length ? colors.join(' / ') : words.portalDark);
  }

  function update(dt:number,forward:number,back:number,reveal:number) {
    selectedUntil=Math.max(0,selectedUntil-dt);
    const g=sheen.graphics.clear(), f=focus.graphics.clear();
    if(reveal>=1) return;
    if(selectedUntil>0) for(const {p} of ends) {
      const r=pitch*.43;
      const opacity=game.reducedMotion ? .85 : .78+.18*Math.sin(selectedUntil*4.8);
      for(const sx of [-1,1]) for(const sy of [-1,1]) {
        const tip={x:p.x+sx*r,y:p.y+sy*r};
        stroke(f,{x:tip.x-sx*7,y:tip.y},tip,1.8,metal,opacity);
        stroke(f,tip,{x:tip.x,y:tip.y-sy*7},1.8,metal,opacity);
      }
    }
    shine.draw(light=>{for(const jump of jumps) {
      const returning=back>=0;
      if(returning && jump.returnDepth===undefined) continue;
      const mask=returning ? jump.returnColor ?? jump.color : jump.color;
      const color=lightColor(mask),dir=returning ? (jump.dir+2)%4 : jump.dir;
      const start=returning ? jump.to : jump.from;
      const phase=returning ? back-jump.returnDepth! : ((forward-jump.sourceDepth)%2.55+2.55)%2.55;
      for(const {cell,p} of ends) {
        const entry=cell===start;
        const sign=entry ? -1 : 1;
        const tip={x:p.x+dx[dir]*pitch*.27*sign,y:p.y+dy[dir]*pitch*.27*sign};
        stroke(g,p,tip,1.75,color,returning ? .15 : .79);
        if(game.reducedMotion && !returning) continue;
        if(phase<0 || phase>1 || entry!==(phase<.5)) continue;
        const t=entry ? phase*2 : (phase-.5)*2;
        const extent=entry ? 1-t : t;
        const r=game.reducedMotion ? pitch*.21 : pitch*(.09+extent*.25);
        const alpha=game.reducedMotion ? .52 : (entry ? 1-t*.40 : .60+t*.40);
        light.glow(p.x,p.y,r*1.3,color,.7*alpha);
        g.lineStyle(1.8,color,alpha).drawCircle(p.x,p.y,r).endFill();
        g.lineStyle(0).beginFill(game.mix(color,0xfff4d7,.50),alpha).drawCircle(p.x,p.y,2.5).endFill();
      }
    }});
  }
  return {pair,reading,setTrace,update,highlight(on:boolean){selectedUntil=on ? 2.8 : 0;}};
}
