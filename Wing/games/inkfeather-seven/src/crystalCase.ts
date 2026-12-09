import { type Game, type Wing, localName } from './data.ts';
import { illustration } from './illustration.ts';
import { action, block, glow, jade, muted, paper, words } from './interface.ts';
import { purchaseUnlock, session } from './session.ts';

/** Artefacts stay on the shelf after purchase. A receipt updates
 * the profile synchronously before another press can spend the same crystal. */
export function crystalCase(g:Game, w:Wing, back:()=>void, initialId?:string) {
  const rows = session.content.unlocks;
  let selected = Math.max(0, rows.findIndex(row => row.id === initialId));
  let illustrationLayer: ReturnType<Game['sprite']> | undefined;
  const status = (id:string) => session.profile.ownedUnlocks.includes(id);
  words(g,w.text('case'),40,61,43,paper,{serif:w.language,bold:true});
  const wallet = words(g,'',915,69,26,glow,{align:'right',bold:true,counter:true});
  block(g,40,118,880,1,0x64716f);
  block(g,418,139,1,276,jade);
  const pageSize=4, pageCount=Math.ceil(rows.length/pageSize);
  function nextPage() {
    g.sfx.play('tap');
    select(((Math.floor(selected/pageSize)+1)%pageCount)*pageSize);
  }
  const pager=pageCount>1?g.button('1 / '+pageCount+'   ›',{x:301,y:484,width:160,height:76,size:22,color:0x1c2b30,textColor:paper},nextPage):undefined;
  const cards = rows.map((row,i) => {
    const card = g.button(localName(w,row),{ x:215,y:162+(i%pageSize)*79,width:350,height:76,
      color:0x1c2b30,textColor:paper,size:23 },() => {
        g.sfx.play('tap');
        select(i);
      });
    card.label.visible=false;
    illustration(g,w,card,row.icon,-137,0,56,56);
    const name=g.text(localName(w,row),{layer:card,x:-93,y:0,size:22,color:paper,bold:true,baseline:'middle'});
    if(name.width>175) name.scaleX=175/name.width;
    name.touchEnabled=false;
    const cost=g.text('',{layer:card,x:159,y:0,size:21,color:muted,baseline:'middle',align:'right'});
    cost.touchEnabled=false;
    const gem=g.sprite(undefined,card);
    gem.touchEnabled=false;
    illustration(g,w,gem,'hud-crystal',113,0,26,26);
    const border=g.sprite(p=>p.lineStyle(2,glow).drawRoundRect(-175,-38,350,76,8),card);
    border.touchEnabled=false;
    return {card,border,cost,gem,name};
  });
  const name=words(g,'',457,166,39,paper,{serif:w.language,bold:true});
  const price=words(g,'',459,226,24,glow,{bold:true});
  const lines=[0,1,2].map(i=>words(g,'',459,313+31*i,22,paper));
  const button=w.ui.button('',{x:689,y:471,width:454,role:'primary'},buy);
  action(g,w,'back',110,484,140,back);
  function describe(description:string) {
    const chunks:string[]=[''];
    const tokens=w.language==='en'?(description.match(/\S+\s*/g)??[]):[...description];
    for(const token of tokens) {
      const last=chunks.length-1;
      if(chunks[last].length+token.length>(w.language==='en'?38:20)) chunks.push(token);
      else chunks[last]+=token;
    }
    lines.forEach((label,i) => {
      label.text=(chunks[i]??'').trim();
      label.scaleX=Math.min(1,460/Math.max(1,label.width));
    });
  }
  function select(index:number) {
    selected=index;
    const row=rows[index];
    const currentPage=Math.floor(index/pageSize);
    if(pager) pager.label.text=(currentPage+1)+' / '+pageCount+'   ›';
    cards.forEach((card,i)=>{
      card.card.visible=Math.floor(i/pageSize)===currentPage;
      card.border.visible=i===index;
      const owned=status(rows[i].id);
      card.gem.visible=!owned;
      card.cost.text=owned?w.text('owned'):String(rows[i].price);
      card.cost.color=owned?glow:muted;
      card.name.scaleX=Math.min(1,(owned?166:187)/card.name.width);
    });
    wallet.text=w.text('reportBalance',{n:session.profile.wallet});
    name.text=localName(w,row);
    name.scaleX=Math.min(1,285/(name.width||1));
    price.text=w.text('price',{n:row.price});
    if(illustrationLayer) g.remove(illustrationLayer);
    illustrationLayer=g.sprite(undefined,g.ui);
    illustration(g,w,illustrationLayer,row.icon,841,205,140,140);
    describe(w.language==='en'?row.descriptionEn:row.descriptionZh);
    const shortfall=row.price-session.profile.wallet;
    const reason=status(row.id)?w.text('owned'):shortfall>0?w.text('needCrystals',{n:shortfall}):'';
    button.text=reason||w.text('redeem',{n:row.price});
    if(reason) button.disable(reason);
    else button.enable();

  }
  function buy() {
    const row=rows[selected];
    const result=purchaseUnlock(w,row.id);
    if(result==='purchased'){
      g.sfx.play('gain',{pitch:.74,volume:.65});
      g.sfx.play('recharge',{volume:.55});
      w.ui.toast(localName(w,row)+' · '+w.text('owned'));
    } else if(result==='saveFailed') w.ui.toast(w.text('arenaSaveFailed'));
    else if(button.why) w.ui.toast(button.why);
    select(selected);
  }
  select(selected);
  return {
    buyFirstAvailable() {
      const i=rows.findIndex(row=>!status(row.id) && session.profile.wallet>=row.price);
      if(i<0) return false;
      select(i);
      buy();
      return true;
    },
    update(){
      if(g.keys.pressed('up','left','pad:up','pad:left')) select((selected+rows.length-1)%rows.length);
      if(g.keys.pressed('down','right','tab','pad:down','pad:right')) select((selected+1)%rows.length);
      if(g.keys.pressed('enter','space','pad:a')) buy();
      if(g.keys.pressed('escape','backspace','pad:b')) back();
    }
  };
}
