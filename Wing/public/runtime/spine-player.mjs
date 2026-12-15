// SPDX-License-Identifier: Apache-2.0
// Plays a Spine 4.3 skeleton in a Wing game with the official Spine runtime. Spine Core 4.3.13, the unmodified file
// Esoteric Software publishes, reads the export, runs its animations, constraints and physics, and makes the draw
// commands, clipping, sequences and two-colour tint included. This module only copies those commands into the
// engine's Mesh2D, as @egret/spine does. The Spine Runtimes are licensed by Esoteric Software under the Spine Runtimes
// License Agreement, which a game carries beside the runtime as vendor/spine/LICENSE: a game that ships them needs a
// Spine Editor licence.
import * as spine from '../vendor/spine/spine-core-4.3.13.min.mjs';

/** The version of the official runtime this module plays with. */
export const SPINE_RUNTIME = '4.3.13';
const BLEND = new Map([
  [spine.BlendMode.Normal, 'normal'],
  [spine.BlendMode.Additive, 'add-accumulate'],
  [spine.BlendMode.Multiply, 'multiply-factor'],
  [spine.BlendMode.Screen, 'screen']
]);
let pageTypes = 0;

/** A page the runtime refers to by its place in the atlas; the pixels live in the engine. */
class PageTexture extends spine.Texture {
  constructor(index, width, height) {
    super({ width, height });
    this.index = index;
  }
  setFilters() {}
  setWraps() {}
  dispose() {}
}

/** Whether an export is one this module plays: Spine 4.3 data, as the editor writes it. */
export function playsSpineData(skeleton) {
  return /^4\.3\./.test(String(skeleton?.skeleton?.spine ?? ''));
}

/** Straight RGBA pixels of an image URL, decoded by the browser; a premultiplied page is straightened. */
async function pixelsOf(url, premultiplied) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Spine page ' + url + ': HTTP ' + response.status);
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
  const pixels = new Uint8Array(data.buffer.slice(0));
  // As @egret/spine draws a premultiplied page: from a straight copy, alpha zero becoming transparent black.
  if (premultiplied)
    for (let i = 0; i + 3 < pixels.length; i += 4) {
      const alpha = pixels[i + 3];
      if (alpha === 255) continue;
      if (alpha === 0) pixels[i] = pixels[i + 1] = pixels[i + 2] = 0;
      else for (let k = 0; k < 3; k++) pixels[i + k] = Math.min(255, Math.round((pixels[i + k] * 255) / alpha));
    }
  return { width: canvas.width, height: canvas.height, pixels };
}

/**
 * Loads a Spine 4.3 skeleton with the official runtime and mounts it under `parent`.
 * @param {{egret: object, engine: object, parent: object, skeleton: object, atlasText: string,
 *   pageUrl: (name: string) => string, mix?: number}} options - `egret` is the engine module, `skeleton` the export's
 *   JSON, `pageUrl` the address of an atlas page by its name, `mix` the default crossfade in seconds.
 * @returns {Promise<{node: object, clips: string[], play(name: string, options?: {loop?: boolean, mix?: number}): void,
 *   update(seconds: number): object[], readonly clip: string|null, readonly time: number, dispose(): void}>}
 *   `update` advances the runtime and redraws, returning the events it fired; `node` takes position, scale and facing.
 */
