// SPDX-License-Identifier: Apache-2.0
// Same dual-filter weights and threshold-relative knee as World3D post3D.ts.
precision highp float;
in vec2 at;
out vec4 pixel;
uniform highp sampler2D source;
uniform vec2 bloom;
uniform int mode; // 0 down, 1 prefiltered down, 2 additive up
void main(){
    vec2 h=1.0/vec2(textureSize(source,0));
    if(mode==2){
        vec3 c=texture(source,at+vec2(-2.0*h.x,0)).rgb+texture(source,at+vec2(2.0*h.x,0)).rgb+
            texture(source,at+vec2(0,2.0*h.y)).rgb+texture(source,at+vec2(0,-2.0*h.y)).rgb;
        c+=2.0*(texture(source,at+vec2(-h.x,h.y)).rgb+texture(source,at+h).rgb+
            texture(source,at+vec2(h.x,-h.y)).rgb+texture(source,at-h).rgb);
        pixel=vec4(c/12.0,1);return;
    }
    vec3 c=texture(source,at).rgb*4.0+texture(source,at+h).rgb+texture(source,at-h).rgb+
        texture(source,at+vec2(h.x,-h.y)).rgb+texture(source,at+vec2(-h.x,h.y)).rgb;
    c*=.125;
    if(mode==1){
        c=min(c,vec3(64.0));
        float maximum=max(c.r,max(c.g,c.b)),knee=bloom.x*bloom.y;
        float soft=clamp(maximum-bloom.x+knee,0.0,2.0*knee);
        soft=soft*soft/(4.0*knee+.0001);
        c*=max(soft,maximum-bloom.x)/max(maximum,.0001);
    }
    pixel=vec4(c,1);
}
