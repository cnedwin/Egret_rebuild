// SPDX-License-Identifier: Apache-2.0
#include <jni.h>
#include <limits.h>
#include <stdint.h>
#include <stdlib.h>
#include "egret_runtime.h"

// Both Android hosts compile the same buffer checks. Each library exports its own JNI namespace.
#ifdef EGRET_ANDROID_PLAYER
#define METHOD(name) Java_org_egret_runtime_player_PlayerGpu_##name
#else
#define METHOD(name) Java_org_egret_runtime_sample_Gpu_##name
#endif

JNIEXPORT jlong JNICALL METHOD(create)(JNIEnv *env, jclass cls) {
    return (jlong)(intptr_t)egret_renderer_create();
}

JNIEXPORT void JNICALL METHOD(destroy)(JNIEnv *env, jclass cls, jlong handle, jboolean current) {
    if (current) egret_renderer_destroy((EgretRenderer *)(intptr_t)handle);
    else egret_renderer_abandon((EgretRenderer *)(intptr_t)handle);
}

JNIEXPORT jint JNICALL METHOD(upload)(JNIEnv *env, jclass cls, jlong handle, jint page,
                                      jint width, jint height, jobject bytes) {
    if (!bytes || page <= 0 || width <= 0 || height <= 0) return -1;
    void *data = (*env)->GetDirectBufferAddress(env, bytes);
    jlong length = (*env)->GetDirectBufferCapacity(env, bytes);
    if (!data || length < 0 || (uint64_t)length > SIZE_MAX) return -1;
    return egret_renderer_upload((EgretRenderer *)(intptr_t)handle, page, width, height, data, (size_t)length);
}

#ifdef EGRET_ANDROID_PLAYER
JNIEXPORT jint JNICALL METHOD(projectFrameVersion)(JNIEnv *env, jclass cls) {
    return (jint)egret_renderer_project_frame_version();
}

JNIEXPORT jint JNICALL METHOD(projectMaskVersionNative)(JNIEnv *env, jclass cls) {
    return (jint)egret_renderer_project_mask_version();
}

JNIEXPORT jint JNICALL METHOD(projectClipVersionNative)(JNIEnv *env, jclass cls) {
    return (jint)egret_renderer_project_clip_version();
}

JNIEXPORT jint JNICALL METHOD(projectTintVersionNative)(JNIEnv *env,jclass cls) {
    return (jint)egret_renderer_project_tint_version();
}

JNIEXPORT jint JNICALL METHOD(projectShaderVersionNative)(JNIEnv *env,jclass cls) {
    return (jint)egret_renderer_project_shader_version();
}
#define SHADERS(handle) ((const EgretShaders *)(intptr_t)(handle))
JNIEXPORT jlong JNICALL METHOD(createShaders)(JNIEnv *env,jclass cls) {
    return (jlong)(intptr_t)egret_shaders_create();
}
JNIEXPORT void JNICALL METHOD(destroyShaders)(JNIEnv *env,jclass cls,jlong shaders) {
    egret_shaders_destroy(SHADERS(shaders));
}
JNIEXPORT jboolean JNICALL METHOD(registerShader)(JNIEnv *env,jclass cls,jlong shaders,jint number,jbyteArray description) {
    const jsize length=description?(*env)->GetArrayLength(env,description):0;
    jbyte *bytes=length?(*env)->GetByteArrayElements(env,description,NULL):NULL;
    if (!bytes) return JNI_FALSE;
    const int32_t taken=egret_shaders_register(SHADERS(shaders),(uint32_t)number,(const uint8_t *)bytes,(size_t)length);
    (*env)->ReleaseByteArrayElements(env,description,bytes,JNI_ABORT);
    return taken==1;
}
JNIEXPORT jint JNICALL METHOD(shaderState)(JNIEnv *env,jclass cls,jlong shaders,jint number,jint blend) {
    return (jint)egret_shaders_state(SHADERS(shaders),(uint32_t)number,(uint32_t)blend);
}
JNIEXPORT jbyteArray JNICALL METHOD(shaderLog)(JNIEnv *env,jclass cls,jlong shaders,jint number) {
    const size_t length=egret_shaders_log(SHADERS(shaders),(uint32_t)number,NULL,0);
    uint8_t *text=length&&length<=1u<<20?malloc(length):NULL;
    // Another log of the same number would be of the same program, and has the same length.
    if (!text || egret_shaders_log(SHADERS(shaders),(uint32_t)number,text,length)!=length) { free(text); return NULL; }
    jbyteArray result=(*env)->NewByteArray(env,(jsize)length);
    if (result) (*env)->SetByteArrayRegion(env,result,0,(jsize)length,(const jbyte *)text);
    free(text);
    return result;
}
JNIEXPORT void JNICALL METHOD(releaseShader)(JNIEnv *env,jclass cls,jlong shaders,jint number) {
    egret_shaders_release(SHADERS(shaders),(uint32_t)number);
}
// On the thread of the context, with that context current.
JNIEXPORT jint JNICALL METHOD(buildShaders)(JNIEnv *env,jclass cls,jlong renderer,jlong shaders,jboolean builds) {
    EgretRenderer *target=(EgretRenderer *)(intptr_t)renderer;
    return builds?egret_renderer_build_shaders(target,SHADERS(shaders)):egret_renderer_adopt_shaders(target,SHADERS(shaders));
}

