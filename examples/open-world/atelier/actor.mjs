// SPDX-License-Identifier: Apache-2.0
import { dressStudy } from './dress.mjs';
// A playable rig assembled exclusively with the public World3D API. The scene,
// clock, worker factory, placement and any narration audio belong to the caller.
import { atelierRig, createFigure } from '../kit/figure.mjs';
import { prepareWeave } from './prepare.mjs';
import { tailor } from '../wardrobe.mjs';
import { design } from './sculpt.mjs';
import { makeIdentity, shapeFace } from './identity.mjs';
import { createActions } from './actions.mjs';
import { addTrim } from './trim.mjs';
import { checkPortraitMaps, wardrobe } from './looks.mjs';
import { mixExpression, motion } from './motion.mjs';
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
// Capture just the resources built here, before handing the rig to a game.
// Neither a new subtree on a bone nor a replacement material is ours to free.
function ownRig(W, object) {
  const nodes = new Set(),
    resources = new Set();
  object.traverse(node => {
    nodes.add(node);
    if (node instanceof W.Mesh3D) {
      resources.add(node.geometry);
      resources.add(node.material);
    }
  });
  return () => {
    object.removeFromParent();
    for (const node of nodes) for (const child of [...node.children]) if (!nodes.has(child)) node.removeChild(child);
    cleanup(...Array.from(resources, resource => () => resource.dispose()));
  };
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
  const retire = ownRig(W, figure.object);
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
        retire();
      }
    }
  };
}

export { proxy as createDistantActor };

function releaseImages(ownedImages) {
  cleanup(...ownedImages.splice(0).map(texture => () => texture.dispose()));
}

function* portrait(W, figure, job, clay, panels, ownedImages) {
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
  // Record ownership before the next texture or mesh can fail to construct.
  for (const [key, image] of Object.entries(job.images)) {
    const texture = new W.Texture3D(image, { colorSpace: 'linear' });
    ownedImages.push(texture);
    images[key] = texture;
  }
  const appearance = wardrobe(W, p, materials, images);
  function add(group, root, role) {
    for (const { data, m, targets } of group.meshes) {
      // Old jobs identified bare ears and the inside of the mouth by colour.
      const earring = role === 'ears' && (m.materialUse == null ? m.color !== p.skin : m.materialUse !== 'skin');
      if (clay && (role === 'hair' || earring)) continue;
      const faceUse = m.materialUse ?? m.tag;
      if (clay && role === 'face' && faceUse !== 'skin' && faceUse !== 'eye') {
        const cavity = m.materialUse == null ? m.color === 0x391421 : m.cavity;
        if (!cavity) continue;
      }
      const geo = W.createGeometry3D(data);
      const material =
        clay && (role === 'ears' || role === 'face')
          ? W.createStandardMaterial3D({
              color: faceUse === 'eye' ? 0xaaa7a2 : 0xbfbab1,
              side: 'double',
              roughness: 0.8
            })
          : appearance(role, m, !!data.colors);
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
        panels.push(mesh);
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
      if (earring) {
        if (p.male) mesh.visible = false;
        else gems.push(mesh);
      }
      if (role === 'hair' && material.kind !== 'hair') gems.push(mesh);
    }
  }
  add(job.collar, detail, 'body');
  add(job.face, scalp, 'face');
  yield;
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
      for (const m of materials) m.stylization = m.kind === 'hair' ? value * (0.44 + 0.56 * value) : value;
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
      releaseImages(ownedImages);
    }
  };
}

