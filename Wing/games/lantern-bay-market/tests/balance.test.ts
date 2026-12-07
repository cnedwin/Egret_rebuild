import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, data } from './market-fixture.ts'
import { act, tick } from '../src/rules.ts'
import { rate, renovationOffer, signable, taskClaimable, tasksForDay, type Action } from '../src/rules.ts'
import { marketDecision } from '../src/autoplay.ts'
import { createState, restoreState, snapshotForSave, type GameState } from '../src/state.ts'

test('twelve fresh stalls finish the first receipt during the opening and collect a real sales coin', t => {
  const seconds:number[]=[]
  for(let seed=1; seed<=12; seed++) {
    const s=fresh(seed)
    let firstMove=0,firstStock=0
    for(let time=1200; time<=120000 && !s.receipt; time+=1200) {
      tick(s,data,time)
      const action=marketDecision(s,data)
      if(action) {
        const result=act(s,data,action,time)
        assert.equal(result.ok,true)
        if(!firstMove) firstMove=time
        if(!firstStock && result.kind==='stock') firstStock=time
      }
    }
    assert.ok(firstMove>0 && firstMove<=3000)
    assert.ok(firstStock>0 && firstStock<=10000)
    assert.ok(s.receipt && s.clockMs>=10000 && s.clockMs<=120000)
    assert.equal(s.gold,49)
    assert.equal(s.energy,39)
    seconds.push(s.clockMs/1000)
  }
  t.diagnostic('balance '+JSON.stringify({runs:12,receipts:seconds.length,wins:seconds.length/12,firstReceiptSeconds:seconds,minWallet:49,ratePerMinute:6}))
})

/** A visit begins at a posted opening time. The player uses the demo's real crafting and ticket choices. */
function counterAction(s:GameState,multiplier:1|2):Action|null {
  if(s.pendingBills.length)return {type:'claimOffline',billId:s.pendingBills[0].id,multiplier}
  if(s.receipt){
    const ready=tasksForDay(data,s.day).find(task=>taskClaimable(s,task))
    if(ready)return {type:'claimTask',id:ready.id,day:s.day}
    if(signable(s,data))return {type:'signDay',day:s.day,page:s.signedDays+1}
    for(const [stall,counter] of Object.entries(s.stalls)){
      if(!counter.item||counter.grade>=data.grades.at(-1)!.grade)continue
      const quote=renovationOffer(s,data,stall)
      if(quote.eligible)return {type:'renovate',stall,fromGrade:quote.fromGrade,toGrade:quote.toGrade!}
    }
    const decor=Object.values(data.decorations).find(row=>row.minLevel<=s.marketLevel&&!s.installedDecorIds.includes(row.id))
    if(decor)return {type:'installDecor',id:decor.id}
  }
  return marketDecision(s,data)
}

