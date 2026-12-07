import test from 'node:test'
import assert from 'node:assert/strict'
import { data } from './market-fixture.ts'
import { inCalendarZone } from './calendar-zone-fixture.ts'
import { act,tick,localDay,tasksForDay } from '../src/rules.ts'
import { createState,report,restoreState,snapshotForSave } from '../src/state.ts'

// January 1, 2024 has civil-day serial 19723 (B). Local constructors keep these
// fixtures at the same position on the calendar in every test runner's time zone.
const a=new Date(2023,11,31,12).getTime()
const b=new Date(2024,0,1,0).getTime()
const c=new Date(2024,0,2,0).getTime()

test('three rows per civil day rotate A/B/C with the specified requirements and rewards',()=>{
  const rows=(time:number)=>tasksForDay(data,localDay(time))
  for(const [group,time] of [a,b,c].entries())
    assert.deepEqual(rows(time),data.dailyTasks.filter(task=>task.group===group))
  assert.deepEqual(rows(new Date(2024,0,3,23,59).getTime()),rows(a))
})

for(const [zone,expectedDay,firstTarget] of [
  ['America/Los_Angeles',19722,6],
  ['Asia/Kuala_Lumpur',19723,10],
] as const) {
  test('at the same instant the open task page follows local midnight in '+zone,()=>{
    inCalendarZone(zone,()=>{
      const instant=Date.UTC(2024,0,1,0,30)
      const s=createState(data,instant)
      assert.equal(s.day,expectedDay,zone)
      assert.equal(tasksForDay(data,s.day)[0].target,firstTarget,zone)
      const midnight=new Date(instant)
      midnight.setDate(midnight.getDate()+1)
      midnight.setHours(0,0,0,0)
      tick(s,data,+midnight-1,false)
      assert.equal(s.day,expectedDay,zone)
      tick(s,data,+midnight,false)
      assert.equal(s.day,expectedDay+1,zone)
    })
  })
}

test('A rewards successful transactions, once per row, and resets only daily progress at midnight',()=>{
  let s=createState(data,a)
  const [prep,merge,delivery]=tasksForDay(data,s.day)
  const claim=(id:string)=>act(s,data,{type:'claimTask',id,day:s.day})
  assert.equal(claim(prep.id).ok,false)
  assert.equal(act(s,data,{type:'generate',chain:'missing'}).ok,false)
  assert.equal(act(s,data,{type:'drop',from:30,to:30}).ok,false)
  assert.equal(act(s,data,{type:'deliver',ticket:s.order.ticket}).ok,false)
  assert.deepEqual(Object.values(s.taskProgress),[0,0,0])
  for(let i=0;i<6;i++) assert.ok(act(s,data,{type:'generate'}).ok)
  assert.ok(act(s,data,{type:'drop',from:30,to:31}).ok)
  assert.ok(act(s,data,{type:'deliver',ticket:s.order.ticket}).ok)
  for(let i=0;i<2;i++) {
    const from=s.board.indexOf('A1'),to=s.board.indexOf('A1',from+1)
    assert.equal(act(s,data,{type:'drop',from,to}).kind,'merge')
  }
  const wallet=s.gold
  assert.equal(claim(merge.id).gold,16)
  assert.equal(claim(prep.id).gold,12)
  s=restoreState(snapshotForSave(s,data),data,a)
  assert.deepEqual(s.claimedTasks,[merge.id,prep.id])
  assert.equal(claim(prep.id).ok,false)
  assert.equal(claim(delivery.id).gold,24)
  assert.equal(report(s).taskRewardGold,52)
  assert.equal(s.gold-wallet,52)
  const oldDay=s.day
  assert.equal(act(s,data,{type:'claimTask',id:delivery.id,day:oldDay},b).ok,false)
  assert.equal(s.day,oldDay+1)
  assert.deepEqual(s.claimedTasks,[])
  assert.deepEqual(Object.values(s.taskProgress),[0,0,0])
  assert.equal(s.taskRewardGold,52)
  act(s,data,{type:'generate'},b)
  assert.equal(s.taskProgress[tasksForDay(data,s.day)[0].id],1)
})

test('only today’s foreground coins count, with exact fractional carry across local midnight',()=>{
  const s=createState(data,b-113000)
  s.stalls.west.item='A3'
  const split=structuredClone(s)
  tick(split,data,b,false)
  assert.deepEqual(Object.values(split.taskProgress),[0,0,0])
  tick(split,data,b+11000,false)
  tick(s,data,b+11000,false)
  assert.deepEqual(s,split)
  const sales=tasksForDay(data,s.day).find(t=>t.event==='sales')!
  assert.equal(s.onlineSalesGold,12)
  assert.equal(s.taskProgress[sales.id],1)
  tick(s,data,b+120000,false)
  assert.equal(s.taskProgress[sales.id],12)
  const payout=act(s,data,{type:'claimTask',id:sales.id,day:s.day})
  assert.deepEqual([payout.gold,payout.energy],[24,2])
  assert.equal(act(s,data,{type:'claimTask',id:sales.id,day:s.day}).ok,false)
})

test('closed dates and bill claims never generate task credit, including nine-hour capped returns',()=>{
  const departed=createState(data,b-8*3600000)
  departed.stalls.west.item='A3'
  const s=restoreState(snapshotForSave(departed,data),data,b+3600000)
  const sales=tasksForDay(data,s.day).find(t=>t.event==='sales')!
  assert.equal(s.taskProgress[sales.id],0)
  assert.equal(act(s,data,{type:'claimOffline',billId:s.pendingBills[0].id,multiplier:2}).gold,5760)
  assert.equal(s.taskProgress[sales.id],0)
  assert.equal(s.taskRewardGold,0)
  tick(s,data,b+3600000+10000,false)
  assert.equal(s.taskProgress[sales.id],1)
})

test('a long foreground interval counts only the final civil date regardless of elapsed days',()=>{
  const finalMidnight=new Date(2049,0,1,0)
  while(localDay(+finalMidnight)%3!==1) finalMidnight.setDate(finalMidnight.getDate()+1)
  const s=createState(data,b),since=b
  s.stalls.west.item='A3'
  const end=+finalMidnight+21000
  tick(s,data,end,false)
  assert.equal(s.onlineSalesGold,Math.floor((end-since)/10000))
  assert.equal(s.day,localDay(end))
  const fullAtMidnight=Math.floor((+finalMidnight-since)/10000)
  assert.equal(s.taskProgress[tasksForDay(data,s.day).find(t=>t.event==='sales')!.id],s.onlineSalesGold-fullAtMidnight)
})

test('v5 keeps all business, bill, clock and queue state and starts calendar progress at zero',()=>{
  let s=createState(data,a)
  act(s,data,{type:'drop',from:30,to:31})
  act(s,data,{type:'stock',from:31})
  act(s,data,{type:'generate'})
  act(s,data,{type:'deliver',ticket:s.order.ticket})
  s=restoreState(snapshotForSave(s,data),data,a+60000)
  tick(s,data,a+62500)
  const old={...snapshotForSave(s,data),version:5} as Record<string,unknown>
  for(const key of ['day','signedDays','lastSignedDay','taskProgress','claimedTasks','taskRewardGold']) delete old[key]
  const migrated=restoreState(old,data,s.clockMs)
  assert.deepEqual(migrated,{...s,day:localDay(s.clockMs),taskProgress:Object.fromEntries(tasksForDay(data,s.day).map(t=>[t.id,0])),
    claimedTasks:[],taskRewardGold:0,signedDays:0,lastSignedDay:null})
})