export async function mountSpine({ egret, engine, parent, skeleton: json, atlasText, pageUrl, mix = 0.12 }) {
  if (!playsSpineData(json)) throw new Error('Spine: this runtime plays Spine 4.3 exports');
  const atlas = new spine.TextureAtlas(atlasText);
  const leases = [];
  try {
    for (const [index, page] of atlas.pages.entries()) {
      const image = await pixelsOf(pageUrl(page.name), page.pma);
      page.setTexture(new PageTexture(index, image.width, image.height));
      const texture = egret.createTexture(egret.createImageData2D(image));
      const type = egret.createAssetType('wing-spine-page-' + ++pageTypes, value => egret.isTexture(value));
      engine.assets.register(type, { load: async () => texture, dispose: value => value.dispose() });
      leases.push(await engine.assets.acquire(egret.createAssetRef(type, 'page')));
    }
  } catch (error) {
    for (const lease of leases) lease.release();
    throw error;
  }
  let data;
  try {
    data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(json);
  } catch (error) {
    for (const lease of leases) lease.release();
    throw error;
  }
  const skeleton = new spine.Skeleton(data);
  skeleton.setupPose();
  skeleton.updateWorldTransform(spine.Physics.reset);
  const stateData = new spine.AnimationStateData(data);
  stateData.defaultMix = mix;
  const state = new spine.AnimationState(stateData);
  let fired = [];
  state.addListener({
    event: (entry, event) =>
      fired.push({
        name: event.data.name,
        clip: entry.animation?.name ?? null,
        time: event.time,
        int: event.intValue,
        float: event.floatValue,
        string: event.stringValue
      })
  });
  const renderer = new spine.SkeletonRendererCore();
  const node = new egret.DisplayObjectContainer();
  parent.addChild(node);
  const materials = new Map();
  const material = (blend, filter) => {
    const key = blend + ':' + filter;
    if (!materials.has(key))
      materials.set(key, egret.createSharedMaterial2D({ blend, filter, samplingDomain: 'page' }));
    return materials.get(key);
  };
  let bindings = [],
    shape = '',
    clip = null,
    loop = true,
    current = null,
    disposed = false;
  const clips = data.animations.map(animation => animation.name);

  const geometry = command => {
    const n = command.numVertices;
    const positions = new Float32Array(n * 2),
      lightColors = new Float32Array(n * 4),
      darkColors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      // Spine's y points up and the engine's down.
      positions[i * 2] = command.positions[i * 2];
      positions[i * 2 + 1] = -command.positions[i * 2 + 1];
      const light = command.colors[i],
        dark = command.darkColors[i];
      lightColors.set(
        [((light >>> 16) & 255) / 255, ((light >>> 8) & 255) / 255, (light & 255) / 255, (light >>> 24) / 255],
        i * 4
      );
      darkColors.set([((dark >>> 16) & 255) / 255, ((dark >>> 8) & 255) / 255, (dark & 255) / 255], i * 3);
    }
    return egret.createSharedGeometry2D({
      positions,
      uvs: command.uvs,
      lightColors,
      darkColors,
      indices: command.indices
    });
  };
  const draw = () => {
    const rows = [];
    for (let command = renderer.render(skeleton, false, undefined, 2); command; command = command.next) {
      const page = atlas.pages[command.texture?.index];
      const blend = BLEND.get(command.blendMode);
      if (!page || !blend) throw new Error('Spine: a draw names no page of the atlas or an unknown blend');
      const filter = page.minFilter === spine.TextureFilter.Nearest ? 'nearest' : 'linear';
      rows.push({
        page: command.texture.index,
        key: command.texture.index + ':' + blend + ':' + filter + ':' + command.numIndices,
        material: material(blend, filter),
        geometry: geometry(command)
      });
    }
    const key = rows.map(row => row.key).join('|');
    if (key === shape) {
      rows.forEach((row, i) => bindings[i].prepare(leases[row.page], row.geometry).commit());
      return;
    }
    for (const binding of bindings) binding.dispose();
    bindings = rows.map(row => {
      const binding = egret.Mesh2D.createBinding(leases[row.page], row.geometry);
      binding.node.sharedMaterial = row.material;
      node.addChild(binding.node);
      return binding;
    });
    shape = key;
  };
  draw();
  return {
    node,
    clips,
    get complete() {
      return !loop && !!current && current.trackTime >= current.animation.duration;
    },
    get clip() {
      return clip;
    },
    get time() {
      return current?.trackTime ?? 0;
    },
    /** Plays a clip, crossfading from the current one over `mix` seconds. Playing the current clip again does nothing. */
    play(name, { loop: repeat = true, mix: fade = mix, restart = false } = {}) {
      if (disposed) throw new Error('Spine: the skeleton is disposed');
      if (!clips.includes(name)) throw new Error('Spine: no clip ' + name);
      if (!restart && name === clip && repeat === loop) return;
      const previous = clip;
      current = state.setAnimation(0, name, repeat);
      current.mixDuration = previous === null ? 0 : fade;
      clip = name;
      loop = repeat;
    },
    update(seconds) {
      if (disposed || !(seconds >= 0)) return [];
      fired = [];
      state.update(seconds);
      state.apply(skeleton);
      skeleton.update(seconds);
      skeleton.updateWorldTransform(spine.Physics.update);
      draw();
      return fired;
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