function playTradingWeek(seed:number,multiplier:1|2) {
  const opening=new Date(2026,0,5,7).getTime(), actionMs=1200
  let s=createState(data,opening,seed), activeMs=0, firstAction=0, firstFive=0, firstReceipt=0, firstRate=0
  let firstWallet=0, attemptedSlip=false, ordersAtFeast=-1
  const purchases:{stall:string;grade:number;day:number;visit:number;before:number;price:number}[]=[]
  const deferred=new Set<string>()
  const visits:{hour:number;day:number;minutes:number;energy:number;gold:number;displays:(string|null)[];online:number;offline:number}[]=[]
  for(let visit=0;visit<21&&!s.feast;visit++){
    const day=Math.floor(visit/3), hour=[7,15,23][visit%3]
    const start=new Date(2026,0,5+day,hour).getTime()
    if(visit){
      const away=start-s.clockMs, capped=Math.min(away,data.economy.offlineCapMs)
      const expected=Math.floor((s.salesRemainder+rate(s,data)*capped)/data.economy.salesDenominator)
      const oldOnline=s.onlineSalesGold
      s=restoreState(JSON.parse(JSON.stringify(snapshotForSave(s,data))),data,start)
      assert.equal(s.onlineSalesGold,oldOnline)
      assert.equal(s.pendingBills[0]?.amount??0,expected)
    }
    let effectiveMs=0
    for(let now=start+actionMs;now<=start+20*60000;now+=actionMs) {
      tick(s,data,now)
      for(const [stall,stock] of Object.entries(s.stalls)){
        if(stock.item&&renovationOffer(s,data,stall).reason==='err_gold')deferred.add(stall+stock.grade)
      }
      const action=counterAction(s,multiplier)
      if(!action){
        if(!s.energy)break
        continue // Waiting for a real guest or the first sales coin.
      }
      // One misplaced drop per proprietor. The next gesture can recover the same physical dish.
      if(!attemptedSlip&&s.prepEnergySpent>=6+seed&&action.type==='drop') {
        const occupied=s.board.findIndex(item=>item&&item!==s.board[action.from])
        if(occupied>=0){
          const before=[...s.board]
          assert.equal(act(s,data,{...action,to:occupied},now).ok,false)
          assert.deepEqual(s.board,before)
          attemptedSlip=true
          continue
        }
      }
      const wallet=s.gold, bill=s.pendingBills[0]?.amount
      const paid=act(s,data,action,now)
      assert.ok(paid.ok,JSON.stringify({seed,action,paid}))
      if(action.type==='claimOffline')assert.equal(s.gold-wallet,bill!*multiplier)
      if(action.type==='renovate')purchases.push({stall:action.stall,grade:action.toGrade,day:day+1,
        visit:visit+1,before:wallet,price:paid.price!})
      activeMs+=actionMs; effectiveMs+=actionMs
      if(!firstAction)firstAction=now-opening
      if(!firstReceipt&&s.receipt){firstReceipt=now-opening;firstWallet=s.gold}
      if(!firstRate)firstRate=rate(s,data)
      if(!firstFive&&s.highestMergedTier>=5)firstFive=now-opening
      assert.ok(s.gold>=0&&s.energy>=0)
      if(paid.feastOpened){ordersAtFeast=s.deliveredOrders;break}
    }
    visits.push({hour,day:day+1,minutes:effectiveMs/60000,energy:s.energy,gold:s.gold,
      displays:Object.values(s.stalls).map(stock=>stock.item),online:s.onlineSalesGold,offline:s.offlineGoldClaimed})
  }
  assert.ok(s.feast,JSON.stringify({seed,level:s.marketLevel,highestTier:s.highestMergedTier,visits}))
  const feast=structuredClone(s.feast), finalWallet=s.gold, grossIncome=finalWallet+s.renovationGoldSpent
  assert.equal(s.outcome,'won')
  assert.equal(s.highestMergedTier,10)
  assert.ok(attemptedSlip)
  assert.ok(visits.every(visit=>visit.minutes<=20))
  assert.ok(firstAction<=3000 && firstReceipt>=10000&&firstReceipt<=120000&&firstWallet>=48)
  assert.ok(firstFive>=firstReceipt && firstRate===6 && feast.totalRate>=184)
  const doneDay=visits.at(-1)!.day
  assert.ok(doneDay>=3&&doneDay<=7)
  assert.equal(purchases.length,6)
  assert.equal(purchases[0].price,48)
  const later=purchases.slice(1)
  assert.ok(new Set(later.map(p=>p.visit)).size>=3)
  assert.ok(deferred.size>=3,'several quotes should take further trading to afford')
  assert.ok(later.filter(p=>p.price>=p.before*.4).length>=3,'at least three purchases use 40% of the available wallet')
  // Reopen the next morning and actually serve another ticket after the feast photo.
  const tomorrow=new Date(s.clockMs)
  tomorrow.setDate(tomorrow.getDate()+1);tomorrow.setHours(7,0,0,0)
  s=restoreState(snapshotForSave(s,data),data,tomorrow.getTime())
  for(let i=0;i<300&&s.deliveredOrders===ordersAtFeast;i++){
    tick(s,data,s.clockMs+actionMs)
    const action=counterAction(s,multiplier)
    if(action)assert.ok(act(s,data,action).ok)
  }
  assert.ok(s.deliveredOrders>ordersAtFeast)
  assert.deepEqual(s.feast,feast)
  return {seed,firstReceiptSeconds:firstReceipt/1000,firstFiveSeconds:firstFive/1000,day:doneDay,
    activeMinutes:activeMs/60000,grossIncome,openingRate:firstRate,feastRate:feast.totalRate,
    deferred:deferred.size,purchases,visits}
}

for(const multiplier of [1,2] as const)test('twelve proprietors finish in 3–7 days with '+multiplier+'× bills and can keep trading',t=>{
  const runs=Array.from({length:12},(_,index)=>playTradingWeek(index+1,multiplier))
  const minutes=runs.map(r=>r.activeMinutes).sort((a,b)=>a-b)
  const median=(minutes[5]+minutes[6])/2
  assert.ok(median>=20&&median<=55,String(median))
  t.diagnostic('balance '+JSON.stringify({runs:runs.length,wins:runs.length,losses:0,completion:1,medianActiveMinutes:median,
    purchases:runs[0].purchases,results:runs.map(({visits,purchases,...measurements})=>({...measurements,visits:visits.length}))}))
})
