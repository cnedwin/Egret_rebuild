// SPDX-License-Identifier: Apache-2.0
precision highp float;
in vec3 direction;
uniform samplerCube environment;
uniform float intensity;
uniform bool linearOutput;
out vec4 pixel;
void main() {
    vec3 color=texture(environment,normalize(direction)).rgb*intensity;
    // The current world HDR and mirror pass use the existing linear output policy;
    // direct mobile presentation uses ACES before the sRGB attachment encodes.
    if(!linearOutput)color=(color*(2.51*color+.03))/(color*(2.43*color+.59)+.14);
    pixel=vec4(clamp(color,0.0,1.0),1.0);
}
