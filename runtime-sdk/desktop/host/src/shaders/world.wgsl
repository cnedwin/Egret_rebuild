// SPDX-License-Identifier: Apache-2.0
// World3D for the desktop host: a WGSL port of the iOS host's World.metal.
// Lines between `//#if NAME` and `//#endif` belong to one pipeline family
// (WATER or THIN); the host keeps them only when it builds that family.
// wgpu shares Metal's conventions here: texture rows and framebuffer rows
// start at the top, clip depth runs from 0 to w, and dpdy grows downwards.

struct WorldParams {
    viewProjection: mat4x4<f32>,
    model: mat4x4<f32>,
    eye: vec4<f32>,
    toSun: vec4<f32>,
    sun: vec4<f32>,
    sky: vec4<f32>,
    ground: vec4<f32>,
    ambient: vec4<f32>,
    albedoRoughness: vec4<f32>,
    emissive: vec4<f32>,
    // xyz: combined intensity, maximum mip, exclude IBL specular.
    environment: vec4<f32>,
    uvRow0: vec4<f32>,
    uvRow1: vec4<f32>,
    billboardRight: vec4<f32>,
    billboardUp: vec4<f32>,
    billboardBack: vec4<f32>,
    billboardState: vec4<f32>,
    mirrorTone: vec4<f32>,
    normalScale: vec2<f32>,
    reflectionFactors: vec2<f32>,
    metallic: f32,
    // Negative means opaque.
    blendOpacity: f32,
    alphaCutoff: f32,
    occlusionStrength: f32,
    stride: u32,
    skinned: u32,
    tint: u32,
    metalMap: u32,
    normalMap: u32,
    instanced: u32,
    instanceColors: u32,
    materialModes: u32,
    fogEnabled: u32,
    shadowReceiver: u32,
    emissiveMap: u32,
    occlusionMap: u32,
    sceneLinear: u32,
    mirrorPass: u32,
    // First matrix of this draw's skin palette in the frame's palette buffer.
    paletteStart: u32,
    reserved: u32,
}

struct WorldLighting {
    fogColorDensity: vec4<f32>,
    fillDirection: vec4<f32>,
    fillColor: vec4<f32>,
    pointAt: array<vec4<f32>, 8>,
    pointColor: array<vec4<f32>, 8>,
    tiledGrid: vec4<u32>,
    // near, far, admitted mode, reserved.
    linearFog: vec4<f32>,
    pointCount: u32,
    reserved0: u32,
    reserved1: u32,
    reserved2: u32,
}

struct WorldShadowParams {
    matrices: array<mat4x4<f32>, 4>,
    factors: array<vec4<f32>, 4>,
    rects: array<vec4<f32>, 4>,
    splits: vec4<f32>,
    viewDepthPlane: vec4<f32>,
    selection: vec4<f32>,
    // kind 0 legacy / 1 cascade / 2 point, tile count, the current view's
    // direct point index, and how many times larger than asked the PC host
    // drew the maps.
    info: vec4<u32>,
}

//#if WATER
struct WorldWaterParams {
    view: mat4x4<f32>,
    inverseProjection: mat4x4<f32>,
    refraction: vec4<f32>,
    attenuation: vec4<f32>,
    uniforms: array<vec4<f32>, 4>,
}
//#endif

// Group 0: one per pass.
@group(0) @binding(0) var<uniform> lights: WorldLighting;
@group(0) @binding(1) var<uniform> shadow: WorldShadowParams;
@group(0) @binding(2) var<storage, read> tiles: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> bones: array<mat4x4<f32>>;
@group(0) @binding(4) var shadowDepth: texture_depth_2d;
@group(0) @binding(5) var shadowCompare: sampler_comparison;
@group(0) @binding(6) var mirrorTexture: texture_2d<f32>;
@group(0) @binding(7) var environmentMap: texture_cube<f32>;
@group(0) @binding(8) var environmentSampler: sampler;
@group(0) @binding(9) var linearClamp: sampler;
//#if WATER
@group(0) @binding(10) var opaqueColor: texture_2d<f32>;
@group(0) @binding(11) var opaqueDepth: texture_depth_2d;
//#endif
//#if THIN
@group(0) @binding(10) var thinColor: texture_2d<f32>;
//#endif

