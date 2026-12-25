import type { PlayGame } from '@egret/2d';

const stick = { active:false, x:0, y:0, dx:0, dy:0 };
let finger:number|null=null;
let suspended=false, carry=false;
let radius:number, deadZone:number;

export function configureInput(reach:number, threshold:number):void {
  radius=Math.max(16,reach);
  deadZone=Math.min(.8,Math.max(0,threshold));
}
export function joystick(){return stick;}
export function resetStick():void {
  finger=null;carry=false;suspended=false;
  stick.active=false;stick.dx=stick.dy=0;
}
export function suspendStick(value:boolean):void {suspended=value;}
export function carryDeparture():void {carry=finger!==null;}
export function changeStickScene(to:string):void {
  if(to==='field' && carry){carry=false;return;}
  resetStick();
}

/** The left half of the window steers, from `left`: on a long phone that is beside the stage, below 0. */
export function beginStick(id:number,x:number,y:number,width:number,left=0):void {
  if(finger!==null || suspended || x<left || x>=width/2)return;
  finger=id;stick.active=true;stick.x=x;stick.y=y;stick.dx=stick.dy=0;
}
export function moveStick(id:number,x:number,y:number):void {
  if(id!==finger)return;
  const dx=x-stick.x,dy=y-stick.y;
  const scale=Math.min(1,radius/(Math.hypot(dx,dy)||1));
  stick.dx=dx*scale;stick.dy=dy*scale;
}
export function endStick(id:number):void {
  if(id!==finger)return;
  finger=null;carry=false;stick.active=false;stick.dx=stick.dy=0;
}

// Observe all Egret contacts, including taps on buttons, without claiming those taps.
export function bindStick(game:PlayGame,mayBegin:()=>boolean):void {
  const stop=game.browser.pointer?.observe(({kind,contact})=>{
    const id=contact.session.pointerId;
    if(kind==='end' || kind==='cancel'){endStick(id);return;}
    if(kind==='begin' ? !mayBegin() || finger!==null : finger!==id)return;
    const p=game.ui.globalToLocal(contact.globalX,contact.globalY);
    if(kind==='begin')beginStick(id,p.x,p.y,game.width,game.screen.x);
    else moveStick(id,p.x,p.y);
  });
  game.browser.scope.use({dispose(){stop?.();resetStick();}});
}

export function movement(game: PlayGame): {x:number; y:number} {
  if(suspended)return {x:0,y:0};
  if(stick.active){
    if(Math.hypot(stick.dx,stick.dy)<radius*deadZone)return {x:0,y:0};
    return {x:stick.dx/radius,y:stick.dy/radius};
  }
  const axis=game.keys.axis();
  if(axis.x || axis.y)return axis;
  const x=Number(game.keys.down('pad:right'))-Number(game.keys.down('pad:left'));
  const y=Number(game.keys.down('pad:down'))-Number(game.keys.down('pad:up'));
  const norm=Math.max(1,Math.hypot(x,y));
  return {x:x/norm,y:y/norm};
}
