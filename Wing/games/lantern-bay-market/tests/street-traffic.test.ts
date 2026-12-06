import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh,data } from './market-fixture.ts'
import { act,tick,canDeliver } from '../src/rules.ts'
import { restoreState,report } from '../src/state.ts'

test('the second resident enters at 3000 ms, walks at 36/s and settles behind the first head',()=>{
  const s=restoreState({...fresh(),xp:8},data)
  assert.equal(report(s).waitingGuests,1)
  tick(s,data,2999)
  assert.equal(s.guests.length,1)
  tick(s,data,3000)
  const next=s.guests.find(g=>g.id==='bookbinder')!
  assert.equal(next.phase,'approaching')
  assert.deepEqual([next.x,next.y],[-16,106])
  tick(s,data,4000)
  assert.ok(Math.abs(Math.hypot(next.x+16,next.y-106)-36)<1e-8)
  assert.equal(report(s).waitingGuests,1)
  tick(s,data,18000)
  assert.equal(next.phase,'waiting')
  assert.equal(next.queueIndex,1)
  assert.deepEqual([next.x,next.y],[121,102])
  assert.equal(report(s).waitingGuests,2)
  assert.equal(s.ordersByStall.west.ticket,1)
  act(s,data,{type:'generate'})
  act(s,data,{type:'deliver',ticket:1})
  assert.equal(s.guests.find(g=>g.id==='boatman')!.phase,'leaving')
  assert.equal(next.phase,'approaching')
  assert.equal(s.ordersByStall.west,undefined)
  assert.equal(canDeliver(s,data,1),false)
  tick(s,data,18001)
  assert.equal(s.ordersByStall.west,undefined)
  tick(s,data,19000)
  assert.equal(s.ordersByStall.west.customer,'bookbinder')
  assert.deepEqual([next.x,next.y],[88,94])
  assert.equal(s.heardResidentIds.filter(id=>id==='bookbinder').length,1)
})

test('spawns respect unlocks, unique residents, venue caps, and reserve a place even while approaching',()=>{
  const s=restoreState({...fresh(77),xp:120},data)
  for(let ms=0;ms<=90000;ms+=377){
    tick(s,data,ms)
    assert.ok(s.guests.length<=6)
    assert.equal(new Set(s.guests.map(g=>g.id)).size,s.guests.length)
    for(const stall of Object.keys(s.stalls)) {
      const guests=s.guests.filter(g=>g.stall===stall && g.phase!=='leaving')
      assert.ok(guests.length<=3)
      assert.equal(new Set(guests.map(g=>g.queueIndex)).size,guests.length)
      if(s.ordersByStall[stall]) assert.ok(guests.some(g=>g.phase==='waiting' && !g.queueIndex && g.id===s.ordersByStall[stall].customer))
    }
  }
  assert.equal(report(s).waitingGuests,6)
  assert.equal(Object.keys(s.ordersByStall).length,3)
})
test('large and fine-grained ticks result in identical paths, heads, random streams and balances',()=>{
  const a=restoreState({...fresh(499),xp:120},data)
  const b=structuredClone(a)
  for(let at=173;at<25799;at+=173) tick(a,data,at)
  tick(a,data,25799)
  tick(b,data,25799)
  assert.deepEqual(a,b)
  const copy=structuredClone(a)
  tick(a,data,30000,false)
  assert.deepEqual(a.guests,copy.guests)
  assert.equal(a.streetMs,copy.streetMs)
  const resumed=restoreState(JSON.parse(JSON.stringify(copy)),data,12000000)
  assert.deepEqual(resumed.guests,copy.guests)
  assert.equal(resumed.streetMs,copy.streetMs)
  assert.deepEqual(resumed.ordersByStall,copy.ordersByStall)
})

