// SPDX-License-Identifier: Apache-2.0
import { Worker, parentPort, workerData } from 'node:worker_threads';
import { cachedModelLevel, compileModelLevel, maxModelBytes } from './model-lod.mjs';

// Use Wing's own public SDK only. A game's downloaded engine never executes in the build.
if (parentPort && workerData?.kind === 'wing-model-level') {
  const kit = await import('../vendor/egret3d/egret3d.mjs');
  parentPort.postMessage(compileModelLevel(workerData.bytes, kit, workerData.sha));
}

let busy = 0;
async function build(bytes, sha) {
  if (busy >= 2) throw new Error('Model workers busy');
  const job = new Worker(new URL(import.meta.url), {
    workerData: { kind: 'wing-model-level', bytes, sha },
    execArgv: []
  });
  busy++;
  let timeout;
  try {
    return await new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Model preparation timed out')), 4000);
      job.once('message', resolve);
      job.once('error', reject);
      job.once('exit', () => reject(new Error('Model worker stopped')));
    });
  } finally {
    clearTimeout(timeout);
    await job.terminate();
    busy--;
  }
}

// Both boot routes and playable export supply only their already authorized GLBs.
// Keep a bounded amount of extra JSON in one page, even for repeated slots.
export async function slotLevels(slots, read) {
  let budget = 512 * 1024,
    remaining = 6;
  const levels = [];
  for (const [id, url] of Object.entries(slots)) {
    if (typeof url !== 'string' || !(url.startsWith('data:model/gltf-binary;') || /\.glb(?:[?#]|$)/i.test(url)))
      continue;
    try {
      const bytes = read(id, url);
      if (!bytes || bytes.length > maxModelBytes) continue;
      const level = await cachedModelLevel(bytes, 'wing-base64', sha => build(bytes, sha));
      if (level) {
        const size = Buffer.byteLength(JSON.stringify([id, level])) + 1;
        if (size <= budget) {
          levels.push([id, level]);
          budget -= size;
        }
      }
    } catch {
      // Access or preparation failed. The existing loader still owns the source URL.
    }
    if (--remaining === 0) break;
  }
  return levels.length ? { modelLevels: levels } : {};
}
