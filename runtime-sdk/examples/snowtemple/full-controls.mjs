// SPDX-License-Identifier: Apache-2.0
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

// One contact owns each stick or button until UIKit ends/cancels it. A fast
// tap survives its up event so a drawable arriving later still sees the press.
export function createFullControls() {
  const owners=new Map(), directions=new Map(), pressed=new Set();
  let lesson=-1;
  function clear() { owners.clear(); directions.clear(); pressed.clear(); lesson=-1; }
  function pointer(e,model,menu) {
    const {id,x,y,type}=e;
    if (type==='move') {
      const owner=owners.get(id);
      if (owner==='move' || owner==='aim') directions.set(owner,{x,y});
      return;
    }
    if (type==='up' || type==='cancel') {
      const owner=owners.get(id);
      if (!owner) return;
      owners.delete(id);
      directions.delete(owner);
      if (type==='cancel') pressed.delete(owner);
      if (type==='up' && !combat.has(owner) && owner!=='move' && owner!=='aim') {
        const b=model.buttons.find(item=>item.id===owner);
        if (b && hit(b,x,y)) menu(owner);
      }
      return;
    }
    if (type!=='down' || owners.has(id)) return;
    const action=model.buttons.find(b=>hit(b,x,y))?.id ??
      (model.stick && inside(model.stick,x,y) ? 'move' : model.aimStick && inside(model.aimStick,x,y) ? 'aim' : null);
    if (!action || [...owners.values()].includes(action)) return;
    owners.set(id,action);
    if (action==='move' || action==='aim') directions.set(action,{x,y});
    else if (combat.has(action)) pressed.add(action);
  }
  function sample() {
    const record=quiet();
    [record.mx,record.mz]=axes(directions.get('move'),movePad);
    [record.ax,record.az]=directions.has('aim') ? axes(directions.get('aim'),aimPad) : [record.mx,record.mz];
    const held=new Set(owners.values());
    for (const deed of combat) record[deed]=deed==='guard' || deed==='glide' ? held.has(deed) : pressed.has(deed);
    record.charge=held.has('attack');
    record.pick=lesson;
    pressed.clear(); lesson=-1;
    return record;
  }
  return {clear,pointer,sample,pick(index){ lesson=index; }};
}
