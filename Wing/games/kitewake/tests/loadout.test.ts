import test from 'node:test';
import assert from 'node:assert/strict';
import {data,tables} from './content.ts';
import {loadData} from '../src/data.ts';
import {createRace,getStats,reportRace,resolveLoadout,restoreRace,serializeRace} from '../src/state.ts';

test('八车手、两车架与三配件独立叠加，发车冻结四项数值并保留七个不同对手',()=>{
  for(const driver of data.drivers)for(const frame of data.vehicles)for(const part of data.parts){
    const kit=resolveLoadout(data,{driverId:driver.id,vehicleId:frame.id,partId:part.id});
    const race=createRace(data,23,kit),car=race.cars[0];
    const stats=getStats(data,kit);
    for(const key of ['top','accel','turn','mass'] as const){
      assert.equal(stats[key],driver[key]+frame[key]+part[key]);
      assert.equal(car[key],stats[key]);
    }
    assert.equal(reportRace(race).gridMassKg,stats.mass);
    assert.equal(new Set(race.cars.map(c=>c.driverId)).size,8);
    for(const [seat,rival] of race.cars.slice(1).entries()){
      assert.equal(rival.vehicleId,data.vehicles[seat%data.vehicles.length].id);
      assert.equal(rival.partId,data.parts[seat%data.parts.length].id);
    }
  }
  const kit=resolveLoadout(data,{driverId:'tong',vehicleId:'ferry',partId:'fin'});
  const race=createRace(data,4,kit);
  kit.partId='brace';
  const car=race.cars[0];
  assert.deepEqual([car.top,Math.round(car.accel*10)/10,car.turn,car.mass],[31.2,6.4,23,206]);
  assert.equal(car.partId,'fin');
  assert.deepEqual(restoreRace(serializeRace(race),data)?.cars,race.cars);
});

test('自定义车架和调校按内容 ID 合并，未指定的参数取默认值',()=>{
  const overrides:Record<string,unknown[]>={
    difficulties:[{id:'steady',aim:12,cornerPace:.96}],
    vehicles:[{id:'stave',top:2},{...data.vehicles[0],id:'custom',mass:8}],
    parts:[],rivals:[{id:'inner',lane:-2.1}],raceRules:[{id:'league',aimLookaheadM:12}]
  };
  const custom=loadData({table<T>(id:string,fallback:T[]=[]):T[]{return overrides[id] as T[]??fallback;}},tables);
  assert.deepEqual(custom.difficulties[0],{...data.difficulties[1],aim:12,cornerPace:.96});
  assert.deepEqual(custom.difficulties.map(d=>d.id),['steady']);
  assert.equal(custom.vehicles.find(v=>v.id==='custom')?.mass,8);
  assert.deepEqual(custom.vehicles.find(v=>v.id==='stave'),{...data.vehicles[0],top:2});
  assert.ok(!custom.vehicles.some(v=>v.id==='ferry'));
  assert.deepEqual(custom.parts,[]);
  assert.equal(custom.rivals.length,1);
  assert.deepEqual(custom.rivals[0],{...data.rivals[0],lane:-2.1});
  assert.equal(custom.raceRules[0].catchupFullM,55);
  assert.equal(custom.vehicles[0].top,2);
});

test('新增一行赛道即可入杯并独立发车，表缺失时采用同一份发行数据',()=>{
  const extra={...data.tracks[0],id:'test-quay',zh:'试跑渡口',en:'Test Quay'};
  const custom=loadData({table:(id,fallback)=>id==='tracks'?[...fallback,extra]:fallback} as Parameters<typeof loadData>[0],tables);
  assert.equal(custom.cups.find(c=>c.id===extra.cupId)!.tracks.at(-1),extra.id);
  const race=createRace(custom,29,{},extra.id);
  assert.equal(race.trackId,extra.id);
  assert.equal(race.limitS,extra.timeLimitS);
  assert.deepEqual(custom.items,data.items);
});
