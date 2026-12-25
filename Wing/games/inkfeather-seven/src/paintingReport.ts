import { horizontalBrand } from './brand.ts';
import type { Painting } from './state.ts';
import { localName, type Game, type Wing } from './data.ts';
import type { Content } from './content.ts';
import { hangPainting } from './paintingView.ts';
import { backdrop, block, coverArt, glow, ink, jade, muted, night, paper, placeArt, words } from './interface.ts';

/** The inscription belongs to the painting. Both versions show the same sheet;
 * the screenshot view removes just the toolbar and settles all counters immediately. */
export function paintingReport(g: Game,w: Wing,c: Content,p: Painting,clean: boolean, example=false, settled=clean) {
  const island=c.mapById[p.mapId], hero=c.characters[p.characterId], difficulty=c.difficultyById[p.difficultyId];
  const won=p.outcome==='won';
  backdrop(g,w,(p,s)=>p.beginFill(paper).drawRect(s.x,s.y,s.width,s.height).endFill());
  coverArt(g,w,'report-paper');
  backdrop(g,w,(p,s)=>p.beginFill(night,.97).drawRect(618,s.y,s.x+s.width-618,s.height).endFill()
    .beginFill(jade).drawRect(618,s.y,3,s.height).endFill());
  const english=w.language==='en';
  words(g,localName(w,island),27,11,35,ink,{bold:true,serif:w.language,width:397});
  words(g,w.text('title'),599,26,19,jade,{bold:true,align:'right',width:185});
  const painted=hangPainting(g,w,island,p);
  const frame=g.sprite(gr=>gr.lineStyle(1.1,0x46544e,.5).drawRect(26,60,576,316),g.ui);
  frame.touchEnabled=false;
  words(g,w.text('mapLegend'),29,381,17,ink,{width:561});
  const signature = clean ? horizontalBrand(g,w,131,503,204,false,64) : Promise.resolve();
  if (clean) {
    words(g,'№ '+String(p.seed).padStart(6,'0'),599,493,17,ink,{align:'right',width:285});
  }

  const left=641, right=936;
  words(g,w.text(example?'exampleReport':'report'),left,8,17,glow,{bold:true});
  const heading=words(g,w.text(won?'won':'lost'),left,32,english && won ? 28 : 42,paper,{serif:w.language,bold:true,width:233});
  const sealSize=49;
  const seal=g.sprite(gr=>{
    const pigment=won?jade:0x65716f;
    gr.beginFill(pigment).moveTo(2,1).lineTo(47,0).lineTo(49,15).lineTo(48,47)
      .lineTo(27,49).lineTo(1,47).lineTo(0,24).endFill();
    gr.lineStyle(1.4,0xeaf5ed,.86).drawRect(4,4,sealSize-9,sealSize-9);
    if (!won) {
      // A white-cut feather with a broken tip, pressed into the island seal.
      gr.lineStyle(0,0).beginFill(paper).moveTo(10,35).lineTo(16,20).lineTo(31,11).lineTo(38,10)
        .lineTo(33,19).lineTo(28,19).lineTo(29,23).lineTo(20,31).endFill();
      gr.lineStyle(2.1,pigment).moveTo(13,34).lineTo(32,15);
      gr.lineStyle(2,paper).moveTo(9,39).lineTo(14,33);
    }
  },g.ui);
  seal.x=891;seal.y=37;seal.touchEnabled=false;
  // The seal repeats the island's actual seven-minute mark only on a victory.
  if (won) words(g,'7',915,38,37,paper,{bold:true,align:'center',serif:w.language});
  words(g,localName(w,hero)+'   /   '+localName(w,difficulty),left,82,18,muted,{width:294});
  const cause=p.lastCause && c.species[p.lastCause];
  const fallen=p.bossFalls.map(b=>localName(w,c.species[b.kind]));
  if(won&&fallen.length) {
    if(w.language==='en' && fallen.length>2) {
      words(g,'◆ '+fallen.slice(0,2).join(' · '),left,106,17,paper,{width:294});
      words(g,'◆ '+fallen.slice(2).join(' · '),left,129,17,paper,{width:294});
    } else words(g,'◆ '+fallen.join(' · '),left,111,19,paper,{width:294});
  } else if(cause) {
    words(g,cause.defeatLine?localName(w,cause.defeatLine):w.text('causeHunter',{name:localName(w,cause)}),left,111,19,paper,{width:294});
  }
  block(g,left,153,right-left,1,0x3d5354);

  words(g,w.text('clock'),left,154,17,muted);
  words(g,w.text('kills'),804,154,17,muted);
  const clock=words(g,'0:00',left,177,32,paper,{bold:true,counter:true});
  const kills=words(g,'0',804,177,32,paper,{bold:true,counter:true});
  const distance=words(g,'',29,412,20,jade,{counter:true});
  const combo=words(g,'',599,412,20,jade,{align:'right',counter:true});
  block(g,left,214,right-left,1,0x3d5354);

  const loadout=Object.entries(p.weapons);
  if(loadout.length<=2) {
    const portrait=placeArt(g,w,hero.portrait,884,354,99,99);
    portrait.alpha=.22;
  }
  words(g,w.text('nodeTotal',{n:loadout.length,max:c.wingNodes.length}),left,263,17,muted,{width:166});
  words(g,w.text('levelShort',{n:p.level}),right,263,17,glow,{align:'right'});
  loadout.forEach(([id,rank],i)=>{
    const row=c.evolutions[p.evolutions[id]]??c.weapons[id];
    if(!row)return;
    const x=english?left:left+i%2*151;
    const y=english?299+i*24:307+Math.floor(i/2)*30;
    const size=english?19:24;
    placeArt(g,w,row.icon,x+size/2,y,size,size);
    words(g,localName(w,row)+' '+rank,x+size+5,y-10,17,paper,{width:english?254:118});
  });
  const supports=Object.entries(p.passives);
  supports.forEach(([id,rank],i)=>{
    const row=c.passives[id];
    if (!row)return;
    const x=left+i*36;
    const y=english?416:408;
    placeArt(g,w,row.icon,x+10,y,20,20);
    words(g,String(rank),x+20,y-9,17,muted);
  });
  block(g,left,258,right-left,1,0x3d5354);
  placeArt(g,w,'hud-crystal',left+18,236,35,35);
  words(g,w.text('crystalsGained'),left+42,225,18,paper,{width:167});
  const reward=words(g,'+0',right,214,36,glow,{bold:true,align:'right',counter:true});
  if(!clean&&!g.reducedMotion){
    heading.alpha=.45;
    g.tween(heading).to({alpha:1},.32,'quadOut');
  }
  const fps=c.rules.ticksPerSecond, final=p.bossSpawnTicks[c.boss.id];
  const formatTime=(total:number)=>w.text('timeValue',{m:Math.floor(total/60),s:String(total%60).padStart(2,'0')});
  const duel=final!==undefined?words(g,'',left+82,185,17,muted,{counter:true}):null;
  let confirmText!:()=>void;
  const textReady=new Promise<void>(resolve=>{confirmText=resolve;});
  const ready=Promise.all([painted,signature,textReady]);
  let elapsed=settled?1:0, last=-1;
  function update(dt:number) {
    elapsed=Math.min(1,elapsed+dt*1.5);
    const step=Math.floor(elapsed*20);
    if(last===step)return;
    last=step;
    const factor=1-(1-step/20)**3;
    clock.text=formatTime(Math.floor(Math.min(p.tick,final??p.tick)/fps*factor));
    kills.text=String(Math.round(p.defeated*factor));
    distance.text=w.text('distance')+'  '+w.text('meter',{n:Math.round(p.travelMeters*factor)});
    combo.text=w.text('arenaBestCombo',{n:Math.round(p.bestCombo*factor)});
    reward.text='+'+Math.round(p.reward*factor);
    if(duel)duel.text='+'+formatTime(Math.floor((p.tick-final!)/fps*factor));
    if(step===20) {
      Promise.all([clock,kills,distance,combo,reward,...(duel?[duel]:[])].map(label=>label.ready))
        .then(confirmText).catch(()=>{});
    }
    if(!settled&&step===20&&p.reward)g.sfx.play('gain');
  }
  update(0);
  return {ready,update};
}
