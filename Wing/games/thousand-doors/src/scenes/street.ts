import { gateMark } from './gate-mark.ts';
import { hangPicture } from './still-prints.ts';
import type { Graphics, PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { content } from '../data.ts';
import { H, W } from '../stage.ts';
import { acrossScreen, head, page } from './screen-fit.ts';

export const ink = 0x172235;
export const cream = 0xfff0cf;
export const gold = 0xffca63;
/** The dark edge of light words. */
export const edge = 0x0a1120;
/** The one family of every game label; the plaque's title alone is set in a display face. */
// Microsoft YaHei first, as the game was drawn with it, then the Chinese sans faces of other systems, so that a phone
// without it still shows a sans face rather than the browser's default.
export const uiFont = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif';
export const theme = {
  palette: { primary: 0xffc441, onPrimary: 0x491407, secondary: 0x284055, onSecondary: cream,
    danger: 0xa92c38, onDanger: 0xfff5de, surface: ink, onSurface: cream, muted: 0xc8b99f },
  font: {display:40, title:30, body:21, caption:18}, radius:9,
  height:{primary:76,secondary:64,text:64}
};

/** Light words lie on a picture or on a dark board, and wear a dark edge there; ink on paper needs none. A native app
 * draws the edge of words but not their shadow, so what must be read never relies on a shadow. The width is a whole
 * number of half units. */
export function edgeOf(color:number,size:number) {
  const light=.3*(color>>16)+.59*(color>>8&255)+.11*(color&255)>130;
  return light?{stroke:Math.min(4,Math.max(1.5,Math.round(size*.16)/2)),strokeColor:edge}:{};
}

/** `readout` is for a number that changes in play: it shows the old digits until the new ones are drawn. */
export function label(game:PlayGame,words:string,x:number,y:number,size:number,color=cream,bold=false,
    layer:Sprite=page(game),readout=false) {
  size=Math.max(size,theme.font.caption);
  return game.text(words,{x,y,size,color,bold,layer,align:'center',baseline:'middle',fontFamily:uiFont,
    retainLastText:readout,...edgeOf(color,size)});
}

/** A small lacquered board: deep indigo, darker towards its foot, with a gold rim and a hairline inside it. */
export function board(g:Graphics,x:number,y:number,width:number,height:number,corner=16,alpha=.95) {
  return g.lineStyle(1.8,0xcf9a52,.95).beginLinearGradientFill(0,y,0,y+height,[
    {offset:0,color:0x2c435f,alpha},{offset:.45,color:0x18263c,alpha},{offset:1,color:0x0b1322,alpha}
  ]).drawRoundRect(x,y,width,height,corner).endFill()
    .lineStyle(1,0xffe3a6,.24).drawRoundRect(x+3.5,y+3.5,width-7,height-7,Math.max(2,corner-5)).lineStyle();
}

const plates={
  gold:{rim:0xfff0b4,line:2,face:[0xffe391,0xffc441,0xe7952b]},
  chosen:{rim:0xffdc8c,line:2.4,face:[0xc4532f,0x8a2f26,0x4e191d]},
  lacquer:{rim:0x8f6a45,line:1.4,face:[0x2d425d,0x18253a,0x0c1423]},
  unlit:{rim:0x8a7556,line:1.4,face:[0x5b5348,0x453d38,0x302b2c]}
};
/** What a finger presses: a plate with the light on its upper edge. Gold is the one action of a page, red what is chosen,
 * dark lacquer the rest, and an unlit plate cannot act now. */
export function plate(g:Graphics,tone:keyof typeof plates,x:number,y:number,width:number,height:number,corner=16) {
  const {rim,line,face}=plates[tone];
  return g.lineStyle(line,rim).beginLinearGradientFill(0,y,0,y+height,face.map((color,i)=>({offset:i/2,color})))
    .drawRoundRect(x,y,width,height,corner).endFill().lineStyle();
}

/** An inset woodblock frame. The notched corners remain crisp over either backdrop. */
export function cartouche(game:PlayGame,x:number,y:number,w:number,h:number,layer:Sprite=page(game)) {
  const shape=game.sprite(g=>{
    const a=w/2,b=h/2;
    g.beginLinearGradientFill(0,-b,0,b,[
      {offset:0,color:0x263a54,alpha:.97},{offset:Math.min(.5,60/h),color:0x17243a,alpha:.97},{offset:1,color:0x0b1322,alpha:.98}
    ]).lineStyle(1.5,0xca9650).moveTo(-a+8,-b).lineTo(a-8,-b)
      .lineTo(a,-b+8).lineTo(a,b-8).lineTo(a-8,b).lineTo(-a+8,b).lineTo(-a,b-8)
      .lineTo(-a,-b+8).lineTo(-a+8,-b).endFill();
    for(const sx of [-1,1]) for(const sy of [-1,1]) {
      g.lineStyle(2,0xb9713f).moveTo(sx*(a-22),sy*(b-5)).lineTo(sx*(a-10),sy*(b-5))
        .lineTo(sx*(a-5),sy*(b-10)).lineTo(sx*(a-5),sy*(b-20));
    }
  },layer);
  shape.x=x;shape.y=y;
  return shape;
}

/** A light about (0, 0): one colour, strongest in the middle, and so faint towards the edge that none is seen. It costs
 * little more than a hundred triangles at any size. A light that also changes its colour on the way out is cut into three
 * times as many rings. */
export function glowing(g:Graphics,color:number,strength:number,across:number,down=across) {
  return g.beginRadialGradientFill(0,0,across,[
    {offset:0,color,alpha:strength},{offset:.32,color,alpha:strength*.58},{offset:.66,color,alpha:strength*.16},{offset:1,color,alpha:0}
  ],down).drawEllipse(-across,-down,2*across,2*down).endFill();
}

/** Light that stands around a plate, `reach` wide: even along its sides and round at its corners. */
export function aura(g:Graphics,color:number,strength:number,x:number,y:number,width:number,height:number,reach:number) {
  const inset=10,far=reach+inset,left=x+inset,right=x+width-inset,top=y+inset,foot=y+height-inset;
  const fade=[{offset:0,color,alpha:strength},{offset:.5,color,alpha:strength*.42},{offset:1,color,alpha:0}];
  for(const [cx,side] of [[left,-1],[right,1]] as const) {
    for(const [cy,up] of [[top,-1],[foot,1]] as const)
      g.beginRadialGradientFill(cx,cy,far,fade).drawRect(side<0?cx-far:cx,up<0?cy-far:cy,far,far).endFill();
    g.beginLinearGradientFill(cx,0,cx+side*far,0,fade).drawRect(side<0?cx-far:cx,top,far,foot-top).endFill();
  }
  for(const [cy,up] of [[top,-1],[foot,1]] as const)
    g.beginLinearGradientFill(0,cy,0,cy+up*far,fade).drawRect(left,up<0?cy-far:cy,right-left,far).endFill();
  return g;
}

/** Light in the street. It is added to what lies under it, so the paving itself grows brighter, as beside a lamp, and it
 * takes none of the few filters that a frame may have. */
export function lampLight(game:PlayGame,layer:Sprite,x:number,y:number,across:number,down:number,strength:number,color=0xff9a3c) {
  const light=game.sprite(g=>glowing(g,color,strength,across,down),layer);
  light.blendMode='add';
  light.x=x;light.y=y;
  return light;
}

/** The night outside the picture: it deepens from the edges of the stage to those of the screen. */
function dusk(g:Graphics,x:number,y:number,width:number,height:number) {
  const right=x+width,bottom=y+height;
  const night=[{offset:0,color:0x060c18,alpha:0},{offset:.35,color:0x060c18,alpha:.5},{offset:1,color:0x04070f,alpha:.92}];
  g.lineStyle();
  if(y<0) g.beginLinearGradientFill(0,0,0,y,night).drawRect(x,y,width,-y).endFill();
  if(bottom>H) g.beginLinearGradientFill(0,H,0,bottom,night).drawRect(x,H,width,bottom-H).endFill();
  if(x<-12) g.beginLinearGradientFill(0,0,x,0,night).drawRect(x,y,-x,height).endFill();
  if(right>W+12) g.beginLinearGradientFill(W,0,right,0,night).drawRect(W,y,right-W,height).endFill();
}

/** The street of the arena in play. The lamps and the walls of the rules have their places on this picture, so it always
 * lies on the stage as it is. Where the screen is longer or wider, its mirror images go on above, below and beside it. */
function hangStreet(game:PlayGame,wing:WingContext) {
  const id=content.arena.slot;
  for(const [dx,dy] of [[0,-1],[0,1],[-1,0],[1,0],[-2,0],[2,0],[0,0]]) {
    const bay=hangPicture(game,wing,id,game.world,W,H);
    bay.x=W/2+dx*W;bay.y=H/2+dy*H;
    bay.scaleX=dx%2?-1:1;bay.scaleY=dy?-1:1;
  }
  // Night ink pushes the lantern market into the distance. Live paper actors are mounted above it. It is deepest behind
  // the readouts and the controls, and lets the lamps in between shine.
  const night=acrossScreen(game,game.world,({graphics:g},x,y,width,height)=>{
    const foot=y+height;
    g.beginFill(0x071424,.27).drawRect(x,y,width,height).endFill()
      .beginLinearGradientFill(0,y,0,150,[{offset:0,color:0x050b17,alpha:.72},{offset:1,color:0x050b17,alpha:0}])
      .drawRect(x,y,width,150-y).endFill()
      .beginLinearGradientFill(0,600,0,foot,[{offset:0,color:0x050b17,alpha:0},{offset:1,color:0x050b17,alpha:.66}])
      .drawRect(x,600,width,foot-600).endFill();
    dusk(g,x,y,width,height);
  });
  wing.tag(night,{role:'scenery',id:'night-ink'});
}

/** The picture behind a page of the interface. It fills a screen of any shape and is out of focus, and the page is read
 * before it. A page over the shop shows it sharp: there the picture is the shop itself. */
export function hangBackdrop(game:PlayGame,wing:WingContext,id:string,sharp=false) {
  const mount=game.sprite(undefined,game.world);
  const bays=[-1,1,0].map(side=>{
    const bay=hangPicture(game,wing,id,mount,W,H);
    bay.scaleX=side?-1:1;
    return {bay,side};
  });
  acrossScreen(game,game.world,({graphics:g},x,y,width,height)=>{
    // A screen that is held upright is covered whole; a wide one goes on with the mirror images.
    const upright=width/height<.8,size=upright?Math.max(width/W,height/H):height/H;
    mount.x=x+width/2;mount.y=y+height/2;
    mount.scaleX=mount.scaleY=size;
    for(const {bay,side} of bays) {bay.x=side*W;bay.visible=!side||!upright;}
    g.beginFill(0x081525,sharp?.34:.42).drawRect(x,y,width,height).endFill();
    if(!upright) dusk(g,x,y,width,height);
  });
  if(!sharp) mount.renderEffect={blurRadius:6};
}

/** The sign of the game, above the street. Its words change with the language and are not part of the picture. */
export function hangSign(game:PlayGame,wing:WingContext) {
  const zh=wing.language==='zh';
  const sign=game.sprite(undefined,head(game));
  sign.x=W/2;sign.y=47;
  if(wing.scenes.current==='title') {
    lampLight(game,sign,0,2,210,78,.34);
    gateMark(game,wing);
  }
  hangPicture(game,wing,'title-plaque',sign,255,84);
  game.text(wing.text('title'),{x:0,y:0,layer:sign,size:zh?39:24,fontFamily:zh?'"KaiTi", "STKaiti", "Kaiti SC", serif':'Georgia, "Times New Roman", serif',
    bold:true,align:'center',baseline:'middle',color:cream,stroke:zh?2.5:2,strokeColor:0x4d0c0a});
  return sign;
}

export function drawStreet(game:PlayGame,wing:WingContext) {
  hangStreet(game,wing);
  // The lanterns of the market light the gate and the first rows.
  lampLight(game,game.world,W/2,236,300,150,.2);
}
