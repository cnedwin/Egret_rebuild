// SPDX-License-Identifier: Apache-2.0
// First-party WGSL shader library for the WebGPU world3d renderer. WGSL has
// no preprocessor, so each material variant is assembled from feature flags.
// The lighting model mirrors the GLSL library in shaders3D.ts.
import { INSTANCE_NORMAL_3D } from '../../rendering/world3d/shaderMath3D.js';
import { TURN_WGSL_3D } from '../../rendering/world3d/turn3D.js';
import type { ShaderExtension3D } from '../../rendering/world3d/MaterialExtension3D.js';
import { MANY_MORPH_INFLUENCES_3D } from './manyMorphs3D.js';
import { INDIRECT_LIGHT_EXTENSION_3D } from './probeShader3D.js';
import { SCENE_OUTPUTS_3D } from './sceneOutputs3D.js';
import { extensionDeclarations3D, extensionKey3D, hasSlot3D, needs3D, slot3D } from './shaderExtensions3D.js';
import { countsPreviousRows3D, lastCustomVertex3D, previousDeclarations3D, previousPlace3D } from './velocity3D.js';

/** The extensions that draw masses of instances. */
export { MASS_SHADERS_3D } from '../../rendering/world3d/massShader3D.js';

export interface ShaderFeatures3D {
  readonly shading: 'unlit' | 'lambert' | 'phong' | 'standard' | 'toon' | 'matcap';
  readonly depthOnly: boolean;
  readonly normal: boolean;
  readonly uv: boolean;
  readonly tangent: boolean;
  readonly vertexColor: boolean;
  readonly skinning: boolean;
  readonly morph: boolean;
  readonly morphNormals: boolean;
  /** The Object block holds the influences of many morph targets and takes two slots of its buffer. */
  readonly manyMorphs?: boolean;
  readonly instancing: boolean;
  readonly instanceColor: boolean;
  readonly billboard: boolean;
  readonly screenSpace: boolean;
  readonly map: boolean;
  /** The base map is a target drawn before: its colours carry their alpha, and its first row is the top one. */
  readonly mapFromTarget: boolean;
  /** The same rows for a target in the slot of another map, or of a ground layer that borrows it. */
  readonly normalFromTarget?: boolean;
  readonly metallicRoughnessFromTarget?: boolean;
  readonly occlusionFromTarget?: boolean;
  readonly emissiveFromTarget?: boolean;
  readonly lightFromTarget?: boolean;
  readonly normalMap: boolean;
  /** The normal map stores its two slopes only: the third direction follows from their length. */
  readonly normalTwoChannel?: boolean;
  readonly metallicRoughnessMap: boolean;
  readonly occlusionMap: boolean;
  readonly emissiveMap: boolean;
  readonly alphaMask: boolean;
  readonly alphaBlend: boolean;
  /** A cut-out material drawn into a multisampled pass: its alpha covers samples instead of discarding at the cutoff. */
  readonly alphaToCoverage?: boolean;
  readonly premultipliedAlpha: boolean;
  readonly flatShading: boolean;
  readonly doubleSided: boolean;
  /** Some instances or bones mirror, so culling is off and the shader leaves out the far side, or the near one. */
  readonly discardFar?: boolean;
  readonly discardNear?: boolean;
  readonly receiveShadow: boolean;
  readonly environment: boolean;
  readonly fog: boolean;
  readonly toneMapped: boolean;
  readonly linearOutput: boolean;
  /** The geometry's second coordinate set is bound, for occlusion or emissive maps that ask for it. */
  readonly uv1: boolean;
  readonly lightMap: boolean;
  readonly lightUv1: boolean;
  /** Standard material that lets light through and reads the stored scene behind it. */
  readonly transmission: boolean;
  readonly occlusionUv1: boolean;
  readonly emissiveUv1: boolean;
  /** Key and WGSL source of the material's fragment hook, when it has one. */
  readonly customKey?: string;
  readonly customWgsl?: string;
  readonly customVertexWgsl?: string;
  readonly customNormalWgsl?: string;
  readonly normalRoughness?: boolean;
  /** Standard material with a mirror image read at the pixel's place on screen. */
  readonly rayWater?: boolean;
  readonly rayShadow?: boolean;
  readonly reflectionMap?: boolean;
  readonly reflectionMask?: boolean;
  readonly reflectionBlur?: boolean;
  readonly refractionDepthTest?: boolean;
  /** Instances posed from a table of baked bone matrices. */
  readonly skinInstancing?: boolean;
  /** Instance slots hold particle parameters and the vertex stage moves the particles. */
  readonly gpuParticles?: boolean;
  /** Blended surface that fades where it nears the solid scene. */
  readonly softDepth?: boolean;
  /** Ground layers blended by a weight map; they use the map, emissive, occlusion, metallic-roughness and light map slots. */
  readonly splat?: boolean;
  /** A depth-only module that runs the fragment hook, for its discard. */
  readonly depthHook?: boolean;
  /** The fragment or normal hook reads the geometry's own coordinates, carried in two varyings. */
  readonly objectSpace?: boolean;
  /** What the scene and the material add to the module, in order; composeExtensions3D makes the list. */
  readonly extensions?: readonly ShaderExtension3D[];
  /** The textures the material's own hooks have, customTexture0 and on, packed by customTextures3D. */
  readonly customTextures?: number;
  /** What the module writes besides the color, as SCENE_OUTPUTS_3D bits. Velocity comes with its extension. */
  readonly outputs?: number;
  /** The material's maps are read `frame.fogParams.w` levels off, for a picture gathered from several frames. */
  readonly mipBias?: boolean;
}
/** Whether the draw writes how far it moved, for which its vertex stage places every vertex twice. */
const writesVelocity = (f: ShaderFeatures3D): boolean => ((f.outputs ?? 0) & SCENE_OUTPUTS_3D.velocity) !== 0;

export const MAX_MORPH_INFLUENCES_WGSL_3D = 8;
/** Bytes of the per-draw Object uniform block; also its dynamic-offset stride. */
export const OBJECT_BLOCK_BYTES_3D = 256;
/** Bytes of the per-material uniform block. */
export const MATERIAL_BLOCK_BYTES_3D = 256;

const FRAME = /* wgsl */ `
struct Frame {
    viewProjection: mat4x4f,
    view: mat4x4f,
    cameraPosition: vec4f,
    fogColor: vec4f,
    fogParams: vec4f,
    ambient: vec4f,
    hemisphereSky: vec4f,
    hemisphereGround: vec4f,
    lightCounts: vec4f,
    directionalDirection: array<vec4f, 4>,
    directionalColor: array<vec4f, 4>,
    pointPosition: array<vec4f, 8>,
    pointColor: array<vec4f, 8>,
    spotPosition: array<vec4f, 4>,
    spotDirection: array<vec4f, 4>,
    spotColor: array<vec4f, 4>,
    spotCone: array<vec4f, 4>,
    shadowMatrix: array<mat4x4f, 4>,
    shadowRect: array<vec4f, 4>,
    shadowParams: array<vec4f, 4>,
    output: vec4f,
    cascadeSplits: vec4f,
    cascadeInfo: vec4f,
    pointShadow: vec4f,
    clipPlanes: array<vec4f, 4>,
    clipInfo: vec4f,
    tileGrid: vec4f,   // tiles across, tiles down, tile edge in pixels, viewport origin x
    tileInfo: vec4f,   // x: tiled point lights (0 = none), y: header base, z: index base, w: viewport origin y
}
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(8) var<storage, read> tiledLights: array<vec4f>;
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var shadowSampler: sampler_comparison;
@group(0) @binding(3) var environmentMap: texture_cube<f32>;
@group(0) @binding(4) var environmentSampler: sampler;
@group(0) @binding(5) var sceneColor: texture_2d<f32>;
@group(0) @binding(6) var sceneColorSampler: sampler;
@group(0) @binding(7) var sceneDepthMap: texture_depth_2d;
// Distance from the camera plane to the solid scene behind this pixel and to the surface itself;
// hooks may read them. Without a depth image the scene counts as far away.
var<private> sceneDistance: f32 = 1.0e9;
var<private> surfaceDistance: f32 = 0.0;
// This pixel's place on the output, counted from the top row.
var<private> surfacePixel: vec2f = vec2f(0.0);
`;
const DEPTH_FRAME = /* wgsl */ `
struct Frame {
    viewProjection: mat4x4f,
    view: mat4x4f,
}
@group(0) @binding(0) var<uniform> frame: Frame;
`;
// What a fragment hook may read besides its arguments and the material, as the color pass declares it; a depth pass
// has no image of the scene, so the scene counts as far away.
const DEPTH_HOOK = /* wgsl */ `
const PI = 3.141592653589793;
var<private> sceneDistance: f32 = 1.0e9;
var<private> surfaceDistance: f32 = 0.0;
var<private> surfacePixel: vec2f = vec2f(0.0);
`;
// What a hook that declares it reads the geometry's own coordinates gets besides, taken before the pose, the instance
// and the model's place, so a pattern laid by them stays on the model.
const OBJECT_SPACE = /* wgsl */ `
// The surface here in the coordinates of the geometry, and its normal there; hooks may read them.
var<private> objectPosition: vec3f = vec3f(0.0);
var<private> objectNormal: vec3f = vec3f(0.0, 0.0, 1.0);
// How both places change from this pixel to its neighbours: together they tell how the geometry lies in the world.
var<private> objectAcross: vec3f = vec3f(0.0);
var<private> objectDown: vec3f = vec3f(0.0);
var<private> worldAcross: vec3f = vec3f(0.0);
var<private> worldDown: vec3f = vec3f(0.0);
// The slope of a height over the geometry's coordinates, as a vector along the surface in the world: a hook takes it
// from the normal to draw relief. It is as steep on a large model as on a small one.
fn objectSlopeToWorld(slope: vec3f, normal: vec3f) -> vec3f {
    let a = cross(worldDown, normal);
    let b = cross(normal, worldAcross);
    var turn = dot(worldAcross, a);
    let spread = length(cross(objectAcross, objectDown));
    let area = length(cross(worldAcross, worldDown));
    if (area < 1.0e-30 || spread < 1.0e-30) { return vec3f(0.0); }
    // Where a smooth normal leans far from its facet the division would run away, so the lean counts to a quarter.
    turn = select(1.0, -1.0, turn < 0.0) * max(abs(turn), 0.25 * area);
    return (a * dot(slope, objectAcross) + b * dot(slope, objectDown)) / turn * sqrt(area / spread);
}
`;
/** The start of a fragment stage whose hooks read them: derivatives come before any branch. */
const readObjectSpace = (f: ShaderFeatures3D): string => /* wgsl */ `
    objectPosition = input.objectPosition;
    objectAcross = dpdx(input.objectPosition);
    objectDown = dpdy(input.objectPosition);
    worldAcross = dpdx(input.worldPosition);
    worldDown = dpdy(input.worldPosition);
    objectNormal = ${f.normal ? 'input.objectNormal' : 'cross(objectDown, objectAcross) * input.objectNormal.x'};
    objectNormal /= max(length(objectNormal), 1.0e-30);`;
