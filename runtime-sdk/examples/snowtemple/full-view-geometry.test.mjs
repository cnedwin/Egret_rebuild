// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGeometry3D } from '@egret/engine/world3d';
import { compactScenery, attackFootprints, shotCamera, obscuresSubject } from './full-view-geometry.mjs';

test('dense original props keep their indexed silhouette, authored colors and normals within a streaming budget', () => {
  const n = 140, positions = [], normals = [], colors = [], indices = [];
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    positions.push(x / n, 0, z / n); normals.push(0, 1, 0); colors.push(x / n, 0.2, z / n);
    const i = z * n + x;
    if (x && z) indices.push(i - n - 1, i - 1, i - n, i, i - n, i - 1);
  }
  const mesh = createGeometry3D({ positions: Float32Array.from(positions), normals: Float32Array.from(normals),
    colors: Float32Array.from(colors), indices: Uint32Array.from(indices) });
  const compact = compactScenery(mesh);
  try {
    const p = compact.getAttribute('position'), c = compact.getAttribute('color'), norm = compact.getAttribute('normal');
    assert.ok(p.count <= 6000 && compact.index.count <= 33000 && compact.index.count > 300);
    assert.ok(Math.max(...p.data) > 0.97 && Math.max(...c.data) > 0.97);
    assert.deepEqual([...norm.data.slice(0, 3)], [0, 1, 0]);
    assert.equal(mesh.isDisposed, false);
  } finally { if (mesh !== compact) compact.dispose(); mesh.dispose(); }
});

test('attack outlines track locked discs, facing sectors and all three unblockable fire lanes', () => {
  const foe = {x: 2,z: 3,face: Math.PI / 2,aim:{x:8,z:9},state:'windup',t:0.5,haste:1,
    move:{shape:'arc',range:3,arc:1.2,windup:1,active:0.12}};
  const [sweep] = attackFootprints(foe,0.45);
  assert.equal(sweep.kind,'sector'); assert.equal(sweep.arc,1.44); assert.equal(sweep.hard,false);
  assert.deepEqual([sweep.x,sweep.z,sweep.radius],[2,3,3.27]); assert.ok(sweep.progress>0 && sweep.progress<1);
  foe.move={...foe.move,shape:'disc',unblockable:true};const [disc]=attackFootprints(foe,0.45);
  assert.deepEqual([disc.kind,disc.x,disc.z,disc.hard],['disc',8,9,true]);
  foe.move={...foe.move,shape:'lines',range:15,width:1};const lanes=attackFootprints(foe,0.45);
  assert.deepEqual(lanes.map(x=>x.yaw),[-0.42,0,0.42].map(x=>foe.face+x));
  assert.ok(lanes.every(x=>x.kind==='strip' && x.width===1.54 && x.length===15.4 && x.hard));
  foe.move.shape='line';foe.move.unblockable=false;assert.equal(attackFootprints(foe,0.45).length,1);
  foe.state='strike';foe.repeat=1;foe.t=-0.45;
  assert.equal(attackFootprints(foe,0.45)[0].progress,0);
  foe.t=0.061; assert.equal(attackFootprints(foe,0.45)[0].progress,1);
  foe.state='recover';assert.deepEqual(attackFootprints(foe,0.45),[]);
});
test('opening begins at the face, meets the boss at the gate, and returns to the gameplay lens', () => {
  const hero={x:0,z:35},boss={x:4,z:-22},follow={eye:[0,11,44],look:[0,0.9,33.5]};
  assert.deepEqual(shotCamera('open',0,hero,boss,follow),{eye:[-1.9,2.04,31.75],look:[0,1.53,35]});
  assert.deepEqual(shotCamera('meet',0,hero,boss,follow).eye,[8.5,2.9,-14.3]);
  for(const id of ['open','meet','rage','end']) assert.deepEqual(shotCamera(id,1,hero,boss,follow),follow);
});

test('a near courtyard lion can cover a staged speaker but clears a raised or offset sightline', () => {
  const subject={x:0,z:0}, eye=[0,2.4,6];
  assert.equal(obscuresSubject({x:0,z:3,radius:1.2,top:2.8},subject,eye),true);
  assert.equal(obscuresSubject({x:0,z:3,radius:1.2,top:1.1},subject,eye),false);
  assert.equal(obscuresSubject({x:2,z:3,radius:1.2,top:2.8},subject,eye),false);
  assert.equal(obscuresSubject({x:0,z:7,radius:1.2,top:2.8},subject,eye),false);
});
