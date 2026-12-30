// SPDX-License-Identifier: Apache-2.0
// A sheltered cove. All positions are in metres. Shore, stones and leaves use
// the same height function, so moving the camera never changes the shallows.
const TAU = Math.PI * 2;

export function bedY(x, z) {
  const shore = 6 + 0.52 * Math.sin(0.33 * x) + 0.33 * Math.sin(0.16 * x);
  const d = z - shore;
  const relief =
    Math.sin(0.74 * x) * Math.cos(0.85 * z + 0.28 * x) + 0.45 * Math.sin(1.9 * x) * Math.sin(1.5 * z - 0.6 * x);
  return 0.18 * d + 0.048 * Math.min(1, Math.abs(d)) * relief - 0.009 * Math.max(0, -z - 10) ** 2;
}

// Keep the inner cove dense, then widen the cells towards the horizon.
function sand(W, kit, random) {
  const positions = [],
    colors = [],
    uvs = [],
    indices = [];
  const axis = [];
  for (let i = -44; i <= 44; i++) {
    const far = Math.max(0, Math.abs(i) - 32);
    axis.push(0.25 * i + Math.sign(i) * 39 * (far / 12) ** 2);
  }
  for (const z of axis) {
    for (const x of axis) {
      const y = bedY(x, z);
      const mottling = 0.9 + 0.05 * Math.sin(x * 1.7 + z) + 0.05 * Math.cos(z * 3 - x * 0.4);
      const wet = 1 - 0.31 * Math.exp(-((y - 0.06) ** 2) / 0.036);
      const shade = wet * mottling;
      positions.push(x, y, z);
      colors.push(shade, shade, shade);
      uvs.push(x / 4, z / 4 + 0.031 * Math.sin(0.87 * x + 0.41 * z) + 0.02 * Math.cos(z * 1.55 - x * 0.8));
      if (x === axis[0] || z === axis[0]) continue;
      const end = positions.length / 3 - 1,
        a = end - axis.length - 1;
      indices.push(a, end - 1, a + 1, a + 1, end - 1, end);
    }
  }

  // Rippled sand packed by the surf. The fine grain stays in the material,
  // independent of the geometry spacing and of the water's own wave phase.
  const size = 256;
  const maps = kit.surface({
    color: 0xffe8b9,
    size,
    grain: 24,
    seed: 69,
    strength: 0.29,
    roughness: 0.84,
    vary: 0.18
  });
  const albedo = maps.map.source.data,
    normal = maps.normalMap.source.data;
  for (let j = 0, offset = 0; j < size; j++) {
    for (let i = 0; i < size; i++, offset += 4) {
      const u = (i * TAU) / size,
        v = (j * TAU) / size;
      const phase = 13 * v + 0.85 * Math.sin(3 * u + v) + 0.48 * Math.cos(2 * u - 3 * v);
      const strength = 0.7 + 0.3 * Math.sin(u - 2 * v);
      const grain = random() ** 8;
      const shade = 0.94 + 0.092 * strength * Math.sin(phase) - 0.17 * grain;
      for (let channel = 0; channel < 3; channel++)
        albedo[offset + channel] = Math.min(255, albedo[offset + channel] * shade);
      const nx = (normal[offset] - 127.5) / 127.5;
      const ny = (normal[offset + 1] - 127.5) / 127.5 - 0.19 * strength * Math.cos(phase);
      const scale = 127.5 / Math.hypot(nx, ny, 1);
      normal[offset] = 127.5 + nx * scale;
      normal[offset + 1] = 127.5 + ny * scale;
      normal[offset + 2] = 127.5 + scale;
    }
  }
  return new W.Mesh3D(
    W.createGeometry3D({ positions, indices, colors, uvs }),
    W.createStandardMaterial3D({ ...maps, vertexColors: true, roughness: 1 })
  );
}

// Round the pebbles, keeping sharper faces on the exposed basalt.
function stone(W, detail, rounded) {
  const geometry = W.createIcosahedronGeometry3D({ radius: 1, detail, smooth: rounded });
  const position = geometry.getAttribute('position'),
    p = position.data;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const r = 1 + (rounded ? 0.08 : 0.19) * Math.cos(4.7 * z - 1.8 * y) * Math.sin(3.2 * x + y);
    p[i] = x * r + 0.09 * y;
    p[i + 1] = y * (0.93 + 0.08 * Math.sin(x * 3.8 + z));
    p[i + 2] = z * r;
  }
  position.touch();
  if (!rounded) geometry.computeNormals();
  return geometry;
}

function eelgrass(W, random) {
  const positions = [],
    colors = [],
    indices = [];
  for (let i = 0; i < 9; i++) {
    const angle = i * 2.4,
      dx = Math.cos(angle),
      dz = Math.sin(angle);
    const h = 0.53 + 0.47 * random(),
      reach = 0.18 + random() * 0.44;
    for (let j = 0; j <= 3; j++) {
      const f = j / 3,
        spread = 0.1 + reach * f * f,
        width = (1 - f * f * 0.9) * 0.06;
      const a = positions.length / 3;
      for (const side of [-1, 1]) {
        positions.push(dx * spread - dz * width * side, h * f, dz * spread + dx * width * side + 0.3 * f * f);
        colors.push(0.03 + 0.29 * f, 0.1 + 0.49 * f, 0.04 + 0.07 * f);
      }
      if (j) indices.push(a - 2, a - 1, a, a, a - 1, a + 1);
    }
  }
  return W.createGeometry3D({ positions, colors, indices });
}

