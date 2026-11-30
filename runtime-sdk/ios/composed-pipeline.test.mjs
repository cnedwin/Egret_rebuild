// SPDX-License-Identifier: Apache-2.0
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import assert from 'node:assert/strict';import test from 'node:test';import {writeComposedPipelineFixtures} from './composed-pipeline-metal-fixtures.mjs';

test('combined shadow/reflection/material/post/sampler/particles and HUD source captures recovery',()=>{
  const dir=mkdtempSync(join(tmpdir(),'egret-compose-'));
  try {
    writeComposedPipelineFixtures(dir);
    const cases=JSON.parse(readFileSync(join(dir,'world-composed-pipeline.json')));
    assert.equal(cases.length,3);assert.deepEqual(cases.map(x=>x.refresh),[true,false,true]);
    assert.equal(cases[1].batches,0);assert.equal(cases[2].batches,0);assert.ok(cases[2].recoveryBatches);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
