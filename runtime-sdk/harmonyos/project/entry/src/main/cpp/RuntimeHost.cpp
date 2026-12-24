// SPDX-License-Identifier: Apache-2.0
#include "RuntimeHost.h"
#include "RuntimeProfile.h"
#include <stdexcept>
#include <algorithm>
#include <cmath>
#include <cstring>
#include <GLES3/gl3.h>
#include <set>

#if defined(EGRET_HARMONY_LOG) && EGRET_HARMONY_LOG
#define EGRET_TIMED(step) const FrameTimes<>::Span timed(times_, FrameTimes<>::step)
#else
#define EGRET_TIMED(step)
#endif

#if defined(EGRET_HARMONY_LOG) && EGRET_HARMONY_LOG
#define EGRET_TIMED(step) const FrameTimes<>::Span timed(times_, FrameTimes<>::step)
#else
#define EGRET_TIMED(step)
#endif

namespace {
#if defined(EGRET_HARMONY_LOG) && EGRET_HARMONY_LOG
// Six words begin a 2D frame, the last of them the number of its draws and of the bounds of its effects.
uint32_t DrawsOf(const uint8_t* bytes, size_t length) {
    return length < 24 || std::memcmp(bytes, "EGR", 3) ? 0 : uint32_t(bytes[20]) | (uint32_t(bytes[21]) << 8) | (uint32_t(bytes[22]) << 16) | (uint32_t(bytes[23]) << 24);
}
#endif

constexpr EGLint ES3_BIT = 0x0040; // EGL_OPENGL_ES3_BIT_KHR

int64_t WorldId(const uint8_t* bytes, size_t length) {
    if (length < 8 || bytes[0] != 'E' || bytes[1] != '3' || bytes[2] != 'D') return -1;
    return uint32_t(bytes[4]) | (uint32_t(bytes[5]) << 8) |
           (uint32_t(bytes[6]) << 16) | (uint32_t(bytes[7]) << 24);
}
}

RuntimeHost::RuntimeHost() : owner_(std::this_thread::get_id()) {}
RuntimeHost::~RuntimeHost() { Detach(); }

void RuntimeHost::CheckThread() const {
    if (std::this_thread::get_id() != owner_) throw std::runtime_error("Harmony host must stay on its owning UI thread");
}

void RuntimeHost::Open(const uint8_t* script, size_t length, const std::string& filesDirectory, HarmonyResources resources, bool fillsWindow,
        const std::string& senses, const std::string& languages) {
    CheckThread();
    if (open_) throw std::runtime_error("Harmony host already open");
    scene_.Open(script, length, filesDirectory, std::move(resources), fillsWindow, senses, languages);
    scene_.Pause();
    open_ = true;
    fillsWindow_ = fillsWindow;
}

void RuntimeHost::Viewport(const SurfaceMeasure& measured) {
    CheckThread();
    // The script checks the numbers. The next frame has the new stage, and EGL takes its own size at the next swap.
    if (open_ && fillsWindow_) scene_.Viewport(measured);
}

std::string RuntimeHost::Place() {
    CheckThread();
    // Any other game keeps its shape, and the page knows where that is.
    return open_ && fillsWindow_ ? scene_.Place() : std::string{};
}

void RuntimeHost::Surface(uint64_t id) {
    CheckThread();
    if (!id) throw std::runtime_error("Invalid surface id");
    // A changed NativeWindow geometry invalidates held touch coordinate mappings.
    CancelPointers();
    if (surfaceId_ != id) {
        Detach();
        surfaceId_ = id;
    }
}

void RuntimeHost::ClearSurface(uint64_t id) {
    CheckThread();
    if (surfaceId_ != id) return;
    CancelPointers();
    Detach();
    surfaceId_ = 0;
}

void RuntimeHost::Active(bool active) {
    CheckThread();
    if (active_ == active) return;
    active_ = active;
    last_ = {};
    if (!active) {
        Detach();
        if (open_) scene_.Pause();
    } else if (open_) scene_.Resume();
}

void RuntimeHost::MemoryPressure(const std::string& level) {
    CheckThread();
    if (open_ && ready_) scene_.MemoryPressure(level);
}

void RuntimeHost::CancelPointers() {
    CheckThread();
    if (open_) scene_.CancelPointers();
}

