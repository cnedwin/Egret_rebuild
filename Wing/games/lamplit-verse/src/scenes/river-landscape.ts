import type { PlayGame, Sprite } from '@egret/2d';
import { inkBranch } from './ink-branch.ts';
import { riverCrane } from './river-crane.ts';

const pine=0x1e3c3e, rice=0xfff3d2, ochre=0xb37232;

/** Each plate takes a small detail from its verse. Keep the middle distance
 * pale where the crane crosses it and the upper paper bare for translations. */
function bank(g: Sprite['graphics'], verse: string) {
  if(verse==='v02'||verse==='v04') {
    // Upturned eaves under a single leaf or a tracery of osmanthus.
    g.lineStyle(2,pine).moveTo(106,340).lineTo(106,317).lineTo(132,317).lineTo(132,338)
      .moveTo(102,332).lineTo(135,332).lineStyle()
      .beginFill(pine).moveTo(92,311).curveTo(106,318,118,301)
      .curveTo(134,318,147,311).lineTo(138,317).lineTo(100,317).endFill()
      .beginFill(0xe2ad61).moveTo(110,312).lineTo(118,304).lineTo(121,311).endFill();
    if(verse==='v02') {
      g.beginFill(0xa9632f).moveTo(150,327).curveTo(161,323,168,331)
        .curveTo(155,333,150,327).endFill();
    } else {
      g.lineStyle(1.5,pine).moveTo(72,327).lineTo(89,304).lineTo(108,298)
        .moveTo(87,308).lineTo(92,292).lineStyle();
      for(const [x,y] of [[89,302],[94,297],[103,300],[99,305],[92,291]]) {
        g.beginFill(ochre).drawCircle(x,y,2.5).endFill()
          .beginFill(rice).drawCircle(x+.7,y-1,1.8).endFill();
      }
    }
  } else if(verse==='v03') {
    g.beginFill(pine).moveTo(123,339).curveTo(152,344,179,336)
      .lineTo(171,343).lineTo(135,344).endFill()
      .lineStyle(1.4,pine).moveTo(153,340).lineTo(153,307).lineStyle()
      .beginFill(0x9c5231).moveTo(155,310).curveTo(165,316,170,334)
      .lineTo(155,336).endFill()
      .beginFill(rice).moveTo(151,316).lineTo(151,336).lineTo(136,335).endFill();
    for(const x of [79,86,101,106]){
      const y=305+x%9;
      g.lineStyle(1,pine).moveTo(x,341).curveTo(x-1,322,x+10,y).lineStyle()
        .beginFill(rice).moveTo(x+7,y+5).curveTo(x+12,y-9,x+23,y-9)
        .curveTo(x+19,y-1,x+7,y+5).endFill();
    }
  } else if(verse==='v06'){
    for(const [x,h] of [[97,42],[113,29],[117,35],[137,28]]) {
      g.lineStyle(2,pine).moveTo(x,342).lineTo(x-7,342-h).lineStyle()
        .beginFill(pine).moveTo(x-5,351-h).lineTo(x+16,358-h)
        .lineTo(x+2,350-h).lineTo(x-4,352-h).lineTo(x-14,363-h).endFill()
        .beginFill(rice).moveTo(x-6,351-h).curveTo(x,344-h,x+15,356-h).endFill();
    }
  } else if(verse==='v07') {
    for(const x of [95,121]) {
      g.beginFill(pine,.44).moveTo(x-44,342).lineTo(x-13,307).lineTo(x-8,309)
        .lineTo(x,293).lineTo(x+18,321).lineTo(x+24,316).lineTo(x+49,343).endFill()
        .beginFill(rice,.6).moveTo(x-13,307).lineTo(x-8,309).lineTo(x,293)
        .lineTo(x-5,315).endFill();
    }
  } else {
    // A lamp standing on moss above the stream, a moonlit stone, or the last light at dawn.
    g.beginFill(pine,.89).moveTo(90,345).lineTo(102,330).lineTo(119,332)
      .lineTo(126,325).lineTo(147,327).lineTo(154,339).lineTo(166,343).endFill()
      .beginFill(0x739779).moveTo(101,331).lineTo(120,331).lineTo(124,325)
      .lineTo(146,326).lineTo(133,330).lineTo(126,336).endFill();
    if(verse==='v08') {
      // The first small lamp returns as the lit window of the last tower.
      g.beginFill(pine).moveTo(125,328).lineTo(132,302).lineTo(154,302)
        .lineTo(160,332).endFill()
        .beginFill(0xe98841).drawRect(135,306,16,17).endFill()
        .beginFill(0xffedaa).drawRect(137,308,12,13).endFill()
        .lineStyle(1.4,pine).moveTo(140,305).lineTo(140,324)
        .moveTo(146,305).lineTo(146,324).moveTo(133,313).lineTo(152,313).lineStyle()
        .beginFill(pine).moveTo(115,299).curveTo(133,303,143,283)
        .curveTo(150,303,171,299).lineTo(160,306).lineTo(127,306).endFill()
        .beginFill(ochre).moveTo(116,299).curveTo(134,303,143,283)
        .curveTo(138,303,116,299).endFill()
        .beginFill(0xa14e31).moveTo(117,319).curveTo(143,326,169,319)
        .lineTo(160,325).lineTo(126,325).endFill();
    } else if(verse!=='v05'){
      g.lineStyle(1.8,pine).moveTo(128,327).lineTo(130,302).lineTo(149,301)
        .moveTo(129,311).lineTo(139,302).moveTo(143,302).lineTo(143,308).lineStyle()
        .beginFill(0xc54d23).drawEllipse(137,306,12,16).endFill()
        .beginFill(0xffcf57).drawEllipse(138,308,10,12).endFill()
        .beginFill(rice).drawEllipse(140,308,6,11).endFill()
        .beginFill(pine).drawRect(139,306,8,2).drawRect(140,320,6,2).endFill();
    }
  }
}