// Group 1: one record per draw, selected by dynamic offsets.
@group(1) @binding(0) var<uniform> p: WorldParams;
//#if WATER
@group(1) @binding(1) var<uniform> water: WorldWaterParams;
//#endif
//#if THIN
// x: transmission, yz: size of the scene copy in pixels.
@group(1) @binding(1) var<uniform> thinParams: vec4<f32>;
//#endif

// Group 2: one per draw, cached while its mesh, instances and pages last.
@group(2) @binding(0) var<storage, read> geometry: array<f32>;
@group(2) @binding(1) var<storage, read> matrices: array<mat4x4<f32>>;
@group(2) @binding(2) var<storage, read> colors: array<vec4<f32>>;
@group(2) @binding(3) var baseMap: texture_2d<f32>;
@group(2) @binding(4) var metalRough: texture_2d<f32>;
@group(2) @binding(5) var normalMap: texture_2d<f32>;
@group(2) @binding(6) var emissionTexture: texture_2d<f32>;
@group(2) @binding(7) var occlusionTexture: texture_2d<f32>;
@group(2) @binding(8) var baseSampler: sampler;
@group(2) @binding(9) var metalSampler: sampler;
@group(2) @binding(10) var normalSampler: sampler;
@group(2) @binding(11) var emissionSampler: sampler;
@group(2) @binding(12) var occlusionSampler: sampler;

//#if WATER
// First-party Water3D wave and refraction equations.
fn waterWaves(position: vec2<f32>, slope: ptr<function, vec2<f32>>) -> vec3<f32> {
    var turns = array<f32, 4>(0.0, 0.63, -0.94, 1.71);
    var lengths = array<f32, 4>(1.0, 0.62, 0.37, 0.23);
    var heights = array<f32, 4>(1.0, 0.55, 0.3, 0.16);
    let a = water.uniforms[0];
    let b = water.uniforms[1];
    var moved = vec3<f32>(0.0);
    *slope = vec2<f32>(0.0);
    let heading = atan2(b.y, b.x);
    for (var i = 0; i < 4; i++) {
        let angle = heading + turns[i];
        let waveLength = a.z * lengths[i];
        let k = 6.2831853 / waveLength;
        let height = a.y * heights[i];
        let d = vec2<f32>(cos(angle), sin(angle));
        let phase = k * dot(d, position) - sqrt(9.81 * k) * a.w * a.x;
        moved.y += height * sin(phase);
        let shift = d * (b.z * height * cos(phase));
        moved.x -= shift.x;
        moved.z -= shift.y;
        *slope += d * (height * k * cos(phase));
    }
    return moved;
}

fn waterNormal(position: vec3<f32>, eye: vec3<f32>) -> vec3<f32> {
    var slope = vec2<f32>(0.0);
    _ = waterWaves(position.xz, &slope);
    let a = water.uniforms[0];
    let b = water.uniforms[1];
    let c = water.uniforms[2];
    let fade = b.w / (1.0 + distance(eye, position) * c.y);
    for (var i = 0; i < 5; i++) {
        let angle = 1.3 + f32(i) * 2.399963;
        let k = 6.2831853 / (c.x * (1.0 + f32(i) * 0.37));
        let d = vec2<f32>(cos(angle), sin(angle));
        slope += d * (fade * cos(k * dot(d, position.xz) - sqrt(9.81 * k) * a.w * a.x + f32(i) * 1.7));
    }
    return normalize(vec3<f32>(-slope.x, 1.0, -slope.y));
}

