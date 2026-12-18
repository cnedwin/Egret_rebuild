// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
test('binary draw-order twins and lists their bytes do not pay for are refused in a bounded public-SDK child',()=>{
 // A 128 MiB heap and a deadline: before these checks, three twins never ended and the lists filled any heap.
 const result=spawnSync(process.execPath,['--max-old-space-size=128',fileURLToPath(new URL('./binary-draw-order-child.mjs',import.meta.url))],{encoding:'utf8',windowsHide:true,timeout:30000});
 assert.equal(result.error,undefined);assert.equal(result.signal,null,result.stderr);assert.equal(result.status,0,result.stdout+result.stderr);assert.equal(result.stderr,'');
 assert.deepEqual(JSON.parse(result.stdout),{status:'PASS',refused:16});
});
