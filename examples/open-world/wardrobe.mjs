// SPDX-License-Identifier: Apache-2.0
// A night watch on the lantern gallery. Changing clothes leaves the moving skeleton, grip target and springs intact.
import { createWalker } from './motion/walker.mjs';

const TAU = 2 * Math.PI;
const paint = (W, color, metallic = 0, roughness = 0.46) => W.createStandardMaterial3D({ color, metallic, roughness });

/** The same inlaid floor and lacquer screen surround the circular camera path. */
function gallery({ world3d: W, kit, scene, renderer }) {
  renderer.exposure = 1;
  kit.addSky({ size: 128, intensity: 0.47 });
  scene.background = [0.018, 0.042, 0.081];
  scene.fog = { kind: 'linear', color: scene.background, near: 4, far: 16 };
  const moon = kit.addSun({
    direction: [-0.65, 0.92, -0.34],
    intensity: 2.1,
    color: 0xa5ceff,
    distance: 13,
    cascades: 2
  });
  moon.shadow.normalBias = 0.009;
  const key = scene.addChild(W.createPointLight3D({ color: 0xffdfbd, intensity: 5.8, range: 5 }));
  kit.addGround({ size: 30, tile: 2.75, color: 0x434351, grain: 12, vary: 0.23, roughness: 0.58 });
  const brass = paint(W, 0xba8653, 0.62);
  const walnut = paint(W, 0x662722);
  const slate = paint(W, 0x1a2b39);
  const paper = new Uint8Array(128 * 128 * 4);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const flare = Math.sin((Math.PI * (y + 0.5)) / 128);
      const rib = x % 16 === 0 || y % 10 === 0 ? 0.68 : 1;
      const i = (x + y * 128) * 4;
      paper[i] = (120 + 130 * flare) * rib;
      paper[i + 1] = (15 + 175 * flare * flare) * rib;
      paper[i + 2] = (6 + 85 * flare ** 3) * rib;
      paper[i + 3] = 255;
    }
  }
  const light = new W.Texture3D({ width: 128, height: 128, data: paper }, { colorSpace: 'srgb' });
  const glow = W.createStandardMaterial3D({
    map: light,
    emissive: 0xffffff,
    emissiveMap: light,
    emissiveIntensity: 2.25
  });
  const center = 1.5;
  for (const radius of [1.12, 1.17, 1.84, 1.89, 3.8]) {
    const band = W.createRingGeometry3D({ innerRadius: radius, outerRadius: radius + 0.014, thetaSegments: 160 });
    const ring = scene.addChild(new W.Mesh3D(band, brass));
    ring.setPosition(center, 0.001, 0).setRotation(-Math.PI / 2, 0, 0);
    ring.receiveShadow = true;
  }

  const box = W.createBoxGeometry3D();
  const cylinder = W.createCylinderGeometry3D({ radiusTop: 1, radiusBottom: 1, height: 1, radialSegments: 16 });
  // One draw per repeated shape, including the brass caps and the window lattice.
  function repeat(geometry, material, count, radius, y, scale, phase = 0) {
    const row = scene.addChild(new W.InstancedMesh3D(geometry, material, count));
    for (let i = 0; i < count; i++) {
      const a = (TAU * (i + phase)) / count;
      const q = [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
      row.setTransformAt(i, [center + radius * Math.sin(a), y, radius * Math.cos(a)], q, scale);
    }
  }
  repeat(box, slate, 24, 7.65, 3, [2.05, 6, 0.12], 0.5);
  repeat(box, walnut, 24, 7.0, 3.32, [1.95, 0.12, 0.76], 0.5);
  repeat(box, brass, 24, 6.6, 3.33, [1.76, 0.025, 0.05], 0.5);
  repeat(box, walnut, 168, 7.41, 1.95, [0.027, 2.54, 0.035]);
  for (const y of [0.54, 0.72, 3.03, 3.22]) repeat(box, walnut, 24, 7.33, y, [1.97, 0.07, 0.11], 0.5);
  repeat(cylinder, walnut, 24, 7.18, 2, [0.103, 4, 0.103]);
  repeat(cylinder, brass, 24, 7.18, 0.66, [0.117, 0.075, 0.117]);
  repeat(cylinder, brass, 12, 6.76, 2.76, [0.013, 1.0, 0.013], 0.28);
  repeat(cylinder, glow, 12, 6.76, 2.025, [0.145, 0.47, 0.145], 0.28);
  for (const y of [1.77, 2.28]) repeat(cylinder, brass, 12, 6.76, y, [0.154, 0.045, 0.154], 0.28);
  repeat(cylinder, walnut, 12, 6.76, 1.62, [0.016, 0.26, 0.016], 0.28);
  return key;
}