fn waterFoam(color: vec3<f32>, position: vec3<f32>, eye: vec3<f32>, sceneDistance: f32,
             surfaceDistance: f32) -> vec4<f32> {
    let gap = sceneDistance - surfaceDistance;
    if (gap > 1.0e8 || gap < 0.0) {
        return vec4<f32>(color, 1.0);
    }
    let a = water.uniforms[0];
    let look = water.uniforms[3];
    let clock = a.x * a.w;
    let edge = 1.0 - smoothstep(0.0, max(look.x, 0.0001), gap);
    let broken = 0.5 + 0.5 * sin(dot(position.xz, vec2<f32>(1.7, 2.3)) * 2.0 + clock * 1.5) *
        sin(dot(position.xz, vec2<f32>(-2.1, 1.3)) * 1.6 - clock);
    let foam = smoothstep(0.35, 0.8, edge * (0.6 + 0.8 * broken)) * look.y;
    let ray = normalize(position - eye);
    let facing = max(dot(ray, -vec3<f32>(water.view[0].z, water.view[1].z, water.view[2].z)), 0.05);
    let bottom = position + ray * (gap / facing);
    let web = sin(bottom.x * 2.1 + sin(bottom.z * 1.7 + clock)) +
        sin(bottom.z * 2.3 + sin(bottom.x * 1.9 - clock * 1.3));
    let light = pow(max(1.0 - abs(web) * 0.5, 0.0), 6.0) * look.z * exp(-gap / max(look.w, 0.0001));
    return vec4<f32>(mix(color + vec3<f32>(0.85, 1.0, 0.9) * light, vec3<f32>(0.92), foam), 1.0 - foam);
}
//#endif

struct WorldVaryings {
    @builtin(position) clip: vec4<f32>,
    @location(0) location: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) tint: vec4<f32>,
}