void RuntimeHost::Pointer(const char* phase, int32_t id, double x, double y) {
    CheckThread();
    if (open_ && active_ && ready_ && surfaceId_ && std::isfinite(x) && std::isfinite(y))
        scene_.Pointer(phase, id, x, y);
}

int32_t RuntimeHost::ApplyPage(uint32_t slot, uint32_t w, uint32_t h, const uint8_t* data, size_t bytes, bool color, bool linear,bool compressed) {
    EGRET_TIMED(Pages);
    if (!data) return egret_renderer_release(renderer_, slot);
    if(compressed)return egret_renderer_upload_etc2(renderer_,slot,data,bytes);
    auto status = egret_renderer_upload(renderer_, slot, w, h, data, bytes);
    if (!status && linear) status = egret_renderer_prepare_world_data_page(renderer_, slot, data, bytes);
    if (!status && color) status = egret_renderer_prepare_world_page(renderer_, slot, data, bytes);
    return status;
}

JsScene::ApplyPage RuntimeHost::PageWriter() {
    return [this](uint32_t slot, uint32_t w, uint32_t h, const uint8_t* data, size_t bytes, bool color, bool linear,bool compressed) {
        return ApplyPage(slot, w, h, data, bytes, color, linear,compressed);
    };
}

bool RuntimeHost::Attach() {
    if (renderer_) return true;
    try {
        if (OH_NativeWindow_CreateNativeWindowFromSurfaceId(surfaceId_, &window_) != 0 || !window_)
            throw std::runtime_error("Cannot create Harmony NativeWindow");
        display_ = eglGetDisplay(EGL_DEFAULT_DISPLAY);
        if (display_ == EGL_NO_DISPLAY || !eglInitialize(display_, nullptr, nullptr) || !eglBindAPI(EGL_OPENGL_ES_API))
            throw std::runtime_error("Cannot initialize EGL");
        // Rust allocates its offscreen depth attachment only for World3D frames.
        constexpr EGLint configAttributes[] = { EGL_SURFACE_TYPE, EGL_WINDOW_BIT, EGL_RENDERABLE_TYPE, ES3_BIT,
            EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8, EGL_NONE };
        EGLConfig config;
        EGLint count = 0;
        if (!eglChooseConfig(display_, configAttributes, &config, 1, &count) || count != 1)
            throw std::runtime_error("No EGL GLES3 window config");
        constexpr EGLint contextAttributes[] = { EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE };
        context_ = eglCreateContext(display_, config, EGL_NO_CONTEXT, contextAttributes);
        surface_ = eglCreateWindowSurface(display_, config, reinterpret_cast<EGLNativeWindowType>(window_), nullptr);
        if (context_ == EGL_NO_CONTEXT || surface_ == EGL_NO_SURFACE ||
            !eglMakeCurrent(display_, surface_, surface_, context_)) throw std::runtime_error("Cannot bind GLES3 surface");
        eglSwapInterval(display_, 1);
        renderer_ = egret_renderer_create();
        if (!renderer_) throw std::runtime_error("Cannot create Rust renderer");
        ++epoch_;
        presentedWorld_ = -1;
        if (ready_ && !scene_.Publish(PageWriter())) {
            Detach();
            if (!Retry()) throw std::runtime_error("Harmony atlas recovery exhausted");
            return false;
        }
        pagesPublished_=ready_;
        return true;
    } catch (...) { Detach(); throw; }
}

/** Whether to go on with a new context after this one failed. A game that gives way to a small card may need a few of them. */
bool RuntimeHost::Retry() {
#if defined(EGRET_HARMONY_LOG) && EGRET_HARMONY_LOG
    LogBindings::Write("warn", "The graphics card failed in context " + std::to_string(epoch_) + ". Another one gets all pictures again.");
#endif
    return ++recoveryFailures_ < (scene_.GaveWay() ? 16u : 3u);
}

