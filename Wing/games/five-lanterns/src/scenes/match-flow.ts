import type { PlayGame, Sprite } from '@egret/2d';
import { elementRules } from '../data.ts';
import { cellPoint, energyWell, type BoardLayout } from './board-view.ts';

type Point = {x:number; y:number};

/** One layer per wave, one stroke per shared edge. A cross scores its centre only once. */
export function burstPlan(cells:readonly number[], board:readonly number[]) {
  const hits = [...new Set(cells)].sort((a,b)=>a-b);
  const lines:[number,number][]=[];
  const covered=new Set(hits);
  for(const a of hits){
    for(const b of [a+1,a+8]){
      if(b===a+1 && b%8===0)continue;
      if(covered.has(b) && board[a]===board[b]) lines.push([a,b]);
    }
  }
  return {hits,lines};
}

export class MatchFlow {
  private pulses: {layer:Sprite; step:(dt:number)=>boolean}[]=[];
  constructor(private g:PlayGame, private layout:BoardLayout) {}
  step(dt:number){
    for(let j=this.pulses.length-1;j>=0;j--){
      const p=this.pulses[j];
      if(p.layer.isDisposed || this.g.reducedMotion || !p.step(dt)){
        if(!p.layer.isDisposed)this.g.remove(p.layer);
        this.pulses.splice(j,1);
      }
    }
  }
  ignite(cells:number[],board:number[],wave:number,enemy:boolean,english:boolean) {
    if(this.g.reducedMotion)return;
    const {hits,lines}=burstPlan(cells,board);
    if(!hits.length)return;
    const layer=this.g.sprite(undefined,this.g.ui);
    const strength=Math.min(3,wave+(hits.length>=4?1:0));
    const positions=new Map<number,Point>();
    const beads=hits.map((cell,j)=>{
      const index=board[cell],pos=cellPoint(cell,this.layout);
      positions.set(cell,pos);
      return {...pos,index,delay:Math.min(.048,j*.014),dest:energyWell(index,enemy),
        color:elementRules[index].color};
    });
    const centre=beads[Math.floor(beads.length/2)];
    const heading=wave>0?(english?'CHAIN × ':'连消 × ')+(wave+1):hits.length>3?
      (english?hits.length+' BEADS':hits.length+' 珠齐破'):'';
    let seal:Sprite|undefined;
    if(heading){
      seal=this.g.sprite(p=>p.beginFill(0x240e08,.94).drawRoundRect(-69,-19,138,38,19).endFill()
        .lineStyle(1.6,0xffca6b).drawRoundRect(-67,-17,134,34,17),layer);
      this.g.text(heading,{x:0,y:0,layer:seal,align:'center',baseline:'middle',color:0xffe197,bold:true,size:22});
      seal.x=Math.min(365,Math.max(85,centre.x));
    }
    let clock=0;
    const step=(dt:number)=>{
      clock+=dt;
      if(clock>.43)return false;
      const pen=layer.graphics;
      pen.clear();
      if(clock<.146){
        const z=clock/.146;
        for(const [a,b] of lines){
          const from=positions.get(a)!,to=positions.get(b)!;
          pen.lineStyle(19*(1-z)+1,elementRules[board[a]].color,.58*(1-z)).moveTo(from.x,from.y).lineTo(to.x,to.y)
            .lineStyle(5*(1-z)+1,0xfff8cb,1-z).moveTo(from.x,from.y).lineTo(to.x,to.y);
        }
      }
      for(const [j,b] of beads.entries()){
        const s=clock-b.delay;
        if(s<0)continue;
        if(s<.215){
          const u=s/.215,fade=1-u,ring=9+(1-fade*fade)*(24+strength*4);
          pen.lineStyle(2.8*fade+.2,b.color,fade).drawCircle(b.x,b.y,ring);
          if(u<.45)pen.lineStyle(0).beginFill(0xfff6c6,.68*(1-u/.45)).drawCircle(b.x,b.y,21*(1-u/.45)).endFill();
          // Cap total debris even if a custom board clears all 64 beads.
          if(j<14)for(let k=0;k<6+strength;k++){
            const a=j*1.57+k*2.39996,r=ring*(k%2?1.37:.95);
            const x=Math.cos(a),y=Math.sin(a);
            pen.lineStyle(2.6*fade+.2,k%2?0xfff4bc:b.color,fade)
              .moveTo(b.x+x*r,b.y+y*r).lineTo(b.x+x*(r+12*fade),b.y+y*(r+12*fade));
          }
        }
        if(j>=14 || s<.062 || s>.343)continue;
        const t=Math.min(1,(s-.062)/.221);
        const pos=(f:number)=>({
          x:b.x+(b.dest.x-7-b.x)*f+Math.sin(Math.PI*f)*(j%2?29:-29),
          y:b.y+(b.dest.y-b.y)*f-46*(1-f)*f
        });
        const pt=pos(t*t);
        if(t<1){
          for(let k=1;k<=5;k++){
            const a=pos(Math.max(0,t-.029*k)**2),end=pos(Math.max(0,t-.029*(k-1))**2);
            pen.lineStyle(6-k,b.color,.95-k*.15).moveTo(a.x,a.y).lineTo(end.x,end.y);
          }
          pen.lineStyle(0).beginFill(b.color,.59).drawCircle(pt.x,pt.y,7).endFill()
            .beginFill(0xfffbdd).drawCircle(pt.x,pt.y,3.6).endFill();
        }else{
          const f=(s-.283)/.06;
          pen.lineStyle(2,b.color,Math.max(0,1-f)).drawCircle(pt.x,pt.y,8+12*f);
        }
      }
      if(seal){
        seal.y=Math.max(256,centre.y-35)-clock*51;
        seal.alpha=Math.min(1,Math.max(0,(.43-clock)*8));
        seal.scaleX=seal.scaleY=1+.16*Math.sin(Math.min(1,clock*7)*Math.PI);
      }
      return true;
    };
    step(0);
    this.pulses.push({layer,step});
  }
}