@vertex
fn worldVertex(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> WorldVaryings {
    let v = index * p.stride;
    var transform = p.model;
    if (p.skinned != 0u) {
        // The wire packs four unsigned byte indices directly before four float weights.
        let packed = bitcast<u32>(geometry[v + 8u]);
        let j = vec4<u32>(packed & 255u, (packed >> 8u) & 255u, (packed >> 16u) & 255u, packed >> 24u)
            + vec4<u32>(p.paletteStart);
        let skin = bones[j.x] * geometry[v + 9u] + bones[j.y] * geometry[v + 10u]
            + bones[j.z] * geometry[v + 11u] + bones[j.w] * geometry[v + 12u];
        transform = skin * p.model;
    }
    if (p.instanced != 0u) {
        transform = p.model * matrices[instance];
    }
    var world = transform * vec4<f32>(geometry[v], geometry[v + 1u], geometry[v + 2u], 1.0);
//#if WATER
    var slope = vec2<f32>(0.0);
    world = vec4<f32>(world.xyz + waterWaves(world.xz, &slope), world.w);
//#endif
    let a = transform[0].xyz;
    let b = transform[1].xyz;
    let c = transform[2].xyz;
    let inputNormal = vec3<f32>(geometry[v + 3u], geometry[v + 4u], geometry[v + 5u]);
    // Skinning uses the blended basis, rigid meshes the inverse transpose.
    var normal = a * inputNormal.x + b * inputNormal.y + c * inputNormal.z;
    if (p.skinned == 0u) {
        let cofactor = cross(b, c);
        let determinant = dot(a, cofactor);
        if (determinant == 0.0) {
            normal = vec3<f32>(0.0);
        } else {
            normal = (cofactor * inputNormal.x + cross(c, a) * inputNormal.y + cross(a, b) * inputNormal.z) / determinant;
        }
    }
    // BIL1 faces the camera of the current color pass.
    if (p.billboardState.x > 0.5) {
        let center = transform[3];
        var scale = vec2<f32>(length(transform[0].xyz), length(transform[1].xyz));
        if (p.billboardState.z < 0.5) {
            scale = scale * -dot(p.billboardBack.xyz, center.xyz - p.eye.xyz * center.w);
        }
        let corner = vec2<f32>(geometry[v], geometry[v + 1u]) * scale;
        let cs = cos(p.billboardState.y);
        let sn = sin(p.billboardState.y);
        let rotated = vec2<f32>(cs * corner.x - sn * corner.y, sn * corner.x + cs * corner.y);
        world = vec4<f32>(center.xyz + p.billboardRight.xyz * rotated.x + p.billboardUp.xyz * rotated.y, center.w);
        normal = p.billboardBack.xyz;
    }
    var clip = p.viewProjection * world;
    // The shared camera projects to GL's [-w, w]; wgpu clips depth at [0, w].
    clip.z = (clip.z + clip.w) * 0.5;
    var tint = vec4<f32>(1.0);
    if (p.tint != 0u) {
        tint = vec4<f32>(geometry[v + 13u], geometry[v + 14u], geometry[v + 15u], geometry[v + 16u]);
    }
    if (p.instanceColors != 0u) {
        tint = tint * colors[instance];
    }
    var uv = vec2<f32>(0.0);
    if (p.stride >= 8u) {
        uv = vec2<f32>(geometry[v + 6u], geometry[v + 7u]);
    }
    if (p.uvRow0.w > 0.5) {
        let logical = vec3<f32>(uv, 1.0);
        uv = vec2<f32>(dot(p.uvRow0.xyz, logical), dot(p.uvRow1.xyz, logical));
    }
    var out: WorldVaryings;
    out.clip = clip;
    out.location = world.xyz;
    out.normal = normal;
    out.uv = uv;
    out.tint = tint;
    return out;
}

// A depth-only pass uses the colour pass's cutout test.
@fragment
fn worldShadowFragment(in: WorldVaryings) {
    let coverage = textureSample(baseMap, baseSampler, in.uv).a * in.tint.a;
    if ((p.materialModes & 1u) != 0u && coverage < p.alphaCutoff) {
        discard;
    }
}

fn shadowFactor(slot: u32, position: vec3<f32>, n: vec3<f32>) -> f32 {
    let factors = shadow.factors[slot];
    let rect = shadow.rects[slot];
    let clip = shadow.matrices[slot] * vec4<f32>(position + n * factors.y, 1.0);
    if (clip.w <= 0.0) {
        return 1.0;
    }
    let at = clip.xyz / clip.w * 0.5 + 0.5;
    if (any(at < vec3<f32>(0.0)) || any(at > vec3<f32>(1.0))) {
        return 1.0;
    }
    // Texture rows start at the top, while the light projection is GL's.
    // Clamp all 3x3 comparison taps inside this tile, not the whole atlas.
    let uv = rect.xy + vec2<f32>(at.x, 1.0 - at.y) * rect.zw;
    let radius = factors.z;
    var margin = radius;
    if (shadow.info.x != 0u) {
        margin = max(radius, 0.5 / f32(textureDimensions(shadowDepth).x));
    }
    let lower = rect.xy + vec2<f32>(margin);
    let upper = rect.xy + rect.zw - vec2<f32>(margin);
    // A map drawn larger than asked keeps the same reach with more taps;
    // at the asked size this is the 3x3 filter of the other hosts.
    let reach = i32(max(shadow.info.w, 1u));
    let step = radius / f32(reach);
    var lit = 0.0;
    for (var y = -reach; y <= reach; y++) {
        for (var x = -reach; x <= reach; x++) {
            let tap = clamp(uv + vec2<f32>(f32(x), f32(y)) * step, lower, upper);
            lit += textureSampleCompareLevel(shadowDepth, shadowCompare, tap, at.z - factors.x);
        }
    }
    let side = f32(2 * reach + 1);
    return lit / (side * side);
}

fn directionalVisibility(position: vec3<f32>, n: vec3<f32>) -> f32 {
    // A point atlas never attenuates the sun.
    if (shadow.info.x == 2u) {
        return 1.0;
    }
    if (shadow.info.x == 0u) {
        return shadowFactor(0u, position, n);
    }
    let viewDepth = dot(shadow.viewDepthPlane.xyz, position) + shadow.viewDepthPlane.w;
    let count = shadow.info.y;
    var cascade = 0u;
    for (var i = 0u; i + 1u < count; i++) {
        if (viewDepth > shadow.splits[i]) {
            cascade = i + 1u;
        }
    }
    let edge = shadow.splits[cascade];
    if (viewDepth >= edge) {
        return 1.0;
    }
    var visible = shadowFactor(cascade, position, n);
    // Overlap into the following split, fading to unshadowed beyond the last.
    let blend = smoothstep(edge * (1.0 - shadow.selection.x), edge, viewDepth);
    if (blend > 0.0) {
        var next = 1.0;
        if (cascade + 1u < count) {
            next = shadowFactor(cascade + 1u, position, n);
        }
        visible = mix(visible, next, blend);
    }
    return visible;
}

fn pointVisibility(fromLight: vec3<f32>, position: vec3<f32>, n: vec3<f32>) -> f32 {
    let k = 0.5773502691896258;
    let d0 = dot(fromLight, vec3<f32>(k, k, k));
    let d1 = dot(fromLight, vec3<f32>(-k, -k, k));
    let d2 = dot(fromLight, vec3<f32>(-k, k, -k));
    let d3 = dot(fromLight, vec3<f32>(k, -k, -k));
    var face = 0u;
    var best = d0;
    // Strict comparison keeps the web's tetrahedron face on ties.
    if (d1 > best) {
        best = d1;
        face = 1u;
    }
    if (d2 > best) {
        best = d2;
        face = 2u;
    }
    if (d3 > best) {
        face = 3u;
    }
    return shadowFactor(face, position, n);
}

// Standard GGX/Schlick direct light, as in the GLES3 and Metal hosts.
fn directLight(base: vec3<f32>, diffuse: vec3<f32>, roughness: f32, metallic: f32, n: vec3<f32>,
               view: vec3<f32>, towards: vec3<f32>, radiance: vec3<f32>) -> vec3<f32> {
    let nl = max(dot(n, towards), 0.0);
    if (nl <= 0.0) {
        return vec3<f32>(0.0);
    }
    let halfVector = normalize(towards + view);
    let nv = max(dot(n, view), 0.0001);
    let nh = max(dot(n, halfVector), 0.0);
    let vh = clamp(dot(view, halfVector), 0.0, 1.0);
    let a = roughness * roughness;
    let a2 = a * a;
    let denom = nh * nh * (a2 - 1.0) + 1.0;
    let specular = a2 / (denom * denom);
    let visibility = 0.5 / max(nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2), 0.0001);
    let f0 = mix(vec3<f32>(0.04), base, metallic);
    let fresnel = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
    return (diffuse * (1.0 - fresnel) + specular * visibility * fresnel) * radiance * nl;
}

