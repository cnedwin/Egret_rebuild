import type {PlayGame} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';
import {sfx} from '../audio.ts';
import {data} from '../data.ts';
import {buyAtCamp,outfit} from '../session.ts';
import {state} from '../state.ts';
import {previewUpgrade} from '../workshop.ts';
import {art,button,cream,gold,ink,mist,type,type Item} from './paper.ts';
import {edgeLayer} from './view.ts';

// The ticket desk handles the same individual purchases offered in the shed and harbor office.
export function receiptOutfit(g:PlayGame,w:WingContext,onSpent:()=>void) {
  const lang=w.language,tr=(key:string)=>w.text('camp.'+key);
  const benches=data.metaUpgrades.filter(row=>row.atTicketDesk);
  const hires=data.characters.filter(r=>r.atTicketDesk);
  const routes=data.maps.filter(r=>r.atTicketDesk);
  const options=[...benches.map(row=>({row,kind:'bench' as const})),...hires.map(row=>({row,kind:'character' as const})),
    ...routes.map(row=>({row,kind:'map' as const}))];
  const panel=g.sprite(p=>p.lineStyle(1.4,0xc09a5e).beginLinearGradientFill(0,0,0,314,[{offset:0,color:0x123442,alpha:.97},{offset:1,color:ink,alpha:.97}])
    .drawRoundRect(0,0,470,314,16).endFill(),edgeLayer(g,w,1,-1));
  panel.x=472;panel.y=102;panel.visible=false;
  type(g,tr('nextKit'),16,22,20,cream,true,panel,'left',3);
  const wallet=type(g,'',453,22,20,gold,true,panel,'right',3);
  const buttons:Item[]=[];
  let page=0,selected=0;
  const purchases=new Map<number,number>();
  const prices:ReturnType<typeof type>[]=[];
  const images:Promise<unknown>[]=[];

  const status=(i:number)=>{
    const {kind,row}=options[i];
    if(kind==='bench'){
      const p=previewUpgrade(row.id)!;
      return {done:p.maxed,cost:p.cost,rank:p.rank};
    }
    return {done:(kind==='character'?state.career.unlockedCharacters:state.career.unlockedMaps).includes(row.id),
      cost:'price' in row?row.price:0,rank:0};
  };
  const confirm=button(g,w,tr('buy'),290,258,266,()=>buy(selected),true,panel);
  function refresh(){
    wallet.text=tr('wallet')+'  '+state.career.coins;
    options.forEach(({kind},i)=>{
      const {done,cost}=status(i);
      prices[i].text=done?tr(kind==='bench'?'full':'available'):
        tr(kind==='bench'?'buy':kind==='character'?'hire':'unlockChart')+' · '+cost;
      buttons[i].node.alpha=done || cost>state.career.coins ? .70:1;
      buttons[i].caption.color=i===selected?gold:cream;
      if(i===selected){
        confirm.control.text=prices[i].text;
        if(done)confirm.control.disable(tr(kind==='bench'?'full':'available'));
        else if(cost>state.career.coins)confirm.control.disable(w.text('camp.short',{n:cost-state.career.coins}));
        else confirm.control.enable();
      }
    });
    onSpent();
  }
  function buy(i:number){
    const {kind,row}=options[i],{cost,rank,done}=status(i);
    if(done || state.career.coins<cost){w.ui.toast(confirm.control.why);return false;}
    const now=performance.now();
    if(now-(purchases.get(i)??-Infinity)<350)return false;
    const ok=kind==='bench'?buyAtCamp(w,row.id,rank):outfit(w,kind,row.id,'unlock');
    if(ok){purchases.set(i,now);sfx(g,kind==='bench'?'buy':'unlock');}
    else g.toast(w.text('saveFailed'));
    refresh();return ok;
  }
  options.forEach(({row,kind},i)=>{
    const tile=g.sprite(p=>p.beginLinearGradientFill(0,0,0,76,[{offset:0,color:0x2c4b4c},{offset:1,color:0x1a3238}]).lineStyle(1.2,0x9c9265,.8)
      .drawRoundRect(0,0,218,76,12).endFill(),panel);
    tile.x=12+i%2*228;tile.y=41+Math.floor(i%4/2)*82;tile.visible=Math.floor(i/4)===0;
    const slot='slot' in row?row.slot:row.chart;
    images.push(art(g,w,slot,23,56,30,29,tile));
    const caption=type(g,row[lang],8,21,18,cream,true,tile);
    prices.push(type(g,'',46,55,18,mist,false,tile,'left',2));
    const mark=g.rect(4,32,3,28,gold,tile);mark.visible=false;
    const activate=()=>{
      selected=i;sfx(g,'focus');refresh();
      if(confirm.control.disabled)w.ui.toast(confirm.control.why);
    };
    g.onTap(tile,activate,{name:row[lang]+' · '+tr(kind==='bench'?'buy':kind==='character'?'hire':'unlockChart')});
    buttons.push({node:tile,mark,caption,activate});
  });
  const next=options.length>4?button(g,w,tr('nextPage'),74,258,116,()=>{
    page=(page+1)%Math.ceil(options.length/4);selected=page*4;refresh();
    buttons.forEach((item,i)=>{item.node.visible=Math.floor(i/4)===page;});
  },false,panel):undefined;
  refresh();
  return {confirm,get buttons(){return [...buttons.filter(item=>item.node.visible),...(next?[next]:[])];},ready:Promise.all(images),show(visible:boolean){panel.visible=visible;}};
}
