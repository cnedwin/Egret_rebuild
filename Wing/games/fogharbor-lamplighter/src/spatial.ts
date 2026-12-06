import type { Run, Foe } from './state.ts';
import { data } from './data.ts';

// Each active foe occupies one linked index, reused each frame. Empty cells need no clearing.
interface Bucket { generation:number; first:number; last:number }
const size=64;
const bins=new Map<number,Bucket>();
const result:Foe[]=[];
let links=new Int32Array(320);
let owner:Run|undefined, indexed:Run|undefined;
let generation=0;
export let maxFoeRadius=0;
const key=(x:number,y:number)=>x*65536+y;
const binKey=(x:number,y:number)=>key(Math.floor(x/size),Math.floor(y/size));

function insert(index:number,id:number):void {
  const cell=bins.get(id);
  links[index]=-1;
  if (!cell) {bins.set(id,{generation,first:index,last:index});return}
  if (cell.generation!==generation || cell.first===-1) {
    cell.generation=generation;cell.first=index;
  } else links[cell.last]=index;
  cell.last=index;
}
export function buildIndex(r:Run):void {
  maxFoeRadius=0;
  for (const row of data.enemies) maxFoeRadius=Math.max(maxFoeRadius,row.radius);
  if (owner!==r) {owner=r;bins.clear()}
  indexed=r.foes.length>=24?r:undefined;
  if (!indexed) return;
  generation++;
  if (links.length<r.foes.length) links=new Int32Array(r.foes.length);
  for (let i=0;i<r.foes.length;i++) {
    const f=r.foes[i];
    if (f.hp>0) insert(i,binKey(f.x,f.y));
  }
}
export function reindexMove(r:Run,f:Foe,oldX:number,oldY:number):void {
  if (indexed!==r) return;
  const old=binKey(oldX,oldY), next=binKey(f.x,f.y);
  if (old===next) return;
  const cell=bins.get(old);
  if (!cell || cell.generation!==generation) return;
  let prev=-1;
  for (let i=cell.first;i!==-1;i=links[i]) {
    if (r.foes[i]!==f) {prev=i;continue}
    if (prev===-1) cell.first=links[i]; else links[prev]=links[i];
    if (cell.last===i) cell.last=prev;
    insert(i,next);
    return;
  }
}
export function compacted(r:Run):void { if (indexed===r) indexed=undefined; }
export function queryFoes(r:Run,x0:number,y0:number,x1:number,y1:number):Foe[] {
  if (indexed!==r) return r.foes;
  let n=0;
  for (let y=Math.floor(y0/size);y<=Math.floor(y1/size);y++)
    for (let x=Math.floor(x0/size);x<=Math.floor(x1/size);x++){
      const cell=bins.get(key(x,y));
      if (!cell || cell.generation!==generation) continue;
      for (let i=cell.first;i!==-1;i=links[i]) result[n++]=r.foes[i];
    }
  result.length=n;
  return result;
}
export function nearby(r:Run,x:number,y:number,radius:number):Foe[]{
  return queryFoes(r,x-radius,y-radius,x+radius,y+radius);
}
