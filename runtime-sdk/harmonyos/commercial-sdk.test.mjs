// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {selectCommercialSigning} from './project/commercial-sdk.mjs';

test('a fresh export builds unsigned and binds only an explicitly selected existing signer', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'egret-signing-'));
  try {
    const profile = path.join(dir, 'build-profile.json5');
    const contents = {
      app: { signingConfigs: [], products: [{name: 'default', runtimeOS: 'HarmonyOS'}] },
      modules: []
    };
    const write = () => writeFile(profile, JSON.stringify(contents));
    const read = async () => JSON.parse(await readFile(profile, 'utf8'));
    await write();
    const original = await readFile(profile);
    assert.equal(await selectCommercialSigning(dir, JSON.parse), false);
    await assert.rejects(selectCommercialSigning(dir, JSON.parse, 'default'), /existing commercial signing/);
    assert.deepEqual(await readFile(profile), original);
    await mkdir(path.join(dir, '.sign'));
    const file = path.join(dir, '.sign/sign-config.json5');
    const fake = JSON.stringify({signingConfigs: [{name:'default',type:'HarmonyOS',material:{keyAlias:'local-only'}}]});
    await writeFile(file, fake);
    // A generated name alone is not authorization to sign.
    assert.equal(await selectCommercialSigning(dir, JSON.parse), false);
    assert.equal(await selectCommercialSigning(dir, JSON.parse, 'default'), true);
    const bound = await read();
    assert.deepEqual(bound.app.products[0], {...contents.app.products[0],signingConfig:'default'});
    assert.deepEqual(bound.app.signingConfigs, []);
    assert.equal(await readFile(file, 'utf8'), fake);
    assert.equal(await selectCommercialSigning(dir, JSON.parse), true);
    await assert.rejects(selectCommercialSigning(dir, JSON.parse, 'release'), /already uses another/);
    assert.deepEqual(await read(), bound);
    await assert.rejects(selectCommercialSigning(dir, JSON.parse, '../default'), /Invalid local signing/);
  } finally { await rm(dir, {recursive:true,force:true}); }
});

test('refuse commercial signing in an OpenHarmony project or ambiguous configuration', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'egret-signing-'));
  try {
    const profile = path.join(dir, 'build-profile.json5');
    const product = {name:'default',runtimeOS:'OpenHarmony'};
    const app = {signingConfigs:[],products:[product]};
    await writeFile(profile, JSON.stringify({app}));
    await assert.rejects(selectCommercialSigning(dir,JSON.parse), /requires --target harmonyos/);
    product.runtimeOS = 'HarmonyOS';
    app.signingConfigs.push({name:'default',type:'HarmonyOS'},{name:'default',type:'HarmonyOS'});
    await writeFile(profile, JSON.stringify({app}));
    await assert.rejects(selectCommercialSigning(dir,JSON.parse,'default'), /existing commercial signing/);
  } finally { await rm(dir, {recursive:true,force:true}); }
});
