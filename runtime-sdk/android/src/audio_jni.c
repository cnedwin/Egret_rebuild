// SPDX-License-Identifier: Apache-2.0
#include <jni.h>
#include <aaudio/AAudio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "egret_audio.h"

#define JNI(name) Java_org_egret_runtime_player_PlayerPcmAudio_##name
#define MIXER(h) ((EgretAudioMixer *)(intptr_t)(h))
#define OUTPUT(h) ((PlayerAudioOutput *)(intptr_t)(h))

typedef struct {
    AAudioStream *stream;
    uintptr_t token;
} PlayerAudioOutput;

// Only the immutable registry token enters callbacks. Retirement makes any
// delayed callback silent without referring to the Java owner or native stream.
static aaudio_data_callback_result_t render(AAudioStream *stream, void *user, void *data, int32_t frames) {
    if (frames > 0)
        egret_audio_output_render((uintptr_t)user, data, (size_t)frames * 2);
    return AAUDIO_CALLBACK_RESULT_CONTINUE;
}

static void failed(AAudioStream *stream, void *user, aaudio_result_t error) {
    egret_audio_output_notify((uintptr_t)user, EGRET_AUDIO_OUTPUT_TERMINAL);
}

static void close_output(PlayerAudioOutput *output) {
    if (!output) return;
    egret_audio_output_retire(output->token);
    if (output->stream) AAudioStream_close(output->stream);
    free(output);
}

JNIEXPORT jlong JNICALL JNI(create)(JNIEnv *env, jclass cls) {
    return (jlong)(intptr_t)egret_audio_create();
}

JNIEXPORT void JNICALL JNI(destroy)(JNIEnv *env, jclass cls, jlong handle) {
    egret_audio_destroy(MIXER(handle));
}

JNIEXPORT jlong JNICALL JNI(openOutput)(JNIEnv *env, jclass cls, jlong handle) {
    PlayerAudioOutput *output = calloc(1, sizeof(*output));
    if (!output) return 0;
    output->token = egret_audio_output_open(MIXER(handle));
    AAudioStreamBuilder *builder = NULL;
    if (!output->token || AAudio_createStreamBuilder(&builder) != AAUDIO_OK) {
        close_output(output);
        return 0;
    }
    AAudioStreamBuilder_setDirection(builder, AAUDIO_DIRECTION_OUTPUT);
    AAudioStreamBuilder_setSharingMode(builder, AAUDIO_SHARING_MODE_SHARED);
    AAudioStreamBuilder_setPerformanceMode(builder, AAUDIO_PERFORMANCE_MODE_LOW_LATENCY);
    AAudioStreamBuilder_setFormat(builder, AAUDIO_FORMAT_PCM_I16);
    AAudioStreamBuilder_setSampleRate(builder, 48000);
    AAudioStreamBuilder_setChannelCount(builder, 2);
    AAudioStreamBuilder_setDataCallback(builder, render, (void*)output->token);
    AAudioStreamBuilder_setErrorCallback(builder, failed, (void*)output->token);
    aaudio_result_t result = AAudioStreamBuilder_openStream(builder, &output->stream);
    AAudioStreamBuilder_delete(builder);
    if (result != AAUDIO_OK || !output->stream
            || AAudioStream_getFormat(output->stream) != AAUDIO_FORMAT_PCM_I16
            || AAudioStream_getSampleRate(output->stream) != 48000
            || AAudioStream_getChannelCount(output->stream) != 2
            || AAudioStream_requestStart(output->stream) != AAUDIO_OK) {
        close_output(output);
        return 0;
    }
    return (jlong)(intptr_t)output;
}

JNIEXPORT jint JNICALL JNI(outputState)(JNIEnv *env, jclass cls, jlong handle) {
    PlayerAudioOutput *output = OUTPUT(handle);
    return output ? egret_audio_output_state(output->token) : EGRET_AUDIO_OUTPUT_MISSING;
}

JNIEXPORT jlong JNICALL JNI(outputToken)(JNIEnv *env, jclass cls, jlong handle) {
    PlayerAudioOutput *output = OUTPUT(handle);
    return output ? (jlong)output->token : 0;
}
JNIEXPORT jint JNICALL JNI(tokenState)(JNIEnv *env, jclass cls, jlong token) {
    return egret_audio_output_state((uintptr_t)token);
}

