// SPDX-License-Identifier: Apache-2.0
#include <metal_stdlib>
using namespace metal;

struct WorldParams {
    float4x4 viewProjection, model;
    float4 eye, toSun, sun, sky, ground, ambient, albedoRoughness;
    float metallic;
    uint stride, skinned;
};
struct WorldVaryings {
    float4 clip [[position]];
    float3 location, normal;
    float2 uv;
};
vertex WorldVaryings worldVertex(uint index [[vertex_id]], const device float *geometry [[buffer(0)]],
                                 constant WorldParams &p [[buffer(1)]],
                                 constant float4x4 *bones [[buffer(2)]]) {
    const device float *v = geometry + index * p.stride;
    float4x4 transform = p.model;
    if (p.skinned != 0) {
        // The wire packs four unsigned byte indices directly before four float weights.
        // Rust has checked every lane against this draw's palette, including zero weights.
        const device uchar *j = reinterpret_cast<const device uchar *>(v + 8);
        float4x4 skin = bones[j[0]] * v[9] + bones[j[1]] * v[10]
                      + bones[j[2]] * v[11] + bones[j[3]] * v[12];
        transform = skin * p.model;
    }
    float4 world = transform * float4(v[0], v[1], v[2], 1);
    float3 a = transform[0].xyz, b = transform[1].xyz, c = transform[2].xyz;
    // The GLES path uses the blended basis for skinning and inverse-transpose for rigid meshes.
    float3 normal = a * v[3] + b * v[4] + c * v[5];
    if (p.skinned == 0) {
        float3 cofactor = cross(b, c);
        float determinant = dot(a, cofactor);
        normal = determinant == 0.0 ? float3(0) :
            (cofactor * v[3] + cross(c, a) * v[4] + cross(a, b) * v[5]) / determinant;
    }
    float4 clip = p.viewProjection * world;
    // The shared camera projects to GLES [-w,+w]. Metal clips depth at [0,+w].
    clip.z = (clip.z + clip.w) * 0.5;
    return {clip, world.xyz, normal, p.stride >= 8 ? float2(v[6], v[7]) : float2(0)};
}
fragment float4 worldFragment(WorldVaryings in [[stage_in]], bool front [[front_facing]],
                              texture2d<float> baseMap [[texture(0)]], constant WorldParams &p [[buffer(1)]]) {
    constexpr sampler repeatMap(coord::normalized, address::repeat, filter::linear, mip_filter::linear);
    float3 base = p.albedoRoughness.rgb * baseMap.sample(repeatMap, in.uv).rgb;
    float3 n = normalize(in.normal) * (front ? 1.0f : -1.0f);
    float3 diffuse = base * (1 - p.metallic);
    float3 result = diffuse * (p.ambient.xyz + mix(p.ground.xyz, p.sky.xyz, n.y * 0.5 + 0.5));
    float nl = max(dot(n, p.toSun.xyz), 0.0f);
    if (nl > 0) {
        float3 view = normalize(p.eye.xyz - in.location);
        float3 halfVector = normalize(p.toSun.xyz + view);
        float nv = max(dot(n, view), 0.0001f);
        float nh = max(dot(n, halfVector), 0.0f);
        float vh = max(dot(view, halfVector), 0.0f);
        float roughness = clamp(p.albedoRoughness.w, 0.045f, 1.0f);
        float a = roughness * roughness, a2 = a * a;
        float denom = nh * nh * (a2 - 1) + 1;
        // GGX distribution multiplied by pi, using the Android standard-material light units.
        float specular = a2 / (denom * denom);
        float visibility = 0.5 / max(nl * sqrt(nv*nv*(1-a2) + a2) + nv * sqrt(nl*nl*(1-a2) + a2), 0.0001f);
        float3 f0 = mix(float3(0.04), base, p.metallic);
        float3 fresnel = f0 + (1-f0) * pow(1-vh, 5.0f);
        result += (diffuse * (1-fresnel) + specular * visibility * fresnel) * p.sun.xyz * nl;
    }
    float3 mapped = result * (2.51 * result + 0.03) / (result * (2.43 * result + 0.59) + 0.14);
    return float4(clamp(mapped, 0.0f, 1.0f), 1);
}
