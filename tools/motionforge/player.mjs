// SPDX-License-Identifier: Apache-2.0
// Plays a MotionForge rig in an Egret Engine 7 game through the engine's own Mesh2D, with MotionForge's evaluator:
// no Spine runtime. The engine module is passed in, so the same file serves the engine packages and Wing's bundle.
import { parseAtlas } from './lib/atlas.mjs';
import { createRig } from './lib/pose.mjs';

const MATERIAL = { normal: 'normal', additive: 'add-accumulate', multiply: 'multiply-factor', screen: 'screen' };
let pageTypes = 0;

/** A rig and its atlas pages, from its skeleton JSON and atlas text. */
export function createMotionForgeRig(skeleton, atlasText) {
  const atlas = parseAtlas(atlasText);
  return { rig: createRig(skeleton, atlas), pages: atlas.pages };
}

/** Straight RGBA pixels of an image URL, decoded by the browser. */
async function pixelsOf(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('MotionForge page ' + url + ': HTTP ' + response.status);
  const bitmap = await createImageBitmap(await response.blob(), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none'
  });
  const canvas =
    typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(bitmap.width, bitmap.height)
      : Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, pixels: new Uint8Array(data.buffer.slice(0)) };
}

/**
 * Mounts a rig under `parent` and returns its controller.
 * @param {{egret: object, engine: object, parent: object, asset: {rig: object, pages: object[]},
 *   pageUrl: (name: string) => string,
 *   filter?: 'linear'|'nearest'}} options - `egret` is the engine module (Mesh2D, textures, assets…).
 * @returns {Promise<{node: object, clips: string[], play(name: string, options?: {loop?: boolean, mix?: number}): void,
 *   update(seconds: number): object[], readonly clip: string|null, readonly time: number, dispose(): void}>}
 *   `update` advances time and redraws, returning the events passed; `node` takes position, scale and facing.
 */
export async function mountMotionForgeRig({ egret, engine, parent, asset, pageUrl, filter = 'linear' }) {
  const { rig, pages } = asset;
  const leases = [];
  try {
    for (const page of pages) {
      const image = await pixelsOf(pageUrl(page.name));
      const texture = egret.createTexture(egret.createImageData2D(image));
      const type = egret.createAssetType('motionforge-page-' + ++pageTypes, value => egret.isTexture(value));
      engine.assets.register(type, { load: async () => texture, dispose: value => value.dispose() });
      leases.push(await engine.assets.acquire(egret.createAssetRef(type, 'page')));
    }
  } catch (error) {
    for (const lease of leases) lease.release();
    throw error;
  }
  const node = new egret.DisplayObjectContainer();
  parent.addChild(node);
  const materials = new Map();
  const material = blend => {
    if (!materials.has(blend))
      materials.set(
        blend,
        egret.createSharedMaterial2D({ blend: MATERIAL[blend] ?? 'normal', filter, samplingDomain: 'page' })
      );
    return materials.get(blend);
  };
  let bindings = [],
    shape = '';
  let clip = null,
    time = 0,
    loop = true,
    fading = null,
    disposed = false;
  const clips = rig.animations.map(animation => animation.name);
  const duration = name => rig.animations.find(animation => animation.name === name)?.duration ?? 0;
  const geometry = draw => {
    const count = draw.positions.length / 2;
    const positions = new Float32Array(draw.positions.length);
    // The drawing's y points down; Spine's up.
    for (let i = 0; i < positions.length; i += 2) {
      positions[i] = draw.positions[i];
      positions[i + 1] = -draw.positions[i + 1];
    }
    const light = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) light.set(draw.color, i * 4);
    return egret.createSharedGeometry2D({
      positions,
      uvs: draw.uvs,
      lightColors: light,
      darkColors: new Float32Array(count * 3),
      indices: draw.triangles
    });
  };
  const draw = () => {
    const local = clip === null ? 0 : loop ? time % Math.max(duration(clip), 1e-6) : Math.min(time, duration(clip));
    const options = clip === null ? {} : { animation: clip, time: local };
    if (fading)
      options.mix = { animation: fading.to, time: fading.time, alpha: Math.min(1, fading.elapsed / fading.length) };
    const pose = rig.pose(options);
    const key = pose.draws.map(item => item.page + ':' + item.blend + ':' + item.triangles.length).join('|');
    if (key === shape) {
      pose.draws.forEach((item, i) => bindings[i].prepare(leases[item.page], geometry(item)).commit());
      return;
    }
    for (const binding of bindings) binding.dispose();
    bindings = pose.draws.map(item => {
      const binding = egret.Mesh2D.createBinding(leases[item.page], geometry(item));
      binding.node.sharedMaterial = material(item.blend);
      node.addChild(binding.node);
      return binding;
    });
    shape = key;
  };
  draw();
  return {
    node,
    clips,
    get clip() {
      return clip;
    },
    get time() {
      return time;
    },
    /** Plays a clip, crossfading from the current one over `mix` seconds. Playing the current clip again does nothing. */
    play(name, { loop: repeat = true, mix = 0.12 } = {}) {
      if (disposed) throw new Error('MotionForge: the rig is disposed');
      if (!clips.includes(name)) throw new Error('MotionForge: no clip ' + name);
      if (name === clip && repeat === loop) return;
      if (clip !== null && mix > 0) fading = { to: name, time: 0, elapsed: 0, length: mix, from: clip, loop: repeat };
      else {
        clip = name;
        time = 0;
        loop = repeat;
        fading = null;
      }
    },
    update(seconds) {
      if (disposed || !(seconds >= 0)) return [];
      const events = [];
      if (clip !== null) {
        const before = time,
          length = duration(clip);
        time += seconds;
        const from = loop ? before % Math.max(length, 1e-6) : Math.min(before, length);
        const to = loop ? time % Math.max(length, 1e-6) : Math.min(time, length);
        if (to !== from) events.push(...rig.events({ animation: clip, from, to, loop: loop && to < from }));
      }
      if (fading) {
        fading.elapsed += seconds;
        fading.time += seconds;
        if (fading.elapsed >= fading.length) {
          clip = fading.to;
          time = fading.time;
          loop = fading.loop;
          fading = null;
        }
      }
      draw();
      return events;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const binding of bindings) binding.dispose();
      bindings = [];
      node.parent?.removeChild(node);
      node.dispose();
      for (const lease of leases) lease.release();
    }
  };
}
