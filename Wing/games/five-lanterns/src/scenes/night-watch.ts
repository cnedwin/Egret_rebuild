import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext, WingUiButton } from '@egret/wing/runtime';
import { Gallery, paper } from './board-view.ts';
import { surround } from './surround.ts';
import { glowDisc, rim } from './lights.ts';
import { sceneEffect } from './depth.ts';
import type { Stand } from './stand.ts';
import { openingGuide } from '../tutorial.ts';
import { state } from '../state.ts';
import { cue } from '../sound.ts';
import { lampFlower } from './lantern-ink.ts';
import { unit } from './relay.ts';

// A brush face where the system has one. The list ends in a generic family, so no phone falls back to its own guess.
const brushFace='"KaiTi","STKaiti","Kaiti SC","Kaiti TC","Songti SC",serif';
const nightInk=0x2a1009;
// The lantern in the painting, in shares of its width and height.
const lantern=[.529,.5075] as const;

/** Brass edges follow the control when the toolkit animates a press. */
function lacquer(control: WingUiButton, width: number, primary = false) {
  const button = control.sprite;
  const p = button.graphics.clear();
  const w = width / 2, h = primary ? 31 : 24;
  const plate = (inset: number) => {
    const x = w - inset, y = h - inset;
    p.moveTo(-x + 11, -y).lineTo(x - 11, -y).lineTo(x - 11, -y + 4)
      .lineTo(x, -y + 12).lineTo(x, y - 12).lineTo(x - 11, y - 4)
      .lineTo(x - 11, y).lineTo(-x + 11, y).lineTo(-x + 11, y - 4)
      .lineTo(-x, y - 12).lineTo(-x, -y + 12).lineTo(-x + 11, -y + 4)
      .lineTo(-x + 11, -y);
  };
  p.beginLinearGradientFill(0, -h, 0, h, primary ? [
    {offset:0,color:0xffe5a6},{offset:.6,color:0xffc45e},{offset:1,color:0xd08331}
  ] : [{offset:0,color:0x123c42},{offset:1,color:0x051e24}]);
  plate(0);
  p.endFill().lineStyle(1.5, primary ? 0xffedb6 : 0xc7995c);
  plate(1);
  if (primary) {
    p.lineStyle(1, 0xa75621, .65);
    plate(5);
    for (const sign of [-1, 1]) {
      const edge = sign * (w - 23);
      p.moveTo(edge - 5, 0).lineTo(edge, -5).lineTo(edge + 5, 0)
        .lineTo(edge, 5).lineTo(edge - 5, 0).moveTo(edge - sign * 5, 0).lineTo(edge - sign * 14, 0);
      if (w > 120) p.moveTo(edge - sign * 20, 0).lineTo(sign * 63, 0);
    }
    // The toolkit keeps the pulse child. Match its silhouette to the new plaque.
    for (let i = 0; i < button.numChildren; i++) {
      const halo = button.getChildAt(i);
      if ('graphics' in halo && !('text' in halo)) {
        (halo.graphics as Sprite['graphics']).clear().beginFill(0xfef2bd, .74)
          .moveTo(-w + 18, -h + 7).lineTo(w - 18, -h + 7).lineTo(0, -h + 11).endFill();
      }
    }
  }
  // Keep the brass and animated light out of the input route.
  button.touchChildren = false;
  button.hitArea = { x: -w, y: -h, width, height: h * 2 };
}

/** A folded egret and a line of gold type, like a printer's mark on the scroll. */
function imprint(game: PlayGame, layer: Sprite, zh: boolean) {
  const wing = game.sprite(g => {
    g.beginFill(0xffeab5).moveTo(-17,-10).lineTo(0,0).lineTo(7,-5)
      .lineTo(15,-4).lineTo(8,-3).lineTo(2,4).lineTo(-15,7).lineTo(-7,2).endFill();
    g.beginFill(0xe4ad62).moveTo(-4,-4).lineTo(6,-10).lineTo(1,-1).endFill();
  }, layer);
  wing.x = 48;
  wing.y = 27;
  game.text(zh ? '白鹭引擎 7' : 'EGRET ENGINE 7', {
    x: 71, y: 26, color: 0xffdea3, size: 15, bold: true,
    fontFamily: zh ? brushFace : 'Georgia, serif', align: 'left', baseline: 'middle', layer,
    stroke: 2.5, strokeColor: nightInk
  });
}

