import { localName, type Game, type Wing } from './data.ts';
import { galleryIllustrations } from './illustration.ts';
import { galleryPage } from './galleryPage.ts';
import { session } from './session.ts';
import { newRun } from './state.ts';
import { recipeBook } from './recipeBook.ts';
import { displayFont, action, backdrop, figures, glow, ink, jade, night, paper, words } from './interface.ts';

const pageSize=8;
export function prepareGallery(g:Game,w:Wing) {
  return galleryIllustrations(g,w).prepare(Object.values(session.content.weapons).slice(0,pageSize).map(row=>row.icon));
}

/** The field guide uses the exact rows that are offered during a run. */
export function artGallery(g: Game, w: Wing, back: () => void) {
  const c = session.content, en = w.language === 'en';
  const art=galleryIllustrations(g,w), signal=w.scenes.scope.signal;
  let tab = 0, focus = 0, page=-1;
  const pages=galleryPage(()=>!signal.aborted && w.scenes.current==='arts');
  let wantedTab=0, wantedFocus=0;
  let book:ReturnType<typeof recipeBook>|undefined;
  function inspect() {
    if(book) return;
    pages.cancel();
    wantedTab=tab;wantedFocus=focus;
    const run=session.run?.outcome==='playing'?session.run:newRun(c,1,'preview','mobile',session.profile);
    book=recipeBook(g,w,c,run,()=>{book=undefined;},group()[focus].id);
  }
  let grid: ReturnType<Game['sprite']>, detail: ReturnType<Game['sprite']>;
  backdrop(g,w,(p,s)=>p.beginFill(night).drawRect(570,s.y,s.x+s.width-570,s.height).endFill());
  words(g,w.text('artsPreview'),36,54,32,ink,{bold:true,serif:w.language});
  const tabs = [0,1].map(i=>g.button(w.text(i ? 'cardPassive' : 'cardWeapon'),
    {x:322+i*135,y:89,width:123,height:76,size:21,color:0x254449,textColor:paper},()=>switchTab(i)));
  action(g,w,'evoBook',765,483,298,inspect,'primary');
  const group = (which=tab) => Object.values(which ? c.passives : c.weapons);
  const maxPages=Math.ceil(Math.max(Object.keys(c.passives).length,Object.keys(c.weapons).length)/pageSize);
  const pager=maxPages>1?g.button('1 / '+maxPages+'   ›',{x:285,y:493,width:156,height:76,size:22,color:0x254449,textColor:paper},()=>{
    const next=(page+1)%Math.ceil(group().length/pageSize);
    g.sfx.play('tap');show(tab,next*pageSize);
  }):undefined;
  let frames: ReturnType<Game['sprite']>[] = [];
  // Only a direct cold entry or an unavailable replacement sees this ink
  // seal. Page changes keep the previous complete page while preparing art.
  function paint(parent:ReturnType<Game['sprite']>,id:string,name:string,x:number,y:number,size:number) {
    if(art.paint(parent,id,x,y,size,size)) return;
    const seal=g.sprite(p=>p.beginFill(0x203738).drawCircle(0,0,size*.38).endFill()
      .lineStyle(2,0x608f87).drawCircle(0,0,size*.32),parent);
    seal.x=x;seal.y=y;seal.touchEnabled=false;
    const initial=g.text(name.substring(0,1),{layer:seal,align:'center',baseline:'middle',size:size*.42,
      fontFamily:displayFont(w.language),color:glow});
    initial.touchEnabled=false;
  }
  function present(which:number,i:number,refresh=false) {
    if(which!==tab || refresh) page=-1;
    tab=which;
    focus = i;
    tabs.forEach((b,j)=>{b.alpha=tab===j?1:.63;});
    const nextPage=Math.floor(i/pageSize);
    if(nextPage!==page) drawPage(nextPage);
    frames.forEach((f,j)=>{f.visible=j===i%pageSize;});
    if (detail) g.remove(detail);
    detail = g.sprite(undefined,g.ui);
    const row = group()[i];
    const txt = (value: string,y: number,size: number,color: number,bold=false) => {
      const n=g.text(value,{x:765,y,align:'center',layer:detail,size:Math.max(21,size),color,bold,baseline:'middle'});
      if(n.width>350) n.scaleX=350/n.width;
    };
    paint(detail,row.icon,en?row.en:row.zh,765,154,190);
    txt(en?row.en:row.zh,287,32,paper,true);
    const description = en?row.descriptionEn:row.descriptionZh;
    if(en && description.length>39) {
      const space=description.indexOf(' ',17);
      txt(description.slice(0,space),328,19,0xc5d5d2);
      txt(description.slice(space+1),351,19,0xc5d5d2);
    } else txt(description,340,19,0xc5d5d2);
    const weapon=c.weapons[row.id];
    if(weapon) figures(g,detail,w.text('cutSpecs',{d:weapon.damage,s:weapon.cooldown}),765,387,
      {size:21,color:0xc5d5d2,accent:glow,grow:1.35,align:'center',width:350});
    if(weapon?.minLevel>1) txt(w.text('sevenGate',{level:weapon.minLevel}),417,18,0xaabdbd);
    const unlock=weapon?.unlock && c.unlocks.find(u=>u.id===weapon.unlock);
    if(unlock) txt(w.text(session.profile.ownedUnlocks.includes(unlock.id)?'owned':'chainGate',
      {name:localName(w,unlock)}),weapon.minLevel>1?441:417,18,0xaabdbd);
  }
  function show(which:number,i:number) {
    const start=Math.floor(i/pageSize)*pageSize;
    wantedTab=which;wantedFocus=i;
    const icons=group(which).slice(start,start+pageSize).map(row=>row.icon);
    const ready=art.complete(icons);
    if(!ready && page<0) present(which,i);
    pages.show(ready,()=>art.prepare(icons),refresh=>present(which,i,refresh));
  }
  function switchTab(i:number) {
    show(i,0);
  }
  function drawPage(index:number) {
    page=index;
    if(grid) g.remove(grid);
    grid=g.sprite(undefined,g.ui);
    frames=[];
    const rows=group(), pages=Math.ceil(rows.length/pageSize);
    if(pager){
      pager.visible=pages>1;
      pager.label.text=(index+1)+' / '+pages+'   ›';
    }
    rows.slice(index*pageSize,(index+1)*pageSize).forEach((row,j)=>{
      const x=99+(j%4)*130, y=211+Math.floor(j/4)*153;
      const button=g.button(en?row.en:row.zh,{layer:grid,x,y,width:116,height:144,color:0x142328,size:18,textColor:paper},
        ()=>{g.sfx.play('tap');show(tab,index*pageSize+j);});
      button.label.scaleX=Math.min(1,110/Math.max(1,button.label.width));
      button.label.visible=false;
      paint(button,row.icon,en?row.en:row.zh,0,-26,82);
      const title=localName(w,row);
      const name=g.text(title,{layer:button,x:0,y:49,size:21,color:paper,align:'center',baseline:'middle'});
      if (en && name.width>110 && title.includes(' ')) {
        const split=title.lastIndexOf(' ');
        name.text=title.slice(0,split)+'\n'+title.slice(split+1);
        name.y=43;
      }
      if(name.width>110) name.scaleX=110/name.width;
      name.touchEnabled=false;
      const rim=g.sprite(p=>p.lineStyle(3,jade).drawRect(-58,-72,116,144),button);
      rim.touchEnabled=false;
      frames.push(rim);
    });
  }
  switchTab(0);
  // Warm the other tab once the initial six weapons have priority.
  void art.prepare(group(1).slice(0,pageSize).map(row=>row.icon));
  action(g,w,'back',106,492,152,back);
  return () => {
    if(book){book.update();return;}
    if(g.keys.pressed('q','pad:y') || (tab===1 && g.keys.pressed('tab','pad:down','down'))) {inspect();return;}
    const n=group(wantedTab).length;
    if(g.keys.pressed('left','pad:left')) show(wantedTab,(wantedFocus+n-1)%n);
    if(g.keys.pressed('right','pad:right')) show(wantedTab,(wantedFocus+1)%n);
    if(g.keys.pressed('up','down','tab','pad:up','pad:down')) switchTab(1-wantedTab);
    if(g.keys.pressed('enter','pad:a')) inspect();
    if(g.keys.pressed('escape','backspace','pad:b')) back();
  };
}
