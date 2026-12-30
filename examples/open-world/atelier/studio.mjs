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
  [0.57, 0.76, 0.91, 1.32, 0.277, 0.41, 1.11, 0.11],
  [-0.45, 0.38, -1, 2.38, 0.32, 0.48, 1.36, 0.14],
  [-0.31, 0.74, 1, 0.72, 0.55, 0.32, 0.62, 0.17],
  [0.65, 0.51, 1.16, 1.18, 0.126, 0.344, 1.5, 0.1]
];
export async function createStudio(canvas, { gl = false, worker, powerOfTwo = false } = {}) {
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
  renderer.device?.addEventListener('uncapturederror', e => console.error(e.error.message));
  const scene = new Scene3D(),
    camera = scene.addChild(createPerspectiveCamera3D({ fov: 17, aspect: 1, near: 0.05, far: 40 }));
  const sun = (color, intensity, x, y, z) => {
    const light = scene.addChild(createDirectionalLight3D({ color, intensity, castShadow: false }));
    light.setPosition(x, y, z).lookAt(0, 0, 0);
    return light;
  };
  const fill = scene.addChild(createAmbientLight3D({ color: 0xfff3ef, intensity: 0.61 }));
  const key = sun(0xffead6, 1.93, -0.69, 1.02, 0.94),
    soft = sun(0xdfe7ff, 0.14, -0.86, 0.21, 0.89),
    rim = sun(0xffaf78, 1.14, -1.3, 0.23, -0.69),
    bounce = sun(0xffcfb2, 0.09, 0, -1, 0.12);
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

  scene.background = [0.013, 0.022, 0.029];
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
  const loader = createActorLoader(kit, { worker, powerOfTwo });
  const settings = {
    yaw: -32,
    pitch: 0,
    view: 'body',
    zoom: 1,
    light: 0,
    action: 'idle',
    expression: 'calm',
    silk: true,
    ornaments: true,
    wind: true,
    style: 0.35
  };
  let width,
    height,
    t = 0,
    speak = createSpeech(sampleLine),
    clock = 0,
    owner,
    closed = false;
  function draw(dt = 0, w = width || 600, h = height || 800) {
    if (closed || !loader.current) return;
    const a = loader.current,
      s = settings,
      H = a.recipe.shape.height;
    if (a !== owner) {
      scene.addChild(a.object);
      owner = a;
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
    soft.intensity = broad;
    rim.intensity = back;
    bounce.intensity = low;
    t += dt;
    clock += dt;
    if (a.actions) {
      if (a.actions.name !== s.action) a.actions.set(s.action);
      a.ornaments(s.ornaments);
      a.head.style(s.style);
      a.options.expression = states[s.expression];
      a.options.wind = s.wind ? 1 : 0;
      a.options.speech = s.expression === 'speak' ? speak((clock % (speak.duration + 0.4)) + speak.start) : null;
    }
    a.update(dt);
    const angle = (s.yaw * Math.PI) / 180,
      up = (s.pitch * Math.PI) / 180;
    const full = s.view === 'body',
      close = s.view === 'face';
    const focus = full ? [0, H * 0.515, 0] : close && a.head ? a.head.pivot.getWorldPosition() : [0, H - 0.31, 0];
    const span = (close ? 0.34 : full ? H * 1.18 : 0.92) / s.zoom;
    focus[1] -= close ? 0.017 : 0;
    const margin = full ? (s.action === 'spear' || s.action === 'slash' ? 1.35 : 0.65) : 0.85;
    const d = span / (2 * Math.tan((8.5 * Math.PI) / 180) * Math.min(1, camera.aspect / margin));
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
  async function change(recipe, quality = 'hero') {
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
    renderer,
    scene,
    async dress(on) {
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
      loader.dispose();
      disposeSubtree3D(scene);
      renderer.dispose();
    }
  };
}
