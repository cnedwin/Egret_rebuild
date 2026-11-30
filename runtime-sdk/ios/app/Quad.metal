// SPDX-License-Identifier: Apache-2.0
#include <metal_stdlib>
using namespace metal;

// The owning Metal vertex descriptor maps the unchanged 20-byte Rust record
// to native attributes. Color is normalized during fixed-function fetch.
struct QuadVertex { float2 position [[attribute(0)]]; float2 uv [[attribute(1)]]; float4 color [[attribute(2)]]; };
struct VertexOut { float4 position [[position]]; float u [[center_no_perspective]]; float v [[center_no_perspective]]; float4 color; };
struct DrawParams { float4 region; float opacity,padding; float2 pageSize; };
float3 linearRGB(float3 code) {
    return select(code / 12.92, pow((code + 0.055) / 1.055, float3(2.4)), code > 0.04045);
}
vertex VertexOut quadVertex(QuadVertex attributes [[stage_in]],
                            constant float2 &size [[buffer(1)]]) {
    float2 position = attributes.position / size;
    return {float4(2.0 * position.x - 1.0, 1.0 - 2.0 * position.y, 0.0, 1.0),
            attributes.uv.x,attributes.uv.y,attributes.color};
}
// Test-only path: isolate varying interpolation from texture lookup.
fragment float4 quadUvProbeFragment(VertexOut in [[stage_in]]) {
    return float4(in.u,in.v,0,1);
}
kernel void quadUvReadProbe(texture2d<float,access::read> source [[texture(0)]],device float4 *out [[buffer(0)]],
                            constant uint2 &size [[buffer(1)]],uint2 at [[thread_position_in_grid]]) {
    if(all(at<size))out[at.y*size.x+at.x]=source.read(at);
}
// Diagnostic: raw 20-byte VBO transfer, independent of vertex fetch.
kernel void quadRawVertexReadProbe(const device uint *source [[buffer(0)]],device uint *out [[buffer(1)]],
                                   constant uint &wordCount [[buffer(2)]],uint at [[thread_position_in_grid]]) {
    if(at<wordCount)out[at]=source[at];
}
// Address the exact clamped level-zero texel through a normalized nearest
// sampler. The dimensions come from the bound MTLTexture, not a shader query.
float4 exactPageTexel(texture2d<float> page,int2 at,float2 size){
    constexpr sampler nearest(coord::normalized,address::clamp_to_edge,filter::nearest);
    return page.sample(nearest,(float2(at)+0.5f)/size,level(0.0f));
}
// Produce the same four straight-alpha endpoint texels without CPU upload.
// RGBA8Unorm deliberately isolates source format from the sRGB uploaded page.
kernel void pixelPatternProbe(texture2d<float,access::write> page [[texture(0)]],uint2 at [[thread_position_in_grid]]) {
    if(any(at>=uint2(2)))return;
    float4 value=at.y==0?(at.x==0?float4(1,0,0,1):float4(0,1,0,128.0f/255.0f)):
                         (at.x==0?float4(0,0,1,1):float4(1,1,1,0));
    page.write(value,at);
}
// Three procedural-triangle controls deliberately share no vertex attributes
// or interpolated varyings. Physical position alone selects the known source.
fragment float4 pixelRampProbe(float4 position [[position]],constant float4 &sizes [[buffer(0)]]) {
    float2 uv=position.xy/sizes.xy;
    return float4(uv.x,uv.y,uv.x,1.0f);
}
fragment float4 pixelReadProbe(float4 position [[position]],constant float4 &sizes [[buffer(0)]],
                              texture2d<float,access::read> page [[texture(0)]]) {
    uint2 at=uint2(clamp(floor(position.xy/sizes.xy*sizes.zw),float2(0),sizes.zw-1.0f));
    return page.read(at);
}
fragment float4 pixelNearestProbe(float4 position [[position]],constant float4 &sizes [[buffer(0)]],
                                 texture2d<float> page [[texture(0)]]) {
    int2 at=int2(clamp(floor(position.xy/sizes.xy*sizes.zw),float2(0),sizes.zw-1.0f));
    return exactPageTexel(page,at,sizes.zw);
}
fragment float4 quadFragment(VertexOut in [[stage_in]], texture2d<float> page [[texture(0)]],
                             constant DrawParams &draw [[buffer(0)]]) {
    float2 size = draw.pageSize;
    int2 first = int2(round(draw.region.xy * size));
    int2 last = int2(round(draw.region.zw * size)) - 1;
    int2 texel = clamp(int2(floor(float2(in.u,in.v) * size)), first, last);
    float4 sample = exactPageTexel(page,texel,size);
    float a = draw.opacity * in.color.a * sample.a;
    return float4(sample.rgb * linearRGB(in.color.rgb) * a, a);
}

