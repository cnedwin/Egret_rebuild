import {equipment} from './workbench.ts';
import { content } from '../data.ts';
import type { GameState, Item } from '../state.ts';

export function fits(items:Item[],item:Item,col:number,row:number,w=item.w,h=item.h,{cols,rows}= {cols:content.salvager.cols,rows:content.salvager.rows}){
  return Number.isInteger(col)&&Number.isInteger(row)&&col>=0&&row>=0&&col+w<=cols&&row+h<=rows&&
    items.every(b=>b.id===item.id||col+w<=b.col||col>=b.col+b.w||row+h<=b.row||row>=b.row+b.h);
}
export function placeFirst(items:Item[],item:Item,grid={cols:content.salvager.cols,rows:content.salvager.rows}){
  for(const [w,h] of [[item.w,item.h],[item.h,item.w]])
    for(let row=0;row<=grid.rows-h;row++)
      for(let col=0;col<=grid.cols-w;col++)
        if(fits(items,item,col,row,w,h,grid)){Object.assign(item,{w,h,row,col});return true;}
  return false;
}
export function cargoWeight(items:Item[]){return items.reduce((sum,i)=>sum+i.grams,0);}
function stagedItem(s:GameState,kind:string):Item|string{
  if(s.active||!content.loot.some(i=>i.id===kind))return 'supplyLimit';
  const selected=s.loadout.filter(i=>i.kind===kind).length;
  const saved=s.stockItems.find(i=>i.kind===kind&&!s.loadout.some(v=>v.id===i.id));
  if(!saved||selected>=(s.warehouse[kind]??0))return 'noStockLeft';
  const item={...saved},gear=equipment(s.installedUpgradeIds);
  if(cargoWeight(s.loadout)+item.grams>gear.capacity)return 'deniedweight';
  if(!placeFirst(s.loadout,item,gear))return 'deniedspace';
  return item;
}
export function stagingDenial(s:GameState,kind:string){
  const result=stagedItem(s,kind);
  return typeof result==='string'?result:'';
}
export function stageCargo(s:GameState,kind:string):boolean{
  const item=stagedItem(s,kind);
  if(typeof item==='string')return false;
  s.loadout.push(item);return true;
}
export function unstageCargo(s:GameState,kind:string){
  if(s.active)return false;
  for(let i=s.loadout.length-1;i>=0;i--)if(s.loadout[i].kind===kind){s.loadout.splice(i,1);return true;}
  return false;
}

/** Any cell of the highlighted footprint selects the same slot and orientation as quick-stow. */
export function slotAt(item:Item,hint:Item|null,col:number,row:number,rotate:boolean){
  if(hint?.id===item.id && col>=hint.col && col<hint.col+hint.w && row>=hint.row && row<hint.row+hint.h)
    return {col:hint.col,row:hint.row,rotate:item.w!==hint.w};
  return {col,row,rotate};
}
