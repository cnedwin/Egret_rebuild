import test from 'node:test'
import assert from 'node:assert/strict'
import { data,fresh } from './market-fixture.ts'
import { act } from '../src/rules.ts'
import { feastProgress } from '../src/rules/feast.ts'
import { report,restoreState,snapshotForSave } from '../src/state.ts'

function prepared() {
  const s=restoreState({...fresh(),xp:240},data)
  s.stalls={west:{item:'A10',grade:2},middle:{item:'B3',grade:2},east:{item:'C3',grade:2}}
  s.installedDecorIds=['shell','fishflag','window']
  return s
}

test('each required stall, specific decoration, street level and a displayed tenth-tier dish is necessary',()=>{
  for(const stall of data.goals.feast.stallIds) {
    const s=prepared()
    s.stalls[stall].grade=1
    assert.equal(feastProgress(s,data).ready,false)
    s.stalls[stall].grade=3
    s.stalls[stall].item=null
    assert.equal(feastProgress(s,data).ready,false)
  }
  for(const id of data.goals.feast.decorIds) {
    const s=prepared()
    s.installedDecorIds=s.installedDecorIds.map(d=>d===id?'extra-decoration':d)
    assert.equal(feastProgress(s,data).installedDecor,2)
    assert.equal(feastProgress(s,data).ready,false)
  }
  const s=prepared()
  s.marketLevel=7
  assert.equal(feastProgress(s,data).ready,false)
  s.marketLevel=8
  s.board[0]='A10'
  s.highestMergedTier=10
  s.stalls.west.item='A9'
  assert.equal(feastProgress(s,data).highestTier,9)
  assert.equal(feastProgress(s,data).ready,false)
  assert.equal(act(s,data,{type:'stock',stall:'west',from:0,expected:'A10'}).feastOpened,true)
  assert.equal(s.feast?.signature,'A10')
})

test('final decoration seals all three quoted prices exactly once; trading and dates continue afterwards',()=>{
  const s=prepared()
  s.installedDecorIds.pop()
  assert.equal(act(s,data,{type:'installDecor',id:'shell'}).ok,false)
  assert.equal(s.outcome,'playing')
  assert.equal(act(s,data,{type:'installDecor',id:'window'},60000).feastOpened,true)
  assert.equal(report(s).outcome,'won')
  const first=structuredClone(s.feast!)
  assert.deepEqual(first,{clockMs:60000,day:s.day,marketLevel:8,signature:'A10',totalRate:184,
    stalls:[{stall:'west',item:'A10',grade:2,rate:160},{stall:'middle',item:'B3',grade:2,rate:12},
      {stall:'east',item:'C3',grade:2,rate:12}],decorations:['shell','fishflag','window']})
  assert.equal(s.signedDays,0)
  assert.equal(act(s,data,{type:'unstock',stall:'west'}).ok,true)
  assert.equal(act(s,data,{type:'signDay',day:s.day,page:1}).ok,true)
  const board=s.board.indexOf('A10')
  assert.equal(act(s,data,{type:'stock',from:board}).feastOpened,undefined)
  const newPrices={...data,rates:data.rates.map(row=>({...row,perMinute:row.perMinute+9}))}
  const resumed=restoreState(snapshotForSave(s,data),newPrices,24*3600000)
  assert.deepEqual(resumed.feast,first)
  assert.equal(resumed.outcome,'won')
  assert.equal(resumed.signedDays,1)
})

test('a final renovation or street-level promotion can also open the feast',()=>{
  const s=prepared()
  s.stalls.east.grade=1
  s.gold=data.stalls.east.renovationPrices[0]
  assert.equal(act(s,data,{type:'renovate',stall:'east',fromGrade:1,toGrade:2}).feastOpened,true)
  const beforeLevel=prepared()
  const order=data.orders[beforeLevel.order.id]
  beforeLevel.xp=240-order.xp
  beforeLevel.marketLevel=7
  let i=0
  for(const need of order.needs) for(let n=0;n<need.qty;n++) beforeLevel.board[i++]=need.item
  assert.equal(act(beforeLevel,data,{type:'deliver',ticket:beforeLevel.order.ticket}).feastOpened,true)
  assert.equal(beforeLevel.feast?.marketLevel,8)
})

test('eligible sixth-version saves acquire one photograph on first resume; invalid wins cannot skip requirements',()=>{
  const {feast,...legacy}=prepared()
  const resumed=restoreState(legacy,data,120000)
  assert.equal(resumed.outcome,'won')
  assert.equal(resumed.feast?.clockMs,120000)
  const after=restoreState(snapshotForSave(resumed,data),data,360000)
  assert.deepEqual(after.feast,resumed.feast)
  const forged=restoreState({...fresh(),outcome:'won',feast:{stalls:[{}]}},data)
  assert.equal(forged.feast,null)
  assert.equal(forged.outcome,'playing')
  const page=resumed.feast!
  for(const incomplete of [
    {...page,decorations:['window']}, {...page,marketLevel:7}, {...page,signature:'B3'},
    {...page,stalls:page.stalls.map(row=>({...row,grade:1}))},
    {...page,stalls:[page.stalls[0],page.stalls[1],page.stalls[1]]},
  ]) assert.equal(restoreState({...fresh(),outcome:'won',feast:incomplete},data).outcome,'playing')
})
