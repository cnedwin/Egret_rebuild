// SPDX-License-Identifier: Apache-2.0
// Shared Egret scene grading; optional display encoding produces the FXAA input.
precision highp float;
in vec2 at;
out vec4 pixel;
uniform highp sampler2D source,bloomTexture;
uniform highp sampler2D aoTexture;
uniform bool aoEnabled;
uniform vec2 texel;
#ifdef CUSTOM_POST
uniform highp sampler2D depthTexture;
uniform mat4 uInverseProjection;
float rawDepth(vec2 uv){ivec2 size=textureSize(depthTexture,0);return texelFetch(depthTexture,clamp(ivec2(uv*vec2(size)),ivec2(0),size-1),0).r;}
vec3 unprojectDepth(vec2 uv,float depth){vec4 p=uInverseProjection*vec4(uv*2.-1.,depth*2.-1.,1.);return p.xyz/p.w;}
float sceneDepth(vec2 uv){return -unprojectDepth(uv,rawDepth(uv)).z;}
vec3 sceneColor(vec2 uv){return texture(source,uv).rgb;}
uniform vec4 uPostCustom[4];
/*__EGRET_CUSTOM_POST__*/
#endif
uniform float bloomScale;
uniform bool encode;
uniform vec4 grading; // exposure * brightness, vignette, saturation, contrast
void main(){
    vec3 c=texture(source,at).rgb;
    if(aoEnabled){vec2 t=texel*1.5;c*=.2*(texture(aoTexture,at).r+texture(aoTexture,at+t).r+texture(aoTexture,at-t).r+texture(aoTexture,at+vec2(t.x,-t.y)).r+texture(aoTexture,at+vec2(-t.x,t.y)).r);}
    if(bloomScale>0.0)c+=texture(bloomTexture,at).rgb*bloomScale;
#ifdef CUSTOM_POST
    c=max(customPost(c,at),vec3(0.));
#endif
    c*=grading.x;
    c=clamp(c*(2.51*c+.03)/(c*(2.43*c+.59)+.14),0.0,1.0);
    c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,grading.z);
    c=(c-.18)*grading.w+.18;
    c*=1.0-grading.y*smoothstep(.3,.75,distance(at,vec2(.5)));
    c=clamp(c,0.0,1.0);
    if(encode)c=mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-.055,step(vec3(.0031308),c));
    pixel=vec4(c,1);
}