@fragment
fn worldFragment(in: WorldVaryings, @builtin(front_facing) front: bool) -> @location(0) vec4<f32> {
    // Every implicit-derivative sample and derivative is taken before any
    // branch, so all of them stay in uniform control flow.
    let texel = textureSample(baseMap, baseSampler, in.uv);
    let metalTexel = textureSample(metalRough, metalSampler, in.uv).gb;
    let normalTexel = textureSample(normalMap, normalSampler, in.uv).xyz * 2.0 - 1.0;
    let emissionTexel = textureSample(emissionTexture, emissionSampler, in.uv).rgb;
    let occlusionTexel = textureSample(occlusionTexture, occlusionSampler, in.uv).r;
    let uvX = dpdx(in.uv);
    let uvY = dpdy(in.uv);
    let locationX = dpdx(in.location);
    let locationY = dpdy(in.location);
    var base = p.albedoRoughness.rgb * texel.rgb * in.tint.rgb;
    let alpha = texel.a * in.tint.a;
    if ((p.materialModes & 1u) != 0u && alpha < p.alphaCutoff) {
        discard;
    }
    var result = base;
    var reflected = vec3<f32>(0.0);
    var reflectionVisibility = 1.0;
//#if WATER
    var waterThrough = 0.0;
    var sceneDistance = 1.0e9;
    var surfaceDistance = 0.0;
    var passed = vec3<f32>(0.0);
    var waterTint = vec3<f32>(0.0);
//#endif
//#if THIN
    var thinThrough = 0.0;
    var thinPassed = vec3<f32>(0.0);
    var thinTint = vec3<f32>(0.0);
//#endif
    // Unlit keeps the material colour, texture, vertex and instance colour,
    // emission and tone mapping, but ignores the lights.
    if ((p.materialModes & 2u) == 0u) {
        var n = normalize(in.normal) * select(-1.0, 1.0, front);
        var factors = vec2<f32>(p.albedoRoughness.w, p.metallic);
        if (p.metalMap != 0u) {
            factors = factors * metalTexel;
        }
        if (p.normalMap != 0u) {
            // GLES differentiates upwards in window coordinates; these rows grow downwards.
            let a = uvX;
            let b = -uvY;
            let x = cross(-locationY, n);
            let y = cross(n, locationX);
            let tangent = x * a.x + y * b.x;
            let bitangent = x * a.y + y * b.y;
            let magnitude = max(dot(tangent, tangent), dot(bitangent, bitangent));
            if (magnitude > 0.0) {
                // The frame lies the same way from either side, where a bump seen from behind is a dent.
                let xy = normalTexel.xy * p.normalScale * inverseSqrt(magnitude) * select(-1.0, 1.0, front);
                n = normalize(tangent * xy.x + bitangent * xy.y + n * normalTexel.z);
            }
        }
        let metallic = factors.y;
        let view = normalize(p.eye.xyz - in.location);
        let roughness = clamp(factors.x, 0.045, 1.0);
//#if WATER
        n = waterNormal(in.location, p.eye.xyz);
        // The snapshot is stored top-down, but the camera matrix and the
        // refraction offsets are GL's bottom-up NDC.
        let copySize = vec2<f32>(textureDimensions(opaqueColor));
        let pixelTop = in.clip.xy / copySize;
        let pixelUV = vec2<f32>(pixelTop.x, 1.0 - pixelTop.y);
        let depthLimit = vec2<i32>(textureDimensions(opaqueDepth)) - vec2<i32>(1);
        let depthTexel = clamp(vec2<i32>(floor(in.clip.xy)), vec2<i32>(0), depthLimit);
        let ndcDepth = textureLoad(opaqueDepth, depthTexel, 0) * 2.0 - 1.0;
        let viewPoint = water.inverseProjection * vec4<f32>(pixelUV * 2.0 - 1.0, ndcDepth, 1.0);
        if (abs(viewPoint.w) > 1.0e-20) {
            sceneDistance = -viewPoint.z / viewPoint.w;
        }
        surfaceDistance = -(water.view * vec4<f32>(in.location, 1.0)).z;
        waterThrough = water.refraction.x * (1.0 - metallic) *
            (1.0 - (0.04 + 0.96 * pow(1.0 - clamp(dot(n, view), 0.0, 1.0), 5.0)));
        let bent = refract(-view, n, 1.0 / max(water.refraction.y, 1.0));
        let here = p.viewProjection * vec4<f32>(in.location, 1.0);
        let there = p.viewProjection * vec4<f32>(in.location + bent * water.refraction.z, 1.0);
        let at = pixelUV + (there.xy / max(there.w, 0.0001) - here.xy / here.w) * 0.5;
        let spread = roughness * roughness * 0.25 / max(here.w, 1.0);
        for (var i = 0; i < 12; i++) {
            let turn = f32(i) * 2.399963;
            let reach = sqrt((f32(i) + 0.5) / 12.0) * spread;
            let uv = clamp(at + vec2<f32>(cos(turn), sin(turn)) * reach, vec2<f32>(0.0), vec2<f32>(1.0));
            passed += textureSampleLevel(opaqueColor, linearClamp, vec2<f32>(uv.x, 1.0 - uv.y), 0.0).rgb;
        }
        passed /= 12.0;
        waterTint = base * pow(max(water.attenuation.xyz, vec3<f32>(0.0001)),
            vec3<f32>(max(sceneDistance - surfaceDistance, 0.0) / water.refraction.w));
        base *= 1.0 - waterThrough;
//#endif
//#if THIN
        // Zero-thickness Standard transmission. The spiral's vertical
        // coordinate is inverted once into top-down storage.
        thinThrough = thinParams.x * (1.0 - metallic) *
            (1.0 - (0.04 + 0.96 * pow(1.0 - clamp(dot(n, view), 0.0, 1.0), 5.0)));
        let thinUV = in.clip.xy / thinParams.yz;
        let thinHere = p.viewProjection * vec4<f32>(in.location, 1.0);
        let thinSpread = roughness * roughness * 0.25 / max(thinHere.w, 1.0);
        for (var i = 0; i < 12; i++) {
            let turn = f32(i) * 2.399963;
            let reach = sqrt((f32(i) + 0.5) / 12.0) * thinSpread;
            let uv = clamp(thinUV + vec2<f32>(cos(turn), -sin(turn)) * reach, vec2<f32>(0.0), vec2<f32>(1.0));
            thinPassed += textureSampleLevel(thinColor, linearClamp, uv, 0.0).rgb;
        }
        thinPassed /= 12.0;
        thinTint = base;
        base *= 1.0 - thinThrough;
//#endif
        let diffuse = base * (1.0 - metallic);
        var occlusion = 1.0;
        if (p.occlusionMap != 0u) {
            occlusion = mix(1.0, occlusionTexel, p.occlusionStrength);
        }
        // Occlusion attenuates indirect light only, not the sun, fill or points.
        var irradiance = p.ambient.xyz + mix(p.ground.xyz, p.sky.xyz, n.y * 0.5 + 0.5);
        if (p.environment.x > 0.0) {
            irradiance += textureSampleLevel(environmentMap, environmentSampler, n, p.environment.y).rgb * p.environment.x;
        }
        result = diffuse * irradiance * occlusion;
        // The web's PBR indirect lobe: roughness selects the prefiltered cube
        // level and an analytical split-sum scales F0. Declared planar
        // reflection takes the place of specular IBL.
        if (p.environment.x > 0.0 && p.environment.z == 0.0) {
            let reflectedDirection = reflect(-view, n);
            let nv = max(dot(n, view), 0.0);
            let prefiltered = textureSampleLevel(environmentMap, environmentSampler, reflectedDirection,
                roughness * p.environment.y).rgb * p.environment.x;
            let r = roughness * vec4<f32>(-1.0, -0.0275, -0.572, 0.022) + vec4<f32>(1.0, 0.0425, 1.04, -0.04);
            let a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
            let scaleBias = vec2<f32>(-1.04, 1.04) * a004 + r.zw;
            let f0 = mix(vec3<f32>(0.04), base, metallic);
            result += prefiltered * (f0 * scaleBias.x + scaleBias.y) * occlusion;
        }
        var sunVisible = 1.0;
        if (p.shadowReceiver != 0u) {
            sunVisible = directionalVisibility(in.location, n);
        }
        result += directLight(base, diffuse, roughness, metallic, n, view, p.toSun.xyz, p.sun.xyz) * sunVisible;
        result += directLight(base, diffuse, roughness, metallic, n, view, lights.fillDirection.xyz, lights.fillColor.xyz);
        for (var i = 0u; i < lights.pointCount; i++) {
            let delta = lights.pointAt[i].xyz - in.location;
            let distance = length(delta);
            let range = lights.pointAt[i].w;
            var weight = 1.0;
            if (range > 0.0) {
                weight = clamp(1.0 - pow(distance / range, 4.0), 0.0, 1.0);
            }
            var visible = 1.0;
            if (p.shadowReceiver != 0u && shadow.info.x == 2u && i == shadow.info.z) {
                visible = pointVisibility(-delta, in.location, n);
            }
            result += directLight(base, diffuse, roughness, metallic, n, view, delta / max(distance, 0.0001),
                lights.pointColor[i].xyz * (weight * weight / max(distance * distance, 0.0001))) * visible;
        }
        if (lights.tiledGrid.w != 0u) {
            let tile = min(vec2<u32>(in.clip.xy / f32(lights.tiledGrid.z)), lights.tiledGrid.xy - vec2<u32>(1u));
            let head = vec2<u32>(tiles[512u + tile.y * lights.tiledGrid.x + tile.x].xy);
            for (var k = 0u; k < 32u && k < head.y; k++) {
                let slot = head.x + k;
                let index = u32(tiles[4608u + slot / 4u][slot % 4u]);
                let point = tiles[index * 2u];
                let delta = point.xyz - in.location;
                let d = length(delta);
                if (d >= point.w) {
                    continue;
                }
                let weight = clamp(1.0 - pow(d / point.w, 4.0), 0.0, 1.0);
                result += directLight(base, diffuse, roughness, metallic, n, view, delta / max(d, 0.0001),
                    tiles[index * 2u + 1u].rgb * (weight * weight / max(d * d, 0.0001)));
            }
        }
        if (p.reflectionFactors.x > 0.0) {
            // The mirror camera flips screen X; texture rows start at the
            // top, so Y is inverted relative to the GLES coordinate.
            let mirrorClip = p.viewProjection * vec4<f32>(in.location, 1.0);
            var at = mirrorClip.xy / max(mirrorClip.w, 0.0001) * 0.5 + 0.5;
            at = vec2<f32>(1.0 - at.x, 1.0 - at.y) + vec2<f32>(n.x, -n.z) * p.reflectionFactors.y;
            let f0 = mix(vec3<f32>(0.04), base, metallic);
            let fresnel = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(n, view), 0.0, 1.0), 5.0);
            reflected = textureSampleLevel(mirrorTexture, linearClamp, clamp(at, vec2<f32>(0.002), vec2<f32>(0.998)),
                0.0).rgb * fresnel * p.reflectionFactors.x;
        }
    }
    // The emissive page is sampled through its sRGB view; occlusion is linear.
    var emission = p.emissive.rgb;
    if (p.emissiveMap != 0u) {
        emission *= emissionTexel;
    }
    result += emission;
