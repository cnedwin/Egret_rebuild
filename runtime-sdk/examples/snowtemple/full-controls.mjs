// SPDX-License-Identifier: Apache-2.0
import {createPointerRouter} from '@egret/runtime/input';
import {quiet} from './original/rules/game.mjs';

export const movePad = {x:85,y:348,radius:55};
export const aimPad = {x:374,y:348,radius:47};
const combat = new Set(['attack','guard','dodge','glide','stars','rain','drink']);

export function button(id,label,x,y,width,height) { return {id,label,x,y,width,height}; }
export function menuButtons(entries) {
  return entries.map(([id,label],index)=>button(id,label,110+index%3*186,192+Math.floor(index/3)*59,176,49));
}
export const combatButtons = [
  button('menu','暂停',10,126,86,38),button('bag','行囊',668,126,90,38),
  ...[['drink','饮酒'],['stars','寒星'],['rain','枪雨'],['glide','踏雪'],['dodge','闪避'],['guard','格挡'],['attack','出枪']]
    .map(([id,label],i)=>button(id,label,466+i%3*99,267+Math.floor(i/3)*53,i===6?286:89,46))
];

function hit(b,x,y) { return x>=b.x && y>=b.y && x<b.x+b.width && y<b.y+b.height; }
function inside(p,x,y) { return Math.hypot(x-p.x,y-p.y)<=p.radius; }
function axes(contact,pad) {
  if (!contact) return [0,0];
  const x=contact.x-pad.x, z=contact.y-pad.y, scale=Math.max(pad.radius,Math.hypot(x,z));
  return [x/scale,z/scale];
}

// The Egret router owns touch sessions and capture. The chapter only maps them to
// its actions and retains momentary presses until the next simulation step.
export function createFullControls() {
  const contacts=new Map(), pressed=new Set();
  let lesson=-1, model, menu, timestamp=0;
  const stick=id=>id==='move'||id==='aim';
  const router=createPointerRouter({
    capacity:32,
    pick(x,y) {
      const id=model.buttons.find(b=>hit(b,x,y))?.id ??
        (model.stick&&inside(model.stick,x,y)?'move':model.aimStick&&inside(model.aimStick,x,y)?'aim':undefined);
      if (id&&!held(id)) return {id};
    },
    eligible:()=>true,
    dispatch(kind,{session,globalX:x,globalY:y},target) {
      const id=target?.id, pointerId=session.pointerId;
      if (!id) return;
      if (kind==='begin') {
        contacts.set(pointerId,{id,session,x,y});
        if (combat.has(id)) pressed.add(id);
      } else if (kind==='move') {
        if (stick(id)) Object.assign(contacts.get(pointerId),{x,y});
      } else {
        contacts.delete(pointerId);
        if (kind==='cancel') pressed.delete(id);
        else if (!combat.has(id)&&!stick(id)&&model.buttons.some(button=>button.id===id&&hit(button,x,y))) menu(id);
      }
    }
  });
  const held=id=>[...contacts.values()].find(contact=>contact.id===id);
  function clear() {
    router.cancelAll('owner');
    pressed.clear();
    lesson=-1;
  }
  function pointer(e,current,activate) {
    const {id,x,y,type}=e, contact=contacts.get(id);
    model=current;
    menu=activate;
    const sample={globalX:x,globalY:y,buttons:type==='up'||type==='cancel'?0:1,timestamp:++timestamp};
    if (type==='down'&&!contact) {
      const session=router.begin({...sample,pointerType:'touch',pointerId:id});
      // Empty or already-owned controls leave no contact in the game.
      if (session&&!contacts.has(id)) router.cancel(session,'owner');
    } else if (contact) {
      if (type==='move') router.move(contact.session,sample);
      if (type==='up') router.end(contact.session,sample);
      if (type==='cancel') router.cancel(contact.session,'pointercancel');
    }
  }
  function sample() {
    const record=quiet(), move=held('move'), aim=held('aim');
    [record.mx,record.mz]=axes(move,movePad);
    [record.ax,record.az]=aim?axes(aim,aimPad):[record.mx,record.mz];
    for (const deed of combat) record[deed]=deed==='guard'||deed==='glide'?Boolean(held(deed)):pressed.has(deed);
    record.charge=Boolean(held('attack'));
    record.pick=lesson;
    pressed.clear(); lesson=-1;
    return record;
  }
  return {clear,pointer,sample,pick(index){lesson=index;},
    touches:()=>[...contacts.values()].map(({id,x,y})=>({id,x,y}))};
}
