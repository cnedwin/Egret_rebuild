// SPDX-License-Identifier: Apache-2.0
// The first-party browser Water3D equations, with native camera aliases only.
vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv) {
    vec4 a = uCustom[0], look = uCustom[3];
    float gap = sceneDistance - surfaceDistance;
    // Without a depth image there is no telling how deep the water is here.
    if (gap > 1.0e8 || gap < 0.0) return vec4(color.rgb, 1.0);
    float clock = a.x * a.w;
    // Foam: a band along the shore, broken up by two crossing ripples that drift.
    float edge = 1.0 - smoothstep(0.0, max(look.x, 0.0001), gap);
    float broken = 0.5 + 0.5 * sin(dot(worldPosition.xz, vec2(1.7, 2.3)) * 2.0 + clock * 1.5) * sin(dot(worldPosition.xz, vec2(-2.1, 1.3)) * 1.6 - clock);
    float foam = smoothstep(0.35, 0.8, edge * (0.6 + 0.8 * broken)) * look.y;
    // Caustics: light gathered by the waves, drawn on the bottom where it is seen through shallow water.
    vec3 ray = normalize(worldPosition - eye);
    float facing = max(dot(ray, -vec3(waterView[0].z, waterView[1].z, waterView[2].z)), 0.05);
    vec3 bottom = worldPosition + ray * (gap / facing);
    float web = sin(bottom.x * 2.1 + sin(bottom.z * 1.7 + clock)) + sin(bottom.z * 2.3 + sin(bottom.x * 1.9 - clock * 1.3));
    float light = pow(1.0 - abs(web) * 0.5, 6.0) * look.z * exp(-gap / max(look.w, 0.0001));
    vec3 lit = color.rgb + vec3(0.85, 1.0, 0.9) * light;
    return vec4(mix(lit, vec3(0.92), foam), 1.0 - foam);
}
