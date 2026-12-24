import type { Graphics, PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { content } from '../data.ts';
import { state, type Enemy } from '../state.ts';
import { clamp, paperImpact, smooth, type Rhythm } from '../paper-beats.ts';
import { isOriginalPrint, mountPrint } from './prints.ts';
import { celadon, cinnabar, cut, cutRed, gilt, lake, ochre, pin, rice, rosette, soot } from './paper-cuts.ts';

// 半张纸样，穿孔在 (0,0)。左右翻印，外缘留在本列，朝内的一刀露出折痕。
function fitting(g:Graphics,slot:string){
  switch(slot){
    case 'imp-j':
      // 相背双签角。根部阔、尖端内卷，朱砂阴面在转折时露出。
      g.lineStyle(1.7,soot).beginFill(gilt).moveTo(-5,2)
        .curveTo(3,-5,-2,-14).curveTo(10,-9,6,-2)
        .lineTo(3,3).lineTo(-5,2).endFill();
      cut(g,rice,[-4,1,0,-4,0,-11,4,-6,2,-1],rice,.5);
      cut(g,cinnabar,[1,1,6,-6,5,-1,3,2],cutRed,.75);
      g.lineStyle(1.3,cutRed).moveTo(0,-6).lineTo(6,-7);
      cut(g,cutRed,[-5,0,6,0,3,5,-4,4],gilt,1);
      break;
    case 'imp-x':
      cut(g,cutRed,[-6,-2,4,-3,5,4,10,8,5,12,-5,9,-1,5]);
      cut(g,rice,[-5,1,4,1,1,6,9,6,6,10,-4,8,0,4],gilt,1);
      g.lineStyle(2,cinnabar).moveTo(0,7).lineTo(5,8);
      break;
    case 'imp-s':
      cut(g,lake,[-5,-2,3,-5,9,5,5,4,9,13,4,11,8,20,-4,16,-6,7]);
      for(let i=0;i<3;i++)cut(g,i===1?celadon:gilt,[-4,i*5,3,i*5-2,6,i*5+3,0,i*5+2,-4,i*5+4],soot,.95);
      break;
    case 'imp-g':
      g.lineStyle(4.7,soot).moveTo(0,0).lineTo(-7,11)
        .lineStyle(2.1,gilt).moveTo(0,0).lineTo(-7,11)
        .lineStyle(1.4,soot).beginFill(cinnabar).drawCircle(-7,11,3.4).endFill();
      break;
    case 'imp-l':
      g.lineStyle(2.2,cutRed).moveTo(0,0).curveTo(7,9,3,17).curveTo(-1,21,0,11);
      g.lineStyle(1,rice).moveTo(-1,0).curveTo(6,9,2,17);
      cut(g,celadon,[-2,4,1,-8,4,-4,1,6]);
      g.lineStyle(1,soot).drawCircle(1,-4,1.4);
      break;
    case 'imp-t':
      cut(g,cutRed,[-8,-6,2,-8,4,-6,4,12,-5,10,-8,12],gilt,1.4);
      cut(g,cinnabar,[-6,-4,2,-5,2,8,-6,7],soot,1);
      g.lineStyle(1.7,rice).drawCircle(-3,2,2.8);
      break;
    case 'boss-plaque':
      cut(g,cutRed,[-9,-6,7,-6,14,-2,10,2,10,14,7,17,4,11,4,3,-9,3]);
      g.lineStyle(1.7,gilt).moveTo(-9,0).lineTo(5,0).lineTo(10,-2);
      rosette(g,6,5,4,rice,cutRed);
      break;
    case 'boss-pleat':
      cut(g,cinnabar,[-6,11,-11,-17,-2,-21,5,-15,11,-11,8,5,-2,14]);
      cut(g,cutRed,[-4,10,-9,-16,-3,-19,-2,10],gilt,1.2);
      cut(g,ochre,[-2,9,3,-14,8,-9],rice,.8);
      rosette(g,-2,-8,4.6,gilt,cutRed);
      break;
    case 'boss-ring':
      g.lineStyle(6,soot).drawCircle(0,7,7).lineStyle(3.7,gilt).drawCircle(0,7,7);
      g.lineStyle(1.3,rice).moveTo(-5,6).curveTo(-4,1,2,1);
      cut(g,ochre,[-5,-1,0,-6,5,-1,1,4,-2,4]);
      break;
  }
  g.lineStyle(1,soot).beginFill(gilt).drawCircle(0,0,2.25).endFill()
    .lineStyle(0).beginFill(rice).drawCircle(-.52,-.61,.88).endFill();
}

function stare(g:Graphics){
  // 两刀墨线留出杏仁眼；鼓落时眉眼一起压紧。
  for(const s of [-1,1]){
    cut(g,soot,[s*1,-.5,s*7,-4.4,s*11,-4.8,s*9,1,s*6,3,s*2,2],cutRed,1.05);
    cut(g,rice,[s*2,0,s*8,-2,s*7,1.2,s*4,1.6],rice,.6);
    g.lineStyle(0).beginFill(soot).drawCircle(s*4.7,.1,1.47).endFill();
    g.lineStyle(1.5,gilt).moveTo(s*1,-2).lineTo(s*6,-5.3).lineTo(s*10,-6);
  }
}

const mounts:Record<string,[number,number]>={
  'imp-j':[9,-15],'imp-x':[9,12],'imp-s':[11,-5],'imp-g':[15,-5],
  'imp-l':[12,-8],'imp-t':[10,3],
  'boss-plaque':[24,-29],'boss-pleat':[23,-10],'boss-ring':[10,-23]
};

export function makePuppet(game:PlayGame,w:WingContext,root:Sprite,e:Enemy,index:number,
  fallbackDraw:(g:Graphics)=>void){
  const def=content.enemies[e.kind],slot=def.slot,boss=!!content.bosses[e.kind];
  const foot=boss?25:19;
  // 格位与血条都在 root，只有穿线的内层绕脚底屈伸。
  const joint=pin(game,root,0,foot);
  const print=pin(game,joint,0,-foot);
  const actor=mountPrint(game,w,slot,{layer:print,x:0,y:boss?-5:0,width:boss?75:44,
    height:boss?72:50,role:boss?'boss':'enemy',id:e.id,fallbackDraw});
  const original=isOriginalPrint(w,slot);
  const pinAt=original?mounts[slot]:undefined;
  const pair=pinAt?[-1,1].map(s=>{
    const part=pin(game,print,s*pinAt[0],pinAt[1],g=>fitting(g,slot));
    part.scaleX=s;
    return part;
  }):[];
  const eyes=original && (slot==='imp-j'||slot==='imp-x'||slot==='imp-s'||slot==='imp-g')
    ?pin(game,print,slot==='imp-j'?-1.6:0,slot==='imp-g'?-9:-5,stare):undefined;
  const bell=original && slot==='imp-j'?pin(game,print,-1,4,g=>{
    cut(g,lake,[-4,-1,0,2,5,-1,4,3,0,6,-4,3],gilt,1);
    g.lineStyle(1,soot).beginFill(gilt).drawCircle(0,5.6,3.7).endFill();
    g.lineStyle(1.35,cutRed).moveTo(0,6).lineTo(0,9);
  }):undefined;
  const scar=original?pin(game,print,0,0,g=>{
    const x=boss?18:10;
    cut(g,cutRed,[x,-13,x-7,-5,x-3,-4,x-7,6,x+1,-4,x-3,-6],rice,1.1);
  }):undefined;
  if(scar)scar.visible=false;

  let age=1,weight=0,brace=0,damage=0,open=0,torn=false,folded=false;
  let step=0,call=false,row=e.row;
  const bias=index%2===0?1:-1;
  function sync(enemy:Enemy){
    row=enemy.row;
    folded=enemy.shell==='folded';
    damage=1-clamp(enemy.hp/Math.max(1,enemy.maxHp));
    const lostArmor=def.armor?1-clamp(enemy.armor/def.armor):0;
    open=folded?0:enemy.shell==='broken'?1:lostArmor;
    torn=!folded && (damage>=.5 || enemy.armorBrokenTurn===state.turn);
    step=enemy.intent?.kind==='step'?Math.sign(enemy.intent.col-enemy.col):0;
    call=!!enemy.intent;
  }
  sync(e);
  function struck(amount:number){
    age=0;
    weight=.63+.37*clamp(amount/Math.max(1,e.maxHp*.5));
  }
  function pose(t:number,dt:number,r:Rhythm,air?:number){
    const reduce=game.reducedMotion, carried=air!==undefined;
    // 规则一次结算全排，裂痕和动作则要等金线抵达每一列。
    if(carried && air<0 && !reduce)return;
    if(scar)scar.visible=torn;
    const hit=reduce?0:carried?paperImpact(air):paperImpact(age)*weight;
    const turn=reduce?0:carried?smooth((air-.03)/.16)*(1-smooth((air-.44)/.37)):0;
    const beat=2.85*t+index*.93;
    const idle=reduce||folded||carried?0:Math.sin(beat);
    const target=r.row===row?(r.locked?1:.27):0;
    if(!carried)brace=reduce?target:brace+(target-brace)*(1-Math.exp(-dt*19));
    else if(air>=0)brace=0;
    const aim=reduce?0:step*3.9;
    const squeeze=(boss?.15:.235)*hit+brace*.108;
    joint.scaleY=1-squeeze+(boss?.018:.065)*turn-(folded?.09:0);
    joint.scaleX=1+squeeze*.36-.075*turn;
    joint.y=foot+(folded?2:0)-(reduce?0:Math.max(0,idle)*(boss?.9:2.2));
    joint.rotation=idle*(boss?1:2)+hit*bias*(boss?4:5)-aim+brace*bias*1.5;
    if(eyes)eyes.scaleY=1-.72*Math.max(0,hit)-.32*brace;
    if(bell)bell.rotation=-idle*9+bias*(turn*48+hit*23);
    for(let i=0;i<pair.length;i++){
      const s=i===0?-1:1,part=pair[i];
      let angle=0;
      switch(slot){
        case 'imp-j':
          angle=idle*5+brace*18+hit*29-turn*31+damage*(i?3:17);
          part.x=s*(9-2.4*brace-3*Math.max(hit,0));
          part.scaleY=1-.23*brace-.25*Math.max(hit,0);
          break;
        case 'imp-x':
          angle=idle*s*18+hit*27-aim*4*s-turn*26;
          part.y=12-(reduce?0:Math.max(0,idle*s)*4);
          break;
        case 'imp-s':
          angle=-open*33+hit*18-turn*22;
          part.x=s*(11-2.5*open);
          part.scaleY=1-.45*open;
          break;
        case 'imp-g':angle=idle*24+(call?22:0)-hit*53;break;
        case 'imp-l':angle=idle*10+(call?34:0)+turn*33+hit*21;break;
        case 'imp-t':
          angle=folded?0:-45-hit*21-turn*35;
          part.scaleY=folded?1:.73;
          break;
        case 'boss-plaque':angle=open*(i?31:68)+hit*11-turn*32;break;
        case 'boss-pleat':
          angle=idle*4+(call?24:3)+open*13-hit*32+turn*29;
          part.x=s*(23-5*Number(call)-open*2);
          break;
        case 'boss-ring':angle=idle*10*s+(call?24:0)+hit*41+turn*39;break;
      }
      part.rotation=s*angle;
    }
    age+=dt;
  }
  return {actor,body:joint,sync,struck,pose,land(){age=0;weight=.48;}};
}
