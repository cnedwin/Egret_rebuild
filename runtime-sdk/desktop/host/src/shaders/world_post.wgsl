// SPDX-License-Identifier: Apache-2.0
// World3D sky and PST1 post for the desktop host: a WGSL port of the iOS
// host's World.metal. Every entry point has its own bind group layout; the
// bindings are numbered apart so that one module holds them all.

// SKY1 uses the engine sky shader's inverse GL view projection. The far clip
// depth is 1, and the background shares the IBL cube.
struct WorldSkyParams {
    inverseViewProjection: mat4x4<f32>,
    // x: intensity, y: tone (2 ACES, 1 Reinhard, 0 none), z: exposure.
    output: vec4<f32>,
}

@group(0) @binding(0) var<uniform> sky: WorldSkyParams;
@group(0) @binding(1) var skyCube: texture_cube<f32>;
@group(0) @binding(2) var skySampler: sampler;

struct SkyVaryings {
    @builtin(position) position: vec4<f32>,
    @location(0) direction: vec3<f32>,
}

@vertex
fn worldSkyVertex(@builtin(vertex_index) vertexID: u32) -> SkyVaryings {
    let corner = vec2<f32>(f32((vertexID << 1u) & 2u), f32(vertexID & 2u)) * 2.0 - 1.0;
    let farPoint = sky.inverseViewProjection * vec4<f32>(corner, 1.0, 1.0);
    let nearPoint = sky.inverseViewProjection * vec4<f32>(corner, -1.0, 1.0);
    var out: SkyVaryings;
    out.position = vec4<f32>(corner, 1.0, 1.0);
    out.direction = farPoint.xyz / farPoint.w - nearPoint.xyz / nearPoint.w;
    return out;
}

