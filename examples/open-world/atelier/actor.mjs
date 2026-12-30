// SPDX-License-Identifier: Apache-2.0
// A playable rig assembled exclusively with the public World3D API. The scene,
// clock, worker factory, placement and any narration audio belong to the caller.
import { atelierRig, createFigure } from '../kit/figure.mjs';
import { tailor, weave } from '../wardrobe.mjs';
import { design } from './sculpt.mjs';
import { makeIdentity, shapeFace } from './identity.mjs';
import { createActions } from './actions.mjs';
import { addTrim } from './trim.mjs';
import { checkPortraitMaps, wardrobe } from './looks.mjs';
import { motion } from './motion.mjs';
import { createActorStream } from './stream.mjs';

function cleanup(...steps) {
  const errors = [];
  for (const step of steps)
    try {
      step();
    } catch (error) {
      errors.push(error);
    }
  if (errors.length) {
    let cause = errors[0];
    while (cause instanceof AggregateError && cause.errors?.length && cause !== cause.errors[0])
      cause = cause.errors[0];
    throw new AggregateError(errors, 'Actor cleanup: ' + String(cause), { cause });
  }
}
// A throwing resource observer must not prevent the rest of this privately
// owned rig from being retired. Shared resources are handled by the engine.
function retire(W, object) {
  const owned = new Set();
  object.traverse(node => {
    if (node instanceof W.Mesh3D) {
      owned.add(node.geometry);
      owned.add(node.material);
    }
  });
  try {
    W.disposeSubtree3D(object);
  } catch (error) {
    const errors = [error];
    for (const r of owned)
      if (!r.isDisposed)
        try {
          r.dispose();
        } catch (next) {
          errors.push(next);
        }
    throw new AggregateError(errors, 'Actor resources');
  } finally {
    object.removeFromParent();
  }
}
const jacket = [0x336561, 0x832234, 0x36596b, 0x33292f];
function rig(W, recipe, detailed, prepared) {
  const { id, shape } = recipe;
  return createFigure(
    W,
    { cloth: {} },
    {
      shape,
      ...(detailed ? atelierRig : { headless: false, triangles: 6800, bones: 64 }),
      prepared,
      skin: design(id).skin,
      coat: jacket[id],
      boots: 0x362430,
      trousers: 0x28303a
    }
  );
}
function proxy(W, recipe) {
  const figure = rig(W, recipe, false);
  let live = true,
    time = 0;
  return {
    recipe,
    object: figure.object,
    quality: 'far',
    figure,
    update(dt) {
      if (live) {
        time += dt;
        figure.update(time);
      }
    },
    dispose() {
      if (live) {
        live = false;
        retire(W, figure.object);
      }
    }
  };
}

