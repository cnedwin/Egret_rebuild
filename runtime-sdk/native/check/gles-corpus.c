// SPDX-License-Identifier: Apache-2.0
// Draws the shared 2D pixel corpora with the GLES renderer in a context of its own and holds what it drew to the colours
// that each case names. `check-gles-project.mjs` packs the corpora into one file and says how this is built, for a computer
// or, as a library that an activity calls, for a phone.
#include <EGL/egl.h>
#include <GLES3/gl3.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "egret_runtime.h"

typedef void (*Say)(const char *line);
typedef struct { const uint8_t *at, *end; } Reader;
typedef struct { EGLDisplay display; EGLContext context; EGLSurface surface; } Context;

static Say say_;
static void say(const char *format, ...) {
    char line[2400];
    va_list values;
    va_start(values, format);
    vsnprintf(line, sizeof line, format, values);
    va_end(values);
    say_(line);
}
static uint32_t word(Reader *from) {
    uint32_t value = 0;
    if (from->end - from->at < 4) { from->at = from->end; return 0; }
    memcpy(&value, from->at, 4);
    from->at += 4;
    return value;
}
static const uint8_t *bytes(Reader *from, uint32_t *length) {
    *length = word(from);
    if ((size_t)(from->end - from->at) < *length) *length = 0;
    const uint8_t *data = from->at;
    from->at += *length;
    return data;
}
static double now(void) {
    struct timespec time;
    clock_gettime(CLOCK_MONOTONIC, &time);
    return time.tv_sec * 1000.0 + time.tv_nsec / 1e6;
}

