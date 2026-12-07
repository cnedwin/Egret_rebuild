import type { PlayGame, ViewDescription, ViewPart } from '@egret/2d';
import { harborTheme } from './paper.ts';

const {palette, font, height, radius}=harborTheme;

// Keep Wing's modal lifecycle, bindings, focus and language handling. Lay out its named parts
// in stage units so a volume step has the same touch area as a control on the pier.
function harborDialog(view:ViewDescription):ViewDescription {
  const veil=view.root;
  if(!view.modal || veil.type!=='panel' || veil.name!=='veil')return view;
  const card=veil.children?.[0];
  if(card?.type!=='panel' || card.name!=='card' || !card.children)return view;
  const parts=card.children;
  const heading=parts.find(p=>p.name==='heading');
  const primary=parts.find(p=>p.name==='resume' || p.name==='close');
  if(heading?.type!=='text' || primary?.type!=='button')return view;
  const children:ViewPart[]=[{...heading,x:28,y:18,width:780,height:44,size:font.title,align:'left'}];
  const rows=parts.filter(p=>p.type==='panel');
  if(rows.length){
    for(const [i,row] of rows.entries()){
      if(row.type!=='panel')continue;
      if(row.children?.some(part=>part.type==='toggle')){
        children.push({...row,x:520,y:58,width:288,height:126,layout:'free',children:row.children.map((part,j)=>
          part.type==='text'?{...part,x:0,y:0,width:260,height:35,size:font.body}:
          {...part,x:(j-1)*149,y:42,width:139,height:height.secondary,size:font.caption})});
        continue;
      }
      children.push({...row,x:28,y:86+i*90,
        width:460,height:height.secondary,gap:8,
        children:row.children?.map(part=>{
          if(part.type==='button')return {...part,width:height.secondary,size:font.title};
          if(part.type==='text')return {...part,size:font.body,width:105};
          if(part.type==='bar')return {type:'panel',layout:'free',width:'fill',children:[{...part,x:0,y:29,width:'100%',height:18}]};
          return part;
        })});
    }
    const calm=parts.find(p=>p.name==='calm');
    if(calm)children.push({...calm,x:520,y:202,width:288,height:height.secondary});
  }else if(primary.name==='resume'){
    parts.filter(p=>p.type==='button' && p!==primary).forEach((part,i)=>{
      children.push({...part,x:28+(i%2)*302,y:86+Math.floor(i/2)*88,width:286,height:height.secondary});
    });
  }else{
    const lines:ViewPart[]=[];
    for(const part of parts){
      if(part.type!=='text' || part===heading)continue;
      const words=String(part.text??'').match(/[A-Za-z0-9]+|./gu)??[];
      let text='',width=0;
      for(const word of words){
        const advance=[...word].reduce((n,ch)=>n+(ch.charCodeAt(0)>255?1:.58),0)*font.caption;
        if(width+advance>754 && text && !/^[)）、。，:：]$/u.test(word)){
          lines.push({type:'text',text,size:font.caption,align:'left',width:776,height:26});text='';width=0;
        }
        text+=word;width+=advance;
      }
      lines.push({...part,text,size:font.caption,align:'left',width:776,height:30});
    }
    children.push({type:'panel',x:28,y:72,width:776,height:240,layout:'column',...(lines.length>7?{scroll:'vertical' as const}:{}),gap:3,
      children:lines});
  }
  children.push({...primary,x:510,y:326,width:298,height:height.primary,size:font.body,
    color:palette.primary,textColor:palette.onPrimary});
  return {...view,area:'safe',uiScale:false,skin:{...view.skin,panel:palette.surface,text:palette.onSurface,
    button:palette.secondary,buttonText:palette.onSecondary,track:palette.secondary,accent:palette.primary,
    size:font.body,radius},root:{...veil,children:[{...card,width:836,height:434,padding:0,
      layout:'free',color:palette.surface,children}]}};
}

export function fitShellViews(game:PlayGame){
  const show=game.show;
  game.show=(view,options)=>show(harborDialog(view),options);
  game.scope.use({dispose(){game.show=show;}});
}