const SHARED = /* wgsl */ `
struct Material {
    color: vec4f,
    emissive: vec4f,
    surface: vec4f,      // metallic, roughness, normal scale along u, occlusion strength
    specular: vec4f,     // rgb and shininess
    params: vec4f,       // alpha cutoff, environment scale, clearcoat strength, clearcoat roughness
    uvRow0: vec4f,       // uv' = (dot(uvRow0.xyz, (uv, 1)), dot(uvRow1.xyz, (uv, 1))); uvRow0.w: normal scale along v
    uvRow1: vec4f,
    sprite: vec4f,       // rotation, size attenuation flag, mirror image distortion and strength
    custom: array<vec4f, 4>, // parameters of the optional fragment hook
    sheen: vec4f,        // color scaled by strength, roughness
    extra: vec4f,        // light map intensity, transmission, index of refraction, thickness
    attenuation: vec4f,  // color after the attenuation distance; w: that distance (0 = none)
    splat: vec4f,        // how often each ground layer repeats
}
@group(1) @binding(0) var<uniform> material: Material;
@group(1) @binding(1) var mapTexture: texture_2d<f32>;
@group(1) @binding(2) var mapSampler: sampler;
@group(1) @binding(3) var normalTexture: texture_2d<f32>;
@group(1) @binding(4) var normalSampler: sampler;
@group(1) @binding(5) var metallicRoughnessTexture: texture_2d<f32>;
@group(1) @binding(6) var metallicRoughnessSampler: sampler;
@group(1) @binding(7) var occlusionTexture: texture_2d<f32>;
@group(1) @binding(8) var occlusionSampler: sampler;
@group(1) @binding(9) var emissiveTexture: texture_2d<f32>;
@group(1) @binding(10) var emissiveSampler: sampler;
@group(1) @binding(11) var lightTexture: texture_2d<f32>;
@group(1) @binding(12) var lightSampler: sampler;
@group(1) @binding(13) var reflectionTexture: texture_2d<f32>;
@group(1) @binding(14) var reflectionSampler: sampler;

struct Object {
    model: mat4x4f,
    normal0: vec4f,                  // w: -1 where tangents that the draw leaves out turn the red of a normal map
    normal1: vec4f,                  // w: the same for its green
    normal2: vec4f,                  // w: below 0 for the other front face; 2 or -2 for lines and points, which have one side
    bind: mat4x4f,
    morph: vec4i,                    // vertex count, channels per target, active count
    morphIndices: array<vec4i, 2>,
    morphWeights: array<vec4f, 2>,
}
@group(2) @binding(0) var<uniform> object: Object;
@group(3) @binding(0) var<storage, read> bones: array<mat4x4f>;
@group(3) @binding(1) var<storage, read> morphData: array<vec4f>;
`;
// The same where a mesh blends many morph targets: the influences follow the block, in the slot after its own.
const SHARED_MANY_MORPHS = SHARED.replace(
  'morphIndices: array<vec4i, 2>,\n    morphWeights: array<vec4f, 2>,',
  `morphUnused: array<vec4f, 4>,
    morphIndices: array<vec4i, ${MANY_MORPH_INFLUENCES_3D / 4}>,
    morphWeights: array<vec4f, ${MANY_MORPH_INFLUENCES_3D / 4}>,`
);

/** Whether the parts of a draw have matrices of their own, any of which may mirror. */
function turnsParts(f: ShaderFeatures3D): boolean {
  return !f.billboard && (f.skinning || f.instancing || f.skinInstancing === true);
}