struct ProjectVertexOut { float4 position [[position]]; float u [[center_no_perspective]]; float v [[center_no_perspective]]; float4 tint; float4 light; };
struct ProjectDraw { float4 region; int4 logicalTrim; float opacity; int turn; uint linearFilter,codedOutput;float2 pageSize,reserved; };
struct AffineClip { float inverse[6],rect[4]; };
struct ClipParams { uint count; float logicalScale[2]; AffineClip clips[8]; };

static bool insideAffineClips(float2 pixel,constant ClipParams &params){
    // Fragment position is the physical pixel center in Metal's top-left
    // coordinate system. Convert to logical stage before inverting each clip.
    float2 stage=pixel*float2(params.logicalScale[0],params.logicalScale[1]);
    for(uint i=0;i<params.count&&i<8;i++){
        constant AffineClip &clip=params.clips[i];
        float2 local=float2(clip.inverse[0]*stage.x+clip.inverse[2]*stage.y+clip.inverse[4],
                            clip.inverse[1]*stage.x+clip.inverse[3]*stage.y+clip.inverse[5])
                     -float2(clip.rect[0],clip.rect[1]);
        float2 extent=float2(clip.rect[2],clip.rect[3]);
        // A conjunction also refuses non-finite results and preserves the
        // half-open rectangle's exact right and lower boundaries.
        if(!all(local>=0.0f)||!all(local<extent))return false;
    }
    return true;
}

vertex ProjectVertexOut projectVertex(QuadVertex attributes [[stage_in]],uint id [[vertex_id]],
                                      constant float2 &size [[buffer(1)]], const device float4 *lights [[buffer(2)]],
                                      constant uint &lit [[buffer(3)]]) {
    float2 p = attributes.position / size;
    return {float4(2*p.x-1, 1-2*p.y, 0, 1),attributes.uv.x,attributes.uv.y,attributes.color,lights[lit ? id : 0]};
}

float3 displayRGB(float3 linear) {
    return select(12.92*linear,1.055*pow(linear,float3(1.0/2.4))-0.055,linear>0.0031308);
}

// Shared canonical encoded-byte premultiplication before blending in linear space.
float4 canonicalProjectTexel(float4 sample,const device uchar *codes){
    if(sample.a==1)return sample;
    if(sample.a==0)return 0;
    uint3 straight=uint3(round(saturate(displayRGB(sample.rgb))*255));
    uint row=uint(round(sample.a*255))*256;
    float3 premultiplied=float3(codes[row+straight.r],codes[row+straight.g],codes[row+straight.b])/255;
    return float4(linearRGB(premultiplied),sample.a);
}

float4 projectTap(texture2d<float> page, int2 at, int2 lo, int2 end, constant ProjectDraw &d,
                  const device uchar *codes) {
    if (d.turn >= 0) {
        int2 local = clamp(at, int2(0), d.logicalTrim.xy-1) - d.logicalTrim.zw;
        int2 packedSize = end-lo;
        int2 extent = (d.turn & 1) ? packedSize.yx : packedSize;
        if (any(local < 0) || any(local >= extent)) return 0;
        if (d.turn == 1) at = int2(extent.y-1-local.y, local.x);
        else if (d.turn == 2) at = extent-1-local;
        else if (d.turn == 3) at = int2(local.y, extent.x-1-local.x);
        else at = local;
        at += lo;
    } else {
        at = clamp(at, lo, end-1);
    }
    // Pages also feed the baseline quad and World pipelines, which require straight sRGB.
    // Apply the shared Android canonical byte table before blending or mixing translucent taps.
    return canonicalProjectTexel(exactPageTexel(page,at,d.pageSize),codes);
}

