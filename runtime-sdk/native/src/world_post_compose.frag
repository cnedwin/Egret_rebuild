// SPDX-License-Identifier: Apache-2.0
// Shared Egret scene grading; optional display encoding produces the FXAA input.
precision highp float;
in vec2 at;
out vec4 pixel;
uniform highp sampler2D source,bloomTexture;
uniform float bloomScale;
uniform bool encode;
uniform vec4 grading; // exposure * brightness, vignette, saturation, contrast
void main(){
    vec3 c=texture(source,at).rgb;
    if(bloomScale>0.0)c+=texture(bloomTexture,at).rgb*bloomScale;
    c*=grading.x;
    c=clamp(c*(2.51*c+.03)/(c*(2.43*c+.59)+.14),0.0,1.0);
    c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,grading.z);
    c=(c-.18)*grading.w+.18;
    c*=1.0-grading.y*smoothstep(.3,.75,distance(at,vec2(.5)));
    c=clamp(c,0.0,1.0);
    if(encode)c=mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-.055,step(vec3(.0031308),c));
    pixel=vec4(c,1);
}