// Round the shared boundaries once. The middle strip absorbs the odd row in either direction.
function clothRows(size) {
  if (size !== 512 && size !== 768 && size !== 1024) throw new RangeError('Expected a cloth size of 512, 768 or 1024');
  return [0, Math.round(size / 3), Math.round((2 * size) / 3), size];
}

// A single woven atlas. From top to bottom: crossed collar and back medallion, scalloped hem, two matching cuffs.
export function weave(palette, size = 768) {
  const rows = clothRows(size);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0, panel = 0; y < size; y++) {
    if (y === rows[panel + 1]) panel++;
    const v = (y - rows[panel] + 0.5) / (rows[panel + 1] - rows[panel]);
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const front = u < 0.5 ? u : u - 1;
      const twill = Math.sin(TAU * (u * 48 + v * 12)) * Math.sin(TAU * (u * 48 - v * 12));
      const thread = Math.sin((x + y) * 2.1) * 3 + twill * (palette ? 2 : 7);
      let gold = false,
        dark = false,
        red = false;
      if (panel === 0) {
        const collar = Math.abs(front + (1 - v) * 0.28);
        dark = collar < 0.048 || v > 0.925;
        red = collar < 0.021 || v > 0.973;
        gold = Math.abs(collar - 0.036) < 0.005 || Math.abs(v - 0.94) < 0.008;
        const dx = (u - 0.5) * 2,
          dy = v - 0.6,
          r = Math.hypot(dx, dy);
        const petals = 0.109 + 0.042 * Math.cos(8 * Math.atan2(dy, dx));
        if (r < 0.185) {
          dark = true;
          red = r < 0.087;
          gold = r < 0.035 || Math.abs(r - petals) < 0.009 || Math.abs(r - 0.17) < 0.005;
        }
      } else {
        const edge = panel === 1 ? Math.min(1 - v, Math.abs(front) * 2.6) : 1 - v;
        const wave = v + 0.037 * Math.cos(TAU * u * (panel === 1 ? 12 : 5));
        dark = edge < 0.13;
        red = edge < 0.037 || (edge > 0.08 && edge < 0.105);
        gold =
          Math.abs(edge - 0.042) < 0.009 ||
          Math.abs(edge - 0.121) < 0.006 ||
          (edge > 0.14 && (Math.abs(wave - 0.77) < 0.008 || Math.abs(wave - 0.802) < 0.005));
      }
      const rgb = palette
        ? palette[gold ? 3 : red ? 2 : dark ? 1 : 0]
        : gold
          ? 0xffce72
          : red
            ? 0xb83231
            : dark
              ? 0x151c37
              : 0x116465;
      const at = (y * size + x) * 4;
      data[at] = Math.min(255, (rgb >> 16) + thread);
      data[at + 1] = ((rgb >> 8) & 255) + thread;
      data[at + 2] = (rgb & 255) + thread;
      data[at + 3] = 255;
    }
  }
  return { width: size, height: size, data };
}

