// SPDX-License-Identifier: Apache-2.0
// An offline tool for trusted local scene modules. Renderer setup and the native helper are both optional.
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import * as W from '@egret/engine/world3d';
import { canonicalTextBytes, samePhysicalPath } from './lib/file-identity.mjs';
import { mirrorRays, queryHardware, mirrorPixels } from './lib/world3d-rays.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function persist(directory, file, bytes) {
  writeFileSync(join(directory, file), bytes, { flag: 'wx' });
  return { file, bytes: bytes.byteLength, sha256: digest(bytes) };
}

/** Save maps in little-endian UV order. Only a newly created directory can receive an export. */
export function exportLighting(set, directory, helper) {
  const { root, options, receivers, mirror } = set;
  if (
    !(root instanceof W.Object3D) ||
    !Array.isArray(receivers) ||
    !receivers.length ||
    !Number.isInteger(options?.size) ||
    options.channel === 0
  )
    throw Error('expected a scene, receivers and size for UV1');
  const names = new Set(),
    seen = new Set();
  for (const { id, mesh } of receivers) {
    if (
      typeof id !== 'string' ||
      !/^[a-z][a-z0-9_-]{0,62}$/.test(id) ||
      names.has(id) ||
      !(mesh instanceof W.Mesh3D) ||
      seen.has(mesh)
    )
      throw Error('receiver identity');
    names.add(id);
    seen.add(mesh);
    let node = mesh;
    while (node.parent) node = node.parent;
    if (node !== root) throw Error('receiver outside the scene');
  }
  mkdirSync(directory);
  root.updateWorldMatrix();
  root.updateWorldMatrices();
  const manifest = { format: 'egret-light-v1', size: options.size, padding: options.padding ?? 2, maps: [] };
  for (const { id, mesh } of receivers) {
    const start = performance.now();
    const original = mesh.geometry;
    let receipt;
    const geometry = W.createLightMapGeometry3D(original, {
      size: options.size,
      padding: options.padding ?? 2,
      matrixWorld: mesh.matrixWorld
    });
    try {
      mesh.geometry = geometry;
      receipt = W.bakeLightMap3D(mesh, root, { ...options, channel: 1 });
      const { texture, coveredTexels, paddedTexels, triangleCount, rayCount } = receipt;
      const data = texture.source.data;
      const bytes = Buffer.alloc(data.length * 2);
      for (let i = 0; i < data.length; i++) bytes.writeUInt16LE(data[i], 2 * i);
      const map = persist(directory, 'light-' + id + '.rgba16f', bytes);
      manifest.maps.push({
        id,
        ...map,
        coveredTexels,
        paddedTexels,
        triangleCount,
        rayCount,
        durationMs: performance.now() - start
      });
    } finally {
      mesh.geometry = original;
      receipt?.texture.dispose();
      geometry.dispose();
    }
  }
  if (mirror) {
    const scene = W.captureRayScene3D(root, options);
    const rays = mirrorRays(mirror);
    const count = rays.length / 8;
    const cpu = Array.from({ length: count }, (_, i) => {
      const row = rays.subarray(i * 8, i * 8 + 8);
      return scene.intersect(row.subarray(0, 3), row.subarray(4, 7), row[7]);
    });
    const reference = mirrorPixels(scene, rays, cpu, mirror.camera[2]);
    const result = {
      status: 'not-requested',
      rays: count,
      columns: mirror.columns,
      rows: mirror.rows,
      hits: reference.count,
      behindCamera: reference.behind,
      cpu: persist(directory, 'mirror-cpu.rgba8', reference.pixels)
    };
    if (helper) {
      const { info, hits } = queryHardware(helper, scene, rays, directory);
      result.device = info;
      result.status = info.status;
      if (hits) {
        const actual = mirrorPixels(scene, rays, hits, mirror.camera[2]);
        result.native = persist(directory, 'mirror-dxr.rgba8', actual.pixels);
        result.hardwareHits = actual.count;
        result.hardwareBehindCamera = actual.behind;
        let hitMismatch = 0,
          differentPrimitive = 0,
          maxDistanceError = 0;
        for (let i = 0; i < count; i++) {
          if (!!cpu[i] !== !!hits[i]) hitMismatch++;
          else if (hits[i]) {
            if (cpu[i].triangle !== hits[i].triangle) differentPrimitive++;
            maxDistanceError = Math.max(maxDistanceError, Math.abs(cpu[i].distance - hits[i].distance));
          }
        }
        result.comparison = { hitMismatch, differentPrimitive, maxDistanceError };
      }
    }
    manifest.mirror = result;
  }
  persist(directory, 'manifest.json', canonicalTextBytes(JSON.stringify(manifest, null, 2) + '\n'));
  return manifest;
}

async function main(args) {
  const flags = new Map();
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    if (!['--scene', '--out', '--dxr'].includes(key) || flags.has(key) || !args[i + 1])
      throw Error('Usage: node tools/bake-world3d.mjs --scene <trusted.mjs> --out <new-dir> [--dxr <helper.exe>]');
    flags.set(key, args[i + 1]);
  }
  if (!flags.has('--out') || !flags.has('--scene')) throw Error('expected --scene and --out');
  const scene = realpathSync(flags.get('--scene'));
  const helper = flags.has('--dxr') ? realpathSync(flags.get('--dxr')) : undefined;
  const { createBakeScene3D } = await import(pathToFileURL(scene).href);
  const result = exportLighting(await createBakeScene3D(W), resolve(flags.get('--out')), helper);
  console.log(JSON.stringify({ sceneSha256: digest(readFileSync(scene)), ...result }));
}
if (process.argv[1] && samePhysicalPath(resolve(process.argv[1]), fileURLToPath(import.meta.url)))
  main(process.argv.slice(2)).catch(e => {
    console.error(e.stack);
    process.exitCode = 1;
  });
