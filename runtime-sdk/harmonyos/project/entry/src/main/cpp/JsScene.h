// SPDX-License-Identifier: Apache-2.0
#pragma once
#include <ark_runtime/jsvm.h>
#include <cstddef>
#include <cstdint>
#include <string>
#include <functional>
#include <vector>
#include "SaveBindings.h"
#include "ShaderBindings.h"
#include "RasterBindings.h"

#include "AudioBindings.h"
#include "LogBindings.h"

/** What the page measured of the surface, in pixels. The insets are left, top, right and bottom. */
struct SurfaceMeasure {
    uint32_t revision, width, height;
    double density;
    double insets[4];
};

struct HarmonyAssetRead {
    uint32_t id;
    std::string resource;
};

class JsScene {
public:
    JsScene() = default;
    JsScene(const JsScene&) = delete;
    JsScene& operator=(const JsScene&) = delete;
    ~JsScene();
    void Open(const uint8_t* source, size_t length, const std::string& filesDirectory, HarmonyResources resources, bool fillsWindow,
        const std::string& senses, const std::string& languages);
    void Viewport(const SurfaceMeasure& measured);
    std::string Place();
    void Advance(double elapsedMs);
    bool Ready(uint32_t& width, uint32_t& height);
    using ApplyPage = std::function<int32_t(uint32_t, uint32_t, uint32_t, const uint8_t*, size_t, bool, bool, bool)>;
    bool Publish(const ApplyPage& apply,bool fresh=true);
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
    bool HasLayerCommands();
    // Process actual binary layer operations after their immutable page changes.
    bool LayerCommands(uint32_t epoch,const ApplyPage& apply,const std::function<int32_t(bool,const uint8_t*,size_t)>& execute);
    int32_t LayerRestoreState(uint32_t epoch);
    void LayerFramePresented(uint32_t tick);
    /** The custom 2D shaders of the game, or null where it has none. */
    const EgretShaders* Shaders() const { return shaders_.List(); }
    bool HasProgramPreparation();
    void PreparePrograms(const std::function<int32_t(const uint8_t*,size_t)>& prepare);
    using DrawPacket = std::function<int32_t(const uint8_t*, size_t)>;
    int32_t Frame(uint32_t tick, uint32_t epoch, int64_t previous, const ApplyPage& apply, const DrawPacket& draw);
    int32_t RecoverFrame(uint32_t epoch, uint32_t frameId, uint8_t expectedFormat, uint32_t resetFlags, const DrawPacket& draw);
    void Pointer(const char* phase, int32_t id, double x, double y);
    void CancelPointers();
    /** Whether the game does with fewer pictures since the graphics card had no memory for one. Asked once. */
    bool GaveWay();
    void MemoryPressure(const std::string& level);
    void Pause();
    void Resume();
    void Close();

private:
    class Scope;
    JSVM_VM vm_ = nullptr;
    JSVM_Env env_ = nullptr;
    bool hasAssets_ = false;
    bool hasNetwork_ = false;
    bool hasSenses_ = false;
    bool gaveWay_ = false;
    SaveBindings saves_;
    ShaderBindings shaders_;
    RasterBindings raster_;

    AudioBindings audio_;
    LogBindings log_;
    JSVM_Value String(const char* value, size_t length);
    JSVM_Value Number(double value);
    JSVM_Value Get(JSVM_Value owner, const char* name);
    int32_t ApplyPages(JSVM_Value pages, bool changes, const ApplyPage& apply);
    int32_t DrawSequence(JSVM_Value packet, uint32_t epoch, uint32_t frameId, uint8_t recoveryFormat, uint32_t resetFlags, const DrawPacket& draw);
    int32_t DrawBuffer(JSVM_Value packet, const DrawPacket& draw);
    JSVM_Value Global(const char* name);
    JSVM_Value Call(const char* name, const JSVM_Value* args = nullptr, size_t count = 0);
    std::string Text(JSVM_Value value, size_t limit = 4096);
    uint32_t Unsigned(JSVM_Value value);
    void Require(JSVM_Status status, const char* operation);
    std::string Reason() noexcept;
    std::string Words(JSVM_Value value);
    void Dispose() noexcept;
};
