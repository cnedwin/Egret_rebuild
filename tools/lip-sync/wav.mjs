// SPDX-License-Identifier: Apache-2.0
// Reads the samples of a WAV file: PCM of 8, 16, 24 or 32 bits or 32-bit float, any rate and channel count.

const text = (bytes, at) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
const LONGEST_SECONDS = 1800;

/** The file mixed to one channel, each sample from -1 to 1: `{ rate, samples }`. */
export function readWav(bytes) {
  if (bytes.length < 44 || text(bytes, 0) !== 'RIFF' || text(bytes, 8) !== 'WAVE')
    throw new Error('not a WAV file; convert the recording to WAV first');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let format, data;
  for (let at = 12; at + 8 <= bytes.length && !data; ) {
    const name = text(bytes, at),
      size = view.getUint32(at + 4, true),
      body = at + 8;
    if (name === 'fmt ' && size >= 16 && body + size <= bytes.length) {
      format = {
        // The extensible form keeps the real code at the start of its sub-format.
        code:
          view.getUint16(body, true) === 0xfffe && size >= 26
            ? view.getUint16(body + 24, true)
            : view.getUint16(body, true),
        channels: view.getUint16(body + 2, true),
        rate: view.getUint32(body + 4, true),
        bits: view.getUint16(body + 14, true)
      };
    }
    // A recorder that was cut off leaves a size of 0 or one past the end: take what is there.
    if (name === 'data')
      data = { at: body, size: size === 0 ? bytes.length - body : Math.min(size, bytes.length - body) };
    at = body + size + (size & 1);
  }
  if (!format) throw new Error('the WAV file has no "fmt " chunk');
  if (!data) throw new Error('the WAV file has no "data" chunk');
  const { code, channels, rate, bits } = format,
    float = code === 3 && bits === 32;
  if (!float && !(code === 1 && [8, 16, 24, 32].includes(bits)))
    throw new Error(`the WAV file is of kind ${code} with ${bits} bits; it must be PCM or 32-bit float`);
  // Telephone sound, at 8000 Hz, lacks the upper resonances the vowels are told apart by.
  if (channels < 1 || rate < 16000 || rate > 192000)
    throw new Error(
      `the WAV file has ${channels} channels at ${rate} Hz; it must have one or more at 16000 to 192000 Hz`
    );
  const wide = bits / 8,
    count = Math.floor(data.size / (wide * channels));
  if (count === 0) throw new Error('the WAV file has no samples');
  if (count / rate > LONGEST_SECONDS)
    throw new Error(`the WAV file is longer than ${LONGEST_SECONDS / 60} minutes; split it`);
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel++) {
      const at = data.at + (i * channels + channel) * wide;
      if (float) sum += view.getFloat32(at, true);
      else if (bits === 8) sum += (view.getUint8(at) - 128) / 128;
      else if (bits === 16) sum += view.getInt16(at, true) / 32768;
      else if (bits === 24) sum += (view.getUint16(at, true) | (view.getInt8(at + 2) << 16)) / 8388608;
      else sum += view.getInt32(at, true) / 2147483648;
    }
    const value = sum / channels;
    samples[i] = Number.isFinite(value) ? value : 0;
  }
  return { rate, samples };
}

/** A 16-bit WAV file of one channel, for tests and examples. */
export function writeWav(samples, rate) {
  const bytes = new Uint8Array(44 + samples.length * 2),
    view = new DataView(bytes.buffer);
  const name = (at, value) => [...value].forEach((letter, i) => (bytes[at + i] = letter.charCodeAt(0)));
  name(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  name(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  name(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((value, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, value)) * 32767, true));
  return bytes;
}
