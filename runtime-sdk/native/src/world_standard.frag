// SPDX-License-Identifier: Apache-2.0
precision highp float;
in highp vec3 worldPosition;
in highp vec3 worldNormal;
uniform vec3 eye, toSun, sun, sky, ground, ambient;
uniform vec3 albedo;
in highp vec2 uv;
uniform highp sampler2D baseMap;
uniform bool hasMap;
// Negative opacity means an opaque or cutout draw. A nonnegative cutoff consumes texture and vertex alpha.
uniform float blendOpacity;
uniform vec2 materialMode; // alpha cutoff (-1 disables), unlit (0 or 1)
uniform mat4 viewProjection;
uniform bool egretMirrorPass;
uniform vec2 egretMirrorTone; // 0=none, 1=ACES, 2=Reinhard; exposure
uniform bool egretLinearScene;
uniform vec2 egretReflection;
uniform highp sampler2D egretReflectionMap;
uniform highp samplerCube environmentMap;
uniform vec3 environmentParams; // intensity, highest mip, specular admission
#ifdef EGRET_SKIN_FRAME
in highp vec4 tint;
uniform highp sampler2D metalRoughMap, normalMap;
uniform bool hasMetalRough, hasNormal;
uniform vec2 normalScale;
uniform vec3 emissive;
uniform highp sampler2D emissiveMap, occlusionMap;
uniform bool hasEmissiveMap, hasOcclusionMap;
uniform float occlusionStrength;

// The source GLB has no tangents. Derive the same cotangent frame as the
// browser material, with a finite fallback for a degenerate UV chart.
vec3 mappedNormal(vec3 n) {
    vec2 a = dFdx(uv), b = dFdy(uv);
    vec3 x = cross(dFdy(worldPosition), n), y = cross(n, dFdx(worldPosition));
    vec3 t = x * a.x + y * b.x, bitangent = x * a.y + y * b.y;
    float length2 = max(dot(t,t), dot(bitangent,bitangent));
    if (length2 == 0.0) return n;
    vec3 sampleNormal = texture(normalMap, uv).xyz * 2.0 - 1.0;
    // The frame lies the same way from either side, where a bump seen from behind is a dent.
    vec2 xy = sampleNormal.xy * normalScale * inversesqrt(length2) * (gl_FrontFacing ? 1.0 : -1.0);
    return normalize(t * xy.x + bitangent * xy.y + n * sampleNormal.z);
}
#endif
uniform vec2 surface; // roughness, metallic
out vec4 pixel;


#ifdef EGRET_LIT_FRAME
uniform vec3 fillDirection, fillColor, fogColor;
uniform float fogDensity;
uniform vec2 fogRange; // FOG2 near/far, zero means legacy/disabled.
uniform int pointCount;
uniform vec4 pointAt[8];
uniform vec3 pointColor[8];
// Physical viewport tile table: x/y tile count, tile size, overflow point count.
uniform vec4 tiledGrid;
uniform highp sampler2D tiledLights;
vec4 tiledTexel(int i) {return texelFetch(tiledLights,ivec2(i%512,i/512),0); }
uniform mat4 lightMatrix;
uniform vec3 shadowParams; // depth bias, normal bias, filter radius in tile UVs
uniform bool receiveShadow;
uniform highp sampler2DShadow shadowDepth;

// SHD2 adds a bounded 2x2 atlas without changing the single directional lane.
// kind (0 = legacy, 1 = cascades, 2 = tetrahedral point), tiles, direct row,
// reciprocal atlas edge. Direct point selection belongs to the actual view.
uniform vec4 advancedShadow;
uniform mat4 shadowTileMatrix[4];
uniform vec3 shadowTileParams[4];
uniform vec4 cascadeSplits, cascadeViewDepth;
uniform float cascadeBlend;

