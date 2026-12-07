import test from 'node:test'
import assert from 'node:assert/strict'
import { data } from './market-fixture.ts'
import { inCalendarZone } from './calendar-zone-fixture.ts'
import { createState,report,restoreState,snapshotForSave } from '../src/state.ts'
import { act,localDay,tick } from '../src/rules.ts'

test('seven visits stamp consecutive pages through absences; all 276 coins and 30 gifted energy arrive',()=>{
  const date=(day:number)=>new Date(2024,4,day,12).getTime()
  let s=createState(data,date(1))
  s.energy=data.economy.energyCap
  const dates=[1,2,4,7,8,9,12]
  const rewards=data.checkInRewards.map(row=>[row.gold,row.energy])
  for(const [i,d] of dates.entries()) {
    const now=date(d)
    s=restoreState(snapshotForSave(s,data),data,now)
    const claim={type:'signDay' as const,day:s.day,page:i+1}
    assert.equal(act(s,data,{...claim,page:i+2},now).ok,false)
    const result=act(s,data,claim,now)
    assert.deepEqual([result.gold,result.energy],rewards[i])
    assert.equal(s.signedDays,i+1)
    assert.equal(s.lastSignedDay,localDay(now))
    const saved=structuredClone(s)
    s=restoreState(snapshotForSave(s,data),data,now)
    assert.equal(act(s,data,claim,now).ok,false)
    assert.equal(act(s,data,{...claim,page:i+2},now).ok,false)
    assert.deepEqual(s,saved)
  }
  assert.equal(s.gold,276)
  assert.equal(s.energy,90)
  assert.equal(s.taskRewardGold,0)
  assert.equal(report(s).signedDays,7)
  const later=date(28)
  assert.equal(act(s,data,{type:'signDay',day:localDay(later),page:8},later).ok,false)
  assert.equal(s.signedDays,7)
  assert.equal(s.gold,276)
})

test('a stale calendar click at midnight and a rollback before an unsigned page cannot award a stamp',()=>{
  const midnight=new Date(2024,0,7,0).getTime()
  let s=createState(data,midnight-1000)
  const oldDay=s.day
  assert.equal(act(s,data,{type:'signDay',day:oldDay,page:1},midnight).ok,false)
  assert.equal(s.day,oldDay+1)
  const unsignedDay=s.day
  s=restoreState(snapshotForSave(s,data),data,midnight-86400000)
  assert.equal(s.day,unsignedDay)
  assert.equal(act(s,data,{type:'signDay',day:unsignedDay,page:1},midnight-1000).ok,false)
  assert.equal(act(s,data,{type:'signDay',day:oldDay,page:1},midnight-1000).ok,false)
  assert.equal(s.signedDays,0)
  assert.ok(act(s,data,{type:'signDay',day:unsignedDay,page:1},midnight).ok)
  assert.equal(act(s,data,{type:'signDay',day:oldDay,page:2},midnight-1000).ok,false)
  assert.equal(s.signedDays,1)
})

test('gift energy crossing 60 discards the former countdown and restarts recovery below the cap',()=>{
  const now=new Date(2024,5,1,12).getTime()
  const s=createState(data,now)
  s.energy=59
  tick(s,data,now+119000)
  assert.equal(s.energyRemainderMs,119000)
  assert.ok(act(s,data,{type:'signDay',day:s.day,page:1}).ok)
  assert.equal(s.energy,63)
  assert.equal(s.energyRemainderMs,0)
  tick(s,data,now+239000)
  assert.equal(s.energy,63)
  for(let n=0;n<4;n++) act(s,data,{type:'generate'})
  assert.equal(s.energy,59)
  tick(s,data,now+358999)
  assert.equal(s.energy,59)
  tick(s,data,now+359000)
  assert.equal(s.energy,60)
})

test('day serials advance once on 23-hour and 25-hour dates, including both repeated local hours',()=>{
  inCalendarZone('America/New_York',()=>{
    const start=+new Date(2024,2,10),after=+new Date(2024,2,11)
    const fall=+new Date(2024,10,3),afterFall=+new Date(2024,10,4)
    assert.equal(after-start,23*3600000)
    assert.equal(afterFall-fall,25*3600000)
    assert.equal(localDay(after)-localDay(start),1)
    assert.equal(localDay(afterFall)-localDay(fall),1)
    const s=createState(data,fall+90*60000)
    assert.ok(act(s,data,{type:'signDay',day:s.day,page:1}).ok)
    assert.equal(act(s,data,{type:'signDay',day:s.day,page:2},fall+150*60000).ok,false)
    assert.equal(act(s,data,{type:'signDay',day:s.day+1,page:2},afterFall).ok,true)
  })
})
