// SPDX-License-Identifier: Apache-2.0
#ifndef EGRET_FRAME2D_H
#define EGRET_FRAME2D_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* A single render thread owns the backend-neutral decoder. Both decode functions
 * borrow its storage until the next decode (including World3D HUD) or destroy. */
typedef struct EgretFrame2D EgretFrame2D;
typedef struct { float position[2], uv[2]; uint8_t color[4]; } EgretVertex2D;
typedef struct {
    uint32_t page, first, count;
    float opacity, region[4];
    uint32_t scissor[4]; /* Physical left, top, width, height. */
} EgretDraw2D;
typedef struct {
    float logical_size[2];
    uint8_t clear_rgba[4];
    const EgretVertex2D *vertices;
    const EgretDraw2D *draws;
    size_t vertex_count, draw_count;
} EgretDecoded2D;

EgretFrame2D *egret_frame2d_create(void);
void egret_frame2d_destroy(EgretFrame2D *decoder);
/* Slots 1..255 reflect textures admitted by the owning GPU host. A 0x0 size releases a slot. */
int32_t egret_frame2d_page(EgretFrame2D *decoder, uint32_t slot, uint32_t width, uint32_t height);
/* A compressed world-only slot: 1=color, 2=linear data or 3=both. It cannot enter a HUD.
 * Ordinary registration and 0x0 release also retire this role descriptor. */
int32_t egret_frame2d_world_only_page(EgretFrame2D *decoder,uint32_t slot,uint32_t roles);
/* Baseline standalone EGR2 normal/nearest quads with an opaque clear.
 * Returns 0 on success, 1 for invalid/unsupported input, 2 for a missing page.
 * On failure out contains no borrowed pointers. Supply a valid readable packet and writable out. */
int32_t egret_frame2d_decode(EgretFrame2D *decoder, const uint8_t *packet, size_t length,
                             uint32_t width, uint32_t height, EgretDecoded2D *out);

enum {
    EGRET_2D_ARRAYS = 0, EGRET_2D_INDEXED = 1, EGRET_2D_ENTER = 2, EGRET_2D_EXIT = 3,
    EGRET_2D_MULTIPLY = 4, EGRET_2D_ADD = 8, EGRET_2D_LINEAR = 16, EGRET_2D_SCREEN = 512,
    EGRET_2D_ERASE = 4096            /* Only inside a group: 0 of the source, 1 - its alpha of the group. */
};
typedef struct {
    uint32_t kind, page, first, count, policy;
    float opacity, region[4];        /* Normalized texture crop (left, top, right, bottom). */
    uint32_t scissor[4];             /* Physical left, top, width, height. */
    int32_t logical_trim[4], turn;   /* Logical size and trim offset in texels. -1 = unmapped. */
} EgretCommand2D;
typedef struct {
    uint32_t scissor[4];
    int32_t blur_radius[2], spread_radius[2], shift[2]; /* Physical pixels, +y down. */
    uint32_t has_matrix, has_glow, inner, knockout, outline, glow_rgb;
    float strength, alpha, matrix[20]; /* Row-major 4 x 5, biases in byte units. */
} EgretEffect2D;
typedef struct {
    float logical_size[2];
    uint8_t clear_rgba[4];
    uint32_t auxiliary_count;        /* Peak full-size RGBA8 group and scratch planes. */
    const EgretVertex2D *vertices;
    const float (*lights)[4];        /* Linear RGBA per vertex, or NULL for all ones. */
    const uint32_t *indices;         /* Absolute vertex indices, in triangles. */
    const EgretCommand2D *commands;
    const EgretEffect2D *effects;
    size_t vertex_count, index_count, command_count, effect_count;
} EgretProjectFrame2D;

/* Independent EGR6 alpha mask extension. The inverse affine maps logical
 * stage coordinates to the effect-local half-open rect. A nearest alpha
 * sample from the live whole page multiplies the final premultiplied result. */
typedef struct {
    uint32_t page;
    float inverse[6], rect[4];
} EgretEffectMask2D;
uint32_t egret_frame2d_project_mask_version(void);
/* Returns NULL for an unmasked/invalid effect. Borrowed until the next decode
 * (including World3D HUD), page registration/replacement/release or destruction. */
const EgretEffectMask2D *egret_frame2d_get_effect_mask(const EgretFrame2D *decoder, size_t effect_index);

/* EGR7 frame-local affine clipping metadata. The inverse maps physical pixel
 * centers expressed in logical-stage coordinates to each local half-open
 * rectangle. The decoder does not establish an actual backend capability. */
typedef struct {
    float inverse[6], rect[4];
} EgretAffineClip2D;
uint32_t egret_frame2d_project_clip_version(void);
/* Independent EGR8 decoder metadata. Borrowed until decode, page mutation or destruction; absent count is zero/NULL.
 * Version 2 also decodes EGRET_2D_ERASE. */
uint32_t egret_frame2d_project_tint_version(void);
/* Bit 0 screen blend, bit 1 actual two-color coefficients, bit 2 erase blend. Zero for neutral/retired frames. */
uint32_t egret_frame2d_project_tint_modes(const EgretFrame2D *decoder);
typedef struct EgretDarkColor2D { float rgb[3]; } EgretDarkColor2D;
typedef struct EgretMaterialTint2D { float light[4], dark[3]; } EgretMaterialTint2D;
const EgretDarkColor2D *egret_frame2d_get_vertex_darks(const EgretFrame2D *decoder, size_t *count);
const EgretMaterialTint2D *egret_frame2d_get_command_tint(const EgretFrame2D *decoder, size_t command_index);
/* Return NULL and count=0 for the axis-only path or invalid index. Borrowed
 * until another decode (including World3D HUD), page mutation or destruction. */
const EgretAffineClip2D *egret_frame2d_get_command_clips(const EgretFrame2D *decoder, size_t command_index, size_t *count);
const EgretAffineClip2D *egret_frame2d_get_effect_clips(const EgretFrame2D *decoder, size_t effect_index, size_t *count);

/* Process-lifetime 256 x 256 table. Index by alpha * 256 + straight sRGB code
 * to obtain the encoded premultiplied linear channel used by the Native project renderer. */
const uint8_t *egret_frame2d_premultiplied_codes(void);

/* Standalone opaque-clear project frames EGR2 through EGR6. Commands retain painter
 * order. For arrays/indexed draws first and count are element offsets and lengths.
 * Enter/exit first identifies the matched effect. glow_rgb is packed 0xRRGGBB in sRGB.
 * Returns the same status codes as the baseline decoder. The physical root and
 * auxiliary planes must fit the shared 64 MiB limit. Failure clears the output.
 * Packet and output must be valid, disjoint, and separate from decoder storage. */
/* CBR1 normal-only standalone display-code UI. The checked target budget
 * includes the additional physical coded color plane. */
int32_t egret_frame2d_decode_coded_project(EgretFrame2D *decoder,const uint8_t *packet,size_t length,
    uint32_t width,uint32_t height,EgretProjectFrame2D *out);
int32_t egret_frame2d_decode_project(EgretFrame2D *decoder, const uint8_t *packet, size_t length,
                                    uint32_t width, uint32_t height, EgretProjectFrame2D *out);

#ifdef __cplusplus
}
#endif
#endif
