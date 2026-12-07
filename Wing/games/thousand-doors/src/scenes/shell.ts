import type { PlayButton, PlayGame, ViewDescription, ViewPart } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { gameRows } from '../data.ts';
import { printedLines } from './draft.ts';
import { theme } from './street.ts';

const { palette, font, height } = theme;
const styled = new WeakSet<PlayGame>();

// Wing supplies the words, actions, focus and persistence. Fit its three modal
// cards to this portrait stage, including the volume buttons inside each row.
function fitDialog(view:ViewDescription,en:boolean):ViewDescription {
  const veil=view.root;
  if(!view.modal || veil.type!=='panel' || veil.name!=='veil') return view;
  const card=veil.children?.[0];
  if(card?.type!=='panel' || card.name!=='card') return view;
  const parts=card.children??[];
  const forward=parts.find(part=>part.name==='resume' || part.name==='close');
  if(forward?.type!=='button') return view;
  function fit(part:ViewPart):ViewPart {
    if(part.type==='panel' && part.layout==='row')
      return {...part,height:height.secondary,children:part.children?.map(fit)};
    if(part.type==='button') return {...part,height:height.secondary,size:font.body,
      width:part.width===44?height.secondary:part.width,color:palette.secondary,textColor:palette.onSecondary};
    if(part.type==='toggle') return {...part,height:height.secondary,size:font.body};
    if(part.type==='text') {
      if(part.name==='heading') return {...part,size:font.title,height:48,color:palette.primary};
      return {...part,size:font.body};
    }
    return part;
  }
  const content:ViewPart[]=[];
  for(const part of parts) {
    if(part===forward || part.type==='space') continue;
    if(part.type==='text' && part.name?.startsWith('line')) {
      const lines=printedLines(String(part.text??''),en,font.caption,370);
      lines.forEach((text,i)=>content.push({...part,name:i?part.name+'_'+i:part.name,
        text,size:font.caption,height:28}));
    } else content.push(fit(part));
  }
  const primary:ViewPart={...forward,height:height.primary,size:font.body+3,color:palette.primary,textColor:palette.onPrimary};
  return {...view,skin:{...view.skin,panel:palette.surface,text:palette.onSurface,button:palette.secondary,
    buttonText:palette.onSecondary,accent:palette.primary,track:palette.secondary,radius:theme.radius,size:font.body},
    root:{...veil,children:[{...card,width:416,height:614,gap:10,padding:18,
      children:[...content,{type:'space',height:'fill'},primary]}]}};
}

export function fitWingDialogs(game:PlayGame,w:WingContext) {
  if(styled.has(game)) return;
  styled.add(game);
  const show=game.show.bind(game) as PlayGame['show'];
  game.show=(view,options)=>show(fitDialog(view,w.language==='en'),options);
}

export function mountPauseSeal(game:PlayGame,w:WingContext) {
  if(w.autoplay) return;
  game.after(0,()=>{
    for(let i=0;i<game.ui.numChildren;i++) {
      const button=game.ui.getChildAt(i) as PlayButton;
      if(button.x!==416 || button.y!==47 || button.label?.text!=='II') continue;
      const row=gameRows<{id:string;pauseEn:string;pauseZh:string}>(w,'strings').find(row=>row.id==='resume')!;
      button.label.text=w.language==='en'?row.pauseEn:row.pauseZh;
      button.label.visible=false;
      w.slot2d('ui-pause',{x:0,y:0,width:44,height:44,layer:button,role:'pause-seal'});
      button.scaleX=button.scaleY=64/48;
      break;
    }
  });
}
