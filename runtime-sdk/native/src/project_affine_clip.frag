// SPDX-License-Identifier: Apache-2.0
// EGR7 logical-stage half-open rectangle test. This source is included only by
// lazy affine variants; ordinary axis-scissor shaders remain unchanged.
precision highp float;
precision highp int;
uniform int affineClipCount;
uniform vec3 affineStage; // logical pixels per physical axis; physical height
uniform vec4 affineInverse[8];
uniform vec2 affineTranslate[8];
uniform vec4 affineRect[8];

bool affineVisible() {
    vec2 stage = vec2(gl_FragCoord.x, affineStage.z - gl_FragCoord.y) * affineStage.xy;
    for (int index=0; index<8; ++index) {
        if (index >= affineClipCount) break;
        vec4 m = affineInverse[index];
        vec4 rect = affineRect[index];
        vec2 local = vec2(m.x*stage.x+m.z*stage.y, m.y*stage.x+m.w*stage.y) + affineTranslate[index];
        if (any(lessThan(local, rect.xy)) || any(greaterThanEqual(local, rect.xy+rect.zw))) return false;
    }
    return true;
}
