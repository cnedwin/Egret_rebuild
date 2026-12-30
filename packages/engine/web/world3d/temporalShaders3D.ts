// SPDX-License-Identifier: Apache-2.0
// WGSL of temporal anti-aliasing: the pass that gathers the frames into one steady picture of the output's size, and
// the pass that sharpens it. The chain puts the vertex stage in front of both.
//
// Written from published descriptions, not from their code: B. Karis, "High-Quality Temporal Supersampling" (SIGGRAPH
// 2014 course); M. Salvi, "An Excursion in Temporal Supersampling" (GDC 2016); J. Jimenez, "Filmic SMAA" (SIGGRAPH 2016
// course), for the five-tap history filter; L. Yang, S. Liu and M. Salvi, "A Survey of Temporal Antialiasing
// Techniques" (2020); and the public overview of contrast-adaptive sharpening by AMD.
/** Floats of the uniform block both passes read. */
export const TEMPORAL_PARAMS_FLOATS_3D = 44;
const PARAMS = /* wgsl */ `
struct Temporal {
    reproject: mat4x4f, // clip space of this frame to clip space of the frame before, both without the shift
    inverseDepth: vec4f, // xy: 1/distance = x * depth + y; z: 1 for a parallel projection, whose depth is linear
    drawn: vec4f, // size the scene was drawn at, and one over it
    shown: vec4f, // size of the output, and one over it
    shift: vec4f, // xy: shift of this frame in drawn pixels; z: 1 when there is a history; w: noise phase
    limits: vec4f, // x: most weight gathered at rest, y: when moving; z: frames a thin thing is remembered; w: sharpness
    kernel: vec4f, // x: falloff in output pixels once enough is gathered, y: in drawn pixels before; z: weight of a frame
    kernel2: vec4f, // xy: from where to where a change of brightness counts, against the unrest of the place; z: slope of
    // the cubic that reads the history; w: how much nearer a neighbour must be to lend its motion
}
@group(0) @binding(0) var<uniform> temporal: Temporal;`;
/**
 * Gathers the frames. The history holds colors squeezed into 0..1, which keeps one bright sample from ruling a pixel,
 * and in alpha the weight gathered so far. The memory beside it holds, packed, the nearest distance, the motion, and how
 * sure it is that something thinner than a drawn pixel lives here: such a thing is missed by most shifted frames, and
 * without the memory the history would be cut back to what is behind it every time. `alpha` gathers how much the scene
 * covers as well, for an output that shows what lies behind it.
 */
