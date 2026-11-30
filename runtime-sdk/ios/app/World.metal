// SPDX-License-Identifier: Apache-2.0
#include <metal_stdlib>
using namespace metal;

struct WorldParams {
    float4x4 viewProjection, model;
    float4 eye, toSun, sun, sky, ground, ambient, albedoRoughness;
    float metallic;
    uint stride, skinned, tint;
    float4 emissive;
    float2 normalScale;
    uint metalMap, normalMap, instanced, instanceColors;
    float blendOpacity, alphaCutoff;
    uint materialModes, fogEnabled, shadowReceiver;
    float occlusionStrength;
    uint emissiveMap, occlusionMap;
    uint mirrorPass;
    float2 reflectionFactors;
};
struct WorldLighting {
    float4 fogColorDensity, fillDirection, fillColor;
    float4 pointAt[8], pointColor[8];
    uint pointCount;
};
struct WorldShadowParams { float4x4 matrix; float4 factors; };
struct WorldVaryings {
    float4 clip [[position]];
    float3 location, normal;
    float2 uv;
    float4 tint;
};
vertex WorldVaryings worldVertex(uint index [[vertex_id]], uint instance [[instance_id]],
                                 const device float *geometry [[buffer(0)]], constant WorldParams &p [[buffer(1)]],
                                 constant float4x4 *bones [[buffer(2)]], const device float4x4 *matrices [[buffer(3)]],
                                 const device float4 *colors [[buffer(4)]]) {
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
    if (p.instanced) transform = p.model * matrices[instance];
    float4 world = transform * float4(v[0], v[1], v[2], 1);
    float3 a = transform[0].xyz, b = transform[1].xyz, c = transform[2].xyz;
    // The GLES path uses the blended basis for skinning and inverse-transpose for rigid meshes.
    float3 normal = a * v[3] + b * v[4] + c * v[5];
    if (p.skinned == 0) {
        float3 inputNormal = float3(v[3],v[4],v[5]);
        if (p.instanced) {
            // Match the existing browser instance shader: the node inverse-normal
            // is multiplied by the instance basis, not the combined inverse transpose.
            float4x4 local = matrices[instance];
            inputNormal = local[0].xyz*inputNormal.x + local[1].xyz*inputNormal.y + local[2].xyz*inputNormal.z;
            a = p.model[0].xyz; b = p.model[1].xyz; c = p.model[2].xyz;
        }
        float3 cofactor = cross(b, c);
        float determinant = dot(a, cofactor);
        normal = determinant == 0.0 ? float3(0) :
            (cofactor * inputNormal.x + cross(c, a) * inputNormal.y + cross(a, b) * inputNormal.z) / determinant;
    }
    float4 clip = p.viewProjection * world;
    // The shared camera projects to GLES [-w,+w]. Metal clips depth at [0,+w].
    clip.z = (clip.z + clip.w) * 0.5;
    float4 tint = p.tint ? float4(v[13],v[14],v[15],v[16]) : float4(1);
    if (p.instanceColors) tint *= colors[instance];
    return {clip,world.xyz,normal,p.stride >= 8 ? float2(v[6],v[7]) : float2(0),tint};
}
// A depth-only pass uses the exact color-pass cutout test. Opaque casters
// need no color output; masked fragments cannot write shadow depth.
fragment void worldShadowFragment(WorldVaryings in [[stage_in]],
    texture2d<float> baseMap [[texture(0)]], constant WorldParams &p [[buffer(1)]]) {
    constexpr sampler uvSampler(coord::normalized,address::repeat,filter::linear,mip_filter::linear);
    if((p.materialModes&1) && baseMap.sample(uvSampler,in.uv).a*in.tint.a<p.alphaCutoff)discard_fragment();
}
static float moonVisibility(float3 position,float3 n,constant WorldShadowParams &shadow,depth2d<float> depth) {
    float4 clip=shadow.matrix*float4(position+n*shadow.factors.y,1);
    if(clip.w<=0.0f)return 1.0f;
    float3 at=clip.xyz/clip.w*.5f+.5f;
    if(any(at<0.0f)||any(at>1.0f))return 1.0f;
    // Metal's texture origin is top-left; the shared light projection remains GLES-style.
    float2 uv=float2(at.x,1.0f-at.y);
    constexpr sampler compareSampler(coord::normalized,address::clamp_to_edge,filter::linear,compare_func::less_equal);
    float radius=shadow.factors.z,lit=0;
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
        float2 tap=clamp(uv+float2(x,y)*radius,float2(radius),float2(1.0f-radius));
        lit+=depth.sample_compare(compareSampler,tap,at.z-shadow.factors.x);
    }
    return lit/9.0f;
}
// The same Standard GGX/Schlick direct-light equations as GLES3.
static float3 directLight(float3 base,float3 diffuse,float roughness,float metallic,
                         float3 n,float3 view,float3 towards,float3 radiance) {
    float nl=max(dot(n,towards),0.0f);
    if (nl<=0.0f) return float3(0.0f);
    float3 halfVector=normalize(towards+view);
    float nv=max(dot(n,view),0.0001f),nh=max(dot(n,halfVector),0.0f),vh=max(dot(view,halfVector),0.0f);
    float a=roughness*roughness,a2=a*a,denom=nh*nh*(a2-1)+1;
    float specular=a2/(denom*denom);
    float visibility=0.5f/max(nl*sqrt(nv*nv*(1-a2)+a2)+nv*sqrt(nl*nl*(1-a2)+a2),0.0001f);
    float3 f0=mix(float3(0.04),base,metallic);
    float3 fresnel=f0+(1-f0)*pow(1-vh,5.0f);
    return (diffuse*(1-fresnel)+specular*visibility*fresnel)*radiance*nl;
}
fragment float4 worldFragment(WorldVaryings in [[stage_in]], bool front [[front_facing]],
                              texture2d<float> baseMap [[texture(0)]], texture2d<float> metalRough [[texture(1)]],
                              texture2d<float> normalMap [[texture(2)]], depth2d<float> shadowDepth [[texture(3)]],
                              texture2d<float> emissionTexture [[texture(4)]], texture2d<float> occlusionTexture [[texture(5)]],
                              texture2d<float> mirrorTexture [[texture(6)]],
                              constant WorldParams &p [[buffer(1)]], constant WorldLighting &lights [[buffer(2)]],
                              constant WorldShadowParams &shadow [[buffer(3)]]) {
    constexpr sampler repeatMap(coord::normalized, address::repeat, filter::linear, mip_filter::linear);
    float4 texel = baseMap.sample(repeatMap, in.uv);
    float3 base = p.albedoRoughness.rgb * texel.rgb * in.tint.rgb;
    float alpha = texel.a * in.tint.a;
    if ((p.materialModes & 1) && alpha < p.alphaCutoff) discard_fragment();
    float3 result = base, reflected = float3(0.0f);
    float reflectionVisibility = 1.0f;
    // Unlit still respects the material color, texture, vertex/instance color,
    // emission and the existing tone-mapping contract, but ignores the lights.
    if ((p.materialModes & 2) == 0) {
        float3 n = normalize(in.normal) * (front ? 1.0f : -1.0f);
        float2 factors = float2(p.albedoRoughness.w,p.metallic);
        if (p.metalMap) factors *= metalRough.sample(repeatMap,in.uv).gb;
        if (p.normalMap) {
            // GLES differentiates upwards in window coordinates. Metal's raster rows grow downwards.
            float2 a = dfdx(in.uv), b = -dfdy(in.uv);
            float3 x = cross(-dfdy(in.location),n), y = cross(n,dfdx(in.location));
            float3 tangent = x*a.x+y*b.x, bitangent = x*a.y+y*b.y;
            float magnitude = max(dot(tangent,tangent),dot(bitangent,bitangent));
            float3 texel = normalMap.sample(repeatMap,in.uv).xyz*2-1;
            if (magnitude > 0) {
                float2 xy = texel.xy*p.normalScale*rsqrt(magnitude);
                n = normalize(tangent*xy.x+bitangent*xy.y+n*texel.z);
            }
        }
        float metallic = factors.y;
        float3 diffuse = base * (1 - metallic);
        float occlusion = p.occlusionMap ? mix(1.0f,occlusionTexture.sample(repeatMap,in.uv).r,p.occlusionStrength) : 1.0f;
        // Occlusion attenuates indirect illumination only, not sun, fill or point light.
        result = diffuse * (p.ambient.xyz + mix(p.ground.xyz, p.sky.xyz, n.y * 0.5 + 0.5)) * occlusion;
        float3 view=normalize(p.eye.xyz-in.location);
        float roughness=clamp(factors.x,0.045f,1.0f);
        result+=directLight(base,diffuse,roughness,metallic,n,view,p.toSun.xyz,p.sun.xyz)*(p.shadowReceiver?moonVisibility(in.location,n,shadow,shadowDepth):1.0f);
        result+=directLight(base,diffuse,roughness,metallic,n,view,lights.fillDirection.xyz,lights.fillColor.xyz);
        for (uint i=0;i<lights.pointCount;i++) {
            float3 delta=lights.pointAt[i].xyz-in.location;
            float distance=length(delta),range=lights.pointAt[i].w;
            float weight=range>0.0f?clamp(1.0f-pow(distance/range,4.0f),0.0f,1.0f):1.0f;
            result+=directLight(base,diffuse,roughness,metallic,n,view,delta/max(distance,0.0001f),
                lights.pointColor[i].xyz*(weight*weight/max(distance*distance,0.0001f)));
        }
        if (p.reflectionFactors.x > 0.0f) {
            // World3D's mirror camera flips screen X; Metal's texture origin
            // is top-left, so invert Y relative to the GLES sampling coordinate.
            float4 clip = p.viewProjection * float4(in.location,1.0f);
            float2 at = clip.xy / max(clip.w,0.0001f) * 0.5f + 0.5f;
            at = float2(1.0f-at.x,1.0f-at.y) + float2(n.x,-n.z)*p.reflectionFactors.y;
            constexpr sampler mirrorMap(coord::normalized,address::clamp_to_edge,filter::linear);
            float3 f0=mix(float3(0.04f),base,metallic);
            float3 fresnel=f0+(1.0f-f0)*pow(1.0f-max(dot(n,view),0.0f),5.0f);
            reflected=mirrorTexture.sample(mirrorMap,clamp(at,float2(0.002f),float2(0.998f))).rgb*fresnel*p.reflectionFactors.x;
        }
    }
    // Metal decodes this color view as sRGB; the occlusion view above is linear.
    float3 emission=p.emissive.rgb;
    if (p.emissiveMap) emission *= emissionTexture.sample(repeatMap,in.uv).rgb;
    result += emission;
    if (p.fogEnabled && lights.fogColorDensity.w>0.0f) {
        float3 delta=p.eye.xyz-in.location;
        float density=lights.fogColorDensity.w;
        reflectionVisibility=exp(-density*density*dot(delta,delta));
        result=mix(lights.fogColorDensity.xyz,result,reflectionVisibility);
    }
    float3 mapped = p.mirrorPass ? result : result * (2.51 * result + 0.03) / (result * (2.43 * result + 0.59) + 0.14);
    return float4(clamp(mapped + reflected * reflectionVisibility, 0.0f, 1.0f), p.blendOpacity < 0.0f ? 1.0f : alpha * p.blendOpacity);
}