float atlasVisibility(int slot, vec3 n) {
    vec3 params = shadowTileParams[slot];
    vec4 clip = shadowTileMatrix[slot] * vec4(worldPosition + n * params.y, 1.0);
    vec3 at = clip.xyz / clip.w * 0.5 + 0.5;
    if (clip.w <= 0.0 || any(lessThan(at, vec3(0.0))) || any(greaterThan(at, vec3(1.0)))) return 1.0;
    vec2 origin = vec2(float(slot % 2), float(slot / 2)) * 0.5;
    float lit = 0.0, radius = params.z;
    // Clamp the comparison footprint as well as the PCF radius: even a zero
    // radius still has hardware 2x2 filtering and may not leak across a tile.
    float margin = max(radius, advancedShadow.w * 0.5);
    for (int y = -1; y <= 1; ++y) for (int x = -1; x <= 1; ++x) {
        vec2 tap = clamp(origin + at.xy * 0.5 + vec2(float(x), float(y)) * radius,
                         origin + margin, origin + 0.5 - margin);
        lit += texture(shadowDepth, vec3(tap, at.z - params.x));
    }
    return lit / 9.0;
}

float cascadedVisibility(vec3 n) {
    float depth = dot(cascadeViewDepth, vec4(worldPosition, 1.0));
    int count = int(advancedShadow.y);
    // Fixed component reads avoid ANGLE D3D11's dynamic vec4 indexing issue.
    int slot = 0;
    float edge = cascadeSplits.x;
    if (count > 3 && depth > cascadeSplits.z) { slot = 3; edge = cascadeSplits.w; }
    else if (count > 2 && depth > cascadeSplits.y) { slot = 2; edge = cascadeSplits.z; }
    else if (count > 1 && depth > cascadeSplits.x) { slot = 1; edge = cascadeSplits.y; }
    if (depth >= edge) return 1.0;
    float visibility = atlasVisibility(slot, n);
    float t = smoothstep(edge * (1.0 - cascadeBlend), edge, depth);
    if (t > 0.0) visibility = mix(visibility, slot + 1 < count ? atlasVisibility(slot + 1, n) : 1.0, t);
    return visibility;
}

float pointVisibility(int index, vec3 fromLight, vec3 n) {
    if (!receiveShadow || advancedShadow.x != 2.0 || float(index) != advancedShadow.z) return 1.0;
    // Four tetrahedral directions, same strict tie-breaking as the Web path.
    const float k = 0.5773502691896258;
    float d0 = dot(fromLight, vec3(k, k, k)), d1 = dot(fromLight, vec3(-k, -k, k));
    float d2 = dot(fromLight, vec3(-k, k, -k)), d3 = dot(fromLight, vec3(k, -k, -k));
    int slot = 0; float best = d0;
    if (d1 > best) { best = d1; slot = 1; }
    if (d2 > best) { best = d2; slot = 2; }
    if (d3 > best) slot = 3;
    return atlasVisibility(slot, n);
}

float moonVisibility(vec3 n) {
    if (!receiveShadow || advancedShadow.x == 2.0) return 1.0;
    if (advancedShadow.x == 1.0) return cascadedVisibility(n);
    vec4 clip = lightMatrix * vec4(worldPosition + n * shadowParams.y, 1.0);
    vec3 at = clip.xyz / clip.w * 0.5 + 0.5;
    if (clip.w <= 0.0 || any(lessThan(at,vec3(0.0))) || any(greaterThan(at,vec3(1.0)))) return 1.0;
    float lit = 0.0, radius = shadowParams.z;
    for (int y=-1; y<=1; ++y) for (int x=-1; x<=1; ++x) {
        vec2 tap = clamp(at.xy + vec2(float(x),float(y))*radius, vec2(radius), vec2(1.0-radius));
        lit += texture(shadowDepth, vec3(tap, at.z-shadowParams.x));
    }
    return lit / 9.0;
}
#endif
vec3 directLight(vec3 base, vec3 diffuse, float roughness, float metallic, vec3 n, vec3 v, vec3 towards, vec3 radiance) {
    float nl = max(dot(n, towards), 0.0);
    if (nl > 0.0) {
        // The standard World3D material uses GGX visibility/distribution and
        // Schlick Fresnel. Light units match its linear WebGL2 color pass.
        vec3 h = normalize(towards + v);
        float nv = max(dot(n, v), 0.0001);
        float nh = max(dot(n, h), 0.0);
        float vh = max(dot(v, h), 0.0);
        float a = roughness * roughness, a2 = a * a;
        float term = nh * nh * (a2 - 1.0) + 1.0;
        const float pi = 3.141592653589793;
        float distribution = a2 / (pi * term * term);
        float visibility = 0.5 / max(nl * sqrt(nv * nv * (1.0-a2) + a2)
                                   + nv * sqrt(nl * nl * (1.0-a2) + a2), 0.0001);
        vec3 f0 = mix(vec3(0.04), base, metallic);
        vec3 fresnel = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
        return (diffuse * (1.0 - fresnel) + distribution * visibility * fresnel * pi) * radiance * nl;
    }
    return vec3(0.0);
}