export function addShore(lab) {
  const { world3d: W, kit, scene } = lab,
    random = lab.seeded(1703);
  const group = scene.addChild(new W.Object3D());
  group.name = 'tidal-shore';
  function attach(name, mesh) {
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    return group.addChild(mesh);
  }
  attach('sand', sand(W, kit, random));

  // Each collection is one draw. Individual stones use linear RGB tints.
  function batch(name, geometry, places, grass = false) {
    const material = W.createStandardMaterial3D({
      roughness: 0.83,
      vertexColors: grass,
      side: grass ? 'double' : 'front'
    });
    const mesh = attach(name, new W.InstancedMesh3D(geometry, material, places.length));
    const rotation = [0, 0, 0, 1];
    for (let i = 0; i < places.length; i++) {
      const [x, y, z, scale, tint, tilt] = places[i];
      W.quatFromEuler(rotation, tilt, TAU * random(), 0);
      mesh.setTransformAt(i, [x, y, z], rotation, scale);
      mesh.setColorAt(i, ...tint);
    }
  }

  const pebbles = [],
    grass = [],
    reefs = [];
  const shell = [0.89, 0.62, 0.33],
    amber = [0.9, 0.28, 0.056],
    terra = [0.68, 0.081, 0.035];
  const slate = [0.092, 0.15, 0.163],
    moss = [0.14, 0.26, 0.12];
  const palette = [shell, amber, terra, slate, moss];
  function pebble(x, z, r, tint) {
    pebbles.push([x, bedY(x, z) + r * 0.19, z, [r, r * (0.33 + random() * 0.32), r * 0.81], tint, -0.18]);
  }
  // Leave bare sand between the warm patches. The near camera can see each
  // group through the water and against the finer pale ridges behind it.
  for (const [x, z, size, tint] of [
    [-1.48, 1.54, 0.39, terra],
    [0.83, 2.26, 0.29, amber],
    [1.72, 0.12, 0.43, terra],
    [-0.35, -1.07, 0.45, amber],
    [-2.81, -0.6, 0.31, shell],
    [2.44, 3.48, 0.25, slate],
    [0.08, 3.35, 0.16, terra],
    [0.3, 0.85, 0.14, slate],
    [-2.2, 3.56, 0.19, amber]
  ]) {
    pebble(x, z, size, tint);
    for (let i = 0; i < 5; i++) {
      const a = TAU * random(),
        d = size * (1.12 + 1.6 * random());
      pebble(x + Math.cos(a) * d, z + Math.sin(a) * d, size * (0.13 + 0.25 * random()), palette[i]);
    }
  }
  for (let i = 0; i < 94; i++) {
    const x = (random() - 0.5) * 20,
      z = random() * 14 - 7;
    pebble(x, z, 0.038 + 0.14 * random() ** 3, palette[i % palette.length]);
  }
  batch('shells-and-pebbles', stone(W, 1, true), pebbles);

  for (const [x, z] of [
    [-1.94, 1.2],
    [1.4, 2.25],
    [2.5, -0.7],
    [-0.84, -1.21],
    [-3.2, -3.5],
    [-3.6, 2.1],
    [4.35, 0.72],
    [3.6, -4.2],
    [-4.7, -0.4],
    [-0.53, -6]
  ]) {
    for (let i = 0; i < 5; i++) {
      const px = x + random() * 0.74 - 0.37,
        pz = z + random() * 0.58 - 0.29;
      const h = 0.18 + random() * 0.26;
      grass.push([px, bedY(px, pz) - 0.025, pz, [h, h, h], [0.7 + random() * 0.3, 0.8, 0.83], 0]);
    }
  }
  batch('eelgrass', eelgrass(W, random), grass, true);

  // Rough outcrops flank the view. Sink the distant islands well below the
  // troughs, with green crowns following the rock rather than the water.
  for (const [x, z, radius, rise] of [
    [-6.8, 1.5, 1.9, 1.2],
    [-8.9, -1.5, 2.8, 2.1],
    [-12.3, -4.2, 3.2, 2.6],
    [7.8, 0.9, 2.2, 1.5],
    [9.5, -3.8, 3.4, 2.35],
    [13, -7, 4.2, 3.1],
    [-32, -34, 9.5, 7.5],
    [-40, -28, 9, 10],
    [16, -42, 9, 5.6],
    [25, -39, 8.5, 9.1]
  ]) {
    const base = Math.max(-2.6, bedY(x, z) - 0.22);
    const height = rise - base;
    reefs.push([x, base, z, [radius, height, 0.8 * radius], [0.19, 0.171, 0.14], 0.16]);
    if (radius > 4)
      reefs.push([
        x,
        base + 0.61 * height,
        z,
        [0.73 * radius, height * 0.45, 0.6 * radius],
        [0.094, 0.23, 0.069],
        0.15
      ]);
    for (let i = 0; i < 7; i++) {
      const angle = i * 2.4,
        distance = radius * (0.64 + 0.64 * random());
      const px = x + Math.cos(angle) * distance,
        pz = z + Math.sin(angle) * distance;
      const span = radius * (0.16 + 0.35 * random());
      reefs.push([
        px,
        Math.max(-1.5, bedY(px, pz)),
        pz,
        [span, span * 1.1, span * 0.82],
        i % 2 ? [0.28, 0.235, 0.175] : [0.105, 0.116, 0.094],
        0.3 * random()
      ]);
    }
  }
  batch('reef', stone(W, 1, false), reefs);
  return group;
}