JNIEXPORT jint JNICALL METHOD(projectSrgbBlendVersionNative)(JNIEnv *env,jclass cls){
    return (jint)egret_renderer_project_srgb_blend_version();
}
JNIEXPORT jint JNICALL METHOD(projectLayerVersionNative)(JNIEnv *env,jclass cls){
    return (jint)egret_renderer_project_layer_version();
}
JNIEXPORT jint JNICALL METHOD(layerCommand)(JNIEnv *env,jclass cls,jlong handle,jobject packet,jboolean bake){
    if(!handle||!packet)return -1;
    void *bytes=(*env)->GetDirectBufferAddress(env,packet);jlong length=(*env)->GetDirectBufferCapacity(env,packet);
    if(!bytes||length<16||length>24+24+4096*88)return -1;
    EgretRenderer *renderer=(EgretRenderer *)(intptr_t)handle;
    return bake?egret_renderer_bake_layer(renderer,bytes,(size_t)length):egret_renderer_release_layer(renderer,bytes,(size_t)length);
}

JNIEXPORT jint JNICALL METHOD(portableWorldVersionNative)(JNIEnv *env, jclass cls) {
    return (jint)egret_renderer_portable_world_version();
}

JNIEXPORT jint JNICALL METHOD(worldInstancingVersionNative)(JNIEnv *env, jclass cls) {
    return (jint)egret_renderer_world_instancing_version();
}

JNIEXPORT jint JNICALL METHOD(worldMixedMaterialsVersionNative)(JNIEnv *env, jclass cls) {
    return (jint)egret_renderer_world_mixed_materials_version();
}

JNIEXPORT jint JNICALL METHOD(worldAdaptiveSamplerVersionNative)(JNIEnv *env, jclass cls) {
    return (jint)egret_renderer_world_adaptive_sampler_version();
}

JNIEXPORT jint JNICALL METHOD(worldSegmentedGeometryVersionNative)(JNIEnv *env, jclass cls) {
    return (jint)egret_renderer_world_segmented_geometry_version();
}
JNIEXPORT jint JNICALL METHOD(worldComposableVersionNative)(JNIEnv *env, jclass cls) {
    return (jint)egret_renderer_world_composable_version();
}

JNIEXPORT jint JNICALL METHOD(worldComposableGlslHooksVersionNative)(JNIEnv *env, jclass cls) {
    return (jint)egret_renderer_world_composable_glsl_hooks_version();
}
JNIEXPORT jint JNICALL METHOD(worldCompressedEtc2VersionNative)(JNIEnv *env,jclass cls){
    return (jint)egret_renderer_world_compressed_etc2_version();
}
JNIEXPORT jint JNICALL METHOD(uploadEtc2)(JNIEnv *env,jclass cls,jlong handle,jint page,jobject bytes){
    if(!bytes||page<=0)return -1;
    void *data=(*env)->GetDirectBufferAddress(env,bytes);jlong length=(*env)->GetDirectBufferCapacity(env,bytes);
    if(!data||length<0||(uint64_t)length>SIZE_MAX)return -1;
    return egret_renderer_upload_etc2((EgretRenderer *)(intptr_t)handle,page,data,(size_t)length);
}

JNIEXPORT jint JNICALL METHOD(worldProgramPrewarmVersionNative)(JNIEnv *env, jclass cls) {
    return (jint)egret_renderer_world_program_prewarm_version();
}

JNIEXPORT jint JNICALL METHOD(prepareWorldPrograms)(JNIEnv *env,jclass cls,jlong handle,jobject catalog) {
    if (!handle || !catalog) return -1;
    jlong len=(*env)->GetDirectBufferCapacity(env,catalog);
    void *bytes=(*env)->GetDirectBufferAddress(env,catalog);
    if (len<0 || len>49120 || (len!=0 && !bytes)) return -1;
    return egret_renderer_prepare_world_programs((EgretRenderer *)(intptr_t)handle,bytes,(size_t)len);
}

