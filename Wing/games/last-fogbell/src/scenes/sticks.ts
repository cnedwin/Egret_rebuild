import { type Game, type Wing, group, outlined, muted, brass, gold } from './paper.ts';
import { corner } from '../edges.ts';

import {AIM_TRIGGER,insideControl,triggerArea,worldMouse} from '../sim/controls.ts';

export function glassControls(g:Game,w:Wing,overButton:(p:{x:number;y:number})=>boolean) {
  const root=group(g),touch=typeof navigator!=='undefined'&&((navigator.maxTouchPoints??0)>0||matchMedia('(pointer: coarse)').matches);
  // Each stick hangs on its lower corner, under the thumb of a hand that holds the phone. What is pressed moves with it.
  const sides=[corner(g,'left','bottom',root),corner(g,'right','bottom',root)];
  const sticks=[{x:100,y:414,id:-1,dx:0,dy:0},{x:859,y:345,id:-1,dx:0,dy:0}];
  const from=(p:{x:number;y:number},i:number)=>({x:p.x-sides[i].x,y:p.y-sides[i].y});
  const within=(p:{x:number;y:number},i:number,reach:number)=>{const at=from(p,i);return Math.hypot(at.x-sticks[i].x,at.y-sticks[i].y)<=reach;};
  const legends=sticks.map((s,i)=>{
    const back=g.sprite(p=>{
      p.beginFill(0x102529,.52).lineStyle(1,brass,.7).drawCircle(0,0,51).endFill();
      p.lineStyle(i?2:1,i?gold:brass,i?.84:.5).drawCircle(0,0,i?37*AIM_TRIGGER:33);
      for(let n=0;n<4;n++){const a=n*Math.PI/2;p.moveTo(45*Math.cos(a),45*Math.sin(a)).lineTo(51*Math.cos(a),51*Math.sin(a));}
    },sides[i]);back.x=s.x;back.y=s.y;
    // The right one lies between the fire button and the edge of the screen, and English says more in it.
    return outlined(g,w.text(i?'aim':'move'),s.x,i?s.y-82:s.y+54,i&&w.language==='en'?18:21,muted,sides[i],'center');
  });
  const handles=sticks.map((s,i)=>{
    const knob=g.sprite(p=>p.beginFill(0x223c3e,.9).lineStyle(1,gold,.8).drawCircle(0,0,15).endFill(),sides[i]);
    knob.x=s.x;knob.y=s.y;return knob;
  });
  const bearing=g.sprite(p=>{
    p.lineStyle(8,0x102529,.9).moveTo(-10,-37).lineTo(0,-48).lineTo(10,-37);
    p.lineStyle(4,0xa9f6dc).moveTo(-10,-37).lineTo(0,-48).lineTo(10,-37);
  },sides[0]);
  const hold=g.sprite(p=>p.lineStyle(3,0xa9f6dc).drawCircle(0,0,23).lineStyle(1,0xa9f6dc).drawCircle(0,0,29),sides[0]);
  for(const cue of [bearing,hold]){cue.x=sticks[0].x;cue.y=sticks[0].y;cue.visible=false;}
  // Mirror the bearing at the thumb. The player still supplies the aim vector.
  const lamp=g.sprite(p=>{
    p.lineStyle(9,0x102529).moveTo(-10,-38).lineTo(0,-48).lineTo(10,-38);
    p.lineStyle(5,0xffbe63).moveTo(-10,-38).lineTo(0,-48).lineTo(10,-38);
  },sides[1]);
  const aligned=g.sprite(p=>p.lineStyle(3,0xa9f6dc).drawCircle(0,0,47),sides[1]);
  for(const mark of [lamp,aligned]){mark.x=sticks[1].x;mark.y=sticks[1].y;mark.visible=false;}
  function setLamp(active:boolean,angle:number,centered:boolean){
    if(!touch)return;
    lamp.visible=active&&!centered;aligned.visible=active&&centered;
    if(lamp.visible)lamp.rotation=angle;
  }
  let previousCue='';
  function setBoarding(cue:string,dx:number,dz:number){
    if(!touch)return;
    bearing.visible=cue==='ringApproach'||cue==='walkHint';hold.visible=cue==='ringHold';
    if(bearing.visible)bearing.rotation=Math.atan2(dx,-dz)*180/Math.PI;
    if(previousCue!==cue){legends[0].text=w.text(cue||'move');previousCue=cue;}
  }
  root.visible=touch;
  let enabled=touch,triggerFinger=-1;
  const mouseInput=worldMouse(p=>overButton(p) || enabled && sticks.some((_,i)=>within(p,i,51)));
  const canvas=g.canvas;
  function point(e:PointerEvent){
    const b=canvas.getBoundingClientRect();
    return {x:g.screen.x+(e.clientX-b.left)*g.screen.width/b.width,y:g.screen.y+(e.clientY-b.top)*g.screen.height/b.height};
  }
  function move(e:PointerEvent){
    if(e.pointerType==='mouse'){mouseInput.move(point(e));return;}
    const i=sticks.findIndex(s=>s.id===e.pointerId);if(i<0)return;
    const s=sticks[i],p=from(point(e),i),dx=(p.x-s.x)/39,dy=(p.y-s.y)/39,len=Math.max(1,Math.hypot(dx,dy));
    s.dx=dx/len;s.dy=dy/len;handles[i].x=s.x+s.dx*37;handles[i].y=s.y+s.dy*37;e.preventDefault();
  }
  function capture(e:PointerEvent){try{canvas.setPointerCapture(e.pointerId);}catch{/* A contact may already have been cancelled by the browser. */}}
  function down(e:PointerEvent){
    if(e.pointerType==='mouse'){
      if(e.button===0)mouseInput.down(point(e));
      return;
    }
    if(!enabled||e.pointerType==='mouse'||w.pause.paused||w.scenes.current!=='mission')return;
    const p=point(e);
    if(insideControl(from(p,1),triggerArea)){triggerFinger=e.pointerId;capture(e);return;}
    if(overButton(p))return;
    const s=sticks.find((s,i)=>s.id===-1&&within(p,i,64));
    if(s){s.id=e.pointerId;capture(e);move(e);}
  }
  function reset(i:number){
    const s=sticks[i];s.id=-1;s.dx=0;s.dy=0;
    const handle=handles[i];if(handle.isDisposed)return;
    handle.x=s.x;handle.y=s.y;
  }
  function up(e:PointerEvent){if(e.pointerType==='mouse'&&!(e.buttons&1))mouseInput.up();if(e.pointerId===triggerFinger)triggerFinger=-1;const i=sticks.findIndex(s=>s.id===e.pointerId);if(i>=0)reset(i);}
  function resetAll(){mouseInput.reset();triggerFinger=-1;reset(0);reset(1);}
  function leave(e:PointerEvent){if(e.pointerType==='mouse')mouseInput.leave();}
  function visibility(){if(document.hidden)resetAll();}
  {
    window.addEventListener('blur',resetAll);document.addEventListener('visibilitychange',visibility);
    canvas.addEventListener('pointerdown',down,true);canvas.addEventListener('pointermove',move);
    window.addEventListener('pointerup',up);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointerleave',leave);canvas.addEventListener('pointercancel',up);canvas.addEventListener('lostpointercapture',up);
  }
  function dispose(){window.removeEventListener('blur',resetAll);document.removeEventListener('visibilitychange',visibility);canvas.removeEventListener('pointerdown',down,true);canvas.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);canvas.removeEventListener('pointerup',up);canvas.removeEventListener('pointerleave',leave);canvas.removeEventListener('pointercancel',up);canvas.removeEventListener('lostpointercapture',up);}
  const mouse=mouseInput.read;
  let manualMode=false;
  function setManual(manual:boolean){
    if(manual===manualMode)return;
    manualMode=manual;
    legends[1].text=w.text(manual?'aimHold':'aim');
  }
  return {touch,mouse,resetAll,setManual,setBoarding,setLamp,get firing(){return enabled&&triggerFinger!==-1;},left:sticks[0],right:sticks[1],dispose,show(show:boolean){enabled=touch&&show;root.visible=enabled;resetAll();}};
}
