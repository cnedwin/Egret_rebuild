// SPDX-License-Identifier: Apache-2.0
// A script, an EGL and a renderer that only say what the native host asks of them. The host itself is the packaged source.
// The test puts this file behind the names JsScene.h, EGL/egl.h and native_window/external_window.h.
#ifndef EGRET_HOST_FIXTURE
#define EGRET_HOST_FIXTURE
#include "egret_runtime.h"
#include <cstdint>
#include <cstdio>
#include <functional>
#include <string>
#include <vector>

using EGLint = int32_t;
using EGLBoolean = unsigned;
using EGLDisplay = void*;
using EGLContext = void*;
using EGLSurface = void*;
using EGLConfig = void*;
using EGLNativeWindowType = void*;
#define EGL_DEFAULT_DISPLAY nullptr
#define EGL_NO_DISPLAY nullptr
#define EGL_NO_CONTEXT nullptr
#define EGL_NO_SURFACE nullptr
enum : EGLint {
    EGL_SURFACE_TYPE = 1, EGL_WINDOW_BIT, EGL_RENDERABLE_TYPE, EGL_RED_SIZE, EGL_GREEN_SIZE, EGL_BLUE_SIZE, EGL_ALPHA_SIZE,
    EGL_NONE, EGL_CONTEXT_CLIENT_VERSION, EGL_WIDTH, EGL_HEIGHT, EGL_DRAW, EGL_OPENGL_ES_API, EGL_SUCCESS, EGL_CONTEXT_LOST
};
EGLDisplay eglGetDisplay(void*);
EGLBoolean eglInitialize(EGLDisplay, EGLint*, EGLint*);
EGLBoolean eglBindAPI(EGLint);
EGLBoolean eglChooseConfig(EGLDisplay, const EGLint*, EGLConfig*, EGLint, EGLint*);
EGLContext eglCreateContext(EGLDisplay, EGLConfig, EGLContext, const EGLint*);
EGLSurface eglCreateWindowSurface(EGLDisplay, EGLConfig, EGLNativeWindowType, const EGLint*);
EGLBoolean eglMakeCurrent(EGLDisplay, EGLSurface, EGLSurface, EGLContext);
EGLBoolean eglSwapInterval(EGLDisplay, EGLint);
EGLBoolean eglDestroySurface(EGLDisplay, EGLSurface);
EGLBoolean eglDestroyContext(EGLDisplay, EGLContext);
EGLBoolean eglTerminate(EGLDisplay);
EGLContext eglGetCurrentContext();
EGLSurface eglGetCurrentSurface(EGLint);
EGLBoolean eglQuerySurface(EGLDisplay, EGLSurface, EGLint, EGLint*);
EGLBoolean eglSwapBuffers(EGLDisplay, EGLSurface);
EGLint eglGetError();
struct OHNativeWindow { int value; };
int32_t OH_NativeWindow_CreateNativeWindowFromSurfaceId(uint64_t, OHNativeWindow**);
void OH_NativeWindow_DestroyNativeWindow(OHNativeWindow*);

struct HarmonyResources {};
struct SurfaceMeasure { uint32_t revision, width, height; double density; double insets[4]; };
struct HarmonyAssetRead { uint32_t id; std::string resource; };