JNIEXPORT jint JNICALL METHOD(worldSceneScaleVersionNative)(JNIEnv *env, jclass cls) {
    return (jint)egret_renderer_world_scene_scale_version();
}

JNIEXPORT jlong JNICALL METHOD(worldGeometryBytes)(JNIEnv *env, jclass cls, jlong handle) {
    return (jlong)egret_renderer_world_geometry_bytes((EgretRenderer *)(intptr_t)handle);
}

// Optional diagnostics: a single snapshot on the GL owner after an accepted frame.
JNIEXPORT jlongArray JNICALL METHOD(worldResourceStatsNative)(JNIEnv *env,jclass cls,jlong handle) {
    if (!handle) return NULL;
    const EgretRenderer *renderer=(const EgretRenderer *)(intptr_t)handle;
    uint32_t dimensions[4]={0};
    egret_renderer_presented_dimensions(renderer,dimensions);
    const jlong values[]={
        (jlong)egret_renderer_world_geometry_bytes(renderer),
        (jlong)egret_renderer_world_cpu_geometry_bytes(renderer),
        (jlong)egret_renderer_world_geometry_assembly_cpu_bytes(renderer),
        (jlong)egret_renderer_texture_payload_bytes(renderer),
        dimensions[0],dimensions[1],dimensions[2],dimensions[3]
    };
    jlongArray result=(*env)->NewLongArray(env,8);
    if (result) (*env)->SetLongArrayRegion(env,result,0,8,values);
    return result;
}

// One bounded sample after the renderer accepts the whole frame. The
// caller enables diagnostics explicitly; the normal draw path never allocates.
JNIEXPORT jlongArray JNICALL METHOD(worldInstanceStatsNative)(JNIEnv *env, jclass cls,
                                                             jlong handle, jint wire_bytes, jlong frame_id) {
    if (!handle || wire_bytes < 0) return NULL;
    const EgretRenderer *renderer = (const EgretRenderer *)(intptr_t)handle;
    const jlong values[] = {
        (jlong)egret_renderer_world_instance_bytes(renderer),
        (jlong)egret_renderer_world_instance_upload_bytes(renderer),
        (jlong)egret_renderer_world_instance_copy_bytes(renderer),
        (jlong)egret_renderer_world_instanced_draw_calls(renderer),
        (jlong)egret_renderer_world_draw_calls(renderer),
        (jlong)egret_renderer_world_triangles(renderer),
        (jlong)egret_renderer_world_instanced_triangles(renderer),
        (jlong)wire_bytes, frame_id
    };
    // The tail belongs to Java's generation totals and is initially zero.
    jlongArray result = (*env)->NewLongArray(env, 17);
    if (result) (*env)->SetLongArrayRegion(env, result, 0, 9, values);
    return result;
}

JNIEXPORT jint JNICALL METHOD(prepareWorldPage)(JNIEnv *env, jclass cls, jlong handle, jint page, jobject bytes, jboolean linear_data) {
    if (!bytes || page <= 0) return -1;
    void *data = (*env)->GetDirectBufferAddress(env, bytes);
    jlong length = (*env)->GetDirectBufferCapacity(env, bytes);
    if (!data || length < 0 || (uint64_t)length > SIZE_MAX) return -1;
    if (linear_data)
        return egret_renderer_prepare_world_data_page((EgretRenderer *)(intptr_t)handle, page, data, (size_t)length);
    return egret_renderer_prepare_world_page((EgretRenderer *)(intptr_t)handle, page, data, (size_t)length);
}
#endif

JNIEXPORT jint JNICALL METHOD(release)(JNIEnv *env, jclass cls, jlong handle, jint page) {
    return egret_renderer_release((EgretRenderer *)(intptr_t)handle, page);
}

JNIEXPORT jint JNICALL METHOD(draw)(JNIEnv *env, jclass cls, jlong handle, jobject bytes,
                                    jint offset, jint length, jint width, jint height) {
    if (!bytes || offset < 0 || length <= 0 || width <= 0 || height <= 0) return -1;
    const uint8_t *data = (*env)->GetDirectBufferAddress(env, bytes);
    jlong capacity = (*env)->GetDirectBufferCapacity(env, bytes);
    if (!data || (jlong)offset + length > capacity) return -1;
    return egret_renderer_draw((EgretRenderer *)(intptr_t)handle, data + offset,
                               (size_t)length, width, height);
}
