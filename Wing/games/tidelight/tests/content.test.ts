import test from 'node:test';
import assert from 'node:assert/strict';
import {campaign,values} from './studio-data.ts';
import {prepareContent,rowsOf,setting} from '../src/content.ts';
import {loadLevels} from '../src/data.ts';

test('缺少宿主表或滑杆时取同一份发布数据，已提供的编辑值优先',async()=>{
  const tables=structuredClone(campaign);
  const active=new Map<string,unknown[]>();
  const custom=[{...tables.levels.rows[0],zh:'试印'}];
  active.set('levels',custom);
  const host={
    table:(id:string,fallback:unknown[])=>{
      if(!active.has(id)) active.set(id,fallback);
      return active.get(id);
    },
    tune:(key:string,fallback:number)=>key==='pulsePeriod' ? .42 : fallback
  } as Parameters<typeof prepareContent>[0];
  const previous=Object.getOwnPropertyDescriptor(globalThis,'window');
  Object.defineProperty(globalThis,'window',{value:{__WING_INLINE_BOOT__:{tables,tuning:values}},configurable:true});
  try {
    await prepareContent(host);
    assert.equal(loadLevels(host)[0].zh,'试印');
    assert.deepEqual(rowsOf(host,'chapters'),campaign.chapters.rows);
    assert.deepEqual(active.get('strings'),campaign.strings.rows);
    assert.equal(setting(host,'pulsePeriod'),.42);
    assert.equal(setting(host,'returnDuration'),values.returnDuration);
  } finally {
    if(previous) Object.defineProperty(globalThis,'window',previous);
    else Reflect.deleteProperty(globalThis,'window');
  }
});