/** The entrance projects four actual cells. The arena owns the swap, refill, rewards and save. */
export function nightWatch(game:PlayGame, wing:WingContext, art:Gallery, saved:boolean,
  play:()=>void, start:()=>void, restart:()=>void) {
  const layer=game.sprite(undefined,game.ui);
  const zh=wing.language==='zh';
  const guide=openingGuide();
  const intro=!saved && guide?.type==='swap' && guide.opening;
  const beside=surround(game,art,'keeper-night',layer);
  const painting=art.backdrop(layer,'keeper-night');
  const dusk=game.sprite(undefined,layer);
  // Three groups follow the window: the title its upper edge, the lesson the lantern, the controls its lower edge.
  const head=game.sprite(undefined,layer), air=game.sprite(undefined,layer);
  const lesson=game.sprite(undefined,layer), controls=game.sprite(undefined,layer);
  head.graphics.beginFill(0xbe381f).drawRoundRect(31,54,24,61,6).endFill()
    .lineStyle(1,0xf4ac61).drawRoundRect(34,57,18,55,4)
    .lineStyle(1,0xffd494,.6).moveTo(43,126).lineTo(43,175)
    .lineStyle(0).beginFill(0xffdd8f).drawCircle(43,181,2.4).endFill();
  function text(str:string,x:number,y:number,size:number,color=paper,font=brushFace,to:Sprite=layer,stroke=rim(size)){
    return game.text(str,{x,y,size,color,bold:true,fontFamily:font,align:'center',baseline:'middle',layer:to,
      stroke,strokeColor:nightInk});
  }
  imprint(game, head, zh);
  text('引',43,73,15,paper,brushFace,head,0);text('灯',43,96,15,paper,brushFace,head,0);
  // One soft shadow for the four characters together. In a package that is short of filters their outline remains.
  const heading=game.sprite(undefined,head);
  sceneEffect(heading,{glow:{color:0x050203,alpha:.8,blur:8,strength:1.3,offsetY:5}});
  for(const [i,char] of Array.from('五行照夜').entries())
    text(char,[105,166,87,146][i],[79,109,153,188][i],67,i<2?0xffedbf:0xffcb6f,brushFace,heading,5);
  if (!zh) text('Lanterns of the Five', 113, 240, 18, 0xffe4a8, 'Georgia, serif', head, 4);
  const motes=Array.from({length:21},(_,i)=>game.sprite(g=>g.beginFill(i%2?0xffbc52:0xffedba)
    .drawEllipse(-1,-2,2.5,i%3+2).endFill(),air));
  const flame=game.sprite(g=>glowDisc(g,0,0,118,0xffa63e,.8),air);
  flame.blendMode='add';
  let ember: Sprite | undefined, tip: Sprite | undefined, earth: Sprite | undefined;
  const links: Sprite[] = [];
  const buds: ReturnType<typeof lampFlower>[]=[];
  let firstTouch: number | undefined;
  let instruction: ReturnType<PlayGame['text']> | undefined;
  const push = zh ? '上推火珠' : 'Slide up';
  const tapNext = zh ? '点上方土珠' : 'Tap the tile above';
  if(intro){
    game.sprite(g=>g.beginFill(0x021723,.92).drawRoundRect(116,501,218,62,31).endFill()
      .lineStyle(1.5,0xffd98c).drawRoundRect(116,501,218,62,31)
      .lineStyle(1,0xdbc07a,.64).drawCircle(294,532,26),lesson);
    for (const [i, cell] of [35, 36, 37].entries()) {
      const x = 156 + 69 * i;
      const link = game.sprite(g => {
        g.lineStyle(2, 0xffd98c).drawCircle(0, 0, 24);
        if (i < 2) g.moveTo(24, 0).lineTo(45, 0);
      }, lesson);
      Object.assign(link, {x, y: 532, alpha: 0});
      links.push(link);
      const bud=lampFlower(game,lesson);
      bud.root.x=x; bud.root.y=547; bud.root.visible=false;
      buds.push(bud);
      const token = art.bead(lesson, state.board[cell], x, 532, 46, 46);
      if (i === 2) earth = token;
    }
    tip=game.sprite(g=>g.lineStyle(3,0xfffbca).moveTo(-7,0).lineTo(0,-6).lineTo(7,0)
      .moveTo(0,-6).lineTo(0,8),lesson);
    tip.x=294;
    ember=art.bead(lesson,state.board[45],294,606,54,54);
    instruction = text(push, zh ? 188 : 167, 593, zh ? 25 : 20, 0xffdb85, zh ? brushFace : 'Georgia, serif', lesson, 4);
    text(zh ? '点燃第一盏灯' : 'Light your first lamp', zh ? 188 : 167, 621, 17,
      paper, zh ? game.fontFamily : 'Georgia, serif', lesson, 3.5);
  }else{
    text(saved?(zh?'灯火未熄':'Your watch continues'):(zh?'一夜三关，照船归渡':'Light three lamps before dawn'),225,615,26,0xffdda1,
      zh ? brushFace : 'Georgia, serif', lesson, 4.5);
  }
  lacquer(wing.ui.button(wing.text(saved?'continue':'start'),{x:saved?297:225,y:697,width:saved?224:296,
    height:62,layer:controls,size:26,role:'primary'},start), saved ? 224 : 296, true);
  if(saved)lacquer(wing.ui.button(wing.text('restart'),{x:91,y:697,width:128,layer:controls,role:'secondary'},restart), 128);
  lacquer(wing.ui.button(wing.text('settings'),{x:138,y:759,width:145,height:48,role:'secondary',size:17,layer:controls},()=>wing.settings.open()), 145);
  lacquer(wing.ui.button(wing.text('credits'),{x:312,y:759,width:145,height:48,role:'secondary',size:17,layer:controls},()=>wing.credits()), 145);
  let dragging=false,armed=false,dy=0;
  return {layer,arrange(stand:Stand){
    const {x,y,width,height}=stand.screen, wide=width>452;
    beside(stand);
    // Tall phones show the whole height of the painting. A wide window keeps it on the column.
    painting.place(wide?{x:0,y,width:450,height}:{x,y,width,height},.5,.5);
    const bottom=y+height, from=bottom-339-(stand.foot-800)*.4;
    dusk.graphics.clear().beginLinearGradientFill(0,from,0,bottom,[
      {offset:0,color:0x00181d,alpha:0},{offset:.51,color:0x03171d,alpha:.76},
      {offset:1,color:0x02151c,alpha:.99}]).drawRect(wide?0:x,from,wide?450:width,bottom-from).endFill();
    const at=painting.at(...lantern);
    flame.x=at.x;flame.y=at.y;
    head.y=stand.top+12*stand.open;
    lesson.y=(stand.foot-800)*.62;
    controls.y=stand.foot-800;
  },update(t:number,enabled:boolean){
    const time=game.reducedMotion?0:t;
    flame.alpha=.38+.23*Math.sin(3.4*time);
    for(const [i,s] of motes.entries()){
      const f=(.617*i+time*(.09+.014*(i%5)))%1;
      s.x=flame.x-17+(i*53%241-120)+Math.sin(i+8*f)*15;
      s.y=flame.y+139-f*260;s.alpha=game.reducedMotion?0:.9*Math.sin(f*Math.PI);s.rotation=f*178;
    }
    if(tip)tip.y=574-Math.sin(time*5)*4;
    const {x,pressed,released,down}=game.pointer;
    const k=game.keys,p={x,y:game.pointer.y-lesson.y,pressed,released,down};
    if(!enabled){dragging=armed=false;dy=0;}
    else if(k.pressed('enter','space','pad:a')){start();return;}
    else if(ember){
      if(k.pressed('up','pad:up')){play();return;}
      if(p.pressed){
        if(armed && Math.abs(p.x-294)<36 && Math.abs(p.y-532)<37){play();return;}
        dragging=Math.abs(p.x-294)<37 && Math.abs(p.y-606)<36;
        armed=false;dy=0;
        if(dragging)cue(game,'select');
      }
      if(dragging){
        dy=Math.max(-74,Math.min(4,p.y-606));
        if(p.released){
          dragging=false;
          if(dy<-32 && Math.abs(p.x-294)<68){play();return;}
          armed=Math.abs(p.x-294)<33 && Math.abs(dy)<24;dy=0;
        }else if(!p.down){dragging=false;dy=0;}
      }
    }
    if (ember && earth && tip) {
      // Preview the exchange without spending a move. Release outside to undo it.
      const words = armed ? tapNext : push;
      if (instruction && instruction.text !== words) instruction.text = words;
      const legal = dragging && Math.abs(p.x - 294) < 68;
      const preview = legal ? Math.max(0, -dy / 74) : 0;
      const paired = armed || (legal && dy < -32);
      earth.y = 532 + 74 * preview;
      earth.x = 294 + 25 * Math.sin(Math.PI * preview);
      earth.alpha = armed ? .62 : 1;
      ember.x = 294 - 14 * Math.sin(Math.PI * preview);
      tip.visible = preview < .15;
      for (const link of links) link.alpha = paired ? .95 : preview * .7;
      if(!paired)firstTouch=undefined;
      else {
        firstTouch??=t;
        flame.alpha=.87;
      }
      for(const [i,bud] of buds.entries()){
        const u=paired ? game.reducedMotion?1:unit((t-firstTouch!-(2-i)*.036)/.105) : 0;
        bud.root.visible=u>0;
        if(!u)continue;
        bud.unfold(u);
        bud.root.scaleX=1.18*u;
        bud.root.scaleY=.79*u;
      }
      ember.y = 606 - preview * 74 - (armed ? 6 : 0);
      ember.scaleX=ember.scaleY=armed||dragging?1.16:1+.047*Math.sin(time*5);
    }
  }};
}