void RuntimeHost::Detach(bool lost) noexcept {
    presentedWorld_ = -1;
    pagesPublished_=false;layerPagesDuringOpening_=false;
    if (renderer_) {
        // Never issue GL deletion against a different or lost context generation.
        if (!lost && display_ != EGL_NO_DISPLAY && context_ != EGL_NO_CONTEXT && surface_ != EGL_NO_SURFACE &&
            eglMakeCurrent(display_, surface_, surface_, context_)) egret_renderer_destroy(renderer_);
        else egret_renderer_abandon(renderer_);
        renderer_ = nullptr;
    }
    if (display_ != EGL_NO_DISPLAY) {
        eglMakeCurrent(display_, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
        if (surface_ != EGL_NO_SURFACE) eglDestroySurface(display_, surface_);
        if (context_ != EGL_NO_CONTEXT) eglDestroyContext(display_, context_);
        eglTerminate(display_);
    }
    surface_ = EGL_NO_SURFACE;
    context_ = EGL_NO_CONTEXT;
    display_ = EGL_NO_DISPLAY;
    if (window_) OH_NativeWindow_DestroyNativeWindow(window_);
    window_ = nullptr;
}

bool RuntimeHost::Tick(uint32_t& width, uint32_t& height) {
    CheckThread();
    if (!open_ || !active_) return false;
    const auto now = std::chrono::steady_clock::now();
    if (last_ != std::chrono::steady_clock::time_point{}) {
        elapsed_ += std::min(250.0, std::chrono::duration<double, std::milli>(now - last_).count());
    }
    last_ = now;
    {
        EGRET_TIMED(Timers);
        scene_.Advance(elapsed_);
    }
    ready_ = scene_.Ready(width_, height_);
    const bool preparing=scene_.HasProgramPreparation(),layering=scene_.HasLayerCommands();
    // A game may wait for its shaders before its first frame, and only a context builds them.
    const EgretShaders* const shaders=scene_.Shaders();
    const bool shading=shaders&&egret_shaders_pending(shaders)!=0;
    if (!ready_&&!preparing&&!layering&&!shading) return false;
    if(ready_){width = width_; height = height_;}
    if (!surfaceId_) return ready_;
    if (!Attach()) return ready_;
    if ((eglGetCurrentContext() != context_ || eglGetCurrentSurface(EGL_DRAW) != surface_) &&
        !eglMakeCurrent(display_, surface_, surface_, context_)) {
        Detach(eglGetError() == EGL_CONTEXT_LOST);
        if (++recoveryFailures_ >= 3) throw std::runtime_error("Harmony context bind recovery exhausted");
        return ready_;
    }
    // Only a real EGL context can acknowledge a prepared program catalog.
    if(preparing)scene_.PreparePrograms([this](const uint8_t* data,size_t length){return egret_renderer_prepare_world_programs(renderer_,data,length);});
    // One step for each frame. A new context gets the list at least, of which its frames then build what they need.
    if(shading)egret_renderer_build_shaders(renderer_,shaders);
    else if(shaders)egret_renderer_adopt_shaders(renderer_,shaders);
    // A new context republishes its ordinary pages, then invalidates queued
    // commands from the old epoch before any layer operation is executed.
    int32_t layerState=1;
    if(ready_){
        if(!pagesPublished_){
            if(!scene_.Publish(PageWriter(),!layerPagesDuringOpening_)){
                Detach();if(!Retry())throw std::runtime_error("Harmony atlas recovery exhausted");return true;
            }
            pagesPublished_=true;layerPagesDuringOpening_=false;
        }
        layerState=scene_.LayerRestoreState(epoch_);
        if(layerState<0)throw std::runtime_error("Harmony retained layer recovery failed");
    }
    if(scene_.HasLayerCommands()){
        layerSession_=true;
        const bool complete=scene_.LayerCommands(epoch_,PageWriter(),[this](bool bake,const uint8_t *bytes,size_t length){
            return bake?egret_renderer_bake_layer(renderer_,bytes,length):egret_renderer_release_layer(renderer_,bytes,length);
        });
        if(!complete){Detach();if(!Retry())throw std::runtime_error("Harmony layer page recovery exhausted");return ready_;}
        if(!ready_)layerPagesDuringOpening_=true;
    }
    if(!ready_)return false;
    if(layerState==0)return true; // real recovery jobs must finish before capture
    EGLint physicalWidth = 0, physicalHeight = 0;
    if (!eglQuerySurface(display_, surface_, EGL_WIDTH, &physicalWidth) ||
        !eglQuerySurface(display_, surface_, EGL_HEIGHT, &physicalHeight)) {
        Detach(eglGetError() == EGL_CONTEXT_LOST);
        if (++recoveryFailures_ >= 3) throw std::runtime_error("Harmony surface query recovery exhausted");
        return true;
    }
    if (physicalWidth <= 0 || physicalHeight <= 0) return true;
    int32_t drawStatus = 0;
    int64_t candidate = -1;
    uint8_t format = 0;
    uint32_t resetFlags = 1;
    // A non-empty EGR8 or EGR9 clip table also requires the independent clip capability.
    const auto ProjectExtensionSupported=[](const uint8_t *data,size_t size){
        if(data[3]=='7')return egret_renderer_project_frame_version()>=7&&egret_renderer_project_clip_version()>=1;
        if(data[3]=='9'&&egret_renderer_project_shader_version()<1)return false;
        if((data[3]!='8'&&data[3]!='9')||size<32||egret_renderer_project_frame_version()<8||egret_renderer_project_tint_version()<1)return false;
        return !(data[24]||data[25]||data[26]||data[27])||egret_renderer_project_clip_version()>=1;
    };
    const auto draw = [&](const uint8_t* bytes, size_t length) {
        EGRET_TIMED(Draw);
#if defined(EGRET_HARMONY_LOG) && EGRET_HARMONY_LOG
        times_.Holds(DrawsOf(bytes, length));
#endif
        if(length>=4&&std::memcmp(bytes,"CBR1",4)==0){
            if(egret_renderer_project_srgb_blend_version()<1)return int32_t{1};
            return egret_renderer_draw(renderer_,bytes,length,physicalWidth,physicalHeight);
        }
        if(length>=4&&std::memcmp(bytes,"LFR1",4)==0){
            if(egret_renderer_project_layer_version()<1)return int32_t{1};
            return egret_renderer_draw(renderer_,bytes,length,physicalWidth,physicalHeight);
        }
        // An advanced HUD is admitted only by the actual linked EGR7 renderer
        // and the composable World3D envelope. Reject before entering GLES.
        if(length>=24 && bytes[0]=='E' && bytes[1]=='3' && bytes[2]=='D') {
            const uint32_t hud=uint32_t(bytes[8])|(uint32_t(bytes[9])<<8)|(uint32_t(bytes[10])<<16)|(uint32_t(bytes[11])<<24);
            if(hud>=24 && hud<=length-24) {
                const auto* tail=bytes+length-hud;
                // LFR2 belongs only to E3DB and preserves the raw HUD suffix
                // for streaming. Inspect the inner stage/clip profile, not the
                // retained placement envelope's byte-length field.
                if(std::memcmp(tail,"CBR1",4)==0){
                    const auto word=[](const uint8_t* p){return uint32_t(p[0])|(uint32_t(p[1])<<8)|(uint32_t(p[2])<<16)|(uint32_t(p[3])<<24);};
                    if(bytes[3]!='B'||egret_renderer_project_srgb_blend_version()<1||hud<48||word(tail+8)!=hud||
                        word(tail+12)!=hud-24||word(tail+16)||word(tail+20)||word(tail+4)!=word(bytes+4))return int32_t{1};
                    tail+=24;
                    if(word(tail+4)!=word(bytes+4)||tail[16]!=0)return int32_t{1};
                }
                if(std::memcmp(tail,"LFR2",4)==0){
                    const auto word=[](const uint8_t* p){return uint32_t(p[0])|(uint32_t(p[1])<<8)|(uint32_t(p[2])<<16)|(uint32_t(p[3])<<24);};
                    if(bytes[3]!='B'||egret_renderer_project_layer_version()<2||hud<120||word(tail+4)!=hud)return int32_t{1};
                    const uint32_t rows=word(tail+12);
                    if(!rows||rows>512||word(tail+16)||word(tail+20))return int32_t{1};
                    const uint32_t offset=24+72*rows;
                    if(offset>hud-24||word(tail+8)!=hud-offset)return int32_t{1};
                    tail+=offset;
                    if(word(tail+4)!=word(bytes+4)||tail[16]!=0)return int32_t{1};
                }
                if(tail[0]=='E' && tail[1]=='G' && tail[2]=='R' && (tail[3]>='7'&&tail[3]<='9') &&
                    (bytes[3]!='B' || !ProjectExtensionSupported(tail,length-(size_t)(tail-bytes)))) return int32_t{1};
            }
        }
        // The producer may supply an ID independent of this host's frame clock.
        if (!(bytes[0] == 'E' && bytes[1] == '3' && bytes[2] == 'G' && (bytes[3] == '1'||bytes[3]=='2'))) {
            candidate = WorldId(bytes, length);
            format = candidate >= 0 ? bytes[3] : 0;
            if ((format == '7' || format == '9' || format == 'A' || format == 'B') && length >= 164) resetFlags = (bytes[160] & 6u) | 1u;
        }
        // Standalone advanced 2D uses the shared GLES project executor. Keep
        // World3D and EGR2 on the existing portable-resident profile, with its
        // material and predecessor admission checks unchanged.
        if (bytes[0] == 'E' && bytes[1] == 'G' && bytes[2] == 'R' &&
            bytes[3] >= '3' && bytes[3] <= '9') {
            if (bytes[16] != 255) return int32_t{1}; // Opaque standalone target only.
            if (bytes[3]>='7'&&!ProjectExtensionSupported(bytes,length)) return int32_t{1};
            return egret_renderer_draw(renderer_, bytes, length, physicalWidth, physicalHeight);
        }
        if(bytes[0]=='E'&&bytes[1]=='3'&&bytes[2]=='G'&&bytes[3]=='2')
            return egret_renderer_draw_portable_composable_resident(renderer_,bytes,length,physicalWidth,physicalHeight);
        // E3DB extends the shared material profile, independently of GLES-only advanced effects.
        if (format == 'B' && bytes[0]=='E' && bytes[1]=='3' && bytes[2]=='D')
            return egret_renderer_draw_portable_composable_resident(renderer_, bytes, length, physicalWidth, physicalHeight);
        // E3DA uses its independent portable admission rather than the advanced
        // effect build flag. Its E3G1 batches are unchanged.
        if (format == 'A' && bytes[0]=='E' && bytes[1]=='3' && bytes[2]=='D')
            return egret_renderer_draw_portable_mixed_resident(renderer_, bytes, length, physicalWidth, physicalHeight);
        // Advanced packets use the same renderer and residency transaction as Android,
        // but only an explicitly prepared HAP enables this broader native profile.
        if (EGRET_HARMONY_ADVANCED_WORLD3D && bytes[0]=='E' && bytes[1]=='3' && (bytes[2]=='D' || bytes[2]=='G'))
            return egret_renderer_draw(renderer_, bytes, length, physicalWidth, physicalHeight);
        return egret_renderer_draw_portable_resident(renderer_, bytes, length, physicalWidth, physicalHeight);
    };
    // A frame that fails is asked for again as it was. In a window that a game fills it may have another size by then, so it is new.
    const uint32_t index = tick_;
    if (fillsWindow_) ++tick_;
    try {
        EGRET_TIMED(Script);
        drawStatus = scene_.Frame(index, epoch_, presentedWorld_, PageWriter(), draw);
        if (drawStatus == 4 && candidate >= 0) {
            const uint8_t expected = format == '3' ? '1' : format == '4' ? '2' : format == '7' ? '7' : format == '9' ? '9' : format == 'A' ? 'A' : format == 'B' ? 'B' : '5';
            drawStatus = scene_.RecoverFrame(epoch_, static_cast<uint32_t>(candidate), expected, resetFlags, draw);
        }
    } catch (...) {
        // Malformed input might follow partially applied page changes. Never
        // reuse that generation or acknowledge the candidate draw.
        Detach();
        throw;
    }
    if (drawStatus != 0 && drawStatus != 3) egret_renderer_discard_world_batches(renderer_);
    if (drawStatus == 3) {
        // Rust reports a GPU failure, which may also be a failed allocation.
        // Retire the whole EGL generation without issuing more GL calls on it.
        Detach(true);
        if (!Retry()) throw std::runtime_error("Harmony GLES recovery exhausted");
        return true;
    }
    if(drawStatus==5)throw std::runtime_error("Native trusted GLSL hook catalog failed to compile; see renderer diagnostics");
    if (drawStatus != 0) throw std::runtime_error("Rust rejected Harmony frame");
#if defined(EGRET_HARMONY_LOG) && EGRET_HARMONY_LOG
    // A test alone: what the picture that is about to be shown has at some places.
    if (static uint32_t turn = 0; ++turn % 90 == 0) {
        GLint bound = 0;
        const auto before = glGetError();
        glGetIntegerv(GL_READ_FRAMEBUFFER_BINDING, &bound);
        glBindFramebuffer(GL_READ_FRAMEBUFFER, 0);
        std::set<uint32_t> colours;
        for (int place = 0; place < 48; ++place) {
            uint32_t colour = 0;
            glReadPixels((place % 6 * 2 + 1) * physicalWidth / 12, (place / 6 * 2 + 1) * physicalHeight / 16, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE, &colour);
            colours.insert(colour & 0xffffff);
        }
        const auto after = glGetError();
        glBindFramebuffer(GL_READ_FRAMEBUFFER, GLuint(bound));
        char text[160];
        std::snprintf(text, sizeof text, "PICTURE %d by %d, %zu colours at 48 places, first %06x, errors %x %x, reset %x", physicalWidth, physicalHeight,
            colours.size(), *colours.begin(), before, after, eglGetError());
        LogBindings::Write("info", text);
    }
#endif
    bool shown = false;
    {
        EGRET_TIMED(Swap);
        shown = eglSwapBuffers(display_, surface_);
    }
#if defined(EGRET_HARMONY_LOG) && EGRET_HARMONY_LOG
    LogBindings::Write("info", times_.Shown(epoch_));
#endif
    if (!shown) {
        Detach(eglGetError() == EGL_CONTEXT_LOST);
        if (++recoveryFailures_ >= 3) throw std::runtime_error("Harmony presentation recovery exhausted");
        return true;
    }
    // The next VM frame may refer to geometry only once the surface accepted its predecessor.
    presentedWorld_ = candidate;
    recoveryFailures_ = 0;
    // A game that fills the window takes a new size only between frames that it knows to be on the screen.
    if(layerSession_||fillsWindow_)scene_.LayerFramePresented(index);
    if (!fillsWindow_) ++tick_;
    return true;
}

std::vector<HarmonyAssetRead> RuntimeHost::ReadRequests(uint32_t capacity) {
    CheckThread();
    return scene_.ReadRequests(capacity);
}

void RuntimeHost::ReadResult(uint32_t id, const uint8_t* data, size_t length) {
    CheckThread();
    scene_.ReadResult(id, data, length);
}

std::string RuntimeHost::EditorRequests() {
    CheckThread();
    return open_ ? scene_.EditorRequests() : std::string{};
}

void RuntimeHost::EditorResult(uint32_t id, bool confirmed, const std::string& text) {
    CheckThread();
    if (open_ && active_) scene_.EditorResult(id, confirmed, text);
}

void RuntimeHost::EditorEvent(uint32_t id, const std::string& type, const std::string& text) {
    CheckThread();
    if (open_ && active_) scene_.EditorEvent(id, type, text);
}

std::string RuntimeHost::NetworkRequests() {
    CheckThread();
    return scene_.NetworkRequests();
}

void RuntimeHost::NetworkResult(uint32_t id, bool ok, const std::string& text) {
    CheckThread();
    scene_.NetworkResult(id, ok, text);
}

std::string RuntimeHost::SenseRequests() {
    CheckThread();
    return open_ ? scene_.SenseRequests() : std::string{};
}

void RuntimeHost::SenseResult(uint32_t id, bool ok, const std::string& text) {
    CheckThread();
    // The answer to a permission may come while the page is not active yet.
    if (open_) scene_.SenseResult(id, ok, text);
}

std::string RuntimeHost::AudioRequests() {
    CheckThread();
    return open_ ? scene_.AudioRequests() : std::string{};
}

void RuntimeHost::AudioPlace(uint32_t id, double seconds, bool playing) {
    CheckThread();
    if (open_) scene_.AudioPlace(id, seconds, playing);
}

void RuntimeHost::AudioEnded(uint32_t id) {
    CheckThread();
    if (open_) scene_.AudioEnded(id);
}

void RuntimeHost::Close() {
    layerSession_=fillsWindow_=false;
    CheckThread();
    Detach();
    surfaceId_ = 0;
    active_ = ready_ = false;
    if (open_) {
        open_ = false;
        scene_.Close();
    }
}
