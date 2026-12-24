// SPDX-License-Identifier: Apache-2.0
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstat, mkdtemp, readFile, rename, rm} from 'node:fs/promises';
import path from 'node:path';

const limit = 16 * 1024 * 1024;
const converter = '/usr/bin/afconvert';
const pcmSubtype = Buffer.from('0100000000001000800000aa00389b71','hex');

// The player reconstructs exactly the 44-byte PCM16 header. Extra RIFF chunks,
// padding or a different layout are therefore always left in their original form.
function pcm(bytes, roundTrip = false) {
  if (bytes.length < 46 || bytes.readUInt32LE(4) + 8 !== bytes.length ||
      bytes.toString('latin1',0,4) !== 'RIFF' || bytes.toString('latin1',8,16) !== 'WAVEfmt ') return;
  const format = bytes.readUInt16LE(20), size = bytes.readUInt32LE(16);
  // afconvert may describe the same decoded PCM as WAVE_FORMAT_EXTENSIBLE.
  if (format === 0xfffe && roundTrip) {
    if (size !== 40 || bytes.readUInt16LE(36) !== 22 || bytes.readUInt16LE(38) !== 16 ||
        !bytes.subarray(44,60).equals(pcmSubtype)) return;
  } else if (format !== 1 || size !== 16) return;
  const channels = bytes.readUInt16LE(22), rate = bytes.readUInt32LE(24);
  const start = 28 + size, length = bytes.length - start;
  if ((channels !== 1 && channels !== 2) || rate < 8000 || rate > 192000 ||
      bytes.readUInt32LE(28) !== rate * channels * 2 || bytes.readUInt16LE(32) !== channels * 2 ||
      bytes.readUInt16LE(34) !== 16 || length <= 0 || length % (channels * 2) ||
      bytes.toString('latin1',start-8,start-4) !== 'data' || bytes.readUInt32LE(start-4) !== length) return;
  return {channels,rate,samples:bytes.subarray(start)};
}

function convert(input, output, format, codec) {
  const run = spawnSync(converter,['-f',format,'-d',codec,'--no-filler',input,output],
    {stdio:'ignore',timeout:30000});
  return run.status === 0;
}

/** Whether this Mac can read an Ogg file, and so can pack it as the AAC that iOS plays. */
export function readsOgg(file) {
  return process.platform === 'darwin' &&
    spawnSync('/usr/bin/afinfo',[path.resolve(file)],{stdio:'ignore',timeout:30000}).status === 0;
}

/**
 * Replaces a staged Ogg file, which the decoders of iOS refuse, with the same sound as AAC in an M4A file. It keeps
 * its length to the sample. Where this Mac cannot read the file it stays as it is, and the player leaves it silent.
 */
export async function packOgg(staged) {
  const file = path.resolve(staged);
  if (!readsOgg(file)) return false;
  const dir = await mkdtemp(path.join(path.dirname(file),'.audio-'));
  try {
    const output = path.join(dir,'audio.m4a'), head = (await readFile(file)).subarray(0,64);
    // The channels of Vorbis follow its name, and those of Opus the version after its own.
    const at = head.indexOf('vorbis'), channels = head[at < 0 ? head.indexOf('OpusHead') + 9 : at + 10];
    // A low sample rate does not take the bit rate; the encoder then chooses its own.
    for (const rate of [['-b',String(80000*(channels === 1 ? 1 : 2))],[]]) {
      const run = spawnSync(converter,['-f','m4af','-d','aac','-q','127',...rate,file,output],{stdio:'ignore',timeout:60000});
      if (run.status !== 0 || (await lstat(output)).size > limit) continue;
      await rename(output,file);
      return true;
    }
    return false;
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
}

// Only the staging copy is replaced. The original manifest size and digest
// identify the logical WAV, while these additional fields identify its CAF.
export async function packAudio(staged,measure) {
  if (process.platform !== 'darwin') return;
  const file = path.resolve(staged);
  const info = await lstat(file);
  if (!info.isFile() || info.size < 256 || info.size > limit) return;
  const input = await readFile(file);
  const original = pcm(input);
  if (!original) return;
  const dir = await mkdtemp(path.join(path.dirname(file),'.audio-'));
  try {
    const caf = path.join(dir,'audio.caf'), wav = path.join(dir,'check.wav');
    if (!convert(file,caf,'caff','alac')) return;
    const {size:storedBytes} = await lstat(caf);
    // Charge the added manifest fields as well as the container bytes.
    if (storedBytes < 52 || storedBytes + 192 >= info.size) return;
    const bytes = await readFile(caf);
    // Only emit the CAF description understood by the bounded range reader.
    if (bytes.toString('latin1',0,4) !== 'caff' || bytes.toString('latin1',8,12) !== 'desc' ||
        bytes.readDoubleBE(20) !== original.rate || bytes.toString('latin1',28,32) !== 'alac' ||
        bytes.readUInt32BE(32) !== 1 || bytes.readUInt32BE(40) !== 4096 ||
        bytes.readUInt32BE(44) !== original.channels || !convert(caf,wav,'WAVE','LEI16') ||
        (await lstat(wav)).size > info.size + 24) return;
    const check = pcm(await readFile(wav),true);
    if (!check || check.channels !== original.channels || check.rate !== original.rate ||
        !check.samples.equals(original.samples)) return;
    const storedSha256 = createHash('sha256').update(bytes).digest('hex');
    measure?.(input,bytes);
    await rename(caf,file);
    return {codec:'alac-caf-v1',storedBytes,storedSha256};
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
}
