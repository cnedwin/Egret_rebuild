import type { Graphics, PlayGame, Sprite } from '@egret/2d';
import { clamp01 } from './exposure.ts';
import { broad, edge } from './pen.ts';

const ivory=0xffedbf, sky=0xc3ebff;
type Spot={x:number;y:number};

/** Long exposure on folded paper. These edges are transverse to the beam,
 * broken and widening towards the viewer, never a playable straight ray. */
function swell(g:Graphics,x:number,y:number,w:number,h:number,color:number,a:number){
  g.beginFill(color,a).moveTo(x-w,y).lineTo(x-.33*w,y-h*.7).lineTo(x+w*.22,y-h)
    .lineTo(x+w,y-h*.22).lineTo(x+.1*w,y+h*.34).lineTo(x-w*.4,y+h*.12).endFill();
}

function shimmer(g:Graphics,zone:number,warm:boolean){
  g.smoothing=0;
  const count=warm?9:14;
  for(let i=0;i<count;i++){
    const distance=(i+.29*zone)/count;
    const spread=distance*distance;
    const offset=Math.sin(7.37*i+zone*4.1);
    const x=(warm?171+31*spread:344-39*spread)+offset*(11+39*spread);
    const y=(warm?257:219)+(warm?178:292)*spread+zone*1.9;
    const w=(6+22*spread)*(1.1+.46*Math.cos(i*13.9+zone));
    const h=.72+spread*2.7;
    swell(g,x+w*.23,y+h*1.9,w*1.75,h*2,0x092754,.53);
    swell(g,x,y,w*1.35,h*1.52,warm?0xe29457:0x76b3ea,.37);
    swell(g,x-w*.24,y-.3,w*.74,h,warm?0xffd68b:sky,.9);
    if(i%3===1)swell(g,x+w*1.63,y+h,w*.38,h*.8,ivory,.7);
  }
}

/** Registered to the lantern room in harbor-night.jpg (450 x 800), which `layer` is laid out in.
 * The first plate has open water. Other puzzles keep the shine under the glass. */
