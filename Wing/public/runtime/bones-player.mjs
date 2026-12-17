// SPDX-License-Identifier: Apache-2.0
// A host-neutral rig has no GPU state. Only this adapter owns leases and Mesh2D bindings.
import { createBonesRig, createBonesPlayer } from './egret-bones.mjs';

const pagesByEngine = new WeakMap();
const groupsByEngine = new WeakMap();

// Per engine, keep up to eight small rigs with four recent exact poses each.
// Match authored values and atlas, never just a URL (hot reload may reuse it).
// A group owns neither textures nor bindings; leases stay with each actor.
function joinGroup(engine, kit, source, atlas) {
  if (!engine || typeof engine !== 'object' || !source) return;
  let pool = groupsByEngine.get(engine);
  if (!pool) groupsByEngine.set(engine, (pool = new Set()));
  for (const group of pool) {
    if (group.kit === kit && group.source === source && group.atlas === atlas) {
      group.refs++;
      return group;
    }
  }
  if (pool.size >= 8) return;
  const group = { pool, kit, source, atlas, refs: 1, frames: [] };
  pool.add(group);
  return group;
}

function leaveGroup(group) {
  if (!group) return;
  if (--group.refs < 2) group.frames.length = 0;
  if (!group.refs) group.pool.delete(group);
}

function fitsFrame(pose) {
  if (pose.bones.length > 256 || pose.draws.length > 128) return false;
  // Allow 128 KiB of typed geometry per frame, including the source arrays.
  let bytes = 0;
  for (const draw of pose.draws) {
    bytes += draw.vertexCount * 60 + draw.triangles.length * 4;
    if (bytes > 131072) return false;
  }
  return true;
}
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
      const start = dest * 4;
      lightColors[start] = draw.color[0];
      lightColors[start + 1] = draw.color[1];
      lightColors[start + 2] = draw.color[2];
      lightColors[start + 3] = draw.color[3];
    }
    for (let i = 0; i < draw.triangles.length; i++) indices[index++] = draw.triangles[i] + offset;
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

// Play collisions use the extrema of *indexed* vertices. Refit the last immutable
// mesh to today's exact box and only accept it when every vertex stays close to
// its current sample. Never accumulate error by fitting an already fitted mesh.
function fitCrowdMesh(mesh, previous, draws, view, size) {
  if (draws.length !== previous.length) return false;
  const edge = Math.min(view.width, view.height);
  let sx = 1,
    sy = 1;
  for (let p = mesh.parent; p; p = p.parent) {
    // Axis-aligned extrema are insufficient for an arbitrary rotated ancestor.
    if (p.rotation || p.skewX || p.skewY) return false;
    sx *= p.scaleX;
    sy *= p.scaleY;
  }
  sx = Math.abs(sx);
  sy = Math.abs(sy);
  if (!(sx > 0 && sy > 0 && Number.isFinite(sx + sy))) return false;
  const limit = edge * (view.busy ? 0.16 : 0.12);
  // A cheap rejection for large characters. Authored sizes are hints only:
  // accepting reuse below always depends on the actual posed triangles.
  if (size?.width * sx > limit || size?.height * sy > limit) return false;
  let l = Infinity,
    r = -Infinity,
    t = Infinity,
    b = -Infinity;
  let l0 = Infinity,
    r0 = -Infinity,
    t0 = Infinity,
    b0 = -Infinity;
  for (let i = 0; i < draws.length; i++) {
    const now = draws[i],
      old = previous[i];
    // Within one immutable rig and skin this tuple fixes UVs, triangles,
    // layer order, blend mode and page. Animated tint must also match.
    if (now.slot !== old.slot || now.attachment !== old.attachment) return false;
    for (let j = 0; j < 4; j++) if (now.color[j] !== old.color[j]) return false;
    const a = old.positions,
      d = now.positions,
      index = now.triangles;
    for (let j = 0; j < index.length; j++) {
      const k = 2 * index[j];
      l = Math.min(l, d[k]);
      r = Math.max(r, d[k]);
      t = Math.min(t, d[k + 1]);
      b = Math.max(b, d[k + 1]);
      l0 = Math.min(l0, a[k]);
      r0 = Math.max(r0, a[k]);
      t0 = Math.min(t0, a[k + 1]);
      b0 = Math.max(b0, a[k + 1]);
    }
  }
  if (Math.max((r - l) * sx, (b - t) * sy) > limit) return false;
  const xScale = (r - l) / (r0 - l0),
    yScale = (b - t) / (b0 - t0);
  if (!(xScale > 0.95 && xScale < 1.05 && yScale > 0.95 && yScale < 1.05)) return false;
  // Split a rounding error across both ends. Any difference left at either
  // extremum would change a strict overlap comparison at a touching edge.
  let dx = l - l0 * xScale,
    dy = t - t0 * yScale;
  dx += (r - (r0 * xScale + dx)) / 2;
  dy += (b - (b0 * yScale + dy)) / 2;
  if (l0 * xScale + dx !== l || r0 * xScale + dx !== r || t0 * yScale + dy !== t || b0 * yScale + dy !== b)
    return false;
  const tolerance = Math.min(0.75, edge * 0.001);
  for (let i = 0; i < draws.length; i++) {
    const a = previous[i].positions,
      d = draws[i].positions;
    for (let k = 0; k < d.length; k += 2) {
      const x = (a[k] * xScale + dx - d[k]) * sx,
        y = (a[k + 1] * yScale + dy - d[k + 1]) * sy;
      if (x * x + y * y > tolerance * tolerance) return false;
    }
  }
  mesh.scaleX = xScale;
  mesh.scaleY = yScale;
  mesh.x = dx;
  mesh.y = -dy;
  return true;
}

