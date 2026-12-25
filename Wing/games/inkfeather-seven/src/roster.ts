import { passive } from './artStats.ts';
import { localName, type Game, type Wing } from './data.ts';
import { illustration } from './illustration.ts';
import { action, backdrop, confirmNewRun, figures, glow, ink, menuKeys, muted, night, paper, words } from './interface.ts';
import { expedition, resume, selectCharacter, selectExpedition, session, start } from './session.ts';

export function roster(g:Game,w:Wing,back:()=>void,arts:()=>void,openCase:(id:string)=>void) {
  const c=session.content, heroes=Object.values(c.characters);
  const selected=session.profile;
  let hero=heroes.find(h=>h.id===selected.selectedCharacter) ?? heroes[0];
  let voyage=expedition(), landmark=0, busy=false;
  const lockFor=()=>c.unlocks.find(u=>u.kind==='character'&&u.target===hero.id&&!session.profile.ownedUnlocks.includes(u.id));
  backdrop(g,w,(p,s)=>p.beginFill(night,.97).drawRect(491,s.y,s.x+s.width-491,s.height).endFill());
  const title=words(g,'',514,16,36,paper,{serif:w.language,bold:true});
  // The lines of numbers are set anew whenever the choice changes.
  let numbers: ReturnType<Game['sprite']> | undefined;
  const lockHint=words(g,'',515,392,18,glow,{width:413});
  const artName=words(g,'',578,188,22,paper,{bold:true});

  const control=(text:string,x:number,y:number,width:number,height:number,use:()=>void)=>{
    const tap=()=>{if(!busy){g.sfx.play('tap');use();}};
    const sprite=g.button(text,{x,y,width,height,size:21,color:0x253539,textColor:paper},tap);
    const rim=g.sprite(p=>p.lineStyle(2.5,glow).drawRoundRect(-width/2,-height/2,width,height,8),sprite);
    rim.touchEnabled=false;
    return {sprite,rim,use:tap,activate:use};
  };
  // A longer row becomes a carousel in the same space. Its buttons still run
  // the normal selection and purchase checks, including for locked characters.
  function navigation(cards: ReturnType<typeof control>[], capacity:number, current:()=>number, left:number, right:number, y:number) {
    if(cards.length<=capacity) return cards;
    return [-1,1].map(direction=>{
      const arrow=control(direction<0?'‹':'›',direction<0?left:right,y,76,76,()=>{
        cards[(current()+direction+cards.length)%cards.length].activate();
      });
      arrow.rim.visible=false;
      return arrow;
    });
  }
  const maps=c.maps.map((m,i)=>control(localName(w,m),c.maps.length>2?245:124+i*239,90,224,76,()=>switchTo(m.id,voyage.normal.id)));
  const sheets=c.maps.map(m=>{
    const layer=g.sprite(undefined,g.ui);
    illustration(g,w,layer,m.chart,245,266,462,278);
    const pins=m.landmarks.map((point,i)=>{
      const x=245+point.x/m.halfWidth*218,y=266+point.z/m.halfDepth*132;
      const pin=g.sprite(p=>p.beginFill(ink,.89).lineStyle(2,paper).drawCircle(0,0,12).endFill(),layer);
      pin.x=x; pin.y=y;pin.touchEnabled=false;
      const label=g.text(String(i+1),{x:0,y:0,layer:pin,size:21,color:paper,bold:true,align:'center',baseline:'middle'});
      label.touchEnabled=false;
      const ring=g.sprite(p=>p.lineStyle(3,glow).drawCircle(0,0,16),pin);
      return ring;
    });
    return {layer,pins};
  });
  const landmarkButton=control('',245,391,460,76,()=>{
    if(voyage.map.landmarks.length){landmark=(landmark+1)%voyage.map.landmarks.length;refresh();}
  });
  landmarkButton.rim.visible=false;
  const heroCards=heroes.map((row,i)=>{
    const card=control(localName(w,row),heroes.length>2?722:613+i*212,112,202,76,()=>{
      const sealed=c.unlocks.some(u=>u.kind==='character'&&u.target===row.id&&!session.profile.ownedUnlocks.includes(u.id));
      if(!sealed&&!selectCharacter(w,row.id)){w.ui.toast(w.text('arenaSaveFailed'));return;}
      hero=row;refresh();

    });
    card.sprite.label.x+=29;
    illustration(g,w,card.sprite,row.portrait,-63,0,68,68);
    if(c.unlocks.some(u=>u.kind==='character'&&u.target===row.id&&!session.profile.ownedUnlocks.includes(u.id)))
      illustration(g,w,card.sprite,'hud-lock',78,17,21,21);
    return card;
  });
  const icons=heroes.map(row=>{
    const layer=g.sprite(undefined,g.ui);
    illustration(g,w,layer,c.weapons[row.weapon].icon,542,213,52,52);
    return layer;
  });
  const inks=c.difficulties.map((d,i)=>control(localName(w,d),c.difficulties.length>3?722:579+i*141,292,132,76,()=>switchTo(voyage.map.id,d.id)));
  const mapNav=navigation(maps,2,()=>c.maps.findIndex(m=>m.id===voyage.map.id),69,421,90);
  const heroNav=navigation(heroCards,2,()=>heroes.indexOf(hero),550,894,112);
  const difficultyNav=navigation(inks,3,()=>c.difficulties.findIndex(d=>d.id===voyage.normal.id),550,894,292);
  const primary=w.ui.button('',{x:722,y:468,width:401,role:'primary'},enter);
  const exit=action(g,w,'back',86,482,130,back);
  const book=action(g,w,'artsPreview',385,482,161,arts);
  const menu:Parameters<typeof menuKeys>[1]=[];
  function switchTo(id:string,difficulty:string){
    if(!selectExpedition(w,id,difficulty)){w.ui.toast(w.text('arenaSaveFailed'));return;}
    if(voyage.map.id!==id)landmark=0;
    voyage=expedition();refresh();
  }
  function sameRun(){
    const r=session.run;
    return r?.outcome==='playing'&&r.characterId===hero.id&&r.mapId===voyage.map.id&&r.difficultyId===voyage.normal.id;
  }
  function refresh(){
    const m=voyage.map,d=voyage.normal,art=c.weapons[hero.weapon],lock=lockFor();
    const owned = c.unlocks.filter(u=>u.kind==='passive' && session.profile.ownedUnlocks.includes(u.id));
    const hp=hero.hp+passive({passives:Object.fromEntries(owned.map(u=>[u.target,1]))},c,'health');
    lockHint.text=lock?w.text('unlockHeroAtCase',{n:lock.price}):'';
    lockHint.scaleX=Math.min(1,413/Math.max(1,lockHint.width));
    title.text=localName(w,m);
    if(numbers) g.remove(numbers);
    const page=numbers=g.sprite(undefined,g.ui);
    const line=(text:string,x:number,y:number,color=muted)=>
      figures(g,page,text,x,y,{size:21,color,accent:glow,grow:1.2,width:x>550?345:413});
    line(w.text('heroSpec',{hp,s:hero.speed}),515,173,paper);
    artName.text=localName(w,art);
    line(w.text('cutSpecs',{d:art.damage,s:art.cooldown}),578,231);
    const details=w.text('expeditionPreview',{hp:Math.ceil(c.ant.hp*d.hp),damage:Math.round(d.damage*100),spawn:Math.round(d.spawn*100),reward:Math.round(d.reward*100)}).split('\n');
    line(details[0],515,351,paper); line(details[1],515,375);
    maps.forEach((card,i)=>{
      const active=c.maps[i].id===m.id;card.rim.visible=active;sheets[i].layer.visible=active;
      card.sprite.visible=maps.length<=2||active;
      sheets[i].pins.forEach((pin,j)=>pin.visible=j===landmark);
    });
    landmarkButton.sprite.visible=m.landmarks.length>0;
    if(m.landmarks.length) landmarkButton.sprite.label.text=(landmark+1)+' / '+m.landmarks.length+'     '+localName(w,m.landmarks[landmark])+'    ›';
    heroCards.forEach((card,i)=>{
      card.rim.visible=heroes[i].id===hero.id;icons[i].visible=card.rim.visible;
      card.sprite.visible=heroes.length<=2||card.rim.visible;
      card.sprite.alpha=c.unlocks.some(u=>u.kind==='character'&&u.target===heroes[i].id&&!session.profile.ownedUnlocks.includes(u.id)) ? .63 : 1;
    });
    inks.forEach((card,i)=>{
      card.rim.visible=c.difficulties[i].id===d.id;
      card.sprite.visible=inks.length<=3||card.rim.visible;
    });
    menu.splice(0,menu.length,{use:enter,sprite:primary.sprite},...mapNav,
      ...(m.landmarks.length?[landmarkButton]:[]),...heroNav,...difficultyNav,book,exit);
    primary.text=lock?w.text('case')+' · '+w.text('price',{n:lock.price}):
      w.text(sameRun()?'continue':session.run?.outcome==='playing'?'newRun':'openChart');
  }
  async function enter(){
    if(busy)return;
    const lock=lockFor();
    if(lock){openCase(lock.id);return;}
    busy=true;
    try{
      if(sameRun()){resume(g,w);return;}
      if(session.run?.outcome==='playing'&&!await confirmNewRun(g,w))return;
      start(w);
    }finally{busy=false;}
  }
  refresh();
  const keys=menuKeys(g,menu,back);
  return {update:()=>{if(!busy)keys();},arts:book.use,
    temple:()=>maps[Math.max(0,c.maps.findIndex(m=>m.terrain==='temple'))].use(),enter};
}