function vertexSource(f: ShaderFeatures3D): string {
  const inputs = ['@location(0) position: vec3f', '@builtin(vertex_index) vertexIndex: u32'];
  if (f.normal) inputs.push('@location(1) normal: vec3f');
  if (f.uv) inputs.push('@location(2) uv: vec2f');
  if (f.tangent) inputs.push('@location(3) tangent: vec4f');
  if (f.vertexColor) inputs.push('@location(4) color: vec4f');
  if (f.uv1) inputs.push('@location(7) uv1: vec2f');
  if (f.skinning || f.skinInstancing) inputs.push('@location(5) joints: vec4u', '@location(6) weights: vec4f');
  if (f.skinInstancing)
    inputs.push(
      '@location(13) instanceAnimation: vec4f',
      '@location(14) instanceAnimation2: vec4f',
      '@location(15) instanceLook: vec4f'
    );
  if (f.instancing)
    inputs.push(
      '@location(8) instance0: vec4f',
      '@location(9) instance1: vec4f',
      '@location(10) instance2: vec4f',
      '@location(11) instance3: vec4f'
    );
  if (f.instanceColor) inputs.push('@location(12) instanceColor: vec4f');
  // An extension is given these whether the geometry has them or not.
  const vertexInputs =
    f.extensions === undefined
      ? ''
      : `let vertexUv = ${f.uv ? 'input.uv' : 'vec2f(0.0)'};
    let vertexColor = ${f.vertexColor ? 'input.color' : 'vec4f(1.0)'};
    let vertexTangent = ${f.tangent ? 'input.tangent' : 'vec4f(1.0, 0.0, 0.0, 1.0)'};
    `;
  if (needs3D(f, 'instance') || (writesVelocity(f) && countsPreviousRows3D(f)))
    inputs.push('@builtin(instance_index) instanceIndex: u32');
  return /* wgsl */ `
struct VertexInput {
    ${inputs.join(',\n    ')},
}
struct VertexOutput {
    @builtin(position) clip: vec4f,${f.objectSpace ? '\n    @location(6) objectPosition: vec3f,\n    @location(7) objectNormal: vec3f,' : ''}${slot3D(f, 'varyings')}
    @location(0) worldPosition: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) tangent: vec4f,
    @location(4) color: vec4f,
    @location(5) uv1: vec2f,
}
fn morphDelta(targetIndex: i32, channel: i32, vertexIndex: u32) -> vec3f {
    let texel = (targetIndex * object.morph.y + channel) * object.morph.x + i32(vertexIndex);
    return morphData[texel].xyz;
}
${
  f.skinInstancing
    ? /* wgsl */ `
// The bones table holds every frame of every clip. The fourth float of an instance carries what all
// instances share: matrices per frame, and the bone that may turn.
fn bakedBone(joint: u32, frame: f32, packed: f32) -> mat4x4f {
    return bones[u32(frame) * (u32(packed) % 2048u) + joint];
}
// One table entry for an instance: between two frames of its clip, and of a second clip when it has one.
fn bakedBlend(joint: u32, a: vec4f, b: vec4f) -> mat4x4f {
    var pose = bakedBone(joint, a.x, a.w) * (1.0 - a.z) + bakedBone(joint, a.y, a.w) * a.z;
    if (b.w > 0.0) { pose = pose * (1.0 - b.w) + (bakedBone(joint, b.x, a.w) * (1.0 - b.z) + bakedBone(joint, b.y, a.w) * b.z) * b.w; }
    return pose;
}
fn bakedJoint(joint: u32, a: vec4f, b: vec4f, look: vec4f) -> mat4x4f {
    var pose = bakedBlend(joint, a, b);
    let bone = i32(u32(a.w) / 2048u) - 1;
    if (i32(joint) == bone) {
        // Turn the bone about its joint, whose place in the bind pose is kept in frame 0.
        let pivot = bakedBone(joint, 0.0, a.w)[3].xyz;
        let v = look.xyz;
        let w = look.w;
        let turn = mat3x3f(1.0 - 2.0 * (v.y * v.y + v.z * v.z), 2.0 * (v.x * v.y + v.z * w), 2.0 * (v.x * v.z - v.y * w),
            2.0 * (v.x * v.y - v.z * w), 1.0 - 2.0 * (v.x * v.x + v.z * v.z), 2.0 * (v.y * v.z + v.x * w),
            2.0 * (v.x * v.z + v.y * w), 2.0 * (v.y * v.z - v.x * w), 1.0 - 2.0 * (v.x * v.x + v.y * v.y));
        pose = pose * mat4x4f(vec4f(turn[0], 0.0), vec4f(turn[1], 0.0), vec4f(turn[2], 0.0), vec4f(pivot - turn * pivot, 1.0));
    }
    return pose;
}`
    : ''
}
${f.instancing && !f.gpuParticles ? INSTANCE_NORMAL_3D.wgsl : ''}
${turnsParts(f) ? TURN_WGSL_3D : ''}

@vertex
fn vertexMain(input: VertexInput) -> VertexOutput {
    var position = input.position;
    var normal = ${f.normal ? 'input.normal' : 'vec3f(0.0, 0.0, 1.0)'};
    ${
      f.morph && f.skinInstancing
        ? /* wgsl */ `
    // Baked instances read their morph weights from the last entry of their frames.
    let bakedWeights = bakedBlend(u32(input.instanceAnimation.w) % 2048u - 1u, input.instanceAnimation, input.instanceAnimation2);
    for (var i = 0; i < object.morph.z; i++) {
        position += morphDelta(i, 0, input.vertexIndex) * bakedWeights[i / 4][i % 4];
        ${f.morphNormals && (!f.depthOnly || f.customVertexWgsl !== undefined || needs3D(f, 'normal')) ? 'normal += morphDelta(i, 1, input.vertexIndex) * bakedWeights[i / 4][i % 4];' : ''}
    }`
        : f.morph
          ? /* wgsl */ `
    for (var i = 0; i < object.morph.z; i++) {
        let targetIndex = object.morphIndices[i / 4][i % 4];
        let weight = object.morphWeights[i / 4][i % 4];
        position += morphDelta(targetIndex, 0, input.vertexIndex) * weight;
        ${f.morphNormals && (!f.depthOnly || f.customVertexWgsl !== undefined || needs3D(f, 'normal')) ? 'normal += morphDelta(targetIndex, 1, input.vertexIndex) * weight;' : ''}
    }`
          : ''
    }
    ${f.morph && writesVelocity(f) ? 'let morphed = position - input.position;\n    ' : ''}${vertexInputs}${slot3D(f, 'vertexLocal')}var model = object.model;
    var normalMatrix = mat3x3f(object.normal0.xyz, object.normal1.xyz, object.normal2.xyz);
    ${
      f.skinning
        ? /* wgsl */ `
    let skin = input.weights.x * bones[input.joints.x] + input.weights.y * bones[input.joints.y]
        + input.weights.z * bones[input.joints.z] + input.weights.w * bones[input.joints.w];
    model = skin * object.bind;
    normalMatrix = mat3x3f(model[0].xyz, model[1].xyz, model[2].xyz);`
        : ''
    }
    var spriteTurn = 0.0;
    ${
      f.gpuParticles
        ? /* wgsl */ `
    // The instance slots carry a particle's start and birth, velocity and life, sizes and angles;
    // where it is now follows from the time alone.
    let particleLife = max(input.instance1.w, 0.0001);
    var particleTime = material.custom[0].x - input.instance0.w;
    var particleAlive = true;
    if (material.custom[0].y > 0.5) { particleTime = particleTime - floor(particleTime / particleLife) * particleLife; }
    else { particleAlive = particleTime >= 0.0 && particleTime <= particleLife; }
    let particleAge = clamp(particleTime / particleLife, 0.0, 1.0);
    var particleTravel = particleTime;
    if (material.custom[1].w > 0.0001) { particleTravel = (1.0 - exp(-material.custom[1].w * particleTime)) / material.custom[1].w; }
    var particleCenter = input.instance0.xyz + input.instance1.xyz * particleTravel + material.custom[1].xyz * (0.5 * particleTime * particleTime);
    if (material.custom[3].y > 0.5) {
        // A floor: find when the particle comes down on it, then let it leave again slower, once. Drag is not applied on this path.
        let pull = material.custom[1].xyz;
        let launch = input.instance1.xyz;
        let a = 0.5 * pull.y;
        let b = launch.y;
        let c = input.instance0.y - material.custom[3].z;
        var hit = -1.0;
        if (c == 0.0 && (b < 0.0 || (b == 0.0 && a < 0.0))) { hit = 0.0; }
        else if (abs(a) > 0.000001) {
            let discriminant = b * b - 4.0 * a * c;
            if (discriminant > 0.0) {
                let root = sqrt(discriminant);
                if (b < 0.0) { hit = 2.0 * c / (root - b); } else { hit = (-b - root) / (2.0 * a); }
            }
        } else if (b < 0.0) { hit = -c / b; }
        particleCenter = input.instance0.xyz + launch * particleTime + pull * (0.5 * particleTime * particleTime);
        if (c >= 0.0 && hit >= 0.0 && particleTime >= hit) {
            let landed = input.instance0.xyz + launch * hit + pull * (0.5 * hit * hit);
            let away = (launch + pull * hit) * vec3f(material.custom[3].w, -material.custom[3].w, material.custom[3].w);
            let since = particleTime - hit;
            particleCenter = landed + away * since + pull * (0.5 * since * since);
            particleCenter.y = max(particleCenter.y, material.custom[3].z);
        }
    }
    // Particles left behind in the world carry world positions and ignore the emitter's transform.
    if (material.custom[3].x > 0.5) { model = mat4x4f(vec4f(1.0, 0.0, 0.0, 0.0), vec4f(0.0, 1.0, 0.0, 0.0), vec4f(0.0, 0.0, 1.0, 0.0), vec4f(0.0, 0.0, 0.0, 1.0)); }
    let particleSize = mix(input.instance2.x, input.instance2.y, particleAge);
    model = model * mat4x4f(vec4f(particleSize, 0.0, 0.0, 0.0), vec4f(0.0, particleSize, 0.0, 0.0), vec4f(0.0, 0.0, particleSize, 0.0), vec4f(particleCenter, 1.0));
    spriteTurn = input.instance2.z + input.instance2.w * particleTime;`
        : ''
    }
    ${
      f.instancing && !f.gpuParticles
        ? /* wgsl */ `
    let instance = mat4x4f(input.instance0, input.instance1, input.instance2, input.instance3);
    model = model * instance;
    normalMatrix = egretInstanceNormal(model);`
        : ''
    }
    ${
      f.skinInstancing
        ? /* wgsl */ `
    // Each instance is posed in its own space before its transform places it.
    let first = input.instanceAnimation;
    let second = input.instanceAnimation2;
    model = model * (input.weights.x * bakedJoint(input.joints.x, first, second, input.instanceLook) + input.weights.y * bakedJoint(input.joints.y, first, second, input.instanceLook)
        + input.weights.z * bakedJoint(input.joints.z, first, second, input.instanceLook) + input.weights.w * bakedJoint(input.joints.w, first, second, input.instanceLook));
    normalMatrix = mat3x3f(model[0].xyz, model[1].xyz, model[2].xyz);`
        : ''
    }
    // How the draw sets its front face: by the place of the node, turned once more where every part of the draw mirrors.
    // A part with a matrix of its own is asked which way that turns. A flat one turns neither way: it is drawn, and lit,
    // as the draw is set, as a flat mesh is. No built-in function is called for it: a hook may have one of that name.
    var face = 1.0;
    if (object.normal2.w < 0.0) { face = -1.0; }
    var turn = face;
    ${
      turnsParts(f)
        ? /* wgsl */ `let place = mat3x3f(model[0].xyz, model[1].xyz, model[2].xyz);
    // Scaled by its longest column, so that the sides of very small and very large parts stay in reach. Those of a part
    // scaled to nothing stay 0: triangles that join it to another part show, and take the normal of that one.
    var reach = egretLongest(place);
    if (reach < 1.0e-36) { reach = 1.0e-36; }
    let sides = egretCofactors(place) * (1.0 / reach);
    let own = egretTurn(place, sides);
    if (own != 0.0) { turn = own; } else { normalMatrix = sides * face; }`
        : ''
    }
    var world = model * vec4f(position, 1.0);
    ${f.customVertexWgsl !== undefined ? `world = vec4f(customVertex(world.xyz, position, normal, ${f.uv ? 'input.uv' : 'vec2f(0.0)'}, ${f.vertexColor ? 'input.color' : 'vec4f(1.0)'}), world.w);` : ''}
    ${
      f.billboard
        ? /* wgsl */ `
    // Expand the quad along the camera's right and up axes around the node origin.
    let origin = model * vec4f(0.0, 0.0, 0.0, 1.0);
    let right = vec3f(frame.view[0].x, frame.view[1].x, frame.view[2].x);
    let up = vec3f(frame.view[0].y, frame.view[1].y, frame.view[2].y);
    var scale = vec2f(length(model[0].xyz), length(model[1].xyz));
    if (material.sprite.y < 0.5) { scale *= -(frame.view * origin).z; }
    let c = cos(material.sprite.x + spriteTurn);
    let s = sin(material.sprite.x + spriteTurn);
    let corner = position.xy * scale;
    let turned = vec2f(c * corner.x - s * corner.y, s * corner.x + c * corner.y);
    world = vec4f(origin.xyz + right * turned.x + up * turned.y, 1.0);
    normal = vec3f(0.0, 0.0, 1.0);
    normalMatrix = transpose(mat3x3f(frame.view[0].xyz, frame.view[1].xyz, frame.view[2].xyz));`
        : ''
    }
    ${writesVelocity(f) ? previousPlace3D(f) : ''}${slot3D(f, 'vertexWorld')}var output: VertexOutput;
    var clip = frame.viewProjection * world;
    ${f.screenSpace ? '// Positions are already in normalized device coordinates; depth is remapped below.\n    clip = vec4f(position.xy, -1.0, 1.0);' : ''}
    // Matrices follow OpenGL clip conventions; WebGPU depth spans [0, 1].
    output.clip = vec4f(clip.xy, (clip.z + clip.w) * 0.5, clip.w);
    output.worldPosition = world.xyz;${f.objectSpace ? `\n    output.objectPosition = input.position;\n    output.objectNormal = ${f.normal ? 'input.normal' : '// Without normals the facet gives one from derivatives: which way round depends on whether the model is mirrored.\n        vec3f(turn)'};` : ''}
    output.normal = normalMatrix * normal;
    let uv = vec3f(${f.uv ? 'input.uv' : 'vec2f(0.0)'}, 1.0);
    output.uv = vec2f(dot(material.uvRow0.xyz, uv), dot(material.uvRow1.xyz, uv));
    // Where a part turns the other way than the draw is set for, the handedness is 64 more, which tells the fragment
    // stage: far enough that no sample beside a triangle mistakes one for the other.
    var winding = 0.0;
    if (turn != face) { winding = 64.0; }
    ${
      f.tangent && f.billboard
        ? /* wgsl */ `// The tangent is laid out as the corners are.
    output.tangent = vec4f(normalMatrix * vec3f(c * input.tangent.x - s * input.tangent.y, s * input.tangent.x + c * input.tangent.y, input.tangent.z), select(1.0, -1.0, input.tangent.w < 0.0));`
        : f.tangent
          ? /* wgsl */ `// A model matrix that mirrors turns the surface over, and with it the bitangent the fragment stage builds from the
    // normal and the tangent: the handedness is turned too.
    output.tangent = vec4f((model * vec4f(input.tangent.xyz, 0.0)).xyz, select(1.0, -1.0, input.tangent.w < 0.0) * turn + winding);`
          : 'output.tangent = vec4f(1.0, 0.0, 0.0, 1.0 + winding);'
    }
    output.color = ${f.vertexColor ? 'input.color' : 'vec4f(1.0)'};
    output.uv1 = ${f.uv1 ? 'input.uv1' : 'vec2f(0.0)'};
    ${f.instanceColor ? 'output.color *= input.instanceColor;' : ''}
    ${
      f.gpuParticles
        ? /* wgsl */ `
    // From the instance's color to the shared end color over the particle's life, fading at both ends.
    output.color = mix(input.instanceColor, material.custom[2], particleAge);
    output.color.a *= smoothstep(0.0, max(material.custom[0].z, 0.0001), particleAge) * (1.0 - smoothstep(1.0 - max(material.custom[0].w, 0.0001), 1.0, particleAge));
    if (!particleAlive) { output.clip = vec4f(2.0, 2.0, 2.0, 1.0); }`
        : ''
    }
    ${slot3D(f, 'vertexOutput')}return output;
}
`;
}

