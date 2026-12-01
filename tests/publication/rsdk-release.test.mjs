// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { packRsdkRelease } from '../../tools/pack-rsdk-release.mjs';

const commit = 'a'.repeat(40);
const platforms = ['android', 'harmonyos', 'ios'];
const sha = b => createHash('sha256').update(b).digest('hex');
const python = process.platform === 'win32' ? 'python' : 'python3';
function fixture(dir, wrongCommit = false) {
  fs.mkdirSync(dir);
  const script = `import sys,zipfile,json,hashlib,pathlib
out=pathlib.Path(sys.argv[1]); commit=sys.argv[2]
for platform in ('android','harmonyos','ios'):
 file=b'example from kit'; name='runtime-sdk/example.txt'; digest=hashlib.sha256(file).hexdigest()
 manifest={'schemaVersion':1,'version':'1.0.2','platform':platform,'sourceCommit':commit,'contentSha256':hashlib.sha256((digest+'  '+name+'\\n').encode()).hexdigest(),'files':[{'path':name,'bytes':len(file),'sha256':digest}]}
 with zipfile.ZipFile(out/('egret-rsdk-'+platform+'-1.0.2.zip'),'w') as z:
  for n,b in [('kit.json',json.dumps(manifest).encode()),(name,file)]:
   info=zipfile.ZipInfo(n);info.create_system=3;info.external_attr=0o100644<<16;z.writestr(info,b)
names=sorted(out.glob('*.zip'))
(out/'SHA256SUMS').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.name+'\\n' for p in names),encoding='ascii',newline='\\n')`;
  const result = spawnSync(python, ['-c', script, dir, wrongCommit ? 'b'.repeat(40) : commit]);
  assert.equal(result.status, 0, result.stderr.toString());
}
test('source-bound RSDK packages contain exact three kits, separate fixed dependency, and verified extraction', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-rsdk-test-'));
  try {
    const kits = path.join(temp, 'kits'),
      out = path.join(temp, 'out');
    fixture(kits);
    const manifest = packRsdkRelease({ kits, sourceCommit: commit, version: '1.0.2', out });
    assert.equal(manifest.sourceCommit, commit);
    assert.deepEqual(
      manifest.kits.map(k => k.platform),
      platforms
    );
    assert.deepEqual(
      manifest.packages.map(k => k.name),
      ['@egret/rsdk', '@egret/rsdk-build-tools', '@cnedwin/egret-rsdk', '@cnedwin/egret-rsdk-build-tools']
    );
    const tar = process.platform === 'win32' ? 'tar.exe' : 'tar';
    const consumers = path.join(temp, 'consumer', 'node_modules', '@egret');
    for (const p of manifest.packages.filter(p => p.registry === 'npm')) {
      assert.equal(sha(fs.readFileSync(path.join(out, p.file))), p.sha256);
      const dest = path.join(consumers, p.name.split('/')[1]);
      fs.mkdirSync(dest, { recursive: true });
      assert.equal(spawnSync(tar, ['-xf', path.join(out, p.file), '--strip-components', '1', '-C', dest]).status, 0);
    }
    const sdk = path.join(consumers, 'rsdk'),
      tools = path.join(consumers, 'rsdk-build-tools');
    const packageJson = JSON.parse(fs.readFileSync(path.join(tools, 'package.json')));
    assert.deepEqual(packageJson.dependencies, { '@egret/rsdk': '1.0.2' });
    assert.equal(packageJson.scripts, undefined);
    for (const p of platforms) {
      const k = `egret-rsdk-${p}-1.0.2.zip`;
      assert(fs.readFileSync(path.join(sdk, 'kits', k)).equals(fs.readFileSync(path.join(kits, k))));
    }
    const cli = path.join(tools, 'kit.mjs'),
      extracted = path.join(temp, 'extracted');
    assert.equal(spawnSync(process.execPath, [cli, 'verify', 'ios']).status, 0);
    assert.equal(spawnSync(process.execPath, [cli, 'extract', 'android', extracted]).status, 0);
    assert.equal(fs.readFileSync(path.join(extracted, 'runtime-sdk/example.txt'), 'utf8'), 'example from kit');
    assert.notEqual(spawnSync(process.execPath, [cli, 'extract', 'android', extracted]).status, 0);
    fs.appendFileSync(path.join(sdk, 'kits', 'egret-rsdk-ios-1.0.2.zip'), 'tampered');
    assert.notEqual(spawnSync(process.execPath, [cli, 'verify', 'ios']).status, 0);
    assert.throws(() => packRsdkRelease({ kits, sourceCommit: commit, version: '1.0.2', out }), /exists/);
    const wrong = path.join(temp, 'wrong');
    fixture(wrong, true);
    assert.throws(
      () => packRsdkRelease({ kits: wrong, sourceCommit: commit, version: '1.0.2', out: path.join(temp, 'refused') }),
      /kit verification/
    );
    assert(!fs.existsSync(path.join(temp, 'refused')));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