// The procedural walker lays out torso, skirt and sleeves as separate grids. Keep their joint indices and bind pose.
// Copy only the positions and UVs that will change. Never tailor the geometry shared by the original walkers.
export function tailor(W, source, fullness = 1, size = 768) {
  const rows = clothRows(size);
  const geometry = new W.Geometry3D();
  for (const [name, attribute] of source.attributes) geometry.setAttribute(name, attribute);
  const positions = source.getAttribute('position').data.slice();
  const uv = source.getAttribute('uv').data.slice();
  let panel = 0;
  for (let first = 0; first < uv.length; panel++) {
    let end = first + 2,
      repeat = 0;
    while (end < uv.length && uv[end + 1] >= uv[end - 1]) {
      repeat = Math.max(repeat, uv[end]);
      end += 2;
    }
    // Both sleeves share the third strip. Keep two texels of filtering room on every side.
    const strip = Math.min(2, panel);
    const top = rows[strip],
      height = rows[strip + 1] - top;
    for (let i = first; i < end; i += 2) {
      const u = uv[i] / repeat,
        v = uv[i + 1] * 0.5;
      uv[i] = (2 + u * (size - 4)) / size;
      uv[i + 1] = (top + 2 + v * (height - 4)) / size;
      if (panel === 1) {
        // The split hem flares towards the back. The waist still meets the belt in exactly the same place.
        const at = (i / 2) * 3;
        const lift = (1 + Math.cos(u * TAU)) * v * v * fullness;
        positions[at] *= 1 + 0.19 * v * v * fullness;
        positions[at + 1] += lift * 0.082;
        positions[at + 2] *= 1 + 0.09 * v * v * fullness;
      }
    }
    first = end;
  }
  if (panel !== 4) throw Error('Expected four panels in the walker coat');
  geometry.setIndex(source.index.data);
  geometry.setAttribute('position', new W.Attribute3D(positions, 3));
  geometry.setAttribute('uv', new W.Attribute3D(uv, 2));
  return geometry;
}

function ornaments(W) {
  const gold = paint(W, 0xeac17c, 0.74, 0.23);
  const stone = paint(W, 0x6ee5b7, 0.17, 0.19);
  const hide = paint(W, 0x40222a);
  const bead = W.createSphereGeometry3D({ radius: 1, widthSegments: 20, heightSegments: 12 });
  const band = W.createCylinderGeometry3D({ radiusTop: 1, radiusBottom: 1, height: 1, radialSegments: 32 });
  function attach(parent, geometry, material, position, scale) {
    const mesh = parent.addChild(new W.Mesh3D(geometry, material));
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh.setPosition(...position).setScale(...scale);
  }
  const crown = new W.Object3D();
  crown.name = 'kingfisher';
  crown.setPosition(0, 0.193, 0);
  attach(crown, band, gold, [0, 0, 0], [0.076, 0.011, 0.102]);
  attach(crown, bead, stone, [0, 0.021, 0.096], [0.012, 0.021, 0.009]);
  // The pin runs through the hair, with a jade bead on each end and paired gilt leaves above the forehead.
  attach(crown, band, gold, [0, 0.015, -0.039], [0.0035, 0.233, 0.0035]).setRotation(0, 0, Math.PI / 2);
  for (const side of [-1, 1]) {
    attach(crown, bead, stone, [side * 0.116, 0.015, -0.039], [0.0085, 0.0085, 0.0085]);
    for (let i = 0; i < 3; i++) {
      const x = side * (0.016 + i * 0.019);
      attach(
        crown,
        bead,
        gold,
        [x, 0.028 - i * 0.006, 0.094 - i * 0.011],
        [0.009, 0.04 - i * 0.005, 0.004]
      ).setRotation(-0.42, 0, -side * (0.34 + i * 0.27));
    }
  }
  const clasp = new W.Object3D();
  clasp.name = 'jade clasp';
  clasp.setPosition(0, 0.055, 0.159);
  attach(clasp, bead, gold, [0, 0, 0], [0.044, 0.032, 0.012]);
  attach(clasp, bead, stone, [0, 0, 0.01], [0.033, 0.023, 0.009]);
  const cuff = new W.Object3D();
  cuff.name = 'gilt vambrace';
  attach(cuff, band, hide, [0, 0, 0], [0.054, 0.094, 0.058]);
  for (const y of [-0.042, 0.025, 0.041]) {
    attach(cuff, band, gold, [0, y, 0], [0.055, 0.007, 0.059]);
  }
  const wrist = side =>
    cuff
      .clone()
      .setPosition(side * 0.036, -0.174, 0.017)
      .setRotation(-0.1, 0, side * 0.197);
  return { crown, clasp, wrist };
}

