/** 将合笔配方的实际需求与本局进度整理为图鉴条目。 */
import type { Content } from './content.ts';
import { localName, type Game, type Wing } from './data.ts';
import { evolutionProgress } from './growth.ts';
import { illustration } from './illustration.ts';
import { backdrop, coverInterface, figures, onStage, uiLayer, glow, ink, jade, night, paper } from './interface.ts';
import type { Run } from './state.ts';

/** Read-only leaf of both the field guide and the current hand. Opening it
 * never deals a new hand or advances the combat clock. */
export function recipeBook(g:Game,w:Wing,c:Content,r:Run,close:()=>void,artId?:string) {
  const recipes=Object.values(c.evolutions);
  const direct=recipes.findIndex(v=>v.id===artId || v.main===artId);
  let selected=direct>=0?direct:Math.max(0,recipes.findIndex(v=>v.support===artId || v.passive===artId));
  const covered=coverInterface(g);
  const page=g.sprite(undefined,g.ui);
  const left=backdrop(g,w,(p,s)=>p.beginFill(night).drawRect(s.x,s.y,307-s.x,s.height).endFill()
    .beginFill(paper).drawRect(307,s.y,s.x+s.width-307,s.height).endFill(),page);
  left.touchEnabled=page.touchEnabled=true;
  type Layer=typeof page;
  const text=(layer:Layer,s:string,x:number,y:number,size:number,color:number,bold=false,width=0)=>{
    const label=g.text(s,{layer,x,y,size:Math.max(21,size),color,bold,baseline:'middle'});
    if(width && label.width>width) label.scaleX=width/label.width;
    label.touchEnabled=false;
    return label;
  };
  // The sheet starts at the fold and grows until it covers what the window shows to the right of it.
  const sheet=g.sprite(undefined,page);
  illustration(g,w,sheet,'report-paper',326.5,270,653,540);
  onStage(g,w,()=>{
    if(sheet.isDisposed) return;
    const s=g.screen;
    sheet.x=307; sheet.y=s.y;
    sheet.scaleX=sheet.scaleY=Math.max((s.x+s.width-307)/653,s.height/540);
  });
  text(page,w.text('artsPreview'),34,41,19,glow,true);
  text(page,w.text('evoBook'),32,89,43,paper,true,265);
  const pageSize=4, pageCount=Math.ceil(recipes.length/pageSize);
  const pager=pageCount>1?g.button('1 / '+pageCount+'   ›',{layer:page,x:152,y:492,width:164,height:76,size:22,color:0x223236,textColor:paper},()=>{
    g.sfx.play('tap');show(((Math.floor(selected/pageSize)+1)%pageCount)*pageSize);
  }):undefined;
  let detail:Layer;
  const entries=recipes.map((v,i)=>{
    const button=g.button(localName(w,v),{layer:page,x:152,y:169+84*(i%pageSize),width:251,height:76,color:0x223236},()=>{
      if(i!==selected) g.sfx.play('tap');
      show(i);
    });
    button.label.visible=false;
    illustration(g,w,button,v.icon,-88,0,59,59);
    text(button,localName(w,v),-43,0,23,paper,true,154);
    const active=g.sprite(p=>p.lineStyle(2,glow).drawRoundRect(-125,-38,250,76,8),button);
    active.touchEnabled=false;
    return {button,active};
  });
  function show(i:number) {
    selected=i;
    const currentPage=Math.floor(i/pageSize);
    if(pager) pager.label.text=(currentPage+1)+' / '+pageCount+'   ›';
    entries.forEach(({button,active},j)=>{
      button.visible=Math.floor(j/pageSize)===currentPage;
      active.visible=i===j;
    });
    if(detail) g.remove(detail);
    detail=g.sprite(undefined,page);
    const v=recipes[i];
    illustration(g,w,detail,v.icon,412,105,139,139);
    const formed=r.evolutions[v.main]===v.id;
    text(detail,localName(w,v)+(formed?'   ✓':''),505,75,34,ink,true,412);
    const template=w.language==='en'?v.detailEn:v.detailZh;
    const body=template.replace(/\{(\w+)(%)?\}/g,(_match,key:keyof typeof v.params,percent)=>{
      const amount=v.params[key]!;
      return percent?Math.round(amount*100)+'%':String(amount);
    });
    const tokens=w.language==='en'?(body.match(/\S+\s*/g)??[]):(body.match(/[^，。！？]+[，。！？]?/g)??[]);
    let line='',lineCount=0;
    function flush() {
      figures(g,detail,line.trim(),506,120+lineCount++*23,{size:21,grow:1.1,color:0x364a4b,accent:jade,width:405});
      line='';
    }
    for(const token of tokens){
      if(line && line.length+token.length>(w.language==='en'?43:21)) flush();
      line+=token;
    }
    if(line) flush();
    const progress=evolutionProgress(r,c,v);
    progress.forEach((part,j)=>{
      const y=225+j*74, row=c.weapons[part.id] ?? c.passives[part.id];
      const source=j===0?'evoMain':j===1?'evoSupport':'cardPassive';
      const bar=g.sprite(p=>{
        p.lineStyle(1,0x9dafa9,.6).moveTo(342,y+35).lineTo(919,y+35);
        for(let k=0;k<part.required;k++) p.beginFill(k<part.rank?jade:0xc7cfca).drawRect(787+k*20,y+5,15,5).endFill();
      },detail);
      bar.touchEnabled=false;
      illustration(g,w,detail,row.icon,369,y,47,47);
      text(detail,w.text(source),408,y,18,jade,true,81);
      text(detail,localName(w,row),506,y,24,ink,true,245);
      if(part.locked) illustration(g,w,detail,'hud-lock',761,y,25,25);
      text(detail,part.rank+' / '+part.required,787,y-12,19,jade,true);
    });
  }
  function dismiss(){g.sfx.play('tap');g.remove(page);covered.restore();close();}
  show(selected);
  w.ui.button(w.text('back'),{layer:uiLayer(page),x:759,y:476,width:298,role:'primary'},dismiss);
  covered.raisePause();
  return {
    dismiss,
    update(){
      const prev=g.keys.pressed('left','up','pad:left','pad:up');
      const next=g.keys.pressed('right','down','tab','pad:right','pad:down');
      if(prev||next) show((selected+(prev?-1:1)+recipes.length)%recipes.length);
      if(g.keys.pressed('escape','backspace','q','enter','pad:y','pad:a','pad:b')) dismiss();
    }
  };
}