export async function assembleActor(W, job, { clay = false, schedule } = {}) {
  if (typeof clay !== 'boolean') throw new TypeError('Expected boolean clay option');
  checkPortraitMaps(job);
  const atlasSize = job.powerOfTwo ? (job.quality === 'hero' ? 1024 : 512) : 768;
  const tile = job.clothTile,
    garment = job.garment;
  if (job.outfitMap !== undefined) {
    const image = job.outfitMap;
    if (
      image?.width !== atlasSize ||
      image.height !== atlasSize ||
      !(image.data instanceof Uint8Array) ||
      image.data.length !== atlasSize * atlasSize * 4
    )
      throw TypeError('Invalid prepared outfit');
  }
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
    pattern = job.outfitMap;
  const panels = [],
    ownedImages = [];
  let retire,
    fitting = 0,
    decorated = true;
  const dispose = () => {
    if (disposed) return;
    ++fitting;
    disposed = true;
    pattern = undefined;
    cleanup(
      () => actions?.dispose(),
      () => dress.dispose(),
      () => (retire ?? ownRig(W, object))(),
      () => releaseImages(ownedImages)
    );
  };
  // The first grant built the rig. Pause before face, hair, trim and the
  // final binding. Direct loaders exhaust these steps synchronously so
  // their first await is still the original plain-coat transaction.
  function* parts() {
    yield;
    head = yield* portrait(W, figure, job, clay, panels, ownedImages);
    yield;
    trim = addTrim(W, figure, recipe.id);
    retire = ownRig(W, object);
    yield;
  }
  try {
    const build = parts();
    while (!build.next().done) {
      if (schedule && (!(await schedule.grant()) || schedule.cancelled())) return schedule.discard(dispose);
    }
    await dress.equip('plain', { node: base.removeFromParent(), skin: true, bindMatrix: base.bindMatrix });
    if (schedule?.cancelled()) return schedule.discard(dispose);
    actions = createActions(W, figure, {
      profile: recipe.id < 2 ? 'slender' : 'broad',
      longFront: recipe.id === 0 || recipe.id === 2
    });
  } catch (error) {
    dispose();
    throw error;
  }
  function outer({ cancelled }) {
    if (cancelled()) return null;
    pattern ??= prepareWeave(recipe.id, atlasSize);
    let map, geometry, material;
    const release = () =>
      cleanup(
        () => material?.dispose(),
        () => geometry?.dispose(),
        () => map?.dispose()
      );
    try {
      map = new W.Texture3D(pattern, { colorSpace: 'srgb', wrapS: 'clamp', wrapT: 'clamp', anisotropy: 4 });
      geometry = tailor(W, base.geometry, 0.32, atlasSize);
      material = W.createSilkMaterial3D({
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
      node.bind(skeleton, base.bindMatrix);
      return { node, hide: ['plain'], release };
    } catch (error) {
      release();
      throw error;
    }
  }
  // The assembly owns the visibility of each slot. Only change the child
  // mesh for the ornament switch, so concurrent commits never read back a
  // previous switch as a hide rule. Keep returning the mesh to callers.
  const layers = new WeakMap();
  function layer(part, pair) {
    if (!part) return null;
    const slot = new W.Object3D();
    slot.addChild(part.node);
    layers.set(slot, { part, pair });
    return {
      node: slot,
      hide: part.hide,
      release() {
        layers.delete(slot);
        if (part.node.parent === slot) slot.removeChild(part.node);
        part.release();
      }
    };
  }
  function paired(silk, robe) {
    return !!silk && silk.pair === robe?.pair;
  }
  function replacingCoat() {
    return paired(layers.get(dress.get('overcoat')), layers.get(dress.get('atelierRobe')));
  }
  async function equipAccessory(pending) {
    const ok = await pending;
    if (ok && !disposed) actor.ornaments(decorated);
    return ok;
  }
  function applyAccessories(changes) {
    if (
      changes &&
      typeof changes === 'object' &&
      !Array.isArray(changes) &&
      Object.hasOwn(changes, 'overcoat') &&
      !Object.hasOwn(changes, 'atelierRobe') &&
      replacingCoat()
    ) {
      changes = { ...changes, atelierRobe: null };
    }
    return equipAccessory(dress.apply(changes));
  }
  const opts = { wind: 0, expression: null, speech: null };
  const actor = {
    recipe,
    quality: job.quality,
    object,
    figure,
    head,
    actions,
    options: opts,
    dress: {
      get(slot) {
        const node = dress.get(slot);
        return layers.get(node)?.part.node ?? node;
      },
      get lastReleaseError() {
        return dress.lastReleaseError;
      },
      equip: (slot, source) =>
        slot === 'overcoat' ? applyAccessories({ overcoat: source }) : equipAccessory(dress.equip(slot, source)),
      apply: applyAccessories,
      dispose() {
        dress.dispose();
        actor.ornaments(decorated);
      }
    },
    async outfit(enabled) {
      if (disposed) return false;
      const index = ++fitting;
      const pair = {};
      // Both parts remain detached until they pass every assembly check.
      // The assembly returns both leases even on supersession or a bad fit.
      const ok = await dress.apply({
        overcoat: enabled ? context => layer(outer(context), pair) : null,
        atelierRobe: enabled ? () => layer(dressStudy(W, actor, tile, panels, garment), pair) : null
      });
      if (disposed || !ok) return false;
      actor.ornaments(decorated);
      return index === fitting;
    },
    ornaments(on) {
      if (disposed) return;
      decorated = !!on;
      const coatSlot = dress.get('overcoat'),
        robeSlot = dress.get('atelierRobe');
      const silk = layers.get(coatSlot),
        robe = layers.get(robeSlot);
      const covered = decorated && paired(silk, robe) && coatSlot.visible && robeSlot.visible;
      trim(decorated, covered);
      head.ornaments(decorated);
      for (const panel of panels) panel.visible = !covered;
      if (robe) robe.part.node.visible = covered;
      if (silk) silk.part.node.visible = !covered && coatSlot.visible;
    },
    update(dt) {
      if (disposed) return;
      actions.update(dt);
      layers.get(dress.get('atelierRobe'))?.part.gather();
      clock += dt;
      const s = motion(recipe.id, clock % 6);
      mixExpression(s, opts, actions.name === 'meditate' ? actions.blend : 0);
      // Let the free ends trail the skull, while the roots stay anchored.
      const beat = (actions.time * Math.PI * 2) / (actions.name === 'walk' ? 1.08 : 0.68);
      const trail =
        actions.name === 'walk'
          ? 0.37 * Math.cos(beat)
          : actions.name === 'run'
            ? 0.68 * Math.cos(beat)
            : actions.name === 'turn'
              ? 0.94 * Math.sin(actions.time * 2.99)
              : actions.name === 'slash'
                ? 0.69 * Math.sin(actions.time * 3.49)
                : 0;
      head.animate(dt, s, opts.wind * Math.sin(clock * 2.25) + trail * actions.blend);
    },
    dispose
  };
  return actor;
}

export function createActorLoader(
  W,
  {
    worker,
    prepareBody = false,
    prepareOutfit = false,
    splitAssembly = false,
    powerOfTwo = false,
    strictWorker = false,
    clay = false
  } = {}
) {
  return createActorStream({
    worker,
    strictWorker,
    prepareBody,
    prepareOutfit,
    splitAssembly,
    powerOfTwo,
    preview: recipe => proxy(W, recipe),
    assemble: (job, schedule) => assembleActor(W, job, { clay, schedule })
  });
}