#if defined(EGRET_CUSTOM_FRAGMENT) || defined(EGRET_CUSTOM_NORMAL)
uniform vec4 uCustom[4];
#endif
#ifdef EGRET_THIN_TRANSMISSION
uniform float thinTransmission;
uniform highp sampler2D thinSceneColor;
#endif
#ifdef EGRET_WATER
uniform mat4 waterView,waterInverseProjection;
uniform vec4 waterRefraction; // transmission, ior, thickness, attenuation distance
uniform vec3 waterAttenuation;
uniform highp sampler2D waterSceneColor,waterSceneDepth;
float sceneDistance,surfaceDistance;
#endif
#ifdef EGRET_CUSTOM_FRAGMENT
/*EGRET_FRAGMENT_HOOK*/
#endif
#ifdef EGRET_CUSTOM_NORMAL
/*EGRET_NORMAL_HOOK*/
#endif

void main() {
    // A glTF base-color texture supplies linear albedo after the GPU sRGB lookup.
    vec4 texel = hasMap ? texture(baseMap, uv) : vec4(1.0);
    vec3 base = albedo * texel.rgb;
    float alpha = texel.a;
    vec3 n = normalize(worldNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    vec2 factors = surface;
#ifdef EGRET_SKIN_FRAME
    base *= tint.rgb;
    alpha *= tint.a;
    if (hasMetalRough) factors *= texture(metalRoughMap, uv).gb;
    if (hasNormal) n = mappedNormal(n);
#endif
    // The custom normal refines Standard lighting, after base normal-map decoding.
#ifdef EGRET_CUSTOM_NORMAL
    if(materialMode.y<0.5)n=normalize(customNormal(n,worldPosition,uv));
#endif
    // Cutout fragments do not write either color or depth. Instance and vertex tint alpha are included.
    if (materialMode.x >= 0.0 && alpha < materialMode.x) discard;
    vec3 v = normalize(eye - worldPosition);
    float roughness = clamp(factors.x, 0.045, 1.0);
    float metallic = factors.y;
    #ifdef EGRET_WATER
    // The copied depth belongs to the completed opaque prefix, not the current writable target.
    vec2 pixelUV=gl_FragCoord.xy/vec2(textureSize(waterSceneColor,0));
    float ndcDepth=texelFetch(waterSceneDepth,ivec2(gl_FragCoord.xy),0).r*2.0-1.0;
    vec4 viewPoint=waterInverseProjection*vec4(pixelUV*2.0-1.0,ndcDepth,1.0);
    sceneDistance=abs(viewPoint.w)>1e-20?-viewPoint.z/viewPoint.w:1e9;
    surfaceDistance=-(waterView*vec4(worldPosition,1.0)).z;
    float through=waterRefraction.x*(1.0-metallic)*(1.0-(0.04+0.96*pow(1.0-max(dot(n,v),0.0),5.0)));
    vec3 bent=refract(-v,n,1.0/max(waterRefraction.y,1.0));
    vec4 here=viewProjection*vec4(worldPosition,1.0),there=viewProjection*vec4(worldPosition+bent*waterRefraction.z,1.0);
    vec2 at=pixelUV+(there.xy/max(there.w,0.0001)-here.xy/here.w)*0.5;
    float spread=roughness*roughness*0.25/max(here.w,1.0);
    vec3 passed=vec3(0.0);
    for(int i=0;i<12;i++){
      float turn=float(i)*2.399963,reach=sqrt((float(i)+0.5)/12.0)*spread;
      passed+=texture(waterSceneColor,clamp(at+vec2(cos(turn),sin(turn))*reach,vec2(0.0),vec2(1.0))).rgb;
    }
    passed/=12.0;
    vec3 waterTint=base*pow(max(waterAttenuation,vec3(0.0001)),vec3(max(sceneDistance-surfaceDistance,0.0)/waterRefraction.w));
    base*=1.0-through;
    #endif
    #ifdef EGRET_THIN_TRANSMISSION
    // Thin Standard glass owns no volume or scene depth. Its zero thickness
    // leaves the origin at the current pixel, while roughness spreads the same
    // spiral of twelve source taps used by Egret's browser Standard shader.
    float thinThrough=thinTransmission*(1.0-metallic)*(1.0-(0.04+0.96*pow(1.0-max(dot(n,v),0.0),5.0)));
    vec2 pixelUV=gl_FragCoord.xy/vec2(textureSize(thinSceneColor,0));
    vec4 here=viewProjection*vec4(worldPosition,1.0);
    float spread=roughness*roughness*0.25/max(here.w,1.0);
    vec3 thinPassed=vec3(0.0);
    for(int i=0;i<12;i++){
      float turn=float(i)*2.399963,reach=sqrt((float(i)+0.5)/12.0)*spread;
      thinPassed+=texture(thinSceneColor,clamp(pixelUV+vec2(cos(turn),sin(turn))*reach,vec2(0.0),vec2(1.0))).rgb;
    }
    thinPassed/=12.0;
    vec3 thinTint=base;
    base*=1.0-thinThrough;
    #endif
    vec3 diffuse = base * (1.0 - metallic);
    float occlusion=1.0;
#ifdef EGRET_SKIN_FRAME
    if(hasOcclusionMap) occlusion=mix(1.0,texture(occlusionMap,uv).r,occlusionStrength);
#endif
    vec3 result = base;
    // Unlit shares the same base-color, emission and output mapping as the browser.
    if (materialMode.y < 0.5) {
    vec3 irradiance = ambient + mix(ground, sky, n.y * 0.5 + 0.5);
    if (environmentParams.x > 0.0)
        irradiance += textureLod(environmentMap,n,environmentParams.y).rgb * environmentParams.x;
    result = diffuse * irradiance * occlusion;
    if(environmentParams.x>0.0 && environmentParams.z>0.0){
        // Same analytical split-sum approximation as the browser Standard
        // material; explicitly mapped planar reflections suppress this specular lane.
        vec3 direction=reflect(-v,n);
        float nv=max(dot(n,v),0.0);
        vec3 prefiltered=textureLod(environmentMap,direction,roughness*environmentParams.y).rgb*environmentParams.x;
        vec4 r=roughness*vec4(-1.0,-0.0275,-0.572,0.022)+vec4(1.0,0.0425,1.04,-0.04);
        float a004=min(r.x*r.x,exp2(-9.28*nv))*r.x+r.y;
        vec2 scaleBias=vec2(-1.04,1.04)*a004+r.zw;
        vec3 f0=mix(vec3(0.04),base,metallic);
        result+=prefiltered*(f0*scaleBias.x+scaleBias.y)*occlusion;
    }
    vec3 moon = directLight(base, diffuse, roughness, metallic, n, v, toSun, sun);
#ifdef EGRET_LIT_FRAME
    result += moon * moonVisibility(n);
    result += directLight(base, diffuse, roughness, metallic, n, v, fillDirection, fillColor);
    for (int i=0; i<pointCount; ++i) {
        vec3 delta = pointAt[i].xyz - worldPosition;
        float dist = length(delta), range = pointAt[i].w;
        float w = range > 0.0 ? clamp(1.0-pow(dist/range,4.0),0.0,1.0) : 1.0;
        result += directLight(base, diffuse, roughness, metallic, n, v, delta / max(dist,0.0001),
                              pointColor[i] * (w*w/max(dist*dist,0.0001))) * pointVisibility(i, -delta, n);
    }
    if(tiledGrid.w>0.0) {
        ivec2 tile=clamp(ivec2(gl_FragCoord.xy/tiledGrid.z),ivec2(0),ivec2(tiledGrid.xy)-1);
        vec2 head=tiledTexel(512+tile.y*int(tiledGrid.x)+tile.x).xy;
        int first=int(head.x),count=int(head.y);
        for(int k=0;k<32;k++) {
            if(k>=count)break;
            int slot=first+k,light=int(tiledTexel(4608+slot/4)[slot%4]);
            vec4 point=tiledTexel(light*2);
            vec3 delta=point.xyz-worldPosition;
            float dist=length(delta);
            if(dist>=point.w)continue;
            float w=clamp(1.0-pow(dist/point.w,4.0),0.0,1.0);
            result+=directLight(base,diffuse,roughness,metallic,n,v,delta/max(dist,0.0001),
                tiledTexel(light*2+1).rgb*(w*w/max(dist*dist,0.0001)));
        }
    }
#else
    result += moon;
#endif
    }
#ifdef EGRET_SKIN_FRAME
    // Emission is independent of AO and direct lighting, in the linear color domain.
    result += emissive * (hasEmissiveMap ? texture(emissiveMap,uv).rgb : vec3(1.0));
#endif
    vec3 reflected = vec3(0.0);
    float mirrorVisibility = 1.0;
    if (egretReflection.x > 0.0) {
        // World3D's mirror camera flips the horizontal screen coordinate.
        vec4 clip = viewProjection * vec4(worldPosition, 1.0);
        vec2 at = clip.xy / max(clip.w, 0.0001) * 0.5 + 0.5;
        at = vec2(1.0 - at.x, at.y) + n.xz * egretReflection.y;
        vec3 f0 = mix(vec3(0.04), base, metallic);
        float facing = max(dot(n, v), 0.0);
        vec3 fresnel = f0 + (1.0 - f0) * pow(1.0 - facing, 5.0);
        reflected = texture(egretReflectionMap, clamp(at, vec2(0.002), vec2(0.998))).rgb
            * fresnel * egretReflection.x;
    }
#ifdef EGRET_CUSTOM_FRAGMENT
    // Match the browser hook point: shaded linear color before fog and tone mapping.
    vec4 shaded = vec4(result, alpha * (blendOpacity < 0.0 ? 1.0 : blendOpacity));
    #ifdef EGRET_CUSTOM_SURFACE
    // Composable draws always use the tint varying, including instance color.
    vec4 customized = customSurface(shaded, worldPosition, normalize(worldNormal), uv, tint, eye);
    #else
    vec4 customized = customFragment(shaded, worldPosition, normalize(worldNormal), uv);
    #endif
    result = customized.rgb;
    alpha = clamp(customized.a, 0.0, 1.0);
    #ifdef EGRET_WATER
    through*=alpha; // Foam is opacity of transmission, not alpha of the rendered surface.
    #endif
#endif
#ifdef EGRET_LIT_FRAME
    if (fogDensity > 0.0 || fogRange.y > fogRange.x) {
        vec3 delta = eye-worldPosition;
        float visibility = fogRange.y > fogRange.x ? 1.0 - smoothstep(fogRange.x,fogRange.y,length(delta)) : exp(-fogDensity*fogDensity*dot(delta,delta));
        result = mix(fogColor, result, visibility);
        mirrorVisibility = visibility;
    }
#endif
    // Mirror output is explicitly display-ready; its admitted inherited ACES/Reinhard
    // policy must remain independent of the main scene's linear HDR resolve.
    vec3 mapped=result;
    if (!egretLinearScene && (!egretMirrorPass || egretMirrorTone.x>0.5)){
        vec3 exposed=result*(egretMirrorPass?egretMirrorTone.y:1.0);
        if(egretMirrorPass&&egretMirrorTone.x>1.5)mapped=exposed/(1.0+exposed);
        else mapped=(exposed*(2.51*exposed+0.03))/(exposed*(2.43*exposed+0.59)+0.14);
    }
#ifdef EGRET_WATER
    // The copied source is already in the main pass' current output domain.
    mapped+=passed*waterTint*through*mirrorVisibility;
#endif
#ifdef EGRET_THIN_TRANSMISSION
    mapped+=thinPassed*thinTint*thinThrough*mirrorVisibility;
#endif
#ifdef EGRET_CUSTOM_FRAGMENT
    pixel = vec4(clamp(mapped + reflected * mirrorVisibility, 0.0, egretLinearScene ? 65504.0 : 1.0), blendOpacity < 0.0 ? 1.0 : alpha);
#else
    pixel = vec4(clamp(mapped + reflected * mirrorVisibility, 0.0, egretLinearScene ? 65504.0 : 1.0), blendOpacity < 0.0 ? 1.0 : alpha * blendOpacity);
#endif
}
