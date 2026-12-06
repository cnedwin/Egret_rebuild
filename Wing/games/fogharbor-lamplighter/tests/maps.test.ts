import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { state,restore,snapshot } from '../src/state.ts';
import { unlockContent,selectContent } from '../src/roster.ts';
import { spawnTide,updateTide } from '../src/tides.ts';
import { resolvePosts } from '../src/enemies.ts';
import { step } from '../src/rules.ts';
import { launch,nextVoyage } from './fixtures.ts';

function equipDock() {
  state.career.coins=data.maps.find(m=>m.id==='dock')!.price;assert.ok(unlockContent('map','dock'));assert.ok(selectContent('map','dock'));
  return nextVoyage(912);
}
test('all five dock anchors use their ring and radius, with solid furnace collision and a passable central track',()=>{
  launch();const r=equipDock();const expected=data.allLandmarks.filter(p=>p.map===r.mapId);
  assert.deepEqual(data.landmarks,expected);
  const center={x:0,y:0};resolvePosts(center,10,1);assert.deepEqual(center,{x:0,y:0});
  r.x=160;r.y=-95;step(.6,{x:1,y:0});assert.ok(Math.abs(r.x-179)<.0001);
  const hull={x:830,y:270};resolvePosts(hull,14,2);assert.equal(hull.x,830);
  resolvePosts(hull,14,3);assert.equal(hull.x,886);
  r.time=480;updateTide(r,[]);assert.equal(r.ring,5);assert.equal(r.halfWidth,1200);
  const checkpoint=snapshot();selectContent('map','bank');nextVoyage(3000);assert.equal(data.map.id,'bank');
  assert.ok(restore(checkpoint));assert.equal(data.map.id,'dock');assert.deepEqual(data.landmarks.map(p=>p.id),expected.map(p=>p.id));
});

test('a dock wave enters from sides rotated clockwise by 90 degrees for the same random draws and species',()=>{
  const bank=launch(912);data.waves[0].rate=30;spawnTide(bank,1,[]);
  const margin=data.rules.spawnMargin;
  function normalized(p:{x:number;y:number}){
    const vertical=Math.abs(p.x)>480;
    return {x:p.x/(480+(vertical?margin:0)),y:p.y/(270+(vertical?0:margin))};
  }
  const b=bank.foes.slice(1).map(f=>({...normalized(f),kind:f.kind}));
  assert.deepEqual(b.slice(0,3).map(p=>p.x),[-1,1,1]);
  const dock=equipDock();data.waves[0].rate=30;spawnTide(dock,1,[]);
  assert.equal(dock.rng,bank.rng);assert.equal(dock.foes.length,b.length+1);
  assert.deepEqual(dock.foes.slice(1,4).map(f=>normalized(f).y),[-1,1,1]);
  const edges=new Set<string>();
  dock.foes.slice(1).forEach((f,i)=>{
    const p=normalized(f);assert.equal(f.kind,b[i].kind);
    assert.ok(Math.abs(p.x+b[i].y)<1e-12 && Math.abs(p.y-b[i].x)<1e-12);
    edges.add(p.x===1?'E':p.x===-1?'W':p.y===1?'S':'N');
  });
  assert.equal(edges.size,4);
});
