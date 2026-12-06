import { data } from './data.ts';
import { markStar } from './evolutions.ts';
import type { Bag, Gem, MoneyKind, Point, Run } from './state.ts';

type Drop=Gem & {kind?:MoneyKind};
const freeByRun=new WeakMap<Run,Drop[]>();
const xpByTable=new WeakMap<typeof data.pickups,typeof data.pickups>();
export function recycleDrop(r:Run,g:Drop):void {
  let pool=freeByRun.get(r);
  if(!pool){pool=[];freeByRun.set(r,pool)}
  if(pool.length<data.rules.gemCap)pool.push(g);
}
export function rollCoin(r:Run):boolean {
  r.lootRng=(Math.imul(r.lootRng,1664525)+1013904223)>>>0;
  return r.lootRng/4294967296<data.rules.coinChance;
}
function pickupId(g:Drop):string {
  return g.pickup??(g.kind==='boss'?'purse-whale':g.kind==='elite'?'purse-elite':g.kind==='coin'?'coin':'salt');
}
const distance2=(a:Point,b:Point)=>(a.x-b.x)**2+(a.y-b.y)**2;
function nearest(list:Drop[],at:Point,id:string,cast:number|undefined,exclude?:Drop):Drop|undefined {
  const size=data.rules.dropCellSize,gx=Math.floor(at.x/size),gy=Math.floor(at.y/size);
  let best:Drop|undefined,local=false,dist=Infinity;
  for(const g of list){
    if(g===exclude || pickupId(g)!==id || g.flight?.cast!==cast)continue;
    const same=Math.floor(g.x/size)===gx && Math.floor(g.y/size)===gy,d=distance2(at,g);
    if(!best || (same&&!local) || (same===local && d<dist)){best=g;local=same;dist=d}
  }
  return best;
}
// A new denomination or a new flight cohort displaces one duplicate pile, preserving its full value.
function makeRoom(r:Run):void {
  for(const list of [r.gems,r.bags] as Drop[][]){
    const seen=new Set<string>();
    for(let i=list.length-1;i>=0;i--){
      const g=list[i],id=pickupId(g),key=id+'/'+(g.flight?.cast??'ground');
      if(!seen.has(key)){seen.add(key);continue}
      const destination=nearest(list,g,id,g.flight?.cast,g)!;
      destination.value+=g.value;list.splice(i,1);
      if(g.flight && r.galaxy?.castId===g.flight.cast)r.galaxy.pending--;
      recycleDrop(r,g);
      return;
    }
  }
  throw Error('Pickup pool must fit each denomination and its active flight cohort');
}

export function migrateDrops(r:Run):void {
  for(const gem of r.gems){
    let best=data.pickups.find(p=>p.kind==='xp'&&p.value===1)!;
    for(const p of data.pickups)if(p.kind==='xp' && p.value<=gem.value && p.value>best.value)best=p;
    gem.pickup??=best.id;
  }
  for(const bag of r.bags)bag.pickup??=pickupId(bag);
  while(r.gems.length+r.bags.length>data.rules.gemCap)makeRoom(r);
}

function place(r:Run,at:Point,pickup:string,value:number,id:number,kind?:MoneyKind,cast?:number):void {
  const list:Drop[]=kind?r.bags:r.gems,cap=data.rules.gemCap;
  while(r.gems.length+r.bags.length>cap)makeRoom(r);
  if(r.gems.length+r.bags.length>=cap){
    const old=nearest(list,at,pickup,cast);
    if(old){old.value+=value;if(cast)markStar(r,old,value);return}
    makeRoom(r);
  }
  const g:Drop=freeByRun.get(r)?.pop()??{id:0,x:0,y:0,value:0,pulling:false,speed:0};
  g.id=id;g.x=at.x;g.y=at.y;g.value=value;g.pulling=false;g.speed=0;g.pickup=pickup;
  delete g.flight;delete g.kind;
  if(kind){g.kind=kind;r.bags.push(g as Bag)}else{r.gems.push(g);if(cast)markStar(r,g)}
}
export function dropExperience(r:Run,at:Point,value:number,cast?:number):void {
  let left=value,primary=true;
  let denominations=xpByTable.get(data.pickups);
  if(!denominations){
    denominations=data.pickups.filter(p=>p.kind==='xp').sort((a,b)=>b.value-a.value);
    xpByTable.set(data.pickups,denominations);
  }
  for(const row of denominations){
    while(left>=row.value){
      // One original XP drop owns a combat ID. Extra denominations and coins have a distinct ID stream.
      const id=primary?r.nextId++:r.nextLootId--;primary=false;
      place(r,at,row.id,row.value,id,undefined,cast);left-=row.value;
    }
  }
}
export function dropMoney(r:Run,at:Point,kind:MoneyKind,id=kind==='boss'?'purse-whale':kind==='elite'?'purse-elite':'coin'):void {
  const row=data.pickups.find(p=>p.id===id)!;
  if(kind==='coin')r.ordinaryCoinsDropped+=row.value;
  place(r,at,row.id,row.value,kind==='coin'?r.nextLootId--:r.nextId++,kind);
}
