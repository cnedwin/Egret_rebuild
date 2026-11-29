// SPDX-License-Identifier: Apache-2.0
#ifndef EGRET_SAVE_H
#define EGRET_SAVE_H
#include <stdint.h>
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif

typedef struct EgretSaveStore EgretSaveStore;
/* The host supplies its private files directory. UTF-8 strings are length-delimited.
 * No JS or platform handle is retained. Destroy after the VM has retired its callbacks. */
EgretSaveStore* egret_save_open(const uint8_t* directory, size_t length);
void egret_save_destroy(EgretSaveStore* store);
/* Read invokes sink once for a present value, even when empty. The byte pointer
 * remains valid during sink only. Returns 0 success, 1 missing, 2 failure. */
typedef int32_t (*EgretSaveSink)(void* context, const uint8_t* utf8, size_t length);
int32_t egret_save_read(EgretSaveStore* store, const uint8_t* key, size_t key_length,
                        EgretSaveSink sink, void* context);
/* Return 0 on success, 2 on failure. Only acknowledge a completed filesystem transaction. */
int32_t egret_save_write(EgretSaveStore* store, const uint8_t* key, size_t key_length,
                         const uint8_t* value, size_t length);
int32_t egret_save_remove(EgretSaveStore* store, const uint8_t* key, size_t key_length);

#ifdef __cplusplus
}
#endif
#endif
