// SPDX-License-Identifier: Apache-2.0
// Match the browser World3D inverse-view-projection sky ray.
precision highp float;
uniform mat4 inverseViewProjection;
out vec3 direction;
void main() {
    vec2 corner = vec2(float((gl_VertexID << 1) & 2),float(gl_VertexID & 2)) * 2.0 - 1.0;
    vec4 farPoint = inverseViewProjection * vec4(corner,1.0,1.0);
    vec4 nearPoint = inverseViewProjection * vec4(corner,-1.0,1.0);
    direction = farPoint.xyz/farPoint.w - nearPoint.xyz/nearPoint.w;
    gl_Position = vec4(corner,1.0,1.0);
}
