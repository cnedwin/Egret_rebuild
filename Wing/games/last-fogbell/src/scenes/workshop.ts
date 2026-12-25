import {content,lootKind} from '../data.ts';
import {state} from '../state.ts';
import {checkpoint} from '../persistence.ts';
import {availableStock,equipment,installPlan,benchToInspect,planStatus,selectFieldKit,type Blueprint} from '../sim/workbench.ts';
import {boardingStart,timetable} from '../sim/ferries.ts';
import {demoBlueprint,demoKit} from '../autoplay.ts';
import {playScore} from '../sound.ts';
import {type Game,type Wing,art,artReady,resetArt,pic,scenery,group,label,figures,numbers,change,button,plate,board,line,seal,clock,uiLayer,gold,paper,mint,muted,ink} from './paper.ts';

function sheet(g:Game,w:Wing,title:string){
  g.timeScale=1;
  playScore(g,w,'home');
  scenery(g,art(w,'bg-home'));
  plate(g,18,14,924,512,ink,.95);
  seal(g,51,51);
  label(g,w.text(title),81,30,34,paper,g.ui,true);
  line(g,34,86,892);
}
function value(w:Wing,plan:Blueprint,ids:string[]){
  const gear=equipment(ids);
  if(plan.group==='bench')return w.text('benchLevel',{n:gear.bench});
  if(plan.group==='gun')return w.text('gunCount',{n:gear.weapons.length});
  if(plan.group==='armor')return w.text('armorPercent',{n:gear.armor});
  return w.text('bagSpec',{c:gear.cols,r:gear.rows,kg:gear.capacity/1000});
}
export function registerWorkshop(w:Wing,launch:()=>void){
  const home=()=>void w.scenes.goto('home');
  let index=0,redraw=()=>{},buy=()=>{},primaryPlan=()=>{},due=0,bought=0;
  w.scenes.register('workbench',{label:w.text('workbench'),setup(g){
    const nextBench=benchToInspect(state);
    index=nextBench?content.upgrades.indexOf(nextBench):0;bought=0;
    resetArt(g);
    sheet(g,w,'workbench');
    let layer:ReturnType<typeof group>;
    redraw=()=>{
      if(layer)g.remove(layer);
      layer=group(g);
      const plan=content.upgrades[index],ids=state.installedUpgradeIds;
      const status=planStatus(state,plan);
      const why=status==='needsPlans'?w.text(status,{plans:plan.requires.filter(id=>!ids.includes(id)).map(id=>content.upgrades.find(p=>p.id===id)![w.language]).join(w.language==='zh'?'、':' + ')}):w.text(status);
      const groupNames=[...new Set(content.upgrades.map(p=>p.group))];
      groupNames.forEach((kind,i)=>{
        const tab=button(g,w,'drawer-'+kind,141,131+i*80,200,()=>{
          const next=kind==='bench'?benchToInspect(state):undefined;
          index=next?content.upgrades.indexOf(next):content.upgrades.findIndex(p=>p.group===kind);redraw();
        },'secondary',layer);
        tab.sprite.alpha=plan.group===kind?1:.65;
        if(plan.group===kind)plate(g,40,106+i*80,5,46,gold,1,layer);
      });
      board(g,270,107,270,282,layer);
      void pic(g,art(w,plan.cardArt),405,247,254,254,layer);
      label(g,w.text('blueprintNo',{n:index+1,total:content.upgrades.length}),565,111,18,gold,layer);
      label(g,plan[w.language],564,141,31,paper,layer,true);
      line(g,565,189,330,layer);
      const gain=figures(g,565,215,19,layer);
      gain.set(change(value(w,plan,ids),value(w,plan,[...ids,plan.id])));
      gain.row.scaleX=gain.row.scaleY=Math.min(1,335/Math.max(1,gain.row.width));
      label(g,w.text('planStock'),565,245,18,muted,layer);
      Object.entries(plan.cost).forEach(([kind,n],i)=>{
        const stock=availableStock(state,kind),y=270+i*36;
        void pic(g,art(w,lootKind(kind).cardArt),581,y+12,36,36,layer);
        label(g,lootKind(kind)[w.language],608,y,19,paper,layer);
        figures(g,890,y+13,20,layer,'right').set([{text:String(stock),color:stock<n?0xff8a6e:mint,strong:true},{text:' / '+n,color:muted}]);
      });
      label(g,why,565,346,18,status==='readyPlan'?mint:gold,layer);
      const route=content.maps.find(m=>m.requireUpgrade===plan.id);
      const prior=route&&content.maps.find(m=>m.id===route.requireWin);
      if(prior&&!state.districtWins[prior.id]){
        label(g,w.text('routeNeedsReturn',{map:prior[w.language]}),565,374,18,gold,layer);
      }
      button(g,w,'nextPlan',399,457,237,()=>{const group=content.upgrades.filter(p=>p.group===plan.group);index=content.upgrades.indexOf(group[(group.indexOf(plan)+1)%group.length]);redraw();},'secondary',layer);
      button(g,w,'toHome',141,457,200,home,'text',layer);
      const depart=status==='installed' && state.unlockedDistrictIds.includes('arcade');
      primaryPlan=depart?()=>void w.scenes.goto('prepare'):status==='readyPlan'?buy:()=>{g.sfx.play('denied');w.ui.toast(why);};
      const action=depart?(state.selectedDistrictId==='arcade'?'sailArcade':'prepare'):status==='installed'?'installed':'install';
      w.ui.button(w.text(action),{x:752,y:472,width:325,height:w.ui.tokens.height.primary,size:w.ui.tokens.font.body,role:'primary',disabled:!depart&&status!=='readyPlan',why,layer:uiLayer(layer)},primaryPlan);
    };
    buy=()=>{
      const plan=content.upgrades[index],before=state.unlockedDistrictIds.length;
      if(!installPlan(state,plan.id)){g.sfx.play('denied');return;}
      checkpoint(w);redraw();g.sfx.play('rivet');
      const opened=content.maps.find(m=>state.unlockedDistrictIds.slice(before).includes(m.id));
      const msg=opened?w.text('newRoute',{name:opened[w.language]}):w.text('fitted',{name:plan[w.language]});
      w.ui.toast(msg);w.emitEvent('milestone',msg);w.commercial.track('upgrade',{id:plan.id,level:content.maps.indexOf(content.map)+1,run:state.runId,seconds:state.elapsed,upgrades:state.installedUpgradeIds.length,cost:Object.values(plan.cost).reduce((a,b)=>a+b,0)});
    };
    redraw();due=performance.now()+160;
  },update(_dt,g){
    if(g.keys.pressed('pad:b','backspace'))home();
    else if(g.keys.pressed('left','pad:left','right','pad:right','up','pad:up','down','pad:down')){
      const group=g.keys.down('up','pad:up','down','pad:down');
      const dir=g.keys.down('left','pad:left','up','pad:up')?-1:1;
      if(group){
        const groups=[...new Set(content.upgrades.map(plan=>plan.group))],current=groups.indexOf(content.upgrades[index].group);
        const next=groups[(current+dir+groups.length)%groups.length];
        index=content.upgrades.findIndex(plan=>plan.group===next);
      }else index=(index+dir+content.upgrades.length)%content.upgrades.length;
      redraw();
    }else if(g.keys.pressed('enter','pad:a'))primaryPlan();
    if(w.autoplay&&artReady(g)&&performance.now()>due){
      const plan=demoBlueprint(state);
      if(bought<2&&plan){index=content.upgrades.indexOf(plan);buy();bought++;due=performance.now()+180;}
      else{due=Infinity;void w.scenes.goto('prepare');}
    }
  }});

  let mapIndex=0,gunIndex=0,drawKit=()=>{},depart=()=>{},cycleMap=()=>{},cycleGun=()=>{},packSupplies=()=>{};
  w.scenes.register('prepare',{label:w.text('prepare'),setup(g){
    resetArt(g);
    sheet(g,w,'prepare');
    mapIndex=Math.max(0,content.maps.findIndex(m=>m.id===state.selectedDistrictId));
    gunIndex=Math.max(0,content.weapons.findIndex(m=>m.id===state.selectedWeaponId));
    let layer:ReturnType<typeof group>;
    const remember=()=>{if(selectFieldKit(state,content.maps[mapIndex].id,content.weapons[gunIndex].id))checkpoint(w);};
    cycleMap=()=>{mapIndex=(mapIndex+1)%content.maps.length;remember();drawKit();};
    cycleGun=()=>{gunIndex=(gunIndex+1)%content.weapons.length;remember();drawKit();};
    packSupplies=()=>{if(selectFieldKit(state,content.maps[mapIndex].id,content.weapons[gunIndex].id)){checkpoint(w);void w.scenes.goto('supplies');}else w.ui.toast(w.text('dispatchBlocked'));};
    depart=()=>{if(selectFieldKit(state,content.maps[mapIndex].id,content.weapons[gunIndex].id))launch();else w.ui.toast(w.text('dispatchBlocked'));};
    drawKit=()=>{
      if(layer)g.remove(layer);layer=group(g);
      const m=content.maps[mapIndex],gun=content.weapons[gunIndex],gear=equipment(state.installedUpgradeIds);
      const open=state.unlockedDistrictIds.includes(m.id),owned=gear.weapons.includes(gun.id);
      const tabWidth=888/Math.max(3,content.maps.length);
      content.maps.forEach((district,i)=>{
        const tab=w.ui.button(district[w.language],{x:36+(i+.5)*tabWidth,y:128,width:tabWidth-14,height:w.ui.tokens.height.secondary,size:w.ui.tokens.font.caption,role:'secondary',layer:uiLayer(layer)},()=>{
          mapIndex=i;g.sfx.play('paperClick');remember();drawKit();
        });
        tab.sprite.alpha=i===mapIndex?1:state.unlockedDistrictIds.includes(district.id)?.78:.55;
        if(i===mapIndex)plate(g,52+i*tabWidth,164,tabWidth-32,3,gold,1,layer);
      });
      board(g,37,174,441,238,layer);
      void pic(g,art(w,m.cardArt),105,214,124,76,layer,'cover');
      const req=content.upgrades.find(p=>p.id===m.requireUpgrade),prev=content.maps.find(p=>p.id===m.requireWin);
      const needs:string[]=[];
      if(req&&!state.installedUpgradeIds.includes(req.id))needs.push(req[w.language]);
      if(prev&&!state.districtWins[prev.id])needs.push(w.text('returnStamp',{map:prev[w.language]}));
      const route=open?w.text('openRoute',{t:clock(m.seconds)}):w.text('routeLocked',{needs:needs.join('\n+ ')});
      label(g,route,178,193,18,open?mint:gold,layer);
      line(g,51,258,412,layer);
      label(g,w.text('dispatchTimes'),53,265,18,muted,layer);
      timetable(m.id).forEach((exit,i)=>{
        const x=52+(i%2)*215,y=293+Math.floor(i/2)*57;
        label(g,exit[w.language],x,y,18,paper,layer);
        label(g,clock(boardingStart(exit))+' – '+clock(exit.end),x,y+23,18,mint,layer);
      });
      board(g,498,174,427,238,layer);
      void pic(g,art(w,gun.cardArt),798,215,225,75,layer);
      label(g,gun[w.language],518,183,25,paper,layer,true);
      const plan=content.upgrades.find(p=>p.weapon===gun.id);
      label(g,owned?w.text('gearReady'):w.text('gunNeeds',{name:plan?.[w.language]??''}),518,253,18,owned?mint:gold,layer);
      figures(g,518,294,18,layer).set(numbers(w.text('gunStats',{d:gun.damage,c:gun.clip,t:gun.reload}),mint));
      line(g,518,313,388,layer);
      label(g,w.text('loadoutStatus',{a:gear.armor}),518,328,18,muted,layer);
      label(g,w.text('bagSpec',{c:gear.cols,r:gear.rows,kg:gear.capacity/1000}),518,362,20,paper,layer);
      button(g,w,'chooseGun',825,362,168,cycleGun,'secondary',layer);
      button(g,w,'toHome',134,461,182,home,'text',layer);
      const why=!open?route:!owned?w.text('gunNeeds',{name:plan?.[w.language]??''}):'';
      button(g,w,'toCargo',422,461,224,packSupplies,'secondary',layer,undefined,why);
      w.ui.button(w.text('depart'),{x:764,y:461,width:309,height:w.ui.tokens.height.primary,size:w.ui.tokens.font.body,role:'primary',disabled:!open||!owned,why,layer:uiLayer(layer)},depart);
    };
    if(w.autoplay){const choice=demoKit(state);mapIndex=content.maps.findIndex(m=>m.id===choice.district);gunIndex=content.weapons.findIndex(m=>m.id===choice.weapon);}
    drawKit();due=performance.now()+220;
  },update(_dt,g){
    if(g.keys.pressed('left','pad:left'))cycleMap();
    if(g.keys.pressed('right','pad:right'))cycleGun();
    if(g.keys.pressed('tab','pad:x'))packSupplies();
    if(g.keys.pressed('backspace','pad:b'))home();
    if(g.keys.pressed('enter','pad:a'))depart();
    else if(w.autoplay&&artReady(g)&&performance.now()>due){due=Infinity;if(state.record.runs===1)packSupplies();else depart();}
  }});
}