function dressBase(W, figure) {
  // The original belt intersects the flared skirt. Widen just this instance, without moving its two spring chains.
  const belt = figure.bones.hips.children.find(node => node instanceof W.Mesh3D);
  belt.setScale(0.189, 0.06, 0.157);
  // The lower trouser cuffs are entirely inside the boot shafts. Hide only those faces, on a private index.
  const leg = figure.meshes.trousers;
  const original = leg.geometry;
  const body = new W.Geometry3D();
  for (const [name, attribute] of original.attributes) body.setAttribute(name, attribute);
  const positions = original.getAttribute('position').data;
  const indices = original.index.data,
    keep = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    if (Math.max(positions[3 * a + 1], positions[3 * b + 1], positions[3 * c + 1]) > 0.265) keep.push(a, b, c);
  }
  leg.geometry = body.setIndex(keep);
  // A folded stand collar rises from the shoulders to just under the jaw.
  const collar = W.createLatheGeometry3D(
    [
      [0.054, 0.084],
      [0.071, 0.087],
      [0.075, 0.078],
      [0.071, 0.071],
      [0.076, 0.061],
      [0.073, 0.049],
      [0.09, 0.023],
      [0.105, 0.005]
    ],
    { segments: 64 }
  );
  const silk = W.createStandardMaterial3D({ color: 0x6f2026, roughness: 0.54, side: 'double' });
  const mesh = figure.bones.neck1.addChild(new W.Mesh3D(collar, silk));
  mesh.setPosition(0, 0, 0.008);
  mesh.receiveShadow = true;
}

