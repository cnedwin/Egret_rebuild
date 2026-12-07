import type { GameState } from './state.ts'
import type { MarketData, Item } from './data.ts'
import type { OfflineRate } from './rules/offline.ts'

type DishIdentity = Pick<Item,'chain'|'tier'|'slot'>
export type MarketSave = Omit<GameState,'version'> & {
  version?:number; departureRows?:OfflineRate[]; dishCatalog?:Record<string,DishIdentity>
}

/** Work on the detached save. Current IDs win; ambiguity never picks an arbitrary dish. */
export function migrateDishReferences(save:MarketSave,data:MarketData):boolean {
  const items=Object.values(data.items)
  let complete=true
  function resolve(old:string|null):string|null {
    if(old===null || Object.hasOwn(data.items,old))return old
    const identity=save.dishCatalog?.[old]
    let candidates=items.filter(row=>row.previousIds?.includes(old))
    if(!candidates.length && identity){
      candidates=items.filter(row=>row.slot===identity.slot && row.chain===identity.chain && row.tier===identity.tier)
      if(!candidates.length)candidates=items.filter(row=>row.chain===identity.chain && row.tier===identity.tier)
    } else if(!candidates.length){
      // Original editions named each dish by its recipe chain and tier (A1 through C10).
      candidates=items.filter(row=>row.chain+row.tier===old)
    }
    if(candidates.length===1)return candidates[0].id
    complete=false
    return null
  }
  function renameSample(row:{item:string|null}) {
    if(row && typeof row.item==='string')row.item=resolve(row.item)
  }
  save.board=save.board.map(resolve)
  Object.values(save.stalls).forEach(renameSample)
  if(Array.isArray(save.departureRows))save.departureRows.forEach(renameSample)
  if(Array.isArray(save.pendingBills))for(const bill of save.pendingBills)if(Array.isArray(bill?.rows))bill.rows.forEach(renameSample)
  if(Array.isArray(save.receipt?.needs))save.receipt.needs.forEach(renameSample)
  if(save.feast){
    if(typeof save.feast.signature==='string')save.feast.signature=resolve(save.feast.signature)
    if(Array.isArray(save.feast.stalls))save.feast.stalls.forEach(renameSample)
  }
  return complete
}
