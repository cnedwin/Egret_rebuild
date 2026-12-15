// SPDX-License-Identifier: Apache-2.0
// A host-neutral rig has no GPU state. Only this adapter owns leases and Mesh2D bindings.
import { createBonesRig, createBonesPlayer } from './egret-bones.mjs';

const pagesByEngine = new WeakMap();
const blends = new Map([
  ['normal', 'normal'],
  ['additive', 'add-accumulate'],
  ['multiply', 'multiply-factor'],
  ['screen', 'screen']
]);

async function pixels(url, width, height, pma) {
  const reply = await fetch(url);
  if (!reply.ok) throw new Error('Bones atlas HTTP ' + reply.status);
  const blob = reply.blob ? await reply.blob() : new Blob([await reply.arrayBuffer()], { type: 'image/png' });
  const image = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  try {
    if (image.width !== width || image.height !== height) throw new Error('Bones atlas size mismatch');
    let data = image.data;
    if (!data) {
      const surface =
        typeof OffscreenCanvas === 'function'
          ? new OffscreenCanvas(width, height)
          : Object.assign(document.createElement('canvas'), { width, height });
      const context = surface.getContext('2d', { willReadFrequently: true });
      context.drawImage(image._img ?? image, 0, 0);
      data = context.getImageData(0, 0, width, height).data;
    }
    const pixels = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (pma)
      for (let i = 0; i < pixels.length; i += 4) {
        const alpha = pixels[i + 3];
        for (let k = 0; k < 3; k++)
          pixels[i + k] = alpha ? Math.min(255, Math.round((pixels[i + k] * 255) / alpha)) : 0;
      }
    return { width, height, pixels };
  } finally {
    image.close?.();
  }
}

function pageLease(engine, egret, page, url) {
  if (typeof url !== 'string' || !url) throw new Error('Missing bones page ' + page.name);
  let type = pagesByEngine.get(engine);
  if (!type) {
    type = egret.createAssetType('wing-egret-bones', value => egret.isTexture(value));
    engine.assets.register(type, {
      async load(ref) {
        const bytes = await pixels(...JSON.parse(ref.id));
        return egret.createTexture(egret.createImageData2D(bytes));
      },
      dispose: texture => texture.dispose()
    });
    pagesByEngine.set(engine, type);
  }
  return engine.assets.acquire(egret.createAssetRef(type, JSON.stringify([url, page.width, page.height, page.pma])));
}

// Combine only adjacent compatible draws. Reordering transparent slots changes the character.
function batches(draws) {
  const rows = [];
  for (const draw of draws) {
    let row = rows.at(-1);
    if (!row || row.page !== draw.page || row.blend !== draw.blend || row.count + draw.vertexCount > 65536) {
      row = { page: draw.page, blend: draw.blend, count: 0, size: 0, draws: [] };
      rows.push(row);
    }
    row.draws.push(draw);
    row.count += draw.vertexCount;
    row.size += draw.triangles.length;
  }
  return rows;
}

function geometry(egret, row) {
  const positions = new Float32Array(row.count * 2),
    uvs = new Float32Array(row.count * 2);
  const lightColors = new Float32Array(row.count * 4),
    indices = new Uint16Array(row.size);
  let offset = 0,
    index = 0;
  for (const draw of row.draws) {
    uvs.set(draw.uvs, offset * 2);
    for (let i = 0; i < draw.vertexCount; i++) {
      const dest = offset + i;
      positions[dest * 2] = draw.positions[i * 2];
      positions[dest * 2 + 1] = -draw.positions[i * 2 + 1];
      lightColors.set(draw.color, dest * 4);
    }
    for (const n of draw.triangles) indices[index++] = n + offset;
    offset += draw.vertexCount;
  }
  return egret.createSharedGeometry2D({
    positions,
    uvs,
    indices,
    lightColors,
    darkColors: new Float32Array(row.count * 3)
  });
}

export async function mountBones({ egret, engine, nativeTextures, parent, skeleton, atlasText, pageUrl, initialize }) {
  const rig = createBonesRig(skeleton, atlasText);
  const actor = createBonesPlayer(rig);
  const leases = [],
    bindings = [],
    materials = new Map();
  const node = new egret.DisplayObjectContainer();
  let closed = false,
    shape;
  function clear() {
    for (const binding of bindings) binding.dispose();
    bindings.length = 0;
  }
  function dispose() {
    if (closed) return;
    closed = true;
    actor.dispose();
    try {
      clear();
      if (!node.isDisposed) {
        node.parent?.removeChild(node);
        node.dispose();
      }
    } finally {
      for (const lease of leases) lease.release();
    }
  }
  function draw() {
    const rows = batches(actor.pose().draws);
    const next = rows.map(row => row.page + ':' + row.blend).join('|');
    if (next !== shape) {
      clear();
      shape = next;
    }
    for (const [i, row] of rows.entries()) {
      const lease = leases[row.page],
        data = geometry(egret, row);
      if (bindings[i]) {
        bindings[i].prepare(lease, data).commit();
      } else {
        const binding = egret.Mesh2D.createBinding(lease, data);
        bindings.push(binding);
        const filter = rig.pages[row.page].filter[0] === 'Nearest' ? 'nearest' : 'linear';
        const key = row.blend + filter;
        if (!materials.has(key))
          materials.set(
            key,
            egret.createSharedMaterial2D({ blend: blends.get(row.blend), filter, samplingDomain: 'page' })
          );
        binding.node.sharedMaterial = materials.get(key);
        node.addChild(binding.node);
      }
    }
  }
  try {
    for (const page of rig.pages) {
      const url = pageUrl(page.name);
      // RSDK must assign a physical project page as well as a logical texture lease.
      if (nativeTextures && !page.pma) leases.push(await nativeTextures.loadTexture(url));
      else if (nativeTextures) {
        const image = await pixels(url, page.width, page.height, true);
        leases.push(await nativeTextures.textureFromPixels(image.width, image.height, image.pixels));
      } else leases.push(await pageLease(engine, egret, page, url));
    }
    initialize?.(actor);
    draw();
    parent.addChild(node);
    return {
      node,
      clips: actor.clips,
      play: actor.play,
      setSkin: actor.setSkin,
      setAttachment: actor.setAttachment,
      setExpression: actor.setExpression,
      dispose,
      get complete() {
        return actor.complete;
      },
      get clip() {
        return actor.clip;
      },
      update(dt) {
        if (closed) return [];
        const events = actor.update(dt);
        draw();
        return events;
      }
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