test('resumed queues keep their tickets and leave a full silhouette between waiting guests',()=>{
  const s=restoreState({...fresh(),xp:8},data)
  tick(s,data,18000)
  const head=s.guests.find(g=>g.queueIndex===0)!
  const follower=s.guests.find(g=>g.queueIndex===1)!
  follower.x=head.x-15
  follower.y=head.y+6
  const resumed=restoreState(s,data)
  const guest=resumed.guests.find(g=>g.visit===follower.visit)!
  assert.deepEqual(resumed.ordersByStall,s.ordersByStall)
  assert.ok(guest.x-head.x>=29 && guest.y>head.y)
  for(const counter of data.street.stalls){
    const places=data.street.queue.map(([x,y])=>[counter.x+x,counter.y+y])
    for(const [i,[x,y]] of places.entries()){
      assert.ok(x-14.5>=0 && x+14.5<=data.street.width && y<=data.street.height)
      if(i)assert.ok(x-places[i-1][0]>=29 && y>places[i-1][1])
    }
  }
})

test('a departing boatman carries his parcel towards the opposite exit; reloading never revives his spent serial',()=>{
  const s=fresh()
  const visit=s.guests[0].visit
  act(s,data,{type:'generate'})
  act(s,data,{type:'deliver',ticket:1})
  assert.equal(s.guests[0].entry,'east')
  assert.deepEqual(s.guests[0].path.at(-1),[-16,106])
  tick(s,data,1150)
  const restored=restoreState(JSON.parse(JSON.stringify(s)),data,800000)
  assert.equal(restored.guests.find(g=>g.visit===visit)?.phase,'leaving')
  assert.deepEqual(restored.ordersByStall,{})
  assert.equal(act(restored,data,{type:'deliver',ticket:1}).reason,'err_ticket')
  tick(restored,data,806000)
  assert.ok(!restored.guests.some(g=>g.visit===visit))
})

test('a single open lane reserves at most three chairs even on a street with six unlocked guests',()=>{
  const content={...data,levels:data.levels.map(row=>({...row,stalls:['west']}))}
  const s=restoreState({...fresh(19),xp:120},content)
  tick(s,content,24*3600000)
  assert.equal(s.guests.length,3)
  assert.deepEqual(s.guests.map(g=>g.queueIndex).sort(),[0,1,2])
  assert.equal(Object.keys(s.ordersByStall).length,1)
  assert.equal(s.guests.filter(g=>g.phase==='waiting').length,3)
})

test('the resident prefers a favourite stall among the shortest queues, with western order breaking other ties',()=>{
  const s=restoreState({...fresh(179),xp:120},data)
  for(let i=1;i<=5;i++){
    const previous=s.guests.map(g=>({...g}))
    tick(s,data,3000*i)
    const newcomer=s.guests.find(g=>!previous.some(old=>old.visit===g.visit))!
    assert.ok(newcomer)
    const counts=data.street.stalls.map(stall=>previous.filter(g=>g.stall===stall.id).length)
    const choices=data.street.stalls.filter((_,j)=>counts[j]===Math.min(...counts))
    const preferred=choices.find(stall=>stall.id===data.residents[newcomer.id].preferredStall)
    assert.equal(newcomer.stall,(preferred??choices[0]).id)
  }
})

test('old v3 live heads become stationary physical customers with unchanged serials, spent money and no load-time arrivals',()=>{
  const old={...fresh(),version:3,xp:80,gold:22,marketLevel:5,renovationGoldSpent:48,stalls:{
    west:{item:'A4',grade:2},middle:{item:'B3',grade:1},east:{item:'C3',grade:1}
  },order:{id:'east01',ticket:15,customer:'courier'},ordersByStall:{
    west:{id:'west03',ticket:12,customer:'boatman'},middle:{id:'middle01',ticket:14,customer:'bookbinder'},east:{id:'east01',ticket:15,customer:'courier'}
  },nextTicket:16}
  const s=restoreState(old,data,3000000)
  assert.equal(s.version,6)
  assert.deepEqual(s.ordersByStall,old.ordersByStall)
  assert.equal(s.guests.length,3)
  assert.equal(report(s).waitingGuests,3)
  assert.equal(s.renovationGoldSpent,48)
  assert.deepEqual(s.order,old.order)
  assert.equal(s.streetMs,0)
})
