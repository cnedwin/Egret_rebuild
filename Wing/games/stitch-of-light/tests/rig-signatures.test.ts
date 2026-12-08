import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
// Wing's rule copy holds the sources, tests and root JSON without assets/; the whole project also checks the pictures.
const rulesOnly = !existsSync(new URL('assets/', root));

// The jointed plates fit one picture byte for byte (src/scenes/puppet-rig.ts portraitSignature): a picture stored
// again, even with the same pixels, needs its new signature, or its puppet is shown whole, without joints or hit flash.
test('每具关节纸偶的原画都与 rigs 表里的字节签名一致', { skip: rulesOnly && '规则副本不带 assets/' }, () => {
  const tables = JSON.parse(readFileSync(new URL('tables.json', root), 'utf8'));
  const signed = tables.rigs.rows.filter((rig: { sourceSignature?: string }) => rig.sourceSignature);
  assert.equal(signed.length, 7);
  for (const rig of signed) {
    const bytes = readFileSync(new URL(`assets/${rig.id}.png`, root));
    let hash = 2166136261;
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
    assert.equal(`${bytes.length}-${(hash >>> 0).toString(16).padStart(8, '0')}`, rig.sourceSignature, rig.id);
  }
});
