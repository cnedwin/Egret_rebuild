import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData } from '../data.ts';
import type { GameState } from '../state.ts';
import { feastProgress } from '../rules/feast.ts';
import { stallFacade } from '../rules/renovation.ts';
import { pageButton, paperSheet } from './page.ts';
import { above, below, fit, pageLayer, room, shores } from './room.ts';
import { art, broad, fitPicture, label, plate } from './widgets.ts';
import type { LedgerActions } from './ledger.ts';

type Archive = NonNullable<GameState['feast']>;
const ink=0x3a2a26, sepia=0x785b42, jade=0x35594c, vermilion=0x9c4435, cream=0xffebc6;

function lettering(game:PlayGame,plane:Sprite,words:string,x:number,y:number,size:number,color:number,
  maxWidth:number,align:'left'|'center'|'right'='left',bold=false,display=false) {
  const node=label(game,plane,words,x,y,size,color,{
    align,bold,fontFamily:display?'KaiTi, Georgia, serif':'Microsoft YaHei, sans-serif',
  });
  if(node.width>maxWidth)node.scaleX=maxWidth/node.width;
  return node;
}

/** Current inventory and the archived photo are intentionally read from different records. */
export function drawFeastRequirements(game:PlayGame,wing:WingContext,data:MarketData,state:GameState,page:Sprite) {
  const goal=data.goals.feast, lang=wing.language;
  const progress=feastProgress(state,data);
  const shops=goal.stallIds;
  const missingStock=shops.filter(id=>!state.stalls[id]?.item);
  const missingRenovations=shops.filter(id=>(state.stalls[id]?.grade??0)<goal.minGrade);
  const missingDecor=goal.decorIds.filter(id=>!state.installedDecorIds.includes(id));
  const join=(names:string[])=>names.join(lang==='zh'?'、':' · ');
  const tierName=wing.text('dishTier',{n:goal.signatureTier});
  const gradeName=data.grades.find(grade=>grade.grade===goal.minGrade)?.[lang]??String(goal.minGrade);
  const lamps=data.levels.find(row=>row.level===state.marketLevel)?.lamps??0;
  const rows=[
    {key:'level',value:progress.level,target:goal.goalLevel,detail:wing.text('marketLights',{n:lamps})},
    {key:'stalls',value:progress.stockedStalls,target:shops.length,detail:join(missingStock.map(id=>data.stalls[id][lang]))},
    {key:'renovate',value:progress.renovatedStalls,target:shops.length,detail:join([gradeName,...missingRenovations.map(id=>data.stalls[id][lang])])},
    {key:'tier',value:progress.highestTier,target:goal.signatureTier,detail:join([wing.text('renSignature'),tierName])},
    {key:'decorations',value:progress.installedDecor,target:goal.decorIds.length,detail:join(missingDecor.map(id=>data.decorations[id][lang]))},
  ];
  for(const [i,row] of rows.entries()){
    const y=313+i*66, done=row.value>=row.target;
    lettering(game,page,goal.copy[row.key][lang],63,y,18,ink,230,'left',true);
    lettering(game,page,row.value+' / '+row.target,386,y,17,done?jade:vermilion,85,'right',true);
    lettering(game,page,done?'✓ '+goal.copy.done[lang]:row.detail,63,y+23,13,done?jade:sepia,324);
    game.rect(225,y+41,324,1,0xc9b48f,page);
  }
}

function photograph(game:PlayGame,wing:WingContext,data:MarketData,archive:Archive,layer:Sprite){
  const scene=game.sprite(undefined,layer);
  scene.clipRect={x:24,y:96,width:402,height:208};
  const xAt=(x:number)=>24+x*402/data.street.width;
  art(wing,scene,'bay-skyline',225,200,624,208);
  game.sprite(g=>broad(g).beginLinearGradientFill(0,92,0,303,[
    {offset:0,color:0x182732,alpha:.37},{offset:.68,color:0x1c2e2f,alpha:.1},{offset:1,color:0x282a2a,alpha:.52},
  ]).drawRect(24,96,402,208).endFill(),scene);

  const lamps=data.levels.find(row=>row.level===archive.marketLevel)?.lamps??0;
  const lights=data.street.lamps.slice(0,lamps).map(([x,y])=>{
    return art(wing,scene,'pier-lamp-lit',xAt(x),99+y*.81,17,24);
  });
  for(const saved of archive.stalls){
    const position=data.street.stalls.find(p=>p.id===saved.stall);
    if(!position)continue;
    const x=xAt(position.x), foot=157+position.y;
    const tall=saved.grade>=3;
    const front=art(wing,scene,stallFacade(data,saved.stall,saved.grade),x,foot-(tall?55:45),104,tall?110:90);
    wing.tag(front,{id:'feast-stall-'+saved.stall,role:'stall',label:data.stalls[saved.stall][wing.language]});
    art(wing,scene,data.items[saved.item].slot,x+17,foot-13,24,23);
  }
  for(const id of archive.decorations){
    const decor=data.decorations[id], size=fitPicture(decor,64,32);
    const ornament=art(wing,scene,decor.slot,xAt(decor.x),104+decor.y*.78,size.width,size.height);
    wing.tag(ornament,{id:'feast-decor-'+id,role:'decoration',label:decor[wing.language]});
  }

  // The keeper takes the middle of the group. All townspeople come to this sitting,
  // including those whose customer visit had already ended when the picture was taken.
  const residents=Object.values(data.residents);
  const ordered=residents.filter(row=>row.customer);
  const keeper=residents.find(row=>!row.customer);
  if(keeper)ordered.splice(Math.floor(ordered.length/2),0,keeper);
  const actors=ordered.map((person,i)=>{
    const x=52+(i+.5)*346/ordered.length;
    const y=286+Math.sin(i*Math.PI/(ordered.length-1))*5;
    const height=person===keeper?74:65+(i%2)*4;
    game.sprite(g=>g.beginFill(0x30242b,.35).drawEllipse(x-15,y-2,30,4).endFill(),scene);
    const actor=art(wing,scene,person.slot,x,y-height/2,person===keeper?39:37,height);
    wing.tag(actor,{id:'feast-resident-'+person.id,role:person.customer?'customer':'keeper',label:person[wing.language]});
    wing.act(actor,game.reducedMotion?'idle':'cheer');
    return {actor,y:actor.y};
  });
  const frame=art(wing,layer,'finale-frame',225,201,414,223);
  wing.tag(frame,{id:'feast-portrait',role:'photo',label:data.goals.feast.copy.photo[wing.language]});
  let seconds=0;
  return (dt:number)=>{
    if(game.reducedMotion)return;
    seconds+=dt;
    for(const [i,lamp] of lights.entries())lamp.rotation=Math.sin(seconds*1.1+i*.6)*2.3;
    for(const [i,{actor,y}] of actors.entries())actor.y=y+Math.sin(seconds*2+i*.9)*.65;
  };
}

