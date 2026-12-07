import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkArtReferences } from '../src/art-references.ts';
import { artRegistry } from '../src/art-registry.ts';
import { art } from '../src/scenes/widgets.ts';
import { sceneArt } from '../src/scene-art.ts';
import { data, fresh } from './market-fixture.ts';

test('every content sprite and facade has a declared slot and each bundled literal mounts its named actor', async()=>{
  const tables=JSON.parse(await readFile(new URL('../tables.json',import.meta.url),'utf8'));
  const manifest=JSON.parse(await readFile(new URL('../wing.game.json',import.meta.url),'utf8'));
  const slots=new Set<string>(manifest.slots.filter((s:{kind:string})=>['sprite2d','spine2d'].includes(s.kind)).map((s:{id:string})=>s.id));
  checkArtReferences(tables, slots);
  assert.deepEqual(new Set(artRegistry.keys()),slots);
  for(const [id,mount] of artRegistry) {
    const actor={};
    const options={x:12,y:24};
    let calls=0;
    const wing={slot2d(slot:string, placement:unknown){
      calls++;
      assert.equal(slot,id);
      assert.equal(placement,options);
      return actor;
    }};
    assert.equal(mount(wing as Parameters<typeof mount>[0],options),actor);
    assert.equal(calls,1);
  }
});

test('an editor-declared dish mounts through the Preview slot map as soon as its row is added',()=>{
  const slot='autumn-cake', layer={} as Parameters<typeof art>[1], actor={};
  assert.equal(artRegistry.has(slot),false);
  const wing={
    slots:{[slot]:'/assets/autumn-cake.png'},
    slot2d(id:string, placement:{layer:unknown;width:number}) {
      assert.equal(id,slot);
      assert.equal(placement.layer,layer);
      assert.equal(placement.width,42);
      return actor;
    }
  } as unknown as Parameters<typeof art>[0];
  assert.equal(art(wing,layer,slot,25,45,42,38),actor);
  assert.throws(()=>art(wing,layer,'absent',25,45,42,38),/Missing sprite declaration: absent/);
});

test('a content author gets the table, row and missing slot before publishing',()=>{
  const bad={items:{rows:[{id:'winter-cake',slot:'food-winter'}]}};
  assert.throws(()=>checkArtReferences(bad,new Set()),/items.winter-cake references missing sprite slot food-winter/);
  assert.throws(()=>checkArtReferences({stalls:{rows:[{id:'new-shop',slot:'shop',facades:['shop','shop-gold']}]}},
    new Set(['shop'])),/stalls.new-shop references missing sprite slot shop-gold/);
});

test('opening assets follow visible stock, returning shop grades and current guests',()=>{
  const s=fresh(), opening=sceneArt('title',s,data);
  for(const id of s.board.filter(Boolean))assert.ok(opening.includes(data.items[id!].slot));
  for(const deferred of ['calendar-paper','finale-frame','ui-ad','stall-a2','stall-b3','food-a10'])
    assert.ok(!opening.includes(deferred),deferred);
  s.stalls.west.grade=2;
  const returning=sceneArt('title',s,data);
  assert.ok(returning.includes('stall-a2'));
  assert.ok(!returning.includes('stall-a1'));
  assert.ok(sceneArt('calendar',s,data).includes('calendar-paper'));
  assert.ok(sceneArt('stalls',s,data,0).includes('stall-a3'));
});
