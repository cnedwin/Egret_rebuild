import { Bitmap, type PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { sfx } from '../audio.ts';
import { data } from '../data.ts';
import { resetStick } from '../input.ts';
import type { RescueStatus } from '../rescueSession.ts';
import { state } from '../state.ts';
import { button, cream, gold, ink, mist, night, type } from './paper.ts';
import { marked } from './harborUi.ts';
import { backdrop } from './view.ts';

const feedback = {
  waiting: 'rescueWaiting',
  skipped: 'rescueIncomplete',
  unavailable: 'rescueUnavailable',
  saveFailed: 'rescueRetrySave'
} as const;

/** The field keeps its last frame behind this panel and owns all reward and settlement decisions. */
export function openRescue(game:PlayGame, wing:WingContext, onWatch:()=>void, onSettle:()=>void) {
  const scope=game.scope;
  const tr=(key:string,values:Record<string,number>={})=>wing.text(key,values);
  const amount=Math.ceil(state.run!.maxHp*data.rules.reviveHpFraction);
  const seconds=data.rules.reviveProtection;
  const calm=game.reducedMotion;
  let status:RescueStatus='ready', elapsed=0, focus=0, closed=false, settling=false;
  resetStick();
  // The sea is frosted behind the sheet. Where a host leaves filters out, the sheet alone keeps the words clear of it.
  const overlay=backdrop(game,wing,(g,s)=>g.beginFill(night,.56).drawRect(s.x,s.y,s.width,s.height).endFill());
  overlay.touchEnabled=true;
  const panel=game.sprite(g=>{
    g.lineStyle(1.4,0xc09a5e).beginLinearGradientFill(0,279,0,500,[{offset:0,color:0x123442,alpha:.98},{offset:1,color:ink,alpha:.985}]).moveTo(108,279).lineTo(841,279)
      .lineTo(854,292).lineTo(854,486).lineTo(840,500).lineTo(120,500)
      .lineTo(106,486).lineTo(106,281).lineTo(108,279).endFill();
    g.lineStyle(1,0xb49a67,.47).moveTo(124,287).lineTo(282,287)
      .moveTo(124,492).lineTo(282,492).moveTo(306,298).lineTo(306,480);
    g.beginFill(0x0a181c).lineStyle(1,0x8e7753,.65).drawCircle(206,387,68).endFill();
    // One ember is left in the glass.
    g.lineStyle().beginRadialGradientFill(206,398,66,[{offset:0,color:0xff9c3a,alpha:.75},{offset:.45,color:0xff9c3a,alpha:.26},
      {offset:1,color:0xff9c3a,alpha:0}]).drawCircle(206,387,66).endFill();
    g.lineStyle(1,0x54746d,.62).drawCircle(206,387,63).endFill();
  },overlay);
  const lampUrl=wing.asset('rescue-ember');
  if(lampUrl) void game.browser.loadTexture(lampUrl).then(lease=>{
    if(closed || scope.state!=='open') {lease.release();return;}
    const lamp=panel.addChild(scope.use(new Bitmap(scope.use(lease))));
    lamp.scaleX=lamp.scaleY=132/lamp.naturalHeight;
    lamp.x=206-lamp.naturalWidth*lamp.scaleX/2;lamp.y=321;
  }).catch(()=>{ /* The reward controls also work while the illustration is unavailable. */ });

  type(game,tr('rescueOnce'),330,300,18,gold,false,panel);
  type(game,tr('extinguished'),328,337,35,cream,true,panel);
  marked(game,wing,panel,tr('rescueEffect',{hp:amount,seconds}),330,369,500,{align:'left',size:19,color:cream,figure:24});
  const notice=type(game,'',330,395,18,mist,false,panel);

  function watch() {
    if(closed || settling || wing.pause.paused) return;
    if(status==='waiting' || status==='unavailable'){wing.ui.toast(tr(feedback[status]));return;}
    setStatus('waiting');
    sfx(game,'confirm');
    onWatch();
  }
  function settle() {
    if(closed || settling || wing.pause.paused) return;
    settling=true;
    sfx(game,'back');
    onSettle();
  }
  const blocked=()=>status==='waiting' || status==='unavailable';
  const main=button(game,wing,tr('rescueWatch'),699,453,280,()=>blocked()?settle():watch(),true,panel);
  const other=button(game,wing,tr('rescueSettle'),438,453,212,()=>blocked()?watch():settle(),false,panel);
  function highlight(){
    main.mark.visible=focus===(blocked()?1:0);
    other.mark.visible=!main.mark.visible;
  }
  function setStatus(next:RescueStatus) {
    if(closed) return;
    status=next;settling=false;
    notice.text=next==='ready'?'':tr(feedback[next]);
    main.control.text=tr(blocked()?'rescueSettle':next==='saveFailed'?'camp.retrySave':'rescueWatch');
    other.control.text=tr(blocked()?'rescueWatch':'rescueSettle');
    if(blocked())other.control.disable(notice.text);else other.control.enable();
    focus=blocked()?1:0;
    highlight();
  }
  setStatus('ready');
  if(!calm) {
    panel.y=9;
    game.tween(panel).to({y:0},.18,'quadOut');
  }
  sfx(game,'down');

  return {
    setStatus,
    update(dt:number) {
      if(closed || wing.pause.paused || settling) return;
      elapsed+=dt;
      if(elapsed<.14) return;
      const keys=game.keys;
      if(keys.pressed('1')) {watch();return;}
      if(keys.pressed('2')) {settle();return;}
      if(keys.pressed('tab','left','right','up','down','a','d','w','s',
        'pad:left','pad:right','pad:up','pad:down')){
        if(status!=='waiting' && status!=='unavailable') focus=1-focus;
        highlight();
        sfx(game,'focus');
      }
      if(keys.pressed('enter','space','pad:a')) {
        if(focus===0) watch(); else settle();
      }
    },
    close() {
      if(closed) return;
      closed=true;
      resetStick();
      game.remove(overlay);
    }
  };
}

/** Screen coordinates keep the flare pinned to the keeper even at a camera boundary. */
export function showRelight(game:PlayGame, wing:WingContext, screenX:number, screenY:number) {
  const calm=game.reducedMotion;
  sfx(game,'relight');
  const halo=game.sprite(g=>g.beginRadialGradientFill(0,0,64,[{offset:0,color:0xffb54e,alpha:calm?.3:.85},
    {offset:.42,color:0xffb54e,alpha:calm?.12:.36},{offset:1,color:0xffb54e,alpha:0}]).drawCircle(0,0,64).endFill(),game.ui);
  halo.blendMode='add';
  halo.x=screenX;halo.y=screenY;
  game.tween(halo).to({scaleX:calm?1:2.5,scaleY:calm?1:2.5,alpha:0},calm?.28:.52,'quadOut')
    .call(()=>game.remove(halo));
  const words=type(game,wing.text('rescueRelit',{hp:state.run?.hp??0}),screenX,Math.max(game.safe.y+96,screenY-46),24,
    0xffe6ac,false,game.ui,'center',4);
  game.tween(words).to({y:words.y-(calm?0:18)},.5,'quadOut').wait(.6).to({alpha:0},.3).call(()=>game.remove(words));
}
