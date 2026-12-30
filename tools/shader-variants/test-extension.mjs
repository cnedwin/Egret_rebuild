// SPDX-License-Identifier: Apache-2.0
// Two shader extensions that together fill every slot of the World3D material generator, for the census, for tests
// and for a look in a browser. They are plain data in the shape of ShaderExtension3D (see MaterialExtension3D.ts in
// the engine), so this module imports nothing. Each slot does something a picture shows, and its strength is one of
// the material's numbers, so a test can turn a slot off and see the picture it had without it.

/** Which float of the material's extension uniforms sets how much each slot shows. All 0 draws the plain material. */
export const TEST_EXTENSION_PARAMS = Object.freeze({
  swell: 0,
  lean: 1,
  holes: 2,
  relief: 3,
  gloss: 4,
  wrap: 5,
  sky: 6,
  glow: 7,
  layers: 8,
  layer: 9,
  mirror: 10,
  tint: 11
});
const P = Object.fromEntries(
  Object.entries(TEST_EXTENSION_PARAMS).map(([name, index]) => [
    name,
    'extensionParams[' + Math.floor(index / 4) + '].' + 'xyzw'[index % 4]
  ])
);

/** As a material's own: every slot, four textures of the three kinds, uniforms and one storage buffer of the draw. */
export const TEST_MATERIAL_EXTENSION = Object.freeze({
  key: 'census.material',
  order: 10,
  uniforms: 12,
  textures: [
    { name: 'censusLayers', kind: '2d-array' },
    { name: 'censusMask', kind: '2d' },
    { name: 'censusTint', kind: '2d' },
    { name: 'censusSky', kind: 'cube' }
  ],
  needs: ['normal', 'uv', 'instance'],
  drawData: [{ name: 'censusOffsets', type: 'array<vec4f>' }],
  wgsl: {
    declare: `
var<private> censusWave: f32 = 0.0;
fn egretCensusWave(place: vec3f) -> f32 {
    return sin(place.x * 9.0) * sin(place.y * 9.0) * sin(place.z * 9.0);
}`,
    declareColor: `
fn egretCensusRim(s: Surface) -> f32 {
    return pow(1.0 - clamp(dot(s.normal, s.view), 0.0, 1.0), 3.0);
}`,
    varyings: '@location(11) censusPlace: vec4f,',
    vertexLocal: `
censusWave = egretCensusWave(position);
position += normal * censusWave * ${P.swell} + vertexColor.xyz * 0.0 + vertexTangent.xyz * 0.0;`,
    vertexWorld: `
world.x += position.y * ${P.lean} * frameExt.wind.x + censusOffsets[input.instanceIndex * 0u].x * 0.0;`,
    vertexOutput: 'output.censusPlace = vec4f(position, select(0.0, 1.0, geometryHasUv) + vertexUv.x * 0.0);',
    base: `
let layered = textureSample(censusLayers, extensionSampler, input.uv * 4.0, i32(${P.layer}));
let mask = textureSample(censusMask, extensionSampler, input.uv).r;
base = vec4f(mix(base.rgb, layered.rgb, mask * ${P.layers}), base.a);
base = vec4f(mix(base.rgb, base.rgb * textureSample(censusTint, extensionSampler, input.uv).rgb, ${P.tint}), base.a);`,
    depth: `if (egretCensusWave(input.censusPlace.xyz) > 1.0 - ${P.holes}) { discard; }`,
    normal: `n = normalize(n + sin(input.censusPlace.yzx * 40.0) * 0.4 * ${P.relief});`,
    surface: `s.roughness = mix(s.roughness, 0.08, ${P.gloss});`,
    shade: `
let around = clamp((dot(s.normal, l) + 0.6) / 1.6, 0.0, 1.0);
return shadeDefault(s, l, radiance) * lightVisible
    + s.albedo * radiance * vec3f(1.0, 0.25, 0.1) * around * (0.4 + 0.6 * lightVisible) * ${P.wrap};`,
    irradiance: `irradiance += frameExt.skyIrradiance[0].rgb + vec3f(0.1, 0.3, 0.9) * max(s.normal.y, 0.0) * ${P.sky};`,
    prefiltered: `
reflectedLight = mix(reflectedLight, textureSampleLevel(censusSky, extensionSampler, reflected, s.roughness * 4.0).rgb, ${P.mirror});`,
    lit: `color += vec3f(0.2, 1.0, 0.5) * egretCensusRim(s) * ${P.glow};`,
    output: 'color = clamp(color, vec3f(0.0), vec3f(64.0));'
  }
});

/** As a capability of the scene, beside another extension: it carries a varying of its own and reads what a view has. */
export const TEST_SCENE_EXTENSION = Object.freeze({
  key: 'census.scene',
  order: -10,
  uniforms: 0,
  textures: [],
  needs: [],
  drawData: [],
  wgsl: {
    varyings: '@location(12) censusHeight: f32,',
    vertexOutput: 'output.censusHeight = world.y;',
    surface: `
let wet = clamp(frameExt.weather.x * (1.0 - input.censusHeight), 0.0, 1.0);
s.albedo *= 1.0 - 0.5 * wet;
s.roughness = mix(s.roughness, 0.1, wet);`,
    irradiance: 'irradiance += bitcast<vec4f>(probeData[0]).rgb;',
    prefiltered:
      'reflectedLight += textureSampleLevel(reflectionProbes, environmentSampler, reflected, 0, 0.0).rgb * bitcast<f32>(probeData[0].w);'
  }
});
