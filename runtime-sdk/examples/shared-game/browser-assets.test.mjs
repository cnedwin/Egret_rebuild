// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {CancellationController} from '@egret/runtime';
import {createBrowserProjectAssets} from './browser-assets.mjs';

const url=new URL('https://local.invalid/game/');
const bytes=new Uint8Array(150000).map((_,i)=>i&255);
test('browser adapter reads only declared assets and produces bounded owned chunks',async()=>{
  const stop=new AbortController();
  const calls=[];
  const assets=createBrowserProjectAssets(url,['data.bin','中文.json'],stop.signal,async (target)=>{
    calls.push(target.href);
    return new Response(target.pathname.endsWith('data.bin')?bytes:new TextEncoder().encode('{"value":"白鹭"}'));
  });
  assert.equal(await assets.readText('中文.json'),'{"value":"白鹭"}');
  assert.deepEqual(await assets.readBytes('data.bin'),bytes);
  const chunks=[];
  for await(const chunk of assets.readChunks('data.bin'))chunks.push(chunk);
  assert.ok(chunks.every(chunk=>chunk.length>0&&chunk.length<=65536));
  assert.deepEqual(Buffer.concat(chunks.map(row=>Buffer.from(row))),Buffer.from(bytes));
  await assert.rejects(assets.readBytes('../data.bin'),{name:'NotFoundError'});
  assert.equal(calls.length,3);
  stop.abort();
  await assert.rejects(assets.readBytes('data.bin'),{name:'AbortError'});
});
test('a direct read refuses oversize and reports missing declared files',async()=>{
  const stop=new AbortController();
  const assets=createBrowserProjectAssets(url,['large.bin','missing.bin'],stop.signal,async target=>
    target.pathname.endsWith('missing.bin')?new Response(null,{status:404}):new Response(new Uint8Array(262145)));
  await assert.rejects(assets.readBytes('large.bin'),RangeError);
  await assert.rejects(assets.readText('missing.bin'),{name:'NotFoundError'});
});

// Engine asset managers send a DOM-free structural CancellationSignal, not a
// browser AbortSignal. This is the exact shape used by Spine resource loads.
test('DOM-free engine cancellation is bridged to fetch and listeners retire',async()=>{
  const life=new AbortController(),engine=new CancellationController();
  let observed;
  const assets=createBrowserProjectAssets(url,['data.bin'],life.signal,async(_url,{signal})=>{
    observed=signal;return new Response(bytes);
  });
  assert.deepEqual(await assets.readBytes('data.bin',engine.signal),bytes);
  assert.ok(observed instanceof AbortSignal);
  engine.abort(new Error('retired engine lease'));
  await assert.rejects(assets.readBytes('data.bin',engine.signal),/retired engine lease/);
});