//#if WATER
    let foam = waterFoam(result, in.location, p.eye.xyz, sceneDistance, surfaceDistance);
    result = foam.rgb;
    waterThrough *= saturate(foam.a);
//#endif
    if (p.fogEnabled != 0u && (lights.linearFog.z > 0.0 || lights.fogColorDensity.w > 0.0)) {
        let delta = p.eye.xyz - in.location;
        let density = lights.fogColorDensity.w;
        if (lights.linearFog.z > 0.0) {
            reflectionVisibility = 1.0 - smoothstep(lights.linearFog.x, lights.linearFog.y, length(delta));
        } else {
            reflectionVisibility = exp(-density * density * dot(delta, delta));
        }
        result = mix(lights.fogColorDensity.xyz, result, reflectionVisibility);
    }
    var mapped = result;
    if (p.sceneLinear == 0u && (p.mirrorPass == 0u || p.mirrorTone.x > 0.5)) {
        var exposed = result;
        if (p.mirrorPass != 0u) {
            exposed = result * p.mirrorTone.y;
        }
        if (p.mirrorPass != 0u && p.mirrorTone.x > 1.5) {
            mapped = exposed / (1.0 + exposed);
        } else {
            mapped = (exposed * (2.51 * exposed + 0.03)) / (exposed * (2.43 * exposed + 0.59) + 0.14);
        }
    }
//#if WATER
    mapped += passed * waterTint * waterThrough * reflectionVisibility;
//#endif
//#if THIN
    mapped += thinPassed * thinTint * thinThrough * reflectionVisibility;
//#endif
    let limit = select(1.0, 65504.0, p.sceneLinear != 0u);
    let coverage = select(alpha * p.blendOpacity, 1.0, p.blendOpacity < 0.0);
    return vec4<f32>(clamp(mapped + reflected * reflectionVisibility, vec3<f32>(0.0), vec3<f32>(limit)), coverage);
}
