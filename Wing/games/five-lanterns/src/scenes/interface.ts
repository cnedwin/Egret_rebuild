import type { PlayGame, PlayView, ViewDescription, ViewPart } from '@egret/2d';
import { softenBehind } from './depth.ts';

export const lanternTheme = {
  palette: {
    // One step below full red. An installed game takes a see-through fill of full red over full red for a solid one,
    // so the breathing edge of a button would flash.
    primary: 0xfec557, onPrimary: 0x481f11, secondary: 0x134854, onSecondary: 0xffefc7,
    danger: 0x993d2e, onDanger: 0xffefda, surface: 0x061d29, onSurface: 0xffefc7, muted: 0xf1c780
  },
  font: { display: 34, title: 26, body: 19, caption: 16 },
  radius: 15,
  height: { primary: 64, secondary: 56, text: 56 }
};

/** English names and headings are set in a serif. Amounts and Chinese keep the game's own face, whose figures line up. */
export const lettering=(words:string, language:string)=>
  language==='en' && words && !/\d/.test(words) ? {fontFamily:'Georgia, serif'} : {};

/** The corners of a menu. The engine frames the chosen button in a rectangle, and rounder ones would show outside it. */
const corner=8;

// Wing supplies the menu contents, bindings and focus. Its older templates
// specify fixed row heights, so apply the game's phone layout as the view opens.
export function fitMenuViews(game: PlayGame, scope: PlayGame['scope']) {
  const show=game.show;
  const confirm=game.confirm;
  let dismissQuestion: (()=>void) | undefined;
  // The scene behind a menu goes out of focus. It comes back with the first step the game takes without one.
  const over=(opened:PlayView)=>{menu=opened; softenBehind('menu',true);};
  game.show=(view,options)=>{
    const opened=show(menuLayout(view),options);
    if(view.modal) over(opened);
    return opened;
  };
  game.confirm=(message,options)=>{
    if(!options?.yes || !options.no) return confirm(message,options);
    if(dismissQuestion) return Promise.resolve(false);
    return new Promise<boolean>(resolve=>{
      const {palette,font,height}=lanternTheme;
      const finish=(leave:boolean)=>{
        question.close();
        dismissQuestion=undefined;
        questionOpen=false;
        resolve(leave);
      };
      const question=show({label:message,modal:true,area:'safe',uiScale:false,
        skin:{text:palette.onSurface,panel:palette.surface,accent:palette.primary,size:font.body,radius:corner},
        root:{type:'panel',card:true,anchor:'center',width:400,height:310,padding:24,layout:'column',gap:14,
          children:[
            {type:'text',name:'question',text:message,height:114,size:font.body,align:'center'},
            {type:'button',name:'leave',text:options.yes,x:47,width:258,height:height.secondary,
              color:palette.danger,textColor:palette.onDanger},
            {type:'button',name:'stay',text:options.no,height:height.primary,
              color:palette.primary,textColor:palette.onPrimary,size:font.title}
          ]}},
        {initialFocus:'stay',dismiss:()=>finish(false),bind:{
          leave:{tap:()=>finish(true)},stay:{tap:()=>finish(false)}
        }});
      dismissQuestion=()=>finish(false);
      questionOpen=true;
      over(question);
    });
  };
  scope.use({dispose:()=>{dismissQuestion?.(); game.show=show; game.confirm=confirm;}});
}

let questionOpen=false;
export const confirmingJourney=()=>questionOpen;

let menu:{readonly visible:boolean} | undefined;
/** Whether one of Wing's menus, or a question of the game, stands over the scene. */
export const menuOpen=()=>!!menu?.visible;

function menuLayout(view: ViewDescription): ViewDescription {
  const veil=view.root;
  if(!view.modal || veil.type!=='panel' || veil.name!=='veil') return view;
  const card=veil.children?.[0];
  if(card?.type!=='panel' || card.name!=='card') return view;
  const parts=card.children ?? [];
  const action=parts.find(p=>p.type==='button' && (p.name==='resume' || p.name==='close'));
  if(!action || action.type!=='button') return view;
  const {palette,font,height}=lanternTheme;
  const children:ViewPart[]=parts.filter(p=>p!==action && p.type!=='space').map(p=>{
    if(p.type==='panel' && p.layout==='row') return {...p,height:height.secondary,
      children:p.children?.map(c=>c.type==='button'?{...c,width:height.secondary}:c)};
    if(p.type==='button') return {...p,x:44,width:288,height:height.secondary,size:font.body};
    if(p.type==='toggle') return {...p,height:height.secondary,size:font.body};
    return p;
  });
  children.push({type:'space',height:'fill'},
    {...action,height:height.primary,size:font.title,color:palette.primary,textColor:palette.onPrimary});
  const contentHeight=children.reduce((sum,p)=>sum+(typeof p.height==='number'?p.height:0),0);
  return {...view,area:'safe',uiScale:false,
    skin:{...view.skin,panel:palette.surface,text:palette.onSurface,accent:palette.primary,
      button:palette.secondary,buttonText:palette.onSecondary,radius:corner,size:font.body},
    // As high as what it holds, with some air over the main button.
    root:{...veil,children:[{...card,width:412,height:contentHeight+children.length*10+56,children}]}};
}
