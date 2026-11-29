// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fingerprintFile } from '../../../tools/lib/file-identity.mjs';

const readRecord = async (file) => JSON.parse(await readFile(file, 'utf8'));
const baseline = () => readRecord(new URL('./source.json', import.meta.url));
const baselineAudio = () => readRecord(new URL('./full-audio-source.json', import.meta.url));
const palette = 'src/audio-palette.mjs';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function audioFiles(baseline) {
  return [...Object.keys(baseline.files).filter(name => name !== 'src/audio.mjs'), palette];
}

export async function browserVendorIdentity(source, use, raw) {
  const folder = path.join(source, 'vendor'), names = [];
  const root = await lstat(folder);
  if (!root.isDirectory() || root.isSymbolicLink()) throw Error('Expected the original SnowTemple vendor directory');
  async function discover(relative) {
    for (const item of await readdir(path.join(folder, relative), { withFileTypes: true })) {
      const name = path.posix.join(relative, item.name);
      if (item.isDirectory()) await discover(name);
      else if (item.isFile()) names.push(name);
      else throw Error('Unexpected browser input: ' + name);
    }
  }
  await discover('');
  const hash = createHash('sha256');
  for (const name of names.sort()) {
    const file = await readFile(path.join(folder, name));
    const bytes = raw ? file : Buffer.from(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(file).replaceAll('\r\n', '\n'));
    hash.update(name + '\0' + sha256(bytes) + '\n');
    await use?.(name, bytes);
  }
  return { files: names.length, sha256: hash.digest('hex') };
}

export async function createFullSourceLock(directory) {
  const source = await realpath(directory);
  const stock = await baseline();
  const collect = names => Object.fromEntries(names.map(name => [name, fingerprintFile(source, name).sha256]));
  return {
    version: 1,
    files: collect(Object.keys(stock.files)),
    fullCampaign: collect(Object.keys(stock.fullCampaign)),
    playtest: collect(Object.keys(stock.playtest)),
    audio: collect(audioFiles(await baselineAudio())),
    browserVendor: await browserVendorIdentity(source, undefined, true)
  };
}

export async function readFullSourceLock(file) {
  const stock = await baseline(), audio = await baselineAudio();
  if (!file) return { pins: stock, audio: audio.files };
  const bytes = await readFile(file);
  const lock = JSON.parse(bytes);
  function hashes(actual, keys) {
    return actual && Object.keys(actual).length === keys.length &&
      keys.every(name => typeof actual[name] === 'string' && /^[a-f0-9]{64}$/.test(actual[name]));
  }
  if (lock.version !== 1 ||
      !hashes(lock.files, Object.keys(stock.files)) ||
      !hashes(lock.fullCampaign, Object.keys(stock.fullCampaign)) ||
      !hashes(lock.playtest, Object.keys(stock.playtest)) ||
      !hashes(lock.audio, audioFiles(audio)) ||
      !Number.isSafeInteger(lock.browserVendor?.files) || lock.browserVendor.files < 1 ||
      typeof lock.browserVendor.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(lock.browserVendor.sha256)) {
    throw Error('Invalid SnowTemple full source lock');
  }
  const { files, fullCampaign, playtest, browserVendor } = lock;
  return { pins: { ...stock, files, fullCampaign, playtest, browserVendor }, audio: lock.audio, identity: sha256(bytes), bytes };
}

export function originalNotice({pins, identity}) {
  const source = identity ? pins.repository + ' / SnowTemple, source lock SHA-256 ' + identity :
    pins.repository + '/tree/' + pins.commit + '/SnowTemple';
  return source + '\nGame and motion assets retain their original ownership and terms.\n';
}
