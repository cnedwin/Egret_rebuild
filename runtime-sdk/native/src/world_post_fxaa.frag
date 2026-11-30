// SPDX-License-Identifier: Apache-2.0
// World3D post3D.ts FXAA: resolve in display color and decode for sRGB target.
precision highp float;
in vec2 at;
out vec4 pixel;
uniform highp sampler2D source;
float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
void main(){
    vec2 t=1.0/vec2(textureSize(source,0));vec3 middle=texture(source,at).rgb;
    float nw=luma(texture(source,at+vec2(-t.x,-t.y)).rgb),ne=luma(texture(source,at+vec2(t.x,-t.y)).rgb);
    float sw=luma(texture(source,at+vec2(-t.x,t.y)).rgb),se=luma(texture(source,at+t).rgb),m=luma(middle);
    float low=min(m,min(min(nw,ne),min(sw,se))),high=max(m,max(max(nw,ne),max(sw,se)));
    vec3 result=middle;
    if(high-low>max(.0312,high*.125)){
        vec2 dir=vec2(-((nw+ne)-(sw+se)),(nw+sw)-(ne+se));
        float reduce=max((nw+ne+sw+se)*.03125,.0078125);
        dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+reduce),vec2(-8),vec2(8))*t;
        vec3 a=.5*(texture(source,at+dir*(1.0/3.0-.5)).rgb+texture(source,at+dir*(2.0/3.0-.5)).rgb);
        vec3 b=a*.5+.25*(texture(source,at-dir*.5).rgb+texture(source,at+dir*.5).rgb);
        float lb=luma(b);result=lb<low||lb>high?a:b;
    }
    result=mix(result/12.92,pow((result+.055)/1.055,vec3(2.4)),step(vec3(.04045),result));
    pixel=vec4(result,1);
}
