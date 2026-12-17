import { fits,placeFirst } from './cargo.ts';
import { containerKind, content, lootKind } from '../data.ts';
import type { Crate, GameState, Input, Item, Spot, SimEvent } from '../state.ts';
import { distance, visible } from './geometry.ts';
import {canUnhook} from './pendulum.ts';
function randomizer(seed: number, id: string) {
  let n = seed >>> 0;
  for (const c of id)
    n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return () => {
    n = (n + 0x6d2b79f5) >>> 0;
    let v = Math.imul(n ^ (n >>> 15), 1 | n);
    v ^= v + Math.imul(v ^ (v >>> 7), 61 | v);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}
export function makeCrate(s: GameState, id: string, kind: string, p: Spot, guaranteed: string[] = [], fixedCount?:number): Crate {
  const rng = randomizer(s.seed, id), table = containerKind(kind);
  const kinds = [...guaranteed];
  const count = fixedCount ?? table.min + Math.floor(rng() * (table.max - table.min + 1));
  for (let i = 0; i < count; i++) {
    let pick = rng() * Object.values(table.weights).reduce((sum,weight)=>sum+weight,0);
    for (const [key, weight] of Object.entries(table.weights)) {
      pick -= weight!;
      if (pick < 0) {
        kinds.push(key);
        break;
      }
    }
  }
  return {
    id,
    kind,
    x: p.x,
    z: p.z,
    opened: false,
    items: kinds.map((key, i) => {
      const d = lootKind(key);
      return {
        id: s.runId + '-' + id + '-' + i,
        kind: key,
        w: d.w,
        h: d.h,
        grams: d.grams,
        col: -1,
        row: -1,
        origin: id
      };
    })
  };
}
function placeAt(s:GameState,item:Item,spot:NonNullable<Input['arrange']>){
  const {col,row}=spot,w=spot.rotate?item.h:item.w,h=spot.rotate?item.w:item.h;
  if(!fits(s.bag,item,col,row,w,h,s.fieldGear))return false;
  Object.assign(item,{col,row,w,h});return true;
}
export function pocketDenial(s:GameState,item:Item,fromContainer:boolean){
  if(item.w!==1 || item.h!==1)return 'size';
  if(s.insured && s.insured.id!==item.id)return 'space';
  if(fromContainer && s.carriedGrams+item.grams>s.fieldGear.capacity)return 'weight';
}
function sound(s: GameState, type: string, kind?: string, id?: string): SimEvent {
  return {
    type,
    kind,
    id,
    x: s.player.x,
    z: s.player.z
  };
}
export function nearest(s: GameState) {
  let best = content.salvager.interactRange;
  let which: Crate | undefined;
  for (const c of s.crates) {
    if(c.carrierId){
      const carrier=s.guards.find(g=>g.id===c.carrierId);
      if(carrier && canUnhook(s,carrier))return c;
      continue;
    }
    const d = distance(c, s.player);
    if (d <= best && visible(c, s.player)) {
      best = d;
      which = c;
    }
  }
  return which;
}
export function interrupt(s: GameState) {
  s.searchId = '';
  s.searchProgress = 0;
  s.bandageLeft = 0;
  s.bandageId = '';
}
export function packing(s: GameState, dt: number, input: Input, moving: boolean, events: SimEvent[]) {
  const c = nearest(s);
  s.nearbyCrateId = c?.id ?? '';
  if (c)
    s.tutorialStep = Math.max(1, s.tutorialStep);
  if (moving || s.stance === 'roll')
    interrupt(s);
  if(input.arrange&&input.itemId&&!input.interact&&!input.insure){
    const item=s.bag.find(it=>it.id===input.itemId);
    const {col,row,rotate}=input.arrange;
    if(item){
      const w=rotate?item.h:item.w,h=rotate?item.w:item.h;
      if(fits(s.bag,item,col,row,w,h,s.fieldGear)){Object.assign(item,{col,row,w,h});events.push(sound(s,'pack',item.kind,item.id));}
      else events.push(sound(s,'denied','space'));
    }
  }
  if(input.drop&&input.itemId){
    const item=s.bag.find(it=>it.id===input.itemId)??(s.insured?.id===input.itemId?s.insured:null);
    if(item){
      let pile=s.crates.find(b=>b.kind==='groundBundle'&&distance(b,s.player)<.75&&visible(b,s.player));
      if(!pile){pile={id:'bundle-'+(++s.bundleSerial),kind:'groundBundle',x:s.player.x,z:s.player.z,opened:true,items:[]};s.crates.push(pile);}
      if(item===s.insured){s.insured=null;}else s.bag.splice(s.bag.indexOf(item),1);
      item.col=item.row=-1;pile.items.push(item);s.carriedGrams-=item.grams;
      if(item.id===s.bandageId)interrupt(s);
      events.push(sound(s,'pack',item.kind,item.id));
    }
  }
  // A drawer-to-pocket drop has one destination. It never reserves a normal cell.
  const toPocket=!!(input.interact && input.insure && input.itemId && !input.arrange);
  if (input.interact) {
    if (!c)
      events.push(sound(s, 'denied', 'range'));
    else if (c.opened) {
      const item = input.itemId ? c.items.find(b => b.id === input.itemId) : c.items[0];
      const denied=item && toPocket?pocketDenial(s,item,true):undefined;
      if (!item)
        events.push(sound(s, 'denied', 'empty'));
      else if (denied)
        events.push(sound(s, 'denied', denied));
      else if (item.grams + s.carriedGrams > s.fieldGear.capacity)
        events.push(sound(s, 'denied', 'weight'));
      else if (!toPocket && !(input.arrange?placeAt(s,item,input.arrange):placeFirst(s.bag, item,s.fieldGear)))
        events.push(sound(s, 'denied', 'space'));
      else {
        c.items.splice(c.items.indexOf(item), 1);
        if(toPocket){
          item.col=item.row=0;
          s.insured=item;
        }else s.bag.push(item);
        s.firstPickupComplete=true;
        const take = sound(s, 'take', item.kind, item.id);
        if (!c.items.length && (c.carrierId || c.kind === 'groundBundle')) {
          // The lift can start after the notebook closes, long after this crate is gone.
          const {id, kind, x, z, opened} = c;
          take.takeSource = {id, kind, x, z, opened};
          s.crates.splice(s.crates.indexOf(c), 1);
        }
        s.carriedGrams += item.grams;
        if(item.kind==='heart'){
          s.weightTakenAt=s.elapsed;
          if(c.carrierId)s.quietKeeperId=c.carrierId;
        }
        s.tutorialStep = Math.max(toPocket?4:3, s.tutorialStep);
        events.push(take);
        if(toPocket)events.push(sound(s,'pack',item.kind,item.id));
      }
    }
    else if (!toPocket && !moving && s.stance !== 'roll' && s.searchId !== c.id) {
      s.searchId = c.id;
      s.searchProgress = 0;
      events.push(sound(s, 'search', c.kind, c.id));
    }
  }
  if (s.searchId) {
    if (c?.id !== s.searchId)
      interrupt(s);
    else {
      s.searchProgress += dt / containerKind(c.kind).seconds;
      if (s.searchProgress >= 1 - 1e-8) {
        c.opened = true;c.openedAt=s.elapsed;
        s.searchId = '';
        s.searchProgress = 0;
        s.tutorialStep = Math.max(2, s.tutorialStep);
        events.push(sound(s, 'opened', c.kind, c.id));
      }
    }
  }
  if (input.insure && !toPocket) {
    if (s.insured && (!input.itemId || s.insured.id === input.itemId)) {
      if (input.arrange?placeAt(s,s.insured,input.arrange):placeFirst(s.bag,s.insured,s.fieldGear)) {
        s.bag.push(s.insured);
        s.insured = null;
        events.push(sound(s, 'pack'));
      }
      else
        events.push(sound(s, 'denied', 'space'));
    }
    else {
      const item = input.itemId ? s.bag.find(b => b.id === input.itemId) : s.bag.find(b => b.w * b.h === 1);
      const denied=item?pocketDenial(s,item,false):'size';
      if (!item || denied)
        events.push(sound(s, 'denied', denied));
      else {
        s.bag.splice(s.bag.indexOf(item), 1);
        item.col = 0;
        item.row = 0;
        s.insured = item;
        s.tutorialStep = 4;
        events.push(sound(s, 'pack', item.kind, item.id));
      }
    }
  }
  if (input.use) {
    const carried=s.insured?[...s.bag,s.insured]:s.bag;
    const item = input.itemId ? carried.find(b => b.id === input.itemId) : carried.find(b => lootKind(b.kind).healing > 0);
    if (item && lootKind(item.kind).healing > 0 && s.player.hp < content.salvager.hp && !moving && s.stance!=='roll' && s.bandageLeft <= 0) {
      s.bandageLeft = lootKind(item.kind).useSeconds;
      s.bandageId = item.id;
    }
    else if (item && lootKind(item.kind).rounds > 0 && s.reserveRounds+(lootKind(item.kind).rounds)<=content.salvager.reserveLimit) {
      s.reserveRounds += lootKind(item.kind).rounds;
      if(item===s.insured){s.insured=null;}else s.bag.splice(s.bag.indexOf(item),1);
      s.carriedGrams -= item.grams;
      events.push(sound(s, 'pack', item.kind, item.id));
    }
    else
      events.push(sound(s, 'denied', 'busy'));
  }
  if (s.bandageLeft > 0) {
    s.bandageLeft = Math.max(0, s.bandageLeft - dt);
    if (s.bandageLeft<1e-8) {
      s.bandageLeft=0;
      const item=s.bag.find(b=>b.id===s.bandageId)??(s.insured?.id===s.bandageId?s.insured:null);
      if(item){
        if(item===s.insured){s.insured=null;}else s.bag.splice(s.bag.indexOf(item),1);
        s.carriedGrams -= item.grams;
        s.player.hp = Math.min(content.salvager.hp, s.player.hp + (lootKind(item.kind).healing));
        events.push(sound(s, 'pack', item.kind, item.id));
      }
      s.bandageId = '';
    }
  }
}