export function harborLight(game:PlayGame,layer:Sprite,openWater:boolean,receiver:Spot){
  const wash=game.sprite(g=>{
    broad(g).beginLinearGradientFill(0,213,0,536,[
      {offset:0,color:0x70d5f9,alpha:.09},{offset:.33,color:0x09316e,alpha:.035},
      {offset:1,color:0x051843,alpha:.32}
    ]).moveTo(114,215).lineTo(450,215).lineTo(450,539).lineTo(123,539)
      .lineTo(95,460).lineTo(174,417).lineTo(130,348).endFill();
    // The moon's road over the water: bright in its middle, gone at its sides and towards the viewer.
    const rows=14;
    for(let i=0;i<rows;i++) {
      const at=(n:number)=>({y:215+309*n/rows,left:333-133*n/rows,right:365+53*n/rows});
      const a=at(i),b=at(i+1),alpha=.34*(1-i/rows)**1.2,mix=i/rows;
      const color=mix<.3?0xd3e8f2:0x84ccf8;
      g.beginLinearGradientFill((a.left+b.left)/2-10,0,(a.right+b.right)/2+10,0,[
        {offset:0,color,alpha:0},{offset:.3,color,alpha:alpha*.42},{offset:.52,color,alpha},
        {offset:.72,color,alpha:alpha*.42},{offset:1,color,alpha:0}
      ]).moveTo(a.left-10,a.y).lineTo(a.right+10,a.y).lineTo(b.right+10,b.y).lineTo(b.left-10,b.y).lineTo(a.left-10,a.y).endFill();
    }
    for(let j=0;j<9;j++){
      const y=223+j*j*4.7;
      const x=248+Math.sin(j*7.2)*47;
      swell(g,x,y,56+j*5,1+j*.72,0x0b2c63,.31);
      swell(g,x-13,y-1,34+j*4,.8+j*.23,0x93c9e5,.22);
    }
  },layer);
  wash.alpha=openWater?1:.64;
  const sea=[0,1,2].map(i=>game.sprite(g=>shimmer(g,i,false),layer));
  const amber=[0,1].map(i=>game.sprite(g=>shimmer(g,i,true),layer));
  const fan=game.sprite(g=>{
    // Three Fresnel bands. The fan swings down on a real exposure.
    broad(g);
    for(const [reach,edge,power] of [[357,55,.21],[304,34,.36],[223,14,.39]]){
      g.beginLinearGradientFill(0,0,reach,0,[
        {offset:0,color:0xfff4bc,alpha:power},{offset:.38,color:0xffda92,alpha:power*.77},
        {offset:1,color:0xffdfbe,alpha:0}
      ]).moveTo(0,-5).lineTo(reach,-edge).lineTo(reach,edge).lineTo(0,5).endFill();
    }
  },layer);
  fan.x=45;fan.y=177;
  const lens=game.sprite(g=>{
    broad(g).beginRadialGradientFill(0,0,39,[{offset:0,color:0xffffd5,alpha:.98},
      {offset:.27,color:0xffc761,alpha:.62},{offset:1,color:0xfe9643,alpha:0}]).drawCircle(0,0,39).endFill();
    g.smoothing=edge();
    g.beginFill(0xfff7c0).drawEllipse(-8,-9,16,18).endFill();
    for(const side of [-1,1]){
      g.lineStyle(1.3,0x854537,.78).moveTo(side*7,-10).lineTo(side*7,10);
      g.lineStyle(.9,0xfffff5,.94).moveTo(side*5,-9).lineTo(side*5,9);
    }
    g.lineStyle(1.2,0xffda91).moveTo(-20,10).lineTo(20,10);
  },layer);
  lens.x=45;lens.y=177;
  const iris=game.sprite(g=>{
    g.beginFill(0xffffea).moveTo(-4,-7).lineTo(3,-6).lineTo(5,0)
      .lineTo(2,8).lineTo(-4,6).lineTo(-5,1).endFill();
  },layer);
  iris.y=177;
  return (time:number,held:boolean,lit:boolean,wonAt:number)=>{
    const calm=game.reducedMotion, t=calm?0:time;
    const real=wonAt>=0 && Number.isFinite(wonAt);
    const engage=real ? clamp01(wonAt/.34) : 0;
    const idle=-8+3.3*Math.sin(t*.89);
    // The receiver moves on the picture as the window changes its shape.
    const aim=Math.atan2(receiver.y-fan.y,receiver.x-fan.x)*180/Math.PI;
    const pulse=.5+.5*Math.cos(t*1.78);
    const catchLight=real ? 1 : held && lit ? .6 : lit ? .38 : 0;
    // The moon remains far out. Near and far strips slip past each other.
    for(let i=0;i<sea.length;i++){
      const wave=t*(.61+i*.24)+i*2.38;
      sea[i].x=(3+2*i)*Math.sin(wave);
      sea[i].y=Math.cos(wave)*1.65;
      sea[i].alpha=(openWater ? .64:.36)*(.72+.28*Math.cos(wave*1.62));
    }
    for(let i=0;i<amber.length;i++){
      const wave=t*1.51+i*3.1;
      amber[i].x=6*Math.sin(wave);
      amber[i].alpha=(openWater?1:.48)*(.17+.1*Math.cos(wave)+catchLight*.58);
    }
    const turn=openWater && !calm ? engage*engage*(3-2*engage) : 0;
    fan.rotation=idle+(aim-idle)*turn;
    fan.alpha=(openWater ? .87:.28)*(.82+.16*pulse+.12*catchLight);
    fan.scaleY=1-.31*catchLight-.12*pulse;
    lens.alpha=.57+.19*pulse+.23*catchLight;
    iris.x=45+3*Math.sin(t*.89);
    iris.scaleX=.45+.54*pulse+catchLight*.38;
  };
}
