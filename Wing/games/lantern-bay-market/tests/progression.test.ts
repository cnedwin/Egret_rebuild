import test from 'node:test'
import assert from 'node:assert/strict'
import { data, fresh } from './market-fixture.ts'
import { act, tick } from '../src/rules.ts'
import { restoreState } from '../src/state.ts'

test('each exact XP threshold lights the next lamp and opens only its eligible stalls', () => {
  data.levels.forEach(({xp},index)=>{
    for(const score of [xp, ...(xp?[xp-1]:[])]) {
      const s=restoreState({...fresh(),xp:score},data)
      const level=score===xp ? index+1:index
      assert.equal(s.marketLevel,level)
      assert.equal(data.levels.find(row=>row.level===level)?.lamps,level)
      for(const stall of Object.values(data.stalls))assert.equal(!!s.stalls[stall.id],level>=stall.minLevel)
    }
  })
})
test('a single large edited payout reports every crossed street level, chain and stall once', () => {
  const s=fresh()
  const content={...data,orders:{...data.orders,west01:{...data.orders.west01,xp:80}}}
  act(s,content,{type:'generate'})
  const paid=act(s,content,{type:'deliver',ticket:1})
  assert.deepEqual(paid.levelsGained,[2,3,4,5])
  assert.deepEqual(paid.unlockedChains,['B','C'])
  assert.deepEqual(paid.unlockedStalls,['middle','east'])
  assert.equal(s.marketLevel,5)
  assert.equal(s.gold,48)
  assert.equal(act(s,content,{type:'deliver',ticket:1}).ok,false)
})
test('a 120 XP v1 save keeps display, inventory, receipt and current serial; new counters receive fresh serials', () => {
  const base=fresh()
  base.board[8]='A5'
  base.stalls.west.item='A3'
  const legacy={...base,version:1,xp:120,gold:133,deliveredOrders:3,order:{id:'west02',ticket:4,customer:'boatman'},
    receipt:{orderId:'west01',ticket:1,customer:'boatman',gold:48,xp:8,needs:[{item:'A1',qty:1},{item:'A2',qty:1}]},openingReceiptValue:48}
  delete legacy.ordersByStall
  delete legacy.nextTicket
  delete legacy.activeChain
  const s=restoreState(legacy,data)
  assert.equal(s.version,6)
  assert.equal(s.marketLevel,6)
  assert.equal(s.stalls.west.item,'A3')
  assert.equal(s.board[8],'A5')
  assert.equal(s.gold,133)
  assert.equal(s.receipt.ticket,1)
  assert.deepEqual(s.order,legacy.order)
  assert.equal(s.ordersByStall.west.ticket,4)
  assert.equal(Object.keys(s.ordersByStall).length,1)
  assert.equal(s.guests.length,1)
  tick(s,data,60000)
  assert.equal(new Set(Object.values(s.ordersByStall).map(t=>t.ticket)).size,3)
  assert.ok(s.ordersByStall.middle.ticket>4 && s.ordersByStall.east.ticket>4)
  assert.deepEqual(restoreState(JSON.parse(JSON.stringify(s)),data),s)
})
test('512 separately generated base ingredients yield one tier-ten dish in each of the three chains', () => {
  for(const {id:chain,generator} of Object.values(data.chains)) {
    const gen=data.generators[generator]
    const top=Object.values(data.items).filter(it=>it.chain===chain).sort((a,b)=>b.tier-a.tier)[0]
    const portions=2**(top.tier-data.items[gen.item].tier)
    const s=restoreState({...fresh(),xp:data.levels.at(-1)!.xp},data)
    s.board.fill(null)
    assert.equal(act(s,data,{type:'selectChain',chain}).ok,true)
    for(let i=0;i<portions;i++) {
      if(!s.energy) tick(s,data,s.clockMs+data.economy.recoveryMs)
      const made=act(s,data,{type:'generate'})
      assert.equal(made.item,gen.item)
      const at=made.to
      while(true) {
        const other=s.board.findIndex((id,index)=>index!==at && id===s.board[at])
        if(other<0) break
        assert.ok(act(s,data,{type:'drop',from:other,to:at}).ok)
      }
    }
    assert.deepEqual(s.board.filter(Boolean),[top.id])
    assert.equal(s.prepEnergySpent,portions*gen.cost)
    assert.equal(s.highestMergedTier,top.tier)
  }
  const s=fresh()
  assert.equal(act(s,data,{type:'selectChain',chain:'B'}).reason,'err_locked')
  assert.equal(s.activeChain,'A')
})