export function riverLandscape(game: PlayGame, paper: Sprite, verse: string,
    slips: readonly {id:string;season:string}[]) {
  const moon=verse==='v05', snow=verse==='v06', lamp=verse==='v01'||verse==='v08';
  game.sprite(g=>{
    g.beginRadialGradientFill(331,315,37,[
      {offset:0,color:0xffc665,alpha:.9},{offset:1,color:0xffab48,alpha:0}
    ]).drawCircle(331,315,37).endFill()
      .beginLinearGradientFill(0,287,0,340,[
        {offset:0,color:moon?0xfffbed:0xcb4024},{offset:1,color:moon?0xffefb6:0xffc165}
      ]).drawCircle(331,314,26).endFill()
      .beginLinearGradientFill(0,285,0,337,[
        {offset:0,color:0x738f87,alpha:.68},{offset:1,color:0x718688,alpha:.11}
      ]).moveTo(34,319).lineTo(72,299).lineTo(81,302).curveTo(99,295,109,285)
      .lineTo(117,290).lineTo(121,287).lineTo(138,301).lineTo(147,300)
      .curveTo(169,319,188,316).lineTo(205,308).lineTo(213,312)
      .curveTo(270,341,340,329).lineTo(392,300).lineTo(415,307)
      .lineTo(415,343).lineTo(34,343).endFill()
      .beginLinearGradientFill(0,296,0,341,[
        {offset:0,color:0x265558,alpha:.84},{offset:1,color:0x457274,alpha:.19}
      ]).moveTo(34,311).lineTo(48,296).lineTo(54,299).lineTo(58,297)
      .lineTo(76,310).lineTo(88,308).curveTo(106,323,137,330)
      .lineTo(173,315).lineTo(180,317).lineTo(189,312).curveTo(223,338,278,337)
      .lineTo(348,333).lineTo(399,308).lineTo(415,312)
      .lineTo(415,346).lineTo(34,346).endFill();
    for(const [x,y,w,h] of [[48,296,24,25],[58,298,12,21],[109,286,18,17],
      [120,289,14,18],[188,313,12,10],[399,310,14,15]]) {
      g.beginFill(rice,snow?.98:.35).moveTo(x,y).lineTo(x+w,y+h)
        .lineTo(x+9,y+h*.7).lineTo(x+12,y+h).endFill();
    }
    g.beginLinearGradientFill(0,334,0,359,[
      {offset:0,color:0x417176,alpha:.03},{offset:.52,color:0x447375,alpha:.6},
      {offset:1,color:0x335560,alpha:.1}
    ]).drawRect(34,334,381,24).endFill();
    for(const [x,y,w] of [[57,340,63],[153,337,123],[157,354,45],[198,352,67],
      [243,343,68],[321,350,70],[345,340,62],[355,303,43],[99,306,66]]) {
      g.beginFill(rice,.75).moveTo(x,y).lineTo(x+w,y).lineTo(x+w*.31,y+1.7).endFill();
    }
    bank(g,verse);
  },paper);

  const haze=game.sprite(g=>{
    for(const [x,y,w] of [[67,315,62],[96,318,81],[276,306,62],[320,309,39],[345,321,44]]) {
      g.beginFill(rice,.74).moveTo(x,y).curveTo(x+w*.6,y-2,x+w,y)
        .curveTo(x+w*.44,y+1,x+w*.12,y+1.2).endFill();
    }
  },paper);
  const reflection=game.sprite(g=>{
    for(const x of lamp?[143,331]:[331]) {
      for(const [dx,dy,w] of [[-5,0,17],[-13,3,20],[-8,5,23],[-6,9,9],[-11,11,14]]) {
        g.beginFill(x===143?0xffbd49:0xffda82,.91).drawEllipse(x+dx,dy,w,1.7).endFill()
          .beginFill(rice).drawEllipse(x+dx+4,dy,w*.46,1.2).endFill();
      }
    }
  },paper);
  reflection.y=345;
  const light=lamp?game.sprite(g=>g.beginRadialGradientFill(143,314,25,[
    {offset:0,color:0xffed8c,alpha:.84},{offset:1,color:0xffba3b,alpha:0}
  ]).drawCircle(143,314,25).endFill(),paper):undefined;
  game.sprite(g=>{
    g.beginFill(pine,.88).moveTo(34,321).curveTo(61,318,91,339)
      .lineTo(102,338).lineTo(119,347).lineTo(147,351)
      .lineTo(34,356).endFill()
      .beginFill(0x253e37,.74).moveTo(415,319).curveTo(399,319,374,339)
      .lineTo(360,338).curveTo(338,352,298,353).lineTo(415,356).endFill();
    for(const [x,y,h] of [[41,323,15],[48,323,20],[58,325,10],[386,335,16],[396,332,24],[406,325,15]]) {
      g.beginFill(pine).moveTo(x-5,y).lineTo(x-2,y-h*.49).lineTo(x-4,y-h*.4)
        .lineTo(x,y-h).lineTo(x+5,y-h*.37).lineTo(x+2,y-h*.45).lineTo(x+5,y).endFill();
    }
    for(const [x,y,w] of [[58,354,80],[69,351,23],[337,351,53],[362,354,36]]) {
      g.beginFill(rice,.65).drawEllipse(x,y,w,1.25).endFill();
    }
  },paper);
  const branch=inkBranch(game,paper,36,349,.68);
  branch.set(slips);
  branch.tick(0,true);
  const crane=riverCrane(game,paper);
  let settled=false;
  return (unfurled: number, seconds: number, calm: boolean)=>{
    if(settled)return;
    const t=calm?1:unfurled, rest=calm?1:Math.max(0,Math.min(1,seconds/.82));
    const wake=Math.sin(Math.PI*rest)*(1-rest);
    const passing=Math.sin(t*Math.PI);
    haze.x=11*t+6*rest-8;
    reflection.scaleY=1-.38*passing+.34*wake;
    reflection.alpha=.84-.54*passing+.24*wake;
    if(light)light.alpha=.72-.56*passing+.58*wake;
    branch.root.rotation=-2-6*passing+7*wake;
    crane(t,rest);
    settled=rest===1;
  };
}