const resolveWgsl = (alpha: boolean): string => /* wgsl */ `
${PARAMS}
@group(0) @binding(1) var sceneColor: texture_2d<f32>;
@group(0) @binding(2) var sceneDepth: texture_depth_2d;
@group(0) @binding(3) var sceneVelocity: texture_2d<f32>;
@group(0) @binding(4) var historyColor: texture_2d<f32>;
@group(0) @binding(5) var historyMemory: texture_2d<u32>;
@group(0) @binding(6) var historySampler: sampler;
@group(0) @binding(7) var depthSampler: sampler;${alpha ? '\n@group(0) @binding(8) var historyAlpha: texture_2d<f32>;' : ''}
fn squeeze(color: vec3f) -> vec3f {
    let c = clamp(color, vec3f(0.0), vec3f(1000.0));
    return c / (1.0 + max(c.r, max(c.g, c.b)));
}
fn toOpponent(c: vec3f) -> vec3f {
    return vec3f(dot(c, vec3f(0.25, 0.5, 0.25)), dot(c, vec3f(0.5, 0.0, -0.5)), dot(c, vec3f(-0.25, 0.5, -0.25)));
}
fn fromOpponent(c: vec3f) -> vec3f {
    let t = c.x - c.z;
    return vec3f(t + c.y, c.x + c.z, t - c.y);
}
// One over the distance is linear over the screen across a plane, so a plane seen edge on is not taken for an edge.
fn nearness(depth: f32) -> f32 {
    return max(temporal.inverseDepth.x * depth + temporal.inverseDepth.y, 6.2e-5);
}
// Motion in output pixels, kept as signed square roots in 8 bits: fine near 0, up to 64 pixels.
fn packMotion(motion: vec2f) -> u32 {
    let root = sign(motion) * sqrt(min(abs(motion) / 64.0, vec2f(1.0)));
    let steps = vec2u(vec2i(round(root * 127.0)) + vec2i(128));
    return (steps.x << 8u) | steps.y;
}
fn unpackMotion(bits: u32) -> vec2f {
    let root = (vec2f(f32((bits >> 8u) & 255u), f32(bits & 255u)) - 128.0) / 127.0;
    return sign(root) * root * root * 64.0;
}
fn packNearness(value: f32) -> u32 { return pack2x16float(vec2f(value, 0.0)); }
fn packLevel(value: f32) -> u32 { return u32(sqrt(saturate(value)) * 255.0 + 0.5); }
fn unpackLevel(bits: u32) -> f32 { let root = f32(bits) / 255.0; return root * root; }
fn unpackNearness(bits: u32) -> f32 { return unpack2x16float(bits).x; }

// A cubic (Catmull-Rom when its slope is -0.5) from five bilinear taps: the corners, which carry almost nothing, are left out.
fn sampleHistory(uv: vec2f) -> vec4f {
    let at = uv * temporal.shown.xy;
    let middle = floor(at - 0.5) + 0.5;
    let f = at - middle;
    let a = temporal.kernel2.z;
    let g = 1.0 - f;
    let w0 = a * f * g * g;
    let w1 = 1.0 + f * f * ((a + 2.0) * f - (a + 3.0));
    let w2 = 1.0 + g * g * ((a + 2.0) * g - (a + 3.0));
    let w3 = a * g * f * f;
    let w12 = w1 + w2;
    let p0 = (middle - 1.0) * temporal.shown.zw;
    let p12 = (middle + w2 / w12) * temporal.shown.zw;
    let p3 = (middle + 2.0) * temporal.shown.zw;
    let up = w12.x * w0.y;
    let left = w0.x * w12.y;
    let centre = w12.x * w12.y;
    let right = w3.x * w12.y;
    let down = w12.x * w3.y;
    let tapUp = textureSampleLevel(historyColor, historySampler, vec2f(p12.x, p0.y), 0.0).rgb;
    let tapLeft = textureSampleLevel(historyColor, historySampler, vec2f(p0.x, p12.y), 0.0).rgb;
    let tapCentre = textureSampleLevel(historyColor, historySampler, p12, 0.0);
    let tapRight = textureSampleLevel(historyColor, historySampler, vec2f(p3.x, p12.y), 0.0).rgb;
    let tapDown = textureSampleLevel(historyColor, historySampler, vec2f(p12.x, p3.y), 0.0).rgb;
    let sum = tapUp * up + tapLeft * left + tapCentre.rgb * centre + tapRight * right + tapDown * down;
    // Beside an edge the filter overshoots, and frame after frame that would build up to a dark or bright line.
    let low = min(tapCentre.rgb, min(min(tapUp, tapLeft), min(tapRight, tapDown)));
    let high = max(tapCentre.rgb, max(max(tapUp, tapLeft), max(tapRight, tapDown)));
    let spare = min((high - low) * 0.15, low);
    return vec4f(clamp(sum / (up + left + centre + right + down), low - spare, high + spare), tapCentre.a);
}

// How far, in uv, what a drawn pixel shows has moved: as the scene wrote it, or by the camera alone; and the last
// frame's distance along the view.
fn motionAt(pixel: vec2i, uv: vec2f, depth: f32) -> vec3f {
    let before = temporal.reproject * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, depth * 2.0 - 1.0, 1.0);
    let written = textureLoad(sceneVelocity, pixel, 0).xy;
    let camera = uv - vec2f(before.x / before.w * 0.5 + 0.5, 0.5 - before.y / before.w * 0.5);
    return vec3f(select(camera, written, abs(written.x) < 2.0), before.w);
}

struct Gathered {
    @location(0) color: vec4f,
    @location(1) memory: vec2u,${alpha ? '\n    @location(2) alpha: f32,' : ''}
}
@fragment
fn fragmentMain(input: VertexOutput) -> Gathered {
    let position = input.position.xy;
    let uv = position * temporal.shown.zw;
    let last = vec2i(temporal.drawn.xy) - vec2i(1);
    // The centre of drawn pixel i shows what lies at i + 0.5 - shift.
    let shifted = uv * temporal.drawn.xy + temporal.shift.xy;
    let pixel = vec2i(floor(shifted));
    let offset = shifted - (vec2f(pixel) + 0.5);
    let ratio = temporal.shown.x * temporal.drawn.z;

    // Three weighings of the samples around the pixel: the narrow one fills the history, the wide one a pixel that has
    // none, and the even one tells how the colors spread. Reading is what costs here, so the colors are the pixel, its
    // four sides and the one corner the output pixel leans to, and the depths come four at a time.
    let lean = select(vec2f(-1.0), vec2f(1.0), offset >= vec2f(0.0));
    let centre = (vec2f(pixel) + 0.5) * temporal.drawn.zw;
    let narrow = temporal.kernel.x * ratio * ratio;
    var narrowSum = vec3f(0.0);
    var wideSum = vec3f(0.0);
    var mean = vec3f(0.0);
    var square = vec3f(0.0);
    var weights = vec3f(0.0);
    var low = vec3f(1.0);
    var high = vec3f(-1.0);${
      alpha
        ? `
    var alphas = vec2f(0.0); // by the narrow and by the wide weighing
    var alphaLow = 1.0;
    var alphaHigh = 0.0;`
        : ''
    }
${['vec2f(0.0)', 'vec2f(-1.0, 0.0)', 'vec2f(1.0, 0.0)', 'vec2f(0.0, -1.0)', 'vec2f(0.0, 1.0)', 'lean']
  .map(
    step => `    {
        let step = ${step};
        let ${alpha ? 'texel = ' : 'c = toOpponent(squeeze('}textureSampleLevel(sceneColor, historySampler, centre + step * temporal.drawn.zw, 0.0)${alpha ? ';\n        let c = toOpponent(squeeze(texel' : ''}.rgb));
        let away = step - offset;
        let w = exp(-dot(away, away) * vec3f(narrow, temporal.kernel.y, 0.7));
        weights += w;
        narrowSum += c * w.x;
        wideSum += c * w.y;
        mean += c * w.z;
        square += c * c * w.z;
        low = min(low, c);
        high = max(high, c);${
          alpha
            ? `
        let cover = saturate(texel.a);
        alphas += cover * w.xy;
        alphaLow = min(alphaLow, cover);
        alphaHigh = max(alphaHigh, cover);`
            : ''
        }
    }`
  )
  .join('\n')}
    // Each gather gives four depths: below left, below right, above right, above left.
    let corner = temporal.drawn.zw * 0.5;
    let g0 = textureGather(sceneDepth, depthSampler, centre - corner);
    let g1 = textureGather(sceneDepth, depthSampler, centre + vec2f(corner.x, -corner.y));
    let g2 = textureGather(sceneDepth, depthSampler, centre + vec2f(-corner.x, corner.y));
    let g3 = textureGather(sceneDepth, depthSampler, centre + corner);
    let n4 = nearness(g0.y);
    var nearest = n4;
    var nearestPixel = pixel;
    let around = vec4f(nearness(g0.x), nearness(g1.y), nearness(g0.z), nearness(g3.x)); // left, right, above, below
    let diagonal = vec4f(nearness(g0.w), nearness(g1.z), nearness(g2.x), nearness(g3.y));
    let bends = vec4f(around.x + around.y, around.z + around.w, diagonal.x + diagonal.w, diagonal.y + diagonal.z)
        - 2.0 * n4;
    if (around.x > nearest) { nearest = around.x; nearestPixel = pixel + vec2i(-1, 0); }
    if (around.y > nearest) { nearest = around.y; nearestPixel = pixel + vec2i(1, 0); }
    if (around.z > nearest) { nearest = around.z; nearestPixel = pixel + vec2i(0, -1); }
    if (around.w > nearest) { nearest = around.w; nearestPixel = pixel + vec2i(0, 1); }
    if (diagonal.x > nearest) { nearest = diagonal.x; nearestPixel = pixel + vec2i(-1, -1); }
    if (diagonal.y > nearest) { nearest = diagonal.y; nearestPixel = pixel + vec2i(1, -1); }
    if (diagonal.z > nearest) { nearest = diagonal.z; nearestPixel = pixel + vec2i(-1, 1); }
    if (diagonal.w > nearest) { nearest = diagonal.w; nearestPixel = pixel + vec2i(1, 1); }
    // Only something clearly nearer lends its motion: blades of grass side by side each keep their own.
    if (nearest < n4 * temporal.kernel2.w) { nearestPixel = pixel; }
    nearestPixel = clamp(nearestPixel, vec2i(0), last);
    let nearestDepth = textureLoad(sceneDepth, nearestPixel, 0);
    // A plane has no second difference; whatever has one is an edge, or thinner than a pixel.
    let curved = abs(bends);
    let bend = max(max(curved.x, curved.y), max(curved.z, curved.w));
    let edge = smoothstep(0.004, 0.02, bend / nearest);

    // Motion of the nearest thing around, so that the soft rim of a moving shape goes along with it.
    let moved = motionAt(nearestPixel, uv, nearestDepth);
    let motion = moved.xy;
    let previousUv = uv - motion;
    let motionPixels = motion * temporal.shown.xy;
    let speed = length(motionPixels);
    let resting = 1.0 - smoothstep(0.02, 0.3, speed);
    // What lies behind an edge. When it passes by, the edge must not keep its color.
    var passing = 0.0;
    if (edge > 0.0) {
        let least = min(min(around.x, around.y), min(around.z, around.w));
        var side = select(vec2i(0, 1), vec2i(0, -1), around.z == least);
        side = select(side, vec2i(1, 0), around.y == least);
        side = select(side, vec2i(-1, 0), around.x == least);
        let behind = clamp(select(pixel + side, pixel, n4 <= least), vec2i(0), last);
        let away = motionAt(behind, uv, textureLoad(sceneDepth, behind, 0)).xy - motion;
        passing = smoothstep(2.0, 6.0, length(away * temporal.shown.xy));
    }

    let spread = 1.0 / weights.z;
    mean *= spread;
    let deviation = sqrt(max(square * spread - mean * mean, vec3f(0.0)));

    var level = mean.x;
    var unrest = deviation.x;
    var history = vec4f(0.0);${alpha ? '\n    var alphaBefore = 0.0;' : ''}
    var thin = edge;
    var sure = edge;
    var covered = 1.0;
    let onScreen = all(previousUv > vec2f(0.0)) && all(previousUv < vec2f(1.0));
    if (temporal.shift.z > 0.5 && onScreen) {
        // At rest every pixel of the history is its own; the filter would give the same.
        if (speed > 0.004) { history = sampleHistory(previousUv); }
        else { history = textureLoad(historyColor, vec2i(position), 0); }${alpha ? '\n        alphaBefore = textureSampleLevel(historyAlpha, historySampler, select(uv, previousUv, speed > 0.004), 0.0).r;' : ''}
        // Read the memory at a dithered place: rounding would leave it behind when the picture creeps.
        let dither = fract(vec2f(0.754877669, 0.569840296) * temporal.shift.w
            + fract(52.9829189 * fract(dot(position, vec2f(0.06711056, 0.00583715)))));
        let moving = step(0.01, speed);
        let place = previousUv * temporal.shown.xy + (dither - 0.5) * moving;
        let memory = textureLoad(historyMemory, clamp(vec2i(place), vec2i(0), vec2i(temporal.shown.xy) - 1), 0).xy;
        let nearBefore = unpackNearness(memory.x >> 16u);
        // Something else was here: at another distance, and moving another way. Either alone means nothing, since a
        // thin thing comes and goes between frames, and a surface may speed up.
        let expected = select(nearest / max(moved.z, 1.0e-4), nearest, temporal.inverseDepth.z > 0.5);
        let apart = length(unpackMotion(memory.x & 0xffffu) - motionPixels);
        covered = 1.0 - smoothstep(0.02, 0.06, abs(nearBefore / expected - 1.0)) * smoothstep(0.75, 2.0, apart);
        // Where nothing moves, what stood nearer and was no thin thing does not come and go: it was taken away. The shift
        // alone changes the nearest distance by no more than the slope of the surface, and an edge has no slope.
        let thinBefore = f32((memory.y >> 8u) & 255u) / 255.0;
        let slope = (abs(around.y - around.x) + abs(around.w - around.z)) * (1.0 - edge);
        covered *= 1.0 - resting * (1.0 - thinBefore) * smoothstep(0.02, 0.06, (nearBefore - slope) / expected - 1.0);
        // The brightness around the pixel hardly depends on the shift, less so than the colors do on themselves. When it
        // moves all the same, the light changed or something passed, and what was gathered shows the past.
        let levelBefore = unpackLevel(memory.y >> 24u);
        let unrestBefore = unpackLevel((memory.y >> 16u) & 255u);
        unrest = max(unrest, mix(unrestBefore, unrest, 0.2));
        let changed = smoothstep(temporal.kernel2.x, temporal.kernel2.y, abs(level - levelBefore) / (0.012 + unrest));
        level = mix(levelBefore, level, max(0.3, changed));
        covered *= 1.0 - changed;
        let fade = 1.0 / temporal.limits.z;
        thin = max(edge, (thinBefore - fade * 0.5) * covered);
        sure = (f32(memory.y & 255u) / 255.0) * covered;
    }

    // The kernel narrows as samples gather: the first frame has only its own, wide apart, to fill the picture with.
    let ready = saturate(history.a * covered / temporal.kernel.w);
    let weight = mix(weights.y, weights.x, ready);
    let current = mix(wideSum, narrowSum, ready) / max(weight, 1.0e-6);
    let reach = deviation * mix(1.0, 1.5, resting);
    let boxLow = max(low, mean - reach);
    let boxHigh = min(high, mean + reach);

    var kept = toOpponent(history.rgb);
    // Clip toward the middle of the box rather than onto its faces, which would shift the hue.
    let half = (boxHigh - boxLow) * 0.5 + vec3f(0.002);
    let middle = (boxHigh + boxLow) * 0.5;
    let lead = kept - middle;
    let excess = max(abs(lead.x) / half.x, max(abs(lead.y) / half.y, abs(lead.z) / half.z));
    let clipped = select(kept, middle + lead / max(excess, 1.0), excess > 1.0);
    // While the colors around still show, now and then, what the history holds, a thin thing may keep it.
    sure = select(max(sure - 1.0 / temporal.limits.z, 0.0), 1.0, excess <= 1.05 && covered > 0.5) * (1.0 - passing);
    let still = (1.0 - 0.4 * smoothstep(0.1, 0.6, speed)) * (1.0 - smoothstep(4.0, 16.0, speed));
    let hold = thin * smoothstep(0.0, 0.4, sure) * covered * still;
    let cut = length(clipped - kept) * (1.0 - hold);
    kept = mix(clipped, kept, hold);

    var gathered = min(history.a, mix(temporal.limits.y, temporal.limits.x, resting)) * covered;
    gathered *= 1.0 - 0.7 * saturate(cut * 6.0);
    // A frame with no sample near this pixel says little, but never nothing.
    let share = max(weight, 0.02 * temporal.kernel.z);
    var color = fromOpponent(mix(current, kept, gathered / (gathered + share)));
    var total = gathered + share;
    // A value that is not a number would stay in the history and spread.
    if ((bitcast<u32>(color.x + color.y + color.z) & 0x7f800000u) == 0x7f800000u) { color = vec3f(0.0); total = 0.0; }
    var result: Gathered;
    result.color = vec4f(clamp(color, vec3f(0.0), vec3f(1.0)), total);${
      alpha
        ? `
    let alphaKept = mix(clamp(alphaBefore, alphaLow, alphaHigh), alphaBefore, hold);
    result.alpha = mix(mix(alphas.y, alphas.x, ready) / max(weight, 1.0e-6), alphaKept, gathered / (gathered + share));`
        : ''
    }
    result.memory = vec2u((packNearness(nearest) << 16u) | packMotion(motionPixels),
        (packLevel(level) << 24u) | (packLevel(unrest) << 16u) | (u32(saturate(thin) * 255.0 + 0.5) << 8u) | u32(saturate(sure) * 255.0 + 0.5));
    return result;
}`;
export const TEMPORAL_RESOLVE_WGSL_3D = /* @__PURE__ */ resolveWgsl(false);
export const TEMPORAL_RESOLVE_ALPHA_WGSL_3D = /* @__PURE__ */ resolveWgsl(true);

