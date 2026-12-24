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

/* EGR9: draws and filters of the author's own shaders. The host registers the source of each program under a number, and
 * a frame says which numbers, which rows of parameters and which extra pages it uses. A command of kind EGRET_2D_SHADER
 * draws `count` indices from `first` on of the shader frame, not of the project frame; its page, policy and scissor are
 * those of any command, and what else a draw differs in stands at its vertices. Rows are bound by the window of 16 KiB
 * (1024 vectors) that a use names, so that no row lies across two windows. The conversions that every backend has to
 * agree on are written in runtime-sdk/desktop/host/src/shaders/custom.wgsl. */
enum { EGRET_2D_SHADER = 4, EGRET_2D_SHADER_POLICY = 8192 };
typedef struct {
    float position[2], uv[2];        /* uv: 0 to 1 over the logical picture, from its top left. */
    float light[4], dark[3];         /* Linear light of white and black. light[3] is the opacity, applied after the shader. */
    uint32_t row;                    /* First vector of the row, within the window. */
    float region[4];
    int32_t logical_trim[4], turn;   /* As in EgretCommand2D. */
} EgretShaderVertex2D;
enum { EGRET_SHADER_LOCAL = 1, EGRET_SHADER_TIME = 2, EGRET_SHADER_SCREEN = 4, EGRET_SHADER_VERTEX = 8, EGRET_SHADER_OFFSCREEN = 16 };
typedef struct {
    uint32_t number;                 /* The number under which the host registered it. */
    uint32_t stride;                 /* Vectors in a row. With EGRET_SHADER_LOCAL the first two are a b c d, tx ty 0 0. */
    uint32_t flags, textures;
    uint32_t columns, rows;          /* Cells of a picture for a vertex function; the vertices of a draw have them. 1 by 1 else. */
} EgretShaderProgram2D;
typedef struct {
    uint32_t program;                /* Index into the programs of the frame. */
    uint32_t window, row;            /* First vector of the window; for a filter also its row in the window. */
    uint32_t textures[4];            /* Page slots, 0 where unused. */
    uint32_t flags;                  /* EGRET_SHADER_CODES and the two after it. */
    uint32_t copies;                 /* 1: what is drawn so far is copied before this. Draws after it may read that copy too, so it is
                                      * made even where the program cannot be used or the scissor is empty. For a filter it is what
                                      * lies behind its group. A program that reads the screen has the last copy otherwise. */
    float bounds[4];                 /* A filter's box in frame coordinates: left, top, width, height, padding included. */
} EgretShaderUse2D;
/* CODES: the four texels of a smooth read are mixed by sRGB code. SOFT_PICTURE: the opacities that are read are those for
 * linear light, and the function gets those of a page. SOFT_RESULT: its result has those of a page, and is mixed with those
 * for linear light. See `page_alpha` and `light_alpha` in custom.wgsl. */
enum { EGRET_SHADER_CODES = 1, EGRET_SHADER_SOFT_PICTURE = 2, EGRET_SHADER_SOFT_RESULT = 4 };
typedef struct {
    float time;                      /* Seconds of the engine clock. */
    uint32_t reads_screen;           /* 1: the target budget holds one more physical plane for the copy. */
    const EgretShaderVertex2D *vertices;
    const uint32_t *indices;
    const float (*vectors)[4];
    const EgretShaderProgram2D *programs;
    size_t vertex_count, index_count, vector_count, program_count;
} EgretShaderFrame2D;
uint32_t egret_frame2d_project_shader_version(void);
/* 0 while the GLES renderer does not draw them. */
uint32_t egret_renderer_project_shader_version(void);
/* NULL for a frame without shaders. All borrowed until decode, page mutation or destruction. */
const EgretShaderFrame2D *egret_frame2d_get_shader_frame(const EgretFrame2D *decoder);
const EgretShaderUse2D *egret_frame2d_get_command_shader(const EgretFrame2D *decoder, size_t command_index);
/* The filters of a group in the order in which they run: over the finished group, before blur, glow, matrix and mask. */
const EgretShaderUse2D *egret_frame2d_get_effect_shaders(const EgretFrame2D *decoder, size_t effect_index, size_t *count);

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
