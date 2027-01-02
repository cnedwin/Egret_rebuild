// SPDX-License-Identifier: Apache-2.0
// Fixed paths and self-made geometry. Both the host and a browser can render these four scenes.
import * as W from '@egret/engine/world3d';

const material = (color, extra) => W.createStandardMaterial3D({ color, roughness: 0.66, ...extra });
const box = W.createBoxGeometry3D;
const sphere = W.createSphereGeometry3D;
const at = (scene, geometry, surface, x, y, z) => {
  const mesh = new W.Mesh3D(geometry, surface);
  mesh.setPosition(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return scene.addChild(mesh);
};
const asset = async file => {
  const response = await fetch(file);
  if (!response.ok) throw Error(file);
  return new Uint8Array(await response.arrayBuffer());
};
const block = async file => {
  const { source, colorSpace } = await W.parseKtx2Desktop3D(await asset(file));
  return new W.Texture3D(source, { colorSpace });
};

async function relief(scene, camera, enhanced, readFile) {
  const raw = await readFile('relief.ktx2');
  const detail = await W.parseKtx2Desktop3D(raw);
  const large = new W.Texture3D(detail.source);
  let reads = 0;
  const read = async (offset, length) => {
    reads++;
    return raw.subarray(offset, offset + length);
  };
  const tiles = [];
  for (let i = 0; i < 9; i++) {
    const normalMap =
      i === 4 ? large : await W.createStreamedTexture3D(read, { tailEdge: 512, detailScale: i === 3 ? 8 : 1 });
    tiles.push(normalMap);
    at(
      scene,
      box({ width: 2.9, height: 2.9, depth: 0.4 }),
      material(i === 4 ? 0xbc854b : 0x40848a, { normalMap, normalScale: 0.7 }),
      ((i % 3) - 1) * 3,
      Math.floor(i / 3) * 3 + 1.6,
      0
    );
  }
  return {
    tiles,
    update(i) {
      const z = 10 - Math.sin((i * Math.PI) / 60) ** 2 * 5;
      camera.setPosition(-2 + Math.cos((i * Math.PI) / 60), 4.5, z).lookAt(-0.6, 4.5, 0);
    },
    stats: () => ({ reads })
  };
}

// A jointed horse, progressively farther from the camera. All 32 joints have weighted vertices.
function horse() {
  const b = W.createGeometryBuilder3D();
  const part = sphere({ radius: 1, widthSegments: 8, heightSegments: 6 });
  const joints = [];
  function add(position, scale, bone) {
    b.add(part, { position, scale });
    for (let i = 0; i < part.vertexCount; i++) joints.push(bone, 0, 0, 0);
  }
  add([0, 1.23, 0], [0.38, 0.39, 0.9], 0);
  add([0, 1.63, 0.6], [0.27, 0.58, 0.28], 1);
  add([0, 1.94, 0.88], [0.25, 0.23, 0.4], 2);
  for (let n = 0; n < 2; n++) add([n ? 0.14 : -0.14, 2.17, 0.77], [0.056, 0.18, 0.08], n + 3);
  for (let n = 0; n < 4; n++) {
    for (let j = 0; j < 5; j++) {
      const r = j === 4 ? 0.12 : 0.16 - j * 0.019;
      add([n % 2 ? 0.21 : -0.21, 1.074 - j * 0.24, n < 2 ? 0.52 : -0.55], [r, 0.2, r], 5 + n * 5 + j);
    }
  }
  for (let j = 0; j < 7; j++) add([0, 1.28 - j * 0.13, -0.81 - j * 0.058], [0.096, 0.18, 0.12], 25 + j);
  const shape = b.build();
  shape.setAttribute('joints', new W.Attribute3D(Uint16Array.from(joints), 4));
  shape.setAttribute(
    'weights',
    new W.Attribute3D(
      Float32Array.from(joints, (_, i) => (i % 4 === 0 ? 1 : 0)),
      4
    )
  );
  return shape;
}

function riders(scene, camera, enhanced) {
  const geometry = horse();
  const ceramic = material(0x9b5133),
    gold = material(0xd8b759);
  const clips = [1, 0.5].map((duration, which) =>
    W.createAnimationClip3D({
      name: which ? 'gallop' : 'walk',
      tracks: Array.from({ length: 4 }, (_, n) => {
        const a = (n === 0 || n === 3 ? 1 : -1) * (which ? 0.55 : 0.28);
        const q = angle => [...W.quatFromAxisAngle([0, 0, 0, 1], [1, 0, 0], angle)];
        return {
          targetName: 'joint' + (5 + 5 * n),
          path: 'quaternion',
          times: [0, duration / 2, duration],
          values: [...q(-a), ...q(a), ...q(-a)]
        };
      })
    })
  );
  function rig() {
    const root = new W.Object3D(),
      mesh = root.addChild(new W.Mesh3D(geometry, ceramic)),
      bones = [];
    mesh.castShadow = mesh.receiveShadow = true;
    for (let j = 0; j < 32; j++) {
      const bone = new W.Bone3D();
      bone.name = 'joint' + j;
      const leg = j >= 5 && j < 25;
      const parent = leg && (j - 5) % 5 ? bones[j - 1] : mesh;
      if (leg && parent === mesh) bone.setPosition(0, 1.25, j < 15 ? 0.52 : -0.55);
      parent.addChild(bone);
      bones.push(bone);
    }
    root.updateWorldMatrices();
    mesh.bind(new W.Skeleton3D(bones));
    return { root, mesh };
  }
  const master = rig();
  const table = W.bakeAnimationTexture3D(master.root, master.mesh, clips, { fps: 30 });
  const crowd = W.createSkinnedInstancedMesh3D(geometry, ceramic, table, 100);
  crowd.castShadow = crowd.receiveShadow = true;
  if (enhanced) scene.addChild(crowd);
  const actors = [],
    socket = new Float32Array(16);
  const cap = box({ width: 0.86, height: 0.13, depth: 0.65 });
  for (let i = 0; i < 100; i++) {
    const { root, mesh } = rig();
    const phase = (i % 10) / 10;
    root.setPosition(((i % 10) - 4.5) * 1.7, 0, -Math.floor(i / 10) * 3.2);
    root.setRotation(0, -0.36, 0);
    scene.addChild(root);
    crowd.setClipAt(i, 0, { time: phase });
    const hand = enhanced ? W.createCrowdHandoff3D({ crowd, index: i, root, mesh, clips }) : undefined;
    const mixer = enhanced ? undefined : new W.AnimationMixer3D(root);
    if (mixer) {
      const action = mixer.clipAction(clips[0]);
      action.time = phase;
      action.play();
    }
    actors.push({ hand, mixer, mesh, trim: i < 5 ? at(scene, cap, gold, 0, 0, 0) : undefined });
  }
  let baked = 0;
  return {
    actors,
    crowd,
    update(i, delta = 1 / 60) {
      camera.setPosition(3.5, 3 + (i % 100) / 40, 7 + 5 * Math.sin(i / 25) ** 2).lookAt(0, 1.5, -6);
      if (enhanced) crowd.update(delta);
      baked = 0;
      for (let j = 0; j < actors.length; j++) {
        const { hand, mixer, mesh, trim } = actors[j];
        if (hand) {
          if (hand.sync(j < 10 && i % 60 < 30 ? 'live' : 'baked') === 'baked') baked++;
        } else mixer.update(delta);
        if (trim) {
          if (hand) hand.boneWorld(0, socket);
          else {
            mesh.updateWorldMatrix();
            socket.set(mesh.matrixWorld);
          }
          trim.setPosition(socket[12], socket[13] + 1.61, socket[14]).setRotation(0, -0.36, 0);
        }
      }
    },
    stats: () => ({ baked, bones: table.boneCount })
  };
}

async function gallery(scene, camera, enhanced, readFile) {
  const models = JSON.parse(new TextDecoder().decode(await readFile('stone.json')));
  const data = enhanced ? models.quality : models.simple;
  const low = new W.Geometry3D();
  for (const key of ['position', 'normal']) low.setAttribute(key, new W.Attribute3D(Float32Array.from(data[key]), 3));
  low.setIndex(data.index);
  const high = sphere({ radius: 1 });
  const middle = sphere({ radius: 1, widthSegments: 22, heightSegments: 14 });
  const lods = [];
  const jade = material(0x398775),
    brass = material(0xc28838);
  for (let i = -4; i <= 4; i++) {
    const levels = [0, 2, 4, 5].map((source, k) => ({
      source,
      distance: [0, 8, 12, 17][k],
      ready: k !== 2,
      object: new W.Mesh3D(k === 0 ? high : k === 1 ? middle : low, i % 2 ? jade : brass)
    }));
    const lod = enhanced ? new W.SparseLod3D(levels) : new W.Lod3D();
    if (!enhanced) for (const l of levels) lod.addLevel(l.object, l.distance);
    lod.hysteresis = 0.1;
    lod.setPosition(2.1 * i, 2, 0);
    scene.addChild(lod);
    lods.push(lod);
    at(scene, box({ width: 1.65, height: 1, depth: 1.65 }), material(0xc9ac7b), 2.1 * i, 0.5, 0);
  }
  return {
    lods,
    update(i) {
      camera.setPosition(Math.cos(i / 15) * 2, 3, 13 - 7 * Math.sin((i * Math.PI) / 60)).lookAt(0, 2, 0);
      if (enhanced && i >= 10) for (const lod of lods) if (lod.pending) lod.commit(lod.pending);
    },
    stats: () => ({
      lodTriangles: data.index.length / 3,
      source: lods[4].currentSource,
      wanted: lods[4].wantedSource,
      pending: lods.filter(lod => lod.pending).length
    })
  };
}

async function field(scene, camera, mode) {
  const budget = mode === 'new' ? 256 : 0;
  const group = [],
    seed = 3571;
  const bark = material(0x336247),
    stone = material(0x97856d),
    wood = material(0xb77c39);
  const types = [
    [152, W.createCylinderGeometry3D({ radiusTop: 0.12, radiusBottom: 1.1, height: 4, radialSegments: 10 }), bark, 2],
    [52, sphere({ radius: 0.94, widthSegments: 10, heightSegments: 6 }), stone, 0.3],
    [2, sphere({ radius: 1.6, widthSegments: 128, heightSegments: 92 }), wood, 1.2],
    [8, box({ width: 1.1, height: 2.9, depth: 1.2 }), wood, 1.45]
  ];
  for (const [count, geometry, surface, y] of types) {
    const places = Array.from({ length: count }, (_, n) => {
      const u = (n * 191 + seed + count) % 103;
      const x = (u / 103 - 0.5) * 82;
      return [Math.sign(x || 1) * (Math.abs(x) + 3), y, -(n * 47 + count * 3) % 77];
    });
    if (mode === 'separate') {
      for (const p of places) at(scene, geometry, surface, ...p);
    } else if (mode === 'merged') {
      const all = W.createGeometryBuilder3D();
      for (const position of places) all.add(geometry, { position });
      at(scene, all.build(), surface, 0, 0, 0);
    } else {
      const mass = W.createMassInstances3D({
        levels: [{ geometry, material: surface }],
        blockSize: 5,
        maxRepackRows: budget,
        capacity: count
      });
      for (const [i, p] of places.entries()) mass.setInstance(i, p);
      mass.castShadow = mass.receiveShadow = true;
      scene.addChild(mass);
      group.push(mass);
    }
  }
  for (const x of [-4, 4]) at(scene, box({ width: 3, height: 7, depth: 2 }), stone, x, 3.5, -22);
  // Overhang the posts so their coplanar faces cannot flicker in the comparison.
  at(scene, box({ width: 11.4, height: 1, depth: 2.4 }), wood, 0, 7, -22);
  return {
    group,
    update(i) {
      camera.setPosition(3 * Math.sin(i / 20), 3.3, 4 + Math.cos(i / 25) * 7).lookAt(0, 2, -28);
    },
    stats: () => ({
      visible: group.map(m => m.stats.visible),
      ranges: group.map(m => m.stats.ranges),
      repackedAndEdge: group.map(m => m.stats.rowsWritten)
    })
  };
}

async function grove(scene, camera, enhanced) {
  const key = enhanced ? 'new' : 'base';
  const map = await block('leaves-' + key + '.ktx2');
  const orm = await block('orm-' + key + '.ktx2');
  const leaf = material(0xffffff, { map, alphaMode: 'mask', alphaCutoff: 0.5, side: 'double' });
  const metal = material(0xdb9752, { metallicRoughnessMap: orm, occlusionMap: orm, metallic: 1, roughness: 1 });
  const card = box({ width: 1.6, height: 3.8, depth: 0.03 });
  for (let i = 0; i < 60; i++) {
    at(scene, card, leaf, ((i % 12) - 5.5) * 1.8, 2, -Math.floor(i / 12) * 8);
  }
  for (const x of [-3, 0, 3]) at(scene, sphere({ radius: 1.2 }), metal, x, 1.2, 4);
  return {
    update(i) {
      camera.setPosition(1, 4, 13 + 4 * Math.sin(i / 12)).lookAt(0, 2, 1);
    }
  };
}

export async function detailScene(name, mode, readFile = asset) {
  const scene = new W.Scene3D(),
    enhanced = mode === 'new';
  const camera = W.createPerspectiveCamera3D({ fov: 48, aspect: 16 / 9, near: 0.1, far: 200 });
  scene.background = [0.26, 0.41, 0.54];
  scene.addChild(W.createAmbientLight3D({ intensity: 0.64 }));
  const light = scene.addChild(W.createDirectionalLight3D({ intensity: 2.4, castShadow: true }));
  light.setPosition(5, 10, 7).lookAt(0, 0, 0);
  Object.assign(light.shadow, { cascades: 2, cascadeDistance: 53 });
  at(scene, box({ width: 155, depth: 200, height: 0.4 }), material(0xc1b38f), 0, -0.2, -35);
  const create = { T1: relief, T2: riders, T3: gallery, T4: field, mask: grove }[name];
  if (typeof create !== 'function') throw Error('unknown detail scene');
  const fixture = await create(scene, camera, name === 'T4' ? mode : enhanced, readFile);
  return { scene, camera, ...fixture };
}