@fragment
fn worldSkyFragment(in: SkyVaryings) -> @location(0) vec4<f32> {
    var color = textureSample(skyCube, skySampler, normalize(in.direction)).rgb * sky.output.x * sky.output.z;
    if (sky.output.y > 1.5) {
        color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
    } else if (sky.output.y > 0.5) {
        color = color / (1.0 + color);
    }
    // The target encodes sRGB once; an HDR target keeps linear values.
    return vec4<f32>(clamp(color, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}

struct PostDownParams {
    bloom: vec4<f32>,
    extract: u32,
    reserved0: u32,
    reserved1: u32,
    reserved2: u32,
}

struct PostAoParams {
    inverseProjection: mat4x4<f32>,
    ao: vec4<f32>,
    texel: vec2<f32>,
    reserved: vec2<f32>,
}

struct PostParams {
    grading: vec4<f32>,
    finish: vec2<f32>,
    levels: u32,
    encodeDisplay: u32,
    texel: vec2<f32>,
    aoEnabled: u32,
    reserved: u32,
}

@group(0) @binding(3) var postSource: texture_2d<f32>;
@group(0) @binding(4) var postLinear: sampler;
@group(0) @binding(5) var<uniform> down: PostDownParams;
@group(0) @binding(6) var postBloom: texture_2d<f32>;
@group(0) @binding(7) var postAo: texture_2d<f32>;
@group(0) @binding(8) var<uniform> compose: PostParams;
@group(0) @binding(9) var aoDepth: texture_depth_2d;
@group(0) @binding(10) var<uniform> aoParams: PostAoParams;

struct PostVaryings {
    @builtin(position) position: vec4<f32>,
    @location(0) at: vec2<f32>,
}

@vertex
fn worldPostVertex(@builtin(vertex_index) vertexID: u32) -> PostVaryings {
    var corner = vec2<f32>(-1.0, -1.0);
    if (vertexID == 1u) {
        corner = vec2<f32>(3.0, -1.0);
    } else if (vertexID == 2u) {
        corner = vec2<f32>(-1.0, 3.0);
    }
    var out: PostVaryings;
    out.position = vec4<f32>(corner, 0.0, 1.0);
    // Texture rows begin at the top; convert clip space once here.
    out.at = vec2<f32>(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5);
    return out;
}

// Depth values are stored in [0, 1], while the camera projection uses
// [-1, 1]. Rows run downwards, so the vertical coordinate is inverted.
fn worldRawDepth(uv: vec2<f32>) -> f32 {
    let size = vec2<f32>(textureDimensions(aoDepth));
    let pixel = clamp(floor(uv * size), vec2<f32>(0.0), size - 1.0);
    return textureLoad(aoDepth, vec2<i32>(pixel), 0);
}

fn worldUnproject(uv: vec2<f32>, d: f32) -> vec3<f32> {
    let v = aoParams.inverseProjection * vec4<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d * 2.0 - 1.0, 1.0);
    return v.xyz / v.w;
}

@fragment
fn worldPostAo(in: PostVaryings) -> @location(0) vec4<f32> {
    let at = in.at;
    let d = worldRawDepth(at);
    let point = worldUnproject(at, d);
    let n = normalize(cross(dpdx(point), -dpdy(point)));
    let noise = fract(52.9829189 * fract(dot(in.position.xy, vec2<f32>(0.06711056, 0.00583715)))) * 6.2831853;
    let t = aoParams.texel;
    let stepUV = vec2<f32>(length(worldUnproject(at + vec2<f32>(t.x, 0.0), d) - point),
        length(worldUnproject(at + vec2<f32>(0.0, t.y), d) - point));
    let radiusUv = aoParams.ao.x * t / max(stepUV, vec2<f32>(0.000001));
    var occlusion = 0.0;
    let reach = aoParams.ao.x * aoParams.ao.x;
    for (var i = 0; i < 12; i++) {
        let angle = noise + f32(i) * 2.399963;
        let uv = at + vec2<f32>(cos(angle), -sin(angle)) * ((f32(i) + 0.5) / 12.0) * radiusUv;
        let v = worldUnproject(uv, worldRawDepth(uv)) - point;
        let d2 = dot(v, v);
        occlusion += max(dot(n, v) * inverseSqrt(d2 + 0.000001) - aoParams.ao.z, 0.0) / (1.0 + d2 / reach)
            * step(d2, reach * 4.0);
    }
    var open = clamp(1.0 - aoParams.ao.y * occlusion / 12.0 * 2.5, 0.0, 1.0);
    if (d >= 0.99999) {
        open = 1.0;
    }
    return vec4<f32>(vec3<f32>(open), 1.0);
}

// The five-tap filter and relative soft knee of the engine's World3D post.
@fragment
fn worldPostDown(in: PostVaryings) -> @location(0) vec4<f32> {
    let stepUV = 1.0 / vec2<f32>(textureDimensions(postSource));
    let at = in.at;
    var c = textureSample(postSource, postLinear, at).rgb * 4.0;
    c += textureSample(postSource, postLinear, at + stepUV).rgb + textureSample(postSource, postLinear, at - stepUV).rgb;
    c += textureSample(postSource, postLinear, at + vec2<f32>(stepUV.x, -stepUV.y)).rgb +
        textureSample(postSource, postLinear, at + vec2<f32>(-stepUV.x, stepUV.y)).rgb;
    c *= 0.125;
    if (down.extract != 0u) {
        c = min(c, vec3<f32>(64.0));
        let brightness = max(c.r, max(c.g, c.b));
        let knee = down.bloom.x * down.bloom.y;
        var soft = clamp(brightness - down.bloom.x + knee, 0.0, 2.0 * knee);
        soft = soft * soft / (4.0 * knee + 0.0001);
        c *= max(soft, brightness - down.bloom.x) / max(brightness, 0.0001);
    }
    return vec4<f32>(c, 1.0);
}

// Each blurred level is added into the next larger one with ONE/ONE.
@fragment
fn worldPostUp(in: PostVaryings) -> @location(0) vec4<f32> {
    let h = 1.0 / vec2<f32>(textureDimensions(postSource));
    let at = in.at;
    var c = textureSample(postSource, postLinear, at + vec2<f32>(-2.0 * h.x, 0.0)).rgb +
        textureSample(postSource, postLinear, at + vec2<f32>(2.0 * h.x, 0.0)).rgb +
        textureSample(postSource, postLinear, at + vec2<f32>(0.0, 2.0 * h.y)).rgb +
        textureSample(postSource, postLinear, at + vec2<f32>(0.0, -2.0 * h.y)).rgb;
    c += 2.0 * (textureSample(postSource, postLinear, at + vec2<f32>(-h.x, h.y)).rgb +
        textureSample(postSource, postLinear, at + h).rgb +
        textureSample(postSource, postLinear, at + vec2<f32>(h.x, -h.y)).rgb +
        textureSample(postSource, postLinear, at - h).rgb);
    return vec4<f32>(c / 12.0, 1.0);
}

fn postLuminance(c: vec3<f32>) -> f32 {
    return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

fn postAces(c: vec3<f32>) -> vec3<f32> {
    return clamp(c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn postEncode(c: vec3<f32>) -> vec3<f32> {
    return mix(c * 12.92, 1.055 * pow(c, vec3<f32>(1.0 / 2.4)) - 0.055, step(vec3<f32>(0.0031308), c));
}

fn postDecode(c: vec3<f32>) -> vec3<f32> {
    return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3<f32>(2.4)), step(vec3<f32>(0.04045), c));
}

@fragment
fn worldPostCompose(in: PostVaryings) -> @location(0) vec4<f32> {
    let at = in.at;
    let scene = textureSample(postSource, postLinear, at);
    let t = compose.texel * 1.5;
    let aoCentre = textureSample(postAo, postLinear, at).r;
    let aoA = textureSample(postAo, postLinear, at + t).r;
    let aoB = textureSample(postAo, postLinear, at - t).r;
    let aoC = textureSample(postAo, postLinear, at + vec2<f32>(t.x, -t.y)).r;
    let aoD = textureSample(postAo, postLinear, at + vec2<f32>(-t.x, t.y)).r;
    let glow = textureSample(postBloom, postLinear, at).rgb;
    var c = scene.rgb;
    if (compose.aoEnabled != 0u) {
        c *= 0.2 * (aoCentre + aoA + aoB + aoC + aoD);
    }
    if (compose.levels > 0u) {
        c += glow * (compose.finish.y / f32(compose.levels));
    }
    c = postAces(c * compose.grading.x * compose.grading.z);
    c = mix(vec3<f32>(postLuminance(c)), c, compose.finish.x);
    c = (c - 0.18) * compose.grading.w + 0.18;
    c *= 1.0 - compose.grading.y * smoothstep(0.3, 0.75, length(at - 0.5));
    c = clamp(c, vec3<f32>(0.0), vec3<f32>(1.0));
    // FXAA needs an explicitly display-encoded 8-bit intermediate. Without
    // it, the final target encodes the linear result itself.
    if (compose.encodeDisplay != 0u) {
        c = postEncode(c);
    }
    return vec4<f32>(c, scene.a);
}

fn fxaaLuminance(c: vec3<f32>) -> f32 {
    return dot(c, vec3<f32>(0.299, 0.587, 0.114));
}

@fragment
fn worldPostFxaa(in: PostVaryings) -> @location(0) vec4<f32> {
    let at = in.at;
    let t = 1.0 / vec2<f32>(textureDimensions(postSource));
    let middle = textureSampleLevel(postSource, postLinear, at, 0.0);
    let nw = fxaaLuminance(textureSampleLevel(postSource, postLinear, at + vec2<f32>(-t.x, -t.y), 0.0).rgb);
    let ne = fxaaLuminance(textureSampleLevel(postSource, postLinear, at + vec2<f32>(t.x, -t.y), 0.0).rgb);
    let sw = fxaaLuminance(textureSampleLevel(postSource, postLinear, at + vec2<f32>(-t.x, t.y), 0.0).rgb);
    let se = fxaaLuminance(textureSampleLevel(postSource, postLinear, at + t, 0.0).rgb);
    let m = fxaaLuminance(middle.rgb);
    let low = min(m, min(min(nw, ne), min(sw, se)));
    let high = max(m, max(max(nw, ne), max(sw, se)));
    var result = middle.rgb;
    if (high - low > max(0.0312, high * 0.125)) {
        var dir = vec2<f32>(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
        let reduce = max((nw + ne + sw + se) * 0.03125, 0.0078125);
        dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), vec2<f32>(-8.0), vec2<f32>(8.0)) * t;
        let a = 0.5 * (textureSampleLevel(postSource, postLinear, at + dir * (1.0 / 3.0 - 0.5), 0.0).rgb +
            textureSampleLevel(postSource, postLinear, at + dir * (2.0 / 3.0 - 0.5), 0.0).rgb);
        let b = a * 0.5 + 0.25 * (textureSampleLevel(postSource, postLinear, at - dir * 0.5, 0.0).rgb +
            textureSampleLevel(postSource, postLinear, at + dir * 0.5, 0.0).rgb);
        let lb = fxaaLuminance(b);
        result = select(b, a, lb < low || lb > high);
    }
    // The target encodes sRGB; do not encode the intermediate twice.
    return vec4<f32>(postDecode(result), middle.a);
}
