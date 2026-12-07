import test from 'node:test';
import assert from 'node:assert/strict';
import {firstStreet,takeFirstSign} from './fixture.ts';
import { content } from '../src/data.ts';
import {equip,purchase} from '../src/workshop.ts';
import { state } from '../src/state.ts';
import { corridorAimAngle, fireShot, newRun, resolveSalvo, simulateShot, trajectoryInfo, type ContactSample } from '../src/rules.ts';

test('购得并布置的两侧入口同规，第32次独立碰面才同时掀走六只', t => {
  const primary=content.arena;
  try {
    for(const arena of Object.values(content.arenas)) {
      if(arena.id!==content.rules.defaultArena) {
        // The geometry fixture starts with exactly the fare after the first venue's receipt.
        state.wallet=arena.price;
        assert.ok(purchase('arena',arena.id,0));
        assert.ok(equip('arena',arena.id));
      }
      firstStreet();
      const angle=corridorAimAngle();
      assert.equal(Math.sign(angle),-arena.corridor.direction);
      const preview=trajectoryInfo(angle);
      assert.ok(preview.entry);
      const shell=fireShot(angle)!.projectiles[0];
      const contacts:ContactSample[]=[];
      const seconds=simulateShot(event=>{
        contacts.push(event);
        assert.equal(state.enemies.length,6);
      });
      assert.equal(contacts.length,content.rules.maxBounces);
      for(const [i,contact] of contacts.entries()) {
        const towardRight=((i%2)===0) === (arena.corridor.direction===1);
        assert.equal(contact.shell,shell.id);
        assert.equal(contact.bounce,i+1);
        assert.equal(contact.solid,towardRight?'rail-right':'rail-left');
        const expectedX=towardRight?arena.corridor.right-content.rules.radius:arena.corridor.left+content.rules.radius;
        assert.ok(Math.abs(expectedX-contact.x)<.01);
        if(i>0) assert.ok(contacts[i-1].y>contact.y);
      }
      assert.ok(seconds>2 && seconds<5);
      assert.equal(state.enemies.length,0);
      assert.equal(state.longestRicochet,content.rules.maxBounces);
      assert.equal(state.kills,6);
      assert.equal(state.ammoSpent,1);
      assert.equal(state.earnings,9);
      takeFirstSign();
      assert.equal(state.outcome,'won');
      t.diagnostic(arena.id+' '+JSON.stringify({angle,seconds,first:contacts[0],last:contacts[31]}));
    }
  } finally {content.arena=primary;}
});

test('普通路线单弹也可触发；距上下两排相同时只掀近门排，15点先扣护甲，存活者回原位', () => {
  newRun();
  const p=fireShot(0)!.projectiles[0];
  const [far,near,survivor]=state.enemies;
  state.enemies=[far,near,survivor];
  far.row=2;near.row=survivor.row=3;survivor.hp=survivor.maxHp=20;survivor.armor=4;
  p.y=content.rules.rowY+2.5*content.rules.rowPitch;
  p.bounces=content.rules.maxBounces-1;
  assert.equal(resolveSalvo(p),null);
  p.bounces++;
  const result=resolveSalvo(p)!;
  assert.equal(result.row,3);
  assert.equal(result.last,false);
  assert.deepEqual(result.hits.map(h=>h.damage),[2,15]);
  assert.equal(survivor.armor,0);
  assert.equal(survivor.hp,9);
  assert.equal(survivor.row,3);
  assert.equal(far.hp,2);
  assert.equal(state.kills,1);
  assert.equal(state.shot!.projectiles.length,0);
  assert.equal(resolveSalvo(p),null);
});