export default {
  title: 'Lantern watch / 灯下换装',
  toggles: [
    { key: 'brocade', label: 'Brocade coat / 织金外袍', on: true },
    { key: 'crest', label: 'Jade crown / 点翠发冠', on: true },
    { key: 'guard', label: 'Bracers and clasp / 护腕与带扣', on: true },
    { key: 'close', label: 'Close view / 近景', on: false },
    { key: 'rear', label: 'Back view / 背面', on: false },
    { key: 'wind', label: 'Wind / 风', on: true }
  ],
  async setup(lab) {
    lab.need('createCharacterAssembly3D', 'createFacePlayer3D', 'createSpringBones3D', 'createSilkMaterial3D');
    const { world3d: W, scene, kit } = lab;
    const key = gallery(lab);
    const walker = createWalker(W, kit);
    const { object, figure, weapon, springs } = walker;
    const { skeleton, meshes } = figure;
    const base = meshes.coat;
    const wardrobe = W.createCharacterAssembly3D(object, skeleton);
    const stats = { loads: 0, released: 0, changes: 0 };
    // Keep the original left-hand IK target in the spear hierarchy. No hand or weapon transforms are reset.
    await wardrobe.apply({
      'base-coat': { node: base.removeFromParent(), skin: true, bindMatrix: base.bindMatrix },
      spear: { node: weapon.removeFromParent(), joint: 'handR' }
    });
    dressBase(W, figure);
    const { crown, clasp, wrist } = ornaments(W);
    // This second stage replaces the kit's plain face and its eye spheres. Keep the same head and hair bones.
    const { giveFace } = await import('./film/head.mjs');
    for (const eye of [figure.bones.eyeL, figure.bones.eyeR]) eye.visible = false;
    const head = giveFace(W, figure, { skin: 0xc68e6d, hair: 0x1d1512, jaw: 0.27, iris: [0.09, 0.047, 0.026] });
    // Only the blink and gaze tracks run in this silent scene. Avoid uploading the film's speech and expression shapes.
    for (const { geometry } of head.children) {
      geometry.setMorphTargets(geometry.morphTargets.filter(target => /^eye(Blink|Look)/.test(target.name)));
    }
    const face = W.createFacePlayer3D(head, { idle: { seed: 43 } });

    // The lab also runs offline. Load the pattern on demand and build its skin from the untouched source panel.
    // The CPU pattern survives a change of coat. Each coat owns its texture, material and geometry.
    let pattern;
    async function loadCoat() {
      pattern ??= Promise.resolve().then(weave);
      const map = new W.Texture3D(await pattern, { colorSpace: 'srgb', wrapS: 'clamp', wrapT: 'clamp', anisotropy: 4 });
      const geometry = tailor(W, base.geometry);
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
      node.name = 'kingfisher brocade';
      node.castShadow = node.receiveShadow = true;
      stats.loads++;
      return {
        node,
        skin: true,
        bindMatrix: base.bindMatrix,
        hide: ['base-coat'],
        release() {
          geometry.dispose();
          material.dispose();
          map.dispose();
          stats.released++;
        }
      };
    }

    async function dress() {
      const change = {};
      if (lab.isOn('brocade') !== !!wardrobe.get('coat')) change.coat = lab.isOn('brocade') ? loadCoat : null;
      if (lab.isOn('crest') !== !!wardrobe.get('crest')) {
        change.crest = lab.isOn('crest') ? { node: crown.clone(), joint: 'head' } : null;
      }
      if (lab.isOn('guard') !== !!wardrobe.get('clasp')) {
        const on = lab.isOn('guard');
        change.clasp = on ? { node: clasp.clone(), joint: 'hips' } : null;
        change.left = on ? { node: wrist(1), joint: 'foreArmL' } : null;
        change.right = on ? { node: wrist(-1), joint: 'foreArmR' } : null;
      }
      if (!Object.keys(change).length) return false;
      const applied = await wardrobe.apply(change);
      if (applied) stats.changes++;
      lab.note('Outer coat / 外袍', wardrobe.get('coat')?.name ?? 'plain / 素衣');
      lab.note('Loaded / released · 装入与释放', stats.loads + ' / ' + stats.released);
      return applied;
    }
    await dress();
    scene.addChild(object);
    lab.note('Bones / spring chains · 骨骼与弹簧链', skeleton.bones.length + ' / ' + springs.chainCount);

    // onToggle immediately announces every initial value. Coalesce later edits from the same lab.set() into one swap.
    let ready = false,
      revision = 0,
      pending = Promise.resolve();
    lab.onToggle(name => {
      if (name === 'wind') springs.wind.set(lab.isOn('wind') ? [-1.5, 0, 0.44] : [0, 0, 0]);
      if (!ready || !['brocade', 'crest', 'guard'].includes(name)) return;
      const ticket = ++revision;
      pending = pending.then(async () => {
        if (ticket !== revision) return;
        const changed = await dress();
        // A paused lab may have finished drawing before the load resolved. Redraw without advancing the clip.
        if (changed && ticket === revision) lab.renderer.render(scene, lab.camera);
      });
    });
    ready = true;

    const target = scene.addChild(new W.Object3D());
    walker.look.target = target;
    let posed = false;
    lab.onFrame((dt, time) => {
      if (dt > 0 || !posed) {
        const yaw = 2 * Math.atan2(object.quaternion[1], object.quaternion[3]) - 0.26 + 0.17 * Math.sin(time * 1.7);
        target.setPosition(object.position[0] + Math.sin(yaw), 1.64, object.position[2] + Math.cos(yaw));
        walker.update(dt);
        face.update(dt);
        posed = true;
      }
      const [x, , z] = object.position;
      const facing = 2 * Math.atan2(object.quaternion[1], object.quaternion[3]);
      const angle = facing + (lab.isOn('rear') ? 2.73 : -0.44);
      const close = lab.isOn('close');
      const distance = (close ? 1.42 : 3.24) / Math.min(1, lab.camera.aspect * 1.3);
      key.setPosition(x + 1.78 * Math.sin(facing - 0.9), 2.37, z + 1.78 * Math.cos(facing - 0.9));
      lab.look(
        [x + distance * Math.sin(angle), close ? 1.58 : 1.4, z + distance * Math.cos(angle)],
        [x, close ? 1.37 : 1.19, z]
      );
    });
    lab.walker = walker;
    lab.face = face;
    lab.wardrobe = wardrobe;
    lab.outfit = { stats, settled: () => pending };
  }
};
