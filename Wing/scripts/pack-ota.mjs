#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Builds an Ed25519-signed lightweight OTA application-layer hot-update bundle
 * (`EgretWing-OTA-<version>.zip` + `wing-ota.json`, ~1.1 MB vs ~170 MB full installer).
 *
 * Usage:
 *   node scripts/pack-ota.mjs [--out-dir=<dir>] [--version=<ver>] [--channel=stable|beta] [--patch-url=<url>] [--keygen]
 *
 * Signing key:
 *   Reads Ed25519 PKCS#8 PEM from `WING_OTA_SIGNING_KEY` or `WING_OTA_SIGNING_KEY_FILE`.
 */
import { readHighlights, verifyBuiltHighlights } from './release-highlights.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateOtaSigningKeyPair,
  packAppLayerHotUpdate,
  verifySignedOtaManifest
} from '../server/desktop-runtime.mjs';

const WING_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

if (args.includes('--keygen')) {
  const pair = generateOtaSigningKeyPair();
  console.log(JSON.stringify(pair, null, 2));
  process.exit(0);
}

function readArg(prefix, fallback = '') {
  const hit = args.find(a => a.startsWith(`${prefix}=`));
  return hit ? hit.slice(prefix.length + 1) : fallback;
}

const outDir = path.resolve(readArg('--out-dir', path.join(WING_ROOT, 'release')));
const version = readArg('--version', '');
const channel = readArg('--channel', 'stable');
const notes = readArg('--notes', '');
const keyFile = readArg('--key-file', process.env.WING_OTA_SIGNING_KEY_FILE || '');
const privateKeyPem = keyFile ? fs.readFileSync(path.resolve(keyFile), 'utf8') : process.env.WING_OTA_SIGNING_KEY || '';

const pkg = JSON.parse(fs.readFileSync(path.join(WING_ROOT, 'package.json'), 'utf8'));
const targetVersion = version || pkg.version;
const history = readHighlights(WING_ROOT);
if (channel === 'stable' && targetVersion !== history[0].version)
  throw Error('Stable OTA version must match Wing release highlights.');
verifyBuiltHighlights(WING_ROOT, history);
const zipFileName = `EgretWing-OTA-${targetVersion}.zip`;
const patchUrl = readArg('--patch-url', `./${zipFileName}`);

const built = packAppLayerHotUpdate(WING_ROOT, {
  version: targetVersion,
  channel,
  notes: notes || (channel === 'stable' ? history[0].points.map(point => '• ' + point.zh).join('\n') : ''),
  privateKeyPem,
  patchUrl
});

fs.mkdirSync(outDir, { recursive: true });
const zipOutPath = path.join(outDir, zipFileName);
const manifestOutPath = path.join(outDir, 'wing-ota.json');
fs.writeFileSync(zipOutPath, built.zipBuffer);
fs.writeFileSync(manifestOutPath, JSON.stringify(built.manifest, null, 2) + '\n', 'utf8');

const sizeMb = (built.sizeBytes / (1024 * 1024)).toFixed(2);
console.log(`🪽 Packed OTA bundle: ${zipOutPath} (${sizeMb} MB, ${built.fileCount} app-layer files)`);
console.log(`   SHA-256 : ${built.sha256}`);
if (privateKeyPem) {
  const pubPem = fs.existsSync(`${keyFile}.pub`) ? fs.readFileSync(`${keyFile}.pub`, 'utf8') : '';
  if (pubPem) {
    const check = verifySignedOtaManifest(built.manifest, [pubPem]);
    if (!check.ok) throw new Error(`OTA signature self-check failed: ${check.reason}`);
  }
  console.log(`   Key ID  : ${built.manifest.keyId} (Ed25519 signed)`);
} else {
  console.log('   Signing : unsigned (set WING_OTA_SIGNING_KEY to attach Ed25519 publisher signature)');
}
