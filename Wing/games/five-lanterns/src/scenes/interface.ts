import type { PlayGame, Sprite, ViewDescription, ViewPart } from '@egret/2d';

export const lanternTheme = {
  palette: {
    primary: 0xffc675, onPrimary: 0x291c16, secondary: 0x38332f, onSecondary: 0xf1dfc0,
    danger: 0x993d2e, onDanger: 0xffefda, surface: 0x17191c, onSurface: 0xf1dfc0, muted: 0xc99b61
  },
  font: { display: 34, title: 26, body: 19, caption: 16 },
  radius: 6,
  height: { primary: 64, secondary: 56, text: 56 }
};

// Wing supplies the menu contents, bindings and focus. Its older templates
// specify fixed row heights, so apply the game's phone layout as the view opens.
export function fitMenuViews(game: PlayGame) {
  const show=game.show;
  const confirm=game.confirm;
  let dismissQuestion: (()=>void) | undefined;
  game.show=(view,options)=>show(menuLayout(view),options);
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
        skin:{text:palette.onSurface,panel:palette.surface,size:font.body,radius:lanternTheme.radius},
        root:{type:'panel',card:true,anchor:'center',width:400,height:438,padding:24,layout:'column',gap:14,
          children:[
            {type:'text',name:'question',text:message,height:114,size:font.body,align:'center'},
            {type:'space',height:'fill'},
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
    });
  };
  game.scope.use({dispose:()=>{dismissQuestion?.(); game.show=show; game.confirm=confirm;}});
}

let questionOpen=false;
export const confirmingJourney=()=>questionOpen;

function menuLayout(view: ViewDescription): ViewDescription {
  const veil=view.root;
  if(!view.modal || veil.type!=='panel' || veil.name!=='veil') return view;
  const card=veil.children?.[0];
  if(card?.type!=='panel' || card.name!=='card') return view;
  const parts=card.children ?? [];
  const action=parts.find(p=>p.type==='button' && (p.name==='resume' || p.name==='close'));
  if(!action || action.type!=='button') return view;
  const {palette,font,height,radius}=lanternTheme;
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
      button:palette.secondary,buttonText:palette.onSecondary,radius,size:font.body},
    root:{...veil,children:[{...card,width:412,height:Math.max(460,contentHeight+children.length*10+40),
      children}]}};
}

// The project ships the declarations from before Wing added its interface kit.
// Keep the kit's public contract here alongside the game's theme.
declare module '@egret/wing/runtime' {
  interface WingContext<Game> {
    readonly ui: {
      theme(tokens: typeof lanternTheme): void;
      toast(words: string): void;
      button(words: string, options: {
        x: number; y: number; width: number; height?: number; size?: number; layer?: Sprite;
        role: 'primary' | 'secondary' | 'text' | 'danger'; disabled?: boolean; why?: string;
      }, tap: () => void): { sprite: Sprite; disable(why: string): void; enable(): void; remove(): void };
    };
  }
}
