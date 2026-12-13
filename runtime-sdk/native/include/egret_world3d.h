// SPDX-License-Identifier: Apache-2.0
#ifndef EGRET_WORLD3D_H
#define EGRET_WORLD3D_H
#include "egret_frame2d.h"
#include "egret_layers2d.h"
#ifdef __cplusplus
extern "C" {
#endif

typedef struct EgretWorld3D EgretWorld3D;
typedef struct {
    uint32_t id, stride;
    const uint8_t *vertices, *indices;
    size_t vertex_bytes, index_bytes;
} EgretGeometry3D;
typedef struct {
    uint32_t vertex_colors, normal_page, metal_rough_page;
    float normal_scale[2], emissive[3];
} EgretMaterial3D;
typedef struct {
    float fog_density, fog_color[3], fill_direction[3], fill_color[3];
    uint32_t point_count;
    float points[8][7]; /* xyz, range, linear rgb; unused rows are zero. */
} EgretLighting3D;
/* TIL1 view-specific direct points and physical 512 x 17 RGBA32F tile table. */
typedef struct {
    uint32_t tiles_x,tiles_y,tile_size,tiled_count,direct_count;
    float direct[8][7];
    const float *texels;
    size_t float_count;
    uint64_t revision;
} EgretTiledLights3D;
/* IBL1 scene cube with current immutable face slots and sampler flags. */
typedef struct { uint32_t cube_id,cube_version,edge,flags; float scene_intensity; uint32_t faces[6]; } EgretIbl3D;
/* One directional shadow tile; descriptor is independent of direct lighting. */
typedef struct {
    uint32_t map_size;
    float matrix[16];
    float bias, normal_bias, radius;
} EgretShadow3D;
/* SHD2 uses one 2x2 atlas; receiver selection is independent from the depth tiles.
 * kind: 1=primary directional cascade, 2=tetrahedral point. UINT32_MAX means no point. */
typedef struct {
    uint32_t kind,atlas_size,tile_count,main_point_index,mirror_point_index;
    float camera_near,cascade_splits[4],view_depth_plane[4],blend;
} EgretAdvancedShadow3D;
typedef struct {
    float matrix[16],bias,normal_bias,radius_pixels;
} EgretAdvancedShadowTile3D;
/* BIL1 world-space camera-facing surface; flags bit0 enables size attenuation. */
/* Built-in water scene resources; borrowed metadata never transfers GPU ownership. */
typedef struct { uint32_t opaque_count,row_count,mirror_tone; float mirror_exposure,view[16],inverse_projection[16]; } EgretWater3D;
typedef struct { float transmission,ior,thickness,attenuation_distance,softness,attenuation[3],uniforms[16]; } EgretWaterDraw3D;
const EgretWater3D* egret_world3d_get_water(const EgretWorld3D* world);
const EgretWaterDraw3D* egret_world3d_get_water_draw(const EgretWorld3D* world,size_t draw);
typedef struct { uint32_t main_opaque_count,mirror_opaque_count,row_count,main_samples,mirror_samples; } EgretThinTransmission3D;
typedef struct { float transmission,ior; } EgretThinTransmissionDraw3D;
const EgretThinTransmission3D* egret_world3d_get_thin_transmission(const EgretWorld3D* world);
const EgretThinTransmissionDraw3D* egret_world3d_get_thin_transmission_draw(const EgretWorld3D* world,size_t draw);

typedef struct { float rotation; uint32_t flags; } EgretBillboard3D;
typedef struct {
    uint32_t emissive_page, occlusion_page;
    float occlusion_strength;
} EgretSurfaceMaps3D;
/* Target identity and ordered draw references for one device-owned reflector. */
typedef struct {
    uint32_t target_id, target_version, width, height, content_frame, update, shadows, main_count;
    float view_projection[16], eye[3];
    uint32_t mirror_count, receiver_count;
} EgretReflection3D;
typedef struct { uint32_t draw_index; float strength, distortion; } EgretReflectionReceiver3D;
typedef struct {
    uint32_t geometry, page, double_sided;
    float world[16], albedo[3], roughness, metallic;
} EgretDraw3D;
typedef struct {
    uint32_t group_id, count, matrix_start, matrix_count, color_start, color_count;
    const float *matrices, *colors;
} EgretInstance3D;
typedef struct {
    uint8_t clear_rgba[4];
    float view_projection[16], eye[3], to_sun[3], sun[3], sky[3], ground[3], ambient[3];
    const EgretGeometry3D *geometries;
    const EgretDraw3D *draws;
    size_t geometry_count, draw_count;
    EgretDecoded2D hud;
} EgretDecoded3D;

/* Independent portable E3D9 ABI admission probe. */
uint32_t egret_world3d_instancing_version(void);
/* Independent E3DA simple-light mixed-material ABI admission probe. */
uint32_t egret_world3d_mixed_materials_version(void);
/* Independent E3DB composable frame ABI admission probe. Version 2 adds
 * LIT1 direct lighting (secondary directional, up to 8 points, fog).
 * Version 3 adds one directional shadow tile; v4 adds UV0 emissive/AO maps.
 * Version 6 adds one planar reflection target and independently ordered draws; v13 adds IBL; v14 adds bounded SHD2, v15 UVT1, v16 BIL1, v17 FOG2 and v18 SKY1. */
uint32_t egret_world3d_composable_version(void);
/* SMP1 minimum LOD in bits 11..12 for trilinear samplers. */
uint32_t egret_world3d_adaptive_sampler_version(void);
/* Independent E3G2 admission and live transaction payload counters. */
uint32_t egret_world3d_segmented_geometry_version(void);
size_t egret_world3d_staged_geometry_bytes(const EgretWorld3D *world);
size_t egret_world3d_geometry_assembly_peak(const EgretWorld3D *world);
EgretWorld3D *egret_world3d_create(void);
void egret_world3d_destroy(EgretWorld3D *world);
/* Full E3D1/2 with a transparent EGR2 overlay. Pass the existing 2D page registry.
 * 0 success, 1 malformed or unsupported, 2 missing page. On failure out is empty.
 * Keep packet alive and immutable until vertex/index data have been copied.
 * Descriptor arrays and HUD data last until the next decode/destroy of their owning
 * decoder. All calls are serialized on the renderer's thread. */
int32_t egret_world3d_decode(EgretWorld3D *world, EgretFrame2D *pages,
                            const uint8_t *packet, size_t length, uint32_t width,
                            uint32_t height, EgretDecoded3D *out);
/* Adds full E3D5 with four joint influences, up to 56 matrices per palette,
 * and opaque base-color draws. Preserves the descriptor layouts above.
 * Status, borrowed geometry and serialization follow egret_world3d_decode. */
int32_t egret_world3d_decode_portable(EgretWorld3D *world, EgretFrame2D *pages,
                                     const uint8_t *packet, size_t length, uint32_t width,
                                     uint32_t height, EgretDecoded3D *out);
/* Stage one E3G1 packet into a private generation, without drawing or committing.
 * The returned spans borrow this packet. Copy them to temporary GPU buffers
 * before the next call. Failure discards all temporary metadata, never the
 * prior committed set. Discard explicitly when the host's own upload fails. */
int32_t egret_world3d_stage_batch(EgretWorld3D *world, const uint8_t *packet, size_t length,
                                  const EgretGeometry3D **geometries, size_t *count);
void egret_world3d_discard_batches(EgretWorld3D *world);
/* Material factors and semantic texture slots for this draw. Base color uses
 * sRGB; normal and metallic-roughness use linear data. NULL for an absent draw.
 * The pointer is valid until the next decode or destruction. */
const EgretMaterial3D *egret_world3d_get_material(const EgretWorld3D *world, size_t draw_index);
/* Stage one complete or incremental E3D1..6 packet, or finalize an E3D7/E3D9/E3DA/E3DB
 * frame after all declared E3G1 batches or E3DB segmented E3G2 batches. A reset publishes only newly
 * staged meshes. An E3D7 delta with the retain bit (2) keeps hidden meshes
 * under the same 16 MiB and 64-definition limits; segmented E3DB expands residency to
 * 64 MiB while retaining 64 definitions. Legacy deltas prune hidden meshes. Geometry descriptors name
 * only definitions carried by this packet. Every draw, palette and HUD is current.
 * Status 4 requests the equivalent full frame for this tick. The confirmed
 * predecessor survives rejection. Finish with 1 only after successful submission;
 * 0 discards the candidate. Reset when its GPU buffers or generation are retired.
 * Full frames keep all supplied definitions. A delta without retention keeps only its drawn IDs. */
int32_t egret_world3d_decode_resident(EgretWorld3D *world, EgretFrame2D *pages,
                                     const uint8_t *packet, size_t length, uint32_t width,
                                     uint32_t height, EgretDecoded3D *out);
/* Like decode_resident, additionally admits E3DA mixed opaque instances and
 * ordinary blended draws. The original entry still refuses E3DA. */
int32_t egret_world3d_decode_mixed_resident(EgretWorld3D *world, EgretFrame2D *pages,
                                           const uint8_t *packet, size_t length, uint32_t width,
                                           uint32_t height, EgretDecoded3D *out);
/* Additionally admits E3DB, whose bounded lanes compose ordinary skinning,
 * instance groups, cutout/unlit/additive material modes and transparent
 * EGR2..6 HUD. Version 2 admits LIT1 direct lighting and fog; version 3
 * adds one directional shadow tile, v4 adds independent emissive/AO maps and
 * v6 adds bounded planar reflection. Arbitrary custom effects stay excluded.
 * For EGR3..6, out->hud is empty; borrow the full project HUD below. */
int32_t egret_world3d_decode_composable_resident(EgretWorld3D *world, EgretFrame2D *pages,
                                                const uint8_t *packet, size_t length, uint32_t width,
                                                uint32_t height, EgretDecoded3D *out);
/* CBR1 transparent coded HUD; old composable entry never interprets it as linear. */
int32_t egret_world3d_decode_composable_coded_resident(EgretWorld3D *world,EgretFrame2D *pages,
    const uint8_t *packet,size_t length,uint32_t width,uint32_t height,EgretDecoded3D *out);
/* Separately admitted LFR2 transparent E3DB HUD. Cache must be the actual
 * renderer owner; returned placement view is borrowed until next decode/reset. */
int32_t egret_world3d_decode_composable_layered_resident(EgretWorld3D *world,EgretFrame2D *pages,const EgretLayerCache2D *cache,
    const uint8_t *packet,size_t length,uint32_t width,uint32_t height,EgretDecoded3D *out);
const EgretLayerPlacement2D *egret_world3d_get_layered_hud(const EgretWorld3D *world,size_t *count);
/* 1 blended draw, 0 opaque/cutout (opacity 1), -1 absent/invalid.
 * The scalar is owned by the caller. A rejected decode or reset invalidates
 * all previous blend information. No existing descriptor layout changes. */
int32_t egret_world3d_get_blend(const EgretWorld3D *world, size_t draw_index, float *opacity);
/* The return flags are 1=cutout, 2=unlit, 4=additive, or -1 for an absent/invalid draw.
 * Alpha cutoff is defined only for cutout draws (zero otherwise). */
int32_t egret_world3d_get_material_modes(const EgretWorld3D *world, size_t draw_index, float *alpha_cutoff);
/* NULL for an EGR2 HUD, a rejected decode, or a reset. Borrowed advanced HUD
 * data lives until the next decode of either owning decoder or destruction. */
const EgretProjectFrame2D *egret_world3d_get_project_hud(const EgretWorld3D *world);
/* NULL when no LIT1 is present or the previous view was invalidated. Borrowed
 * until the next decode/reset/destroy. This descriptor has no GPU shadow data. */
const EgretLighting3D *egret_world3d_get_lighting(const EgretWorld3D *world);
/* Borrow the current main (0) or mirror (1) TIL1 view until next decode/reset.
 * NULL when absent. The table can be empty with independent mirror direct points. */
const EgretTiledLights3D *egret_world3d_get_tiled_lights(const EgretWorld3D *world,uint32_t mirror);
/* NULL when no directional tile exists, or the view was invalidated. */
const EgretShadow3D *egret_world3d_get_shadow(const EgretWorld3D *world);
/* SHD2 descriptors are borrowed until next decode/reset/destroy. Legacy tile is NULL.
 * Slot coordinates derive from index and atlas_size/2. Absent tile is NULL;
 * the per-draw caster mask is 0..15, or -1 when SHD2/draw is absent. */
const EgretAdvancedShadow3D *egret_world3d_get_advanced_shadow(const EgretWorld3D *world);
const EgretAdvancedShadowTile3D *egret_world3d_get_advanced_shadow_tile(const EgretWorld3D *world,size_t slot);
int32_t egret_world3d_get_advanced_shadow_mask(const EgretWorld3D *world,size_t draw_index);
/* Borrow current UVT1 row (ax,bx,tx,ay,by,ty), NULL means identity. */
const float *egret_world3d_get_uv_transform(const EgretWorld3D *world,size_t draw_index);
/* Borrow current BIL1 draw state or actual view basis (right/up/back).
 * mirror is 0 or 1; absent/out-of-range rows or view return NULL. */
const EgretBillboard3D *egret_world3d_get_billboard(const EgretWorld3D *world,size_t draw_index);
const float *egret_world3d_get_billboard_basis(const EgretWorld3D *world,uint32_t mirror);
/* Independent depth writes, returning 1/0 or -1 for an absent draw. */
int32_t egret_world3d_get_depth_write(const EgretWorld3D *world, size_t draw_index);
/* Draw policy: 1 casts, 2 receives, 8 shadow-only; -1 absent/invalid. */
int32_t egret_world3d_get_draw_shadow(const EgretWorld3D *world, size_t draw_index);
/* Color/data texture slots for a draw; NULL absent, reset or rejection. */
typedef struct { uint32_t flags,levels; float exposure,threshold,knee,intensity,vignette,brightness,contrast,saturation; } EgretWorldPost;
/* Borrowed scene-linear post descriptor, null when absent. */
const EgretWorldPost *egret_world3d_get_post(const EgretWorld3D *world);
/* Explicit trusted MSL profile; old and GLES decoders refuse this dialect. */
uint32_t egret_world3d_metal_hooks_version(void);
uint32_t egret_world3d_metal_post_version(void);
/* Returns 1 and writes two dimensions only if the frame needs a smaller Metal drawable. */
int32_t egret_world3d_fit_metal_target(const uint8_t*,size_t,uint32_t,uint32_t,uint32_t extent[2]);
int32_t egret_world3d_decode_composable_metal_resident(EgretWorld3D*,EgretFrame2D*,const EgretLayerCache2D*,const uint8_t*,size_t,uint32_t,uint32_t,EgretDecoded3D*);
typedef struct { uint32_t program,variant; float uniforms[16]; } EgretMetalHookDraw3D;
size_t egret_world3d_get_metal_hook_count(const EgretWorld3D*);
/* Stage source bytes and variant mask borrowed only for the current successful decode; 0 fragment, 1 normal, 2 vertex. */
const uint8_t *egret_world3d_get_metal_hook_source(const EgretWorld3D*,uint32_t program,uint32_t stage,size_t *length,uint32_t *variants);
const EgretMetalHookDraw3D *egret_world3d_get_metal_hook_draw(const EgretWorld3D*,size_t draw);
const uint8_t *egret_world3d_get_metal_post_source(const EgretWorld3D*,size_t *length);
const float *egret_world3d_get_metal_post_uniforms(const EgretWorld3D*);
/* Current inverse projection and depth effects, borrowed for this decode. */
typedef struct { uint32_t flags; float inverse_projection[16],ao[3]; } EgretDepthPost3D;
const EgretDepthPost3D *egret_world3d_get_depth_post(const EgretWorld3D *world);
const EgretSurfaceMaps3D *egret_world3d_get_surface_maps(const EgretWorld3D *world,size_t draw_index);
/* Borrow until the next decode/reset/destroy. Absent descriptors are NULL,
 * invalid mirror draw ordinals return UINT32_MAX. No imported texture ID. */
const EgretReflection3D *egret_world3d_get_reflection(const EgretWorld3D *world);
uint32_t egret_world3d_get_reflection_draw(const EgretWorld3D *world,size_t ordinal);
const EgretReflectionReceiver3D *egret_world3d_get_reflection_receiver(const EgretWorld3D *world,size_t ordinal);
/* Five per-use packed sampler codes, borrowed for the current decode. */
const uint32_t *egret_world3d_get_samplers(const EgretWorld3D *world,size_t draw_index);
/* V17 linear fog distances; the existing draw policy selects the same LIT1 color.
 * V18 sky shares the admitted IBL cube and derives exact camera inverse matrices.
 * Return 1 present, 0 absent (zero output), -1 invalid pointer. */
typedef struct { float intensity; uint32_t has_mirror; float main_inverse[16],mirror_inverse[16]; } EgretSky3D;
int32_t egret_world3d_get_linear_fog(const EgretWorld3D *world,float *out_near_far);
int32_t egret_world3d_get_sky(const EgretWorld3D *world,EgretSky3D *out);
/* 1 draw participates in the fog, 0 opts out/no LIT1, -1 absent/invalid. */
int32_t egret_world3d_get_draw_fog(const EgretWorld3D *world, size_t draw_index);
void egret_world3d_finish_resident(EgretWorld3D *world, uint32_t accepted);
void egret_world3d_reset_resident(EgretWorld3D *world);
/* E3D9/E3DA/E3DB only. Borrow full contiguous matrix (count*16) and optional color
 * (count*4) rows, plus independently changed ranges in row units. Colors
 * are NULL when absent. Ordinary draws return NULL. A rejected decode
 * exposes no descriptors. Lanes survive finish(0) for the caller's borrowed
 * lifetime, but only finish(1) publishes them as the next predecessor.
 * Decode, reset or destroy invalidates previous descriptors. */
/* Per-group bound of the successfully decoded current packet; zero on refusal/reset. */
uint32_t egret_world3d_instance_row_limit(const EgretWorld3D *world);
/* Borrowed IBL descriptor for the current accepted draw, NULL on refusal or absence. */
const EgretIbl3D *egret_world3d_get_ibl(const EgretWorld3D *world);
/* Copies current draw intensity/flags (0 success; 1 absent/refused). */
int32_t egret_world3d_get_ibl_material(const EgretWorld3D *world,size_t draw,float *intensity,uint32_t *flags);
const EgretInstance3D *egret_world3d_get_instances(const EgretWorld3D *world, size_t draw_index);
/* A borrowed array of column-major float32 matrices for this draw. A rigid or
 * absent draw returns NULL and sets count to zero. Every decode (including a
 * failure) or destroy invalidates all prior palette pointers from this decoder. */
const float *egret_world3d_get_palette(const EgretWorld3D *world, size_t draw_index, size_t *count);
#ifdef __cplusplus
}
#endif
#endif