/** The script side of the host. It draws one picture after another, and says which it was asked for and which the player saw. */
/** Whether the script says that it does with fewer pictures, each time a page or a frame has failed. */
inline bool givesWay = false;
/** How many shaders the script waits for, and whether it has any. */
inline int waitsForShaders = 0;
inline bool givesShaders = false;
/** The last character of the format that the script draws with. */
inline char frameFormat = '5';
inline bool scriptReady = true;
class JsScene {
public:
    const EgretShaders* Shaders() { return givesShaders ? reinterpret_cast<const EgretShaders*>(&givesShaders) : nullptr; }
    using ApplyPage = std::function<int32_t(uint32_t, uint32_t, uint32_t, const uint8_t*, size_t, bool, bool, bool)>;
    using DrawPacket = std::function<int32_t(const uint8_t*, size_t)>;
    bool ready = true;
    void Open(const uint8_t*, size_t, const std::string&, HarmonyResources, bool fills, const std::string&, const std::string&) { std::printf("open %d\n", fills); }
    void Viewport(const SurfaceMeasure& m) { std::printf("viewport %u %ux%u\n", m.revision, m.width, m.height); }
    std::string Place() { return "part"; }
    void Advance(double) {}
    bool Ready(uint32_t& width, uint32_t& height) { width = 720; height = 1280; return ready && scriptReady; }
    bool Publish(const ApplyPage& apply, bool = true) {
        const uint8_t pixel[4]{};
        std::printf("pages\n");
        return apply(1, 1, 1, pixel, sizeof pixel, false, false, false) == 0;
    }
    int32_t Frame(uint32_t tick, uint32_t epoch, int64_t, const ApplyPage&, const DrawPacket& draw) {
        uint8_t packet[32]{'E', 'G', 'R', uint8_t(frameFormat)};
        packet[16] = 255;
        std::printf("frame %u of context %u\n", tick, epoch);
        return draw(packet, sizeof packet);
    }
    int32_t RecoverFrame(uint32_t, uint32_t, uint8_t, uint32_t, const DrawPacket&) { return 1; }
    void LayerFramePresented(uint32_t tick) { std::printf("seen %u\n", tick); }
    int32_t LayerRestoreState(uint32_t) { return 1; }
    bool HasLayerCommands() { return false; }
    bool LayerCommands(uint32_t, const ApplyPage&, const std::function<int32_t(bool, const uint8_t*, size_t)>&) { return true; }
    bool HasProgramPreparation() { return false; }
    void PreparePrograms(const DrawPacket&) {}
    void Pointer(const char* phase, int32_t id, double x, double y) { std::printf("%s %d at %g,%g\n", phase, id, x, y); }
    void CancelPointers() { std::printf("let go\n"); }
    void Pause() { std::printf("pause\n"); }
    bool GaveWay() { return givesWay; }
    void MemoryPressure(const std::string& level) { std::printf("memory %s\n", level.c_str()); }
    void Resume() { std::printf("resume\n"); }
    void Close() { std::printf("close\n"); }
    std::vector<HarmonyAssetRead> ReadRequests(uint32_t) { return {}; }
    void ReadResult(uint32_t, const uint8_t*, size_t) {}
    std::string EditorRequests() { return {}; }
    void EditorResult(uint32_t, bool, const std::string&) {}
    void EditorEvent(uint32_t, const std::string&, const std::string&) {}
    std::string NetworkRequests() { return {}; }
    void NetworkResult(uint32_t, bool, const std::string&) {}
    std::string SenseRequests() { return {}; }
    void SenseResult(uint32_t, bool, const std::string&) {}
    std::string AudioRequests() { return {}; }
    void AudioPlace(uint32_t, double, bool) {}
    void AudioEnded(uint32_t) {}
};
#endif

#ifdef EGRET_HOST_MAIN
#undef EGRET_HOST_MAIN // The host includes this file again, for its names alone.
#include "RuntimeHost.h"
#include <cstring>
#include <iostream>
#include <sstream>

namespace {
// What the next draw and the next swap answer. Each happens once.
int32_t drawStatus = 0;
uint32_t shaderVersion = 1;
bool swapFails = false;
EGLint error = EGL_SUCCESS;
EGLContext current = nullptr;
int object = 0;
}
EGLDisplay eglGetDisplay(void*) { return &object; }
EGLBoolean eglInitialize(EGLDisplay, EGLint*, EGLint*) { return 1; }
EGLBoolean eglBindAPI(EGLint) { return 1; }
EGLBoolean eglChooseConfig(EGLDisplay, const EGLint*, EGLConfig* config, EGLint, EGLint* count) { *config = &object; *count = 1; return 1; }
EGLContext eglCreateContext(EGLDisplay, EGLConfig, EGLContext, const EGLint*) { return &object; }
EGLSurface eglCreateWindowSurface(EGLDisplay, EGLConfig, EGLNativeWindowType, const EGLint*) { return &object; }
EGLBoolean eglMakeCurrent(EGLDisplay, EGLSurface, EGLSurface, EGLContext context) { current = context; return 1; }
EGLBoolean eglSwapInterval(EGLDisplay, EGLint) { return 1; }
EGLBoolean eglDestroySurface(EGLDisplay, EGLSurface) { return 1; }
EGLBoolean eglDestroyContext(EGLDisplay, EGLContext) { return 1; }
EGLBoolean eglTerminate(EGLDisplay) { return 1; }
EGLContext eglGetCurrentContext() { return current; }
EGLSurface eglGetCurrentSurface(EGLint) { return current; }
EGLBoolean eglQuerySurface(EGLDisplay, EGLSurface, EGLint, EGLint* value) { *value = 1000; return 1; }
EGLBoolean eglSwapBuffers(EGLDisplay, EGLSurface) {
    const bool fails = swapFails;
    swapFails = false;
    if (fails) error = EGL_CONTEXT_LOST;
    return !fails;
}
EGLint eglGetError() { const auto last = error; error = EGL_SUCCESS; return last; }
int32_t OH_NativeWindow_CreateNativeWindowFromSurfaceId(uint64_t, OHNativeWindow** window) { *window = new OHNativeWindow{}; return 0; }
void OH_NativeWindow_DestroyNativeWindow(OHNativeWindow* window) { delete window; }

