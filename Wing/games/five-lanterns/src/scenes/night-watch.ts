import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { Gallery, paper } from './board-view.ts';
import { openingGuide } from '../tutorial.ts';
import { state } from '../state.ts';
import { cue } from '../sound.ts';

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
  text('引',43,73,15);text('灯',43,96,15);
  for(const [i,char] of Array.from('五行照夜').entries()){
    const x=[105,166,87,146][i],y=[79,109,153,188][i];
    text(char,x+2,y+3,65,0x281c14);
    text(char,x,y,65,i<2?0xffedbf:0xffcb6f);
  }
  if(!zh)text('Lanterns of the Five',119,240,18,0xffedbc,'Georgia');
  const motes=Array.from({length:21},(_,i)=>game.sprite(g=>g.beginFill(i%2?0xffbc52:0xffedba)
    .drawEllipse(-1,-2,2.5,i%3+2).endFill(),layer));
  const flame=game.sprite(g=>g.beginRadialGradientFill(0,0,79,[
    {offset:0,color:0xffffbe,alpha:.65},{offset:.52,color:0xffb049,alpha:.4},
    {offset:1,color:0xff730e,alpha:0}]).drawCircle(0,0,79).endFill(),layer);
  flame.x=238;flame.y=406;
  let ember:Sprite|undefined,tip:Sprite|undefined;
  if(intro){
    game.sprite(g=>g.beginFill(0x021723,.92).drawRoundRect(116,501,218,62,31).endFill()
      .lineStyle(1.5,0xffd98c).drawRoundRect(116,501,218,62,31)
      .lineStyle(1,0xdbc07a,.64).drawCircle(294,532,26),layer);
    for(const [i,cell] of [35,36,37].entries())art.bead(layer,state.board[cell],156+69*i,532,46,46);
    tip=game.sprite(g=>g.lineStyle(3,0xfffbca).moveTo(-7,0).lineTo(0,-6).lineTo(7,0)
      .moveTo(0,-6).lineTo(0,8),layer);
    tip.x=294;
    ember=art.bead(layer,state.board[45],294,606,54,54);
    text(zh?'上推火珠':'Slide up',196,595,22,0xffdb85,zh?'KaiTi':'Georgia');
    text(zh?'点燃第一盏灯':'Light your first lamp',195,619,16,paper,zh?'Microsoft YaHei':'Georgia');
  }else{
    text(saved?(zh?'灯火未熄':'Your watch continues'):(zh?'一夜三关，照船归渡':'Light three lamps before dawn'),225,615,24,0xffdda1);
  }
  const controls=game.sprite(undefined,layer);
  wing.ui.button(wing.text(saved?'continue':'start'),{x:saved?297:225,y:697,width:saved?224:296,
    height:62,layer:controls,size:26,role:'primary'},start);
  if(saved)wing.ui.button(wing.text('restart'),{x:91,y:697,width:128,layer:controls,role:'secondary'},restart);
  wing.ui.button(wing.text('settings'),{x:138,y:767,width:145,height:48,role:'secondary',size:17,layer:controls},()=>wing.settings.open());
  wing.ui.button(wing.text('credits'),{x:312,y:767,width:145,height:48,role:'secondary',size:17,layer:controls},()=>wing.credits());
  if(!saved)game.sprite(g=>g.lineStyle(1,0xffeabc).drawRoundRect(81,670,288,54,13)
    .beginFill(0x914721).drawCircle(106,697,3).drawCircle(344,697,3).endFill(),layer);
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
    if(ember){
      ember.y=606+dy-(armed?6:0);
      ember.scaleX=ember.scaleY=armed||dragging?1.16:1+.047*Math.sin(time*5);
    }
  }};
}