JNIEXPORT void JNICALL JNI(outputActive)(JNIEnv *env, jclass cls, jlong handle, jboolean active) {
    PlayerAudioOutput *output = OUTPUT(handle);
    if (!output || egret_audio_output_state(output->token) == EGRET_AUDIO_OUTPUT_TERMINAL) return;
    egret_audio_output_notify(output->token, active ? EGRET_AUDIO_OUTPUT_READY : EGRET_AUDIO_OUTPUT_INTERRUPTED);
    // A failed Android platform transition retires the output.
    aaudio_stream_state_t state = AAudioStream_getState(output->stream);
    if ((active && (state == AAUDIO_STREAM_STATE_STARTED || state == AAUDIO_STREAM_STATE_STARTING))
            || (!active && (state == AAUDIO_STREAM_STATE_PAUSED || state == AAUDIO_STREAM_STATE_PAUSING))) return;
    // Called on the asset worker. A very fast foreground reversal may arrive
    // while the previous transition is still pending, so allow that bounded
    // platform transition to settle before issuing its opposite request.
    if ((active && state == AAUDIO_STREAM_STATE_PAUSING)
            || (!active && state == AAUDIO_STREAM_STATE_STARTING)) {
        aaudio_stream_state_t settled = state;
        if (AAudioStream_waitForStateChange(output->stream, state, &settled, 200000000) != AAUDIO_OK) {
            egret_audio_output_notify(output->token, EGRET_AUDIO_OUTPUT_TERMINAL);
            return;
        }
    }
    aaudio_result_t result = active ? AAudioStream_requestStart(output->stream) : AAudioStream_requestPause(output->stream);
    if (result != AAUDIO_OK)
        egret_audio_output_notify(output->token, EGRET_AUDIO_OUTPUT_TERMINAL);
}

JNIEXPORT void JNICALL JNI(closeOutput)(JNIEnv *env, jclass cls, jlong handle) {
    close_output(OUTPUT(handle));
}

JNIEXPORT jint JNICALL JNI(reserve)(JNIEnv *env, jclass cls, jlong handle,
        jint first, jint count, jboolean loop, jfloat gain, jfloat pan) {
    if (first < 0 || count < 0) return 0;
    return (jint)egret_audio_reserve_deferred(MIXER(handle), first, count, loop, gain, pan);
}

JNIEXPORT jint JNICALL JNI(cached)(JNIEnv *env, jclass cls, jlong handle, jint id, jbyteArray path) {
    if (!path || (*env)->GetArrayLength(env, path) > 128 || id <= 0) return 2;
    jbyte *p = (*env)->GetByteArrayElements(env, path, NULL);
    if (!p) return 2;
    jint result = (jint)egret_audio_cached(MIXER(handle), id, (const uint8_t*)p, (*env)->GetArrayLength(env, path));
    (*env)->ReleaseByteArrayElements(env, path, p, JNI_ABORT);
    return result;
}

JNIEXPORT jboolean JNICALL JNI(load)(JNIEnv *env, jclass cls, jlong handle, jint id, jbyteArray path, jbyteArray asset) {
    if (!path || !asset || id <= 0) return JNI_FALSE;
    jsize n = (*env)->GetArrayLength(env, path), len = (*env)->GetArrayLength(env, asset);
    if (n <= 0 || n > 128 || len <= 0 || len > (16 << 20)) return JNI_FALSE;
    jbyte *p = (*env)->GetByteArrayElements(env, path, NULL);
    if (!p) return JNI_FALSE;
    jbyte *bytes = (*env)->GetByteArrayElements(env, asset, NULL);
    jboolean result = bytes && egret_audio_load(MIXER(handle), id, (const uint8_t*)p, n, (const uint8_t*)bytes, len);
    if (bytes) (*env)->ReleaseByteArrayElements(env, asset, bytes, JNI_ABORT);
    (*env)->ReleaseByteArrayElements(env, path, p, JNI_ABORT);
    return result;
}

