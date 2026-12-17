import type { PlayGame, Sprite } from '@egret/2d';
import { elementRules } from '../data.ts';
import type { Side } from '../state.ts';
import { brush, gateSeal, lampFlower } from './lantern-ink.ts';
import { burstPlan, cellPoint, energyWell, flight, kindle, unit, type BoardLayout, type Point } from './relay.ts';
export { burstPlan } from './relay.ts';

type Mark = (age:number)=>void;
const gold=0xffcf69, ivory=0xfff2c1;
const radians=180/Math.PI;

/** A small static brush with a moving tangent. No new graphics paths during flight. */
function stroke(g:PlayGame,layer:Sprite,color:number,from:Point,to:Point,bowX:number,bowY:number) {
  const tail=g.sprite(p=>brush(p,color),layer);
  return (f:number,size:number)=>{
    const dx=to.x-from.x,dy=to.y-from.y;
    const arc=4*f*(1-f), slope=4-8*f;
    tail.x=from.x+dx*f+arc*bowX;
    tail.y=from.y+dy*f+arc*bowY;
    tail.rotation=radians*Math.atan2(dy+slope*bowY,dx+slope*bowX);
    tail.scaleX=size*(.28+1.13*Math.sin(Math.PI*f));
    tail.scaleY=size;
    tail.alpha=unit(12*f)*unit(12*(1-f));
  };
}

function reveal(g:PlayGame,layer:Sprite,elem:number,at:Point,size:number) {
  if(elem===0 || elem===1){
    const stamp=elem===0?lampFlower(g,layer):gateSeal(g,layer);
    return (u:number)=>{
      stamp.root.x=at.x;
      const open=1-(1-unit(u*1.82))**3;
      stamp.unfold(open);
      stamp.root.alpha=unit(u*9)*unit((1-u)*2.6);
      stamp.root.scaleX=size*(.44+.56*open);
      stamp.root.scaleY=size*(.48+.68*open+.15*Math.sin(Math.PI*u));
      stamp.root.y=at.y+size*(14-9*u*u);
    };
  }
  const color=elementRules[elem].color;
  const halves=[-1,1].map(s=>g.sprite(p=>{
    p.lineStyle(3,color).moveTo(0,-20).lineTo(s*17,0).lineTo(0,20)
      .lineStyle(1.5,ivory).moveTo(0,-15).lineTo(s*12,0).lineTo(0,15);
  },layer));
  return (u:number)=>{
    const d=1-(1-u)**3;
    for(const [j,node] of halves.entries()){
      node.x=at.x+(j*2-1)*size*d*15;
      node.y=at.y; node.scaleX=node.scaleY=size*(.7+d*.45);
      node.alpha=unit(2-2*u);
    }
  };
}

/** Each beat borrows existing game time. No callbacks into rules or the input queue. */
export class MatchFlow {
  private payment?:Sprite;
  get paying() {return !!this.payment;}
  private pulses:{layer:Sprite; age:number; end:number; paint:Mark}[]=[];
  private g:PlayGame;
  private layout:BoardLayout;
  constructor(g:PlayGame, layout:BoardLayout) {this.g=g;this.layout=layout;}
  private beat(end:number,build:(layer:Sprite)=>Mark) {
    if(this.g.reducedMotion)return;
    const layer=this.g.sprite(undefined,this.g.ui);
    layer.touchChildren=layer.touchEnabled=false;
    const paint=build(layer);
    paint(0);
    this.pulses.push({layer,age:0,end,paint});
  }
  step(dt:number){
    for(let j=this.pulses.length-1;j>=0;j--){
      const p=this.pulses[j];
      p.age+=dt;
      if(p.layer.isDisposed || this.g.reducedMotion || p.age>=p.end){
        if(p.layer===this.payment)this.payment=undefined;
        if(!p.layer.isDisposed)this.g.remove(p.layer);
        this.pulses.splice(j,1);
      }else p.paint(p.age);
    }
  }
  ignite(cells:number[],board:number[],wave:number,enemy:boolean,english:boolean,
    gains:ReadonlyMap<number,number>,seeds:number[]) {
    if(this.g.reducedMotion || !cells.length)return cells;
    const {hits,lines,flying}=burstPlan(cells,board,seeds,gains);
    const g=this.g, pos=(i:number)=>cellPoint(i,this.layout);
    this.beat(.43,layer=>{
      // A shared underprint handles large clears. Limit full flowers and flights independently.
      const seam=g.sprite(p=>{
        for(const [a,b] of lines){
          const v=pos(a),w=pos(b);
          p.lineStyle(10,elementRules[board[a]].color,.8).moveTo(v.x,v.y).lineTo(w.x,w.y)
            .lineStyle(2.5,ivory).moveTo(v.x,v.y).lineTo(w.x,w.y);
        }
        for(const i of hits){
          const {x,y}=pos(i);
          p.lineStyle(2,gold).drawCircle(x,y,23);
        }
      },layer);
      const flowers=hits.slice(0,10).map(i=>reveal(g,layer,board[i],pos(i),.88+Math.min(2,wave)*.095));
      const paths=flying.map((i,j)=>{
        const elem=board[i], color=elementRules[elem].color, well=energyWell(elem,enemy);
        const end={x:well.x-7,y:well.y};
        const streak=stroke(g,layer,color,pos(i),end,(j%3-1)*31,-32);
        const catchLight=g.sprite(p=>p.lineStyle(2,ivory).drawCircle(0,0,10)
          .lineStyle(1.2,color).drawCircle(0,0,13),layer);
        catchLight.x=end.x;catchLight.y=end.y;
        return (clock:number)=>{
          const t=flight(clock,j);
          streak(t,1.03);
          const u=unit((clock-.245-Math.min(3,j)*.012)/.085);
          catchLight.alpha=unit(u*10)*(1-u);
          catchLight.scaleX=catchLight.scaleY=.69+.72*u;
        };
      });
      const centre=pos(hits[Math.floor(hits.length/2)]);
      const sealY=centre.y<450?Math.max(...hits.map(i=>pos(i).y))+61:Math.min(...hits.map(i=>pos(i).y))-51;
      const heading=wave>0?(english?'CHAIN × ':'连消 × ')+(wave+1):hits.length>3?
        (english?hits.length+' BEADS':hits.length+' 珠齐破'):'';
      let seal:Sprite|undefined;
      if(heading){
        seal=g.sprite(p=>p.beginFill(0x240e08,.94).drawRoundRect(-69,-19,138,38,19).endFill()
          .lineStyle(1.6,0xffca6b).drawRoundRect(-67,-17,134,34,17),layer);
        g.text(heading,{x:0,y:0,layer:seal,align:'center',baseline:'middle',color:0xffe197,bold:true,size:22});
        seal.x=Math.min(365,Math.max(85,centre.x));
      }
      return clock=>{
        seam.alpha=unit(1-clock/.143);
        for(let j=0;j<flowers.length;j++)flowers[j](unit((clock-kindle(j))/.177));
        for(const paint of paths)paint(clock);
        if(seal){
          seal.y=Math.min(627,Math.max(287,sealY))-clock*30;
          seal.alpha=unit((.43-clock)*8);
          seal.scaleX=seal.scaleY=1+.16*Math.sin(unit(clock*7)*Math.PI);
        }
      };
    });
    return hits;
  }

