import type { DisplayObject, PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { currentLevel, initialize, openLevel, state } from '../state.ts';
import { createDesk, saveGame } from './desk.ts';
import type { DeskControls } from './desk.ts';
import { fileOnDesk, registerFolio } from './folio.ts';
import { holdFrame, holdMounted, prepareFrame, sceneRoots } from './presentation.ts';
import { pageButton } from './chrome.ts';
import { finePen } from './pen.ts';

export let desk: DeskControls | undefined;
let navigating = false;
let stage:PlayGame;
export const changingScene=()=>navigating;

export function go(wing: WingContext, scene: string) {
  if (navigating) return;
  navigating = true;
  desk?.dispose();
  desk = undefined;
  void holdFrame(stage).then(async release=>{
    try {await wing.scenes.goto(scene);}
    finally {release();}
  }).finally(()=>{navigating=false;});
}

export function playLevel(wing: WingContext, index: number, replay = false) {
  if (navigating || !openLevel(index,replay)) return;
  saveGame(wing);
  go(wing, state.won ? 'result' : 'level');
}

export function advance(wing: WingContext) {
  const next=state.levels[state.current+1];
  if (wing.scenes.current==='chapter') {
    if (next) playLevel(wing,state.current+1);
    else go(wing,'end');
    return;
  }
  if (next && next.chapter===state.levels[state.current].chapter) playLevel(wing,state.current+1);
  else go(wing,'chapter');
}

export function registerScreens(game:PlayGame,wing: WingContext,firstMount:boolean) {
  stage=game;
  // The editor and the pause menu can also restart the scene without using go().
  desk?.dispose();
  desk=undefined;
  function resume(_game: PlayGame, w: WingContext) {
    // A personal draft takes priority. A visitor returning from the demonstration
    // may explicitly continue its saved board as their own.
    initialize(state.levels,w.progress.load('auto') ?? w.progress.load('preview'));
    go(w,state.won?'result':'level');
  }
  async function startDesk(plain: PlayGame,w:WingContext,front:boolean) {
    const game=finePen(plain);
    const before=w.autoplay && !front ? new Set(sceneRoots(game)) : null;
    let mounted:DisplayObject[]=[];
    let prepared:DeskControls;
    // The editor, a restart and another language end the screen without go(). What asks something over the desk ends with it.
    w.scenes.scope?.use({dispose:()=>prepared?.dispose()});
    function leave(s:string) {
      const next=state.levels[state.current+1];
      if(w.autoplay && !front && s==='result' && next?.chapter===currentLevel().chapter) {
        const nextDesk=async (page?:DisplayObject)=>{
          if(!openLevel(state.current+1)) return;
          navigating=true;
          const old=page ? [...mounted,page] : mounted;
          const release=holdMounted(game,old);
          desk?.dispose();
          desk=undefined;
          saveGame(w);
          try {await startDesk(game,w,false);}
          finally {release();navigating=false;}
        };
        if(currentLevel().demo==='mix') void fileOnDesk(game,w,page=>nextDesk(page));
        else void nextDesk();
      } else go(w,s);
    }
    const trayUrls=currentLevel().mirrors.some(piece=>piece.portable) ?
      [w.asset('kit-tray'),w.asset('ui-move')].filter(url=>/\.png(?:$|[?#])/i.test(url)) : [];
    const trayTextures=game.browser?.loadTexture && trayUrls.length
      ? await Promise.allSettled(trayUrls.map(url=>game.browser.loadTexture(url))) : [];
    try {
      await prepareFrame(game,w,tracked=>{prepared=createDesk(game,tracked,front,leave,()=>resume(game,w));});
    } finally {
      for(const texture of trayTextures) if(texture.status==='fulfilled') texture.value.release();
    }
    if(front) game.after(0,()=>{
      if(w.scenes.current!=='title') return;
      const native=[];
      for(let i=0;i<game.ui.numChildren;i++) {
        const node=game.ui.getChildAt(i) as import('@egret/2d').PlayButton;
        if(node.y===768 && node.label?.text) native.push(node);
      }
      if(native.length<2) return;
      const [settings,credits]=native.slice(-2).map(node=>node.label.text);
      for(const node of native) game.remove(node);
      pageButton(w,settings,{x:140,y:768,width:154,role:'text',layer:prepared.deck},()=>w.settings.open());
      pageButton(w,credits,{x:310,y:768,width:154,role:'text',layer:prepared.deck},()=>w.credits());
    });
    desk=prepared;
    if(before) mounted=sceneRoots(game).filter(node=>!before.has(node));
    if (!state.won) w.commercial.track('level_start',{level:state.current+1,levelId:currentLevel().id,chapter:currentLevel().chapter,moves:state.moves,score:0,seconds:0});
  }
  const step = (dt:number) => desk?.update(dt);
  wing.scenes.register('title',{label:wing.text('title'),pause:false,front:{y:768,resume},
    setup(g,w) {
      if(!firstMount) return startDesk(g,w,true);
      // Wing attaches its semantic tree when initial setup returns.
      // Mount the first playable desk with that tree on the first frame.
      navigating=true;
      g.after(0,()=>{void startDesk(g,w,true).finally(()=>{navigating=false;});});
    },update:step});
  wing.scenes.register('level',{label:wing.text('title'),setup:(g,w)=>startDesk(g,w,false),update:step});
  registerFolio(wing,{play:(i,r)=>playLevel(wing,i,r),next:()=>advance(wing),home:()=>go(wing,'title'),go:s=>go(wing,s)});
}
