// SPDX-License-Identifier: Apache-2.0
// One static world-space snapshot and a bounded batch of rays. The native helper never owns live engine objects.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const maxCount = 1048576;
const validCount = n => Number.isInteger(n) && n > 0 && n <= maxCount;

/** EGR1 stores triangles then rays as little-endian float32. Directions are normalised by the caller. */
export function encodeRayQueries(positions, rays) {
  const triangles = positions.length / 9,
    count = rays.length / 8;
  if (!validCount(triangles) || !validCount(count)) throw Error('ray batch size');
  const bytes = Buffer.alloc(16 + 4 * (positions.length + rays.length));
  bytes.write('EGR1');
  bytes.writeUInt32LE(triangles, 4);
  bytes.writeUInt32LE(count, 8);
  let offset = 16;
  for (const array of [positions, rays])
    for (const v of array) {
      if (!Number.isFinite(v) || Math.abs(v) > 1e9) throw Error('ray data outside range');
      bytes.writeFloatLE(v, offset);
      offset += 4;
    }
  for (let i = 0; i < rays.length; i += 8) {
    if (
      rays[i + 3] < 0 ||
      rays[i + 3] >= rays[i + 7] ||
      Math.abs(Math.hypot(rays[i + 4], rays[i + 5], rays[i + 6]) - 1) > 0.0001
    )
      throw Error('ray direction or reach');
  }
  return bytes;
}

/** No partial or cross-snapshot readback. Misses use the sentinel and three zero floats. */
export function readRayHits(bytes, triangles, rays) {
  const n = rays.length / 8;
  if (
    !validCount(n) ||
    !validCount(triangles) ||
    bytes.length !== (n + 1) * 16 ||
    bytes.toString('ascii', 0, 4) !== 'EGH1' ||
    bytes.readUInt32LE(4) !== triangles ||
    bytes.readUInt32LE(8) !== n ||
    bytes.readUInt32LE(12) !== 0
  )
    throw Error('invalid ray response');
  const hits = [];
  for (let i = 0; i < n; i++) {
    const off = 16 + 16 * i;
    const triangle = bytes.readUInt32LE(off),
      distance = bytes.readFloatLE(off + 4);
    const u = bytes.readFloatLE(off + 8),
      v = bytes.readFloatLE(off + 12);
    if (triangle === 0xffffffff) {
      if (distance !== 0 || u !== 0 || v !== 0) throw Error('invalid miss');
      hits.push(undefined);
    } else {
      if (
        triangle >= triangles ||
        !(distance >= rays[8 * i + 3] && distance <= rays[8 * i + 7]) ||
        !(u >= -1e-5 && v >= -1e-5 && u + v <= 1.00001)
      )
        throw Error('invalid intersection');
      hits.push({ triangle, distance, u, v });
    }
  }
  return hits;
}

export function queryHardware(helper, scene, rays, directory) {
  const input = join(directory, 'rays.bin'),
    output = join(directory, 'hits.bin');
  writeFileSync(input, encodeRayQueries(scene.positions, rays), { flag: 'wx' });
  const processResult = spawnSync(helper, ['--input', input, '--output', output], {
    timeout: 60000,
    encoding: 'utf8',
    windowsHide: true
  });
  if (processResult.error) throw processResult.error;
  const info = JSON.parse(processResult.stdout);
  if (processResult.status === 2 && info.status === 'unavailable') return { info };
  if (processResult.status !== 0 || info.status !== 'ready')
    throw Error('ray query failed: ' + processResult.stdout.slice(0, 500));
  return { info, hits: readRayHits(readFileSync(output), scene.positions.length / 9, rays) };
}

// A fixed planar mirror perpendicular to Z. One reflected ray per texel.
// Keep the CPU reference as an independent check, never as evidence of hardware support.
export function mirrorRays({ camera, center, width, height, columns, rows, reach }) {
  if (
    ![columns, rows].every(validCount) ||
    !validCount(columns * rows) ||
    ![width, height, reach].every(n => Number.isFinite(n) && n > 0) ||
    ![camera, center].every(p => p.length === 3 && p.every(Number.isFinite)) ||
    !(camera[2] > center[2])
  )
    throw Error('invalid mirror');
  const rays = new Float32Array(8 * columns * rows);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const x = center[0] + width * ((i + 0.5) / columns - 0.5);
      const y = center[1] + height * ((j + 0.5) / rows - 0.5);
      const a = x - camera[0],
        b = y - camera[1],
        c = camera[2] - center[2];
      const length = Math.hypot(a, b, c);
      rays.set([x, y, center[2], 1e-5, a / length, b / length, c / length, reach], 8 * (j * columns + i));
    }
  return rays;
}

/** Shade the first surface with its diffuse colour and a directional key. No material or light is evaluated on DXR. */
export function mirrorPixels(scene, rays, hits, cameraZ) {
  let count = 0,
    behind = 0;
  const pixels = new Uint8Array(hits.length * 4);
  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    let rgb = [0.24, 0.39, 0.56];
    if (hit) {
      count++;
      if (rays[8 * i + 2] + hit.distance * rays[8 * i + 6] > cameraZ) behind++;
      const p = scene.positions,
        o = hit.triangle * 9;
      const a = p[o + 3] - p[o],
        b = p[o + 4] - p[o + 1],
        c = p[o + 5] - p[o + 2];
      const d = p[o + 6] - p[o],
        e = p[o + 7] - p[o + 1],
        f = p[o + 8] - p[o + 2];
      const x = b * f - c * e,
        y = c * d - a * f,
        z = a * e - b * d;
      const light = 0.27 + 0.73 * Math.max(0, (0.48 * x + 0.8 * y - 0.36 * z) / (Math.hypot(x, y, z) || 1));
      rgb = [0, 1, 2].map(k => scene.albedo[3 * hit.triangle + k] * light);
    }
    for (let k = 0; k < 3; k++) pixels[i * 4 + k] = Math.round(Math.min(1, rgb[k]) * 255);
    pixels[4 * i + 3] = 255;
  }
  return { pixels, count, behind };
}