static int open_context(Context *made, int width, int height) {
    const EGLint config_wanted[] = {EGL_SURFACE_TYPE, EGL_PBUFFER_BIT, EGL_RENDERABLE_TYPE, 0x40, EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8, EGL_NONE};
    const EGLint context_wanted[] = {EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE}, surface_wanted[] = {EGL_WIDTH, width, EGL_HEIGHT, height, EGL_NONE};
    EGLConfig config;
    EGLint count = 0;
    made->display = eglGetDisplay(EGL_DEFAULT_DISPLAY);
    if (!eglInitialize(made->display, NULL, NULL) || !eglBindAPI(EGL_OPENGL_ES_API)
        || !eglChooseConfig(made->display, config_wanted, &config, 1, &count) || count != 1) return 0;
    made->context = eglCreateContext(made->display, config, EGL_NO_CONTEXT, context_wanted);
    made->surface = eglCreatePbufferSurface(made->display, config, surface_wanted);
    return eglMakeCurrent(made->display, made->surface, made->surface, made->context);
}
static void close_context(Context *made) {
    eglMakeCurrent(made->display, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
    eglDestroySurface(made->display, made->surface);
    eglDestroyContext(made->display, made->context);
}

/** Whether this context reads the codes of an sRGB texture too. The renderer reads its pages in another way where it does not. */
static const char *decode_control(void) {
    GLint count = 0;
    glGetIntegerv(GL_NUM_EXTENSIONS, &count);
    for (GLint i = 0; i < count; i++) {
        if (!strcmp((const char *)glGetStringi(GL_EXTENSIONS, (GLuint)i), "GL_EXT_texture_sRGB_decode")) return "with sRGB decode control";
    }
    return "without sRGB decode control";
}

typedef struct {
    char name[96];
    uint32_t width, height, pages, programs, expected, length;
    const uint8_t *packet;
    Reader page_data, program_data, probes;
} Case;

static void read_case(Reader *from, Case *test) {
    uint32_t length;
    const uint8_t *text = bytes(from, &length);
    memset(test, 0, sizeof *test);
    memcpy(test->name, text, length < sizeof test->name - 1 ? length : sizeof test->name - 1);
    test->width = word(from);
    test->height = word(from);
    test->pages = word(from);
    test->page_data = *from;
    for (uint32_t i = 0; i < test->pages; i++) { word(from); word(from); word(from); bytes(from, &length); }
    test->programs = word(from);
    test->program_data = *from;
    for (uint32_t i = 0; i < test->programs; i++) { word(from); bytes(from, &length); }
    test->packet = bytes(from, &test->length);
    test->expected = word(from);
    test->probes = *from;
    for (uint32_t i = 0; i < 6 * test->expected; i++) word(from);
}

/** Draws a case in a new context. With `builds`, its programs are built first, step by step; else its frame has to. */
static uint8_t *draw_case(const Case *test, const EgretShaders *shaders, int builds) {
    Context context = {0};
    uint8_t *pixels = NULL;
    uint32_t length;
    if (!open_context(&context, (int)test->width, (int)test->height)) { say("%s: no GLES 3 context", test->name); return NULL; }
    EgretRenderer *renderer = egret_renderer_create();
    Reader data = test->page_data;
    int status = renderer ? 0 : -1;
    for (uint32_t i = 0; i < test->pages && !status; i++) {
        const uint32_t slot = word(&data), width = word(&data), height = word(&data);
        const uint8_t *page = bytes(&data, &length);
        status = egret_renderer_upload(renderer, slot, width, height, page, length);
    }
    if (status) say("%s: a page was refused: %d", test->name, status);
    if (builds) {
        const double begin = now();
        int steps = 0, left = 1;
        double longest = 0;
        for (; left > 0 && steps < 4000; steps++) {
            const double before = now();
            left = egret_renderer_build_shaders(renderer, shaders);
            if (now() - before > longest) longest = now() - before;
            if (left > 0) nanosleep(&(struct timespec){0, 1000000}, NULL);
        }
        if (test->programs) say("%s: %u programs in %.1f ms, %d steps, the longest %.1f ms", test->name, test->programs, now() - begin, steps, longest);
    } else {
        // The renderer has the list, as after a context was lost, and nothing built.
        egret_renderer_adopt_shaders(renderer, shaders);
    }
    glFinish();
    const double begin = now();
    if (!status) status = egret_renderer_draw(renderer, test->packet, test->length, test->width, test->height);
    glFinish();
    if (test->programs && !status) {
        // What a frame with new shaders costs, next to one that has drawn with them before.
        const double first = now() - begin, again = now();
        status = egret_renderer_draw(renderer, test->packet, test->length, test->width, test->height);
        glFinish();
        say("%s: %s, first frame %.1f ms, next %.1f ms", test->name, builds ? "programs that were built before" : "a new context", first, now() - again);
    }
    if (status) say("%s: draw status %d", test->name, status);
    else {
        const size_t row = 4 * (size_t)test->width;
        pixels = malloc(2 * row * test->height);
        uint8_t *turned = pixels + row * test->height;
        glBindFramebuffer(GL_FRAMEBUFFER, 0);
        glReadPixels(0, 0, (GLsizei)test->width, (GLsizei)test->height, GL_RGBA, GL_UNSIGNED_BYTE, turned);
        for (uint32_t y = 0; y < test->height; y++) memcpy(pixels + y * row, turned + (test->height - 1 - y) * row, row);
        if (glGetError()) say("%s: GL error after the draw", test->name);
    }
    if (renderer) egret_renderer_destroy(renderer);
    close_context(&context);
    return pixels;
}

/** A program that no driver takes: whether its log names the line, and whether a renderer goes on after it. */
static int check_failure(Reader *from) {
    uint32_t length;
    const uint8_t *text = bytes(from, &length);
    const uint32_t line = word(from);
    char log[2300] = "", named[32];
    Context context = {0};
    if (!open_context(&context, 1, 1)) return 1;
    const EgretShaders *shaders = egret_shaders_create();
    EgretRenderer *renderer = egret_renderer_create();
    egret_shaders_register(shaders, 1, text, length);
    int steps = 0;
    // The program may be a draw or a filter, which are asked for differently.
    while (steps++ < 4000 && egret_shaders_state(shaders, 1, 0) == 0) {
        egret_renderer_build_shaders(renderer, shaders);
        nanosleep(&(struct timespec){0, 1000000}, NULL);
    }
    egret_shaders_log(shaders, 1, (uint8_t *)log, sizeof log - 1);
    snprintf(named, sizeof named, "\"line\":%u", line);
    const int wrong = egret_shaders_state(shaders, 1, 0) != 2 || !strstr(log, named) || !strstr(log, "\"stage\":\"compile\"")
        || egret_shaders_pending(shaders) || egret_renderer_build_shaders(renderer, shaders) != 0;
    say("%s a program that cannot be built: %s", wrong ? "FAIL" : "ok", log);
    egret_renderer_destroy(renderer);
    egret_shaders_destroy(shaders);
    close_context(&context);
    return wrong;
}

/** Gives the number of cases that failed. */
int egret_check_gles_corpus(const uint8_t *corpus, size_t size, Say line) {
    Reader from = {corpus, corpus + size};
    const uint32_t count = word(&from);
    int failed = 0, probes = 0;
    say_ = line;
    for (uint32_t index = 0; index < count; index++) {
        Case test;
        int wrong = 0, worst = 0;
        read_case(&from, &test);
        const EgretShaders *shaders = egret_shaders_create();
        Reader programs = test.program_data;
        for (uint32_t i = 0; i < test.programs; i++) {
            uint32_t length;
            const uint32_t number = word(&programs);
            const uint8_t *text = bytes(&programs, &length);
            if (!egret_shaders_register(shaders, number, text, length)) { say("%s: program %u was not taken", test.name, number); wrong++; }
            // One of the two is what it does.
            if (egret_shaders_state(shaders, number, 0) == 2) egret_shaders_state(shaders, number, 5);
        }
        uint8_t *image = draw_case(&test, shaders, 1);
        for (uint32_t number = 1; number <= test.programs; number++) {
            if (egret_shaders_state(shaders, number, 0) == 1 || egret_shaders_state(shaders, number, 5) == 1) continue;
            char log[2300] = "";
            egret_shaders_log(shaders, number, (uint8_t *)log, sizeof log - 1);
            say("%s: program %u: %s", test.name, number, log);
            wrong++;
        }
        if (!image) wrong++;
        for (uint32_t i = 0; image && i < test.expected; i++, probes++) {
            int32_t probe[6];
            for (int k = 0; k < 6; k++) probe[k] = (int32_t)word(&test.probes);
            const uint8_t *read = image + 4 * ((size_t)probe[1] * test.width + (size_t)probe[0]);
            int off = 0;
            for (int c = 0; c < 3; c++) if (abs(read[c] - probe[2 + c]) > off) off = abs(read[c] - probe[2 + c]);
            if (off > worst) worst = off;
            if (off > probe[5] || read[3] != 255) {
                wrong++;
                say("%s: (%d,%d) is %d,%d,%d,%d and not %d,%d,%d within %d", test.name, probe[0], probe[1], read[0], read[1], read[2], read[3], probe[2], probe[3], probe[4], probe[5]);
            }
        }
        const size_t length = 4 * (size_t)test.width * test.height;
        if (image && test.programs) {
            uint8_t *again = draw_case(&test, shaders, 0);
            if (!again || memcmp(again, image, length)) { wrong++; say("%s: another context that had built nothing draws it otherwise", test.name); }
            free(again);
        }
        free(image);
        egret_shaders_destroy(shaders);
        if (wrong || test.programs) say("%s %s, %u colours, at most %d off", wrong ? "FAIL" : "ok", test.name, test.expected, worst);
        failed += wrong > 0;
    }
    failed += check_failure(&from);
    say("%u cases, %d colours, %d failed", count, probes, failed);
    return failed;
}

#ifdef __ANDROID__
#include <android/log.h>
#include <jni.h>
static void to_log(const char *line) { __android_log_write(ANDROID_LOG_INFO, "EgretCorpus", line); }
JNIEXPORT jint JNICALL Java_org_example_egret_corpus_Corpus_check(JNIEnv *env, jclass self, jobject corpus) {
    Context context = {0};
    if (open_context(&context, 1, 1)) {
        say_ = to_log;
        say("%s, %s, %s, %s", glGetString(GL_VENDOR), glGetString(GL_RENDERER), glGetString(GL_VERSION), decode_control());
        close_context(&context);
    }
    return egret_check_gles_corpus((*env)->GetDirectBufferAddress(env, corpus), (size_t)(*env)->GetDirectBufferCapacity(env, corpus), to_log);
}
#else
static void to_output(const char *line) { puts(line); }
int main(int count, char **values) {
    FILE *file = count == 2 ? fopen(values[1], "rb") : NULL;
    if (!file) { fputs("usage: gles-corpus <corpus file>\n", stderr); return 2; }
    fseek(file, 0, SEEK_END);
    const long size = ftell(file);
    uint8_t *corpus = malloc((size_t)size);
    rewind(file);
    if (fread(corpus, 1, (size_t)size, file) != (size_t)size) return 2;
    fclose(file);
    Context context = {0};
    if (open_context(&context, 1, 1)) {
        printf("%s, %s, %s\n", glGetString(GL_RENDERER), glGetString(GL_VERSION), decode_control());
        close_context(&context);
    }
    return egret_check_gles_corpus(corpus, (size_t)size, to_output) ? 1 : 0;
}
#endif
