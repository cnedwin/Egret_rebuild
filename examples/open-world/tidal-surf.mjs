// SPDX-License-Identifier: Apache-2.0
// Tide at a sloping beach. The crest follows the primary gravity wave, and
// shorter waves break the advancing line. A trailing film stays on the backwash.
import { addShore } from './kit/tidal-shore.mjs';

// One small periodic field, prepared once. Red and green distort the pattern.
// Blue is the distance between the nearest two bubble walls, alpha the radial distance.
function cells(W, random) {
  const edge = 256,
    n = 16,
    data = new Uint8Array(edge * edge * 4);
  const points = Array.from({ length: n * n }, () => [random(), random(), random()]);
  for (let j = 0; j < edge; j++)
    for (let i = 0; i < edge; i++) {
      const x = (i * n) / edge,
        y = (j * n) / edge,
        a = Math.floor(x),
        b = Math.floor(y);
      let d0 = 10,
        d1 = 10,
        shade = 0;
      for (let v = b - 1; v <= b + 1; v++)
        for (let u = a - 1; u <= a + 1; u++) {
          const p = points[((v + n) % n) * n + ((u + n) % n)];
          const d = (x - u - p[0]) ** 2 + (y - v - p[1]) ** 2;
          if (d < d0) {
            d1 = d0;
            d0 = d;
            shade = p[2];
          } else if (d < d1) d1 = d;
        }
      const t = (2 * Math.PI) / n;
      const w =
        0.5 +
        0.22 * Math.sin(t * (x * 3 + y) + Math.sin(y * t * 4)) +
        0.18 * Math.sin(t * (y * 5 - x * 2)) +
        0.1 * Math.sin(t * (7 * x + y * 3));
      const at = (j * edge + i) * 4;
      data[at] = Math.round(w * 255);
      data[at + 1] = Math.round(shade * 255);
      data[at + 2] = Math.min(255, Math.round(410 * (Math.sqrt(d1) - Math.sqrt(d0))));
      data[at + 3] = Math.min(255, Math.round(Math.sqrt(d0) * 255));
    }
  return new W.Texture3D(
    { width: edge, height: edge, data },
    { colorSpace: 'linear', wrapS: 'repeat', wrapT: 'repeat' }
  );
}

// Same wave and foam equations for both shader languages.
function surface(wgsl) {
  const f = wgsl ? 'let' : 'float',
    v = wgsl ? 'let' : 'vec2',
    rgb = wgsl ? 'let' : 'vec3';
  const v4 = wgsl ? 'let' : 'vec4',
    p = wgsl ? 'vec2f' : 'vec2',
    q = wgsl ? 'vec3f' : 'vec3';
  const values = wgsl ? 'material.custom' : 'uCustom';
  const read = uv =>
    wgsl
      ? `textureSampleLevel(customTexture0, customTextureSampler, ${uv}, 0.0)`
      : `textureLod(customTexture0, ${uv}, 0.0)`;
  const head = wgsl
    ? 'fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f'
    : 'vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv)';
  return `
${head} {
    ${v4} wave = ${values}[0];
    ${v4} switches = ${values}[3];
    ${f} k = 6.2831853 / wave.z;
    ${f} time = wave.x * wave.w;
    ${f} run = sqrt(9.81 / k) * time;
    ${v} here = worldPosition.xz;
    ${f} gap = max(0.0, sceneDistance - surfaceDistance);
    // The depth behind a pixel jumps at a submerged rock silhouette. Anchor the
    // breaking zone to the beach slope and reserve screen depth for contact foam.
    ${f} shoreZ = 6.0 + 0.52 * sin(0.33 * here.x) + 0.33 * sin(0.16 * here.x);
    ${f} depth = max(0.0, 0.18 * (shoreZ - here.y));
    ${f} nearShore = 1.0 - smoothstep(0.0, 0.46, depth);
    ${v} backwash = here + ${p}(0.16 * sin(time), 0.32 * sin(k * here.y - time * 2.2) - time * 0.24);
    ${v4} chop = ${read('backwash * 0.105')};
    ${v} bend = ${p}(chop.r - 0.5, sin(here.x * 1.3 + here.y * 0.7 - time) * 0.14);
    ${v4} torn = ${read('backwash * 0.53 + bend * 0.25')};
    ${v4} lace = ${read('backwash * 0.245 + bend * 0.18 + (torn.ra - ' + p + '(0.5)) * 0.021')};
    ${f} slip = 0.16 * sin(here.x * 0.89 + here.y * 0.41 - time) + 0.21 * (chop.r - 0.5);
    ${f} phase = (here.y - run + slip) / wave.z;
    ${f} age = fract(0.25 - phase + 0.13) - 0.13;
    ${f} waveHeight = worldPosition.y - switches.w;
    ${f} ridge = smoothstep(-0.15, 0.82, waveHeight / max(0.001, wave.y) + 0.55 * (chop.r - 0.5));
    ${f} steep = 1.0 - smoothstep(0.045, 0.16, abs(age + 0.02 * (lace.a - 0.5)));
    ${f} runout = smoothstep(-0.085, 0.025, age) * (1.0 - smoothstep(0.07, 0.43, age + 0.14 * (chop.r - 0.5)));
    ${f} shoal = 1.0 - smoothstep(1.31, 2.9, depth);
    ${f} churn = smoothstep(0.22, 0.63, 0.31 * chop.r + 0.42 * torn.g + 0.36 * lace.a);
    ${f} bubbles = (1.0 - smoothstep(0.08, 0.36, lace.b)) * (0.4 + 0.6 * torn.g);
    ${f} rim = (1.0 - smoothstep(0.02, 0.18 + 0.22 * chop.r, gap)) * (0.38 + 0.62 * churn);
    ${f} breaking = steep * (0.22 + 0.78 * ridge) * (0.55 + 0.65 * churn);
    ${f} film = runout * (0.78 * bubbles + 0.28 * churn) + nearShore * 0.31 * bubbles;
    ${f} foam = clamp(rim + shoal * (breaking + film) * switches.y, 0.0, 1.0);
    ${f} web = (1.0 - smoothstep(0.02, 0.17, lace.b)) * (1.0 - smoothstep(0.05, 0.65, torn.b));
    ${f} skim = 1.0 - smoothstep(0.0, 1.47, depth);
    ${rgb} tint = mix(${q}(0.008, 0.072, 0.11), ${q}(0.045, 0.34, 0.30), skim);
    ${rgb} clearWater = color.rgb * 0.58 + tint * (0.38 + 0.24 * ridge) + ${q}(0.13, 0.21, 0.17) * (web * skim);
    ${rgb} white = mix(${q}(0.58, 0.84, 0.91), ${q}(1.55, 1.72, 1.69), churn * 0.63 + ridge * 0.37);
    return ${wgsl ? 'vec4f' : 'vec4'}(mix(clearWater, white, foam), (1.0 - foam) * switches.x);
}
`;
}

