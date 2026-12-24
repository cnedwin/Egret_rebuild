// SPDX-License-Identifier: Apache-2.0
#ifndef EGRET_RUNTIME_NATIVE_H
#define EGRET_RUNTIME_NATIVE_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct EgretRenderer EgretRenderer;

/* Encode up to 65536 bytes with RFC 4648 padding and no terminator. Both buffers are
 * caller-owned and non-overlapping. Empty input accepts null. Returns 0 on success,
 * 1 for invalid input or a short destination, leaving the destination untouched. */
int32_t egret_chunk_encode_base64(const uint8_t *source, size_t length,
                                 uint8_t *output, size_t capacity);

/* Highest project packet version supported by this binary; callable before creating a renderer. */
uint32_t egret_renderer_project_frame_version(void);
/* Independent EGR7 affine clip renderer capability. */
uint32_t egret_renderer_project_clip_version(void);
/* Independent EGR8 two-color and screen blend renderer capability. 2 also draws the erasers of an effect group. */
uint32_t egret_renderer_project_tint_version(void);
/* EGR9: draws and filters with the custom 2D shaders of a game. 1 draws those of an EgretShaders list. */
uint32_t egret_renderer_project_shader_version(void);
/* Independent static GPU layer owner operations, only on the renderer's EGL thread.
 * The explicit bake/release acknowledgements include completion; ordinary presentation does not. */
uint32_t egret_renderer_project_layer_version(void);
uint32_t egret_renderer_project_srgb_blend_version(void);
int32_t egret_renderer_bake_layer(EgretRenderer *renderer,const uint8_t *packet,size_t length);
int32_t egret_renderer_release_layer(EgretRenderer *renderer,const uint8_t *packet,size_t length);
size_t egret_renderer_layer_bytes(const EgretRenderer *renderer);
size_t egret_renderer_layer_count(const EgretRenderer *renderer);
uint32_t egret_renderer_layer_draw_calls(const EgretRenderer *renderer);
/* Independent EGR6 subtree alpha mask extension. */
uint32_t egret_renderer_project_mask_version(void);
/* Highest portable World3D profile supported by this GLES binary, independent of the host opt-in. */
uint32_t egret_renderer_portable_world_version(void);
/* Independent E3D9 instancing protocol; does not advertise material or effects support. */
uint32_t egret_renderer_world_instancing_version(void);
/* Independent E3DA simple-light mixed-material protocol. */
uint32_t egret_renderer_world_mixed_materials_version(void);
/* Independent E3DB composable material, skin, instance and HUD profile. */
uint32_t egret_renderer_world_composable_version(void);
uint32_t egret_renderer_world_program_prewarm_version(void);
int32_t egret_renderer_prepare_world_programs(EgretRenderer *renderer,const uint8_t *catalog,size_t length);
uint32_t egret_renderer_world_program_count(const EgretRenderer *renderer);
/* SMP1 v1 admits a minimum LOD in bits 11..12. v2 also admits Wing device-fit anisotropy in bit 13. */
uint32_t egret_renderer_world_adaptive_sampler_version(void);
/* Independent E3G2 admission and live transaction payload counters. */
uint32_t egret_renderer_world_segmented_geometry_version(void);
size_t egret_renderer_world_staged_geometry_bytes(const EgretRenderer *renderer);
size_t egret_renderer_world_geometry_assembly_peak(const EgretRenderer *renderer);
/* Separate trusted project GLSL hook compiler capability, GLES only. */
uint32_t egret_renderer_world_composable_glsl_hooks_version(void);
uint32_t egret_renderer_world_scene_scale_version(void);
/* Committed instance-store allocation and actual accepted-frame native calls.
 * Upload bytes exclude GPU copies and geometry; copy bytes count GPU buffer
 * copies. Draw/triangle counters include World3D main, shadow and reflection
 * passes, not the subsequent HUD or presentation. No GPU duration is implied. */
size_t egret_renderer_world_instance_bytes(const EgretRenderer *renderer);
size_t egret_renderer_world_instance_upload_bytes(const EgretRenderer *renderer);
size_t egret_renderer_world_instance_copy_bytes(const EgretRenderer *renderer);
uint32_t egret_renderer_world_instanced_draw_calls(const EgretRenderer *renderer);
uint32_t egret_renderer_world_draw_calls(const EgretRenderer *renderer);
uint64_t egret_renderer_world_triangles(const EgretRenderer *renderer);
uint64_t egret_renderer_world_instanced_triangles(const EgretRenderer *renderer);

/* Calls are serialized on the owning GL thread with its GLES 3 context current.
 * abandon is the sole exception: after context loss it frees CPU state only.
 * destroy and abandon both consume the pointer. Every other call borrows it.
 * Byte buffers remain caller-owned and must stay readable throughout the call.
 * Returns: 0 success, 1 invalid input/profile, 2 missing page, 3 GPU failure, 4 missing World3D predecessor.
 */
/* The custom 2D shaders of one game. The thread of its scripts registers programs and asks for them, and the thread of the
 * GL context builds them; the list outlives a context, so the next one builds them again. See docs/rsdk-native-custom-shaders. */
