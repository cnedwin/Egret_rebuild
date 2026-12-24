import { boardingPass } from './boarding-pass.ts';
import type { PlayButton, ViewDescription, ViewPart, ViewPanel } from '@egret/3d';
import { type Game, type Wing, art, pic } from './paper.ts';
import { ticketTheme } from './theme.ts';
import { onWindow, shift } from '../edges.ts';

const { palette, font, height, radius } = ticketTheme;

/** Wing sets a credit's role, smaller, over its name where the two would not fit its own card on one line. This card
 * is wider: a role and its name share a line again, as a row of the credits table has them, where the line fits
 * `room` at `size` (a Chinese character about one size wide, any other about half of one). */
function joinRoles(parts:ViewPart[],room:number,size:number):ViewPart[] {
  const wide=(text:string)=>[...text].reduce((sum,c)=>sum+(c.charCodeAt(0)>255?1:.5),0)*size;
  const joined:ViewPart[]=[];
  for(let i=0;i<parts.length;i++){
    const part=parts[i], next=parts[i+1];
    const text=part.type==='text' && next?.type==='text'?String(part.text)+String.fromCharCode(0x3000)+String(next.text):'';
    if(part.type==='text' && next?.type==='text' && (part.size??0)<(next.size??0) && wide(text)<=room){
      joined.push({...next,text});
      i++;
    }else joined.push(part);
  }
  return joined;
}

// Wing supplies the words, bindings, focus order and save callbacks. Its stock cards
// use a portrait column. Reflow those same named parts on the landscape stage.
// A view reflowed already is drawn as it is: its lines are no longer parts of the card.
function shellLayout(view:ViewDescription):ViewDescription {
  const veil=view.root;
  if(!view.modal || view.uiScale===false || veil.type!=='panel' || veil.name!=='veil')return view;
  const card=veil.children?.[0];
  if(card?.type!=='panel' || card.name!=='card')return view;
  const parts=card.children??[];
  const primary=parts.find(p=>p.name==='resume')??parts.find(p=>p.name==='close');
  if(!primary)return view;
  const settings=parts.some(p=>p.name==='calm');
  const credits=parts.some(p=>p.name==='line0');
  const children:ViewPart[]=[];
  const heading=parts.find(p=>p.name==='heading');
  if(heading?.type==='text')children.push({...heading,x:28,y:16,width:780,height:50,size:font.title,align:'left'});
  if(settings){
    let row=0;
    for(const part of parts){
      if(part.type==='panel'){
        const language=part.children?.some(p=>p.name==='languageLabel');
        children.push({...part,x:language?461:28,y:language?78:78+row++*88,width:language?371:409,height:height.secondary,
          children:part.children?.map(p=>{
            if(p.type==='text')return {...p,width:language?96:128,size:font.caption};
            if(p.type==='bar')return {...p,color:0x8ed6c1};
            if(p.type==='button')return {...p,width:height.secondary,size:font.body};
            return p;
          })});
      }else if(part.name==='calm')children.push({...part,x:461,y:166,width:371,height:height.secondary});
    }
  }else if(credits){
    const lines=joinRoles(parts.filter(p=>p.name?.startsWith('line')),780,font.caption).map(p=>({...p,height:48}));
    children.push({type:'panel',x:28,y:78,width:804,height:225,layout:'column',scroll:'vertical',children:lines.map(p=>p.type==='text'?{...p,size:font.caption,align:'left'}:p)});
  }else{
    const others=parts.filter(p=>p.type==='button'&&p!==primary);
    others.forEach((p,i)=>children.push({...p,x:28+(i%2)*410,y:90+Math.floor(i/2)*88,width:390,height:height.secondary}));
  }
  children.push({...primary,x:483,y:331,width:349,height:height.primary});
  const sheet:ViewPanel={...card,width:860,height:438,padding:0,layout:'free',children};
  return {...view,uiScale:false,skin:{...view.skin,panel:palette.surface,text:palette.onSurface,button:palette.secondary,
    buttonText:palette.onSecondary,track:palette.secondary,accent:palette.primary,radius,size:font.body},root:{...veil,children:[sheet]}};
}

// Wing restarts the game for every change of screen, and setup runs again on the same game. Wing hands each setup the
// game's own show to wrap, so a view is reflowed once.
export function styleShellViews(g:Game){
  const show=g.show;
  g.show=(view,options)=>show(shellLayout(view),options);
}

// Wing mounts the native footer and pause control after scene setup. Keep their
// screen actions and fit their touch targets. Continue uses the same resume callback as the front.
export const frontRowY=460;

/** Wing places its own keys on the design. These follow the corner of the window that `side` and `rim` name. */
function follow(g:Game,node:{x:number;y:number;readonly isDisposed:boolean},side:'left'|'right',rim:'top'|'bottom'){
  const {x,y}=node;
  onWindow(()=>{
    if(node.isDisposed)return;
    const at=shift(g,side,rim);
    node.x=x+at.x;node.y=y+at.y;
  });
}
export function fitShellButtons(g:Game,w:Wing,resumeTitle:()=>void){
  const title=w.scenes.current==='title';
  const footer:PlayButton[]=[];
  for(let i=0;i<g.ui.numChildren;i++){
    const node=g.ui.getChildAt(i) as PlayButton;
    if(!node.label)continue;
    if(title && node.y===frontRowY)footer.push(node);
    if(!title && node.x===914 && node.y===44 && node.label.text==='II'){
      // The pause key shows its picture, two stopped pendulum rods, in place of Wing's lettering.
      node.scaleX=node.scaleY=height.secondary/48;
      node.label.visible=false;
      void pic(g,art(w,'hud-pause'),0,0,28,28,node as unknown as Game['ui']);
      follow(g,node,'right','top');
    }
  }
  const saved=footer.length===3;
  footer.forEach((node,i)=>{
    const main=saved && i===0;
    if(main){
      const words=node.label.text;
      g.remove(node);
      const pass=w.ui.button(words,{x:800,y:462,width:246,height:height.primary,size:font.body,role:'primary'},resumeTitle);
      boardingPass(pass);
      follow(g,pass.sprite,'right','bottom');
      return;
    }
    const bounds=node.getBounds();
    node.x=132+(i-Number(saved))*213;
    node.scaleX=192/bounds.width;
    node.scaleY=height.secondary/bounds.height;
    node.label.scaleX=1/node.scaleX;
    node.label.scaleY=1/node.scaleY;
    node.label.size=font.caption;
    const p=node.graphics,width=bounds.width,h=bounds.height;
    p.clear().beginFill(0x132e3f,.91).drawRoundRect(-width/2,-h/2,width,h,4).endFill();
    p.lineStyle(1,0x88baca,.68).drawRoundRect(-width/2+2,-h/2+2,width-4,h-4,4);
    p.lineStyle();
    for(const x of [-1,1])for(const y of [-1,1]){
      p.beginFill(0xffc374,.8).drawCircle(x*(width/2-6),y*(h/2-6),1.2).endFill();
    }
    follow(g,node,'left','bottom');
  });
}
