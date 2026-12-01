// SPDX-License-Identifier: Apache-2.0
precision highp float;
in vec3 direction;
uniform samplerCube environment;
uniform float intensity;
uniform vec2 tone; // 0=none, 1=ACES, 2=Reinhard; exposure
out vec4 pixel;
void main() {
    vec3 color=texture(environment,normalize(direction)).rgb*intensity;
    // Mirror and presentation color use their admitted tone mapping, not the main HDR policy.
    color*=tone.y;
    if(tone.x>1.5)color=color/(1.0+color);
    else if(tone.x>0.5)color=(color*(2.51*color+.03))/(color*(2.43*color+.59)+.14);
    pixel=vec4(clamp(color,0.0,1.0),1.0);
}
