// SPDX-License-Identifier: Apache-2.0
// Synthetic, dimensioned waves for a small renderer-independent experiment.
// This repeatable directional spectrum is a test signal, not a calibrated sea state.
const tau = 2 * Math.PI;
export const PATCH_METRES = 64;
export const WAVE_RMS = 0.28;
export const WIND_ANGLE = 0.35;
export const PEAK_METRES = 13;

export function spectrum({ size = 64, seed = 731, reversePower = 0.28 } = {}) {
  if (![8, 16, 32, 64, 128].includes(size)) throw new RangeError('size must be 8, 16, 32, 64 or 128');
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('expected a uint32 seed');
  if (!Number.isFinite(reversePower) || reversePower < 0 || reversePower > 1) throw new RangeError('reversePower');
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state + 0.5) / 4294967296;
  };
  // Real, imaginary, angular frequency and padding. The two travelling
  // components at k and -k are independent until evolution pairs them.
  const data = new Float32Array(size * size * 4);
  let energy = 0;
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      if ((!x && !z) || x === size / 2 || z === size / 2) continue;
      const i = 4 * (x + z * size);
      const kx = tau * (x < size / 2 ? x : x - size) / PATCH_METRES;
      const kz = tau * (z < size / 2 ? z : z - size) / PATCH_METRES;
      const k = Math.hypot(kx, kz), peak = tau / PEAK_METRES;
      const alignment = (kx * Math.cos(WIND_ANGLE) + kz * Math.sin(WIND_ANGLE)) / k;
      const direction = (0.04 + alignment ** 2) * (alignment >= 0 ? 1 : reversePower);
      const q = (peak / k) ** 4;
      const power = direction * q * Math.exp(-q - 0.03 * k * k);
      const magnitude = Math.sqrt(-power * Math.log(next())), phase = tau * next();
      data[i] = magnitude * Math.cos(phase);
      data[i + 1] = magnitude * Math.sin(phase);
      data[i + 2] = Math.sqrt(9.81 * k);
      energy += data[i] ** 2 + data[i + 1] ** 2;
    }
  }
  const multiplier = (size * size * WAVE_RMS) / Math.sqrt(2 * energy);
  for (let i = 0; i < data.length; i += 4) {
    data[i] *= multiplier;
    data[i + 1] *= multiplier;
  }
  return { size, seed, data };
}

/** CPU reference only. h(k,t) = a(k) exp(-i wt) + conjugate(a(-k) exp(-i wt)). */
export function evolved({ size, data }, time) {
  const out = new Float64Array(size * size * 2);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const i = 4 * (x + z * size);
      const j = 4 * (((size - x) % size) + ((size - z) % size) * size);
      const t = data[i + 2] * time, c = Math.cos(t), s = Math.sin(t);
      const ax = data[i] * c + data[i + 1] * s;
      const ay = data[i + 1] * c - data[i] * s;
      const bx = data[j] * c + data[j + 1] * s;
      const by = data[j + 1] * c - data[j] * s;
      out[i / 2] = ax + bx;
      out[i / 2 + 1] = ay - by;
    }
  }
  return out;
}

/** Direct 2D inverse DFT, kept deliberately separate from the two butterfly passes. */
export function directInverse(input, n) {
  if (![8, 16].includes(n) || input.length !== 2 * n * n) throw new RangeError('reference grid');
  const result = new Float64Array(n * n * 2);
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      let re = 0, im = 0;
      for (let v = 0; v < n; v++) {
        for (let u = 0; u < n; u++) {
          const i = 2 * (v * n + u), phase = tau * (x * u + z * v) / n;
          const c = Math.cos(phase), s = Math.sin(phase);
          re += input[i] * c - input[i + 1] * s;
          im += input[i + 1] * c + input[i] * s;
        }
      }
      const j = 2 * (z * n + x);
      result[j] = re / (n * n);
      result[j + 1] = im / (n * n);
    }
  }
  return result;
}

/** A CPU check of the index permutation, signs and normalisation used in the GPU experiment. */
export function butterflyInverse(input, n) {
  if (![8, 16, 32, 64, 128].includes(n) || input.length !== 2 * n * n) throw new RangeError('transform grid');
  const line = new Float64Array(n * 2), result = new Float64Array(n * n * 2);
  for (const vertical of [false, true]) {
    for (let group = 0; group < n; group++) {
      const index = x => 2 * (vertical ? x * n + group : group * n + x);
      const values = vertical ? result : input;
      for (let x = 0; x < n; x++) {
        let reversed = 0;
        for (let mask = 1; mask < n; mask <<= 1) reversed = reversed * 2 + ((x & mask) ? 1 : 0);
        line[2 * reversed] = values[index(x)];
        line[2 * reversed + 1] = values[index(x) + 1];
      }
      for (let span = 2; span <= n; span *= 2) {
        for (let lane = 0; lane < n / 2; lane++) {
          const sub = lane % (span / 2), a = 2 * (Math.floor(lane / (span / 2)) * span + sub), b = a + span;
          const angle = tau * sub / span, c = Math.cos(angle), s = Math.sin(angle);
          const x = line[b] * c - line[b + 1] * s, y = line[b] * s + line[b + 1] * c;
          line[b] = line[a] - x;
          line[b + 1] = line[a + 1] - y;
          line[a] += x;
          line[a + 1] += y;
        }
      }
      for (let x = 0; x < n; x++) {
        result[index(x)] = line[2 * x] / n;
        result[index(x) + 1] = line[2 * x + 1] / n;
      }
    }
  }
  return result;
}

export function errors(observed, expected) {
  if (observed.length !== expected.length || !observed.length || observed.length % 2) throw new RangeError('sample count');
  let maxHeightError = 0, maxImaginary = 0, squared = 0;
  for (let i = 0; i < observed.length; i += 2) {
    const error = observed[i] - expected[i];
    maxHeightError = Math.max(maxHeightError, Math.abs(error));
    maxImaginary = Math.max(maxImaginary, Math.abs(observed[i + 1]));
    squared += error ** 2;
  }
  return { maxHeightError, rmsHeightError: Math.sqrt(2 * squared / observed.length), maxImaginary };
}
