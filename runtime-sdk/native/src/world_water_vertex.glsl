// SPDX-License-Identifier: Apache-2.0
// The first-party browser Water3D equations, with native camera aliases only.
const float WATER_TURN[4] = float[4](0.0, 0.63, -0.94, 1.71);
const float WATER_LENGTH[4] = float[4](1.0, 0.62, 0.37, 0.23);
const float WATER_HEIGHT[4] = float[4](1.0, 0.55, 0.3, 0.16);
// Returns the sideways pull in xz and the height in y; writes the surface slope.
vec3 waterWaves(vec2 p, out vec2 slope) {
    vec4 a = uCustom[0], b = uCustom[1];
    vec3 moved = vec3(0.0);
    slope = vec2(0.0);
    float heading = atan(b.y, b.x);
    for (int i = 0; i < 4; i++) {
        float angle = heading + WATER_TURN[i], wavelength = a.z * WATER_LENGTH[i], k = 6.2831853 / wavelength, height = a.y * WATER_HEIGHT[i];
        vec2 d = vec2(cos(angle), sin(angle));
        float phase = k * dot(d, p) - sqrt(9.81 * k) * a.w * a.x;
        moved.y += height * sin(phase);
        moved.xz -= d * (b.z * height * cos(phase));
        slope += d * (height * k * cos(phase));
    }
    return moved;
}
vec3 customVertex(vec3 worldPosition, vec3 localPosition, vec3 normal, vec2 uv, vec4 color) {
    vec2 slope;
    vec3 moved = waterWaves(worldPosition.xz, slope);
    return worldPosition + vec3(moved.x, moved.y, moved.z);
}
