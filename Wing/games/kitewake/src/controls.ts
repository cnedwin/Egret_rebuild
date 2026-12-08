import {session} from './session.ts';
import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';

import { DrivingSource, thumbSteer } from './touch-driving.ts';

type Finger = { role:'turn'|'brake'|'gas'|'drift'|'item'|'look'; startX:number; x:number; side:number };
let previousInputs:AbortController | undefined;

export function releaseDrivingInputs() {
  previousInputs?.abort();
  previousInputs=undefined;
}

/** 各指从按下到放开归属同一控件；滑过中线不抢走正在刹车的另一根手指。 */
export function createControls(game: Play3DGame, wing: WingContext<Play3DGame>) {
  releaseDrivingInputs();
  const fingers = new Map<number,Finger>();
  const abort = new AbortController();
  previousInputs=abort;
  let steering = 0;
  const phoneLayout = () => {
    // Wing's phone preview can resize only the game canvas on a fine-pointer host.
    const {width,height}=game.canvas.getBoundingClientRect();
    const compact=(w:number,h:number)=>w>h && w<=940 && h>0 && h<=500;
    return compact(width,height) || compact(window.innerWidth,window.innerHeight) ||
      (!!window.visualViewport && compact(window.visualViewport.width,window.visualViewport.height));
  };
  const touchHardware = game.device === 'touch' || navigator.maxTouchPoints > 0 || matchMedia('(any-pointer: coarse)').matches;
  let touch = touchHardware || phoneLayout();
  // A driving key pressed hands the race to the keyboard, at any size of window: a small window on a computer (such
  // as Wing's stage beside its editor) otherwise kept the touch keys and their automatic throttle. A touch gives the
  // race back to the touch keys.
  let keyboardDriving = false;
  let itemTap=false, padItemHeld=false;
  const source=new DrivingSource();
  const learned={throttle:false,steer:false,brake:false,drift:false,item:false};
  let automatic = wing.save.get<boolean>('touch-auto',true);
  const options = {signal:abort.signal, capture:true};
  function stagePoint(event: PointerEvent) {
    const rect = game.canvas.getBoundingClientRect();
    const scale = Math.min(rect.width/game.width, rect.height/game.height) || 1;
    return {x:(event.clientX-rect.left-(rect.width-game.width*scale)/2)/scale,
      y:(event.clientY-rect.top-(rect.height-game.height*scale)/2)/scale};
  }
  function down(event: PointerEvent) {
    if (wing.scenes.current !== 'road' || wing.pause.paused || !(event.target instanceof HTMLCanvasElement)) return;
    const {x,y} = stagePoint(event);
    if (x<0 || x>960 || y<0 || y>540) return;
    if(x>866&&y<84){
      // Wing draws its pause icon at (917,34). Include an outer 64-unit finger target
      // around the native 48-unit button while leaving its ordinary click handling intact.
      const dx=Math.abs(x-917),dy=Math.abs(y-34);
      if(event.pointerType!=='mouse' && dx<=32 && dy<=32 && (dx>24 || dy>24)){
        reset();wing.pause.open();event.preventDefault();
      }
      return;
    }
    if (event.pointerType === 'touch' || event.pointerType === 'pen') { touch = true; keyboardDriving = false; }
    source.touchDown();
    const role = x>=706 && x<=866 && y<=75 ? 'look' : y>=405 && x>=835 ? 'brake' : y>=405 && x>=715 ? 'drift' :
      y>=405 && x>=598 ? 'item' : !automatic && y>=405 && x>=483 ? 'gas' : 'turn';
    if (role==='item') itemTap=true;
    fingers.set(event.pointerId,{role,startX:x,x,side:x<480 ? -1 : 1});
  }
  function reset() { fingers.clear(); steering=0; itemTap=false; padItemHeld=false; }
  const resize=()=>{touch=fingers.size>0 || (!keyboardDriving && (touchHardware || phoneLayout()));};
  const observer=new ResizeObserver(resize);observer.observe(game.canvas);
  abort.signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
  window.addEventListener('resize',resize,options);
  window.visualViewport?.addEventListener('resize',resize,options);
  window.addEventListener('keydown',event=>{
    if(!fingers.size && ['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyE'].includes(event.code)){
      touch=false;keyboardDriving=true;
    }
  },options);
  window.addEventListener('pointerdown',down,options);
  window.addEventListener('pointermove',event=>{const f=fingers.get(event.pointerId); if(f) f.x=stagePoint(event).x;},options);
  for(const name of ['pointerup','pointercancel','lostpointercapture'] as const) {
    window.addEventListener(name,event=>fingers.delete(event.pointerId),options);
  }
  window.addEventListener('blur',reset,options);
  document.addEventListener('visibilitychange',reset,options);
  function input(dt:number) {
    const pad=game.keys.gamepad();
    const stick=pad?.axis(0)??0;
    const padBrake=pad?.value(pad.standard?'l2':6)??0;
    const padGas=pad?.value(pad.standard?'r2':7)??0;
    const padActive=Math.abs(stick)>.12 || padBrake>.05 || padGas>.05 || !!(pad?.value(2)||pad?.value(5));
    source.samplePad(!!pad,padActive,fingers.size>0);
    const active=[...fingers.values()];
    const lookFinger=active.find(f=>f.role==='look');
    const rightStick=pad?.standard?pad.axis(2):0;
    const look=lookFinger?Math.max(-1,Math.min(1,(lookFinger.x-lookFinger.startX)/65)):
      Number(game.keys.down('r'))-Number(game.keys.down('q')) || (Math.abs(rightStick)>.16?rightStick:0);
    const finger=active.find(f=>f.role==='turn');
    let goal=0;
    if(finger) {
      const delta=finger.x-finger.startX;
      goal=thumbSteer(finger.side,delta);
    }
    steering+=(goal-steering)*(1-Math.exp(-dt*wing.tune('steerResponse',session.tuning.steerResponse)));
    const axis=game.keys.axis();
    const keyboardTurn=Number(game.keys.down('d','right'))-Number(game.keys.down('a','left'));
    const analog=source.pad?stick:0;
    const steer=keyboardTurn || (Math.abs(analog)>0.12 ? analog : Math.abs(axis.x)>0.12 ? axis.x : steering);
    const brake=Math.max(Number(game.keys.down('down','s')),source.pad?padBrake:0,Number(active.some(f=>f.role==='brake')));
    const throttle=Math.max(Number(game.keys.down('up','w')),source.pad?padGas:0,
      Number(active.some(f=>f.role==='gas')));
    const padItem=Boolean(pad?.value(2));
    const item=itemTap || game.keys.pressed('e') || (padItem && !padItemHeld);
    itemTap=false; padItemHeld=padItem;
    const drift=game.keys.down('space') || Boolean(pad?.value(5)) || active.some(f=>f.role==='drift');
    return {steer,brake,drift,item,look,throttle:source.throttle(touch,automatic,throttle,brake)};
  }
  return {input, reset, learned, get pad(){return source.pad;}, get touch(){return source.touchLayout(touch);}, get automatic(){return automatic;},
    toggle(){
      automatic=!automatic;
      learned.throttle=false;
      wing.save.set('touch-auto',automatic);
      reset();
    },
    dispose(){abort.abort(); reset();}};
}
