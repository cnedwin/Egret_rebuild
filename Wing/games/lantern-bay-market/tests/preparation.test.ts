import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, data } from './market-fixture.ts'
import { act, tick } from '../src/rules.ts'
import { restoreState,snapshotForSave } from '../src/state.ts'
import { nextEnergySeconds } from '../src/rules/clock.ts'

test('an empty generator counts the remaining recovery seconds and works on the exact next point',()=>{
  const s=fresh()
  s.energy=0
  assert.equal(nextEnergySeconds(s,data),120)
  tick(s,data,118001)
  assert.equal(nextEnergySeconds(s,data),2)
  tick(s,data,119999)
  assert.equal(nextEnergySeconds(s,data),1)
  assert.equal(act(s,data,{type:'generate'}).reason,'err_energy')
  assert.ok(act(s,data,{type:'generate'},120000).ok)
  assert.equal(nextEnergySeconds(s,data),120)
})

test('preparing prefers a free selected square and charges only on success', () => {
  const s = fresh()
  assert.equal(act(s, data, { type: 'generate', at: 62 }).to, 62)
  assert.equal(s.board[62], 'A1')
  assert.equal(s.energy, 39)
  assert.equal(s.prepEnergySpent, 1)
  s.board.fill('A1')
  assert.equal(act(s, data, { type: 'generate' }).reason, 'err_full')
  assert.equal(s.energy, 39)
  s.board[62] = null
  assert.equal(act(s, data, { type: 'generate', chain: 'B' }).reason,'err_locked')
  s.energy = 0
  assert.equal(act(s, data, { type: 'generate' }).reason, 'err_energy')
  assert.equal(s.board[62], null)
})

test('away recovery uses the entire absence, including time beyond the sales limit',()=>{
  // A slower recovery table makes the difference between eight hours and nine observable.
  const content={...data,economy:{...data.economy,recoveryMs:3600000}}
  const s=fresh()
  s.energy=0
  s.stalls.west.item='A3'
  const resumed=restoreState(snapshotForSave(s,content),content,9*3600000)
  assert.equal(resumed.energy,9)
  assert.equal(resumed.pendingBills[0].creditedMs,8*3600000)
  assert.equal(resumed.pendingBills[0].amount,2880)
})

test('away recovery carries partial minutes, preserves bonus energy and restarts only below 60',()=>{
  let s=fresh()
  s.energy=58
  tick(s,data,10000)
  s=restoreState(snapshotForSave(s,data),data,119999)
  assert.equal(s.energy,58)
  assert.equal(s.energyRemainderMs,119999)
  tick(s,data,120000)
  assert.equal(s.energy,59)
  s=restoreState(snapshotForSave(s,data),data,300000)
  assert.equal(s.energy,60)
  assert.equal(s.energyRemainderMs,0)
  s.energy=61
  s=restoreState(snapshotForSave(s,data),data,999999)
  assert.equal(s.energy,61)
  act(s,data,{type:'generate'})
  tick(s,data,s.clockMs+120000)
  assert.equal(s.energy,60)
  act(s,data,{type:'generate'})
  s=restoreState(snapshotForSave(s,data),data,s.clockMs+119999)
  assert.equal(s.energy,59)
  tick(s,data,s.clockMs+1)
  assert.equal(s.energy,60)
})

test('120 seconds restores one point, with no saved charge while capped', () => {
  const s = fresh()
  act(s, data, { type: 'generate' })
  tick(s, data, 119000)
  assert.equal(s.energy, 39)
  tick(s, data, 120000)
  assert.equal(s.energy, 40)
  tick(s, data, 120000 * 99 + 500)
  assert.equal(s.energy, 60)
  act(s, data, { type: 'generate' })
  tick(s, data, s.clockMs + 119999)
  assert.equal(s.energy, 59)
  tick(s, data, s.clockMs + 1)
  assert.equal(s.energy, 60)
})