export async function mountBones(options) {
  return prepareBones(options.skeleton, options.atlasText)(options);
}

// The SDK prepares one validated response for the actors created together.
// Never infer that an arbitrary second document is valid from its JSON key.
export function prepareBones(skeleton, atlasText) {
  const rig = createBonesRig(skeleton, atlasText);
  let source;
  if (typeof atlasText === 'string' && atlasText.length <= 524288) {
    const { _wingBonesMeta, ...fields } = skeleton;
    const candidate = JSON.stringify(fields);
    if (candidate.length + atlasText.length <= 524288) source = candidate;
  }
  const size = { width: skeleton.skeleton?.width, height: skeleton.skeleton?.height };
  const mount = options => mountPrepared(options, rig, source, atlasText, size);
  // An attack-only attachment (e.g. dragon breath) can dwarf the resting body.
  // Evaluate once for the batch, only on opt-in. Never chase the animated bounds.
  let bounds;
  mount.idleBounds = () => {
    if (bounds !== undefined) return bounds;
    const idle = rig.animations.find(a => /^(idle|stand|wait|rest)/i.test(a.name));
    if (!idle) return (bounds = null);
    let left = Infinity,
      right = -Infinity,
      bottom = Infinity,
      top = -Infinity;
    for (const { positions } of rig.pose({ animation: idle.name, time: 0 }).draws) {
      for (let i = 0; i < positions.length; i += 2) {
        left = Math.min(left, positions[i]);
        right = Math.max(right, positions[i]);
        bottom = Math.min(bottom, positions[i + 1]);
        top = Math.max(top, positions[i + 1]);
      }
    }
    bounds =
      left < right && bottom < top && Number.isFinite(left + right + top + bottom)
        ? Object.freeze({ x: left, y: bottom, width: right - left, height: top - bottom })
        : null;
    return bounds;
  };
  return mount;
}

