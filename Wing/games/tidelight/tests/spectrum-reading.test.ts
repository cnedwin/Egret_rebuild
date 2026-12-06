import test from 'node:test';
import assert from 'node:assert/strict';
import { readComponents } from '../src/spectrum-reading.ts';

test('金晶收到紫光时，红刻纹为实底、绿为缺色空框、蓝为多色叉角',()=>{
  assert.deepEqual(readComponents(3,5),[
    {bit:1,state:'received'},{bit:2,state:'missing'},{bit:4,state:'excess'}
  ]);
  assert.deepEqual(readComponents(2,0),[{bit:2,state:'missing'}]);
});
