// SPDX-License-Identifier: Apache-2.0
/** Gives a frame's draw list to Egret 7 as meshes, and leaves the ones that did not change as they are. */
const MESH_VERTICES = 32768;

const linear = Float32Array.from({ length: 256 }, (_, code) => {
  const value = code / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
});

/** The steps of a pixel a device tells apart. */
const STEPS = 256;
const isMiddle = row => (row & (STEPS - 1)) === STEPS / 2;

/**
 * Where a device puts a corner of the classic renderer: at the nearest step, after the single precision of its shader.
 * Each backend counts in its own way, so a corner that lies between two steps would go to either of them. `half` is
 * half the size of the stage, negative for rows, which the classic shader counts from the bottom.
 */
function stepOf(place, half) {
  const size = Math.abs(half) * STEPS;
  const at = Math.round(Math.fround(Math.fround(place / half) - Math.sign(half)) * size + size);
  return (half > 0 ? at : 2 * size - at) / STEPS;
}

/**
 * A pixel whose middle an edge meets belongs to one side of the edge. Rows count up in WebGL and down in WebGPU, so a
 * level edge that runs through such middles gives them to its other side there. This marks the corners of those edges,
 * which then go down by one step. Other corners stay where they are, as a step would turn the edges that meet there.
 */
function markLevel({ vertex, vertices, index, indices }, { points, indices: source }, marks) {
  const row = k => Math.round(points[(vertex + k) * 4 + 1] * STEPS);
  let some = false;
  for (let k = 0; k < vertices; k++) {
    marks[k] = 0;
    some ||= isMiddle(row(k));
  }
  if (!some) return;
  for (let k = index; k < index + indices; k += 3)
    for (let side = 0; side < 3; side++) {
      const from = source[k + side],
        to = source[k + ((side + 1) % 3)];
      if (row(from) === row(to) && isMiddle(row(from))) marks[from] = marks[to] = 1;
    }
}

export function createScene(sdk, stage, { rowsDown = false } = {}) {
  const slots = [],
    materials = new Map(),
    level = new Uint8Array(rowsDown ? MESH_VERTICES : 0);
  let shown = 0,
    rebuilt = 0;

  function material(blend, smooth) {
    const key = blend + (smooth ? '/linear' : '/nearest');
    let made = materials.get(key);
    if (made === undefined) {
      made = sdk.createSharedMaterial2D({ blend, filter: smooth ? 'linear-srgb' : 'nearest', samplingDomain: 'page' });
      materials.set(key, made);
    }
    return made;
  }

  function slotOf(index) {
    return (slots[index] ??= {
      mesh: undefined,
      page: undefined,
      material: undefined,
      vertices: 0,
      indices: 0,
      positions: new Float32Array(0),
      uvs: new Float32Array(0),
      light: new Float32Array(0),
      dark: new Float32Array(0),
      order: new Uint16Array(0)
    });
  }

  function fill(slot, list, first, last, page, wanted, vertices, indices, across, down) {
    let changed = slot.vertices !== vertices || slot.indices !== indices || slot.page !== page;
    if (slot.positions.length < vertices * 2) {
      const room = Math.max(64, vertices + (vertices >> 1));
      slot.positions = new Float32Array(room * 2);
      slot.uvs = new Float32Array(room * 2);
      slot.light = new Float32Array(room * 4);
      slot.dark = new Float32Array(room * 3);
      changed = true;
    }
    if (slot.order.length < indices) {
      slot.order = new Uint16Array(Math.max(96, indices + (indices >> 1)));
      changed = true;
    }
    const { positions, uvs, light, order } = slot;
    const { points, covers, indices: source, draws } = list;
    const round = Math.fround;
    let v = 0,
      n = 0;
    for (let i = first; i < last; i++) {
      const draw = draws[i],
        picture = draw.picture;
      const alpha = round(Math.floor(Math.min(draw.alpha, 1) * 255) / 255);
      const red = linear[draw.tint & 255],
        green = linear[(draw.tint >> 8) & 255],
        blue = linear[(draw.tint >> 16) & 255];
      const base = v;
      if (rowsDown) markLevel(draw, list, level);
      let at = draw.vertex * 4;
      for (let k = 0; k < draw.vertices; k++, at += 4, v++) {
        const x = stepOf(points[at], across),
          y = stepOf(points[at + 1], -down) + (rowsDown && level[k] === 1 ? 1 / STEPS : 0),
          strength = round(alpha * covers[draw.vertex + k]),
          u = round((picture.x + points[at + 2]) / page.width),
          w = round((picture.y + points[at + 3]) / page.height);
        const p = v * 2,
          q = v * 4;
        if (positions[p] !== x || positions[p + 1] !== y || uvs[p] !== u || uvs[p + 1] !== w) {
          positions[p] = x;
          positions[p + 1] = y;
          uvs[p] = u;
          uvs[p + 1] = w;
          changed = true;
        }
        if (light[q] !== red || light[q + 1] !== green || light[q + 2] !== blue || light[q + 3] !== strength) {
          light[q] = red;
          light[q + 1] = green;
          light[q + 2] = blue;
          light[q + 3] = strength;
          changed = true;
        }
      }
      for (let k = 0; k < draw.indices; k++, n++) {
        const index = base + source[draw.index + k];
        if (order[n] !== index) {
          order[n] = index;
          changed = true;
        }
      }
    }
    slot.vertices = vertices;
    slot.indices = indices;
    slot.page = page;
    if (changed) {
      rebuilt++;
      const geometry = sdk.createSharedGeometry2D({
        positions: positions.subarray(0, vertices * 2),
        uvs: uvs.subarray(0, vertices * 2),
        lightColors: light.subarray(0, vertices * 4),
        darkColors: slot.dark.subarray(0, vertices * 3),
        indices: order.subarray(0, indices)
      });
      if (slot.mesh === undefined) {
        slot.mesh = new sdk.Mesh2D(page.lease, geometry);
        stage.addChild(slot.mesh);
      } else slot.mesh.setContent(page.lease, geometry);
    }
    if (slot.material !== wanted) {
      slot.material = wanted;
      slot.mesh.sharedMaterial = wanted;
    }
    if (!slot.mesh.visible) slot.mesh.visible = true;
  }

  return {
    /** Sets the meshes of a frame. Every page the list reads must be ready. */
    show(list, width, height) {
      let slot = 0,
        first = 0;
      rebuilt = 0;
      const { draws, length } = list;
      while (first < length) {
        const head = draws[first],
          page = head.picture.page;
        if (page?.lease === undefined) {
          first++;
          continue;
        }
        let vertices = head.vertices,
          indices = head.indices,
          last = first + 1;
        while (last < length) {
          const next = draws[last];
          if (
            next.picture.page !== page ||
            next.blend !== head.blend ||
            next.smooth !== head.smooth ||
            vertices + next.vertices > MESH_VERTICES
          )
            break;
          vertices += next.vertices;
          indices += next.indices;
          last++;
        }
        const wanted = material(head.blend, head.smooth);
        fill(slotOf(slot++), list, first, last, page, wanted, vertices, indices, width / 2, height / 2);
        first = last;
      }
      for (let i = slot; i < shown; i++) {
        const rest = slots[i];
        if (rest.page === undefined) continue;
        rest.mesh.clear();
        rest.mesh.visible = false;
        rest.page = undefined;
        rest.vertices = rest.indices = 0;
      }
      shown = slot;
    },
    status: () => ({ meshes: shown, rebuilt })
  };
}
