import type { Bitmap, Graphics, PlayGame, Sprite } from '@egret/2d';
import type { BoardLayout } from '../data.ts';
import { edge, edgeOf } from './pen.ts';
import { density } from './room.ts';
import { broad } from './widgets.ts';
import { shaders, wear } from './shader-shelf.ts';

/** What `main.ts` hands in of the engine, so that the counter can be tested without it. */
interface Tools {readonly Bitmap:typeof Bitmap;readonly Sprite:typeof Sprite}
type Picture=Awaited<ReturnType<PlayGame['browser']['textureFromStaticGraphics']>>;

const INK=0x164c53,PAPER=0xfff6d4;
/** The size of the scene, the room around it that the tips of the reeds take, and how much of it shows on the wells. */
const WIDE=400,TALL=450,ROOM=6,STRENGTH=.8;
const across=(b:BoardLayout)=>b.columns*b.cellWidth/WIDE;

let picture:{readonly lease:Picture;readonly fine:number;readonly tools:Tools}|undefined,owner:unknown;

/**
 * Turns the part of the bay that never moves into one picture, while the title shows: nine thousand corners become four.
 * An installed package has no such picture. There the bay stays drawn, as it is until the picture is ready.
 */
export async function flattenBay(game:PlayGame,b:BoardLayout,tools:Tools) {
  // Each page of the market sets the game up again. Its scope stays the same, and the picture lasts as long.
  if(owner===game.scope)return;
  owner=game.scope;picture=undefined;
  // As fine as the canvas, within what the engine takes for one picture.
  const fine=Math.min(3.3,Math.max(2,density(game)*across(b)));
  // What is painted never stands on the stage, so it has a scope of its own.
  const scope=game.engine.createScope();
  const page=scope.use(new tools.Sprite()),scene=page.addChild(new tools.Sprite());
  scene.x=scene.y=ROOM;
  scene.alpha=STRENGTH;
  drawBay(scene.graphics,edge(),edge());
  try {
    const lease=await game.browser.textureFromStaticGraphics(page,{width:WIDE+ROOM*2,height:TALL+ROOM*2,density:fine});
    if(owner===game.scope)picture={lease,fine,tools};
  } catch {
    // Without the picture nothing is missing: every frame only costs a little more.
  } finally {
    scope.dispose();
  }
}