  /** Close the short circuit from the energy well into a newly funded fee stamp. */
  fund(elem:number,to:Point,card:Sprite){
    this.beat(.143,layer=>{
      // The bottom edge lifts as the stroke lands, then the paper seats itself.
      this.g.tween(card).to({y:2,scaleY:.94},.046,'quadOut')
        .to({y:-5,scaleY:1.035},.058,'quadOut').to({y:0,scaleY:1},.039,'quadOut');
      const well=energyWell(elem,false),color=elementRules[elem].color;
      const run=stroke(this.g,layer,color,{x:well.x-7,y:well.y},to,0,-10);
      const rim=this.g.sprite(p=>p.lineStyle(2.4,gold).drawRoundRect(-11,-12,38,24,6),layer);
      rim.x=to.x;
      const rest=to.y;
      return age=>{
        if(card.isDisposed){layer.visible=false;return;}
        to.y=rest+card.y+15*(card.scaleY-1);
        rim.y=to.y;
        run(unit(age/.082),.64);
        rim.alpha=Math.sin(Math.PI*unit((age-.056)/.087));
      };
    });
  }

  cast(side:Side,elem:number,from:Point,attack:boolean,seconds:number,
    hand?:{fold:Mark;wick:()=>Point|undefined}){
    const player=side==='player', color=elementRules[elem].color;
    const lamp={x:84,y:75},jaw={x:356,y:74};
    const start=player?lamp:jaw, end=player?jaw:lamp;
    this.beat(seconds,layer=>{
      if(hand)this.payment=layer;
      const gather=stroke(this.g,layer,color,from,start,player?-19:18,-12);
      const lift=reveal(this.g,layer,elem,start,.65);
      // Follow the quiet rule under the intent heading, not the lines of type.
      const arc=attack?stroke(this.g,layer,color,start,end,0,-11):null;
      return age=>{
        const t=unit(age/seconds);
        if(hand){
          hand.fold(t);
          const wick=elem===0 ? hand.wick() : undefined;
          if(wick)Object.assign(lamp,wick);
        }
        gather(hand?unit((t-.14)/.32):unit(t/.42),.91);
        lift(unit((t-.2)/.67));
        if(arc)arc(unit((t-.47)/.53),.72);
      };
    });
  }

  contact(side:Side,elem:number,blocked:boolean){
    this.beat(.31,layer=>{
      const x=side==='foe'?364:84;
      const open=reveal(this.g,layer,blocked?1:elem,{x,y:75},blocked ? .77 : .86);
      const cut=this.g.sprite(p=>{
        p.lineStyle(2,ivory).moveTo(-19,1).lineTo(5,-1).lineTo(24,-11);
        p.beginFill(gold).moveTo(-20,3).lineTo(1,-4).lineTo(14,-3).lineTo(-20,3).endFill();
      },layer);
      cut.x=x;cut.y=75;cut.scaleX=side==='foe'?1:-1;
      cut.visible=!blocked;
      return age=>{
        open(unit(.08+age/.34));
        cut.alpha=unit(1-age/.117);
        cut.scaleY=.4+unit(age/.117)*1.8;
      };
    });
  }
}
