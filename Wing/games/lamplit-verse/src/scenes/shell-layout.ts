import { wrapPlayWords, type PlayGame, type ViewDescription, type ViewPart } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

import { softenBehind } from './depth.ts';
import { paperSceneScope } from './desk-paper.ts';
import type { Stand } from './stand.ts';

export const frontRowY=757;
export const pauseAt={x:416,y:36};

/** The shell supplies the bindings, focus, translations and save behaviour.
 * Lay out its public game.show descriptions using the same paper and button sizes as the desk. */
export function fitShellSheets(game:PlayGame,wing:WingContext) {
  fitQuestions(game,wing);
  const show=game.show.bind(game) as PlayGame['show'];
  game.show=(view,options)=>{
    const opened=show(sheet(view,options?.initialFocus),options);
    // Whatever Wing opens over a scene has the scene out of focus behind it.
    if(view.modal) {menu=opened; softenBehind('menu',true);}
    return opened;
  };
  function sheet(view:ViewDescription,primary?:string):ViewDescription {
    const root=view.root;
    const card=root.type==='panel'?root.children?.[0]:undefined;
    const contents=card?.type==='panel'?card.children:undefined;
    if(!view.modal || root.type!=='panel' || root.name!=='veil' || card?.type!=='panel' ||
        !contents || !contents.some(p=>p.name==='heading') || (primary!=='resume' && primary!=='close'))
      return view;
    const {height,palette,font,radius}=wing.ui.tokens;
    // A switch in a row, the language's beside its label, is set in small words, so that they keep clear of it.
    const fit=(part:ViewPart,inRow=false):ViewPart=>{
      if(part.type==='panel' && part.layout==='row')
        return {...part,height:height.secondary,children:part.children?.map(child=>fit(child,true))};
      if(part.type==='toggle')return {...part,height:height.secondary,size:inRow?font.caption:font.body};
      if(part.type!=='button')return part;
      const main=part.name===primary;
      return {...part,height:main?height.primary:height.secondary,
        width:typeof part.width==='number'?Math.max(height.secondary,part.width):part.width,
        size:main?font.body:18,color:main?palette.primary:palette.secondary,
        textColor:main?palette.onPrimary:palette.onSecondary};
    };
    const action=contents.find(p=>p.name===primary);
    if(!action)return view;
    const children=contents.filter(p=>p!==action && p.type!=='space').map(part=>{
      const fitted=fit(part);
      return primary==='resume' && fitted.type==='button'?{...fitted,width:280}:fitted;
    });
    children.push({type:'space',height:'fill'},{...fit(action),width:'100%'});
    // As high as what it holds, with some air over the main button.
    const tall=children.reduce((sum,part)=>sum+(typeof part.height==='number'?part.height:0),0)+children.length*(card.gap ?? 10)+56;
    return {...view,area:'safe',root:{...root,children:[{...card,align:primary==='resume'?'center':card.align,width:410,height:tall,children}]},
      skin:{...view.skin,panel:palette.surface,text:palette.onSurface,button:palette.secondary,
        buttonText:palette.onSecondary,accent:palette.primary,radius}};
  }
}

let menu:{readonly visible:boolean} | undefined;
/** Whether one of Wing's screens, or a question of the game, stands over the scene. */
export const menuOpen=()=>!!menu?.visible;

/** All destructive choices keep the current scroll on the large gold action. */
let questionOpen=false;
export function readingQuestion(){return questionOpen;}

function fitQuestions(game:PlayGame,wing:WingContext) {
  const native=game.confirm.bind(game);
  game.confirm=(message,options)=>{
    if(!options?.yes || !options.no)return native(message,options);
    if(questionOpen)return Promise.resolve(false);
    const {height,font,palette,radius}=wing.ui.tokens;
    const scope=paperSceneScope(game).signal, lines=wrapPlayWords(message,15);
    return new Promise<boolean>(resolve=>{
      function finish(answer:boolean) {
        scope.removeEventListener('abort',cancel);
        questionOpen=false;
        view.close();
        resolve(answer);
      }
      const cancel=()=>finish(false);
      const view=game.show({label:message,modal:true,area:'safe',
        skin:{panel:palette.surface,panelAlpha:1,text:palette.onSurface,accent:palette.primary,radius,size:font.body},
        // As high as the question is long: the two buttons with the space around them, and a line's height for each line.
        root:{type:'panel',card:true,anchor:'center',width:402,height:256+30*lines.length,padding:22,gap:16,layout:'column',align:'center',
          children:[{type:'panel',width:'100%',height:'fill',layout:'column',justify:'center',
            children:lines.map(line=>({type:'text',text:line,height:30,align:'center',size:font.body}))},
            {type:'button',name:'yes',text:options.yes,width:246,height:height.secondary,size:18,
              color:palette.danger,textColor:palette.onDanger},
            {type:'button',name:'no',text:options.no,width:332,height:height.primary,size:font.body,
              color:palette.primary,textColor:palette.onPrimary}]}},
        {initialFocus:'no',dismiss:cancel,bind:{yes:{tap:()=>finish(true)},no:{tap:cancel}}});
      // A modal view of the game's own: Escape is its own, and Wing's pause menu does not open over it.
      questionOpen=true;
      scope.addEventListener('abort',cancel,{once:true});
    });
  };
}

/** Wing's pause button, found where the game asked for it, before a window has moved it. */
export function findPauseCorner(game:PlayGame) {
  for(let i=0;i<game.ui.numChildren;i++){
    const item=game.ui.getChildAt(i);
    if(item.x===pauseAt.x && item.y===pauseAt.y && 'label' in item)return item;
  }
  return undefined;
}

/** It stays in the upper corner of the page, below a notch, with a face wide enough for a thumb. */
export function placePauseCorner(corner:NonNullable<ReturnType<typeof findPauseCorner>>,{top}:Stand) {
  const {width,height}=corner.getBounds();
  corner.y=top+pauseAt.y;
  if(width>0 && height>0) corner.scaleX=corner.scaleY=Math.max(1,56/Math.min(width,height));
}
