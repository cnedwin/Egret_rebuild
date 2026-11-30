// SPDX-License-Identifier: Apache-2.0
#ifndef EGRET_LAYERS2D_H
#define EGRET_LAYERS2D_H
#include "egret_frame2d.h"
#ifdef __cplusplus
extern "C" {
#endif

typedef struct EgretLayerCache2D EgretLayerCache2D;
typedef struct {uint32_t id,revision;} EgretLayerKey2D;
typedef struct {EgretLayerKey2D key;uint32_t width,height;} EgretLayerBake2D;
typedef struct {
    EgretLayerKey2D key;uint32_t has_effect,reserved;
    float rectangle[4],edges[4],multiply[3],add[3];
} EgretLayerPlacement2D;
/* Owner-thread APIs. Status 0 success, 1 invalid, 2 missing source/layer,
 * 3 stale/pending identity, 4 budget. The GPU owner executes and acknowledges
 * actual work; the ledger retains superseded bytes until complete_retirement. */
EgretLayerCache2D *egret_layers2d_create(void);
void egret_layers2d_destroy(EgretLayerCache2D *cache);
void egret_layers2d_reset(EgretLayerCache2D *cache);
size_t egret_layers2d_resident_bytes(const EgretLayerCache2D *cache);
size_t egret_layers2d_ready_count(const EgretLayerCache2D *cache);
/* The adopted nested draw frame borrows decoder buffers until the next decoder
 * operation. A successful begin must finish once, including GPU refusal. */
int32_t egret_layers2d_begin_bake(EgretLayerCache2D *cache,EgretFrame2D *decoder,const uint8_t *packet,size_t length,
    size_t other_texture_bytes,size_t texture_limit,EgretLayerBake2D *info,EgretProjectFrame2D *frame);
int32_t egret_layers2d_finish_bake(EgretLayerCache2D *cache,EgretLayerKey2D key,uint32_t accepted,EgretLayerKey2D *retired);
int32_t egret_layers2d_release(EgretLayerCache2D *cache,const uint8_t *packet,size_t length,EgretLayerKey2D *retired);
int32_t egret_layers2d_complete_retirement(EgretLayerCache2D *cache,EgretLayerKey2D key);
/* Placements and frame are borrowed separate native views; not GPU textures.
 * Layer placements live until another layer-cache operation. */
int32_t egret_layers2d_decode_frame(EgretLayerCache2D *cache,EgretFrame2D *decoder,const uint8_t *packet,size_t length,
    uint32_t width,uint32_t height,EgretProjectFrame2D *frame,const EgretLayerPlacement2D **placements,size_t *count);
#ifdef __cplusplus
}
#endif
#endif