async function mountPrepared(
  { egret, engine, nativeTextures, parent, pageUrl, initialize },
  rig,
  source,
  atlasText,
  size
) {
  let group, sampled;
  let drawing = false,
    ordinary,
    held,
    fitted = false,
    credit = 0,
    looping = true,
    visibleRig = false;
  function samplePose(compiled, options) {
    const { animation, time, skin } = options;
    if (
      !drawing ||
      options.mix ||
      options.attachments ||
      options.expression ||
      options.layers?.length ||
      options.constraints?.length
    )
      return compiled.pose(options);
    ordinary = options;
    if (!group || group.refs < 2) return compiled.pose(options);
    const frames = group.frames;
    for (const entry of frames) {
      if (entry.animation === animation && entry.time === time && entry.skin === skin) {
        // If actors are already in sync, the next shared exact mesh costs
        // just one rebuild for everyone. Keep those actors pixel-identical.
        entry.shared = true;
        sampled = entry;
        return entry.pose;
      }
    }
    const pose = compiled.pose(options);
    if (fitsFrame(pose)) {
      sampled = { animation, time, skin, pose };
      if (frames.length >= 4) frames.shift();
      frames.push(sampled);
    }
    return pose;
  }
  const actor = createBonesPlayer(rig, { samplePose });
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
    leaveGroup(group);
    group = sampled = held = undefined;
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
  function draw(dt, view) {
    // Hidden actors still advance the clock, markers and gesture timers in update().
    visibleRig = true;
    for (let p = node; p; p = p === node ? parent : p.parent) {
      if (p.visible === false) {
        visibleRig = false;
        held = undefined;
        return;
      }
      // Transparent sprites are still eligible for Play overlap queries.
      if (p.alpha === 0) visibleRig = false;
    }
    ordinary = undefined;
    let pose, entry;
    drawing = true;
    try {
      pose = actor.pose();
      entry = sampled?.pose === pose ? sampled : undefined;
    } finally {
      sampled = undefined;
      drawing = false;
    }
    // The clock, constraints, event dispatch and authored poses always run.
    // Spend less on immutable geometry for distant background loops only.
    const crowd =
      visibleRig &&
      ordinary &&
      looping &&
      view?.actors >= 9 &&
      dt > 0 &&
      dt < 1 / (view.busy ? 24 : 30) &&
      view.width > 0 &&
      view.height > 0 &&
      Number.isFinite(view.width + view.height) &&
      !entry?.rows &&
      (entry || fitsFrame(pose));
    if (
      crowd &&
      held &&
      !held.shared &&
      held.animation === ordinary.animation &&
      held.skin === ordinary.skin &&
      ordinary.time >= held.time
    ) {
      credit += dt * (view.busy ? 24 : 30);
      if (credit >= 1) credit -= 1;
      else if (fitCrowdMesh(bindings[0].node, held.pose.draws, pose.draws, view, size)) {
        fitted = true;
        return;
      } else credit = 0;
    }
    if (fitted) {
      const m = bindings[0].node;
      m.scaleX = m.scaleY = 1;
      m.x = m.y = 0;
      fitted = false;
    }
    const rows = entry?.rows ?? batches(pose.draws);
    held =
      crowd && rows.length === 1
        ? (entry ?? { animation: ordinary.animation, skin: ordinary.skin, time: ordinary.time, pose })
        : undefined;
    if (entry && !entry.rows) {
      for (const row of rows) row.data = geometry(egret, row);
      entry.rows = rows;
    }
    const next = rows.map(row => row.page + ':' + row.blend).join('|');
    if (next !== shape) {
      clear();
      shape = next;
    }
    for (const [i, row] of rows.entries()) {
      const lease = leases[row.page],
        data = row.data ?? geometry(egret, row);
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
    group = joinGroup(engine, egret, source, atlasText);
    // Distribute refreshes rather than rebuilding every character together.
    credit = ((group?.refs ?? 0) % 2) / 2;
    for (const page of rig.pages) {
      const url = pageUrl(page.name);
      // RSDK must assign a physical project page as well as a logical texture lease.
      if (nativeTextures && !page.pma) {
        const lease = await nativeTextures.loadTexture(url);
        // Take ownership before inspecting the texture so failure releases every page.
        leases.push(lease);
        const texture = lease.value;
        if (texture && (texture.width !== page.width || texture.height !== page.height))
          throw new Error('Bones atlas size mismatch');
      } else if (nativeTextures) {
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
      play(name, options) {
        actor.play(name, options);
        looping = options?.loop !== false;
        if (options?.restart) held = undefined;
      },
      setSkin: actor.setSkin,
      setAttachment: actor.setAttachment,
      setExpression: actor.setExpression,
      setConstraints: actor.setConstraints,
      setLayers: actor.setLayers,
      dispose,
      get visibleRig() {
        return visibleRig;
      },
      get complete() {
        return actor.complete;
      },
      get clip() {
        return actor.clip;
      },
      update(dt, view) {
        if (closed) return [];
        const events = actor.update(dt);
        draw(dt, events.length ? undefined : view);
        return events;
      }
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
