import type { DisplayObject, PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { beginHint, cancelHint, currentLevel, grantHint, invalidateHint, state } from '../state.ts';
import { sound } from '../audio.ts';
import { art, glass, label, mist, pageButton } from './chrome.ts';
import { createSheet } from './sheet.ts';
import { paragraph } from './words.ts';
import { createLamp } from './light.ts';

export type HintPhase = 'closed' | 'offer' | 'video';
const dialogOwners=new WeakMap<object,object>();

export function hintInstruction(wing:WingContext):string {
  const action=state.hintAction;
  if(!action) return '';
  const piece=state.board[action.piece],size=currentLevel().size;
  if(!piece) return '';
  function location(cell:number) {
    if(cell>=0) return wing.text('hintCoord',{row:1+Math.floor(cell/size),col:1+cell%size});
    const number=state.board.slice(0,action!.piece+1).filter(p=>p.portable).length;
    const tray=wing.text('tray');
    return state.board.filter(p=>p.portable).length>1 ? tray+' '+number : tray;
  }
  if(action.kind==='rotate') return wing.text('hintTurn',{where:location(piece.cell)});
  return wing.text(action.kind==='push'?'hintPush':'hintMove',{from:location(piece.cell),to:location(action.to!)});
}

/** A web export with no ad integration has a historical SDK fallback that
 * immediately invokes onReward. Such a page must show the unavailable state. */
function adCanRun() {
  if(typeof window==='undefined') return false;
  const host=window as Window & {
    __WING_INLINE_BOOT__?:unknown;
    __WING_REWARDED_AD__?:unknown;
    __WING_WEAPP_REWARDED_AD__?:unknown;
  };
  return !host.__WING_INLINE_BOOT__ || typeof host.__WING_REWARDED_AD__==='function' ||
    typeof host.__WING_WEAPP_REWARDED_AD__==='function';
}

/** `wait` stops the page behind, or gives it back; `behind` is what goes out of focus. */
export function createHintDialog(game:PlayGame,wing:WingContext,notice:(message:string)=>void,wait:(on:boolean)=>void,
    behind:readonly DisplayObject[]) {
  const stage=game.canvas ?? game,owner={};
  dialogOwners.set(stage,owner);
  const t=(key:string)=>wing.text(key);
  const scene=wing.scenes.current;
  const level=currentLevel();
  let cancelButton:Sprite,watchButton:Sprite,focusMark:Sprite;
  const sheet=createSheet(game,225,552,behind,root=>{
    game.sprite(g=>glass(g,225,552,396,280),root);
    // The lamp of the hint, in its own light.
    createLamp(game,root).draw(light=>light.glow(225,452,56,0xffd58c,.75));
    art(game,wing,'ui-hint',225,452,36,36,root);
    label(game,root,t('hint'),225,480,28,{align:'center',bold:true});
    const lines=paragraph(game,root,t('adOffer'),225,532,18,352,23,{color:mist,align:'center'});
    if(lines.length>1) for(const line of lines) line.y-=8;
    cancelButton=pageButton(wing,t('cancel'),{x:112,y:627,width:134,role:'secondary',layer:root},cancel).sprite;
    watchButton=pageButton(wing,t('watch'),{x:299,y:627,width:200,role:'primary',layer:root,
      disabled:!adCanRun(),why:t('adUnavailable')},watchFromButton).sprite;
    focusMark=game.sprite(undefined,root);
  });

  let phase:HintPhase='closed';
  let token:number|null=null;
  let watchFocused=true;
  let alive=true;
  let stopHandoff:(()=>void)|null=null;
  let resumeReward:(()=>void)|null=null;
  let afterPause:(()=>void)|null=null;
  const current=()=>alive && dialogOwners.get(stage)===owner && currentLevel()===level && wing.scenes.current===scene;
  function track(status:string) {
    wing.commercial.track('hint_video',{status,level:state.current+1,moves:state.moves});
  }
  function focus(watchSelected:boolean) {
    watchFocused=watchSelected;
    const b=watchSelected ? watchButton : cancelButton;
    const half=watchSelected ? 106 : 73,high=watchSelected ? 41 : 35;
    focusMark.graphics.clear().lineStyle(2.2,0xfff0c4,.96).drawRoundRect(b.x-half,b.y-high+1,2*half,2*high,watchSelected?46:34).endFill();
  }
  function hide(restore=true) {
    if(phase==='closed') return;
    stopHandoff?.();
    afterPause?.();afterPause=null;
    if(resumeReward) {document.removeEventListener('visibilitychange',resumeReward);resumeReward=null;}
    phase='closed';token=null;
    if(restore) {sheet.set(false);wait(false);}
    else sheet.drop();
  }
  function open() {
    if(!current() || phase!=='closed' || state.won) return;
    if(state.hintAction) {notice(hintInstruction(wing));return;}
    const request=beginHint();
    if(request===null) return;
    token=request;phase='offer';
    wait(true);sheet.set(true);
    watchButton.visible=true;focus(true);track('offered');
  }
  function cancel() {
    if(token===null) return;
    const valid=cancelHint(token);
    hide();
    if(valid && current()) track('cancelled');
  }
  function watchFromButton() {
    if(phase!=='offer' || stopHandoff) return;
    const stage=typeof window!=='undefined' && /\/stage\.html$/.test(window.location.pathname) &&
      !('__WING_INLINE_BOOT__' in window) && !('__WING_WEAPP_REWARDED_AD__' in window);
    if(!stage) {watch();return;}
    // Canvas handles the touch release before the browser sends its click.
    // Let that original click finish on the canvas before mounting the SDK's
    // DOM buttons. A semantic activation may have no following pointer click.
    const original=token;
    const openAd=()=>{
      if(token!==original || phase!=='offer' || !current()) return;
      watch();
    };
    const onClick=()=>{window.setTimeout(openAd,0);};
    window.addEventListener('click',onClick,{once:true,capture:true});
    const timer=window.setTimeout(openAd,400);
    stopHandoff=()=>{
      window.clearTimeout(timer);window.removeEventListener('click',onClick,true);stopHandoff=null;
    };
  }
  function watch() {
    if(!current() || phase!=='offer' || token===null) return;
    stopHandoff?.();
    const request=token;
    function unavailable() {
      if(token!==request || !current()) return;
      cancelHint(request);hide();notice(t('adUnavailable'));track('unavailable');
    }
    if(!adCanRun()) {wing.ui.toast(t('adUnavailable'));return;}
    phase='video';watchButton.visible=false;focus(false);track('requested');
    function reward() {
      if(!current() || token!==request || phase!=='video') return;
      // A native player may acknowledge completion while the host webview is
      // hidden. Present the hint and its sound on returning to the same board.
      if(typeof document!=='undefined' && document.hidden) {
        if(!resumeReward) {resumeReward=reward;document.addEventListener('visibilitychange',resumeReward);}
        return;
      }
      if(game.paused || wing.pause.paused) {
        if(!afterPause) afterPause=game.after(.01,()=>{afterPause=null;reward();});
        return;
      }
      const granted=grantHint(request);hide();
      if(granted) {sound(game,'guide');notice(hintInstruction(wing));track('rewarded');}
    }
    try {
      wing.commercial.rewardedAd({
        placement:'puzzle_hint',rewardText:t('hint'),
        onSkip() {
          if(!current() || token!==request || phase!=='video') return;
          const valid=cancelHint(request);hide();
          if(valid) track('skipped');
        },
        onReward:reward,
      });
    } catch {unavailable();}
  }
  function keys() {
    if(phase==='closed') return;
    if(game.keys.pressed('escape','Backspace','pad:b')) {cancel();return;}
    if(phase==='offer' && game.keys.pressed('left','right','Tab','pad:left','pad:right','pad:r1','pad:l1')) focus(!watchFocused);
    if(game.keys.pressed('enter','space','pad:a')) {
      if(watchFocused) watch();else cancel();
    }
  }
  return {open,watch,cancel,keys,step:sheet.step,phase:():HintPhase=>phase,dispose() {
    if(!alive) return;
    const owns=dialogOwners.get(stage)===owner;
    alive=false;
    if(token!==null) cancelHint(token);
    hide(owns);sheet.drop();
    if(owns) {dialogOwners.delete(stage);invalidateHint();}
  }};
}
