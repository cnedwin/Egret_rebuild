import type { Game, Wing } from './paper.ts';
import type { button } from './paper.ts';
import type { Layer } from '../edges.ts';

const tar=0x071822;
const brass=0xffbd6b;

/** Keep the original control geometry and focus behaviour. The detachable stub belongs to the player. */
export function boardingPass(control:ReturnType<typeof button>) {
  // Use the cut edge of the ticket for both a new departure and a saved one.
  control.sprite.hitArea={x:-123,y:-45,width:246,height:90};
  control.sprite.touchChildren=false;
  const p=control.sprite.graphics;
  p.clear().beginLinearGradientFill(0,-45,0,45,[
    {offset:0,color:0xffcc76},{offset:.15,color:0xffb24d},{offset:1,color:0xec7521}
  ]).moveTo(-112,-45).lineTo(111,-45).lineTo(123,-33).lineTo(123,33)
    .lineTo(111,45).lineTo(-112,45).lineTo(-123,34).lineTo(-123,-34).lineTo(-112,-45).endFill();
  p.lineStyle(1.3,tar,.7).moveTo(-111,-39).lineTo(109,-39).lineTo(117,-31).lineTo(117,31)
    .lineTo(109,39).lineTo(-111,39).lineTo(-117,31).lineTo(-117,-31).lineTo(-111,-39);
  p.lineStyle();
  for(const s of [-1,1]) {
    for(let i=-3;i<=3;i++){
      p.beginFill(tar,.75).drawRect(s*89-1,9*i-2,1.6,4).endFill();
      p.beginFill(tar,.8).drawRect(s*103-7,8*i-1,14,i%2?1:3).endFill();
    }
    p.beginFill(tar).drawCircle(s*89,-45,5).drawCircle(s*89,45,5).endFill();
  }
}

/** The shipping mark is painted once. Only the reflection moves across the diver's eyepiece: `mark` holds the first, and
 * `portrait` the second, so both stay where they belong when the window is wider than the design. */
export function harborMark(game:Game,wing:Wing,mark:Layer,portrait:Layer) {
  const stamp=game.sprite(g=>{
    g.beginFill(tar,.76).moveTo(0,0).lineTo(200,0).lineTo(200,42).lineTo(12,42)
      .lineTo(0,30).lineTo(0,0).endFill();
    g.lineStyle(1.4,brass,.9).moveTo(0,0).lineTo(0,30).lineTo(12,42).lineTo(200,42);
    g.lineStyle(1.8,brass).moveTo(8,13).lineTo(16,9).curveTo(27,6,22,13)
      .curveTo(12,25,35,21).moveTo(15,18).curveTo(14,29,26,28).lineTo(22,34)
      .moveTo(16,34).lineTo(25,34).moveTo(22,23).curveTo(34,14,38,29);
    g.lineStyle().beginFill(0xb2ffff).drawCircle(38,29,1.9).endFill();
    for(let i=0;i<3;i++)g.beginFill(brass).moveTo(171+9*i,13).lineTo(176+9*i,13)
      .lineTo(169+9*i,29).lineTo(164+9*i,29).endFill();
  },mark);
  stamp.x=746;stamp.y=18;
  stamp.touchEnabled=false;
  const name=game.text(wing.language==='zh'?'白鹭引擎 7':'Egret Engine 7',
    {x:50,y:21,size:17,color:0xffe6b2,bold:true,baseline:'middle',layer:stamp});
  name.scaleX=Math.min(1,106/Math.max(1,name.width));
  const lens=game.sprite(g=>{
    g.beginRadialGradientFill(0,0,70,[
      {offset:0,color:0xffffff,alpha:1},{offset:.1,color:0x95ebff,alpha:.94},
      {offset:.52,color:0x49c5fa,alpha:.23},{offset:1,color:0x52b9ef,alpha:0}
    ]).drawRect(-70,-70,140,140).endFill();
    g.beginLinearGradientFill(-86,0,86,0,[
      {offset:0,color:0x85f6ff,alpha:0},{offset:.38,color:0xc4feff,alpha:.42},
      {offset:.5,color:0xffffff,alpha:.94},{offset:.62,color:0xc4feff,alpha:.42},
      {offset:1,color:0x85f6ff,alpha:0}
    ]).drawRect(-86,-1,172,2).endFill();
  },portrait);
  lens.touchEnabled=false;
  return (t:number)=>{
    const calm=game.reducedMotion||wing.settings.values.calm;
    const x=game.pointer.x,y=game.pointer.y;
    lens.x=201+(calm?0:Math.max(-8,Math.min(8,(x-480)*.022)));
    lens.y=87+(calm?0:Math.max(-15,Math.min(15,(y-270)*.06)));
    lens.alpha=calm ? .18:.085+.7*Math.pow(Math.max(0,Math.cos(1.7*t-1.2)),12);
  };
}
