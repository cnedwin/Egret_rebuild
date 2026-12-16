import type { Graphics, PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { content } from '../data.ts';
import { clamp, paperImpact, smooth, type Rhythm } from '../paper-beats.ts';
import { isOriginalPrint, mountPrint } from './prints.ts';
import { cinnabar, cut, cutRed, gilt, lake, ochre, pin, rice, rosette, soot } from './paper-cuts.ts';

// 纸台只有左右按钮之间的一掌宽。印本保留五官、执灯手和原生动作，
// 另一边从肩、袖到手腕分开缀纸，迎风的发带在肩后反向收放。
export function makeKeeper(game:PlayGame,w:WingContext,fallbackDraw:(g:Graphics)=>void){
  const {hero,rules}=content;
  const he=hero.slot==='hero-he',bang=hero.slot==='hero-bang',rong=hero.slot==='hero-rong';
  const original=(he||bang||rong) && isOriginalPrint(w,hero.slot);
  const root=pin(game,game.world,rules.originX,rules.originY+6);
  const body=pin(game,root,0,-24);
  const silk=original&&he?pin(game,body,-10,-37,g=>{
    // 反领的两条燕尾，中间留出靛色的剪口。
    g.lineStyle(1.6,soot).beginFill(he?cinnabar:ochre).moveTo(0,-4)
      .curveTo(-12,-9,-20,2).curveTo(-24,6,-30,2)
      .lineTo(-26,10).lineTo(-29,15).curveTo(-15,16,-13,2).lineTo(0,4).lineTo(0,-4).endFill();
    g.lineStyle(1.15,rice).moveTo(-3,-2).curveTo(-12,-6,-20,5).lineTo(-26,7);
    cut(g,cutRed,[-4,0,-10,13,-18,20,-10,19,-9,23,-4,14,2,4],gilt,1);
    rosette(g,-19,7,3.3,gilt,cutRed);
  }):undefined;
  // 背光的肩膀和宽袖连成暗边，人物不靠光晕描边。
  if(original)pin(game,body,0,0,g=>{
    g.lineStyle(0).beginFill(soot,.94).moveTo(-28,30).curveTo(-25,10,-30,4)
      .lineTo(-20,-15).curveTo(-24,-32,-9,-39).lineTo(6,-41)
      .curveTo(19,-40,21,-24).lineTo(19,-14).lineTo(29,25)
      .lineTo(22,32).lineTo(-28,30).endFill();
  });
  const actor=mountPrint(game,w,hero.slot,{layer:body,x:0,y:0,width:76,height:99,
    role:'player',fallbackDraw});
  const costume=original?mountCostume():undefined;
  function mountCostume(){
    const edge=he?cinnabar:bang?gilt:cutRed;
    const cloth=he?rice:bang?cinnabar:ochre;
    const arm=pin(game,body,-7,bang?-15:rong?-17:-12,g=>{
      g.lineStyle(1.5,soot).beginFill(cloth).moveTo(-3,-4).curveTo(-9,-2,-10,6)
        .lineTo(-16,16).curveTo(-14,24,-5,23).lineTo(4,16).lineTo(6,10)
        .curveTo(4,-1,-3,-4).endFill();
      cut(g,edge,[-14,15,-9,9,-4,5,-8,14,-12,19],edge,.6);
      g.lineStyle(1.4,edge).moveTo(-14,18).curveTo(-10,23,-6,22).lineTo(3,15);
      cut(g,he?cutRed:lake,[-6,19,-3,14,2,9,6,9,6,15,1,21],gilt,1);
      rosette(g,-7,12,4.1,edge,rice);
    });
    const grip=pin(game,arm,bang?-9:rong?8:3,bang?15:rong?4:11);
    const stick=pin(game,grip,0,0,g=>{
      g.lineStyle(4,soot).moveTo(0,2).lineTo(0,-22)
        .lineStyle(1.9,rice).moveTo(0,2).lineTo(0,-22);
      g.lineStyle(1.3,soot).beginFill(cinnabar).drawCircle(0,-22,4.5).endFill();
      g.lineStyle(1,gilt).moveTo(-3,-21).lineTo(2,-24);
      cut(g,cutRed,[0,-17,-5,-15,-3,-12,-1,-15,3,-14],gilt,.8);
    });
    const fist=pin(game,grip,0,0,g=>{
      g.lineStyle(1.15,soot).beginFill(0xffc884).drawEllipse(-4,-4,9,8).endFill();
      g.lineStyle(1,cutRed).moveTo(0,-2).lineTo(4,-1).moveTo(1,1).lineTo(4,2);
    });
    // 缀禾的掌花、闻梆的听筒口和婆婆的灯穗分别落在原画的着力点。
    const hand=pin(game,body,he?25:bang?29:25,he?-37:bang?-40:-32,g=>{
      if(he){
        for(let i=0;i<8;i++){
          const a=i*Math.PI/4,x=Math.cos(a),y=Math.sin(a),r=i%2?8:12;
          cut(g,i%2?gilt:cinnabar,[x*2,y*2,5*x-2*y,5*y+2*x,r*x,r*y,5*x+2*y,5*y-2*x],gilt,.9);
        }
        rosette(g,0,0,5.6,rice,ochre);
      }else if(bang){
        g.lineStyle(2,gilt).beginFill(soot).drawEllipse(-6,-8,12,16).endFill();
        rosette(g,0,0,5,ochre,rice);
      }else if(rong){
        cut(g,cinnabar,[0,10,-4,21,0,19,3,22,2,13],gilt,1);
        rosette(g,0,9,4,gilt,cutRed);
      }
    });
    return {arm,stick,fist,hand};
  }
  let release=1,strike=1,applause=3,draw=0,turn=0,charge=0;
  function update(dt:number,time:number,angle:number,pull:number,r:Rhythm){
    const reduced=game.reducedMotion;
    const follow=1-Math.exp(-18*dt);
    draw+=(clamp(pull)-draw)*follow;
    turn+=(angle/Math.max(1,rules.maxAngle)-turn)*follow;
    const aim=reduced?0:turn, brace=reduced?0:draw;
    const fire=reduced?0:paperImpact(release);
    const beat=reduced?0:paperImpact(strike);
    const flourish=reduced?0:smooth(applause/.2)*(1-smooth((applause-.36)/.68));
    const air=reduced?0:Math.sin(time*2.45);
    // 松开与回收慢半拍。读档首帧直接用当前响数，敲击期间由腕部接管。
    charge=reduced||!dt||r.locked?r.tension:charge+(r.tension-charge)*follow;
    const tension=reduced?0:charge;
    const fall=smooth(strike/.09);
    const lift=reduced?0:tension+(1-fall);
    root.rotation=aim*(3+brace*2)-fire*4.5+beat*2.5;
    root.x=rules.originX+aim;
    body.y=-24+brace*3+fire*5+beat*4-flourish*4+air*1.1;
    body.scaleY=1-.065*fire-.039*brace-.058*beat+.045*flourish;
    body.scaleX=1+.034*fire+.029*beat;
    if(costume){
      const {arm,stick,fist,hand}=costume;
      arm.rotation=air*3+brace*20+fire*17+lift*(bang?20:34)-beat*fall*26+flourish*23;
      if(silk){
        silk.rotation=66+air*5-aim*3+brace*9+flourish*11+
          (reduced?0:paperImpact(release-.05)*14-paperImpact(strike-.06)*9);
        silk.scaleX=.78+.09*brace+.15*flourish;
        silk.scaleY=.60;
      }
      const bloom=1+.2*brace+.12*tension+.2*flourish;
      hand.rotation=he?aim*14+brace*32-fire*27+flourish*65:rong?air*4+fire*16:0;
      hand.scaleX=hand.scaleY=bloom;
      const raised=charge>.15&&!r.locked&&strike>=.32;
      stick.visible=raised || (!reduced && strike<.32);
      // 先抬肘再扣腕，击后回到袖内。锁定读档不会触发这段敲击。
      fist.visible=stick.visible;
      const windup=bang?-11:-48;
      stick.rotation=(raised?windup+12*(1-charge):windup+(103-windup)*fall+beat*23*fall)-arm.rotation*.36;
      stick.scaleY=raised?.68+.32*charge:1-smooth((strike-.14)/.18);
    }
    release+=dt;strike+=dt;applause+=dt;
  }
  return {
    update,
    launch(){release=0;strike=1;applause=3;draw=0;charge=0;w.act(actor,'attack');},
    beat(){strike=0;charge=0;},
    salute(){applause=Math.min(0,strike-.14);}
  };
}