/** The bay on the porcelain. `soft` is the edge of what stands out: the moon, the arch and the boat. `thin` is the edge of the hundred fine strokes. */
function drawBay(g:Graphics,soft:number,thin:number) {
  const fine=(on:Graphics)=>{on.smoothing=soft;return on;};
  const quick=(on:Graphics)=>{on.smoothing=thin;return on;};
  const ink=INK,paper=PAPER;
  // Low-contrast ceramic painting. No lines here indicate drop targets.
  fine(g).beginFill(paper,.77).drawCircle(288,145,53).endFill();
  quick(g);
  for (const [x,y,s] of [[230,93,1],[266,75,.65],[218,109,.46]]) {
    g.lineStyle(1.8*s,ink,.55).moveTo(x-8*s,y).curveTo(x-s,y,x,y+5*s)
      .curveTo(x+5*s,y-3*s,x+14*s,y-4*s);
  }
  g.lineStyle();
  g.beginFill(0x8d9260,.26).moveTo(3,151).curveTo(51,98,84,157)
    .curveTo(150,102,181,179).curveTo(207,146,254,183)
    .curveTo(302,140,332,182).curveTo(359,129,397,144)
    .lineTo(397,242).lineTo(3,242).endFill();
  g.beginFill(ink,.17).moveTo(3,214).curveTo(54,147,140,201)
    .curveTo(169,193,205,216).curveTo(245,195,292,204)
    .curveTo(339,169,397,183).lineTo(397,247).lineTo(3,247).endFill();
  broad(g).beginLinearGradientFill(0,236,0,445,[
    {offset:0,color:0x88885a,alpha:.21},{offset:.36,color:0x477876,alpha:.34},
    {offset:1,color:0x176066,alpha:.60}
  ]).drawRect(3,236,394,210).endFill();
  // A stone arch, the old pagoda and a distant row of tiled roofs.
  fine(g).beginFill(ink,.43).moveTo(174,235).curveTo(285,154,397,225)
    .lineTo(397,240).lineTo(358,240).curveTo(294,167,230,240)
    .lineTo(174,240).endFill();
  quick(g).lineStyle(2,ink,.47).moveTo(174,228).curveTo(285,147,397,218).lineStyle();
  for (let i=0;i<12;i++) {
    const t=i/11,x=174+223*t,y=228-162*t+152*t*t;
    g.beginFill(ink,.51).drawRoundRect(x-1.5,y-4,3,13,1.5).endFill();
  }
  for (const [x,y,w] of [[25,224,23],[58,217,21],[119,211,22],[150,222,26],[175,224,14]]) {
    g.beginFill(ink,.37).drawRect(x-w*.8,y,w*1.6,240-y)
      .moveTo(x-w,y+2).lineTo(x,y-12).lineTo(x+w,y+2).endFill();
    for(let j=-1;j<=1;j++)g.beginFill(paper,.6).drawRect(x+8*j-2,y+4,4,7).endFill();
  }
  for(let i=0;i<4;i++){
    const y=214-i*26,w=47-i*5;
    g.beginFill(ink,.47).moveTo(86-w,y-11).curveTo(65,y-1,86,y-27)
      .curveTo(107,y-1,86+w,y-11).lineTo(86+w-8,y).lineTo(94-w,y).endFill();
    g.beginFill(ink,.28).drawRect(62+3*i,y,48-6*i,23).endFill();
    g.lineStyle(1.2,ink,.52).moveTo(80-w,y-13).curveTo(68,y-3,86,y-30)
      .curveTo(104,y-3,92+w,y-13).lineStyle();
    for(let j=-1;j<=1;j++)g.beginFill(paper,.8).drawRect(84+j*10,y+3,4,14).endFill();
  }
  g.lineStyle(2,ink,.56).moveTo(86,109).lineTo(86,82).lineStyle()
    .beginFill(ink,.64).drawCircle(86,91,3).endFill();
  // Reflections below the bridge. A sampan carries the first light home.
  for(let i=0;i<23;i++){
    const v=248+i*8, x=287+Math.sin(i*2.2)*19,w=20+Math.cos(i*5)*18;
    g.lineStyle(2,paper,.61).moveTo(x-w,v).lineTo(x+w,v)
      .lineStyle(1.3,ink,.2).moveTo(98-w,v).lineTo(98+w,v).lineStyle();
  }
  fine(g).beginFill(ink,.69).moveTo(144,321).curveTo(179,332,247,318).curveTo(239,334,220,334)
    .lineTo(169,334).lineTo(144,321).endFill();
  g.beginFill(ink,.51).moveTo(172,325).curveTo(177,289,212,294)
    .curveTo(223,300,223,323).lineTo(172,325).endFill();
  g.beginFill(ink,.62).drawEllipse(204,301,17,22).endFill();
  quick(g);
  for (let i=0;i<4;i++) {
    const x=174+i*7;
    g.lineStyle(1.4,paper,.61).moveTo(x,324).curveTo(x+3,307,x+15,300).lineStyle();
  }
  g.lineStyle(1.6,ink,.74).moveTo(237,302).lineTo(255,341)
    .moveTo(157,323).lineTo(157,291).lineTo(170,291).lineStyle();
  fine(g).beginFill(ink,.64).drawCircle(234,298,4).moveTo(232,302)
    .lineTo(240,303).lineTo(234,321).lineTo(225,323).endFill();
  g.beginFill(ink,.85).moveTo(225,298).lineTo(234,291).lineTo(243,297).endFill();
  quick(g).lineStyle(2.2,ink,.74).moveTo(236,304).lineTo(242,307).lineStyle();
  for(let i=0;i<5;i++){
    const x=183+Math.sin(i*3.7)*18;
    g.beginFill(ink,.35-i*.06).drawEllipse(x-30,337+i*4,66-i*5,1.8).endFill();
  }
  for (const side of [-1,1]) {
    for(let i=0;i<22;i++){
      const x=200+side*(194-i*5),h=(104-i*4)*(.5+.45*Math.cos(i*2)**2),lean=18*Math.sin(i*4);
      g.lineStyle(i%2?2:1,ink,.46).moveTo(x,445).curveTo(x,426,x+lean,445-h).lineStyle();
      if(i%3===0)g.beginFill(ink,.44).drawEllipse(x+lean-2,440-h,4,14).endFill();
    }
  }
}

