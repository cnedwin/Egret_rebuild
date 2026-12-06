import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh,data } from './market-fixture.ts'
import * as rules from '../src/rules.ts'
import { report,restoreState } from '../src/state.ts'

const firstShelf={type:'renovate',stall:'west',fromGrade:1,toGrade:2} as const
const tower={type:'renovate',stall:'west',fromGrade:2,toGrade:3} as const

test('a grade-three counter quotes 42 coins per minute for a board lotus bun while its twin cakes still earn 18',()=>{
  const s=fresh()
  s.stalls.west={grade:3,item:'A3'}
  s.board[0]='A5'
  const quote=rules.stallRate(s,data,'west',s.stalls.west.grade,s.board[0])
  assert.equal(quote,42)
  assert.equal(rules.stallRate(s,data,'west'),18)
  assert.ok(rules.act(s,data,{type:'stock',from:0,stall:'west',expected:'A5',expectedSample:'A3'}).ok)
  assert.equal(s.board[0],'A3')
  assert.equal(rules.stallRate(s,data,'west'),quote)
})

test('first ticket can buy the western awning, retain its sample and reject a replay',()=>{
  const s=fresh()
  rules.act(s,data,{type:'drop',from:30,to:31})
  rules.act(s,data,{type:'stock',from:31})
  rules.act(s,data,{type:'generate'})
  rules.act(s,data,{type:'deliver',ticket:s.order.ticket})
  assert.equal(typeof rules.renovationOffer,'function','each stall needs a real renovation offer')
  const quote=rules.renovationOffer(s,data,'west')
  assert.equal(quote.fromGrade,1)
  assert.equal(quote.toGrade,2)
  assert.equal(quote.price,48)
  assert.equal(quote.requiredLevel,2)
  assert.equal(quote.currentSlot,'stall-a1')
  assert.equal(quote.nextSlot,'stall-a2')
  assert.equal(quote.currentRate,6)
  assert.equal(quote.nextRate,12)
  assert.equal(quote.eligible,true)
  const before=[...s.board]
  assert.equal(rules.act(s,data,firstShelf).ok,true)
  assert.equal(rules.act(s,data,firstShelf).reason,'err_stale')
  assert.deepEqual(s.board,before)
  assert.deepEqual(s.stalls.west,{grade:2,item:'A3'})
  assert.equal(s.gold,0)
  assert.equal(report(s).renovationGoldSpent,48)
})

test('closed, level-gated, unaffordable and skipped grades cost nothing',()=>{
  const s=fresh()
  s.gold=1000
  assert.equal(rules.act(s,data,{...firstShelf,stall:'middle'}).reason,'err_locked')
  assert.equal(rules.act(s,data,firstShelf).reason,'err_level')
  assert.deepEqual(s.stalls.west,{grade:1,item:null})
  const opened=restoreState({...s,xp:8,gold:47},data)
  assert.equal(rules.act(opened,data,firstShelf).reason,'err_gold')
  opened.gold=1000
  assert.equal(rules.act(opened,data,{...firstShelf,toGrade:3}).reason,'err_stale')
  assert.equal(opened.gold,1000)
  assert.equal(opened.renovationGoldSpent,0)
  assert.equal(rules.act(opened,data,firstShelf).ok,true)
  assert.equal(rules.act(opened,data,tower).reason,'err_level')
  assert.equal(opened.gold,952)
})

test('six renovations cost 118048 and the first overnight bill cannot fund the remaining street',()=>{
  const total=Object.values(data.stalls).flatMap(stall=>stall.renovationPrices).reduce((a,b)=>a+b,0)
  const s=restoreState({...fresh(),xp:80,gold:total},data)
  const bill=12*data.economy.offlineCapMs/data.economy.salesDenominator
  assert.equal(bill,5760)
  const facades=new Set<string>()
  for(const {id:stall,renovationPrices} of Object.values(data.stalls)) {
    for(const [index,price] of renovationPrices.entries()) {
      const grade=data.grades[index].grade
      const offer=rules.renovationOffer(s,data,stall)
      assert.equal(offer.price,price)
      if(price>48)assert.ok(price>bill)
      if(price>7000)assert.ok(price>bill*2)
      facades.add(offer.currentSlot)
      assert.equal(rules.act(s,data,{type:'renovate',stall,fromGrade:grade,toGrade:grade+1}).price,price)
    }
    const max=rules.renovationOffer(s,data,stall)
    facades.add(max.currentSlot)
    assert.equal(max.toGrade,null)
    assert.equal(max.eligible,false)
    assert.equal(rules.act(s,data,{type:'renovate',stall,fromGrade:3,toGrade:4}).reason,'err_max_grade')
  }
  assert.equal(facades.size,9)
  assert.equal(s.gold,0)
  assert.equal(s.renovationGoldSpent,total)
  assert.deepEqual(restoreState(JSON.parse(JSON.stringify(s)),data),s)
})