/** What a color module gives back: its color, or that with what the pass wants to know of the surface. */
function outputsSource(f: ShaderFeatures3D): string {
  const outputs = f.outputs ?? 0,
    O = SCENE_OUTPUTS_3D;
  if (outputs === 0) return '';
  return `struct SceneOutput {
    @location(0) color: vec4f,${outputs & (O.normal | O.noNormal) ? '\n    @location(1) surface: vec4f,' : ''}${outputs & (O.velocity | O.noVelocity) ? '\n    @location(2) velocity: vec2f,' : ''}
}
`;
}
function outputValue(f: ShaderFeatures3D, color: string): string {
  const outputs = f.outputs ?? 0;
  if (outputs === 0) return `return ${color};`;
  return `var written: SceneOutput;
    written.color = ${color};
    ${
      outputs & SCENE_OUTPUTS_3D.normal
        ? `var folded = s.normal.xy / (abs(s.normal.x) + abs(s.normal.y) + abs(s.normal.z));
    if (s.normal.z < 0.0) { folded = (1.0 - abs(folded.yx)) * select(vec2f(-1.0), vec2f(1.0), folded >= vec2f(0.0)); }
    written.surface = vec4f(folded * 0.5 + 0.5, ${f.shading === 'standard' ? `(floor(clamp(s.roughness, 0.0, 1.0) * 63.9375) * 16.0 + ${f.reflectionMap ? '15.0' : 'floor(clamp(occlusion * material.params.y, 0.0, 1.0) * 15.0 + 0.5)'}) / 1023.0, (2.0 + s.metallic) / 3.0` : '1.0, 2.0 / 3.0'});
    `
        : outputs & SCENE_OUTPUTS_3D.noNormal
          ? 'written.surface = vec4f(0.0);\n    '
          : ''
    }${
      outputs & SCENE_OUTPUTS_3D.velocity
        ? `// A point that was behind the camera has no place on the last screen: the pixel says so, as a cleared one does.
    written.velocity = vec2f(4.0);
    if (input.previousClip.w > 0.0) {
        let moved = input.currentClip.xy / input.currentClip.w - input.previousClip.xy / input.previousClip.w;
        written.velocity = clamp(moved * vec2f(0.5, -0.5), vec2f(-1.5), vec2f(1.5));
    }
    `
        : outputs & SCENE_OUTPUTS_3D.noVelocity
          ? 'written.velocity = vec2f(4.0);\n    '
          : ''
    }return written;`;
}