// Each paid order lights another part of the blue-and-white transfer. The
// three lights are read from existing progress, never saved as separate flags.
export function paintBay(game: PlayGame, layer: Sprite, b: BoardLayout, initial: number) {
  const panel = game.sprite(undefined, layer);
  panel.touchEnabled = false;
  panel.x = b.x;
  panel.y = b.y;
  panel.scaleX = across(b);
  panel.scaleY = b.rows * b.cellHeight / TALL;
  const soft = edgeOf(game);
  const fine = (g: Graphics) => { g.smoothing = soft; return g; };
  const scene = game.sprite(picture ? undefined : g => drawBay(g, soft, 0), panel);
  scene.alpha = STRENGTH;
  let flat = false, water: Bitmap | undefined;
  // The picture already has its strength in it. A board that was there before it takes it as soon as it is ready.
  const flatten = () => {
    if (flat || !picture) return;
    flat = true;
    scene.graphics.clear();
    scene.alpha = 1;
    const bay = scene.addChild(new picture.tools.Bitmap(picture.lease));
    bay.x = bay.y = -ROOM;
    bay.scaleX = bay.scaleY = 1 / picture.fine;
    water = bay;
  };
  flatten();
  // Everything stays below the dishes, prompts and focus outline. Use a
  // single glow per landmark so a long night cannot grow the scene graph.
  const lights = [[168,301,340],[86,174,243],[316,189,247]].map(([x,y,water],i)=>{
    const lamp=game.sprite(g=>{
      const radius=i===1?48:27;
      broad(g).beginRadialGradientFill(x,y,radius,[
        {offset:0,color:0xffe183,alpha:1},{offset:.53,color:0xffb346,alpha:.66},{offset:1,color:0xffa542,alpha:0}
      ]).drawRect(x-radius,y-radius,radius*2,radius*2).endFill();
      if(i===1) {
        for(let j=0;j<4;j++)for(const dx of [-10,0,10]){
          g.beginFill(0xffb044,.9).drawRect(x+dx-2,217-j*26,4,14).endFill();
        }
      } else {
        fine(g).beginFill(0xb74a21).drawEllipse(x-6,y-8,12,16).endFill();
        g.beginFill(0xffee9c).drawEllipse(x-3,y-6,6,12).endFill();
        g.lineStyle(1,0xb14524).moveTo(x,y+7).lineTo(x,y+12).lineStyle();
      }
      broad(g);
      for(let j=0;j<10;j++){
        const w=7+5*Math.cos(j*3.3),u=x+Math.sin(j*2)*6;
        g.beginFill(j%2?0xffaf3b:0xffeba1,.86-j*.06).drawEllipse(u-w,water+j*5,w*2,2.6).endFill();
      }
    },panel);
    lamp.visible=initial>i;
    return lamp;
  });
  let paid=initial, age=1;
  return (dt:number,count:number,calm:boolean)=>{
    flatten();
    // The glazed water moves under the dishes, slowly enough to be looked past.
    if(water)wear(water,calm?null:shaders()?.ripple??null,{shore:(242+ROOM)/(TALL+ROOM*2),sway:1.6*picture!.fine,wave:17*picture!.fine,pace:.6,shimmer:.12});
    if(count!==paid){
      age=count>paid&&count<=lights.length?0:1;
      paid=count;
      lights.forEach((lamp,i)=>{lamp.visible=i<paid;lamp.alpha=1;});
    }
    if(age>=1)return;
    age=calm?1:Math.min(1,age+dt);
    const lamp=lights[paid-1];
    if(lamp)lamp.alpha=Math.min(1,Math.max(0,(age-.28)/.43));
  };
}