test('a 5 second old tariff plus 2.5 seconds at the new tariff issues exactly one coin',()=>{
  const s=restoreState({...fresh(),xp:8,gold:48},data)
  s.stalls.west.item='A3'
  rules.act(s,data,firstShelf,5000)
  assert.equal(s.gold,0)
  assert.equal(s.salesRemainder,30000)
  assert.equal(rules.tick(s,data,7499),0)
  assert.equal(rules.tick(s,data,7500),1)
  assert.equal(s.salesRemainder,0)
  assert.equal(s.onlineSalesGold,1)
})

test('every chain has all eight base rates at all three grades; empty stalls contribute zero',()=>{
  const s=restoreState({...fresh(),xp:80},data)
  for(const {grade,multiplier} of data.grades) for(const {tier,perMinute} of data.rates) {
    for(const {id,chain} of Object.values(data.stalls)) {
      const dish=Object.values(data.items).find(it=>it.chain===chain && it.tier===tier)!
      s.stalls[id]={grade,item:dish.id}
      assert.equal(rules.stallRate(s,data,id),perMinute*multiplier)
    }
    assert.equal(rules.rate(s,data),Object.keys(data.stalls).length*perMinute*multiplier)
  }
  s.stalls.east.item=null
  assert.equal(rules.stallRate(s,data,'east'),0)
  assert.equal(rules.rate(s,data),480)
  s.stalls.west={grade:2,item:'A10'};s.stalls.middle={grade:2,item:'B3'};s.stalls.east={grade:2,item:'C3'}
  assert.equal(rules.rate(s,data),184)
})

test('pre-renovation v2 save preserves all live counters, receipt, focus, pending change and generator selection',()=>{
  const original=fresh()
  rules.act(original,data,{type:'generate'})
  rules.act(original,data,{type:'deliver',ticket:original.order.ticket})
  const s=restoreState({...original,xp:80,gold:116},data)
  rules.tick(s,data,60000)
  s.stalls.west.item='A4'
  s.stalls.middle.item='B3'
  s.stalls.east.item='C5'
  rules.act(s,data,{type:'selectChain',chain:'C'})
  rules.act(s,data,{type:'selectOrder',stall:'middle'})
  rules.tick(s,data,60230)
  const previous={...s,version:2} as Record<string,unknown>
  delete previous.renovationGoldSpent
  const actual=restoreState(previous,data)
  assert.equal(actual.version,6)
  assert.equal(actual.receipt?.gold,48)
  for(const key of ['board','stalls','receipt','ordersByStall','order','activeChain','salesRemainder','gold','orderRng','nextTicket'] as const)
    assert.deepEqual(actual[key],s[key])
  assert.equal(actual.renovationGoldSpent,0)
})

test('full-board swap keeps both samples and rejects a stale counter revision on take-down or replacement',()=>{
  const s=restoreState({...fresh(),xp:80},data)
  s.board.fill('A1')
  s.board[62]='B5'
  s.stalls.middle.item='B3'
  const moved=rules.act(s,data,{type:'stock',from:62,expected:'B5',expectedSample:'B3',stall:'middle'})
  assert.equal(moved.ok,true)
  assert.equal(s.board[62],'B3')
  assert.equal(s.stalls.middle.item,'B5')
  const stale=rules.act(s,data,{type:'stock',from:62,expected:'B3',expectedSample:'B3',stall:'middle'})
  assert.equal(stale.reason,'err_stale')
  s.board[0]=null
  assert.equal(rules.act(s,data,{type:'unstock',stall:'middle',expectedSample:'B3'}).reason,'err_stale')
  assert.equal(s.board[0],null)
  assert.equal(rules.act(s,data,{type:'unstock',stall:'middle',expectedSample:'B5'}).item,'B5')
})
