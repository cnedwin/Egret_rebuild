// SPDX-License-Identifier: Apache-2.0
// What most open world scenes need, made in code: ground, sky, sun, houses, rocks, trees and people. Every part takes
// its options from the caller, adds itself to the scene and returns what it made. Sizes are in metres, +Y is up.
import { createFigure } from './figure.mjs';

const clamp01 = value => Math.min(1, Math.max(0, value));

/** Smooth value noise from 0 to 1 that repeats every `period` cells, so that a texture made of it tiles. */
export function tilingNoise(random, period) {
  const cells = Float32Array.from({ length: period * period }, random);
  const at = (x, y) => cells[(((y % period) + period) % period) * period + (((x % period) + period) % period)];
  return (x, y) => {
    const ix = Math.floor(x),
      iy = Math.floor(y),
      fx = x - ix,
      fy = y - iy,
      sx = fx * fx * (3 - 2 * fx),
      sy = fy * fy * (3 - 2 * fy);
    const top = at(ix, iy) * (1 - sx) + at(ix + 1, iy) * sx,
      bottom = at(ix, iy + 1) * (1 - sx) + at(ix + 1, iy + 1) * sx;
    return top * (1 - sy) + bottom * sy;
  };
}

export function createKit({ world3d: W, scene, seeded }) {
  const kit = {
    /**
     * Textures of a rough surface that tile: `map`, a colour around `color` (0xRRGGBB); `normalMap`, its bumps; and
     * `metallicRoughnessMap`. `grain` is how many bumps lie across one repeat, `strength` how deep they are.
     */
    surface({ color = 0x8a8a80, vary = 0.35, size = 512, grain = 16, strength = 1, roughness = 0.9, seed = 1 } = {}) {
      const height = new Float32Array(size * size),
        random = seeded(seed);
      let weight = 0.55,
        cells = Math.max(2, Math.round(grain / 4));
      for (let octave = 0; octave < 5 && cells <= size / 2; octave++) {
        const noise = tilingNoise(random, cells);
        for (let y = 0; y < size; y++)
          for (let x = 0; x < size; x++) height[y * size + x] += noise((x / size) * cells, (y / size) * cells) * weight;
        weight *= 0.55;
        cells *= 2;
      }
      const albedo = new Uint8Array(size * size * 4),
        normal = new Uint8Array(size * size * 4),
        rough = new Uint8Array(size * size * 4);
      const rgb = [(color >> 16) & 255, (color >> 8) & 255, color & 255];
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const at = y * size + x,
            h = height[at],
            dx = height[y * size + ((x + 1) % size)] - h,
            dy = height[((y + 1) % size) * size + x] - h;
          const shade = 1 + (h - 0.6) * 2 * vary;
          const nx = -dx * strength * size * 0.02,
            ny = -dy * strength * size * 0.02,
            length = Math.hypot(nx, ny, 1);
          for (let c = 0; c < 3; c++) albedo[at * 4 + c] = Math.min(255, Math.max(0, rgb[c] * shade));
          normal[at * 4] = ((nx / length) * 0.5 + 0.5) * 255;
          normal[at * 4 + 1] = ((ny / length) * 0.5 + 0.5) * 255;
          normal[at * 4 + 2] = ((1 / length) * 0.5 + 0.5) * 255;
          rough[at * 4 + 1] = 255 * clamp01(roughness + (0.6 - h) * 0.3);
          albedo[at * 4 + 3] = normal[at * 4 + 3] = rough[at * 4 + 3] = 255;
        }
      const texture = (data, colorSpace) =>
        new W.Texture3D({ width: size, height: size, data }, { anisotropy: 8, colorSpace });
      return {
        map: texture(albedo, 'srgb'),
        normalMap: texture(normal, 'linear'),
        metallicRoughnessMap: texture(rough, 'linear')
      };
    },

    /** A flat square of ground, `size` metres wide, whose texture repeats every `tile` metres. */
    addGround({ size = 400, tile = 4, color = 0x77705c, segments = 1, ...surface } = {}) {
      const maps = kit.surface({ color, grain: 24, seed: 11, ...surface });
      for (const map of Object.values(maps)) map.repeat.set([size / tile, size / tile]);
      const mesh = new W.Mesh3D(
        W.createPlaneGeometry3D({ width: size, height: size, widthSegments: segments, heightSegments: segments }),
        W.createStandardMaterial3D({ ...maps, metallic: 0, roughness: 1 })
      );
      mesh.name = 'ground';
      mesh.setRotation(-Math.PI / 2, 0, 0);
      mesh.receiveShadow = true;
      scene.addChild(mesh);
      return mesh;
    },

    /** A clear sky with haze at the horizon and a glow around the sun; it is the background and the ambient light. */
    addSky({ sun = [0.5, 0.45, 0.35], intensity = 0.7, size = 256, hdr = false } = {}) {
      const width = size * 4,
        height = size * 2,
        data = new Float32Array(width * height * 3),
        length = Math.hypot(...sun);
      for (let y = 0; y < height; y++) {
        const polar = ((y + 0.5) / height) * Math.PI,
          up = Math.cos(polar),
          ring = Math.sin(polar);
        for (let x = 0; x < width; x++) {
          const around = ((x + 0.5) / width) * Math.PI * 2 - Math.PI;
          // The panorama's centre column looks along -Z.
          const towardSun = clamp01(
            (Math.sin(around) * ring * sun[0] + up * sun[1] - Math.cos(around) * ring * sun[2]) / length
          );
          const haze = Math.exp(-Math.max(up, 0) * 5),
            // Only half floats hold a sun that is brighter than white.
            glow = towardSun ** 12 * 0.35 + towardSun ** 200 * 1.2 + (hdr ? towardSun ** 4000 * 60 : 0);
          const at = (y * width + x) * 3;
          const ground = clamp01(-up * 12);
          const colors = [0.09 + haze * 0.5 + glow, 0.22 + haze * 0.45 + glow * 0.85, 0.55 + haze * 0.25 + glow * 0.62];
          const earth = [0.16, 0.145, 0.12];
          for (let c = 0; c < 3; c++) data[at + c] = colors[c] * (1 - ground) + earth[c] * ground;
        }
      }
      const make = hdr ? W.createHdrCubeTexture3D : W.createCubeTextureFromEquirect3D,
        sky = make({ width, height, data }, { size });
      scene.background = sky;
      scene.environment = sky;
      scene.environmentIntensity = intensity;
      return sky;
    },

    /** Sunlight from `direction` (toward the sun), with cascaded shadows out to `distance` metres. */
    addSun({
      direction = [0.5, 0.45, 0.35],
      color = 0xfff0d8,
      intensity = 3,
      shadow = true,
      cascades = 3,
      distance = 120
    } = {}) {
      const light = W.createDirectionalLight3D({ color, intensity, castShadow: shadow });
      const length = Math.hypot(...direction);
      light.setPosition(...direction.map(value => (value / length) * 200)).lookAt(0, 0, 0);
      Object.assign(light.shadow, { cascades, cascadeDistance: distance, radius: 1.5, normalBias: 0.03, far: 600 });
      scene.addChild(light);
      return light;
    },

    /**
     * A person with a skeleton. `triangles` and `bones` set how heavy it is; `figure.update(time)` moves it, as fast as
     * `figure.speed` says (0 stands, 1 walks). Figures of one weight share their geometry, never their bones.
     */
    addFigure(options = {}) {
      const figure = createFigure(W, kit, options);
      scene.addChild(figure.object);
      return figure;
    },

    /**
     * A house with recessed windows and glass, `floors` high and `bays` by `depth` windows. `tiles: true` lays every
     * roof tile as its own shape, which takes a house from about 2,000 triangles to 60,000 and more.
     */
    addHouse(options = {}) {
      const house = createHouse(W, kit, options);
      scene.addChild(house);
      return house;
    },

    /** `count` rocks as instances, thrown over a ring from `inner` to `outer` metres. */
    addRocks({ count = 200, inner = 8, outer = 90, size = 0.6, seed = 21, color = 0x7d7a74 } = {}) {
      const geometry = W.mergeVertices3D(W.createIcosahedronGeometry3D({ radius: 1, detail: 3, smooth: true })),
        random = seeded(seed),
        position = geometry.getAttribute('position');
      const phase = Array.from({ length: 6 }, () => random() * 6);
      for (let i = 0; i < position.data.length; i += 3) {
        const [x, y, z] = position.data.subarray(i, i + 3);
        const lump =
          0.78 +
          0.16 * Math.sin(x * 2.3 + phase[0]) * Math.sin(y * 2.9 + phase[1]) +
          0.1 * Math.sin(z * 4.7 + phase[2]) * Math.sin(x * 5.1 + phase[3]);
        position.data.set([x * lump, y * lump * 0.7, z * lump], i);
      }
      position.touch();
      geometry.computeNormals();
      const material = W.createStandardMaterial3D({ color, roughness: 0.95 });
      return scatter(new W.InstancedMesh3D(geometry, material, count), random, inner, outer, size, 0.6, -0.1);
    },

    /** `count` broadleaf trees as instances: a trunk and a crown, `height` metres tall. */
    addTrees({ count = 40, inner = 25, outer = 160, height = 8, seed = 31 } = {}) {
      const random = seeded(seed);
      const trunk = W.createCylinderGeometry3D({
        radiusTop: 0.012,
        radiusBottom: 0.03,
        height: 0.55,
        radialSegments: 10,
        heightSegments: 4
      });
      const lift = trunk.getAttribute('position');
      for (let i = 1; i < lift.data.length; i += 3) lift.data[i] += 0.27;
      lift.touch();
      const leaves = [],
        normals = [],
        indices = [];
      for (let i = 0; i < 1400; i++) {
        // Leaves lie on several overlapping balls and face away from the crown's middle, which lights them softly.
        const ball = i % 5,
          turn = ball * 2.4,
          center = [Math.cos(turn) * 0.13, 0.62 + (ball / 5) * 0.2, Math.sin(turn) * 0.13];
        const around = random() * Math.PI * 2,
          up = random() * 2 - 1,
          ring = Math.sqrt(1 - up * up),
          out = [Math.cos(around) * ring, up, Math.sin(around) * ring];
        const at = center.map((value, axis) => value + out[axis] * 0.17 * (0.75 + random() * 0.3));
        const spin = random() * Math.PI * 2,
          half = 0.018 + random() * 0.014;
        const side = [Math.cos(spin) * half, (random() - 0.5) * half, Math.sin(spin) * half],
          along = [-Math.sin(spin) * half * 0.6, half * (0.6 + random()), Math.cos(spin) * half * 0.6];
        const first = leaves.length / 3;
        for (const [a, b] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1]
        ]) {
          leaves.push(...at.map((value, axis) => value + side[axis] * a + along[axis] * b));
          normals.push(...out);
        }
        indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
      }
      const place = random,
        crown = new W.InstancedMesh3D(
          W.createGeometry3D({ positions: leaves, normals, indices }),
          W.createStandardMaterial3D({ color: 0x4c6a2c, roughness: 0.8, side: 'double' }),
          count
        );
      const trunks = new W.InstancedMesh3D(
        trunk,
        W.createStandardMaterial3D({ color: 0x5b4a3a, roughness: 0.95 }),
        count
      );
      scatter(crown, place, inner, outer, height, 0.35, 0);
      for (let i = 0; i < count; i++) trunks.setMatrixAt(i, crown.instanceMatrices.subarray(i * 16, i * 16 + 16));
      trunks.castShadow = trunks.receiveShadow = true;
      scene.addChild(trunks);
      return { trunks, crown };
    }
  };

  function scatter(mesh, random, inner, outer, size, vary, sink) {
    const matrix = new Float32Array(16);
    for (let i = 0; i < mesh.capacity; i++) {
      const distance = Math.sqrt(inner * inner + (outer * outer - inner * inner) * random()),
        around = random() * Math.PI * 2,
        turn = random() * Math.PI * 2,
        scale = size * (1 - vary + random() * vary * 2),
        cos = Math.cos(turn) * scale,
        sin = Math.sin(turn) * scale;
      matrix.set([cos, 0, -sin, 0, 0, scale, 0, 0, sin, 0, cos, 0]);
      matrix.set([Math.cos(around) * distance, sink * scale, Math.sin(around) * distance, 1], 12);
      mesh.setMatrixAt(i, matrix);
    }
    mesh.castShadow = mesh.receiveShadow = true;
    scene.addChild(mesh);
    return mesh;
  }
  return kit;
}

