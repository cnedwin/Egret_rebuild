// SPDX-License-Identifier: Apache-2.0
#ifndef EGRET_WORLD3D_H
#define EGRET_WORLD3D_H
#include "egret_frame2d.h"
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
    uint32_t geometry, page, double_sided;
    float world[16], albedo[3], roughness, metallic;
} EgretDraw3D;
typedef struct {
    uint8_t clear_rgba[4];
    float view_projection[16], eye[3], to_sun[3], sun[3], sky[3], ground[3], ambient[3];
    const EgretGeometry3D *geometries;
    const EgretDraw3D *draws;
    size_t geometry_count, draw_count;
    EgretDecoded2D hud;
} EgretDecoded3D;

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
/* A borrowed array of column-major float32 matrices for this draw. A rigid or
 * absent draw returns NULL and sets count to zero. Every decode (including a
 * failure) or destroy invalidates all prior palette pointers from this decoder. */
const float *egret_world3d_get_palette(const EgretWorld3D *world, size_t draw_index, size_t *count);
#ifdef __cplusplus
}
#endif
#endif
