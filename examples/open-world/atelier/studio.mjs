// SPDX-License-Identifier: Apache-2.0
// Explicit imports keep importers, physics worlds and editors out of this player.
import {
  Attribute3D,
  Bone3D,
  Geometry3D,
  Mesh3D,
  Object3D,
  Skeleton3D,
  Texture3D,
  createBoxGeometry3D,
  createCharacterAssembly3D,
  createCharacterHead3D,
  createCylinderGeometry3D,
  createGeometry3D,
  createLimbIK3D,
  createSkinMaterial3D,
  createSilkMaterial3D,
  createHairMaterial3D,
  createEyeMaterial3D,
  createStandardMaterial3D,
  disposeSubtree3D,
  mat4Multiply,
  mat4Invert,
  quatFromEuler,
  quatMultiply,
  quatSlerp,
  vec3TransformQuat,
  Scene3D,
  createAmbientLight3D,
  createDirectionalLight3D,
  createPerspectiveCamera3D,
  createRingGeometry3D
} from '@egret/engine/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createActorLoader } from './actor.mjs';
import { createSpeech, sampleLine } from './speech.mjs';
import { climbHolds } from './traverse.mjs';
const kit = {
  Attribute3D,
  Bone3D,
  Geometry3D,
  Mesh3D,
  Object3D,
  Skeleton3D,
  Texture3D,
  createBoxGeometry3D,
  createCharacterAssembly3D,
  createCharacterHead3D,
  createCylinderGeometry3D,
  createGeometry3D,
  createLimbIK3D,
  createSkinMaterial3D,
  createSilkMaterial3D,
  createHairMaterial3D,
  createEyeMaterial3D,
  createStandardMaterial3D,
  disposeSubtree3D,
  mat4Multiply,
  mat4Invert,
  quatFromEuler,
  quatMultiply,
  quatSlerp,
  vec3TransformQuat
};
const states = {
  calm: { smile: 0 },
  smile: { smile: 0.86 },
  blink: { blink: 1 },
  listen: { brow: 0.88, eyesY: 1.25, eyesX: -1.2, smile: 0.36 },
  round: { round: 0.89, jaw: 0.45 }
};
const lamps = [
  [0.887, 0.62, 0.92, 1.304, 0.184, 0.49, 1.68, 0.076],
  [-0.45, 0.38, -1, 2.38, 0.32, 0.48, 1.36, 0.14],
  [-0.31, 0.74, 1, 0.72, 0.55, 0.32, 0.62, 0.17],
  [0.65, 0.51, 1.16, 1.18, 0.126, 0.344, 1.5, 0.1],
  [-0.56, 0.79, 0.93, 1.435, 0.201, 0.423, 1.91, 0.104]
];
// A proxy walks upright regardless of the detailed actor's selected pose.
export function frameActor(a, s, aspect) {
  const H = a.recipe.shape.height,
    action = a.actions?.name ?? 'idle';
  const full = s.view === 'body',
    close = s.view === 'face';
  const focus = full ? [0, H * 0.515, 0] : close && a.head ? a.head.pivot.getWorldPosition() : [0, H - 0.31, 0];
  if (full && action === 'climb') {
    focus[1] = H * 0.539;
    focus[2] = 0.045;
  }
  if (full && action === 'crawl') {
    focus[1] = 0.29;
    focus[2] = 0.067;
  }
  if (full && action === 'jump') focus[1] += H * 0.115;
  if (full && action === 'meditate') focus[1] = H * 0.309;
  const span =
    (close
      ? 0.34
      : full
        ? H *
          (action === 'jump'
            ? 1.39
            : action === 'crawl'
              ? 0.66
              : action === 'climb'
                ? 1.245
                : action === 'meditate'
                  ? 0.835
                  : 1.18)
        : 0.92) / s.zoom;
  focus[1] -= close ? 0.017 : 0;
  const margin = full
    ? action === 'spear'
      ? 1.35
      : action === 'slash'
        ? 1.11
        : action === 'crawl'
          ? 2.12
          : ['guard', 'hold', 'meditate'].includes(action)
            ? 0.95
            : 0.74
    : 0.85;
  const d = span / (2 * Math.tan((8.5 * Math.PI) / 180) * Math.min(1, aspect / margin));
  return { full, focus, distance: d };
}