fragment float4 projectFragment(ProjectVertexOut in [[stage_in]], texture2d<float> page [[texture(0)]],
                                constant ProjectDraw &draw [[buffer(0)]], const device uchar *codes [[buffer(1)]],
                                constant ClipParams &clips [[buffer(2)]]) {
    if(clips.count&&!insideAffineClips(in.position.xy,clips))discard_fragment();
    float2 size = draw.pageSize;
    int2 lo = int2(round(draw.region.xy*size)), end = int2(round(draw.region.zw*size));
    float2 q = float2(in.u,in.v) * (draw.turn >= 0 ? float2(draw.logicalTrim.xy) : size);
    float4 c;
    if (draw.linearFilter) {
        float2 p = q-0.5, w = fract(p);
        int2 at = int2(floor(p));
        c = mix(mix(projectTap(page,at,lo,end,draw,codes),projectTap(page,at+int2(1,0),lo,end,draw,codes),w.x),
                mix(projectTap(page,at+int2(0,1),lo,end,draw,codes),projectTap(page,at+1,lo,end,draw,codes),w.x), w.y);
    } else {
        c = projectTap(page,int2(floor(q)),lo,end,draw,codes);
    }
    float4 value=float4(c.rgb*linearRGB(in.tint.rgb)*in.light.rgb,c.a)*(draw.opacity*in.tint.a*in.light.a);
    // Match the browser's encoded blend recipe after ordinary linear tint,
    // before the GPU's normal source-over blend in a non-sRGB color target.
    if(draw.codedOutput){
        float a=saturate(value.a);
        return float4(a>0?a*displayRGB(saturate(value.rgb/a)):float3(0),a);
    }
    return value;
}

struct ProjectTintOut { float4 position [[position]]; float u [[center_no_perspective]]; float v [[center_no_perspective]]; float4 tint; float4 light; float3 dark; };
// The optional dark lane is tightly packed as the shared Rust 12-byte RGB.
vertex ProjectTintOut projectTintVertex(QuadVertex attributes [[stage_in]],uint id [[vertex_id]],
                                        constant float2 &size [[buffer(1)]], const device float4 *lights [[buffer(2)]],
                                        constant uint &lit [[buffer(3)]], const device packed_float3 *darks [[buffer(4)]],
                                        constant uint &hasDark [[buffer(5)]]) {
    float2 p=attributes.position/size;
    return {float4(2*p.x-1,1-2*p.y,0,1),attributes.uv.x,attributes.uv.y,attributes.color,lights[lit?id:0],float3(darks[hasDark?id:0])};
}
struct ProjectTint { float light[4],dark[3]; };
fragment float4 projectTintFragment(ProjectTintOut in [[stage_in]], texture2d<float> page [[texture(0)]],
    constant ProjectDraw &draw [[buffer(0)]], const device uchar *codes [[buffer(1)]],
    constant ClipParams &clips [[buffer(2)]],constant ProjectTint &tint [[buffer(3)]]) {
    if(clips.count&&!insideAffineClips(in.position.xy,clips))discard_fragment();
    float2 size=draw.pageSize;
    int2 lo=int2(round(draw.region.xy*size)),end=int2(round(draw.region.zw*size));
    float2 q=float2(in.u,in.v)*(draw.turn>=0?float2(draw.logicalTrim.xy):size);
    float4 c;
    if(draw.linearFilter){
        float2 p=q-0.5,w=fract(p);int2 at=int2(floor(p));
        c=mix(mix(projectTap(page,at,lo,end,draw,codes),projectTap(page,at+int2(1,0),lo,end,draw,codes),w.x),
              mix(projectTap(page,at+int2(0,1),lo,end,draw,codes),projectTap(page,at+1,lo,end,draw,codes),w.x),w.y);
    }else c=projectTap(page,int2(floor(q)),lo,end,draw,codes);
    // The identical shared two-color recipe used by the GLES and Web paths.
    float a=saturate(c.a);float3 p=clamp(c.rgb,float3(0.0f),float3(a));
    float3 v=p*(linearRGB(in.tint.rgb)*in.light.rgb)+(a-p)*in.dark;
    float factor=draw.opacity*in.tint.a*in.light.a*tint.light[3];
    float3 light=float3(tint.light[0],tint.light[1],tint.light[2]);
    float3 dark=float3(tint.dark[0],tint.dark[1],tint.dark[2]);
    return float4(factor*(v*light+(a-v)*dark),factor*a);
}

