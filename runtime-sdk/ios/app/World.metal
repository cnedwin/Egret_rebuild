// SPDX-License-Identifier: Apache-2.0
#include <metal_stdlib>
using namespace metal;

// Trusted, bounded authored MSL inserted only by the declared Metal profile.
/* EGRET_METAL_MATERIAL_SOURCE */

#ifdef EGRET_METAL_FRAGMENT_HOOK
// The authored non-template customSurface wins overload resolution. Only
// legacy fragments instantiate this adapter. Runtime and offline libraries
// share the same template without parsing hook text again on the host.
template<typename Color>
static float4 customSurface(Color color,float3 position,float3 normal,float2 uv,
                            float4,float3,constant float4 *parameters) {
    return customFragment(color,position,normal,uv,parameters);
}
#endif

// First-party Water3D wave and refraction equations. The Metal renderer uses
// its own immutable opaque scene/depth textures; no source conversion or
// arbitrary texture hooks are admitted for this fixed built-in profile.
#ifdef EGRET_METAL_WATER
struct WorldWaterParams {
    float4x4 view,inverseProjection;
    float4 refraction,attenuation;
    float4 uniforms[4];
};
static float3 waterWaves(float2 position,constant WorldWaterParams &water,thread float2 &slope){
    constexpr float turns[4]={0.0f,.63f,-.94f,1.71f};
    constexpr float lengths[4]={1.0f,.62f,.37f,.23f};
    constexpr float heights[4]={1.0f,.55f,.3f,.16f};
    float4 a=water.uniforms[0],b=water.uniforms[1];
    float3 moved=float3(0);slope=float2(0);
    float heading=atan2(b.y,b.x);
    for(int i=0;i<4;i++){
        float angle=heading+turns[i],waveLength=a.z*lengths[i],k=6.2831853f/waveLength,height=a.y*heights[i];
        float2 d=float2(cos(angle),sin(angle));
        float phase=k*dot(d,position)-sqrt(9.81f*k)*a.w*a.x;
        moved.y+=height*sin(phase);
        moved.xz-=d*(b.z*height*cos(phase));
        slope+=d*(height*k*cos(phase));
    }
    return moved;
}
static float3 waterNormal(float3 normal,float3 position,float3 eye,constant WorldWaterParams &water){
    float2 slope;waterWaves(position.xz,water,slope);
    float4 a=water.uniforms[0],b=water.uniforms[1],c=water.uniforms[2];
    float fade=b.w/(1.0f+distance(eye,position)*c.y);
    for(int i=0;i<5;i++){
        float angle=1.3f+float(i)*2.399963f,k=6.2831853f/(c.x*(1.0f+float(i)*.37f));
        float2 d=float2(cos(angle),sin(angle));
        slope+=d*(fade*cos(k*dot(d,position.xz)-sqrt(9.81f*k)*a.w*a.x+float(i)*1.7f));
    }
    return normalize(float3(-slope.x,1.0f,-slope.y));
}
static float4 waterFoam(float3 color,float3 position,float3 eye,float sceneDistance,float surfaceDistance,
                        constant WorldWaterParams &water){
    float gap=sceneDistance-surfaceDistance;
    if(gap>1.0e8f||gap<0.0f)return float4(color,1.0f);
    float4 a=water.uniforms[0],look=water.uniforms[3];float clock=a.x*a.w;
    float edge=1.0f-smoothstep(0.0f,max(look.x,.0001f),gap);
    float broken=.5f+.5f*sin(dot(position.xz,float2(1.7f,2.3f))*2.0f+clock*1.5f)*
        sin(dot(position.xz,float2(-2.1f,1.3f))*1.6f-clock);
    float foam=smoothstep(.35f,.8f,edge*(.6f+.8f*broken))*look.y;
    float3 ray=normalize(position-eye);
    float facing=max(dot(ray,-float3(water.view[0].z,water.view[1].z,water.view[2].z)),.05f);
    float3 bottom=position+ray*(gap/facing);
    float web=sin(bottom.x*2.1f+sin(bottom.z*1.7f+clock))+
        sin(bottom.z*2.3f+sin(bottom.x*1.9f-clock*1.3f));
    float light=pow(1.0f-abs(web)*.5f,6.0f)*look.z*exp(-gap/max(look.w,.0001f));
    return float4(mix(color+float3(.85f,1.0f,.9f)*light,float3(.92f),foam),1.0f-foam);
}
#endif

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
    uint emissiveMap, occlusionMap, sceneLinear;
    uint mirrorPass;
    float2 reflectionFactors;
    float4 environment;
    float4 uvRow0,uvRow1;
    float4 billboardRight,billboardUp,billboardBack,billboardState;
    float4 mirrorTone;
};
struct WorldLighting {
    float4 fogColorDensity, fillDirection, fillColor;
    float4 pointAt[8], pointColor[8];
    uint pointCount;
    uint4 tiledGrid;
    float4 linearFog;
};
struct WorldShadowParams {
    float4x4 matrices[4];
    float4 factors[4], rects[4];
    float4 splits, viewDepthPlane, selection;
    uint4 info;
};
struct WorldVaryings {
    float4 clip [[position]];
    float3 location, normal;
    float2 uv;
    float4 tint;
};
vertex WorldVaryings worldVertex(uint index [[vertex_id]], uint instance [[instance_id]],
                                 const device float *geometry [[buffer(0)]], constant WorldParams &p [[buffer(1)]],
                                 constant float4x4 *bones [[buffer(2)]], const device float4x4 *matrices [[buffer(3)]],
                                 const device float4 *colors [[buffer(4)]]
#ifdef EGRET_METAL_VERTEX_HOOK
                                 ,constant float4* hookUniforms [[buffer(5)]]
#endif
#ifdef EGRET_METAL_WATER
                                 ,constant WorldWaterParams &water [[buffer(5)]]
#endif
                                 ) {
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
#ifdef EGRET_METAL_VERTEX_HOOK
    // Exact authored local inputs before UV transform and projection.
    world.xyz=customVertex(world.xyz,float3(v[0],v[1],v[2]),float3(v[3],v[4],v[5]),
        p.stride>=8?float2(v[6],v[7]):float2(0),p.tint?float4(v[13],v[14],v[15],v[16]):float4(1),hookUniforms);
#endif
#ifdef EGRET_METAL_WATER
    float2 slope;world.xyz+=waterWaves(world.xz,water,slope);
#endif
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
    // BIL1 uses the actual camera of the current color pass, including the
    // reflected camera when rendering into a reusable mirror. The original
    // resident mesh and each instance transform remain unchanged.
    if (p.billboardState.x > 0.5f) {
        float4 center=transform[3];
        float2 scale=float2(length(transform[0].xyz),length(transform[1].xyz));
        if(p.billboardState.z<0.5f)scale*=-dot(p.billboardBack.xyz,center.xyz-p.eye.xyz*center.w);
        float2 corner=float2(v[0],v[1])*scale;
        float c=cos(p.billboardState.y),s=sin(p.billboardState.y);
        float2 rotated=float2(c*corner.x-s*corner.y,s*corner.x+c*corner.y);
        world=float4(center.xyz+p.billboardRight.xyz*rotated.x+p.billboardUp.xyz*rotated.y,center.w);
        normal=p.billboardBack.xyz;
    }
    float4 clip = p.viewProjection * world;
    // The shared camera projects to GLES [-w,+w]. Metal clips depth at [0,+w].
    clip.z = (clip.z + clip.w) * 0.5;
    float4 tint = p.tint ? float4(v[13],v[14],v[15],v[16]) : float4(1);
    if (p.instanceColors) tint *= colors[instance];
    // Transform the shared UV0 in the vertex stage so all color/data samples,
    // normal derivatives and the shadow alpha test use the same authored UV.
    float2 uv=p.stride>=8?float2(v[6],v[7]):float2(0);
    if(p.uvRow0.w>0.5f){float3 logical=float3(uv,1);uv=float2(dot(p.uvRow0.xyz,logical),dot(p.uvRow1.xyz,logical));}
    return {clip,world.xyz,normal,uv,tint};
}
// A depth-only pass uses the exact color-pass cutout test. Opaque casters
// need no color output; masked fragments cannot write shadow depth.
fragment void worldShadowFragment(WorldVaryings in [[stage_in]],
    texture2d<float> baseMap [[texture(0)]], sampler uvSampler [[sampler(0)]], constant WorldParams &p [[buffer(1)]]) {
    if((p.materialModes&1) && baseMap.sample(uvSampler,in.uv).a*in.tint.a<p.alphaCutoff)discard_fragment();
}
static float shadowFactor(uint slot,float3 position,float3 n,constant WorldShadowParams &shadow,depth2d<float> depth) {
    float4 factors=shadow.factors[slot],rect=shadow.rects[slot];
    float4 clip=shadow.matrices[slot]*float4(position+n*factors.y,1);
    if(clip.w<=0.0f)return 1.0f;
    float3 at=clip.xyz/clip.w*.5f+.5f;
    if(any(at<0.0f)||any(at>1.0f))return 1.0f;
    // Metal's texture origin is top-left, while depth projection is GL.
    // Clamp all 3x3 comparison taps inside this tile, not the entire atlas.
    float2 uv=rect.xy+float2(at.x,1.0f-at.y)*rect.zw;
    constexpr sampler compareSampler(coord::normalized,address::clamp_to_edge,filter::linear,compare_func::less_equal);
    float radius=factors.z,lit=0;
    // Even a zero-radius comparison uses bilinear hardware filtering.
    // Protect adjacent atlas tiles by half a texel; the old full tile
    // retains its original clamp semantics.
    float margin=shadow.info.x==0?radius:max(radius,0.5f/float(depth.get_width()));
    float2 lower=rect.xy+margin,upper=rect.xy+rect.zw-margin;
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
        float2 tap=clamp(uv+float2(x,y)*radius,lower,upper);
        lit+=depth.sample_compare(compareSampler,tap,at.z-factors.x);
    }
    return lit/9.0f;
}
static float directionalVisibility(float3 position,float3 n,constant WorldShadowParams &shadow,depth2d<float> depth){
    if(shadow.info.x==2)return 1.0f; // A point atlas never attenuates the sun.
    if(shadow.info.x==0)return shadowFactor(0,position,n,shadow,depth);
    float viewDepth=dot(shadow.viewDepthPlane.xyz,position)+shadow.viewDepthPlane.w;
    uint count=shadow.info.y,cascade=0;
    for(uint i=0;i+1<count;i++)if(viewDepth>shadow.splits[i])cascade=i+1;
    float edge=shadow.splits[cascade];
    if(viewDepth>=edge)return 1.0f;
    float visible=shadowFactor(cascade,position,n,shadow,depth);
    // Match Egret Web's overlap into the following split, fading to
    // unshadowed beyond the final authored cascade distance.
    float blend=smoothstep(edge*(1.0f-shadow.selection.x),edge,viewDepth);
    if(blend>0.0f){
        float next=cascade+1<count?shadowFactor(cascade+1,position,n,shadow,depth):1.0f;
        visible=mix(visible,next,blend);
    }
    return visible;
}
static float pointVisibility(float3 fromLight,float3 position,float3 n,constant WorldShadowParams &shadow,depth2d<float> depth){
    const float k=0.5773502691896258f;
    float d0=dot(fromLight,float3(k,k,k)),d1=dot(fromLight,float3(-k,-k,k));
    float d2=dot(fromLight,float3(-k,k,-k)),d3=dot(fromLight,float3(k,-k,-k));
    uint face=0;float best=d0;
    // Strict comparison preserves Web's deterministic tetra face on ties.
    if(d1>best){best=d1;face=1;}
    if(d2>best){best=d2;face=2;}
    if(d3>best)face=3;
    return shadowFactor(face,position,n,shadow,depth);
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
                              texture2d<float> mirrorTexture [[texture(6)]], texturecube<float> environmentMap [[texture(7)]],
                              constant WorldParams &p [[buffer(1)]], constant WorldLighting &lights [[buffer(2)]],
                              constant WorldShadowParams &shadow [[buffer(3)]],
                              const device float4 *tiles [[buffer(4)]],
                              sampler baseSampler [[sampler(0)]], sampler metalSampler [[sampler(1)]],
                              sampler normalSampler [[sampler(2)]], sampler emissionSampler [[sampler(4)]],
                              sampler occlusionSampler [[sampler(5)]], sampler environmentSampler [[sampler(7)]]
#if defined(EGRET_METAL_FRAGMENT_HOOK) || defined(EGRET_METAL_NORMAL_HOOK)
                              ,constant float4 *hookUniforms [[buffer(5)]]
#endif
#ifdef EGRET_METAL_WATER
                              ,constant WorldWaterParams &water [[buffer(5)]],texture2d<float> opaqueColor [[texture(8)]],
                              depth2d<float> opaqueDepth [[texture(9)]]
#endif
#ifdef EGRET_METAL_THIN_TRANSMISSION
                              ,constant float4 &thinParams [[buffer(6)]],texture2d<float> thinColor [[texture(8)]]
#endif
                              ) {
    float4 texel = baseMap.sample(baseSampler, in.uv);
    float3 base = p.albedoRoughness.rgb * texel.rgb * in.tint.rgb;
    float alpha = texel.a * in.tint.a;
    if ((p.materialModes & 1) && alpha < p.alphaCutoff) discard_fragment();
    float3 result = base, reflected = float3(0.0f);
    float reflectionVisibility = 1.0f;
#ifdef EGRET_METAL_WATER
    float waterThrough=0.0f,sceneDistance=1.0e9f,surfaceDistance=0.0f;
    float3 passed=float3(0),waterTint=float3(0);
#endif
#ifdef EGRET_METAL_THIN_TRANSMISSION
    float thinThrough=0.0f;float3 thinPassed=float3(0),thinTint=float3(0);
#endif
    // Unlit still respects the material color, texture, vertex/instance color,
    // emission and the existing tone-mapping contract, but ignores the lights.
    if ((p.materialModes & 2) == 0) {
        float3 n = normalize(in.normal) * (front ? 1.0f : -1.0f);
        float2 factors = float2(p.albedoRoughness.w,p.metallic);
        if (p.metalMap) factors *= metalRough.sample(metalSampler,in.uv).gb;
        if (p.normalMap) {
            // GLES differentiates upwards in window coordinates. Metal's raster rows grow downwards.
            float2 a = dfdx(in.uv), b = -dfdy(in.uv);
            float3 x = cross(-dfdy(in.location),n), y = cross(n,dfdx(in.location));
            float3 tangent = x*a.x+y*b.x, bitangent = x*a.y+y*b.y;
            float magnitude = max(dot(tangent,tangent),dot(bitangent,bitangent));
            float3 texel = normalMap.sample(normalSampler,in.uv).xyz*2-1;
            if (magnitude > 0) {
                float2 xy = texel.xy*p.normalScale*rsqrt(magnitude);
                n = normalize(tangent*xy.x+bitangent*xy.y+n*texel.z);
            }
        }
#ifdef EGRET_METAL_NORMAL_HOOK
        n=normalize(customNormal(n,in.location,in.uv,hookUniforms));
#endif
        float metallic = factors.y;
        float3 view=normalize(p.eye.xyz-in.location);
        float roughness=clamp(factors.x,0.045f,1.0f);
#ifdef EGRET_METAL_WATER
        n=waterNormal(n,in.location,p.eye.xyz,water);
        // Snapshot pixels are stored top-left in Metal but the authoritative
        // original camera matrix and refraction offsets are bottom-left NDC.
        float2 pixelTop=in.clip.xy/float2(opaqueColor.get_width(),opaqueColor.get_height());
        float2 pixelUV=float2(pixelTop.x,1.0f-pixelTop.y);
        constexpr sampler depthNearest(coord::normalized,address::clamp_to_edge,filter::nearest);
        constexpr sampler colorLinear(coord::normalized,address::clamp_to_edge,filter::linear);
        float ndcDepth=opaqueDepth.sample(depthNearest,pixelTop)*2.0f-1.0f;
        float4 viewPoint=water.inverseProjection*float4(pixelUV*2.0f-1.0f,ndcDepth,1.0f);
        sceneDistance=abs(viewPoint.w)>1.0e-20f?-viewPoint.z/viewPoint.w:1.0e9f;
        surfaceDistance=-(water.view*float4(in.location,1.0f)).z;
        waterThrough=water.refraction.x*(1.0f-metallic)*(1.0f-(.04f+.96f*pow(1.0f-max(dot(n,view),0.0f),5.0f)));
        float3 bent=refract(-view,n,1.0f/max(water.refraction.y,1.0f));
        float4 here=p.viewProjection*float4(in.location,1.0f),there=p.viewProjection*float4(in.location+bent*water.refraction.z,1.0f);
        float2 at=pixelUV+(there.xy/max(there.w,.0001f)-here.xy/here.w)*.5f;
        float spread=roughness*roughness*.25f/max(here.w,1.0f);
        for(int i=0;i<12;i++){
            float turn=float(i)*2.399963f,reach=sqrt((float(i)+.5f)/12.0f)*spread;
            float2 uv=clamp(at+float2(cos(turn),sin(turn))*reach,float2(0),float2(1));
            passed+=opaqueColor.sample(colorLinear,float2(uv.x,1.0f-uv.y)).rgb;
        }
        passed/=12.0f;
        waterTint=base*pow(max(water.attenuation.xyz,float3(.0001f)),float3(max(sceneDistance-surfaceDistance,0.0f)/water.refraction.w));
        base*=1.0f-waterThrough;
#endif
#ifdef EGRET_METAL_THIN_TRANSMISSION
        // Exact admitted zero-thickness Standard transmission. The spiral's
        // vertical coordinate is inverted once into native top-left storage.
        thinThrough=thinParams.x*(1.0f-metallic)*(1.0f-(.04f+.96f*pow(1.0f-max(dot(n,view),0.0f),5.0f)));
        float2 pixelUV=in.clip.xy/thinParams.yz;
        float4 here=p.viewProjection*float4(in.location,1.0f);
        float spread=roughness*roughness*.25f/max(here.w,1.0f);
        constexpr sampler colorLinear(coord::normalized,address::clamp_to_edge,filter::linear);
        for(int i=0;i<12;i++){
            float turn=float(i)*2.399963f,reach=sqrt((float(i)+.5f)/12.0f)*spread;
            float2 uv=clamp(pixelUV+float2(cos(turn),-sin(turn))*reach,float2(0),float2(1));
            thinPassed+=thinColor.sample(colorLinear,uv).rgb;
        }
        thinPassed/=12.0f;thinTint=base;base*=1.0f-thinThrough;
#endif
        float3 diffuse = base * (1 - metallic);
        float occlusion = p.occlusionMap ? mix(1.0f,occlusionTexture.sample(occlusionSampler,in.uv).r,p.occlusionStrength) : 1.0f;
        // Occlusion attenuates indirect illumination only, not sun, fill or point light.
        float3 irradiance=p.ambient.xyz+mix(p.ground.xyz,p.sky.xyz,n.y*0.5+0.5);
        if(p.environment.x>0.0f)
            irradiance+=environmentMap.sample(environmentSampler,n,level(p.environment.y)).rgb*p.environment.x;
        result=diffuse*irradiance*occlusion;
        // Egret's Web PBR indirect lobe: roughness selects the prefiltered
        // cube level and the same analytical split-sum approximation scales
        // F0. Declared planar reflection takes the place of specular IBL.
        if(p.environment.x>0.0f&&p.environment.z==0.0f){
            float3 reflectedDirection=reflect(-view,n);
            float nv=max(dot(n,view),0.0f);
            float3 prefiltered=environmentMap.sample(environmentSampler,reflectedDirection,level(roughness*p.environment.y)).rgb*p.environment.x;
            float4 r=roughness*float4(-1.0f,-0.0275f,-0.572f,0.022f)+float4(1.0f,0.0425f,1.04f,-0.04f);
            float a004=min(r.x*r.x,exp2(-9.28f*nv))*r.x+r.y;
            float2 scaleBias=float2(-1.04f,1.04f)*a004+r.zw;
            float3 f0=mix(float3(0.04f),base,metallic);
            result+=prefiltered*(f0*scaleBias.x+scaleBias.y)*occlusion;
        }
        result+=directLight(base,diffuse,roughness,metallic,n,view,p.toSun.xyz,p.sun.xyz)*(p.shadowReceiver?directionalVisibility(in.location,n,shadow,shadowDepth):1.0f);
        result+=directLight(base,diffuse,roughness,metallic,n,view,lights.fillDirection.xyz,lights.fillColor.xyz);
        for (uint i=0;i<lights.pointCount;i++) {
            float3 delta=lights.pointAt[i].xyz-in.location;
            float distance=length(delta),range=lights.pointAt[i].w;
            float weight=range>0.0f?clamp(1.0f-pow(distance/range,4.0f),0.0f,1.0f):1.0f;
            float visible=p.shadowReceiver&&shadow.info.x==2&&i==shadow.info.z?
                pointVisibility(-delta,in.location,n,shadow,shadowDepth):1.0f;
            result+=directLight(base,diffuse,roughness,metallic,n,view,delta/max(distance,0.0001f),
                lights.pointColor[i].xyz*(weight*weight/max(distance*distance,0.0001f)))*visible;
        }
        if(lights.tiledGrid.w){
            uint2 at=min(uint2(in.clip.xy/float(lights.tiledGrid.z)),lights.tiledGrid.xy-1);
            uint2 head=uint2(tiles[512+at.y*lights.tiledGrid.x+at.x].xy);
            for(uint k=0;k<32 && k<head.y;k++){
                uint slot=head.x+k, index=uint(tiles[4608+slot/4][slot%4]);
                float4 point=tiles[index*2];float3 delta=point.xyz-in.location;
                float d=length(delta);if(d>=point.w)continue;
                float weight=clamp(1.0f-pow(d/point.w,4.0f),0.0f,1.0f);
                result+=directLight(base,diffuse,roughness,metallic,n,view,delta/max(d,0.0001f),tiles[index*2+1].rgb*(weight*weight/max(d*d,0.0001f)));
            }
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
    if (p.emissiveMap) emission *= emissionTexture.sample(emissionSampler,in.uv).rgb;
    result += emission;
#ifdef EGRET_METAL_WATER
    float4 foam=waterFoam(result,in.location,p.eye.xyz,sceneDistance,surfaceDistance,water);
    result=foam.rgb;waterThrough*=saturate(foam.a);
#endif
#ifdef EGRET_METAL_FRAGMENT_HOOK
    float4 customized=customSurface(float4(result,alpha*(p.blendOpacity<0.0f?1.0f:p.blendOpacity)),
        in.location,normalize(in.normal),in.uv,in.tint,p.eye.xyz,hookUniforms);
    result=customized.rgb;alpha=saturate(customized.a);
#endif
    if (p.fogEnabled && (lights.linearFog.z>0.0f || lights.fogColorDensity.w>0.0f)) {
        float3 delta=p.eye.xyz-in.location;
        float density=lights.fogColorDensity.w;
        reflectionVisibility=lights.linearFog.z>0.0f
            ? 1.0f-smoothstep(lights.linearFog.x,lights.linearFog.y,length(delta))
            : exp(-density*density*dot(delta,delta));
        result=mix(lights.fogColorDensity.xyz,result,reflectionVisibility);
    }
    float3 mapped=result;
    if(!p.sceneLinear&&(!p.mirrorPass||p.mirrorTone.x>.5f)){
        float3 exposed=result*(p.mirrorPass?p.mirrorTone.y:1.0f);
        if(p.mirrorPass&&p.mirrorTone.x>1.5f)mapped=exposed/(1.0f+exposed);
        else mapped=(exposed*(2.51f*exposed+.03f))/(exposed*(2.43f*exposed+.59f)+.14f);
    }
#ifdef EGRET_METAL_WATER
    mapped+=passed*waterTint*waterThrough*reflectionVisibility;
#endif
#ifdef EGRET_METAL_THIN_TRANSMISSION
    mapped+=thinPassed*thinTint*thinThrough*reflectionVisibility;
#endif
#ifdef EGRET_METAL_FRAGMENT_HOOK
    return float4(clamp(mapped + reflected * reflectionVisibility,0.0f,p.sceneLinear?65504.0f:1.0f),p.blendOpacity<0.0f?1.0f:alpha);
#else
    return float4(clamp(mapped + reflected * reflectionVisibility, 0.0f, p.sceneLinear ? 65504.0f : 1.0f), p.blendOpacity < 0.0f ? 1.0f : alpha * p.blendOpacity);
#endif
}

// SKY1 uses the same inverse OpenGL-style view projection as the existing
// engine sky shader; Metal's far clip depth is 1. The background shares IBL.
struct WorldSkyParams { float4x4 inverseViewProjection; float4 output; };
struct WorldSkyVaryings { float4 position [[position]]; float3 direction; };
vertex WorldSkyVaryings worldSkyVertex(uint vertexID [[vertex_id]],constant WorldSkyParams& p [[buffer(0)]]) {
    float2 corner=float2(float((vertexID<<1)&2u),float(vertexID&2u))*2.0f-1.0f;
    float4 farPoint=p.inverseViewProjection*float4(corner,1.0f,1.0f);
    float4 nearPoint=p.inverseViewProjection*float4(corner,-1.0f,1.0f);
    return {float4(corner,1.0f,1.0f),farPoint.xyz/farPoint.w-nearPoint.xyz/nearPoint.w};
}
fragment float4 worldSkyFragment(WorldSkyVaryings in [[stage_in]],constant WorldSkyParams& p [[buffer(0)]],
                                texturecube<float> environment [[texture(7)]],sampler cubeSampler [[sampler(7)]]) {
    float3 color=environment.sample(cubeSampler,normalize(in.direction)).rgb*p.output.x*p.output.z;
    if(p.output.y>1.5f)color=(color*(2.51f*color+0.03f))/(color*(2.43f*color+0.59f)+0.14f);
    else if(p.output.y>0.5f)color=color/(1.0f+color);
    // Hardware encodes the sRGB target once; an HDR target retains linear values.
    return float4(clamp(color,0.0f,1.0f),1.0f);
}

struct PostVaryings { float4 position [[position]]; float2 at; };
struct PostDownParams { float4 bloom; uint extract; };
struct PostAoParams { float4x4 inverseProjection; float4 ao; float2 texel; };
struct PostParams { float4 grading; float2 finish; uint levels, encodeDisplay; float2 texel; uint aoEnabled,padding; };

vertex PostVaryings worldPostVertex(uint vertexID [[vertex_id]]) {
    float2 p=vertexID==0?float2(-1,-1):vertexID==1?float2(3,-1):float2(-1,3);
    // Metal texture rows begin at the top; convert clip space once here.
    return {float4(p,0,1),float2(p.x*.5f+.5f,.5f-p.y*.5f)};
}
// Depth values are stored in [0,1], while the camera projection uses [-1,1].
// Metal's top-down rows invert the vertical coordinate and derivative.
static float worldRawDepth(depth2d<float> depth,float2 uv){
    constexpr sampler nearestMap(coord::normalized,address::clamp_to_edge,filter::nearest);
    float2 size=float2(depth.get_width(),depth.get_height());
    float2 pixel=clamp(floor(uv*size),float2(0),size-1.0f)+.5f;
    return depth.sample(nearestMap,pixel/size);
}
static float3 worldUnproject(constant PostAoParams &p,float2 uv,float d){
    float4 v=p.inverseProjection*float4(uv.x*2.0f-1.0f,1.0f-uv.y*2.0f,d*2.0f-1.0f,1.0f);return v.xyz/v.w;
}
fragment float4 worldPostAo(PostVaryings in [[stage_in]],depth2d<float> depth [[texture(0)]],constant PostAoParams &params [[buffer(0)]]){
    float2 at=in.at;float d=worldRawDepth(depth,at);float3 p=worldUnproject(params,at,d);
    float3 n=normalize(cross(dfdx(p),-dfdy(p)));
    float noise=fract(52.9829189f*fract(dot(in.position.xy,float2(.06711056f,.00583715f))))*6.2831853f;
    float2 t=params.texel;
    float2 stepUV=float2(length(worldUnproject(params,at+float2(t.x,0),d)-p),length(worldUnproject(params,at+float2(0,t.y),d)-p));
    float2 radiusUv=params.ao.x*t/max(stepUV,float2(.000001f));float occ=0.0f,reach=params.ao.x*params.ao.x;
    for(int i=0;i<12;i++){
        float angle=noise+float(i)*2.399963f;float2 uv=at+float2(cos(angle),-sin(angle))*((float(i)+.5f)/12.0f)*radiusUv;
        float3 v=worldUnproject(params,uv,worldRawDepth(depth,uv))-p;float d2=dot(v,v);
        occ+=max(dot(n,v)*rsqrt(d2+.000001f)-params.ao.z,0.0f)/(1.0f+d2/reach)*step(d2,reach*4.0f);
    }
    float open=clamp(1.0f-params.ao.y*occ/12.0f*2.5f,0.0f,1.0f);if(d>=.99999f)open=1.0f;return float4(float3(open),1);
}
// Same five-tap filter and relative soft knee as the engine's World3D post3D.ts.
fragment float4 worldPostDown(PostVaryings in [[stage_in]], texture2d<float> source [[texture(0)]],
                             constant PostDownParams &p [[buffer(0)]]) {
    constexpr sampler linearMap(coord::normalized,address::clamp_to_edge,filter::linear);
    float2 stepUV=1.0f/float2(source.get_width(),source.get_height());
    float2 at=in.at;
    float3 c=source.sample(linearMap,at).rgb*4.0f;
    c+=source.sample(linearMap,at+stepUV).rgb+source.sample(linearMap,at-stepUV).rgb;
    c+=source.sample(linearMap,at+float2(stepUV.x,-stepUV.y)).rgb+
       source.sample(linearMap,at+float2(-stepUV.x,stepUV.y)).rgb;
    c*=.125f;
    if(p.extract){
        c=min(c,float3(64.0f));
        float brightness=max(c.r,max(c.g,c.b)),knee=p.bloom.x*p.bloom.y;
        float soft=clamp(brightness-p.bloom.x+knee,0.0f,2.0f*knee);
        soft=soft*soft/(4.0f*knee+.0001f);
        c*=max(soft,brightness-p.bloom.x)/max(brightness,.0001f);
    }
    return float4(c,1);
}
// Upsample each already blurred level into the next larger one, with ONE/ONE.
fragment float4 worldPostUp(PostVaryings in [[stage_in]], texture2d<float> source [[texture(0)]]) {
    constexpr sampler linearMap(coord::normalized,address::clamp_to_edge,filter::linear);
    float2 h=1.0f/float2(source.get_width(),source.get_height()),at=in.at;
    float3 c=source.sample(linearMap,at+float2(-2.0f*h.x,0)).rgb+
      source.sample(linearMap,at+float2(2.0f*h.x,0)).rgb+
      source.sample(linearMap,at+float2(0,2.0f*h.y)).rgb+
      source.sample(linearMap,at+float2(0,-2.0f*h.y)).rgb;
    c+=2.0f*(source.sample(linearMap,at+float2(-h.x,h.y)).rgb+
      source.sample(linearMap,at+h).rgb+source.sample(linearMap,at+float2(h.x,-h.y)).rgb+
      source.sample(linearMap,at-h).rgb);
    return float4(c/12.0f,1);
}
static float postLuminance(float3 c){return dot(c,float3(.2126f,.7152f,.0722f));}
static float3 postAces(float3 c){
    return clamp(c*(2.51f*c+.03f)/(c*(2.43f*c+.59f)+.14f),0.0f,1.0f);
}
static float3 postEncode(float3 c) {
    return mix(c*12.92f,1.055f*pow(c,float3(1.0f/2.4f))-.055f,step(float3(.0031308f),c));
}
static float3 postDecode(float3 c) {
    return mix(c/12.92f,pow((c+.055f)/1.055f,float3(2.4f)),step(float3(.04045f),c));
}
#ifdef EGRET_METAL_POST_HOOK
struct PostHookParams {float4x4 inverseProjection;float4 uniforms[4];};
// Authored custom post uses the browser World3D bottom-left UV convention,
// while actual Metal storage is top-left. Both helpers sample the immutable
// lit scene/depth, never the target currently receiving the result.
static float3 sceneColor(texture2d<float> scene,float2 uv){
    constexpr sampler linearMap(coord::normalized,address::clamp_to_edge,filter::linear);
    return scene.sample(linearMap,float2(uv.x,1.0f-uv.y)).rgb;
}
static float sceneDepth(depth2d<float> depth,float2 uv,constant float4x4 &inverseProjection){
    float d=worldRawDepth(depth,float2(uv.x,1.0f-uv.y));
    float4 v=inverseProjection*float4(uv*2.0f-1.0f,d*2.0f-1.0f,1.0f);
    return -v.z/v.w;
}
/* EGRET_METAL_POST_SOURCE */
#endif
fragment float4 worldPostCompose(PostVaryings in [[stage_in]], texture2d<float> source [[texture(0)]],
                                texture2d<float> bloom [[texture(1)]], texture2d<float> ao [[texture(2)]], constant PostParams &p [[buffer(0)]]
#ifdef EGRET_METAL_POST_HOOK
                                ,depth2d<float> depth [[texture(3)]],constant PostHookParams &custom [[buffer(1)]]
#endif
                                ) {
    constexpr sampler linearMap(coord::normalized,address::clamp_to_edge,filter::linear);
    float2 at=in.at;
    float4 scene=source.sample(linearMap,at);
    float3 c=scene.rgb;
    if(p.aoEnabled){float2 t=p.texel*1.5f;c*=.2f*(ao.sample(linearMap,at).r+ao.sample(linearMap,at+t).r+ao.sample(linearMap,at-t).r+ao.sample(linearMap,at+float2(t.x,-t.y)).r+ao.sample(linearMap,at+float2(-t.x,t.y)).r);}
    if(p.levels>0)c+=bloom.sample(linearMap,at).rgb*(p.finish.y/float(p.levels));
#ifdef EGRET_METAL_POST_HOOK
    c=customPost(c,float2(at.x,1.0f-at.y),custom.uniforms,source,depth,custom.inverseProjection);
#endif
    c=postAces(c*p.grading.x*p.grading.z);
    c=mix(float3(postLuminance(c)),c,p.finish.x);
    c=(c-.18f)*p.grading.w+.18f;
    c*=1.0f-p.grading.y*smoothstep(.3f,.75f,length(at-.5f));
    c=clamp(c,0.0f,1.0f);
    // FXAA needs an explicitly display-encoded, ordinary UNORM intermediate.
    // Without it, the final sRGB attachment encodes the linear result itself.
    return float4(p.encodeDisplay?postEncode(c):c,scene.a);
}
static float fxaaLuminance(float3 c){return dot(c,float3(.299f,.587f,.114f));}
fragment float4 worldPostFxaa(PostVaryings in [[stage_in]], texture2d<float> source [[texture(0)]]) {
    constexpr sampler linearMap(coord::normalized,address::clamp_to_edge,filter::linear);
    float2 at=in.at,t=1.0f/float2(source.get_width(),source.get_height());
    float4 middle=source.sample(linearMap,at);
    float nw=fxaaLuminance(source.sample(linearMap,at+float2(-t.x,-t.y)).rgb),
          ne=fxaaLuminance(source.sample(linearMap,at+float2(t.x,-t.y)).rgb);
    float sw=fxaaLuminance(source.sample(linearMap,at+float2(-t.x,t.y)).rgb),
          se=fxaaLuminance(source.sample(linearMap,at+t).rgb),m=fxaaLuminance(middle.rgb);
    float low=min(m,min(min(nw,ne),min(sw,se))),high=max(m,max(max(nw,ne),max(sw,se)));
    float3 result=middle.rgb;
    if(high-low>max(.0312f,high*.125f)){
        float2 dir=float2(-((nw+ne)-(sw+se)),(nw+sw)-(ne+se));
        float reduce=max((nw+ne+sw+se)*.03125f,.0078125f);
        dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+reduce),float2(-8),float2(8))*t;
        float3 a=.5f*(source.sample(linearMap,at+dir*(1.0f/3.0f-.5f)).rgb+
                    source.sample(linearMap,at+dir*(2.0f/3.0f-.5f)).rgb);
        float3 b=a*.5f+.25f*(source.sample(linearMap,at-dir*.5f).rgb+source.sample(linearMap,at+dir*.5f).rgb);
        float lb=fxaaLuminance(b);result=lb<low||lb>high?a:b;
    }
    // The target encodes sRGB; do not double encode the intermediate.
    return float4(postDecode(result),middle.a);
}