/** WebGPU keeps the rows of a rendered image from the top down: a target is read with its coordinates turned over. */
function rows(fromTarget: boolean | undefined, at: string): string {
  return fromTarget ? 'vec2f(0.0, 1.0) + ' + at + ' * vec2f(1.0, -1.0)' : at;
}
/** WGSL without its remarks, which may hold remarks of their own; a blank stands where one was. */
function withoutRemarks(source: string): string {
  let text = '',
    depth = 0;
  for (let i = 0; i < source.length; i++) {
    const two = source.slice(i, i + 2);
    if (two === '/*' || (depth > 0 && two === '*/')) {
      depth += two === '/*' ? 1 : -1;
      text += ' ';
      i++;
    } else if (depth > 0) continue;
    else if (two === '//') {
      while (i < source.length && !/[\n\v\f\r\u0085\u2028\u2029]/.test(source[i]!)) i++;
      text += '\n';
    } else text += source[i];
  }
  return text;
}
/** A name in WGSL, with the sign of an attribute before it or the bracket of a call after it. */
const WORDS = /(@[\s\u0085\u200e\u200f]*)?(\p{XID_Continue}+)([\s\u0085\u200e\u200f]*\()?/gu;
/**
 * Whether a hook reads the base map itself, in its own body or in a function it calls. The three hooks of a material
 * share one module, so a function beside any of them is there for all.
 */
function readsBaseMap(f: ShaderFeatures3D, hook: string): boolean {
  const source = withoutRemarks([f.customVertexWgsl, f.customWgsl, f.customNormalWgsl].join('\n')),
    [, ...parts] = source.split(/\bfn[\s\u0085\u200e\u200f]+(\p{XID_Continue}+)/u),
    bodies = new Map<string, string>();
  for (let i = 0; i < parts.length; i += 2) bodies.set(parts[i]!, parts[i + 1]!);
  // A set goes on to the names added while it is walked.
  const reached = new Set([hook]);
  for (const name of reached)
    for (const [, sign, word, call] of bodies.get(name)?.matchAll(WORDS) ?? []) {
      if (word === 'mapTexture') return true;
      // A variable or an attribute may have the name of a function; only a call goes on to one.
      if (sign === undefined && call !== undefined && bodies.has(word!)) reached.add(word!);
    }
  return false;
}
/** What a hook is given: the coordinates, or, where it reads the base map itself, those of the picture it reads. */
function hookRows(f: ShaderFeatures3D, hook: string): string {
  return rows(f.map && f.mapFromTarget && readsBaseMap(f, hook), 'input.uv');
}

function fragmentSource(f: ShaderFeatures3D): string {
  // Some instances or bones mirror and some do not, so no culling fits them all.
  const oneSide = f.discardFar
    ? 'if (!nearSide) { discard; }'
    : f.discardNear
      ? 'if (nearSide) { discard; }'
      : undefined;
  const lit = f.shading !== 'unlit' && f.shading !== 'matcap';
  if (f.depthOnly) {
    return /* wgsl */ `
@fragment
fn fragmentMain(input: VertexOutput${oneSide ? ', @builtin(front_facing) frontFacing: bool' : ''}) {${f.objectSpace ? readObjectSpace(f) : ''}
    ${f.customWgsl !== undefined || hasSlot3D(f, 'depth') ? 'surfacePixel = input.clip.xy;' : ''}
    var base = material.color * input.color;
    ${f.map ? 'base *= textureSample(mapTexture, mapSampler, ' + rows(f.mapFromTarget, 'input.uv') + ');' : ''}
    ${oneSide ? 'let nearSide = frontFacing != (input.tangent.w > 32.0);\n    ' + oneSide : ''}
    ${slot3D(f, 'depth')}${f.alphaMask ? 'if (base.a < material.params.x) { discard; }' : ''}
    ${f.customWgsl !== undefined ? "// The hook runs for its discard, given the unlit color; a blended surface keeps the hook's alpha.\n    base.a = customFragment(base, input.worldPosition, normalize(input.normal), " + hookRows(f, 'customFragment') + ').a;' : ''}
    ${f.alphaBlend ? 'if (base.a < 0.5) { discard; }' : ''}
}
`;
  }
  /** One of the material's own maps, read at coordinates. */
  const read = (map: string, at: string): string =>
    f.mipBias
      ? `textureSampleBias(${map}Texture, ${map}Sampler, ${at}, frame.fogParams.w)`
      : `textureSample(${map}Texture, ${map}Sampler, ${at})`;
  const shade =
    f.shading === 'lambert'
      ? 'return s.albedo * radiance * nl;'
      : // material.specular.w carries the band count for toon shading.
        f.shading === 'toon'
        ? 'return s.albedo * radiance * (ceil(nl * material.specular.w - 0.001) / max(material.specular.w, 1.0));'
        : f.shading === 'phong'
          ? /* wgsl */ `
    let h = normalize(l + s.view);
    let specular = pow(max(dot(s.normal, h), 0.0), max(material.specular.w, 1.0));
    return (s.albedo + material.specular.rgb * specular) * radiance * nl;`
          : /* wgsl */ `
    let h = normalize(l + s.view);
    let nv = max(dot(s.normal, s.view), 0.0001);
    let nh = max(dot(s.normal, h), 0.0);
    // Rounding can take this above one, and the power of a negative number is no number.
    let vh = clamp(dot(s.view, h), 0.0, 1.0);
    let a = s.roughness * s.roughness;
    let a2 = a * a;
    let d = nh * nh * (a2 - 1.0) + 1.0;
    let distribution = a2 / (PI * d * d);
    let visibility = 0.5 / max(nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2), 0.0001);
    let fresnel = s.f0 + (1.0 - s.f0) * pow(1.0 - vh, 5.0);
    let diffuse = s.albedo * (1.0 - s.metallic) * (1.0 - fresnel);
    // Light units are scaled by PI so a unit white light fully lights a white diffuse surface.
    var lit = diffuse + distribution * visibility * fresnel * PI;
    if (material.sheen.r + material.sheen.g + material.sheen.b > 0.0) {
        // Cloth lobe: an inverted Gaussian that brightens toward grazing angles.
        let inverse = 1.0 / max(material.sheen.w, 0.07);
        lit += material.sheen.rgb * ((2.0 + inverse) * pow(max(1.0 - nh * nh, 0.0), inverse * 0.5) / (2.0 * PI)) / (4.0 * (nl + nv - nl * nv)) * PI;
    }
    if (material.params.z > 0.0) {
        // A second, dielectric lobe on top; the base layer loses what the coat reflects.
        var ca = max(material.params.w, 0.045);
        ca *= ca;
        let ca2 = ca * ca;
        let cd = nh * nh * (ca2 - 1.0) + 1.0;
        let coatFresnel = (0.04 + 0.96 * pow(1.0 - vh, 5.0)) * material.params.z;
        lit = lit * (1.0 - coatFresnel) + ca2 / (PI * cd * cd) * (0.25 / max(vh * vh, 0.0001)) * coatFresnel * PI;
    }
    return lit * radiance * nl;`;
  // An extension that shades multiplies the light by its visibility itself, so it can soften or keep a shadow.
  const ownShade = lit && hasSlot3D(f, 'shade'),
    see = ownShade ? 'lightVisible = visible;\n        ' : '',
    timesVisible = ownShade ? '' : ' * visible',
    ownReflected = hasSlot3D(f, 'prefiltered');
  return /* wgsl */ `
const PI = 3.141592653589793;
struct Surface {
    albedo: vec3f,
    normal: vec3f,
    view: vec3f,
    f0: vec3f,
    roughness: f32,
    metallic: f32,
}
fn shadowFactor(slot: i32, worldPosition: vec3f, normal: vec3f) -> f32 {
    let params = frame.shadowParams[slot];
    let clip = frame.shadowMatrix[slot] * vec4f(worldPosition + normal * params.y, 1.0);
    if (clip.w <= 0.0) { return 1.0; }
    let ndc = clip.xyz / clip.w * 0.5 + 0.5;
    if (any(ndc < vec3f(0.0)) || any(ndc > vec3f(1.0))) { return 1.0; }
    let rect = frame.shadowRect[slot];
    let depth = ndc.z - params.x;
    let corner = rect.xy + rect.zw;
    // Comparison filtering reads the 2x2 texels around a tap, so taps keep half a texel inside the tile even
    // when the filter radius is smaller; nearer the edge they would read the neighbouring light's depth.
    let margin = max(vec2f(params.z), 0.5 / vec2f(textureDimensions(shadowMap)));
    let lower = min(rect.xy, corner) + margin;
    let upper = max(rect.xy, corner) - margin;
    var lit = 0.0;
    // 3x3 taps on top of hardware comparison filtering.
    for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
            let uv = clamp(rect.xy + ndc.xy * rect.zw + vec2f(f32(x), f32(y)) * params.z, lower, upper);
            lit += textureSampleCompareLevel(shadowMap, shadowSampler, uv, depth);
        }
    }
    return lit / 9.0;
}
// One unfiltered lookup for a point in the air, as fog marching needs many; the flag picks the cascade for that depth.
fn volumeShadow(first: i32, at: vec3f, cascaded: bool) -> f32 {
    var slot = first;
    if (cascaded) {
        let viewDepth = -(frame.view * vec4f(at, 1.0)).z;
        let count = i32(frame.cascadeInfo.y);
        var cascade = 0;
        for (var c = 0; c < 3; c++) { if (c < count - 1 && viewDepth > frame.cascadeSplits[c]) { cascade = c + 1; } }
        if (viewDepth >= frame.cascadeSplits[cascade]) { return 1.0; }
        slot += cascade;
    }
    let clip = frame.shadowMatrix[slot] * vec4f(at, 1.0);
    if (clip.w <= 0.0) { return 1.0; }
    let ndc = clip.xyz / clip.w * 0.5 + 0.5;
    if (any(ndc < vec3f(0.0)) || any(ndc > vec3f(1.0))) { return 1.0; }
    let rect = frame.shadowRect[slot];
    let corner = rect.xy + rect.zw;
    let margin = 0.5 / vec2f(textureDimensions(shadowMap));
    let uv = clamp(rect.xy + ndc.xy * rect.zw, min(rect.xy, corner) + margin, max(rect.xy, corner) - margin);
    return textureSampleCompareLevel(shadowMap, shadowSampler, uv, ndc.z - frame.shadowParams[slot].x);
}
fn pointShadowFactor(slot: i32, fromLight: vec3f, worldPosition: vec3f, normal: vec3f) -> f32 {
    // Faces of the tetrahedron the four maps were rendered through.
    let k = 0.5773502691896258;
    let d1 = dot(fromLight, vec3f(-k, -k, k));
    let d2 = dot(fromLight, vec3f(-k, k, -k));
    let d3 = dot(fromLight, vec3f(k, -k, -k));
    var face = 0;
    var best = dot(fromLight, vec3f(k, k, k));
    if (d1 > best) { best = d1; face = 1; }
    if (d2 > best) { best = d2; face = 2; }
    if (d3 > best) { face = 3; }
    return shadowFactor(slot + face, worldPosition, normal);
}
fn cascadedShadowFactor(slot: i32, worldPosition: vec3f, normal: vec3f) -> f32 {
    let viewDepth = -(frame.view * vec4f(worldPosition, 1.0)).z;
    let count = i32(frame.cascadeInfo.y);
    var cascade = 0;
    for (var c = 0; c < 3; c++) { if (c < count - 1 && viewDepth > frame.cascadeSplits[c]) { cascade = c + 1; } }
    let edge = frame.cascadeSplits[cascade];
    if (viewDepth >= edge) { return 1.0; }
    var visible = shadowFactor(slot + cascade, worldPosition, normal);
    // Blend into the next cascade, or out to unshadowed past the last one.
    let t = smoothstep(edge * (1.0 - frame.cascadeInfo.z), edge, viewDepth);
    if (t > 0.0) {
        var next = 1.0;
        if (cascade < count - 1) { next = shadowFactor(slot + cascade + 1, worldPosition, normal); }
        visible = mix(visible, next, t);
    }
    return visible;
}
fn rangeFalloff(dist: f32, range: f32) -> f32 {
    let inverseSquare = 1.0 / max(dist * dist, 0.0001);
    if (range <= 0.0) { return inverseSquare; }
    let ratio = dist / range;
    let window = clamp(1.0 - ratio * ratio * ratio * ratio, 0.0, 1.0);
    return inverseSquare * window * window;
}
${ownShade ? '// How much of the light at hand reaches the surface past its shadows; shade multiplies by it.\nvar<private> lightVisible: f32 = 1.0;\nfn shadeDefault' : 'fn shade'}(s: Surface, l: vec3f, radiance: vec3f) -> vec3f {
    let nl = max(dot(s.normal, l), 0.0);
    if (nl <= 0.0) { return vec3f(0.0); }
    ${lit ? shade : 'return vec3f(0.0);'}
}${ownShade ? '\nfn shade(s: Surface, l: vec3f, radiance: vec3f) -> vec3f {' + slot3D(f, 'shade') + '}' : ''}
fn toneMap(input: vec3f) -> vec3f {
    var color = input * frame.output.z;
    if (frame.output.w > 1.5) {
        // Filmic curve fit commonly used for ACES-like output.
        color = clamp((color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
    } else if (frame.output.w > 0.5) { color = color / (1.0 + color); }
    return color;
}
fn encodeSrgb(input: vec3f) -> vec3f {
    let color = clamp(input, vec3f(0.0), vec3f(1.0));
    return mix(color * 12.92, 1.055 * pow(color, vec3f(1.0 / 2.4)) - 0.055, step(vec3f(0.0031308), color));
}
@fragment
fn fragmentMain(input: VertexOutput, @builtin(front_facing) frontFacing: bool) -> ${f.outputs ? 'SceneOutput' : '@location(0) vec4f'} {
    // Implicit-derivative operations run first, before any non-uniform control flow.
    surfacePixel = input.clip.xy;${f.objectSpace ? readObjectSpace(f) : ''}
    // An instance or a bone that mirrors turns the winding, which is set for a whole draw.
    let nearSide = object.normal2.w * object.normal2.w > 2.0 || frontFacing != (input.tangent.w > 32.0);
    let dpx = dpdx(input.worldPosition);
    let dpy = dpdy(input.worldPosition);
    let duvx = dpdx(input.uv);
    let duvy = dpdy(input.uv);
    ${f.refractionDepthTest && f.softDepth && f.transmission ? 'let refractionSlope = vec2f(dpdx(input.clip.z), dpdy(input.clip.z));' : ''}
    var base = material.color * input.color;
    ${
      f.map && f.mapFromTarget
        ? /* wgsl */ `
    let mapColor = ${read('map', rows(true, 'input.uv'))};
    // Target pixels carry alpha-weighted RGB. Material shading uses straight color.
    var straightColor = vec3f(0.0);
    if (mapColor.a > 0.0) { straightColor = mapColor.rgb / mapColor.a; }
    base *= vec4f(straightColor, mapColor.a);`
        : f.map
          ? `base *= ${read('map', 'input.uv')};`
          : ''
    }
    ${
      f.splat
        ? /* wgsl */ `
    {
        // Ground layers, each weighted by its channel of the weight map.
        var share = ${read('light', rows(f.lightFromTarget, 'input.uv'))};
        let total = share.r + share.g + share.b + share.a;
        if (total > 0.0001) { share = share / total; } else { share = vec4f(1.0, 0.0, 0.0, 0.0); }
        base = vec4f(base.rgb * (${read('map', rows(f.mapFromTarget, 'input.uv * material.splat.x'))}.rgb * share.r + ${read('emissive', rows(f.emissiveFromTarget, 'input.uv * material.splat.y'))}.rgb * share.g
            + ${read('occlusion', rows(f.occlusionFromTarget, 'input.uv * material.splat.z'))}.rgb * share.b + ${read('metallicRoughness', rows(f.metallicRoughnessFromTarget, 'input.uv * material.splat.w'))}.rgb * share.a), base.a);
    }`
        : ''
    }
    ${
      f.softDepth
        ? /* wgsl */ `
    {
        // Fade out over the last stretch before the solid surface behind this pixel.
        let stored = textureLoad(sceneDepthMap, vec2i(input.clip.xy), 0) * 2.0 - 1.0;
        sceneDistance = frame.pointShadow.w / (stored + frame.pointShadow.z);
        if (frame.lightCounts.w > 0.5) { sceneDistance = (frame.pointShadow.w - stored) / frame.pointShadow.z; }
        surfaceDistance = -(frame.view * vec4f(input.worldPosition, 1.0)).z;
        ${f.transmission ? '' : 'base.a *= clamp((sceneDistance - surfaceDistance) / max(material.emissive.w, 0.0001), 0.0, 1.0);'}
    }`
        : ''
    }
    ${slot3D(f, 'base')}${f.normalMap ? 'let normalSample = ' + read('normal', rows(f.normalFromTarget, 'input.uv')) + '.xyz;' : ''}
    ${f.metallicRoughnessMap ? 'let mrSample = ' + read('metallicRoughness', rows(f.metallicRoughnessFromTarget, 'input.uv')) + ';' : ''}
    ${f.occlusionMap ? 'let occlusionSample = ' + read('occlusion', rows(f.occlusionFromTarget, f.occlusionUv1 ? 'input.uv1' : 'input.uv')) + '.r;' : ''}
    ${f.lightMap ? 'let lightSample = ' + read('light', rows(f.lightFromTarget, f.lightUv1 ? 'input.uv1' : 'input.uv')) + '.rgb;' : ''}
    ${f.emissiveMap ? 'let emissiveSample = ' + read('emissive', rows(f.emissiveFromTarget, f.emissiveUv1 ? 'input.uv1' : 'input.uv')) + '.rgb;' : ''}
    ${
      f.shading === 'matcap'
        ? /* wgsl */ `
    var matcapNormal = normalize(${f.normal ? 'input.normal' : 'cross(dpx, -dpy)'});
    ${f.normal && f.doubleSided ? 'if (!nearSide) { matcapNormal = -matcapNormal; }' : ''}
    let matcapView = normalize((frame.view * vec4f(matcapNormal, 0.0)).xyz);
    let matcapSample = textureSampleLevel(emissiveTexture, emissiveSampler, ${rows(f.emissiveFromTarget, '(matcapView.xy * 0.5 + 0.5)')}, 0.0).rgb;`
        : ''
    }
    ${oneSide ? '// Some instances or bones mirror and some do not, so no culling fits them all.\n    ' + oneSide : ''}
    ${
      slot3D(f, 'depth') +
      (f.alphaToCoverage
        ? /* wgsl */ `
    // The cut is spread over about a pixel, and the multisampled pass covers that share of the pixel's samples.
    let alphaCoverage = clamp((base.a - material.params.x) / max(fwidth(base.a), 0.0001) + 0.5, 0.0, 1.0);
    if (alphaCoverage <= 0.0) { discard; }`
        : f.alphaMask
          ? 'if (base.a < material.params.x) { discard; }'
          : '')
    }
    for (var plane = 0; plane < i32(frame.clipInfo.x); plane++) {
        if (dot(input.worldPosition, frame.clipPlanes[plane].xyz) + frame.clipPlanes[plane].w < 0.0) { discard; }
    }
    var color = base.rgb${f.shading === 'matcap' ? ' * matcapSample' : ''};
    ${
      lit
        ? /* wgsl */ `
    var s: Surface;
    ${
      f.flatShading || !f.normal
        ? 'var n = normalize(cross(dpy, dpx));'
        : /* wgsl */ `var n = normalize(input.normal);
    ${f.doubleSided ? 'if (!nearSide) { n = -n; }' : ''}`
    }
    ${
      f.normalMap
        ? /* wgsl */ `
    var mapped = normalSample * 2.0 - 1.0;${f.normalTwoChannel ? '\n    mapped.z = sqrt(max(1.0 - dot(mapped.xy, mapped.xy), 0.0));' : ''}
    // The sign of the scale along v says which way the map's green points.
    mapped = vec3f(mapped.xy * vec2f(material.surface.z, material.uvRow0.w), mapped.z);
    ${
      f.tangent
        ? /* wgsl */ `
    // The frame is built on the side the tangents were made for: the tangent is made perpendicular to the
    // normal of that side, and the bitangent follows the handedness. Seen from behind, the whole mapped normal is turned round.
    let facing = ${f.flatShading || !f.normal || f.doubleSided ? 'select(-1.0, 1.0, nearSide)' : '1.0'};
    let front = n * facing;
    let along = input.tangent.xyz - front * dot(front, input.tangent.xyz);
    let extent = dot(along, along);
    if (extent > 0.0) {
        let handedness = select(input.tangent.w, input.tangent.w - 64.0, input.tangent.w > 32.0);
        let unit = along * inverseSqrt(extent);
        let across = cross(front, unit) * select(1.0, -1.0, handedness < 0.0);
        n = normalize(mat3x3f(unit, across, front) * mapped) * facing;
    // A part without a mapping, joined to others, has tangents of no length.
    } else {`
        : '{'
    }
    // Derive a cotangent frame from screen-space derivatives. Framebuffer Y
    // points down in WebGPU, so the Y derivatives are negated first. The frame lies the same way seen from either
    // side, where a bump seen from behind is a dent: there the slopes are turned round, as with tangents. A mesh whose
    // tangents could not be bound says which way they point the green.
    mapped = vec3f(mapped.xy * select(-1.0, 1.0, nearSide) * vec2f(object.normal0.w, object.normal1.w), mapped.z);
    let dp2perp = cross(-dpy, n);
    let dp1perp = cross(n, dpx);
    var t = dp2perp * duvx.x - dp1perp * duvy.x;
    var b = dp2perp * duvx.y - dp1perp * duvy.y;
    // Coordinates that do not change across a face give it no relief. Perspective leaves a few rounding steps in them.
    // Large ones are of a tiled map, which changes: its steps grow with them, and are not mistaken for none.
    let reach = max(dot(t, t), dot(b, b));
    let changes = any(max(abs(duvx), abs(duvy)) > min(abs(input.uv), vec2f(16.0)) * 5.0e-7);
    let invmax = select(0.0, inverseSqrt(reach), changes && reach > 0.0);
    t *= invmax;
    b *= invmax;
    n = normalize(mat3x3f(t, b, n) * mapped);
    }`
        : ''
    }
    ${
      f.normalRoughness
        ? 'let normalResult = customNormal(n, input.worldPosition, ' +
          (f.uv ? hookRows(f, 'customNormal') : 'vec2f(0.0)') +
          ');\n    n = normalize(normalResult.xyz);'
        : f.customNormalWgsl !== undefined
          ? 'n = normalize(customNormal(n, input.worldPosition, ' +
            (f.uv ? hookRows(f, 'customNormal') : 'vec2f(0.0)') +
            '));'
          : ''
    }
    ${slot3D(f, 'normal')}s.normal = n;
    s.view = normalize(frame.cameraPosition.xyz - input.worldPosition);
    s.albedo = base.rgb;
    s.metallic = material.surface.x;
    s.roughness = material.surface.y${f.normalRoughness ? ' * normalResult.w' : ''};
    ${f.metallicRoughnessMap ? 's.metallic *= mrSample.b; s.roughness *= mrSample.g;' : ''}
    s.roughness = clamp(s.roughness, 0.045, 1.0);
    s.f0 = mix(vec3f(0.04), s.albedo, s.metallic);
    var occlusion = 1.0;
    ${f.occlusionMap ? 'occlusion = mix(1.0, occlusionSample, material.surface.w);' : ''}
    ${
      f.transmission
        ? /* wgsl */ `
    // Light that passes through replaces that share of the diffuse reflection.
    // What the surface reflects at this angle does not pass through it.
    var through = material.extra.y * (1.0 - s.metallic) * (1.0 - (0.04 + 0.96 * pow(1.0 - clamp(dot(s.normal, s.view), 0.0, 1.0), 5.0)));
    var passed = vec3f(0.0);
    {
        let bent = refract(-s.view, s.normal, 1.0 / max(material.extra.z, 1.0));
        let here = frame.viewProjection * vec4f(input.worldPosition, 1.0);
        let there = frame.viewProjection * vec4f(input.worldPosition + bent * material.extra.w, 1.0);
        let shift = (there.xy / max(there.w, 0.0001) - here.xy / here.w) * 0.5 * frame.clipInfo.zw;
        let at = input.clip.xy / vec2f(textureDimensions(sceneColor)) + vec2f(shift.x, -shift.y);
        // A rough surface scatters the view: average a spiral of taps that widens with roughness.
        let spread = s.roughness * s.roughness * 0.25 / max(here.w, 1.0);
        for (var i = 0; i < 12; i++) {
            let turn = f32(i) * 2.399963;
            let reach = sqrt((f32(i) + 0.5) / 12.0) * spread;
            // The stored image is top row first, so an upward step is a downward one in it.
            ${
              f.refractionDepthTest && f.softDepth
                ? /* wgsl */ `// Check all four texels of the bilinear footprint against this surface, in device depth.
            let tap = clamp(at + vec2f(cos(turn), -sin(turn)) * reach, vec2f(0.0), vec2f(1.0));
            let size = vec2i(textureDimensions(sceneDepthMap));
            let corner = vec2i(floor(tap * vec2f(size) - vec2f(0.5)));
            let lo = max(corner, vec2i(0));
            let hi = min(corner + vec2i(1), size - vec2i(1));
            // Positions and slopes are both top-down. Project the current triangle's depth to each texel centre.
            // Beyond this triangle the plane is an estimate. Never use it beyond the near or far clip planes.
            let depthDelta = (vec4f(vec4i(lo, hi)) + vec4f(0.5) - input.clip.xyxy) * refractionSlope.xyxy;
            let waterDepths = input.clip.zzzz + depthDelta.xxzz + depthDelta.ywyw;
            let tapDepths = vec4f(textureLoad(sceneDepthMap, lo, 0), textureLoad(sceneDepthMap, vec2i(lo.x, hi.y), 0),
                textureLoad(sceneDepthMap, vec2i(hi.x, lo.y), 0), textureLoad(sceneDepthMap, hi, 0));
            let blockedTap = any(tapDepths < waterDepths) || any(waterDepths < vec4f(0.0)) || any(waterDepths > vec4f(1.0));
            if (blockedTap) { passed += textureLoad(sceneColor, vec2i(input.clip.xy), 0).rgb; }
            else { passed += textureSampleLevel(sceneColor, sceneColorSampler, tap, 0.0).rgb; }`
                : 'passed += textureSampleLevel(sceneColor, sceneColorSampler, clamp(at + vec2f(cos(turn), -sin(turn)) * reach, vec2f(0.0), vec2f(1.0)), 0.0).rgb;'
            }
        }
        passed /= 12.0;
    }
    // Tint of the material, deepened by the distance travelled inside it.
    var tint = s.albedo;
    // With a depth image the light's path through the material is the real gap to what lies behind.
    let travelled = ${f.softDepth ? 'max(sceneDistance - surfaceDistance, 0.0)' : 'material.extra.w'};
    if (material.attenuation.w > 0.0) { tint *= pow(max(material.attenuation.rgb, vec3f(0.0001)), vec3f(travelled / material.attenuation.w)); }
    s.albedo *= 1.0 - through;
    var clear = 1.0;`
        : f.rayWater
          ? 'var clear = 1.0;'
          : ''
    }
    ${
      f.reflectionMap
        ? /* wgsl */ `
    var mirrorClear = 1.0;
    // The mirror camera sees the scene flipped left to right; stored images are top row first.
    let mirrorAt = frame.viewProjection * vec4f(input.worldPosition, 1.0);
    let mirrorNdc = mirrorAt.xy / max(mirrorAt.w, 0.0001);
    let mirrorUv = vec2f(0.5 - mirrorNdc.x * 0.5, 0.5 - mirrorNdc.y * 0.5) + vec2f(s.normal.x, -s.normal.z) * material.sprite.z;
    ${
      f.reflectionBlur
        ? /* wgsl */ `let mirrorStep = vec2f(2.0 * s.roughness) / vec2f(textureDimensions(reflectionTexture));
    let across = vec2f(mirrorStep.x, 0.0);
    let along = vec2f(0.0, mirrorStep.y);
    let mirrored = (textureSampleLevel(reflectionTexture, reflectionSampler, clamp(mirrorUv, vec2f(0.002), vec2f(0.998)), 0.0).rgb * 2.0
        + textureSampleLevel(reflectionTexture, reflectionSampler, clamp(mirrorUv + across, vec2f(0.002), vec2f(0.998)), 0.0).rgb
        + textureSampleLevel(reflectionTexture, reflectionSampler, clamp(mirrorUv - across, vec2f(0.002), vec2f(0.998)), 0.0).rgb
        + textureSampleLevel(reflectionTexture, reflectionSampler, clamp(mirrorUv + along, vec2f(0.002), vec2f(0.998)), 0.0).rgb
        + textureSampleLevel(reflectionTexture, reflectionSampler, clamp(mirrorUv - along, vec2f(0.002), vec2f(0.998)), 0.0).rgb) / 6.0`
        : 'let mirrored = textureSampleLevel(reflectionTexture, reflectionSampler, clamp(mirrorUv, vec2f(0.002), vec2f(0.998)), 0.0).rgb'
    }
        * (s.f0 + (1.0 - s.f0) * pow(1.0 - clamp(dot(s.normal, s.view), 0.0, 1.0), 5.0)) * material.sprite.w;`
        : ''
    }
    ${slot3D(f, 'surface')}var diffuseAlbedo = s.albedo;
    ${f.shading === 'standard' ? 'diffuseAlbedo *= 1.0 - s.metallic;' : ''}
    var irradiance = frame.ambient.rgb + mix(frame.hemisphereGround.rgb, frame.hemisphereSky.rgb, s.normal.y * 0.5 + 0.5);
    ${f.environment ? 'irradiance += textureSampleLevel(environmentMap, environmentSampler, s.normal, frame.output.y).rgb * frame.output.x * material.params.y;' : ''}
    ${f.lightMap ? 'irradiance += lightSample * material.extra.x;' : ''}
    ${slot3D(f, 'irradiance')}color = diffuseAlbedo * irradiance * occlusion;
    ${
      f.shading === 'standard' && !f.reflectionMap
        ? /* wgsl */ `
    {
        let reflected = reflect(-s.view, s.normal);
        let nv = max(dot(s.normal, s.view), 0.0);
        ${
          f.environment
            ? 'let prefiltered = textureSampleLevel(environmentMap, environmentSampler, reflected, s.roughness * frame.output.y).rgb * frame.output.x * material.params.y;'
            : // The ambient and hemisphere light stand in for a missing environment map, so metals do not go black.
              'let prefiltered = (frame.ambient.rgb + mix(frame.hemisphereGround.rgb, frame.hemisphereSky.rgb, reflected.y * 0.5 + 0.5)) * material.params.y;'
        }
        ${ownReflected ? 'var reflectedLight = prefiltered;\n        ' + slot3D(f, 'prefiltered') : ''}// Analytic approximation of the split-sum environment BRDF.
        let r = s.roughness * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
        let a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
        let scaleBias = vec2f(-1.04, 1.04) * a004 + r.zw;
        color += ${ownReflected ? 'reflectedLight' : 'prefiltered'} * (s.f0 * scaleBias.x + scaleBias.y) * occlusion;
    }`
        : ''
    }
    ${
      f.rayShadow
        ? /* wgsl */ `
    let rayClip = frame.viewProjection * vec4f(input.worldPosition, 1.0);
    let rayUv = vec2f(0.5) + rayClip.xy / max(rayClip.w, 0.0001) * vec2f(0.5, -0.5);
    // Alpha zero is a miss. Do not turn a miss into full sun at the edge of the ray budget.
    let sunTaps = textureGather(3, reflectionTexture, reflectionSampler, rayUv);
    let sunMix = fract(rayUv * vec2f(textureDimensions(reflectionTexture)) - vec2f(0.5));`
        : ''
    }
    let directionalCount = i32(frame.lightCounts.x);
    let pointCount = i32(frame.lightCounts.y);
    let spotCount = i32(frame.lightCounts.z);
    for (var i = 0; i < directionalCount; i++) {
        var visible = 1.0;
        ${
          f.receiveShadow
            ? `if (frame.directionalDirection[i].w >= 0.0) {
            if (f32(i) == frame.cascadeInfo.x) { visible = cascadedShadowFactor(i32(frame.directionalDirection[i].w), input.worldPosition, s.normal); }
            else { visible = shadowFactor(i32(frame.directionalDirection[i].w), input.worldPosition, s.normal); }
        }`
            : ''
        }
        ${
          f.rayShadow
            ? `if (i == 0) {
            let taps = select(vec4f(visible), clamp((sunTaps * 255.0 - 1.0) / 254.0, vec4f(0.0), vec4f(1.0)), sunTaps > vec4f(0.0));
            visible = mix(mix(taps.w, taps.z, sunMix.x), mix(taps.x, taps.y, sunMix.x), sunMix.y);
        }`
            : ''
        }
        ${see}color += shade(s, -frame.directionalDirection[i].xyz, frame.directionalColor[i].rgb)${timesVisible};
    }
    for (var i = 0; i < pointCount; i++) {
        let toLight = frame.pointPosition[i].xyz - input.worldPosition;
        let dist = length(toLight);
        var visible = 1.0;
        ${f.receiveShadow ? 'if (f32(i) == frame.pointShadow.x) { visible = pointShadowFactor(i32(frame.pointShadow.y), -toLight, input.worldPosition, s.normal); }' : ''}
        ${see}color += shade(s, toLight / max(dist, 0.0001), frame.pointColor[i].rgb * rangeFalloff(dist, frame.pointPosition[i].w))${timesVisible};
    }
    // Point lights past the eight: only those whose range reaches this pixel's screen tile are visited.
    if (frame.tileInfo.x > 0.5) {
        let tileAt = clamp(vec2i((input.clip.xy - vec2f(frame.tileGrid.w, frame.tileInfo.w)) / frame.tileGrid.z), vec2i(0), vec2i(frame.tileGrid.xy) - vec2i(1));
        let head = tiledLights[i32(frame.tileInfo.y) + tileAt.y * i32(frame.tileGrid.x) + tileAt.x];
        let first = i32(head.x);
        let tileCount = min(i32(head.y), 32);
        for (var k = 0; k < tileCount; k++) {
            let slot = first + k;
            let lightIndex = i32(tiledLights[i32(frame.tileInfo.z) + slot / 4][slot % 4]);
            let lightPosition = tiledLights[lightIndex * 2];
            let lightColor = tiledLights[lightIndex * 2 + 1];
            let toLight = lightPosition.xyz - input.worldPosition;
            let dist = length(toLight);
            if (dist >= lightPosition.w) { continue; }
            ${ownShade ? 'lightVisible = 1.0;\n            ' : ''}color += shade(s, toLight / max(dist, 0.0001), lightColor.rgb * rangeFalloff(dist, lightPosition.w));
        }
    }
    for (var i = 0; i < spotCount; i++) {
        let toLight = frame.spotPosition[i].xyz - input.worldPosition;
        let dist = length(toLight);
        let l = toLight / max(dist, 0.0001);
        let cone = smoothstep(frame.spotCone[i].x, frame.spotCone[i].y, dot(-l, frame.spotDirection[i].xyz));
        var visible = 1.0;
        ${f.receiveShadow ? 'if (cone > 0.0 && frame.spotDirection[i].w >= 0.0) { visible = shadowFactor(i32(frame.spotDirection[i].w), input.worldPosition, s.normal); }' : ''}
        ${see}color += shade(s, l, frame.spotColor[i].rgb * rangeFalloff(dist, frame.spotPosition[i].w) * cone)${timesVisible};
    }`
        : ''
    }
    ${
      f.shading === 'matcap'
        ? ''
        : /* wgsl */ `
    var emissive = material.emissive.rgb;
    ${f.emissiveMap ? 'emissive *= emissiveSample;' : ''}
    color += emissive;`
    }
    ${
      slot3D(f, 'lit') +
      (f.customWgsl !== undefined
        ? /* wgsl */ `
    let customized = customFragment(vec4f(color, base.a), input.worldPosition, normalize(input.normal), ${hookRows(f, 'customFragment')});
    color = customized.rgb;
    base.a = customized.a;
    ${f.transmission ? "// On a see-through material the hook's alpha is how much still passes: 0 covers what lies behind.\n    through *= clamp(customized.a, 0.0, 1.0);" : ''}`
        : '')
    }
    ${
      f.fog
        ? /* wgsl */ `
    if (frame.fogParams.x > 0.5) {
        let dist = length(frame.cameraPosition.xyz - input.worldPosition);
        var fog = smoothstep(frame.fogParams.y, frame.fogParams.z, dist);
        if (frame.fogParams.x > 1.5) { fog = 1.0 - exp(-frame.fogParams.y * frame.fogParams.y * dist * dist); }
        color = mix(color, frame.fogColor.rgb, clamp(fog, 0.0, 1.0));
        ${f.transmission || f.rayWater ? 'clear = 1.0 - clamp(fog, 0.0, 1.0);' : ''}
        ${f.reflectionMap ? 'mirrorClear = 1.0 - clamp(fog, 0.0, 1.0);' : ''}
    }`
        : ''
    }
    ${
      f.rayWater
        ? /* wgsl */ `
    // The reflected eye already uses the main camera's horizontal orientation. Zero RGB means a miss.
    let plane = frame.viewProjection * vec4f(input.worldPosition, 1.0);
    let uvRay = vec2f(0.5) + plane.xy / max(0.0001, plane.w) * vec2f(0.5, -0.5)
        + vec2f(s.normal.x, -s.normal.z) * material.sprite.z;
    // All hits have a nonzero red byte. Filter coverage separately from radiance, including black rock.
    let rayAt = clamp(uvRay, vec2f(0.0), vec2f(1.0));
    let rayRgb = textureSampleLevel(reflectionTexture, reflectionSampler, rayAt, 0.0).rgb;
    let mask = sign(textureGather(0, reflectionTexture, reflectionSampler, rayAt));
    let frac = fract(rayAt * vec2f(textureDimensions(reflectionTexture)) - vec2f(0.5));
    let coverage = mix(mix(mask.w, mask.z, frac.x), mix(mask.x, mask.y, frac.x), frac.y);
    let reflectedRay = min(vec3f(1.0), rayRgb / max(coverage, 0.0001));
    let edge = min(uvRay, 1.0 - uvRay);
    let hit = coverage * smoothstep(0.0, 0.03, min(edge.x, edge.y));
    let grazing = 1.0 - clamp(dot(s.normal, s.view), 0.0, 1.0);
    let specularRay = min(0.94, (0.045 + 0.955 * pow(grazing, 5.0)) * material.sprite.w);
    let cover = hit * specularRay * (1.0 - s.roughness * s.roughness)
        * ${f.customWgsl !== undefined ? 'clamp(customized.a, 0.0, 1.0)' : '1.0'} * clear;
    color = mix(color, reflectedRay, cover);
    ${f.transmission ? 'through *= 1.0 - cover;' : ''}`
        : ''
    }
    ${f.toneMapped ? 'color = toneMap(color);' : ''}
    ${
      f.transmission
        ? /* wgsl */ `
    // The stored scene is display-ready, so it joins after tone mapping; the canvas holds it sRGB-encoded.
    ${f.linearOutput ? '' : 'passed = mix(passed / 12.92, pow((passed + 0.055) / 1.055, vec3f(2.4)), step(vec3f(0.04045), passed));'}
    color += passed * tint * through * clear;`
        : ''
    }
    ${f.reflectionMap && f.reflectionMask && f.customWgsl !== undefined ? 'mirrorClear *= clamp(customized.a, 0.0, 1.0);' : ''}
    ${f.reflectionMap ? 'color += mirrored * mirrorClear;' : ''}
    ${f.linearOutput ? 'color = max(color, vec3f(0.0));' : 'color = encodeSrgb(color);'}
    ${f.premultipliedAlpha ? 'color *= base.a;' : ''}
    ${slot3D(f, 'output')}${outputValue(f, `vec4f(color, ${f.alphaBlend ? 'base.a' : f.alphaToCoverage ? 'alphaCoverage' : '1.0'})`)}
}
`;
}

/** Assemble the complete WGSL module for one material variant. */
export function buildMaterialWgsl3D(features: ShaderFeatures3D): string {
  return (
    (features.depthOnly
      ? DEPTH_FRAME + (features.customWgsl !== undefined || features.extensions !== undefined ? DEPTH_HOOK : '')
      : FRAME) +
    (features.manyMorphs ? SHARED_MANY_MORPHS : SHARED) +
    extensionDeclarations3D(features) +
    outputsSource(features) +
    (features.objectSpace ? OBJECT_SPACE : '') +
    (features.customVertexWgsl ?? '') +
    '\n' +
    (writesVelocity(features) ? previousDeclarations3D(features) : '') +
    lastCustomVertex3D(features) +
    vertexSource(features) +
    (features.customWgsl ?? '') +
    '\n' +
    (features.customNormalWgsl ?? '') +
    '\n' +
    fragmentSource(features)
  );
}
/** Stable cache key for a feature set. */
export function shaderFeatureKey3D(features: ShaderFeatures3D): string {
  let key = features.shading;
  for (const name of Object.keys(features).sort()) {
    if (name !== 'shading' && (features as unknown as Record<string, unknown>)[name] === true) key += ' ' + name;
  }
  if (features.customKey !== undefined) key += ' custom:' + features.customKey;
  return key + extensionKey3D(features);
}

/** Full-screen triangle sampling a cube map along the view ray, drawn at the far plane. */
export const SKYBOX_WGSL_3D = /* wgsl */ `
struct Sky {
    inverseViewProjection: mat4x4f,
    output: vec4f, // x: intensity, y: 1 keeps linear output, z: exposure, w: tone mapping
}
@group(0) @binding(0) var<uniform> sky: Sky;
@group(0) @binding(1) var skyMap: texture_cube<f32>;
@group(0) @binding(2) var skySampler: sampler;
struct SkyOutput {
    @builtin(position) clip: vec4f,
    @location(0) direction: vec3f,
}
@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> SkyOutput {
    let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u)) * 2.0 - 1.0;
    let far = sky.inverseViewProjection * vec4f(corner, 1.0, 1.0);
    let near = sky.inverseViewProjection * vec4f(corner, -1.0, 1.0);
    var output: SkyOutput;
    output.direction = far.xyz / far.w - near.xyz / near.w;
    output.clip = vec4f(corner, 1.0, 1.0);
    return output;
}
@fragment
fn fragmentMain(input: SkyOutput) -> @location(0) vec4f {
    var color = textureSample(skyMap, skySampler, normalize(input.direction)).rgb * sky.output.x * sky.output.z;
    if (sky.output.w > 1.5) { color = clamp((color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); }
    else if (sky.output.w > 0.5) { color = color / (1.0 + color); }
    if (sky.output.y < 0.5) { color = clamp(color, vec3f(0.0), vec3f(1.0)); color = mix(color * 12.92, 1.055 * pow(color, vec3f(1.0 / 2.4)) - 0.055, step(vec3f(0.0031308), color)); }
    return vec4f(color, 1.0);
}
`;

/** Downsample one mip level into the next with a linear filter. */
export const MIPMAP_WGSL_3D = /* wgsl */ `
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var sourceSampler: sampler;
struct MipOutput {
    @builtin(position) clip: vec4f,
    @location(0) uv: vec2f,
}
@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> MipOutput {
    let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
    var output: MipOutput;
    output.uv = vec2f(corner.x, 1.0 - corner.y);
    output.clip = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
    return output;
}
@fragment
fn fragmentMain(input: MipOutput) -> @location(0) vec4f {
    return textureSample(source, sourceSampler, input.uv);
}
`;
/**
 * Copies the first sample of a multisampled depth image into a single-sampled depth attachment, which WebGPU cannot
 * resolve by itself, so passes that read scene depth see the multisampled picture's depth.
 */
export const DEPTH_RESOLVE_WGSL_3D = /* wgsl */ `
@group(0) @binding(0) var source: texture_depth_multisampled_2d;
@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
    let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
    return vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
}
@fragment
fn fragmentMain(@builtin(position) at: vec4f) -> @builtin(frag_depth) f32 {
    return textureLoad(source, vec2i(at.xy), 0);
}
`;

// The shader census and its lint read the generators through this module alone.
export { composeExtensions3D, reachesDepth3D } from './shaderExtensions3D.js';
export { SCREEN_VELOCITY_EXTENSION_3D, VELOCITY_EXTENSION_3D } from './sceneOutputs3D.js';
/** What the scene's capabilities add to the shaders: one line for each that SCENE_EXTENSIONS_3D holds. */
export const SCENE_SHADER_EXTENSIONS_3D: readonly ShaderExtension3D[] = [INDIRECT_LIGHT_EXTENSION_3D];