function portrait(W, figure, job) {
  const p = shapeFace(design(job.recipe.id), job.recipe.face),
    materials = [],
    poses = [],
    gems = [],
    images = {};
  const b = figure.bones;
  // Eye-plane anchor and collar anchor coincide in bind pose. Only the upper
  // neck follows the skull, while the lower rings follow the chest.
  const anchor = (parent, y, z) => parent.addChild(new W.Object3D()).setPosition(0, y, z).setScale(0.001, 0.001, 0.001);
  const { headScale, eyeDrop } = job;
  // One similarity transform for skull, face, eyes, hair, earrings and all morphs.
  const pivot = anchor(b.head, 0.109 - eyeDrop / 1000, -0.01);
  const unit = headScale / 1000;
  pivot.setScale(unit, unit, unit);
  const yoke = anchor(b.spine3, figure.measurements.height - 0.116 - b.spine3.getWorldPosition()[1], 0);
  const hair = pivot.addChild(new W.Object3D());
  const tips = hair.addChild(new W.Object3D()).setPosition(0, -74, 0);
  const tresses = new W.Skeleton3D([hair, tips]);
  const scalp = pivot.addChild(new W.Object3D());
  const detail = yoke.addChild(new W.Object3D());
  const skin = new W.Skeleton3D([pivot, yoke]);
  const tunic = new W.Skeleton3D([yoke, b.spine2, b.spine1, b.hips]);
  for (const [key, image] of Object.entries(job.images)) images[key] = new W.Texture3D(image, { colorSpace: 'linear' });
  const appearance = wardrobe(W, p, materials, images);
  function add(group, root, role) {
    for (const { data, m, targets } of group.meshes) {
      const geo = W.createGeometry3D(data);
      const material = appearance(role, m, !!data.colors);
      const mesh = root.addChild(new W.Mesh3D(geo, material));
      if (role === 'hair' && material.kind === 'hair') {
        const n = data.positions.length / 3;
        const idx = new Uint16Array(n * 4),
          weights = new Float32Array(n * 4);
        let flexible = false;
        for (let i = 0; i < n; i++) {
          const h = -data.positions[3 * i + 1];
          const t = Math.min(1, Math.max(0, (h - 72) / 145)),
            weight = t * t * (3 - 2 * t);
          flexible ||= weight > 0;
          idx[4 * i + 1] = 1;
          weights[4 * i] = 1 - weight;
          weights[4 * i + 1] = weight;
        }
        if (flexible) {
          geo.setAttribute('joints', new W.Attribute3D(idx, 4));
          geo.setAttribute('weights', new W.Attribute3D(weights, 4));
          mesh.bind(tresses);
        }
      }
      if (role === 'body') {
        const vertices = data.positions.length / 3,
          idx = new Uint16Array(4 * vertices),
          weights = new Float32Array(idx.length);
        const levels = [0, b.spine2, b.spine1, b.hips].map(n =>
          n ? (figure.measurements.height - 0.116 - n.getWorldPosition()[1]) * 1000 : 340
        );
        for (let i = 0; i < vertices; i++) {
          const d = -data.positions[i * 3 + 1];
          let j = 0;
          while (j < 2 && d > levels[j + 1]) j++;
          const t = Math.min(1, Math.max(0, (d - levels[j]) / (levels[j + 1] - levels[j])));
          idx[4 * i] = j;
          idx[4 * i + 1] = j + 1;
          weights[4 * i] = 1 - t;
          weights[4 * i + 1] = t;
        }
        geo.setAttribute('joints', new W.Attribute3D(idx, 4));
        geo.setAttribute('weights', new W.Attribute3D(weights, 4));
        mesh.bind(tunic);
      }
      if (data.joints) {
        geo.setAttribute('joints', new W.Attribute3D(data.joints, 4));
        geo.setAttribute('weights', new W.Attribute3D(data.weights, 4));
        mesh.bind(skin);
      }
      if (targets.length) {
        geo.setMorphTargets(targets);
        mesh.syncMorphWeights();
        poses.push({ mesh, keys: targets.map(t => t.name) });
      }
      if (role === 'ears' && m.color !== p.skin) {
        if (p.male) mesh.visible = false;
        else gems.push(mesh);
      }
      if (role === 'hair' && material.kind !== 'hair') gems.push(mesh);
    }
  }
  add(job.collar, detail, 'body');
  add(job.face, scalp, 'face');
  add(job.locks, hair, 'hair');
  add(job.ornaments, pivot, 'ears');
  const mask = W.createCharacterHead3D(pivot, { materials });
  const eye = materials.find(m => m.kind === 'eye');
  let sway = 0,
    velocity = 0;
  return {
    pivot,
    poses,
    images,
    hair,
    style(value) {
      for (const m of materials) m.stylization = value;
    },
    ornaments(show) {
      for (const m of gems) m.visible = show;
    },
    animate(dt, s, wind) {
      for (const { mesh, keys } of poses) for (let i = 0; i < keys.length; i++) mesh.morphWeights[i] = s[keys[i]] ?? 0;
      if (eye?.map) {
        eye.map.offset[0] = -(s.eyesX ?? 0) / 36;
        eye.map.offset[1] = -(s.eyesY ?? 0) / 36;
      }
      // Small secondary motion with bounded substeps. The cap stays in place.
      for (let t = Math.min(dt, 0.15); t > 0; ) {
        const h = Math.min(t, 1 / 120);
        t -= h;
        velocity += h * (65 * (wind + (s.sway ?? 0) * 0.16 - sway) - 12 * velocity);
        sway += velocity * h;
      }
      tips.setRotation(0.01 * sway, 0.053 * sway, 0.085 * sway);
      mask.update();
    },
    release() {
      cleanup(...Object.values(images).map(texture => () => texture.dispose()));
    }
  };
}

