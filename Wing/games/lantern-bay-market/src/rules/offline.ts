import type { MarketData } from '../data.ts'
import type { GameState } from '../state.ts'
import { reject,type Result } from './actions.ts'
import { accrueSales,stallRate } from './prices.ts'

export interface OfflineRate { stall:string;rate:number;item:string|null;grade:number }
export interface OfflineBill { id:number;elapsedMs:number;creditedMs:number;amount:number;rows:OfflineRate[] }

export function counterRows(s:GameState,data:MarketData):OfflineRate[] {
  return Object.entries(s.stalls).map(([stall,{item,grade}])=>({stall,item,grade,rate:stallRate(s,data,stall)}))
}

function validRow(row:OfflineRate):boolean {
  return !!row && typeof row.stall==='string' && (typeof row.item==='string' || row.item===null)
    && Number.isSafeInteger(row.grade) && row.grade>0 && Number.isSafeInteger(row.rate) && row.rate>=0
}

/** Import only complete bills, retaining issued serials even after the queue is empty. */
export function restoreLedger(s:GameState,bills:OfflineBill[],nextId:number,claimed:number):void {
  let lastId=0
  s.pendingBills=[]
  for(const bill of Array.isArray(bills)?bills:[]) {
    if(!bill || !Number.isSafeInteger(bill.id) || bill.id<=lastId || !Number.isSafeInteger(bill.amount) || bill.amount<=0
      || !Number.isSafeInteger(bill.elapsedMs) || !Number.isSafeInteger(bill.creditedMs)
      || bill.creditedMs<=0 || bill.creditedMs>bill.elapsedMs || !Array.isArray(bill.rows) || !bill.rows.length
      || !bill.rows.every(validRow)) continue
    s.pendingBills.push(bill)
    lastId=bill.id
  }
  s.nextBillId=Number.isSafeInteger(nextId) ? Math.max(lastId+1,nextId) : lastId+1
  s.offlineGoldClaimed=Number.isSafeInteger(claimed) && claimed>=0 ? claimed : 0
}

export function bookOffline(s:GameState,data:MarketData,elapsedMs:number,departureRows?:OfflineRate[]):void {
  if(elapsedMs<=0) return
  const creditedMs=Math.min(elapsedMs,data.economy.offlineCapMs)
  const rows=counterRows(s,data).map(row=>{
    const saved=Array.isArray(departureRows) && departureRows.find(r=>validRow(r) && r.stall===row.stall
      && r.item===row.item && r.grade===row.grade)
    return saved ? {...row,rate:saved.rate} : row
  })
  const amount=accrueSales(s,data,rows.reduce((sum,row)=>sum+row.rate,0),creditedMs)
  if(amount>0) s.pendingBills.push({id:s.nextBillId++,elapsedMs,creditedMs,amount,rows})
}

export function claimOffline(s:GameState,billId:number,multiplier:1|2):Result {
  const bill=s.pendingBills[0]
  if(!bill || bill.id!==billId || (multiplier!==1 && multiplier!==2)) return reject('err_offline_bill')
  const gold=bill.amount*multiplier
  s.pendingBills.shift()
  s.gold+=gold
  s.offlineGoldClaimed+=gold
  return {ok:true,kind:'claimOffline',billId,gold,multiplier}
}
