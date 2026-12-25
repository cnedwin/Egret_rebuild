import { wrapPlayWords } from '@egret/3d';
import type {Game,Wing} from './presentation.ts';

type View = Parameters<Game['show']>[0];
type Part = View['root'];

/** Wing sets a credit's role, smaller, over its name where the two would not fit its own card on one line. This card
 * is wider: a role and its name share a line again, as a row of the credits table has them, where the line fits
 * `room` at `size` (a Chinese character about one size wide, any other about half of one). */
function joinRoles(parts:Part[],room:number,size:number):Part[] {
  const wide=(text:string)=>[...text].reduce((sum,c)=>sum+(c.charCodeAt(0)>255?1:.5),0)*size;
  const joined:Part[]=[];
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

const confirming=new WeakSet<object>();
export const choosingDeparture=(game:Game)=>confirming.has(game.canvas);

/**
 * Keep Wing's modal bindings, focus, audio and save handling. Lay its named view parts out across the lake. Each setup
 * wraps `show` and `confirm` again: Wing hands a setup the game's own, so a menu is laid out once.
 */
export function fitWingMenus(game:Game,wing:Wing) {
  const show=game.show;
  const fitted:Game['show']=(view,options)=>{
    const root=view.root;
    const card=root.type==='panel' && root.children?.find(part=>part.name==='card');
    if(!view.modal || root.type!=='panel' || !card || card.type!=='panel' || !card.children)
      return show.call(game,view,options);
    const parts=card.children;
    const primaryName=parts.some(p=>p.name==='resume')?'resume':'close';
    const primary=parts.find(p=>p.name===primaryName);
    if(!primary || primary.type!=='button')return show.call(game,view,options);
    const {palette,font,height,radius}=wing.ui.tokens;
    const body:Part[]=[];
    const heading=parts.find(p=>p.name==='heading');
    if(heading?.type==='text')body.push({...heading,x:24,y:12,width:820,height:46,size:font.title,align:'left'});
    const rows=parts.filter(p=>p!==primary && p!==heading && p.type!=='space');
    const settings=rows.some(p=>p.name==='calm');
    const bind={...options?.bind};
    if(settings){
      let volume=0;
      for(const part of rows){
        const isVolume=part.type==='panel' && part.children?.some(p=>p.type==='bar');
        if(part.type==='panel'){
          const children=part.children?.map(p=>
            p.type==='button'?{...p,width:height.secondary,size:font.body}:
            p.type==='text'?{...p,width:isVolume?136:100,size:font.caption}:p);
          body.push({...part,children,x:isVolume?24:488,y:isVolume?76+volume++*(height.secondary+8):76,
            width:isVolume?434:362,height:height.secondary});
        }else body.push({...part,x:488,y:76+height.secondary+8,width:362,height:height.secondary});
      }
      for(const channel of ['music','sfx','voice'] as const){
        for(const direction of ['Down','Up'] as const){
          const key=channel+direction, original=bind[key];
          if(!original?.tap)continue;
          const atLimit=()=>wing.settings.values[channel]===(direction==='Up'?1:0);
          bind[key]={...original,color:()=>atLimit()?palette.surface:palette.secondary,
            tap:(...args)=>{
              if(atLimit())wing.ui.toast(wing.text(direction==='Up'?'volumeFull':'volumeSilent'));
              else original.tap(...args);
            }};
        }
      }
    }else if(primaryName==='resume'){
      rows.forEach((p,i)=>body.push({...p,x:24+(i%2)*420,y:78+Math.floor(i/2)*(height.secondary+12),width:400,height:height.secondary}));
    }else{
      body.push({type:'panel',x:24,y:68,width:824,height:254,layout:'column',scroll:'vertical',gap:4,
        children:joinRoles(rows,800,font.caption).map(p=>p.type==='text'?{...p,size:font.caption,align:'left',height:42}:p)});
    }
    body.push({...primary,x:518,y:448-height.primary,width:332,height:height.primary,size:font.body});
    return show.call(game,{...view,area:'safe',uiScale:false,skin:{...view.skin,panel:palette.surface,text:palette.onSurface,
      button:palette.secondary,buttonText:palette.onSecondary,accent:palette.primary,radius,size:font.caption},
      root:{...root,children:[{...card,width:876,height:468,layout:'free',padding:0,children:body}]}},{...options,bind});
  };
  game.show=fitted;
  const confirm=game.confirm;
  game.confirm=(question,options)=>{
    if(!options?.title || !options.no || !options.yes)return confirm(question,options);
    if(choosingDeparture(game))return Promise.resolve(false);
    const {palette,font,height,radius}=wing.ui.tokens;
    const wasPaused=game.paused;
    const pauseEnabled=wing.pause.enabled;
    confirming.add(game.canvas);
    wing.pause.enabled=false;
    if(!wasPaused)game.pause();
    return new Promise<boolean>(resolve=>{
      const finish=(leave:boolean)=>{
        view.close();
        confirming.delete(game.canvas);
        wing.pause.enabled=pauseEnabled;
        if(!wasPaused)game.resume();
        resolve(leave);
      };
      const view=game.show({label:options.title,modal:true,area:'safe',skin:{panel:palette.surface,radius},
        root:{type:'panel',card:true,anchor:'center',width:790,height:320,layout:'free',children:[
          {type:'text',name:'heading',text:options.title,x:28,y:20,width:734,height:46,size:font.title,color:palette.onSurface,bold:true},
          // The question's lines are broken here, as wide as the card holds at its size: a paragraph part would need a
          // paragraph cache and its own fonts, and refused to open without them. Wing's sans list draws the words.
          {type:'text',name:'question',text:wrapPlayWords(question,Math.floor(734/font.body)).join('\n'),x:28,y:82,width:734,
            height:96,size:font.body,color:palette.onSurface},
          {type:'button',name:'leave',text:options.yes,x:28,y:284-height.secondary,width:270,height:height.secondary,
            color:palette.danger,textColor:palette.onDanger,size:font.caption},
          {type:'button',name:'stay',text:options.no,x:412,y:284-height.primary,width:350,height:height.primary,
            color:palette.primary,textColor:palette.onPrimary,size:font.body}
        ]}},{initialFocus:'stay',dismiss:()=>finish(false),bind:{stay:{tap:()=>finish(false)},leave:{tap:()=>finish(true)}}});
    });
  };
}

/** Wing appends the native front row / pause button after setup. The game supplies its own themed front row. */
export function fitNativeButtons(game:Game,first:number,front:boolean,touch:number) {
  for(let i=game.ui.numChildren-1;i>=first;i--){
    const item=game.ui.getChildAt(i);
    if(!('label' in item))continue;
    if(front && item.y===frontRowY)game.remove(item);
    else if(!front && item.x===910 && item.y===48){
      item.scaleX=item.scaleY=Math.max(1,touch/48);
      // The engine keeps it in the corner when the window changes shape or a notch moves.
      game.pin(item,{right:12,top:8});
    }
  }
}

export const frontRowY=458;
