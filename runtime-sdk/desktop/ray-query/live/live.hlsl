// SPDX-License-Identifier: Apache-2.0
// The CPU supplies a static opaque scene without water and a fresh pinhole camera for each dispatch.
RaytracingAccelerationStructure scene : register(t0);
StructuredBuffer<float3> vertices : register(t1);
StructuredBuffer<float3> albedo : register(t2);
RWStructuredBuffer<uint> outputImage : register(u0);
cbuffer View : register(b0) {
    float4 eyeLevel;
    float4 forwardTan;
    float4 rightAspect;
    float4 upDistance;
    float4 sunRadius;
    float4 modes;
    uint2 extent;
};

static const uint none = 0xffffffff;
uint closest(float3 origin, float3 direction, float maximum, out float distance) {
    RayDesc ray = { origin, 0.0, direction, maximum };
    RayQuery<RAY_FLAG_FORCE_OPAQUE | RAY_FLAG_SKIP_PROCEDURAL_PRIMITIVES> q;
    q.TraceRayInline(scene, RAY_FLAG_NONE, 255, ray);
    while (q.Proceed()) {}
    distance = 0.0;
    if (q.CommittedStatus() != COMMITTED_TRIANGLE_HIT) return none;
    distance = q.CommittedRayT();
    return q.CommittedPrimitiveIndex();
}

bool blocked(float3 origin, float3 direction) {
    RayDesc ray = { origin, 0.0, direction, upDistance.w };
    RayQuery<RAY_FLAG_FORCE_OPAQUE | RAY_FLAG_SKIP_PROCEDURAL_PRIMITIVES | RAY_FLAG_ACCEPT_FIRST_HIT_AND_END_SEARCH> q;
    q.TraceRayInline(scene, RAY_FLAG_NONE, 255, ray);
    while (q.Proceed()) {}
    return q.CommittedStatus() == COMMITTED_TRIANGLE_HIT;
}

float3 face(uint id) {
    float3 a = vertices[3 * id];
    float3 n = cross(vertices[3 * id + 1] - a, vertices[3 * id + 2] - a);
    return n * rsqrt(max(dot(n, n), 1e-30));
}

float bias(float3 p) {
    float3 a = abs(p);
    return max(0.0001, 0.000002 * max(a.x, max(a.y, a.z)));
}

// Intersect the virtual camera ray with the mean water plane first. This excludes any occluder
// between the mirrored eye and the water, while preserving screen UVs for the real camera.
float3 mirror(float3 d, float3 sun) {
    if (d.y >= -1e-6 || eyeLevel.y < eyeLevel.w) return 0;
    float3 origin = float3(eyeLevel.x, 2.0 * eyeLevel.w - eyeLevel.y, eyeLevel.z);
    d.y = -d.y;
    float atWater = (eyeLevel.w - origin.y) / d.y;
    if (atWater >= upDistance.w) return 0;
    float3 p = origin + atWater * d;
    p.y = eyeLevel.w;
    float epsilon = bias(p);
    float far = upDistance.w - atWater - epsilon;
    if (far <= 0) return 0;
    float dist;
    uint id = closest(p + d * epsilon, d, far, dist);
    if (id == none) return 0;
    float3 n = face(id);
    if (dot(n, d) > 0) n = -n;
    float3 hemisphere = lerp(float3(0.13, 0.11, 0.09), float3(0.29, 0.36, 0.45), saturate(n.y * 0.5 + 0.5));
    float3 direct = float3(0.86, 0.79, 0.69) * saturate(dot(n, sun));
    // All-zero RGB is reserved for a miss. Keep even a black hit distinguishable after UNORM conversion.
    return max(1.0 / 255.0, saturate(albedo[id] * (hemisphere + direct)));
}

// A zero byte leaves the receiver's raster shadow unchanged. A real sample, even a fully
// blocked one, must be distinguishable from a missing or deliberately skipped query.
uint visibilityMask(float3 d, float3 sun, uint count) {
    float dist;
    uint id = closest(eyeLevel.xyz, d, upDistance.w, dist);
    if (id == none) return 0;
    float3 p = eyeLevel.xyz + dist * d;
    float3 n = face(id);
    // Opt in only when raster lighting rejects backlighting. Keep a margin for modest normal perturbation.
    // A fully back-facing sun disk contributes no direct light, so it needs no secondary visibility rays.
    if (modes.z == 1.0) {
        if (dot(n, d) > 0) n = -n;
        if (dot(n, sun) < -sin(sunRadius.w) - 0.15) return 0;
    }
    // Bias towards the sampled hemisphere so that a two-sided triangle does not mask its own sunlight.
    float epsilon = bias(p);
    if (sunRadius.w == 0) return blocked(p + n * (dot(n, sun) >= 0 ? epsilon : -epsilon), sun) ? 1u : 255u;
    float3 axis = abs(sun.y) < 0.95 ? float3(0, 1, 0) : float3(1, 0, 0);
    float3 tangent = normalize(cross(sun, axis));
    float3 bitangent = cross(sun, tangent);
    float radius = tan(sunRadius.w);
    // Opposite sample pairs give the disk a centred mean even at four rays. Rotation stays with
    // the primitive rather than the screen, so static receivers do not shimmer with camera motion.
    float turn = float((id * 2654435769u) >> 8) * (6.283185307 / 16777216.0);
    uint visible = 0;
    [loop] for (uint pair = 0; pair < count / 2; ++pair) {
        float s, c;
        sincos(turn + 2.39996323 * float(pair), s, c);
        float3 spread = (c * tangent + s * bitangent) * radius * sqrt((2.0 * pair + 1.0) / count);
        [unroll] for (uint side = 0; side < 2; ++side) {
            float3 toLight = normalize(sun + (side == 0 ? spread : -spread));
            float3 from = p + n * (dot(n, toLight) >= 0 ? epsilon : -epsilon);
            if (!blocked(from, toLight)) ++visible;
        }
    }
    // Round half up, including exact quarter-visibility ties, without relying on driver tie-breaking.
    return 1u + (254u * visible + count / 2u) / count;
}

[numthreads(8, 8, 1)]
void main(uint3 tid : SV_DispatchThreadID) {
    if (any(tid.xy >= extent)) return;
    float2 uv = (float2(tid.xy) + 0.5) / float2(extent);
    float2 ndc = float2(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    float3 d = normalize(forwardTan.xyz + (ndc.x * rightAspect.w * rightAspect.xyz + ndc.y * upDistance.xyz) * forwardTan.w);
    float3 sun = normalize(sunRadius.xyz);
    float3 reflection = 0;
    uint mask = 0;
    if (modes.x > 0) reflection = mirror(d, sun);
    if (modes.y > 0) mask = visibilityMask(d, sun, uint(modes.y));
    uint3 rgb = uint3(reflection * 255.0 + 0.5);
    outputImage[tid.x + tid.y * extent.x] = rgb.r | (rgb.g << 8) | (rgb.b << 16) | (mask << 24);
}
