import test from 'node:test'
import assert from 'node:assert/strict'
import { act } from '../src/rules.ts'
import { celebrationMode, fireworkRoute, mergeBlooms } from '../src/rules/fireworks.ts'
import { data, fresh } from './market-fixture.ts'

test('each recipe celebrates only the configured result tier, on first and repeat merges',()=>{
  const state=fresh()
  for(const source of Object.values(data.items)){
    const target=data.items[source.next??'']
    const flowers=data.tiers.find(t=>t.tier===target?.tier)?.fireworks??0
    for(let repeat=0;repeat<2;repeat++){
      state.board[0]=state.board[1]=source.id
      const result=act(state,data,{type:'drop',from:0,to:1,expected:source.id})
      assert.equal(result.ok,!!target)
      assert.equal(mergeBlooms(data,result),flowers)
      assert.equal(celebrationMode(flowers,false),flowers?'relay':'none')
      assert.equal(celebrationMode(flowers,true),flowers?'glow':'none')
    }
    state.board[0]=source.id
    state.board[1]=null
    assert.equal(mergeBlooms(data,act(state,data,{type:'drop',from:0,to:1})),0)
  }
})

test('the relay crosses the configured landmarks in order with one flower on each beat',()=>{
  const path=data.street.fireworks
  for(const flowers of new Set(data.tiers.map(t=>t.fireworks).filter(n=>n>=2))){
    const flight=fireworkRoute(path,flowers)
    assert.deepEqual(flight.filter(p=>p.bloom!==undefined).map(p=>p.beat),
      Array.from({length:flowers},(_,i)=>i))
    assert.deepEqual(flight.filter(p=>path.some(([x,y])=>p.x===x&&p.y===y)).map(p=>[p.x,p.y]),path)
  }
  assert.deepEqual(fireworkRoute(path,0),[])
})