extern "C" {
EgretRenderer* egret_renderer_create(void) { std::printf("renderer\n"); return reinterpret_cast<EgretRenderer*>(&object); }
void egret_renderer_destroy(EgretRenderer*) { std::printf("renderer freed\n"); }
void egret_renderer_abandon(EgretRenderer*) { std::printf("renderer abandoned\n"); }
int32_t egret_renderer_upload(EgretRenderer*, uint32_t, uint32_t, uint32_t, const uint8_t*, size_t) { return 0; }
int32_t egret_renderer_upload_etc2(EgretRenderer*, uint32_t, const uint8_t*, size_t) { return 0; }
int32_t egret_renderer_prepare_world_page(EgretRenderer*, uint32_t, const uint8_t*, size_t) { return 0; }
int32_t egret_renderer_prepare_world_data_page(EgretRenderer*, uint32_t, const uint8_t*, size_t) { return 0; }
int32_t egret_renderer_prepare_world_programs(EgretRenderer*, const uint8_t*, size_t) { return 0; }
int32_t egret_renderer_release(EgretRenderer*, uint32_t) { return 0; }
int32_t egret_renderer_bake_layer(EgretRenderer*, const uint8_t*, size_t) { return 0; }
int32_t egret_renderer_release_layer(EgretRenderer*, const uint8_t*, size_t) { return 0; }
void egret_renderer_discard_world_batches(EgretRenderer*) {}
uint32_t egret_renderer_project_frame_version(void) { return 9; }
uint32_t egret_renderer_project_clip_version(void) { return 1; }
uint32_t egret_renderer_project_tint_version(void) { return 1; }
uint32_t egret_renderer_project_layer_version(void) { return 2; }
uint32_t egret_renderer_project_srgb_blend_version(void) { return 1; }
uint32_t egret_renderer_project_shader_version(void) { return shaderVersion; }
int32_t egret_shaders_pending(const EgretShaders*) { return waitsForShaders > 0; }
int32_t egret_renderer_build_shaders(EgretRenderer*, const EgretShaders*) { std::printf("shader built\n"); return --waitsForShaders; }
int32_t egret_renderer_adopt_shaders(EgretRenderer*, const EgretShaders*) { std::printf("shaders known\n"); return 0; }
int32_t egret_renderer_draw(EgretRenderer*, const uint8_t*, size_t, uint32_t, uint32_t) {
    const auto status = drawStatus;
    drawStatus = 0;
    return status;
}
int32_t egret_renderer_draw_portable_resident(EgretRenderer*, const uint8_t*, size_t, uint32_t, uint32_t) { return 1; }
int32_t egret_renderer_draw_portable_mixed_resident(EgretRenderer*, const uint8_t*, size_t, uint32_t, uint32_t) { return 1; }
int32_t egret_renderer_draw_portable_composable_resident(EgretRenderer*, const uint8_t*, size_t, uint32_t, uint32_t) { return 1; }
}

/** Runs one command of the test a line, and prints a line for everything that the host asks for. */
int main() {
    RuntimeHost host;
    std::string line;
    while (std::getline(std::cin, line)) {
        std::istringstream words(line);
        std::string name;
        int64_t value = 0;
        words >> name >> value;
        std::printf("> %s\n", line.c_str());
        try {
            if (name == "open") host.Open(nullptr, 0, "", {}, value != 0, "", "");
            else if (name == "surface") host.Surface(uint64_t(value));
            else if (name == "lose-surface") host.ClearSurface(uint64_t(value));
            else if (name == "active") host.Active(value != 0);
            else if (name == "viewport") host.Viewport({uint32_t(value), 1260, 2720, 3.5, {}});
            else if (name == "place") std::printf("place %s\n", host.Place().c_str());
            else if (name == "touch") host.Pointer("down", 1, 5, 6);
            else if (name == "draw-fails") drawStatus = int32_t(value);
            else if (name == "gives-way") givesWay = value != 0;
            else if (name == "shaders") { givesShaders = true; waitsForShaders = int(value); }
            else if (name == "shader-version") shaderVersion = uint32_t(value);
            else if (name == "format") frameFormat = char('0' + value);
            else if (name == "opening") scriptReady = value == 0;
            else if (name == "memory") host.MemoryPressure("critical");
            else if (name == "swap-fails") swapFails = true;
            else if (name == "close") host.Close();
            else if (name == "tick") {
                uint32_t width = 0, height = 0;
                if (!host.Tick(width, height)) std::printf("not ready\n");
            }
        } catch (const std::exception& failure) { std::printf("error: %s\n", failure.what()); }
    }
    std::printf("> end\n");
}
#endif