typedef struct EgretShaders EgretShaders;
const EgretShaders *egret_shaders_create(void);
/* No thread may use the list any more. A renderer keeps a share of its own. */
void egret_shaders_destroy(const EgretShaders *shaders);
/* A description as UTF-8 JSON, with GLSL ES 3.00 functions. 1 where it was taken. */
int32_t egret_shaders_register(const EgretShaders *shaders,uint32_t number,const uint8_t *text,size_t length);
/* 0 while it is built, which the first question begins, 1 when it draws with this blend, 2 when it cannot. */
uint32_t egret_shaders_state(const EgretShaders *shaders,uint32_t number,uint32_t blend);
/* Whether egret_renderer_build_shaders has something to build that a script waits for. */
int32_t egret_shaders_pending(const EgretShaders *shaders);
/* Why a program cannot be used, as JSON. Gives its bytes, which are written where `capacity` has room for them. */
size_t egret_shaders_log(const EgretShaders *shaders,uint32_t number,uint8_t *out,size_t capacity);
void egret_shaders_release(const EgretShaders *shaders,uint32_t number);
/* One step of building on the thread of the context: before each frame, and whenever something is pending. How many are left. */
int32_t egret_renderer_build_shaders(EgretRenderer *renderer,const EgretShaders *shaders);
/* The list alone: a frame that needs a program of it waits until it is built. */
int32_t egret_renderer_adopt_shaders(EgretRenderer *renderer,const EgretShaders *shaders);
EgretRenderer *egret_renderer_create(void);
void egret_renderer_destroy(EgretRenderer *renderer);
void egret_renderer_abandon(EgretRenderer *renderer);
/* Upload a top-down, tightly packed, straight sRGB RGBA8 image to slot 1..255.
 * Opaque bytes remain exact. EGR2 through EGR4 accept translucent pages and composite
 * normal source-over in linear premultiplied space. Slot zero is reserved. */
int32_t egret_renderer_upload(EgretRenderer *renderer, uint32_t page,
                              uint32_t width, uint32_t height,
                              const uint8_t *rgba, size_t length);
/* Independent ETC2 RGBA8 world-only page transport, without a 2D slot. */
uint32_t egret_renderer_world_compressed_etc2_version(void);
int32_t egret_renderer_upload_etc2(EgretRenderer *renderer,uint32_t page,const uint8_t *packet,size_t length);
/* Accounted source-format mip and ordinary 2D payloads, not driver memory. */
size_t egret_renderer_texture_payload_bytes(const EgretRenderer *renderer);
/* Prepare the repeat/trilinear glTF base-color view for this exact published page
 * generation. Supply the same source bytes as upload. Release/replacement retires both views. */
int32_t egret_renderer_prepare_world_page(EgretRenderer *renderer, uint32_t page,
                                          const uint8_t *rgba, size_t length);
/* Prepare a linear RGBA8 mip chain of the same page for material data maps. */
int32_t egret_renderer_prepare_world_data_page(EgretRenderer *renderer, uint32_t page,
                                               const uint8_t *rgba, size_t length);
int32_t egret_renderer_release(EgretRenderer *renderer, uint32_t page);
/* Current committed mesh vertex + index payload in logical GPU bytes (not driver allocation). */
size_t egret_renderer_world_geometry_bytes(const EgretRenderer *renderer);
/* Retained Rust mesh Vec capacity and live segmented assembly capacity. Streamed mesh
 * definitions are GPU-only after upload; inline reuse still retains exact bytes.
 * Excludes bridge recovery data, allocator overhead and driver memory. */
size_t egret_renderer_world_cpu_geometry_bytes(const EgretRenderer *renderer);
size_t egret_renderer_world_geometry_assembly_cpu_bytes(const EgretRenderer *renderer);
/* Last accepted [world_width,world_height,hud_width,hud_height], zeroed before first
 * presentation; world dimensions zero in a standalone 2D frame. Caller supplies four u32s. */
void egret_renderer_presented_dimensions(const EgretRenderer *renderer,uint32_t out[4]);
/* E3G1 stages indexed World3D geometry without drawing or changing the confirmed scene.
 * Call all batches and the matching E3D7/8/9/A/B once on the same GL thread before swapping.
 * Each packet is at most 2 MiB. A lost generation needs all definitions again. */
int32_t egret_renderer_draw(EgretRenderer *renderer, const uint8_t *frame,
                            size_t length, uint32_t physical_width,
                            uint32_t physical_height);

/* Portable profile: EGR2 and full E3D1/2/5 only, with the shared Metal/GLES
 * material, joint and HUD checks. No predecessor or staged geometry is accepted. */
int32_t egret_renderer_draw_portable(EgretRenderer *renderer, const uint8_t *frame,
                                     size_t length, uint32_t physical_width,
                                     uint32_t physical_height);

/* Discard uncommitted E3G1 GPU uploads after a VM or host error while this
 * renderer's EGL context is current. Its confirmed meshes remain drawable. */
void egret_renderer_discard_world_batches(EgretRenderer *renderer);
/* Adds E3D3/4/6 and staged E3G1 with E3D7/E3D9 for the shared portable profile.
 * Android custom E3D8 uses egret_renderer_draw and requires world capability 9.
 * Status 4 requests a complete snapshot. Only acknowledge the packet to the
 * producing VM after EGL presentation succeeds; retire the renderer on lost swap. */
int32_t egret_renderer_draw_portable_resident(EgretRenderer *renderer, const uint8_t *frame,
                                              size_t length, uint32_t physical_width,
                                              uint32_t physical_height);
/* Same portable residency contract, additionally admitting the negotiated E3DA
 * simple-light opaque-instance and ordinary-alpha mixed profile. */
int32_t egret_renderer_draw_portable_mixed_resident(EgretRenderer *renderer, const uint8_t *frame,
                                                    size_t length, uint32_t physical_width,
                                                    uint32_t physical_height);
/* Adds E3DB when its separately negotiated capability is available. */
int32_t egret_renderer_draw_portable_composable_resident(EgretRenderer *renderer, const uint8_t *frame,
                                                         size_t length, uint32_t physical_width,
                                                         uint32_t physical_height);

#ifdef __cplusplus
}
#endif
#endif
