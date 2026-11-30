// SPDX-License-Identifier: Apache-2.0
#ifndef EGRET_ETC2_H
#define EGRET_ETC2_H
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
/* ECP1 straight-alpha ETC2/EAC RGBA8 full mip chain, world-only. Roles: color=1 / linear data=2. */
typedef struct {uint32_t width,height,level_count,roles;size_t payload_bytes;} EgretEtc2Info;
/* Validates all bounded levels without allocation; returns 0 or 1, resets out on refusal. */
int32_t egret_etc2_page_info(const uint8_t *packet,size_t length,EgretEtc2Info *out);
#ifdef __cplusplus
}
#endif
#endif
