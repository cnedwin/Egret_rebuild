import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext, WingUiButton } from '@egret/wing/runtime';
import { Gallery, paper } from './board-view.ts';
import { openingGuide } from '../tutorial.ts';
import { state } from '../state.ts';
import { cue } from '../sound.ts';
import { lampFlower } from './lantern-ink.ts';
import { unit } from './relay.ts';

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
        (halo.graphics as Sprite['graphics']).clear().beginFill(0xfff2bd, .74)
          .moveTo(-w + 18, -h + 7).lineTo(w - 18, -h + 7).lineTo(0, -h + 11).endFill();
      }
    }
  }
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
    fontFamily: zh ? 'KaiTi, serif' : 'Georgia, serif', align: 'left', baseline: 'middle', layer
  });
}

/** The entrance projects four actual cells. The arena owns the swap, refill, rewards and save. */
export function nightWatch(game:PlayGame, wing:WingContext, art:Gallery, saved:boolean,
  play:()=>void, start:()=>void, restart:()=>void) {
  const layer=game.sprite(undefined,game.ui);
  const zh=wing.language==='zh';
  const guide=openingGuide();
  const intro=!saved && guide?.type==='swap' && guide.opening;
  game.rect(225,400,450,800,0x082330,layer);
  art.picture(layer,'keeper-night',225,400,450,800,'cover');
  game.sprite(g=>{
    g.beginLinearGradientFill(0,461,0,800,[
      {offset:0,color:0x00181d,alpha:0},{offset:.51,color:0x03171d,alpha:.76},
      {offset:1,color:0x02151c,alpha:.99}]).drawRect(0,461,450,339).endFill();
    g.beginFill(0xbe381f).drawRoundRect(31,54,24,61,6).endFill()
      .lineStyle(1,0xf4ac61).drawRoundRect(34,57,18,55,4);
    g.lineStyle(1,0xffd494,.6).moveTo(43,126).lineTo(43,175);
    g.beginFill(0xffdd8f).drawCircle(43,181,2.4).endFill();
  },layer);
  function text(str:string,x:number,y:number,size:number,color=paper,font='KaiTi',to:Sprite=layer){
    return game.text(str,{x,y,size,color,bold:true,fontFamily:font,align:'center',baseline:'middle',layer:to});
  }
  imprint(game, layer, zh);
  text('引',43,73,15);text('灯',43,96,15);
  for(const [i,char] of Array.from('五行照夜').entries()){
    const x=[105,166,87,146][i],y=[79,109,153,188][i];
    text(char,x+2,y+3,65,0x281c14);
    text(char,x,y,65,i<2?0xffedbf:0xffcb6f);
  }
  if (!zh) {
    game.sprite(g => g.beginLinearGradientFill(10,0,218,0,[
      {offset:0,color:0x00272a,alpha:0},{offset:.1,color:0x00272a,alpha:.95},
      {offset:.88,color:0x00272a,alpha:.95},{offset:1,color:0x00272a,alpha:0}
    ]).drawRect(10,225,208,29).endFill(), layer);
    text('Lanterns of the Five', 113, 239, 16, 0xffedbc, 'Georgia');
  }
  const motes=Array.from({length:21},(_,i)=>game.sprite(g=>g.beginFill(i%2?0xffbc52:0xffedba)
    .drawEllipse(-1,-2,2.5,i%3+2).endFill(),layer));
  const flame=game.sprite(g=>g.beginRadialGradientFill(0,0,79,[
    {offset:0,color:0xffffbe,alpha:.65},{offset:.52,color:0xffb049,alpha:.4},
    {offset:1,color:0xff730e,alpha:0}]).drawCircle(0,0,79).endFill(),layer);
  flame.x=238;flame.y=406;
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
      .lineStyle(1,0xdbc07a,.64).drawCircle(294,532,26),layer);
    for (const [i, cell] of [35, 36, 37].entries()) {
      const x = 156 + 69 * i;
      const link = game.sprite(g => {
        g.lineStyle(2, 0xffd98c).drawCircle(0, 0, 24);
        if (i < 2) g.moveTo(24, 0).lineTo(45, 0);
      }, layer);
      Object.assign(link, {x, y: 532, alpha: 0});
      links.push(link);
      const bud=lampFlower(game,layer);
      bud.root.x=x; bud.root.y=547; bud.root.visible=false;
      buds.push(bud);
      const token = art.bead(layer, state.board[cell], x, 532, 46, 46);
      if (i === 2) earth = token;
    }
    tip=game.sprite(g=>g.lineStyle(3,0xfffbca).moveTo(-7,0).lineTo(0,-6).lineTo(7,0)
      .moveTo(0,-6).lineTo(0,8),layer);
    tip.x=294;
    ember=art.bead(layer,state.board[45],294,606,54,54);
    instruction = text(push, zh ? 188 : 167, 595, zh ? 22 : 18, 0xffdb85, zh ? 'KaiTi' : 'Georgia');
    text(zh ? '点燃第一盏灯' : 'Light your first lamp', zh ? 188 : 167, 619, 16,
      paper, zh ? 'Microsoft YaHei' : 'Georgia');
  }else{
    text(saved?(zh?'灯火未熄':'Your watch continues'):(zh?'一夜三关，照船归渡':'Light three lamps before dawn'),225,615,24,0xffdda1);
  }
  const controls=game.sprite(undefined,layer);
  lacquer(wing.ui.button(wing.text(saved?'continue':'start'),{x:saved?297:225,y:697,width:saved?224:296,
    height:62,layer:controls,size:26,role:'primary'},start), saved ? 224 : 296, true);
  if(saved)lacquer(wing.ui.button(wing.text('restart'),{x:91,y:697,width:128,layer:controls,role:'secondary'},restart), 128);
  lacquer(wing.ui.button(wing.text('settings'),{x:138,y:759,width:145,height:48,role:'secondary',size:17,layer:controls},()=>wing.settings.open()), 145);
  lacquer(wing.ui.button(wing.text('credits'),{x:312,y:759,width:145,height:48,role:'secondary',size:17,layer:controls},()=>wing.credits()), 145);
  let dragging=false,armed=false,dy=0;
  return {layer,update(t:number,enabled:boolean){
    const time=game.reducedMotion?0:t;
    flame.alpha=.38+.23*Math.sin(3.4*time);
    for(const [i,s] of motes.entries()){
      const f=(.617*i+time*(.09+.014*(i%5)))%1;
      s.x=221+(i*53%241-120)+Math.sin(i+8*f)*15;
      s.y=545-f*260;s.alpha=game.reducedMotion?0:.9*Math.sin(f*Math.PI);s.rotation=f*178;
    }
    if(tip)tip.y=574-Math.sin(time*5)*4;
    const k=game.keys,p=game.pointer;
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