export async function assembleActor(W, job) {
  checkPortraitMaps(job);
  const atlasSize = job.powerOfTwo ? (job.quality === 'hero' ? 1024 : 512) : 768;
  const recipe = makeIdentity(job.recipe),
    figure = rig(W, recipe, true, job.body);
  const { object, meshes, skeleton } = figure;
  const dress = W.createCharacterAssembly3D(object, skeleton);
  const base = meshes.coat;
  // The tailored tunic replaces the upper panel of the plain coat. Its
  // sleeves and skirt continue to use the shared rig and the original UVs.
  const geo = base.geometry,
    uv = geo.getAttribute('uv').data;
  let seam = 2;
  while (seam < uv.length && uv[seam + 1] >= uv[seam - 1]) seam += 2;
  geo.setIndex(geo.index.data.filter(i => i >= seam / 2));
  let actions,
    head,
    trim,
    disposed = false,
    clock = 0,
    pattern;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    pattern = undefined;
    cleanup(
      () => actions?.dispose(),
      () => dress.dispose(),
      () => retire(W, object),
      () => base.material.dispose(),
      () => base.geometry.dispose(),
      () => head?.release()
    );
  };
  try {
    head = portrait(W, figure, job);
    trim = addTrim(W, figure, recipe.id);
    await dress.equip('plain', { node: base.removeFromParent(), skin: true, bindMatrix: base.bindMatrix });
    actions = createActions(W, figure, { profile: recipe.id < 2 ? 'slender' : 'broad' });
  } catch (error) {
    dispose();
    throw error;
  }
  function outer({ cancelled }) {
    if (cancelled()) return null;
    if (!pattern) {
      // Ground, lining, ribbon and gilt thread, coordinated with each collar.
      const palette = [
        [0x2d625e, 0x143633, 0x6d9c84, 0xdabc85],
        [0x772237, 0x3c1a2a, 0x9e3d43, 0xe2b26d],
        [0x344d69, 0x172b3a, 0x668990, 0xdac696],
        [0x372630, 0x1f1a26, 0x802c2c, 0xc39465]
      ];
      pattern = weave(palette[recipe.id], atlasSize);
    }
    const map = new W.Texture3D(pattern, { colorSpace: 'srgb', wrapS: 'clamp', wrapT: 'clamp', anisotropy: 4 });
    const geometry = tailor(W, base.geometry, 0.32, atlasSize);
    const material = W.createSilkMaterial3D({
      map,
      side: 'double',
      roughness: 0.59,
      sheen: 0.14,
      sheenColor: 0x6eb8bd,
      anisotropy: 0.42,
      luster: 0.32
    });
    const node = new W.Mesh3D(geometry, material);
    node.castShadow = node.receiveShadow = true;
    return {
      node,
      skin: true,
      bindMatrix: base.bindMatrix,
      hide: ['plain'],
      release() {
        cleanup(
          () => material.dispose(),
          () => geometry.dispose(),
          () => map.dispose()
        );
      }
    };
  }
  const opts = { wind: 0, expression: null, speech: null };
  return {
    recipe,
    quality: job.quality,
    object,
    figure,
    head,
    actions,
    options: opts,
    dress,
    outfit(enabled) {
      return dress.equip('overcoat', enabled ? outer : null);
    },
    ornaments(on) {
      trim(on);
      head.ornaments(on);
    },
    update(dt) {
      if (disposed) return;
      actions.update(dt);
      clock += dt;
      const s = motion(recipe.id, clock % 6);
      // Let the body action own nods and turns. Authored speech outranks idle lips.
      s.jaw = 0;
      s.round = 0;
      s.smile *= 0.24;
      Object.assign(s, opts.expression, opts.speech);
      head.animate(dt, s, opts.wind * Math.sin(clock * 2.25));
    },
    dispose
  };
}

export function createActorLoader(W, { worker, prepareBody = false, powerOfTwo = false } = {}) {
  return createActorStream({
    worker,
    prepareBody,
    powerOfTwo,
    preview: recipe => proxy(W, recipe),
    assemble: job => assembleActor(W, job)
  });
}