vertex float4 filterVertex(uint id [[vertex_id]]) {
    float2 p = id == 0 ? float2(-1,-1) : (id == 1 ? float2(3,-1) : float2(-1,3));
    return float4(p,0,1);
}

fragment float4 codedUiResolve(float4 position [[position]],texture2d<float,access::read> hud [[texture(0)]],
    texture2d<float,access::read> world [[texture(1)]],constant uint &hasWorld [[buffer(0)]]){
    uint2 at=uint2(position.xy);
    float4 ui=hud.read(at);
    float alpha=saturate(ui.a);float3 code=clamp(ui.rgb,float3(0),float3(alpha));
    // The readable world plane is sRGB; sampling returns its linear value.
    // Composite the HUD canvas' actual encoded PMA over encoded world, then
    // decode only because the final Metal drawable writes sRGB again.
    if(hasWorld)code+=displayRGB(saturate(world.read(at).rgb))*(1-alpha);
    return float4(linearRGB(saturate(code)),1);
}

// The scalar layout mirrors FilterParams in MetalProject2D.m.
struct FilterParams {
    int operation, radius, dx, dy;
    uint hasMatrix, hasGlow, inner, knockout, outline, glowRGB;
    float strength, alpha, matrix[20];
    uint hasMask;
    float maskInverse[6], maskRect[4], logicalScale[2];
};
float4 readOrZero(texture2d<float,access::read> page, int2 at) {
    if (any(at < 0) || any(at >= int2(page.get_width(),page.get_height()))) return 0;
    return page.read(uint2(at));
}
float spreadAlpha(texture2d<float,access::read> page, int2 at, int2 axis, constant FilterParams &p) {
    float sum = 0;
    for (int i=-p.radius; i<=p.radius; ++i) {
        float a = readOrZero(page,at+i*axis).a;
        sum = p.outline ? max(sum,a) : sum+a;
    }
    return p.outline ? sum : sum/float(2*p.radius+1);
}
fragment float4 filterFragment(float4 position [[position]], texture2d<float,access::read> content [[texture(0)]],
                               texture2d<float,access::read> spread [[texture(1)]], texture2d<float,access::read> mask [[texture(2)]],
                               constant FilterParams &p [[buffer(0)]],constant ClipParams &clips [[buffer(2)]]) {
    int2 at = int2(position.xy);
    if (p.operation < 2) {
        int2 axis = p.operation == 0 ? int2(1,0) : int2(0,1);
        float4 sum = 0;
        for (int i=-p.radius; i<=p.radius; ++i) sum += readOrZero(content,at+i*axis);
        return sum/float(2*p.radius+1);
    }
    if (p.operation == 2)
        return float4(0,0,0,spreadAlpha(content,at-int2(p.dx,p.dy),int2(1,0),p));
    // The offscreen effect has already sampled its complete unmodified
    // inputs. Clip only the final composite, including blur/glow and mask.
    if(clips.count&&!insideAffineClips(position.xy,clips))discard_fragment();
    float4 c = content.read(uint2(at));
    if (p.hasMatrix) {
        float4 straight = float4(c.a>0 ? displayRGB(saturate(c.rgb/c.a)) : float3(0),c.a);
        float4 result;
        for (int row=0; row<4; ++row) {
            constant float *m = &p.matrix[row*5];
            result[row] = saturate(dot(float4(m[0],m[1],m[2],m[3]),straight)+m[4]/255);
        }
        c = float4(linearRGB(result.rgb)*result.a,result.a);
    }
    if (p.hasGlow) {
        float halo = spreadAlpha(spread,at,int2(0,1),p);
        float3 glow = linearRGB(float3((p.glowRGB>>16)&255,(p.glowRGB>>8)&255,p.glowRGB&255)/255);
        if (p.inner) {
            float k = saturate((1-halo)*p.strength)*p.alpha;
            c = p.knockout ? float4(glow,1)*k*c.a : float4(mix(c.rgb,glow*c.a,k),c.a);
        } else {
            float k = (p.outline ? halo : saturate(halo*p.strength))*p.alpha;
            float4 edge = float4(glow,1)*k*(1-c.a);
            c = p.knockout ? edge : c+edge;
        }
    }
    // Sample only when compositing the completed filter. The mask is a
    // top-left resident alpha image, not another blurred or colored target.
    if (p.hasMask) {
        float2 stage = position.xy * float2(p.logicalScale[0],p.logicalScale[1]);
        float2 local = float2(p.maskInverse[0]*stage.x+p.maskInverse[2]*stage.y+p.maskInverse[4],
                             p.maskInverse[1]*stage.x+p.maskInverse[3]*stage.y+p.maskInverse[5])
                     - float2(p.maskRect[0],p.maskRect[1]);
        float2 extent = float2(p.maskRect[2],p.maskRect[3]);
        // Check the half-open bounds before dividing; nonfinite intermediate
        // coordinates must also yield zero rather than an invalid texel index.
        if (!all(local >= 0.0) || !all(local < extent)) return float4(0.0);
        float2 uv = local/extent;
        uint2 size = uint2(mask.get_width(),mask.get_height());
        uint2 texel = min(uint2(floor(uv*float2(size))),size-1u);
        c *= mask.read(texel).a;
    }
    return c;
}