JNIEXPORT jboolean JNICALL JNI(start)(JNIEnv *env, jclass cls, jlong handle, jint id) {
    return id > 0 && egret_audio_start(MIXER(handle), id);
}
JNIEXPORT jboolean JNICALL JNI(alive)(JNIEnv *env, jclass cls, jlong handle, jint id) {
    return id > 0 && egret_audio_alive(MIXER(handle), id);
}
JNIEXPORT jboolean JNICALL JNI(stop)(JNIEnv *env, jclass cls, jlong handle, jint id) {
    return id > 0 && egret_audio_stop(MIXER(handle), id);
}
JNIEXPORT jboolean JNICALL JNI(gain)(JNIEnv *env, jclass cls, jlong handle, jint id, jfloat value) {
    return id > 0 && egret_audio_gain(MIXER(handle), id, value);
}
JNIEXPORT jboolean JNICALL JNI(master)(JNIEnv *env, jclass cls, jlong handle, jfloat value) {
    return egret_audio_master(MIXER(handle), value);
}
JNIEXPORT jint JNICALL JNI(voiceVersionNative)(JNIEnv *env, jclass cls) { return (jint)egret_audio_voice_version(); }
JNIEXPORT jint JNICALL JNI(voice)(JNIEnv *env, jclass cls, jlong handle, jint first, jint count, jdouble start,
        jboolean loop, jfloat gain, jfloat pan, jdouble speed) {
    if (first < 0 || count < 0) return 0;
    return (jint)egret_audio_voice(MIXER(handle), first, count, start, loop, gain, pan, speed, true);
}
JNIEXPORT jboolean JNICALL JNI(begin)(JNIEnv *env, jclass cls, jlong handle) {
    return egret_audio_begin(MIXER(handle));
}
JNIEXPORT jboolean JNICALL JNI(fade)(JNIEnv *env, jclass cls, jlong handle, jint id, jfloat value, jfloat seconds) {
    return id >= 0 && egret_audio_fade(MIXER(handle), id, value, seconds);
}
JNIEXPORT jboolean JNICALL JNI(speed)(JNIEnv *env, jclass cls, jlong handle, jint id, jdouble value) {
    return id > 0 && egret_audio_speed(MIXER(handle), id, value);
}
JNIEXPORT jboolean JNICALL JNI(pan)(JNIEnv *env, jclass cls, jlong handle, jint id, jfloat value) {
    return id > 0 && egret_audio_pan(MIXER(handle), id, value);
}
JNIEXPORT jdouble JNICALL JNI(position)(JNIEnv *env, jclass cls, jlong handle, jint id) {
    return id > 0 ? egret_audio_position(MIXER(handle), id) : -1;
}
// The samples are copied before the call returns. The script keeps its buffer.
JNIEXPORT jboolean JNICALL JNI(store)(JNIEnv *env, jclass cls, jlong handle, jbyteArray name, jobject wav) {
    if (!name || !wav) return JNI_FALSE;
    const uint8_t *bytes = (*env)->GetDirectBufferAddress(env, wav);
    jlong size = (*env)->GetDirectBufferCapacity(env, wav);
    jsize n = (*env)->GetArrayLength(env, name);
    if (!bytes || size <= 0 || size > (16 << 20) || n <= 0 || n > 128) return JNI_FALSE;
    jbyte *p = (*env)->GetByteArrayElements(env, name, NULL);
    if (!p) return JNI_FALSE;
    jboolean result = egret_audio_store(MIXER(handle), (const uint8_t*)p, n, bytes, (size_t)size);
    (*env)->ReleaseByteArrayElements(env, name, p, JNI_ABORT);
    return result;
}
JNIEXPORT jboolean JNICALL JNI(forget)(JNIEnv *env, jclass cls, jlong handle, jbyteArray name) {
    if (!name || (*env)->GetArrayLength(env, name) > 128) return JNI_FALSE;
    jbyte *p = (*env)->GetByteArrayElements(env, name, NULL);
    if (!p) return JNI_FALSE;
    jboolean result = egret_audio_forget(MIXER(handle), (const uint8_t*)p, (*env)->GetArrayLength(env, name));
    (*env)->ReleaseByteArrayElements(env, name, p, JNI_ABORT);
    return result;
}
JNIEXPORT jint JNICALL JNI(limiterVersionNative)(JNIEnv *env,jclass cls){return egret_audio_limiter_version();}
JNIEXPORT jboolean JNICALL JNI(configureLimiterNative)(JNIEnv *env,jclass cls,jlong handle,jboolean enabled,jfloat threshold,jfloat knee,jfloat ratio,jfloat attack,jfloat release){
    return egret_audio_configure_limiter(MIXER(handle),enabled,threshold,knee,ratio,attack,release);
}
JNIEXPORT void JNICALL JNI(active)(JNIEnv *env, jclass cls, jlong handle, jboolean value) {
    egret_audio_active(MIXER(handle), value);
}
JNIEXPORT void JNICALL JNI(clear)(JNIEnv *env, jclass cls, jlong handle) {
    egret_audio_clear(MIXER(handle));
}

JNIEXPORT jlongArray JNICALL JNI(stats)(JNIEnv *env, jclass cls, jlong handle) {
    EgretAudioStats stats = {0};
    egret_audio_stats(MIXER(handle), &stats);
    jlong values[] = {
        (jlong)stats.frames, (jlong)stats.audible, (jlong)stats.left_peak, (jlong)stats.right_peak,
        (jlong)stats.voices, (jlong)stats.ready, (jlong)stats.cache_bytes
    };
    jlongArray result = (*env)->NewLongArray(env, sizeof(values) / sizeof(values[0]));
    if (result) (*env)->SetLongArrayRegion(env, result, 0, sizeof(values) / sizeof(values[0]), values);
    return result;
}