export function buildFeast(game:PlayGame,wing:WingContext,data:MarketData,archive:Archive,api:LedgerActions){
  // The banquet hangs over the bay. On a long phone the night above it holds the lanterns' light.
  const ui=pageLayer(game), goal=data.goals.feast, lang=wing.language, copy=goal.copy;
  const words=(key:string)=>copy[key][lang];
  const t=(key:string,n:number)=>wing.text(key,{n});
  const title=goal[lang];
  const speak=(line:string,x:number,y:number,size:number,color:number,width:number,
    align:'left'|'center'|'right'='left',bold=false,display=false)=>
    lettering(game,ui,line,x,y,size,color,width,align,bold,display);
  shores(game,wing,ui);
  const night=game.sprite(undefined,ui),sky=game.sprite(undefined,ui);
  const bay=art(wing,sky,'bay-skyline',225,60,556,176);
  const glow=game.sprite(undefined,sky);
  fit(game,sky,()=>{
    const top=above(),foot=150;
    broad(night.graphics.clear()).beginLinearGradientFill(0,foot,0,below(),[{offset:0,color:0x0b2c33},{offset:1,color:0x123a35}])
      .drawRect(0,foot-1,450,below()-foot+1).endFill();
    sky.clipRect={x:0,y:top,width:450,height:foot-top};
    bay.scaleX=bay.scaleY=Math.max(1,(foot-top)/176);
    bay.y=foot-88*bay.scaleY;
    broad(glow.graphics.clear()).beginLinearGradientFill(0,top,0,foot,[
      {offset:0,color:0x03141a,alpha:.75},{offset:.5,color:0x0b2c33,alpha:.4},{offset:1,color:0x0b2c33}
    ]).drawRect(0,top,450,foot-top).endFill();
  });
  paperSheet(game,wing,ui,225,385,410,676);
  const heading=game.sprite(undefined,ui);
  fit(game,heading,()=>{heading.y=(room.top-room.drop)*.62;});
  const lamp={stroke:3,strokeColor:0x3a1608};
  Object.assign(lettering(game,heading,wing.text('counter.title'),25,26,24,cream,190,'left',true,true),lamp);
  Object.assign(lettering(game,heading,t('counter.marketLevel',archive.marketLevel),389,26,16,0xffdf9c,150,'right',true),lamp);
  speak(words('archived'),40,74,14,vermilion,154,'left',true);
  const date=new Date(archive.day*86400000).toISOString().slice(0,10);
  speak(date,410,74,14,sepia,160,'right');
  const animate=photograph(game,wing,data,archive,ui);
  speak(title,225,342,32,ink,362,'center',true,true);
  const host=Object.values(data.residents).find(row=>!row.customer);
  const quote=(host?host[lang]+' · ':'')+words('voice');
  speak(quote,225,375,14,sepia,365,'center');

  const signature=data.items[archive.signature];
  game.sprite(g=>plate(g,225,438,371,82,16,0x3f7a68,0x1f4a42,0xd9b46c),ui);
  art(wing,ui,signature.slot,91,438,74,64);
  speak(words('signature')+' · '+t('dishTier',signature.tier),149,422,13,0xf5d59d,235);
  speak(signature[lang],149,450,lang==='zh'?24:21,cream,235,'left',true,true);
  for(const [i,saved] of archive.stalls.entries()){
    const y=509+i*53;
    art(wing,ui,data.items[saved.item].slot,62,y+1,32,30);
    speak(data.stalls[saved.stall][lang],90,y-8,17,ink,175,'left',true);
    speak(data.items[saved.item][lang],90,y+12,13,sepia,179);
    speak(wing.text('renChanged',{grade:saved.grade,rate:saved.rate}),403,y,16,jade,132,'right',true);
    game.rect(225,y+27,361,1,0xc7b18d,ui);
  }
  game.sprite(g=>plate(g,225,677,376,44,16,0xfaefd6,0xead5ac,0xc09a5c),ui);
  speak(words('sales'),56,677,17,sepia,155,'left',true);
  speak(t('counter.rate',archive.totalRate),394,677,23,vermilion,205,'right',true);
  pageButton(wing,words('return'),{layer:ui,x:225,y:763,width:372,height:60,role:'primary',size:21},api.back);
  return Object.assign((_direction:number)=>{}, {update:(dt=0)=>{
    if(!ui.isDisposed&&!game.scope.signal.aborted&&wing.scenes.current==='feast')animate(dt);
  }});
}
