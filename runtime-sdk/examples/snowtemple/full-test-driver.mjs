// SPDX-License-Identifier: Apache-2.0
// QA-only glass controls. The installed game entry never imports this module.
export function tapFullButton(app,id) {
  const b=app.model().buttons.find(item=>item.id===id);
  if (!b) throw Error('No visible button '+id+' on '+app.screen);
  const point={id:27,x:b.x+b.width/2,y:b.y+b.height/2};
  app.input({...point,type:'down'}); app.input({...point,type:'up'});
}

// A caller supplies the original test player's intentions. Each intention goes
// through the same two sticks and button hit areas used by the native screen.
export function createIntentDriver(app,think) {
  const held=new Map();
  function contact(id,x,y,on) {
    const old=held.get(id);
    if (!on) {
      if (old) app.input({...old,type:'up'});
      held.delete(id);
      return;
    }
    if (old?.x===x && old?.y===y) return;
    const point={id,x,y};
    app.input({...point,type:old?'move':'down'}); held.set(id,point);
  }
  function stick(id,pad,x,z) {
    if (!pad) return contact(id,0,0,false);
    const length=Math.hypot(x,z);
    if (!length) return contact(id,0,0,false);
    if (!held.has(id)) contact(id,pad.x,pad.y,true);
    const scale=pad.radius/Math.max(1,length);
    contact(id,pad.x+x*scale,pad.y+z*scale,true);
  }
  function release() { for (const [id,p] of held) contact(id,p.x,p.y,false); }
  return {input() {
    const model=app.model(), record=think(app.game);
    if (app.game.choice) {
      release();
      if (record.pick>=0) tapFullButton(app,'pick'+record.pick);
      return;
    }
    if (!model.stick) { release(); return; }
    stick(1,model.stick,record.mx,record.mz);
    stick(2,model.aimStick,record.ax,record.az);
    for (const [i,deed] of ['attack','guard','dodge','glide','stars','rain','drink'].entries()) {
      const b=model.buttons.find(item=>item.id===deed);
      if (!b) continue;
      const id=3+i, x=b.x+b.width/2, y=b.y+b.height/2;
      const hold=deed==='guard' || deed==='glide' || (deed==='attack' && record.charge);
      contact(id,x,y,Boolean(record[deed] || (deed==='attack' && record.charge)));
      if (!hold) contact(id,x,y,false);
    }
  },release};
}
