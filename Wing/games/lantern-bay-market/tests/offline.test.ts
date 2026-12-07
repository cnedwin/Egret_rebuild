import test from 'node:test'
import assert from 'node:assert/strict'
import { data,fresh } from './market-fixture.ts'
import { act,tick } from '../src/rules.ts'
import { report,restoreState,snapshotForSave } from '../src/state.ts'

const hour=3600000
function opened() {
  const s=fresh()
  act(s,data,{type:'drop',from:30,to:31})
  act(s,data,{type:'stock',from:31})
  return s
}

test('a 6/minute counter bills the first eight hours; the wallet and online receipts wait',()=>{
  for(const [elapsed,amount,remainder] of [[0,0,0],[8*hour-1000,2879,54000],[8*hour,2880,0],[9*hour,2880,0]]) {
    const s=restoreState(snapshotForSave(opened(),data),data,elapsed)
    assert.equal(s.pendingBills.length,amount?1:0)
    if(amount) assert.deepEqual(s.pendingBills[0],{id:1,elapsedMs:elapsed,creditedMs:Math.min(elapsed,8*hour),amount,
      rows:[{stall:'west',item:'A3',grade:1,rate:6}]})
    assert.equal(s.salesRemainder,remainder)
    assert.equal(s.gold,0)
    assert.equal(s.onlineSalesGold,0)
    assert.equal(report(s).offlineGoldClaimed,0)
    assert.equal(s.clockMs,elapsed)
  }
})

test('partial coins cross foreground and closed intervals; unchanged and backward times cannot repeat them',()=>{
  let s=opened()
  tick(s,data,3700)
  s=restoreState(snapshotForSave(s,data),data,9999)
  assert.deepEqual(s.pendingBills,[])
  assert.equal(s.salesRemainder,59994)
  const checkpoint=JSON.stringify(snapshotForSave(s,data))
  for(const now of [9999,8900,-1,NaN,Infinity]) {
    assert.deepEqual(restoreState(JSON.parse(checkpoint),data,now),s)
  }
  s=restoreState(JSON.parse(checkpoint),data,10001)
  assert.equal(s.pendingBills[0].amount,1)
  assert.equal(s.salesRemainder,6)
  assert.equal(tick(s,data,20000),1)
  assert.equal(s.onlineSalesGold,1)
  assert.equal(s.salesRemainder,0)
  assert.deepEqual(restoreState(snapshotForSave(s,data),data,20000),s)
  const empty=restoreState(snapshotForSave(fresh(),data),data,24*hour)
  assert.deepEqual(empty.pendingBills,[])
})

test('each bill seals all open prices before table edits, later sample exchanges and a second departure',()=>{
  const s=restoreState({...opened(),xp:80},data)
  s.stalls.west.grade=2
  s.stalls.middle.item='B3'
  const saved=JSON.parse(JSON.stringify(snapshotForSave(s,data)))
  const repriced={...data,rates:data.rates.map(row=>({...row,perMinute:row.perMinute*2}))}
  const back=restoreState(saved,repriced,60000)
  assert.deepEqual(back.pendingBills[0].rows,[
    {stall:'west',item:'A3',grade:2,rate:12},{stall:'middle',item:'B3',grade:1,rate:6},{stall:'east',item:null,grade:1,rate:0}])
  assert.equal(back.pendingBills[0].amount,18)
  act(back,repriced,{type:'unstock',stall:'west'})
  const later=restoreState(snapshotForSave(back,repriced),repriced,120000)
  assert.deepEqual(later.pendingBills[0],back.pendingBills[0])
  assert.equal(later.pendingBills[1].amount,12)
  assert.deepEqual(later.pendingBills[1].rows.map(r=>r.rate),[0,12,0])
})

test('FIFO receipt numbers survive reload, ordinary collection, reward replay and late callbacks',()=>{
  let s=restoreState(snapshotForSave(opened(),data),data,9*hour)
  const first=s.pendingBills[0].id
  s=restoreState(snapshotForSave(s,data),data,s.clockMs+60000)
  const second=s.pendingBills[1].id
  const collect=(billId:number,multiplier:1|2)=>act(s,data,{type:'claimOffline',billId,multiplier})
  assert.equal(collect(second,2).ok,false)
  // Closing an ad without a reward makes no claim. The normal action remains available.
  s=restoreState(snapshotForSave(s,data),data,s.clockMs)
  assert.equal(s.pendingBills.length,2)
  assert.equal(collect(first,1).gold,2880)
  assert.equal(collect(first,2).ok,false)
  assert.equal(s.pendingBills[0].id,second)
  assert.equal(collect(second,2).gold,12)
  assert.equal(collect(second,2).ok,false)
  assert.equal(s.gold,2892)
  assert.equal(report(s).offlineGoldClaimed,2892)
  assert.equal(s.onlineSalesGold,0)
  s=restoreState(snapshotForSave(s,data),data,s.clockMs+9*hour)
  const third=s.pendingBills[0].id
  assert.ok(third>second)
  assert.equal(collect(second,1).ok,false)
  assert.equal(collect(third,2).gold,5760)
  assert.equal(collect(third,1).ok,false)
  assert.equal(s.offlineGoldClaimed,8652)
  assert.deepEqual(restoreState(snapshotForSave(s,data),data,s.clockMs),s)
})

test('v1–4 saves retain stock and receipts and earn their valid closed interval on first load only',()=>{
  for(const version of [1,2,3,4]) {
    const s=opened()
    act(s,data,{type:'generate'})
    act(s,data,{type:'deliver',ticket:s.order.ticket})
    tick(s,data,14500)
    const old={...s,version} as Record<string,unknown>
    for(const field of ['pendingBills','offlineGoldClaimed','nextBillId']) delete old[field]
    const resumed=restoreState(old,data,s.clockMs+9*hour)
    assert.equal(resumed.version,6)
    assert.deepEqual(resumed.board,s.board)
    assert.deepEqual(resumed.receipt,s.receipt)
    assert.deepEqual(resumed.stalls,s.stalls)
    assert.equal(resumed.gold,s.gold)
    assert.equal(resumed.salesRemainder,s.salesRemainder)
    assert.equal(resumed.pendingBills[0].amount,2880)
    assert.equal(resumed.energy,60)
    assert.equal(resumed.offlineGoldClaimed,0)
    if(version===4) {
      assert.deepEqual(resumed.guests,s.guests)
      assert.deepEqual(resumed.ordersByStall,s.ordersByStall)
      assert.equal(resumed.streetMs,s.streetMs)
      assert.equal(resumed.trafficRng,s.trafficRng)
    }
    assert.deepEqual(restoreState(snapshotForSave(resumed,data),data,resumed.clockMs),resumed)
  }
})
