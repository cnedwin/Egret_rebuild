import type {PlayGame} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';
import {sfx} from '../audio.ts';
import {data,type MetaUpgrade} from '../data.ts';
import {state} from '../state.ts';
import {buyAtCamp} from '../session.ts';
import {previewUpgrade} from '../workshop.ts';
import {benchRow,harborUi,type BenchLine} from './harborUi.ts';
import {art,button,cream,gold,ink,mist,reading,type} from './paper.ts';
import {lamplight,softSpot} from './softLight.ts';
import {coverArt,edgeLayer,pageShade} from './view.ts';

const columns=2;
function stat(value:number, row:MetaUpgrade):string {
  const pct=row.unit==='percent' && row.stat!=='speed';
  return Number((pct?value*100:value).toFixed(2))+(pct?'%':'');
}

export function makeWorkshop(g:PlayGame,w:WingContext,back:()=>void,roster:()=>void,chart:()=>void,sail:()=>void) {
  const tr=(key:string,args:Record<string,string|number>={})=>w.text('camp.'+key,args);
  const benches=data.metaUpgrades,ui=harborUi(g,w);
  const images:Promise<unknown>[]=[coverArt(g,w,'camp-shed')];
  pageShade(g,w);
  const west=edgeLayer(g,w,-1,-1),east=edgeLayer(g,w,1,-1),footWest=edgeLayer(g,w,-1,1),footEast=edgeLayer(g,w,1,1);
  type(g,w.text('camp'),32,38,32,cream,true,west,'left',4);
  const keeper=data.characters.find(k=>k.id===state.career.selectedCharacter)!;
  type(g,keeper[w.language]+'  ·  '+data.weapons.find(a=>a.id===keeper.starter)![w.language],34,71,18,mist,false,west,'left',3);
  images.push(art(g,w,'coin-port',742,41,44,44,east));
  type(g,tr('wallet'),774,24,17,mist,false,east,'left',3);
  const wallet=reading(g,'0',774,54,east);

  // Everything between the head and the foot stands in the room that the window leaves free, however long or high it is.
  const page=ui.screen({area:'safe'});
  const card=ui.box({in:page,left:28,top:98,bottom:104,width:272});
  ui.shape({in:card,width:'100%',height:'100%',color:ink,opacity:.93,radius:14,stroke:1.6,strokeColor:gold,strokeAlpha:.8});
  const lamp=g.sprite(p=>p.lineStyle(1.4,gold,.6).drawCircle(0,0,60).endFill(),card);
  lamp.x=136;lamp.y=78;
  softSpot(g,lamp,lamplight,104,104,{strength:.72});
  const picture=ui.picture({in:card,x:136,y:78,anchor:[60,60],width:120,height:120});
  const title=ui.label({in:card,centerX:0,top:146,size:26,bold:true,color:cream});
  const measure=ui.label({in:card,centerX:0,top:180,size:18,color:mist});
  const pair=ui.label({in:card,centerX:0,top:207,size:24,color:cream});
  const pips=ui.box({in:card,centerX:0,top:256,layout:'row',gap:6});
  const steps=Array.from({length:10},()=>ui.shape({in:pips,width:26,height:8,radius:4,collapse:true}));
  const caption=ui.label({in:card,left:14,right:14,bottom:14,size:18,align:'center',color:mist});

  // Only the rows in sight are made. A creator may add benches to the table and the list goes on.
  const shelf=ui.scroll({in:page,left:314,right:42,top:98,bottom:104,horizontal:false});
  const list=ui.list<BenchLine>({in:shelf,layout:'grid',columns,spread:'cells',justify:'stretch',gap:12,padding:[2,2,2,2],item:benchRow,
    items:lines(),selected:0,needsSelection:true,onTap:(_line,i)=>select(i,false)});
  const notes=ui.toasts({top:'74%',seconds:1.5});
  images.push(ui.load([...benches.map(row=>row.slot),'coin-port']));

  const buy=button(g,w,tr('buy'),792,485,266,purchase,true,footEast);
  const footer=[button(g,w,w.text('back'),89,487,132,back,false,footWest),
    button(g,w,tr('openRoster'),234,487,142,roster,false,footWest),button(g,w,w.text('map'),390,487,152,chart,false,footWest),
    button(g,w,w.text('start'),552,487,152,sail,false,footWest)];
  let selected=0,focus=0,age=0,lastBuy=-2,shownBalance=state.career.coins,rankAtDisplay=0;
  let debitFrom=0,debitUntil=-1;
  function lines():BenchLine[] {
    return benches.map(row=>{
      const offer=previewUpgrade(row.id)!;
      return {id:row.id,slot:row.slot,name:row[w.language],stat:w.language==='zh'?row.statZh:row.statEn,
        now:stat(offer.current,row),next:offer.maxed?'':stat(offer.next,row),rank:offer.rank,maxRank:row.maxRank,
        cost:offer.cost,affordable:offer.affordable,full:tr('full')};
    });
  }
  function refresh() {
    const line=list.items[selected],offer=previewUpgrade(line.id)!;
    rankAtDisplay=offer.rank;
    picture.set({picture:line.slot});
    title.set({text:line.name});measure.set({text:line.stat});
    pair.set({text:line.next?[line.now+'  →  ',{text:line.next,color:0xffd27a,bold:true,size:38}]
      :[{text:line.now,color:0xffd27a,bold:true,size:38}]});
    steps.forEach((step,i)=>step.set({visible:i<line.maxRank,color:i<line.rank?gold:0x3d5557}));
    const short=tr('short',{n:offer.cost-state.career.coins});
    caption.set({text:offer.maxed?tr('full'):offer.affordable?tr('nextVoyage'):short,color:offer.maxed?0x9fdcc9:offer.affordable?mist:0xe99b80});
    buy.control.text=offer.maxed?tr('full'):tr('buy')+' · '+offer.cost;
    if(offer.maxed || !offer.affordable)buy.control.disable(offer.maxed?tr('full'):short);
    else buy.control.enable();
    buy.mark.visible=focus===benches.length;
    footer.forEach((b,i)=>b.mark.visible=focus===benches.length+1+i);
    wallet.text=String(shownBalance);
  }
  /** A finger finds the row where it is. The keys bring it to the middle of the list. */
  function select(i:number,scroll=true) {
    if(selected!==i)sfx(g,'focus');
    selected=focus=list.selected=i;
    if(scroll)list.scrollToItem(i,g.reducedMotion?0:.2,'center');
    refresh();
  }
  function purchase() {
    if(age-lastBuy<.45)return false;
    const row=benches[selected],offer=previewUpgrade(row.id)!;
    if(offer.maxed || !offer.affordable){sfx(g,'deny');notes.show(buy.control.why);return false;}
    debitFrom=state.career.coins;
    if(!buyAtCamp(w,row.id,rankAtDisplay)){
      sfx(g,'deny');notes.show(w.text('saveFailed'));refresh();return false;
    }
    lastBuy=age;debitUntil=age+.36;
    notes.show(tr('purchased',{name:row[w.language]}));
    sfx(g,'buy');
    const {safe}=g,calm=g.reducedMotion;
    lamp.scaleX=lamp.scaleY=calm?1:1.7;g.tween(lamp).to({scaleX:1,scaleY:1},.45,'quadOut');
    if(!calm)g.burst(safe.x+164,safe.y+176,{color:gold,count:16,size:2.4,life:.42,speed:92});
    list.items=lines();
    refresh();return true;
  }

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
    else if(k.pressed('down','s','pad:down'))next=focus<benches.length?Math.min(benches.length,focus+columns):Math.min(last,focus+1);
    else if(k.pressed('up','w','pad:up'))next=focus<=benches.length?Math.max(0,focus-columns):benches.length;
    if(next!==focus){focus=next;if(focus<benches.length)select(focus);else {sfx(g,'focus');refresh();}}
    if(k.pressed('enter','space','pad:a')){
      if(focus<benches.length){focus=benches.length;refresh();}
      else if(focus===benches.length)purchase();
      else footer[focus-benches.length-1].activate();
    }
  }};
}