export default {
  title: 'Shallows and surf / 浅滩与多道浪花',
  toggles: [
    { key: 'clear', label: 'See the seabed / 透视海床', on: true },
    { key: 'breakers', label: 'Surf / 多道浪花', on: true },
    { key: 'near', label: 'Rock pool / 近看水底', on: false },
    { key: 'high', label: 'Above / 俯看浪线', on: false }
  ],
  setup(lab, sun = [-0.56, 0.72, -0.4]) {
    const W = lab.world3d;
    lab.kit.addSky({ sun, size: 128, intensity: 0.58, hdr: true });
    const sunLight = lab.kit.addSun({ direction: sun, intensity: 2.25, shadow: false });
    lab.scene.fog = { kind: 'exponential', color: [0.54, 0.73, 0.81], density: 0.012 };
    const shore = addShore(lab);
    const sea = W.createWater3D({
      width: 100,
      depth: 104,
      segmentsX: 320,
      segmentsZ: 448,
      filterWaves: true,
      direction: [0, 1],
      steepness: 0.74,
      wavelength: 4.3,
      amplitude: 0.165,
      speed: 0.63,
      rippleLength: 0.43,
      rippleStrength: 0.047,
      roughness: 0.14,
      thickness: 0.36,
      clarity: 0.97,
      deepColor: 0x197b83,
      color: 0xb2f4ed,
      depthFade: 1.65,
      refractionDepthTest: true,
      reflectionSize: 0
    });
    sea.setPosition(0, 0, -39).updateWorldMatrix();
    const wave = sea.material.shader;
    const program = W.createCustomShader3D({
      key: 'example-tidal-surf',
      glslVertex: wave.glslVertex,
      wgslVertex: wave.wgslVertex,
      glslNormal: wave.glslNormal,
      wgslNormal: wave.wgslNormal,
      glsl: surface(false),
      wgsl: surface(true),
      uniforms: wave.uniforms,
      textures: [cells(W, lab.seeded(421))]
    });
    sea.material.shader = program;
    lab.scene.addChild(sea);
    const u = program.uniforms;
    u[12] = 1;
    u[13] = 1;
    u[15] = sea.position[1];
    const view = () => {
      if (lab.isOn('high')) lab.look([1, 15, 5], [0, 0, -4]);
      else if (lab.isOn('near')) lab.look([1, 2.55, 4.1], [0, -0.4, 1.25]);
      else lab.look([4.8, 5.4, 10], [0, 0.05, -2.5]);
    };
    view();
    lab.onToggle((key, on) => {
      if (key === 'clear') u[12] = on ? 1 : 0;
      if (key === 'breakers') u[13] = on ? 1 : 0;
      if (key === 'near' || key === 'high') view();
    });
    lab.onFrame((dt, time) => {
      sea.time = time;
      u[0] = sea.time;
    });
    return { sea, shore, sunLight };
  }
};
