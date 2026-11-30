// SPDX-License-Identifier: Apache-2.0
// Same twelve-sample screen-space visibility estimator as World3D post3D.ts.
precision highp float;
in vec2 at;out vec4 pixel;
uniform highp sampler2D depthTexture;
uniform mat4 uInverseProjection;
float rawDepth(vec2 uv){ivec2 size=textureSize(depthTexture,0);return texelFetch(depthTexture,clamp(ivec2(uv*vec2(size)),ivec2(0),size-1),0).r;}
vec3 unprojectDepth(vec2 uv,float depth){vec4 p=uInverseProjection*vec4(uv*2.-1.,depth*2.-1.,1.);return p.xyz/p.w;}
float sceneDepth(vec2 uv){return -unprojectDepth(uv,rawDepth(uv)).z;}
uniform vec3 aoParams;
uniform vec2 texel;
void main(){
    float d=rawDepth(at);vec3 p=unprojectDepth(at,d);
    vec3 n=normalize(cross(dFdx(p),dFdy(p)));
    float noise=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2831853;
    vec2 viewStep=vec2(length(unprojectDepth(at+vec2(texel.x,0),d)-p),length(unprojectDepth(at+vec2(0,texel.y),d)-p));
    vec2 radiusUv=aoParams.x*texel/max(viewStep,vec2(.000001));
    float occ=0.,reach=aoParams.x*aoParams.x;
    for(int i=0;i<12;i++){
        float angle=noise+float(i)*2.399963;
        vec2 uv=at+vec2(cos(angle),sin(angle))*((float(i)+.5)/12.)*radiusUv;
        vec3 v=unprojectDepth(uv,rawDepth(uv))-p;float d2=dot(v,v);
        occ+=max(dot(n,v)*inversesqrt(d2+.000001)-aoParams.z,0.)/(1.+d2/reach)*step(d2,reach*4.);
    }
    float open=clamp(1.-aoParams.y*occ/12.*2.5,0.,1.);if(d>=.99999)open=1.;pixel=vec4(vec3(open),1.);
}
