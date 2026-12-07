import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, data } from './market-fixture.ts'
import { act, nextOpeningAction } from '../src/rules.ts'

test('preparing out of sequence is recognised; first receipt is immutable and review pays nothing', () => {
  const s = fresh()
  act(s,data,{type:'generate'})
  assert.equal(s.tutorialStep,0)
  act(s,data,{type:'drop',from:30,to:31})
  assert.equal(s.tutorialStep,1)
  act(s,data,{type:'guide',hidden:true})
  act(s,data,{type:'stock',from:31})
  assert.equal(s.tutorialStep,3)
  act(s,data,{type:'deliver',ticket:s.order.ticket})
  assert.equal(s.tutorialStep,4)
  assert.equal(s.receipt?.customer,'boatman')
  assert.deepEqual(s.receipt?.needs,[{item:'A1',qty:1},{item:'A2',qty:1}])
  assert.equal(s.openingReceiptValue,48)
  act(s,data,{type:'guide',hidden:false})
  assert.equal(s.gold,48)
})

test('a first ticket delivered before stocking stays paid while the remaining tutorial can be completed', () => {
  const s = fresh()
  act(s,data,{type:'generate'})
  act(s,data,{type:'deliver',ticket:s.order.ticket})
  assert.equal(s.openingReceiptValue,48)
  assert.equal(s.tutorialStep,0)
  assert.equal(nextOpeningAction(s,data)?.type,'drop')
  const occupied = s.board.flatMap((item,i)=>item ? [i] : [])
  act(s,data,{type:'drop',from:occupied[0],to:occupied[1]})
  act(s,data,{type:'stock',from:occupied[1]})
  assert.equal(s.tutorialStep,4)
})

test('opening hints follow a legal rice-pair recovery after spending the spare parcel', () => {
  const s=fresh()
  const follow=()=>{
    const action=nextOpeningAction(s,data)
    assert.ok(action)
    assert.ok(act(s,data,action).ok)
    return action.type
  }
  assert.equal(follow(),'drop')
  assert.equal(follow(),'stock')
  assert.ok(act(s,data,{type:'discard',from:s.board.indexOf('A2'),expected:'A2'}).ok)
  assert.equal(follow(),'generate')
  assert.equal(follow(),'generate')
  const selected=s.board.lastIndexOf('A1')
  const pair=nextOpeningAction(s,data,s.clockMs,selected)
  assert.equal(pair?.type,'drop')
  assert.equal(pair.from,selected)
  assert.equal(pair.expected,'A1')
  assert.equal(s.board[pair.to],'A1')
  assert.ok(act(s,data,pair).ok)
  assert.equal(follow(),'generate')
  assert.equal(follow(),'deliver')
  assert.equal(s.openingReceiptValue,48)
  assert.equal(s.tutorialStep,4)
})