/**
 * Sharpens the gathered picture and gives the colors their range back. Each pixel moves away from its four neighbours,
 * but never past the brightest and darkest of them, so an edge gets no halo.
 */
const sharpenWgsl = (alpha: boolean): string => /* wgsl */ `
${PARAMS}
@group(0) @binding(1) var gathered: texture_2d<f32>;${alpha ? '\n@group(0) @binding(2) var gatheredAlpha: texture_2d<f32>;' : ''}
@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let pixel = vec2i(input.position.xy);
    let last = vec2i(temporal.shown.xy) - vec2i(1);
    let here = textureLoad(gathered, pixel, 0);
    var color = here.rgb;
    if (temporal.limits.w > 0.0) {
        let a = textureLoad(gathered, max(pixel - vec2i(1, 0), vec2i(0)), 0).rgb;
        let b = textureLoad(gathered, min(pixel + vec2i(1, 0), last), 0).rgb;
        let c = textureLoad(gathered, max(pixel - vec2i(0, 1), vec2i(0)), 0).rgb;
        let d = textureLoad(gathered, min(pixel + vec2i(0, 1), last), 0).rgb;
        let low = min(min(a, b), min(c, d));
        let high = max(max(a, b), max(c, d));
        // The strongest negative side weight that keeps the result between 0 and the limits of the neighbours.
        let reach = min(low / (4.0 * high + 0.0001), (1.0 - high) / (4.0 * low - 4.0 - 0.0001) * -1.0);
        let most = max(0.0, min(reach.r, min(reach.g, reach.b)));
        let side = -min(most, 0.1875) * temporal.limits.w;
        color = clamp((color + (a + b + c + d) * side) / (1.0 + 4.0 * side), min(low, here.rgb), max(high, here.rgb));
    }
    let top = min(max(color.r, max(color.g, color.b)), 0.999);
    return vec4f(color / (1.0 - top), ${alpha ? 'textureLoad(gatheredAlpha, pixel, 0).r' : '1.0'});
}`;
export const TEMPORAL_SHARPEN_WGSL_3D = /* @__PURE__ */ sharpenWgsl(false);
export const TEMPORAL_SHARPEN_ALPHA_WGSL_3D = /* @__PURE__ */ sharpenWgsl(true);
