import type { DisplayObject, PlayGame } from '@egret/2d';
import { wrapPlayWords } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { beginHint, cancelHint, currentLevel, grantHint, invalidateHint, state } from '../state.ts';
import { sound } from '../audio.ts';
import { art, brass, cream, label, mist, panel } from './chrome.ts';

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

export function createHintDialog(game:PlayGame,wing:WingContext,notice:(message:string)=>void,boardInput:(enabled:boolean)=>void) {
  const stage=game.canvas ?? game,owner={};
  dialogOwners.set(stage,owner);
  const t=(key:string)=>wing.text(key);
  const scene=wing.scenes.current;
  const level=currentLevel();
  const root=game.sprite(undefined,game.ui);
  const curtain=game.rect(225,400,450,800,0x061721,root);
  curtain.alpha=.76;
  curtain.touchEnabled=true;
  root.addChild(panel(game,225,562,392,266,0x102a33,.99));
  art(game,wing,'ui-hint',225,455,28,28,root);
  root.addChild(label(game,t('hint'),225,479,26,cream,'center',true));
  const lines=wrapPlayWords(t('adOffer'),wing.language==='en'?34:20);
  lines.forEach((line,i)=>root.addChild(label(game,line,225,526+i*21,17,mist,'center')));
  const cancelButton=wing.ui.button(t('cancel'),{x:117,y:627,width:130,role:'secondary',layer:root},cancel).sprite;
  const watchControl=wing.ui.button(t('watch'),{x:297,y:627,width:196,role:'primary',layer:root,
    disabled:!adCanRun(),why:t('adUnavailable')},watchFromButton);
  const watchButton=watchControl.sprite;
  const focusMark=game.sprite(undefined,root);
  root.visible=false;

  let phase:HintPhase='closed';
  let token:number|null=null;
  let priorPause=false;
  let watchFocused=true;
  let alive=true;
  let stopHandoff:(()=>void)|null=null;
  let resumeReward:(()=>void)|null=null;
  let afterPause:(()=>void)|null=null;
  const hidden:DisplayObject[]=[];
  const current=()=>alive && dialogOwners.get(stage)===owner && currentLevel()===level && wing.scenes.current===scene;
  function track(status:string) {
    wing.commercial.track('hint_video',{status,level:state.current+1,moves:state.moves});
  }
  function focus(watchSelected:boolean) {
    watchFocused=watchSelected;
    const b=watchSelected ? watchButton : cancelButton;
    const half=watchSelected ? 101 : 68;
    focusMark.graphics.clear().lineStyle(1.5,brass,.97).drawRoundRect(b.x-half,b.y-(watchSelected?40:33),2*half,watchSelected?80:66,7).endFill();
  }
  function hide(restore=true) {
    if(phase==='closed') return;
    stopHandoff?.();
    afterPause?.();afterPause=null;
    if(resumeReward) {document.removeEventListener('visibilitychange',resumeReward);resumeReward=null;}
    phase='closed';token=null;root.visible=false;
    if(restore) for(const n of hidden) if(!n.isDisposed) n.visible=true;
    hidden.length=0;
    if(restore) {boardInput(true);wing.pause.enabled=priorPause;}
  }
  function open() {
    if(!current() || phase!=='closed' || state.won) return;
    if(state.hintAction) {notice(hintInstruction(wing));return;}
    const request=beginHint();
    if(request===null) return;
    token=request;phase='offer';
    priorPause=wing.pause.enabled;wing.pause.enabled=false;
    for(let i=0;i<game.ui.numChildren;i++) {
      const n=game.ui.getChildAt(i);
      if(n!==root && n.visible) { hidden.push(n);n.visible=false; }
    }
    boardInput(false);root.visible=true;game.toFront(root);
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
  return {open,watch,cancel,keys,phase:():HintPhase=>phase,dispose() {
    if(!alive) return;
    const owns=dialogOwners.get(stage)===owner;
    alive=false;
    if(token!==null) cancelHint(token);
    hide(owns);
    if(owns) {dialogOwners.delete(stage);invalidateHint();}
  }};
}
