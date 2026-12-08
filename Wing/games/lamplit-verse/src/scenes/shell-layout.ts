import { wrapPlayWords, type PlayGame, type ViewPart } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

import { paperSceneScope } from './desk-paper.ts';

export const frontRowY=757;
export const pauseAt={x:416,y:36};

/** The shell supplies the bindings, focus, translations and save behaviour.
 * Lay out its public game.show descriptions using the same paper and button sizes as the desk. */
export function fitShellSheets(game:PlayGame,wing:WingContext) {
  fitQuestions(game,wing);
  const show=game.show.bind(game) as PlayGame['show'];
  game.show=(view,options)=>{
    const root=view.root;
    const card=root.type==='panel'?root.children?.[0]:undefined;
    const contents=card?.type==='panel'?card.children:undefined;
    const primary=options?.initialFocus;
    if(!view.modal || root.type!=='panel' || root.name!=='veil' || card?.type!=='panel' ||
        !contents || !contents.some(p=>p.name==='heading') || (primary!=='resume' && primary!=='close'))
      return show(view,options);
    const {height,palette,font}=wing.ui.tokens;
    // A switch in a row, the language's beside its label, takes the row buttons' words, so its words keep clear of it.
    const fit=(part:ViewPart,inRow=false):ViewPart=>{
      if(part.type==='panel' && part.layout==='row')
        return {...part,height:height.secondary,children:part.children?.map(child=>fit(child,true))};
      if(part.type==='toggle')return {...part,height:height.secondary,size:inRow?18:font.body};
      if(part.type!=='button')return part;
      const main=part.name===primary;
      return {...part,height:main?height.primary:height.secondary,
        width:typeof part.width==='number'?Math.max(height.secondary,part.width):part.width,
        size:main?font.body:18,color:main?palette.primary:palette.secondary,
        textColor:main?palette.onPrimary:palette.onSecondary};
    };
    const action=contents.find(p=>p.name===primary);
    if(!action)return show(view,options);
    const children=contents.filter(p=>p!==action && p.type!=='space').map(part=>{
      const fitted=fit(part);
      return primary==='resume' && fitted.type==='button'?{...fitted,width:280}:fitted;
    });
    children.push({type:'space',height:'fill'},{...fit(action),width:'100%'});
    return show({...view,area:'safe',root:{...root,children:[{...card,align:primary==='resume'?'center':card.align,width:410,height:590,children}]},
      skin:{...view.skin,panel:palette.surface,text:palette.onSurface,button:palette.secondary,
        buttonText:palette.onSecondary,accent:palette.primary}},options);
  };
}

/** All destructive choices keep the current scroll on the large gold action. */
let questionOpen=false;
export function readingQuestion(){return questionOpen;}

function fitQuestions(game:PlayGame,wing:WingContext) {
  const native=game.confirm.bind(game);
  game.confirm=(message,options)=>{
    if(!options?.yes || !options.no)return native(message,options);
    if(questionOpen)return Promise.resolve(false);
    const wasPausable=wing.pause.enabled;
    const {height,font,palette,radius}=wing.ui.tokens;
    const scope=paperSceneScope(game).signal;
    return new Promise<boolean>(resolve=>{
      function finish(answer:boolean) {
        scope.removeEventListener('abort',cancel);
        questionOpen=false;
        wing.pause.enabled=wasPausable;
        view.close();
        resolve(answer);
      }
      const cancel=()=>finish(false);
      const view=game.show({label:message,modal:true,area:'safe',
        skin:{panel:palette.surface,panelAlpha:1,text:palette.onSurface,radius,size:font.body},
        root:{type:'panel',card:true,anchor:'center',width:402,height:500,padding:22,gap:16,layout:'column',align:'center',
          children:[{type:'panel',width:'100%',height:'fill',layout:'column',justify:'center',
            children:wrapPlayWords(message,15).map(line=>({type:'text',text:line,height:30,align:'center',size:font.body}))},
            {type:'button',name:'yes',text:options.yes,width:246,height:height.secondary,size:18,
              color:palette.danger,textColor:palette.onDanger},
            {type:'button',name:'no',text:options.no,width:332,height:height.primary,size:font.body,
              color:palette.primary,textColor:palette.onPrimary}]}},
        {initialFocus:'no',dismiss:cancel,bind:{yes:{tap:()=>finish(true)},no:{tap:cancel}}});
      questionOpen=true;
      wing.pause.enabled=false;
      scope.addEventListener('abort',cancel,{once:true});
    });
  };
}

/** On this stage Wing's native corner control needs a wider pressable face. */
export function fitPauseCorner(game:PlayGame) {
  game.after(0,()=>{
    for(let i=0;i<game.ui.numChildren;i++){
      const item=game.ui.getChildAt(i);
      if(item.x!==pauseAt.x || item.y!==pauseAt.y || !('label' in item))continue;
      const bounds=item.getBounds();
      if(bounds.width>0 && bounds.height>0)
        item.scaleX=item.scaleY=Math.max(1,56/Math.min(bounds.width,bounds.height));
    }
  });
}
