// SPDX-License-Identifier: Apache-2.0
#pragma once
#include "FrameTimes.h"
#include "JsScene.h"
#include "egret_runtime.h"
#include <EGL/egl.h>
#include <native_window/external_window.h>
#include <chrono>
#include <thread>

class RuntimeHost {
public:
    RuntimeHost();
    ~RuntimeHost();
    void Open(const uint8_t* script, size_t length, const std::string& filesDirectory, HarmonyResources resources, bool fillsWindow,
        const std::string& senses, const std::string& languages);
    void Surface(uint64_t id);
    void Viewport(const SurfaceMeasure& measured);
    std::string Place();
    void ClearSurface(uint64_t id);
    void Active(bool active);
    void MemoryPressure(const std::string& level);
    void CancelPointers();
    void Pointer(const char* phase, int32_t id, double x, double y);
    bool Tick(uint32_t& width, uint32_t& height);
    std::vector<HarmonyAssetRead> ReadRequests(uint32_t capacity);
    void ReadResult(uint32_t id, const uint8_t* data, size_t length);
    std::string EditorRequests();
    void EditorResult(uint32_t id, bool confirmed, const std::string& text);
    void EditorEvent(uint32_t id, const std::string& type, const std::string& text);
    std::string NetworkRequests();
    void NetworkResult(uint32_t id, bool ok, const std::string& text);
    std::string SenseRequests();
    void SenseResult(uint32_t id, bool ok, const std::string& text);
    std::string AudioRequests();
    void AudioPlace(uint32_t id, double seconds, bool playing);
    void AudioEnded(uint32_t id);
    void Close();
private:
    JsScene scene_;
    std::thread::id owner_;
    bool open_ = false, active_ = false, ready_ = false, fillsWindow_ = false;
    bool pagesPublished_ = false;
    bool layerPagesDuringOpening_=false,layerSession_=false;
    uint32_t tick_ = 0, width_ = 0, height_ = 0, recoveryFailures_ = 0;
    uint32_t epoch_ = 0;
    int64_t presentedWorld_ = -1;
    uint64_t surfaceId_ = 0;
    double elapsed_ = 0;
    std::chrono::steady_clock::time_point last_{};
    OHNativeWindow* window_ = nullptr;
    EGLDisplay display_ = EGL_NO_DISPLAY;
    EGLContext context_ = EGL_NO_CONTEXT;
    EGLSurface surface_ = EGL_NO_SURFACE;
    EgretRenderer* renderer_ = nullptr;
    // What a package for tests says of its frames.
    FrameTimes<> times_;
    void CheckThread() const;
    int32_t ApplyPage(uint32_t slot, uint32_t w, uint32_t h, const uint8_t* data, size_t bytes, bool color, bool linear,bool compressed);
    JsScene::ApplyPage PageWriter();
    bool Attach();
    bool Retry();
    void Detach(bool lost = false) noexcept;
};
