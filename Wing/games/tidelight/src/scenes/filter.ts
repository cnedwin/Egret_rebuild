import { mountArt } from './art-slots.ts';
import { optic } from '../content.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { Segment, Trace } from '../rules.ts';
import { lightColor, stroke } from './beam.ts';
import { broad } from './pen.ts';

const dx=[0,1,0,-1],dy=[-1,0,1,0];
type Point={x:number;y:number};

export function filterReading(mask:number,cell:number,trace:Trace,
    words:{pass:string;input:string;output:string},color:(mask:number)=>string):string {
  return words.pass+' '+color(mask)+' · '+words.input+' '+color(trace.filterInput[cell] ?? 0)+
    ' → '+words.output+' '+color(trace.filterOutput[cell] ?? 0);
}

/** The copper frame is replaceable artwork. Its glass and spectral highlights
 * sit on separate layers so the actual rays remain visible inside the pane. */
export function createFilterView(game:PlayGame,wing:WingContext,actors:Sprite,underLight:Sprite,
    cell:number,mask:number,p:Point,pitch:number) {
  const tint=lightColor(mask);
  const r=pitch*.235, bevel=r*.20;
  const glass=game.sprite(g=>{
    broad(g).lineStyle(1,tint,.71).beginFill(tint,.36)
      .moveTo(-r+bevel,-r).lineTo(r-bevel,-r).lineTo(r,-r+bevel)
      .lineTo(r,r-bevel).lineTo(r-bevel,r).lineTo(-r+bevel,r).lineTo(-r,r-bevel)
      .lineTo(-r,-r+bevel).lineTo(-r+bevel,-r).endFill();
    stroke(g,{x:-r+3,y:-r*.15},{x:-r*.13,y:-r+3},1.25,0xf5f1e3,.44);
  },underLight);
  glass.x=p.x;glass.y=p.y;
  mountArt(game,wing,optic(wing,'filter').slot,{...p,width:pitch*.81,height:pitch*.81,layer:actors,role:'filter',id:'filter-'+cell,fallbackDraw(){}});
  const coating=game.sprite(undefined,actors);
  coating.x=p.x;coating.y=p.y;
  const shimmer=game.sprite(undefined,actors);
  shimmer.x=p.x;shimmer.y=p.y;
  let stopped:Segment[]=[];
  let elapsed=0;

  function setTrace(trace:Trace) {
    const incoming=trace.segments.filter(s=>s.to===cell);
    stopped=incoming.filter(s=>(s.color & ~mask)!==0);
    const g=coating.graphics.clear();
    for(const edge of incoming) {
      const ux=dx[edge.dir],uy=dy[edge.dir];
      const offset=incoming.some(other=>other.dir===(edge.dir+2)%4) ? 2.4 : 0;
      const at=(forward:number,side=0)=>({x:ux*forward-uy*(side+offset),y:uy*forward+ux*(side+offset)});
      const transmitted=edge.color & mask;
      // Headings are inspected separately. The color union displayed in the
      // text readout must never paint a red horizontal ray blue at a crossing.
      stroke(g,at(-r),at(0),3,lightColor(edge.color),.91);
      if(transmitted) stroke(g,at(0),at(r),3,lightColor(transmitted),.96);
      if(edge.color!==transmitted) {
        stroke(g,at(-1,-3.3),at(-1,3.3),1.1,lightColor(edge.color & ~mask),.82);
      }
    }
  }

  function update(dt:number,period:number,returning:boolean) {
    elapsed+=dt/Math.max(.12,period);
    coating.alpha=returning ? .15 : 1;
    const g=shimmer.graphics.clear();
    if(returning || game.reducedMotion) return;
    for(const edge of stopped) {
      const phase=((elapsed-edge.sourceDepth-1)%2.55+2.55)%2.55;
      if(phase>.48) continue;
      const t=phase/.48,ux=dx[edge.dir],uy=dy[edge.dir];
      const loss=lightColor(edge.color & ~mask);
      for(const side of [-1,1]) {
        const x=-ux*(2+t*4)-uy*side*(2+t*5);
        const y=-uy*(2+t*4)+ux*side*(2+t*5);
        stroke(g,{x,y},{x:x-ux*2-uy*side*2,y:y-uy*2+ux*side*2},1.2,loss,.82*(1-t));
      }
    }
  }
  return {cell,mask,setTrace,update};
}
