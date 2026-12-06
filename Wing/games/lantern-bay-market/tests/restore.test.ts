import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, data } from './market-fixture.ts'
import { act, tick } from '../src/rules.ts'
import { restoreState,snapshotForSave } from '../src/state.ts'
import { loadData } from '../src/data.ts'
import { readFileSync } from 'node:fs'

test('a saved board, first receipt and foreground sales resume with the closed interval separately billed', () => {
  const s = fresh()
  act(s,data,{type:'drop',from:30,to:31})
  act(s,data,{type:'stock',from:31})
  act(s,data,{type:'generate'})
  act(s,data,{type:'deliver',ticket:s.order.ticket},4000)
  const resumed = restoreState(JSON.parse(JSON.stringify(s)),data,504000)
  assert.deepEqual(resumed,{...s,clockMs:504000,energy:43,energyRemainderMs:24000,nextBillId:2,
    pendingBills:[{id:1,elapsedMs:500000,creditedMs:500000,amount:50,
      rows:[{stall:'west',item:'A3',grade:1,rate:6}]}]})
  tick(resumed,data,510000)
  assert.equal(resumed.gold,49)
  assert.equal(act(resumed,data,{type:'deliver',ticket:1}).ok,false)
  assert.equal(s.gold,48)
})

test('a broken saved counter or receipt cannot crash the next sale', () => {
  const brokenCounter=fresh()
  brokenCounter.stalls.west.item='missing-dish'
  const restored=restoreState(brokenCounter,data)
  assert.equal(restored.stalls.west.item,null)
  assert.equal(tick(restored,data,10000),0)
  const brokenReceipt=fresh()
  brokenReceipt.receipt={orderId:'west01',ticket:1,customer:'unknown',gold:48,xp:8,needs:[]}
  assert.equal(restoreState(brokenReceipt,data).receipt,null)
})

test('a dish rename preserves the level-eight market, 25,326 coins, its board and its quoted income',()=>{
  const tables=JSON.parse(readFileSync(new URL('../tables.json',import.meta.url),'utf8').replaceAll('"A3"','"twin-cakes"'))
  const revised=loadData({table:id=>tables[id]?.rows??[]})
  const s=restoreState({...fresh(),xp:245,gold:25326},data)
  s.board[0]='A3'
  s.board[1]='C5'
  s.stalls.west={grade:2,item:'A3'}
  const snap=snapshotForSave(s,data)
  snap.departureRows[0].rate=17
  for(const input of [snap,{...snap,dishCatalog:undefined}]){
    const original=JSON.stringify(input)
    const loaded=restoreState(input,revised,60000)
    assert.equal(loaded.marketLevel,8)
    assert.equal(loaded.gold,25326)
    assert.deepEqual(loaded.board,['twin-cakes',...s.board.slice(1)])
    assert.deepEqual(loaded.stalls.west,{item:'twin-cakes',grade:2})
    assert.equal(loaded.pendingBills[0].amount,17)
    assert.equal(loaded.pendingBills[0].rows[0].item,'twin-cakes')
    assert.equal(JSON.stringify(input),original)
    assert.deepEqual(restoreState(snapshotForSave(loaded,revised),revised,60000),loaded)
  }
})

test('an unmapped dish preserves the original ledger through later autosaves',()=>{
  const input={...fresh(),xp:245,gold:25326}
  input.board[0]='retired-special'
  const loaded=restoreState(input,data)
  assert.equal(loaded.marketLevel,8)
  assert.equal(loaded.gold,25326)
  assert.deepEqual(loaded.board,[null,...input.board.slice(1)])
  assert.deepEqual(loaded.originalContentSave,input)
  const again=restoreState(snapshotForSave(loaded,data),data)
  assert.deepEqual(again.originalContentSave,input)
})
