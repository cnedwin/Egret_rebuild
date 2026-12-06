import type {PlayGame,Sprite} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';
import {sfx} from '../audio.ts';
import {data,type MetaUpgrade} from '../data.ts';
import {state} from '../state.ts';
import {buyAtCamp} from '../session.ts';
import {previewUpgrade} from '../workshop.ts';
import {art,button,cream,gold,ink,mist,night,rule,type} from './paper.ts';

function stat(value:number, row:MetaUpgrade):string {
  const pct=row.unit==='percent' && row.stat!=='speed';
  return Number((pct?value*100:value).toFixed(2))+(pct?'%':'');
}

export function makeWorkshop(g:PlayGame,w:WingContext,back:()=>void,roster:()=>void,chart:()=>void,sail:()=>void) {
  const tr=(key:string,args:Record<string,string|number>={})=>w.text('camp.'+key,args);
  const images:Promise<unknown>[]=[art(g,w,'camp-shed',480,270,960,540,g.sprite())];
  const benches=data.metaUpgrades;
  g.sprite(p=>p.beginFill(night,.82).drawRect(0,0,960,83).endFill()
    .beginFill(night,.84).drawRect(0,448,960,92).endFill()
    .beginFill(ink,.96).lineStyle(1,gold,.78).drawRect(28,96,292,337).endFill(),g.ui);
  type(g,w.text('camp'),32,38,32,cream,true);
  const keeper=data.characters.find(k=>k.id===state.career.selectedCharacter)!;
  type(g,keeper[w.language]+'  ·  '+data.weapons.find(a=>a.id===keeper.starter)![w.language],34,68,18,mist);
  images.push(art(g,w,'coin-port',705,38,36,36,g.ui));
  type(g,tr('wallet'),733,24,17,mist);
  const wallet=type(g,'0',733,52,26,gold,true);
  const line=g.sprite(p=>p.lineStyle(1,gold,.34).drawCircle(174,166,55).endFill(),g.ui);
  const pictures:Sprite[]=[];
  const tiles:{panel:Sprite;rank:ReturnType<typeof type>}[]=[];
  const title=type(g,'',174,236,23,cream,true,g.ui,'center');
  const measure=type(g,'',174,268,18,mist,false,g.ui,'center');
  const pair=type(g,'',174,301,25,gold,true,g.ui,'center');
  const caption=type(g,tr('nextVoyage'),174,367,17,mist,false,g.ui,'center');
  const buy=button(g,w,tr('buy'),792,485,266,purchase,true);
  const availableInk=0x263d3d;
  const footer=[button(g,w,w.text('back'),89,487,132,back),
    button(g,w,tr('openRoster'),234,487,142,roster),button(g,w,w.text('map'),390,487,152,chart),
    button(g,w,w.text('start'),552,487,152,sail)];
  let selected=0,focus=0,age=0,lastBuy=-2,shownBalance=state.career.coins,rankAtDisplay=0;
  let debitFrom=0,debitUntil=-1;
  benches.forEach((row,index)=>{
    const holder=g.sprite(undefined,g.ui);holder.visible=false;pictures.push(holder);
    images.push(art(g,w,row.slot,174,165,110,110,holder));
    const panel=g.sprite(undefined,g.ui);
    panel.x=342+298*(index%2);panel.y=97+85*Math.floor(index%8/2);
    images.push(art(g,w,row.slot,32,36,48,48,panel));
    type(g,row[w.language],62,24,20,cream,true,panel);
    const rank=type(g,'',77,49,17,mist,false,panel);
    tiles.push({panel,rank});
    g.onTap(panel,()=>select(index),{name:row[w.language]});
  });
  if(benches.length>8)button(g,w,tr('nextPage'),510,44,136,
    ()=>select((Math.floor(selected/8)*8+8)%benches.length));
  function refresh() {
    const row=benches[selected], offer=previewUpgrade(row.id)!;
    rankAtDisplay=offer.rank;
    pictures.forEach((p,i)=>p.visible=i===selected);
    tiles.forEach(({panel,rank},i)=>{
      panel.visible=Math.floor(i/8)===Math.floor(selected/8);
      const bench=benches[i],r=state.career.campRanks[bench.id]??0,active=i===selected;
      const pen=panel.graphics.clear().beginFill(active?availableInk:ink,.96)
        .lineStyle(active?2:1,active?gold:0x647870,active?1:.86)
        .drawRect(0,0,282,76).endFill();
      if(active)pen.beginFill(gold).drawRect(0,0,4,76).endFill();
      for(let tick=0;tick<bench.maxRank;tick++)pen.beginFill(tick<r?gold:0x506661).drawRect(192+tick*15,47,12,5).endFill();
      rank.text=tr('rank',{n:r+' / '+bench.maxRank});
    });
    title.text=row[w.language];measure.text=w.language==='zh'?row.statZh:row.statEn;
    pair.text=stat(offer.current,row)+(offer.maxed?'':'  →  '+stat(offer.next,row));
    caption.text=offer.maxed?tr('full'):offer.affordable?tr('nextVoyage'):tr('short',{n:offer.cost-state.career.coins});
    buy.control.text=offer.maxed?tr('full'):tr('buy')+' · '+offer.cost;
    if(offer.maxed || !offer.affordable)buy.control.disable(offer.maxed?tr('full'):tr('short',{n:offer.cost-state.career.coins}));
    else buy.control.enable();
    buy.mark.visible=focus===benches.length;
    footer.forEach((b,i)=>b.mark.visible=focus===benches.length+1+i);
    wallet.text=String(shownBalance);
  }
  function select(i:number) {
    if(selected!==i)sfx(g,'focus');
    selected=focus=i;refresh();
  }
  function purchase() {
    if(age-lastBuy<.45)return false;
    const row=benches[selected],offer=previewUpgrade(row.id)!;
    if(offer.maxed || !offer.affordable){sfx(g,'deny');w.ui.toast(buy.control.why);return false;}
    debitFrom=state.career.coins;
    if(!buyAtCamp(w,row.id,rankAtDisplay)){
      sfx(g,'deny');w.ui.toast(w.text('saveFailed'));refresh();return false;
    }
    lastBuy=age;debitUntil=age+.36;
    w.ui.toast(tr('purchased',{name:row[w.language]}));
    sfx(g,'buy');line.alpha=.2;g.tween(line).to({alpha:1},.3,'quadOut');
    g.burst(174,165,{color:gold,count:12,size:2,life:.36,speed:62});
    refresh();return true;
  }

  rule(g,32,451,895);
  refresh();
  return {ready:Promise.all(images),purchase,update(dt:number){
    age+=dt;
    if(shownBalance!==state.career.coins){
      const t=Math.max(0,Math.min(1,(debitUntil-age)/.36));
      shownBalance=Math.round(state.career.coins+(debitFrom-state.career.coins)*t);
      wallet.text=String(shownBalance);
    }
    const k=g.keys,last=benches.length+footer.length;
    if(k.pressed('pad:b')){back();return;}
    let next=focus;
    if(k.pressed('tab'))next=(focus+1)%(last+1);
    else if(k.pressed('right','d','pad:right'))next=Math.min(last,focus+1);
    else if(k.pressed('left','a','pad:left'))next=Math.max(0,focus-1);
    else if(k.pressed('down','s','pad:down'))next=focus<benches.length?Math.min(benches.length,focus+2):Math.min(last,focus+1);
    else if(k.pressed('up','w','pad:up'))next=focus<=benches.length?Math.max(0,focus-2):benches.length;
    if(next!==focus){focus=next;if(focus<benches.length)select(focus);else {sfx(g,'focus');refresh();}}
    if(k.pressed('enter','space','pad:a')){
      if(focus<benches.length){focus=benches.length;refresh();}
      else if(focus===benches.length)purchase();
      else footer[focus-benches.length-1].activate();
    }
  }};
}
