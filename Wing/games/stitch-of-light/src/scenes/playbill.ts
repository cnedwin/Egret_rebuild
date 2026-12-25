import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { ink, page, wine, label, type button } from './chrome.ts';

const silk = 0xffe8b1, cinnabar = 0x942a1c;

/** A paper maker's seal on the lower edge of the bill. The bird bows with the lead. */
export function bill(game: PlayGame, wing: WingContext) {
  const sheet = game.sprite(g => {
    g.beginLinearGradientFill(0,389,0,447,[
      {offset:0,color:0xe2ae67,alpha:.95},{offset:.13,color:silk,alpha:.96},
      {offset:1,color:0xf3c880,alpha:.94}
    ]).moveTo(300,389).lineTo(893,389).lineTo(901,398).lineTo(893,407)
      .lineTo(901,416).lineTo(893,425).lineTo(901,434).lineTo(893,446)
      .lineTo(300,446).lineTo(308,435).lineTo(300,426).lineTo(308,417)
      .lineTo(300,408).lineTo(308,399).lineTo(300,389).endFill();
    g.lineStyle(1,wine,.42).moveTo(309,393).lineTo(890,393)
      .moveTo(309,442).lineTo(890,442);
    g.lineStyle(1,cinnabar,.6).drawRoundRect(685,397,197,40,4);
    g.lineStyle(1,cinnabar,.35).drawRoundRect(688,400,191,34,3);
    for(const x of [674,669])g.moveTo(x,397).lineTo(x,438);
  },page(game));
  sheet.touchEnabled = false;
  const printed = label(game,wing.language === 'zh' ? '白鹭引擎 7' : 'Egret Engine 7',
    802,418,19,cinnabar,'center',true);
  printed.scaleX = Math.min(1,140/Math.max(1,printed.width));
  const bird = game.sprite(g=>{
    g.lineStyle(1.6,cinnabar).moveTo(-10,-10).curveTo(1,-18,-1,-10)
      .curveTo(-14,-2,1,0).curveTo(10,2,12,8)
      .moveTo(-5,-1).curveTo(-6,8,4,6).lineTo(-2,13)
      .moveTo(-5,13).lineTo(6,13);
    g.beginFill(cinnabar).moveTo(-16,-7).lineTo(-8,-9).lineTo(-9,-11).lineTo(-16,-7).endFill();
    g.lineStyle().beginFill(ink).drawCircle(-6,-11.7,1.25).endFill();
  },page(game));
  bird.x = 711;bird.y = 417;
  const fan = game.sprite(g => {
    g.lineStyle(1.6,cinnabar);
    for (let i=0;i<4;i++) g.moveTo(-1,1).curveTo(8,-6+i*1.5,14,1+i*2.5);
    g.lineStyle().beginFill(cinnabar).drawCircle(0,1,2.6).endFill();
    g.beginFill(silk).drawCircle(0,1,1).endFill();
  },bird);
  fan.x = -1;
  return (t:number) => {
    if (game.reducedMotion) return;
    const bow = Math.sin(t/.42*Math.PI);
    bird.rotation = -13*bow;
    fan.rotation = -44*bow;
  };
}

/** The two corner trefoils bridge the cut-out flower motif in the stage border and the paper key. */
export function trefoils(game: PlayGame, key: ReturnType<typeof button>) {
  const petals = game.sprite(g => {
    for (const side of [-1,1]) {
      const x = side * 101;
      g.lineStyle(1.4,cinnabar,.8).moveTo(x,-29).lineTo(x,-13).moveTo(x,13).lineTo(x,29);
      for (const sy of [-1,1]) {
        g.moveTo(x,sy*18).curveTo(x-side*12,sy*26,x-side*4,sy*31)
          .curveTo(x-side*12,sy*21,x-side*17,sy*29);
      }
      if (key.text.length>12) continue;
      g.lineStyle().beginFill(cinnabar).moveTo(x,-11).lineTo(x+7,0).lineTo(x,11).lineTo(x-7,0).lineTo(x,-11).endFill()
        .beginFill(silk).drawCircle(x,0,2.4).endFill();
    }
  },key.sprite);
  petals.touchEnabled = false;
}

/** The edges of the embroidered slider are reachable above the three role pegs, even during a bow. */
export function casting(game: PlayGame, wing: WingContext, step:(direction: number)=>void) {
  const art = game.sprite(g => {
    g.beginFill(wine,.90).moveTo(-112,0).lineTo(-95,-19).lineTo(95,-19)
      .lineTo(112,0).lineTo(95,19).lineTo(-95,19).lineTo(-112,0).endFill();
    for (const side of [-1,1]) {
      g.lineStyle(1,0xdbaa65,.94).moveTo(side*6,-16).lineTo(side*94,-16)
        .lineTo(side*107,0).lineTo(side*94,16).lineTo(side*6,16);
      g.lineStyle(2.8,silk).moveTo(side*83,-6).lineTo(side*91,0).lineTo(side*83,6);
    }
  },page(game));
  art.x=808;art.y=112;
  const name=label(game,wing.text('selectHero'),808,112,21,silk,'center',true);
  name.scaleX=Math.min(1,148/Math.max(1,name.width));
  for (const side of [-1,1]) {
    const hit=game.sprite(g=>g.beginFill(ink,.001).drawRect(-56,-38,112,76).endFill(),page(game));
    hit.x=808+side*56;hit.y=112;
    game.onTap(hit,()=>step(side),{
      name:wing.language==='zh'?(side<0?'上一位影人':'下一位影人'):(side<0?'Previous lead':'Next lead')
    });
  }
}