// A fresh actor can seek the current cycle but cannot reconstruct the
// outgoing pose of an interrupted blend. Keep the live camera during it.
export function comparisonReady(actor) {
  return !!actor && (!actor.actions || actor.actions.blend === 1);
}

export async function createStudio(
  canvas,
  { gl = false, worker, powerOfTwo = false, clay = false, strictWorker = false } = {}
) {
  const options = { canvas, toneMapping: 'aces', exposure: 0.52, antialias: true, shadowAtlasSize: 2048 };
  let renderer,
    backend = 'WebGPU';
  if (!gl && navigator.gpu)
    try {
      renderer = await createWebGPURenderer3D(options);
    } catch (error) {
      console.warn(error.message);
    }
  if (!renderer) {
    renderer = createWebGL2Renderer3D(options);
    backend = 'WebGL2';
  }
  renderer.device?.addEventListener('uncapturederror', (e) => console.error(e.error.message));
  const scene = new Scene3D(),
    camera = scene.addChild(createPerspectiveCamera3D({ fov: 17, aspect: 1, near: 0.05, far: 40 }));
  const sun = (color, intensity, x, y, z) => {
    const light = scene.addChild(createDirectionalLight3D({ color, intensity, castShadow: false }));
    light.setPosition(x, y, z).lookAt(0, 0, 0);
    return light;
  };
  const fill = scene.addChild(createAmbientLight3D({ color: 0xfff7f1, intensity: 0.61 }));
  const key = sun(0xffefde, 1.93, -0.69, 1.02, 0.94),
    soft = sun(0xd8e3ff, 0.14, -0.86, 0.21, 0.89),
    rim = sun(0xffcead, 1.14, -1.3, 0.23, -0.69),
    bounce = sun(0xf4d8bb, 0.09, 0, -1, 0.12);
  key.castShadow = true;
  Object.assign(key.shadow, {
    extent: 1.55,
    mapSize: 1536,
    near: 0.1,
    far: 9,
    bias: 0.00029,
    normalBias: 0.00168,
    radius: 1.5
  });

  scene.background = [0.009, 0.017, 0.024];
  const floor = scene.addChild(
    new Mesh3D(
      createCylinderGeometry3D({ radiusTop: 1.05, radiusBottom: 1.07, height: 0.052, radialSegments: 120 }),
      createStandardMaterial3D({ color: 0x334448, roughness: 0.73 })
    )
  );
  floor.receiveShadow = true;
  floor.setPosition(0, -0.029, 0);
  for (const r of [0.79, 0.825, 0.995])
    scene
      .addChild(
        new Mesh3D(
          createRingGeometry3D({ innerRadius: r, outerRadius: r + 0.005, thetaSegments: 144 }),
          createStandardMaterial3D({ color: 0xccab73, roughness: 0.56, metallic: 0.65 })
        )
      )
      .setRotation(-Math.PI / 2, 0, 0)
      .setPosition(0, -0.002, 0);
  const newLoader = () => createActorLoader(kit, { worker, powerOfTwo, prepareBody: !!worker, clay, strictWorker });
  const loader = newLoader();
  let preview, comparison;
  const settings = {
    follow: false,
    yaw: -23,
    pitch: 0,
    view: 'bust',
    zoom: 1,
    light: 0,
    action: 'idle',
    expression: 'calm',
    silk: true,
    ornaments: true,
    wind: true,
    style: 0.35
  };
  // These are the targets used in the limb solver, drawn in the same actor space.
  let rack,
    rackOwner,
    rackParts = [];
  function climbing(a, on) {
    if (!on) {
      if (rack) rack.visible = false;
      return;
    }
    if (!rack) {
      rack = scene.addChild(new Object3D());
      const bar = createBoxGeometry3D(),
        paint = [0x523a27, 0xc58b4c, 0x968770].map((color) => createStandardMaterial3D({ color, roughness: 0.83 }));
      for (let i = 0; i < 13; i++) {
        const part = rack.addChild(new Mesh3D(bar, paint[i < 5 ? 0 : i % 4 < 2 ? 1 : 2]));
        part.castShadow = true;
        part.receiveShadow = true;
        rackParts.push(part);
      }
    }
    rack.visible = true;
    if (rackOwner === a) return;
    rackOwner = a;
    const height = a.recipe.shape.height + 0.38;
    const parts = [-0.4, -0.193, 0, 0.193, 0.4].map((x) => ({
      x,
      y: height / 2,
      z: 0.434,
      width: x === 0 ? 0.027 : 0.117,
      height,
      depth: 0.068
    }));
    parts.push(...climbHolds(a.figure.bones));
    for (const [i, item] of parts.entries()) {
      const { x, y, z, width, height, depth } = item;
      rackParts[i].setScale(width, height, depth).setPosition(x, y, z);
    }
  }
  let lastLamp = -1;
  // Keep the full figure in frame when a ground pose replaces a standing one.
  let shot = null,
    transition = null;
  function setPose(a, action) {
    const prior = a.actions.name;
    const flat = (x) => x === 'crawl' || x === 'meditate';
    const cross = flat(action) && flat(prior),
      low = flat(action) || flat(prior);
    const duration = cross ? 0.73 : low ? (action === 'jump' ? 0.38 : 0.54) : 0.25;
    transition = shot?.owner === a ? shot : null;
    a.actions.set(action, duration);
  }
  let width,
    height,
    t = 0,
    speak = createSpeech(sampleLine),
    clock = 0,
    owner,
    closed = false;
  function draw(dt = 0, w = width || 600, h = height || 800) {
    if (closed || !loader.current) return;
    const a = comparison ?? loader.current,
      s = settings,
      H = a.recipe.shape.height;
    if (a !== owner) {
      owner?.object.removeFromParent();
      scene.addChild(a.object);
      owner = a;
      shot = transition = null;
    }
    if (w !== width || h !== height) {
      width = w;
      height = h;
      renderer.setSize(w, h, 1);
      camera.aspect = w / h;
    }
    const [x, y, z, power, ambient, broad, back, low] = lamps[s.light];
    key.setPosition(x * 3, 1 + y * 3, z * 3).lookAt(0, 1, 0);
    key.intensity = power;
    fill.intensity = ambient;
    if (lastLamp !== s.light) {
      soft.setPosition(s.light === 4 ? 1.35 : -0.86, 0.21, 0.89).lookAt(0, 0, 0);
      lastLamp = s.light;
    }
    soft.intensity = broad;
    // The studio backlight sits at head height. Flag the low reflective
    // fabric when the subject sits directly in the grazing beam.
    rim.intensity = back;
    bounce.intensity = low;
    t += dt;
    clock += dt;
    if (a.actions) {
      if (a.actions.name !== s.action) setPose(a, s.action);
      a.ornaments(s.ornaments);
      a.head.style(s.style);
      a.options.expression = states[s.expression];
      if (s.follow && s.view !== 'body') {
        const yaw = (s.yaw * Math.PI) / 180,
          tilt = (s.pitch * Math.PI) / 180;
        const t = Math.min(1, Math.max(0, (Math.cos(yaw) - 0.49) / 0.38)),
          w = t * t * (3 - 2 * t);
        const gaze = (a.options.gaze ||= [0, 0]);
        gaze[0] = 4.2 * Math.tanh(2.13 * Math.sin(yaw)) * w;
        gaze[1] = (2.4 * Math.tanh(2.8 * Math.sin(tilt)) - 0.32) * w;
      } else a.options.gaze = null;
      a.options.wind = s.wind ? 1 : 0;
      a.options.speech = s.expression === 'speak' ? speak((clock % (speak.duration + 0.4)) + speak.start) : null;
    }
    a.update(dt);
    climbing(a, !!a.actions && s.action === 'climb');
    if (a.actions)
      rim.intensity =
        back * (1 - 0.81 * Math.max(0, Math.min(1, (H * 0.28 - a.figure.bones.hips.position[1]) / (0.17 * H))));
    const angle = (s.yaw * Math.PI) / 180,
      up = (s.pitch * Math.PI) / 180;
    const { full, focus, distance } = frameActor(a, s, camera.aspect);
    let d = distance;
    if (full && transition?.owner === a && a.actions?.blend < 1) {
      const f = a.actions.blend,
        g = 1 - f;
      focus[1] = transition.y * g + focus[1] * f;
      focus[2] = transition.z * g + focus[2] * f;
      d = transition.d * g + d * f + 4 * g * f * 0.45;
    } else transition = null;
    shot = full ? { y: focus[1], z: focus[2], owner: a, d } : null;
    camera.updateProjectionMatrix();
    camera
      .setPosition(
        focus[0] + Math.sin(angle) * Math.cos(up) * d,
        focus[1] + Math.sin(up) * d,
        focus[2] + Math.cos(angle) * Math.cos(up) * d
      )
      .lookAt(...focus);
    renderer.render(scene, camera);
    return {
      time: t,
      backend,
      quality: a.quality,
      bones: a.figure.skeleton.bones.length,
      draws: renderer.info.drawCalls,
      triangles: renderer.info.triangles,
      handGap: a.actions?.handGap
    };
  }
  // Prepare a comparison only while the control is held. The live actor
  // remains intact, including its running action, equipment and pose.
  function endComparison() {
    const old = preview;
    comparison = preview = undefined;
    old?.dispose();
    if (old && !closed && owner !== loader.current) draw();
  }
  async function compare(recipe) {
    endComparison();
    const current = loader.current;
    if (closed || !comparisonReady(current) || loader.pending) return false;
    const stage = (preview = newLoader());
    try {
      if (!(await stage.load(recipe, current.quality)) || preview !== stage) return false;
      const actor = stage.current;
      if (settings.silk && actor.actions) await actor.outfit(true);
      if (preview !== stage || current !== loader.current || !comparisonReady(current)) return false;
      if (actor.actions) {
        actor.actions.set(settings.action);
        actor.update(current.actions.time);
      }
      comparison = actor;
      draw();
      return true;
    } finally {
      if (preview === stage && !comparison) endComparison();
    }
  }
  async function change(recipe, quality = 'hero') {
    endComparison();
    const p = loader.load(recipe, quality);
    if (!owner || quality === 'far') draw();
    if (!(await p)) return false;
    const actor = loader.current;
    if (settings.silk && actor.actions) await actor.outfit(true);
    if (actor !== loader.current) return false;
    draw();
    return true;
  }
  return {
    loader,
    backend,
    canvas,
    settings,
    draw,
    change,
    compare,
    endComparison,
    get comparing() {
      return comparison?.recipe;
    },
    renderer,
    scene,
    async dress(on) {
      endComparison();
      settings.silk = on;
      const a = loader.current;
      if (a?.outfit) await a.outfit(on);
      draw();
    },
    narrate(track) {
      speak = createSpeech(track);
      settings.expression = 'speak';
      clock = 0;
    },
    dispose() {
      if (closed) return;
      closed = true;
      endComparison();
      loader.dispose();
      disposeSubtree3D(scene);
      renderer.dispose();
    }
  };
}