function createHouse(
  W,
  kit,
  {
    floors = 3,
    bays = 5,
    depth = 4,
    bay = 2.4,
    floor = 3.2,
    color = 0xb9a88c,
    roof = 0x7a4634,
    tiles = false,
    seed = 5
  }
) {
  const parts = [0, 1, 2].map(() => ({ positions: [], normals: [], uvs: [], indices: [] }));
  const [wall, glass, cover] = parts;
  /** A quad from four corners, counter-clockwise from outside, textured at one repeat every 3 metres. */
  const quad = (part, a, b, c, d) => {
    const u = b.map((value, axis) => value - a[axis]),
      v = d.map((value, axis) => value - a[axis]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
      length = Math.hypot(...n),
      first = part.positions.length / 3;
    for (const corner of [a, b, c, d]) {
      part.positions.push(...corner);
      part.normals.push(...n.map(value => value / length));
      part.uvs.push((corner[0] + corner[2]) / 3, corner[1] / 3);
    }
    part.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  const width = bays * bay,
    long = depth * bay,
    top = floors * floor;
  /** One wall: `place(across, up, in)` turns wall coordinates into the house's. */
  const side = (count, place) => {
    for (let row = 0; row < floors; row++)
      for (let column = 0; column < count; column++) {
        const x0 = column * bay,
          x1 = x0 + bay,
          y0 = row * floor,
          y1 = y0 + floor;
        const l = x0 + bay * 0.27,
          r = x1 - bay * 0.27,
          b = y0 + floor * 0.28,
          t = y1 - floor * 0.2,
          deep = 0.22;
        const p = place;
        quad(wall, p(x0, y0, 0), p(x1, y0, 0), p(x1, b, 0), p(x0, b, 0));
        quad(wall, p(x0, t, 0), p(x1, t, 0), p(x1, y1, 0), p(x0, y1, 0));
        quad(wall, p(x0, b, 0), p(l, b, 0), p(l, t, 0), p(x0, t, 0));
        quad(wall, p(r, b, 0), p(x1, b, 0), p(x1, t, 0), p(r, t, 0));
        quad(wall, p(l, b, 0), p(r, b, 0), p(r, b, deep), p(l, b, deep));
        quad(wall, p(l, t, deep), p(r, t, deep), p(r, t, 0), p(l, t, 0));
        quad(wall, p(l, b, 0), p(l, b, deep), p(l, t, deep), p(l, t, 0));
        quad(wall, p(r, b, deep), p(r, b, 0), p(r, t, 0), p(r, t, deep));
        quad(glass, p(l, b, deep), p(r, b, deep), p(r, t, deep), p(l, t, deep));
        // The bars of the window stand in front of the glass.
        for (const [x, y, w, h] of [
          [(l + r) / 2, (b + t) / 2, 0.03, (t - b) / 2],
          [(l + r) / 2, (b + t) / 2 + 0.2, (r - l) / 2, 0.03]
        ])
          quad(
            wall,
            p(x - w, y - h, deep - 0.04),
            p(x + w, y - h, deep - 0.04),
            p(x + w, y + h, deep - 0.04),
            p(x - w, y + h, deep - 0.04)
          );
      }
  };
  const w = width / 2,
    d = long / 2;
  side(bays, (x, y, z) => [x - w, y, d - z]);
  side(bays, (x, y, z) => [w - x, y, z - d]);
  side(depth, (x, y, z) => [w - z, y, d - x]);
  side(depth, (x, y, z) => [z - w, y, x - d]);
  // A gable roof that stands over the walls.
  const eave = 0.5,
    ridge = top + long * 0.32,
    low = top - 0.25;
  for (const s of [1, -1]) {
    const a = [-s * (w + eave), low, s * (d + eave)],
      b = [s * (w + eave), low, s * (d + eave)],
      c = [s * (w + eave), ridge, 0],
      e = [-s * (w + eave), ridge, 0];
    quad(cover, a, b, c, e);
    quad(cover, b, a, [a[0], low - 0.18, a[2]], [b[0], low - 0.18, b[2]]);
    if (tiles) addTiles(cover, a, b, e);
    const gable = wall.positions.length / 3;
    wall.positions.push(s * w, top, s * d, s * w, top, -s * d, s * w, ridge - 0.1, 0);
    wall.normals.push(s, 0, 0, s, 0, 0, s, 0, 0);
    wall.uvs.push(d / 3, top / 3, -d / 3, top / 3, 0, ridge / 3);
    wall.indices.push(gable, gable + 1, gable + 2);
  }
  const house = new W.Object3D();
  house.name = 'house';
  const maps = (kit.plaster ??= kit.surface({ color: 0xe8e8e8, vary: 0.08, grain: 48, strength: 0.35, seed }));
  const materials = [
    W.createStandardMaterial3D({ ...maps, color, roughness: 1, metallic: 0, side: 'double' }),
    W.createStandardMaterial3D({ color: 0x1b2730, roughness: 0.12, metallic: 0 }),
    W.createStandardMaterial3D({ color: roof, roughness: 0.85, metallic: 0, side: 'double' })
  ];
  parts.forEach((part, index) => {
    const mesh = new W.Mesh3D(W.createGeometry3D(part), materials[index]);
    mesh.castShadow = index !== 1;
    mesh.receiveShadow = true;
    house.addChild(mesh);
  });
  return house;
}

/** Rows of half-round tiles on a slope from `a` to `b` along the eave and up to `e`, each row over the one below. */
function addTiles(part, a, b, e) {
  const sub = (p, q) => p.map((value, axis) => value - q[axis]),
    across = sub(b, a),
    up = sub(e, a),
    wide = Math.hypot(...across),
    high = Math.hypot(...up);
  const x = across.map(value => value / wide),
    y = up.map(value => value / high),
    z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const columns = Math.round(wide / 0.2),
    rows = Math.round(high / 0.3),
    pitch = wide / columns,
    course = high / rows,
    arc = 8;
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const first = part.positions.length / 3;
      for (const [along, lift] of [
        [-0.04, 0.05],
        [course, 0.015]
      ])
        for (let i = 0; i <= arc; i++) {
          const turn = (i / arc) * Math.PI,
            side = (column + 0.5) * pitch - Math.cos(turn) * pitch * 0.5,
            out = Math.sin(turn) * pitch * 0.32 + lift;
          for (let axis = 0; axis < 3; axis++) {
            part.positions.push(a[axis] + x[axis] * side + y[axis] * (row * course + along) + z[axis] * out);
            part.normals.push(-x[axis] * Math.cos(turn) + z[axis] * Math.sin(turn));
          }
          part.uvs.push(i / arc, along);
        }
      for (let i = 0; i < arc; i++) {
        const at = first + i;
        part.indices.push(at, at + 1, at + arc + 2, at, at + arc + 2, at + arc + 1);
      }
    }
}
