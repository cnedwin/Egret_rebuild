// SPDX-License-Identifier: Apache-2.0
// Object positions and normals remain in mesh space until GLES executes the draw.
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 texcoord;
#ifdef EGRET_INSTANCE_FRAME
layout(location=8) in mat4 instanceMatrix;
layout(location=12) in vec4 instanceColor;
#endif
#ifdef EGRET_SKIN_FRAME
layout(location=3) in vec4 joints;
layout(location=4) in vec4 weights;
layout(location=5) in vec4 vertexColor;
uniform mat4 bones[56];
uniform bool skinned, useVertexColor;
out highp vec4 tint;
#endif
out highp vec2 uv;
uniform mat4 viewProjection;
uniform mat4 model;
uniform bool useUvTransform;
uniform vec3 uvTransformRow0, uvTransformRow1;
// A camera-facing draw expands local XY after model/instance placement.
uniform vec3 billboardState; // enabled, material rotation, size attenuation
uniform vec3 billboardRight, billboardUp, billboardBack, eye;
out highp vec3 worldPosition;
out highp vec3 worldNormal;
#ifdef EGRET_CUSTOM_VERTEX
uniform vec4 uCustom[4];
/*EGRET_VERTEX_HOOK*/
#endif

void main() {
    mat4 transform = model;
#ifdef EGRET_SKIN_FRAME
    if (skinned) {
        ivec4 j = ivec4(joints);
        mat4 skin = weights.x * bones[j.x] + weights.y * bones[j.y]
                  + weights.z * bones[j.z] + weights.w * bones[j.w];
        transform = skin * model; // Skinned draws carry the asset's bind matrix.
    }
    tint = useVertexColor ? vertexColor : vec4(1.0);
#endif
#ifdef EGRET_INSTANCE_FRAME
    // Preserve the existing browser's local instance transform and tint.
    transform = model * instanceMatrix;
    tint *= instanceColor;
#endif
    vec4 p = transform * vec4(position, 1.0);
#ifdef EGRET_CUSTOM_VERTEX
    // Browser hook receives authored local normal/UV/color after model, bone and
    // instance transforms, before projecting the resulting world position.
    p.xyz=customVertex(p.xyz,position,normal,texcoord,useVertexColor?vertexColor:vec4(1.0));
#endif
    // Custom vertex hooks above still observe the authored UV. All color/data
    // texture samples below share the same base-material transformed varying.
    uv = useUvTransform ? vec2(dot(uvTransformRow0,vec3(texcoord,1.0)),
                               dot(uvTransformRow1,vec3(texcoord,1.0))) : texcoord;
    // Match World3D's zero normal matrix for collapsed transforms.
#ifdef EGRET_INSTANCE_FRAME
    // The browser applies the node normal matrix and then the instance basis.
    // Do not change the authored shading of nonuniform instances on native only.
    mat3 basis = mat3(model);
    worldNormal = determinant(basis) == 0.0 ? vec3(0.0) : transpose(inverse(basis)) * mat3(instanceMatrix) * normal;
#else
    mat3 basis = mat3(transform);
#ifdef EGRET_SKIN_FRAME
    if (skinned) worldNormal = basis * normal;
    else
#endif
        worldNormal = determinant(basis) == 0.0 ? vec3(0.0) : transpose(inverse(basis)) * normal;
#endif
    if (billboardState.x > 0.5) {
        vec4 center = transform * vec4(0.0,0.0,0.0,1.0);
        vec2 scale = vec2(length(transform[0].xyz),length(transform[1].xyz));
        if (billboardState.z < 0.5) scale *= -dot(billboardBack,center.xyz-eye*center.w);
        vec2 corner = position.xy * scale;
        float c=cos(billboardState.y), s=sin(billboardState.y);
        vec2 rotated=vec2(c*corner.x-s*corner.y,s*corner.x+c*corner.y);
        p=vec4(center.xyz+billboardRight*rotated.x+billboardUp*rotated.y,center.w);
        worldNormal=billboardBack;
    }
    worldPosition=p.xyz;
    gl_Position = viewProjection * p;
}