// The retained texture already stores linear-premultiplied color in an
// sRGB attachment. Sampling recovers it directly; never upload/read it back.
struct LayerParams {float4 rectangle,bounds,multiply,add;float2 viewport;uint hasEffect,reserved;float2 sourceSize,padding;};
struct LayerVertexOut {float4 position [[position]];};
vertex LayerVertexOut retainedLayerVertex(uint index [[vertex_id]],constant LayerParams &params [[buffer(0)]]){
    constexpr float2 corners[6]={float2(0,0),float2(0,1),float2(1,0),float2(1,0),float2(0,1),float2(1,1)};
    float2 corner=corners[index];
    float2 at=(params.rectangle.xy+params.rectangle.zw*corner)/params.viewport;
    // Metal target rows and draw destinations both start at the top.
    return {float4(at.x*2-1,1-at.y*2,0,1)};
}
fragment float4 retainedLayerFragment(LayerVertexOut in [[stage_in]],texture2d<float> layer [[texture(0)]],
    constant LayerParams &params [[buffer(0)]]){
    // Use the same exact physical pixel-center recipe as GLES. Metal target
    // rows already start at the top: unlike GLES no source Y inversion is
    // needed. Select an integer texel and sample its exact center at LOD0.
    float2 size=params.sourceSize;
    float2 uv=(in.position.xy-params.rectangle.xy)/params.rectangle.zw;
    int2 at=int2(clamp(floor(uv*size),float2(0),size-1.0f));
    float4 color=exactPageTexel(layer,at,size);
    if(params.hasEffect&&all(in.position.xy>=params.bounds.xy)&&all(in.position.xy<params.bounds.zw)){
        // Same bounded linear light operation and half-open pixel-center
        // bounds as Egret Web; coverage must not change.
        color.rgb=min(color.rgb*params.multiply.rgb+color.a*params.add.rgb,float3(color.a));
    }
    return color;
}
