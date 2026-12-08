import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalog} from '../src/sim/catalog.ts';
import {content,loadData,useDistrictKit} from '../src/data.ts';
import {createState} from '../src/state.ts';
import {startRun} from '../src/rules.ts';

test('模板规模与实际表行数一致',()=>{
  const plan=JSON.parse(readFileSync(new URL('../plan.json',import.meta.url),'utf8'));
  assert.deepEqual(plan.scale.counts,Object.fromEntries(Object.entries(catalog.tables).map(([key,table])=>[key,table.rows.length])));
});

test('追加的城区和枪械从表进入规则，未提供覆盖的内容沿用项目原表',()=>{
  const district={...content.maps[0],id:'test-dock',requireUpgrade:'',requireWin:''};
  const weapon={...content.weapons[0],id:'test-kit',clip:11};
  const previousMap=content.map.id, previousWeapon=content.weapon.id;
  try {
    loadData({table(key, fallback){
      return key==='maps'?[district,...fallback] as typeof fallback:key==='weapons'?[weapon,...fallback] as typeof fallback:fallback;
    }});
    const s=createState();
    startRun(s,1);
    assert.equal(s.currentDistrictId,district.id);
    assert.equal(s.weaponId,weapon.id);
    assert.equal(s.magazineRounds,weapon.clip);
    assert.equal(s.crates.length,district.crates.length);
    assert.equal(s.remainingSeconds,district.seconds);
    assert.deepEqual(content.loot,catalog.tables.loot.rows);
  }finally{
    loadData({table:(_key,rows)=>rows});
    useDistrictKit(previousMap,previousWeapon);
  }
});
