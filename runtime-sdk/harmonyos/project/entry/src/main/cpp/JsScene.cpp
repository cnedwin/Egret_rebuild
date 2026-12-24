// SPDX-License-Identifier: Apache-2.0
#include "JsScene.h"
#include "RuntimeProfile.h"
#include "egret_runtime.h"
#include "egret_etc2.h"
#include "egret_texture_budget.h"
#include <algorithm>
#include <mutex>
#include <stdexcept>
#include <cstring>
#include <unistd.h>
#include <utility>

namespace {
std::once_flag vmInit;
constexpr size_t MAX_SCRIPT_BYTES = 16 * 1024 * 1024;
constexpr size_t MAX_PAGE_BYTES = 64 * 1024 * 1024;
constexpr size_t MAX_ATLAS_BYTES = EGRET_TEXTURE_LIMIT;
constexpr size_t MAX_FRAME_BYTES = 2 * 1024 * 1024;
uint32_t Word(const uint8_t* bytes) {
    return uint32_t(bytes[0]) | (uint32_t(bytes[1]) << 8) |
           (uint32_t(bytes[2]) << 16) | (uint32_t(bytes[3]) << 24);
}
uint64_t PhoneMemory() {
    const long pages = sysconf(_SC_PHYS_PAGES), size = sysconf(_SC_PAGESIZE);
    return pages > 0 && size > 0 ? uint64_t(pages) * uint64_t(size) : 0;
}
}

// Scope handles are never persisted across native calls. All values and ArrayBuffer
// pointers remain on the opening thread, and are retired before leaving each scope.
class JsScene::Scope {
public:
    explicit Scope(JsScene& owner, bool handlesOnly = false) : scene_(owner) {
        try {
            if (!handlesOnly) {
                scene_.Require(OH_JSVM_OpenVMScope(scene_.vm_, &vm_), "open VM scope");
                scene_.Require(OH_JSVM_OpenEnvScope(scene_.env_, &env_), "open env scope");
            }
            scene_.Require(OH_JSVM_OpenHandleScope(scene_.env_, &handles_), "open handle scope");
        } catch (...) { End(); throw; }
    }
    ~Scope() { End(); }
private:
    JsScene& scene_;
    JSVM_VMScope vm_ = nullptr;
    JSVM_EnvScope env_ = nullptr;
    JSVM_HandleScope handles_ = nullptr;
    void End() noexcept {
        if (handles_) OH_JSVM_CloseHandleScope(scene_.env_, handles_);
        if (env_) OH_JSVM_CloseEnvScope(scene_.env_, env_);
        if (vm_) OH_JSVM_CloseVMScope(scene_.vm_, vm_);
    }
};

JsScene::~JsScene() { Dispose(); }

void JsScene::Require(JSVM_Status status, const char* operation) {
    if (status != JSVM_OK) {
        // Clear a failed invocation so that teardown can still retire the scene.
        const std::string reason = env_ ? Reason() : std::string{};
        throw std::runtime_error(std::string("Harmony JSVM ") + operation + ": " + std::to_string(status) +
            (reason.empty() ? reason : ", " + reason));
    }
}

/** What the script threw, in its own words. Nothing where it threw nothing or it cannot be told. */
std::string JsScene::Reason() noexcept {
    try {
        // A script that does not compile or run gives another status than a function that throws.
        bool pending = false;
        JSVM_Value exception = nullptr, text = nullptr;
        if (OH_JSVM_IsExceptionPending(env_, &pending) != JSVM_OK || !pending ||
            OH_JSVM_GetAndClearLastException(env_, &exception) != JSVM_OK || !exception) return {};
        if (OH_JSVM_CoerceToString(env_, exception, &text) == JSVM_OK) return Words(text);
        // An object that cannot become text has thrown again.
        OH_JSVM_GetAndClearLastException(env_, &exception);
    } catch (...) { /* The status says enough. */ }
    return {};
}

/** The beginning of a message, which says what went wrong: at most 2 KiB of it. */
std::string JsScene::Words(JSVM_Value value) {
    std::string words(2049, '\0');
    size_t length = 0;
    if (OH_JSVM_GetValueStringUtf8(env_, value, words.data(), words.size(), &length) != JSVM_OK)
        throw std::runtime_error("Unreadable Harmony message");
    words.resize(std::min(length, words.size() - 1));
    return words;
}

JSVM_Value JsScene::String(const char* value, size_t length) {
    JSVM_Value result;
    Require(OH_JSVM_CreateStringUtf8(env_, value, length, &result), "create string");
    return result;
}

JSVM_Value JsScene::Number(double value) {
    JSVM_Value result;
    Require(OH_JSVM_CreateDouble(env_, value, &result), "create number");
    return result;
}

JSVM_Value JsScene::Get(JSVM_Value owner, const char* name) {
    JSVM_Value result;
    Require(OH_JSVM_GetNamedProperty(env_, owner, name, &result), "get property");
    return result;
}

JSVM_Value JsScene::Global(const char* name) {
    JSVM_Value global;
    Require(OH_JSVM_GetGlobal(env_, &global), "get global");
    return Get(global, name);
}

JSVM_Value JsScene::Call(const char* name, const JSVM_Value* args, size_t count) {
    JSVM_Value global, result;
    Require(OH_JSVM_GetGlobal(env_, &global), "get global");
    Require(OH_JSVM_CallFunction(env_, global, Get(global, name), count, args, &result), name);
    return result;
}

std::string JsScene::Text(JSVM_Value value, size_t limit) {
    size_t length = 0;
    Require(OH_JSVM_GetValueStringUtf8(env_, value, nullptr, 0, &length), "get string size");
    if (length > limit) throw std::runtime_error("Harmony string exceeds bridge limit");
    std::string result(length + 1, '\0');
    Require(OH_JSVM_GetValueStringUtf8(env_, value, result.data(), result.size(), &length), "read string");
    result.resize(length);
    return result;
}

uint32_t JsScene::Unsigned(JSVM_Value value) {
    uint32_t result;
    Require(OH_JSVM_GetValueUint32(env_, value, &result), "get unsigned integer");
    return result;
}

void JsScene::Open(const uint8_t* source, size_t length, const std::string& filesDirectory, HarmonyResources resources, bool fillsWindow,
        const std::string& senses, const std::string& languages) {
    if (vm_ || !source || !length || length > MAX_SCRIPT_BYTES) throw std::runtime_error("Invalid Harmony game bundle");
    try {
        std::call_once(vmInit, [&] {
            JSVM_InitOptions init{};
            Require(OH_JSVM_Init(&init), "initialize");
        });
        JSVM_CreateVMOptions options{};
        Require(OH_JSVM_CreateVM(&options, &vm_), "create VM");
        JSVM_VMScope scope = nullptr;
        Require(OH_JSVM_OpenVMScope(vm_, &scope), "initialize scope");
        const auto status = OH_JSVM_CreateEnv(vm_, 0, nullptr, &env_);
        OH_JSVM_CloseVMScope(vm_, scope);
        Require(status, "create environment");

        Scope active(*this);
        saves_.Install(env_, filesDirectory);
        shaders_.Install(env_);
        raster_.Install(env_);
#if defined(EGRET_HARMONY_LOG) && EGRET_HARMONY_LOG
        log_.Install(env_);
#endif

        audio_.Install(env_, std::move(resources));
        // Negotiate E3D9/E3DA/E3DB from the actual linked renderer, not the build profile.
        JSVM_Value global;
        Require(OH_JSVM_GetGlobal(env_, &global), "get renderer capability global");
        Require(OH_JSVM_SetNamedProperty(env_,global,"EgretHarmonyProjectFrameVersion",Number(egret_renderer_project_frame_version())),"publish project frame capability");
        Require(OH_JSVM_SetNamedProperty(env_,global,"EgretHarmonyProjectClipVersion",Number(egret_renderer_project_clip_version())),"publish affine clip capability");
        Require(OH_JSVM_SetNamedProperty(env_,global,"EgretHarmonyProjectTintVersion",Number(egret_renderer_project_tint_version())),"publish Spine tint capability");
        Require(OH_JSVM_SetNamedProperty(env_,global,"EgretHarmonyProjectSrgbBlendVersion",Number(egret_renderer_project_srgb_blend_version())),"publish coded UI capability");
        Require(OH_JSVM_SetNamedProperty(env_,global,"EgretHarmonyProjectLayerVersion",Number(egret_renderer_project_layer_version())),"publish retained layer capability");
        Require(OH_JSVM_SetNamedProperty(env_, global, "EgretHarmonyProjectMaskVersion",
                    Number(egret_renderer_project_mask_version())), "publish alpha mask capability");
        Require(OH_JSVM_SetNamedProperty(env_, global, "EgretHarmonyWorldInstancingVersion",
                    Number(egret_renderer_world_instancing_version())), "publish instancing capability");
        Require(OH_JSVM_SetNamedProperty(env_, global, "EgretHarmonyWorldMixedMaterialsVersion",
                    Number(egret_renderer_world_mixed_materials_version())), "publish mixed-material capability");
        Require(OH_JSVM_SetNamedProperty(env_,global,"EgretHarmonyWorldSegmentedGeometryVersion",Number(egret_renderer_world_segmented_geometry_version())),"publish segmented geometry capability");
        Require(OH_JSVM_SetNamedProperty(env_, global, "EgretHarmonyWorldAdaptiveSamplerVersion",
                    Number(egret_renderer_world_adaptive_sampler_version())), "publish sampler adaptation capability");
        Require(OH_JSVM_SetNamedProperty(env_, global, "EgretHarmonyWorldComposableVersion",
                    Number(egret_renderer_world_composable_version())), "publish composable capability");
        Require(OH_JSVM_SetNamedProperty(env_,global,"EgretHarmonyWorldComposableGlslHooksVersion",
                    Number(egret_renderer_world_composable_glsl_hooks_version())),"publish trusted GLSL capability");
        Require(OH_JSVM_SetNamedProperty(env_,global,"EgretHarmonyWorldCompressedEtc2Version",Number(egret_renderer_world_compressed_etc2_version())),"publish ETC2 capability");
        Require(OH_JSVM_SetNamedProperty(env_,global,"EgretHarmonyWorldProgramPrewarmVersion",
                    Number(egret_renderer_world_program_prewarm_version())),"publish native program preparation capability");
        Require(OH_JSVM_SetNamedProperty(env_,global,"EgretHarmonyWorldSceneScaleVersion",
                    Number(egret_renderer_world_scene_scale_version())),"publish scene scale capability");
        // A game may wait for its surface only where the page has said that it measures one.
        Require(OH_JSVM_SetNamedProperty(env_, global, "EgretHarmonyViewportVersion", Number(fillsWindow ? 1 : 0)), "publish surface measure");
        // The text editor of the page hides a password.
        Require(OH_JSVM_SetNamedProperty(env_, global, "EgretHarmonyTextEditorPasswordVersion", Number(1)), "publish password editor");
        // It takes over what a game writes into its open field.
        Require(OH_JSVM_SetNamedProperty(env_, global, "EgretHarmonyTextEditorValueVersion", Number(1)), "publish written editor");
        // How much of pictures stays on the graphics card, by the memory of the phone, and how much one frame may need.
        Require(OH_JSVM_SetNamedProperty(env_, global, "EgretHarmonyTextureBudget", Number(egret_texture_budget(PhoneMemory()))), "publish texture budget");
        Require(OH_JSVM_SetNamedProperty(env_, global, "EgretHarmonyTextureLimit", Number(EGRET_TEXTURE_LIMIT)), "publish texture limit");
        // The senses of the phone that the page has for this game, by name.
        Require(OH_JSVM_SetNamedProperty(env_, global, "EgretHarmonySenses", String(senses.data(), senses.size())), "publish senses");
        hasSenses_ = !senses.empty();
        // The languages of the system, which the script engine does not know, with a comma between two.
        Require(OH_JSVM_SetNamedProperty(env_, global, "EgretHarmonyLanguages", String(languages.data(), languages.size())), "publish languages");
#if defined(EGRET_HARMONY_JS_INSPECTOR) && EGRET_HARMONY_JS_INSPECTOR
        OH_JSVM_OpenInspector(env_, "127.0.0.1", 9229);
#endif
        JSVM_Script script = nullptr;
        JSVM_Value result;
        bool rejected = false;
        Require(OH_JSVM_CompileScript(env_, String(reinterpret_cast<const char*>(source), length),
                                      nullptr, 0, false, &rejected, &script), "compile packaged scene");
        Require(OH_JSVM_RunScript(env_, script, &result), "run packaged scene");
        Require(OH_JSVM_GetValueBool(env_, Global("EgretHarmonyHasAssets"), &hasAssets_), "asset manifest flag");
        Require(OH_JSVM_GetValueBool(env_, Global("EgretHarmonyHasNetwork"), &hasNetwork_), "network flag");
        Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_), "initial microtasks");
    } catch (...) {
        Dispose();
        throw;
    }
}

void JsScene::Advance(double elapsedMs) {
    Scope active(*this);
    const JSVM_Value args[] = { Number(elapsedMs) };
    Call("EgretHarmonyTick", args, 1);
    bool processed = false;
    // Only a bounded number of host jobs is serviced per animation iteration.
    for (int i = 0; i < 8; ++i) {
        Require(OH_JSVM_PumpMessageLoop(vm_, &processed), "pump JSVM");
        if (!processed) break;
    }
    Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_), "tick microtasks");
}

bool JsScene::Ready(uint32_t& width, uint32_t& height) {
    Scope active(*this);
    auto state = Global("EgretHarmonyStatus");
    auto label = Text(Get(state, "state"));
    if (label == "error") throw std::runtime_error(Words(Get(state, "message")));
    if (label == "opening") return false;
    if (label != "ready") throw std::runtime_error("Unexpected Harmony scene state");
    width = Unsigned(Get(state, "width"));
    height = Unsigned(Get(state, "height"));
    if (!width || !height || width > 16384 || height > 16384) throw std::runtime_error("Invalid Harmony stage");
    return true;
}

bool JsScene::Publish(const ApplyPage& apply,bool fresh) {
    Scope active(*this);
    JSVM_Value value;Require(OH_JSVM_GetBoolean(env_,fresh,&value),"layer page generation");
    return ApplyPages(Call("EgretHarmonyPages",&value,1), !fresh, apply) == 0;
}

int32_t JsScene::ApplyPages(JSVM_Value pages, bool changes, const ApplyPage& apply) {
    uint32_t count = 0;
    Require(OH_JSVM_GetArrayLength(env_, pages, &count), "page count");
    if (count > (changes ? 510u : 255u)) throw std::runtime_error("Too many Harmony pages");
    size_t total = 0;
    bool released[256]{}, uploaded[256]{};
    bool uploading = false;
    for (uint32_t index = 0; index < count; ++index) {
        JSVM_Value page;
        Require(OH_JSVM_GetElement(env_, pages, index, &page), "page");
        const uint32_t slot = Unsigned(Get(page, "slot"));
        if (!slot || slot > 255) throw std::runtime_error("Invalid Harmony page slot");
        const auto usage = [&](const char* key) {
            bool tagged = false, value = false;
            Require(OH_JSVM_HasNamedProperty(env_, page, key, &tagged), "check page usage");
            if (tagged) Require(OH_JSVM_GetValueBool(env_, Get(page, key), &value), "read page usage");
            return value;
        };
        if (changes && usage("release")) {
            if (uploading || released[slot]) throw std::runtime_error("Invalid Harmony release order");
            released[slot] = true;
            const auto status = apply(slot, 0, 0, nullptr, 0, false, false,false);
            if (status) return status;
            continue;
        }
        if (uploaded[slot]) throw std::runtime_error("Duplicate Harmony page upload");
        uploading = uploaded[slot] = true;
        if(usage("compressedEtc2")){
            void* packet=nullptr;size_t length=0;EgretEtc2Info info{};
            Require(OH_JSVM_GetArraybufferInfo(env_,Get(page,"data"),&packet,&length),"ETC2 page bytes");
            if(egret_etc2_page_info(static_cast<const uint8_t*>(packet),length,&info)!=0)throw std::runtime_error("Invalid Harmony ETC2 page");
            const size_t charge=static_cast<size_t>(info.width)*info.height*4;
            if(charge>MAX_ATLAS_BYTES-total)throw std::runtime_error("Invalid Harmony ETC2 atlas budget");
            total+=charge;const auto status=apply(slot,info.width,info.height,static_cast<const uint8_t*>(packet),length,(info.roles&1)!=0,(info.roles&2)!=0,true);
            if(status)return status;continue;
        }
        const uint32_t w = Unsigned(Get(page, "width")), h = Unsigned(Get(page, "height"));
        const bool worldColor = usage("worldColor"), worldData = usage("worldData");
        void* data = nullptr;
        size_t length = 0;
        Require(OH_JSVM_GetArraybufferInfo(env_, Get(page, "data"), &data, &length), "page bytes");
        if (!w || !h || w > 16384 || h > 16384 ||
            !data || length != static_cast<size_t>(w) * h * 4 || length > MAX_PAGE_BYTES ||
            length > MAX_ATLAS_BYTES - total) throw std::runtime_error("Invalid Harmony page");
        total += length;
        const auto status = apply(slot, w, h, static_cast<const uint8_t*>(data), length, worldColor, worldData,false);
        if (status) {
            // The graphics card has no memory for it. The game gives way, so the next generation has less to take.
            const JSVM_Value value = Number(slot);
            bool available = false, gaveWay = false;
            Require(OH_JSVM_IsFunction(env_, Global("EgretHarmonyTextureRefused"), &available), "texture refusal gate");
            if (available) Require(OH_JSVM_GetValueBool(env_, Call("EgretHarmonyTextureRefused", &value, 1), &gaveWay), "texture refusal");
            gaveWay_ = gaveWay;
            return status;
        }
    }
    return 0;
}

int32_t JsScene::Frame(uint32_t tick, uint32_t epoch, int64_t previous, const ApplyPage& apply, const DrawPacket& draw) {
    Scope active(*this);
    const JSVM_Value args[] = { Number(tick), Number(epoch), Number(static_cast<double>(previous)) };
    auto packet = Call("EgretHarmonyFrame", args, 3);
    bool plain = false;
    Require(OH_JSVM_IsArraybuffer(env_, packet, &plain), "frame buffer type");
    if (!plain) {
        if (ApplyPages(Get(packet, "pages"), true, apply) != 0) return 3;
        packet = Get(packet, "packet");
    }
    return DrawSequence(packet, epoch, 0, 0, 0, draw);
}

int32_t JsScene::RecoverFrame(uint32_t epoch, uint32_t frameId, uint8_t expectedFormat, uint32_t resetFlags, const DrawPacket& draw) {
    Scope active(*this);
    const JSVM_Value args[] = { Number(epoch), Number(frameId) };
    return DrawSequence(Call("EgretHarmonyRecoverWorldFrame", args, 2), epoch, frameId, expectedFormat, resetFlags, draw);
}

int32_t JsScene::DrawSequence(JSVM_Value packet, uint32_t epoch, uint32_t frameId,
                              uint8_t recoveryFormat, uint32_t resetFlags, const DrawPacket& draw) {
    uint32_t count = 0, target = 0, flags = 0, previous = 0;
    uint8_t streamedFormat = 0;
    const auto headerStatus = DrawBuffer(packet, [&](const uint8_t* bytes, size_t length) {
        if (std::memcmp(bytes, "E3G1", 4) == 0 || std::memcmp(bytes,"E3G2",4)==0) return 1;
        if (recoveryFormat && (std::memcmp(bytes, "E3D", 3) || bytes[3] != recoveryFormat ||
                               Word(bytes + 4) != frameId)) return 1;
        if (std::memcmp(bytes, "E3D7", 4) != 0 && std::memcmp(bytes, "E3D9", 4) != 0 &&
            std::memcmp(bytes, "E3DA", 4) != 0 && std::memcmp(bytes, "E3DB", 4) != 0) return draw(bytes, length);
        streamedFormat = bytes[3];
        if (length < ((streamedFormat == '9' || streamedFormat == 'A' || streamedFormat == 'B') ? 184u : 176u)) return 1;
        target = Word(bytes + 4);
        flags = Word(bytes + 160);
        previous = Word(bytes + 164);
        count = Word(bytes + 168);
        const bool segmented=streamedFormat=='B'&&(flags&4u)!=0;
        if (count > (segmented?128u:64u) || flags > (segmented?7u:3u) || (recoveryFormat && flags != resetFlags)) return 1;
        return count ? 0 : draw(bytes, length);
    });
    if (headerStatus || !count) return headerStatus;

    // Reenter JS for just one upload at a time. Only integers and the rooted
    // draw handle survive these calls. Reacquire its bytes before the final draw.
    for (uint32_t ordinal = 0; ordinal < count; ++ordinal) {
        Scope batchScope(*this, true);
        const JSVM_Value args[] = { Number(epoch), Number(target), Number(ordinal) };
        const auto status = DrawBuffer(Call("EgretHarmonyWorldGeometryBatch", args, 3),
            [&](const uint8_t* bytes, size_t length) {
                const bool segmented=streamedFormat=='B'&&(flags&4u)!=0;
                if (length < (segmented?36u:24u) || std::memcmp(bytes, segmented?"E3G2":"E3G1", 4) || Word(bytes + 4) != target ||
                    Word(bytes + 8) != ordinal || Word(bytes + 12) != count) return 1;
                return draw(bytes, length);
            });
        if (status) return status;
    }
    return DrawBuffer(packet, [&](const uint8_t* bytes, size_t length) {
        if (length < ((streamedFormat == '9' || streamedFormat == 'A' || streamedFormat == 'B') ? 184u : 176u) || std::memcmp(bytes, "E3D", 3) ||
            bytes[3] != streamedFormat || Word(bytes + 4) != target ||
            Word(bytes + 160) != flags || Word(bytes + 164) != previous ||
            Word(bytes + 168) != count) return 1;
        return draw(bytes, length);
    });
}

int32_t JsScene::DrawBuffer(JSVM_Value packet, const DrawPacket& draw) {
    void* data = nullptr;
    size_t length = 0;
    Require(OH_JSVM_GetArraybufferInfo(env_, packet, &data, &length), "frame bytes");
    // Native admission and palette validation happen once on the parsed frame.
    if (!data || length < 20 || length > MAX_FRAME_BYTES)
        throw std::runtime_error("Unsupported or oversized Harmony frame packet");
    return draw(static_cast<const uint8_t*>(data), length);
}

std::vector<HarmonyAssetRead> JsScene::ReadRequests(uint32_t capacity) {
    if (capacity > 8) throw std::runtime_error("Invalid Harmony asset capacity");
    if (!hasAssets_ || capacity == 0) return {};
    Scope active(*this);
    const JSVM_Value args[] = { Number(capacity) };
    auto jobs = Call("EgretHarmonyReadRequests", args, 1);
    uint32_t count = 0;
    Require(OH_JSVM_GetArrayLength(env_, jobs, &count), "asset request count");
    if (count > capacity) throw std::runtime_error("Too many Harmony asset requests");
    std::vector<HarmonyAssetRead> result;
    for (uint32_t i = 0; i < count; ++i) {
        JSVM_Value job;
        Require(OH_JSVM_GetElement(env_, jobs, i, &job), "asset request");
        result.push_back({ Unsigned(Get(job, "id")), Text(Get(job, "resource")) });
    }
    return result;
}

bool JsScene::HasLayerCommands(){
    Scope active(*this);bool available=false;
    Require(OH_JSVM_IsFunction(env_,Global("EgretHarmonyLayerRequests"),&available),"retained layer mailbox");if(!available)return false;
    uint32_t count=0;Require(OH_JSVM_GetArrayLength(env_,Call("EgretHarmonyLayerRequests"),&count),"layer request count");
    if(count>8)throw std::runtime_error("Too many retained layer requests");return count!=0;
}
bool JsScene::LayerCommands(uint32_t epoch,const ApplyPage& apply,const std::function<int32_t(bool,const uint8_t*,size_t)>& execute){
    Scope active(*this);JSVM_Value requests=Call("EgretHarmonyLayerRequests");uint32_t count=0;
    Require(OH_JSVM_GetArrayLength(env_,requests,&count),"layer request count");if(count>8)throw std::runtime_error("Too many retained layer requests");
    for(uint32_t index=0;index<count;index++){
        JSVM_Value request;Require(OH_JSVM_GetElement(env_,requests,index,&request),"layer request");
        uint32_t id=Unsigned(Get(request,"id")),bake=Unsigned(Get(request,"ownerOperation"));void* bytes=nullptr;size_t length=0;
        Require(OH_JSVM_GetArraybufferInfo(env_,Get(request,"data"),&bytes,&length),"layer packet bytes");
        if(!id||bake>2||!bytes||length<16||length>24+24+4096*88||(bake!=1&&length!=16)||(bake==2&&std::memcmp(bytes,"LRD1",4)))throw std::runtime_error("Invalid retained layer request");
        const bool pages=ApplyPages(Get(request,"pages"),true,apply)==0;
        const int32_t status=pages?(bake==2?0:execute(bake!=0,static_cast<const uint8_t*>(bytes),length)):1;
        const JSVM_Value reply[]={Number(id),Number(status),Number(epoch)};Call("EgretHarmonyLayerResult",reply,3);
        Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_),"retained layer completion");
        if(!pages)return false; // the next EGL generation republishes the authoritative source table
    }
    return true;
}
int32_t JsScene::LayerRestoreState(uint32_t epoch){
    Scope active(*this);bool available=false;
    Require(OH_JSVM_IsFunction(env_,Global("EgretHarmonyLayerRestoreState"),&available),"retained layer epoch gate");if(!available)return 1;
    const JSVM_Value value=Number(epoch);int32_t result=0;
    Require(OH_JSVM_GetValueInt32(env_,Call("EgretHarmonyLayerRestoreState",&value,1),&result),"layer recovery state");
    Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_),"layer recovery microtasks");return result;
}
void JsScene::LayerFramePresented(uint32_t tick){
    Scope active(*this);const JSVM_Value value=Number(tick);
    Call("EgretHarmonyLayerFramePresented",&value,1);
    Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_),"layer frame confirmation");
}
bool JsScene::HasProgramPreparation(){
    Scope active(*this);
    bool available=false;Require(OH_JSVM_IsFunction(env_,Global("EgretHarmonyProgramRequests"),&available),"program preparation capability");
    if(!available)return false;
    uint32_t count=0;Require(OH_JSVM_GetArrayLength(env_,Call("EgretHarmonyProgramRequests"),&count),"program preparation count");
    if(count>1)throw std::runtime_error("Too many native program preparation requests");
    return count!=0;
}

void JsScene::PreparePrograms(const std::function<int32_t(const uint8_t*,size_t)>& prepare){
    Scope active(*this);
    JSVM_Value requests=Call("EgretHarmonyProgramRequests");uint32_t count=0;
    Require(OH_JSVM_GetArrayLength(env_,requests,&count),"program preparation count");
    if(count==0)return;
    if(count!=1)throw std::runtime_error("Too many native program preparation requests");
    JSVM_Value request;Require(OH_JSVM_GetElement(env_,requests,0,&request),"program preparation request");
    uint32_t id=Unsigned(Get(request,"id"));void* bytes=nullptr;size_t length=0;
    Require(OH_JSVM_GetArraybufferInfo(env_,Get(request,"data"),&bytes,&length),"program preparation bytes");
    if(!id||length>49120||(length&&!bytes))throw std::runtime_error("Invalid native program preparation");
    const int32_t result=prepare(static_cast<const uint8_t*>(bytes),length);
    const JSVM_Value reply[]={Number(id),Number(result)};Call("EgretHarmonyProgramResult",reply,2);
    Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_),"program preparation completion");
}

void JsScene::ReadResult(uint32_t id, const uint8_t* data, size_t length) {
    if (length > 65536) throw std::runtime_error("Harmony asset part exceeds 64 KiB");
    Scope active(*this);
    JSVM_Value value;
    if (data) {
        void* destination = nullptr;
        Require(OH_JSVM_CreateArraybuffer(env_, length, &destination, &value), "allocate asset part");
        if (length) std::memcpy(destination, data, length);
    } else Require(OH_JSVM_GetNull(env_, &value), "asset read error");
    const JSVM_Value args[] = { Number(id), value };
    Call("EgretHarmonyReadResult", args, 2);
    Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_), "asset completion microtasks");
}

std::string JsScene::EditorRequests() {
    Scope active(*this);
    return Text(Call("EgretHarmonyEditorRequests"), 128 * 1024);
}

void JsScene::EditorResult(uint32_t id, bool confirmed, const std::string& text) {
    if (text.size() > 65536) throw std::runtime_error("Invalid Harmony editor reply");
    Scope active(*this);
    JSVM_Value success;
    Require(OH_JSVM_GetBoolean(env_, confirmed, &success), "editor result status");
    const JSVM_Value args[] = { Number(id), success, String(text.data(), text.size()) };
    Call("EgretHarmonyEditorResult", args, 3);
    Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_), "editor completion microtasks");
}

void JsScene::EditorEvent(uint32_t id, const std::string& type, const std::string& text) {
    if ((type != "focus" && type != "change") || text.size() > 65536)
        throw std::runtime_error("Invalid Harmony editor event");
    Scope active(*this);
    const JSVM_Value args[] = { Number(id), String(type.data(), type.size()), String(text.data(), text.size()) };
    Call("EgretHarmonyEditorEvent", args, 3);
    Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_), "editor event microtasks");
}

std::string JsScene::NetworkRequests() {
    if (!hasNetwork_) return {};
    Scope active(*this);
    // At most eight JSON requests (up to 6 MiB each) cross per tick.
    return Text(Call("EgretHarmonyNetworkRequests"), 48 * 1024 * 1024);
}

void JsScene::NetworkResult(uint32_t id, bool ok, const std::string& text) {
    if (!hasNetwork_ || text.size() > 6 * 1024 * 1024) throw std::runtime_error("Invalid Harmony network reply");
    Scope active(*this);
    JSVM_Value success;
    Require(OH_JSVM_GetBoolean(env_, ok, &success), "network result status");
    const JSVM_Value args[] = { Number(id), success, String(text.data(), text.size()) };
    Call("EgretHarmonyNetworkResult", args, 3);
    Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_), "network completion microtasks");
}

std::string JsScene::SenseRequests() {
    if (!hasSenses_) return {};
    Scope active(*this);
    return Text(Call("EgretHarmonySenseRequests"), 128 * 1024);
}

void JsScene::SenseResult(uint32_t id, bool ok, const std::string& text) {
    if (!hasSenses_ || text.size() > 65536) throw std::runtime_error("Invalid Harmony sense reply");
    Scope active(*this);
    JSVM_Value success;
    Require(OH_JSVM_GetBoolean(env_, ok, &success), "sense result status");
    const JSVM_Value args[] = { Number(id), success, String(text.data(), text.size()) };
    Call("EgretHarmonySenseResult", args, 3);
    Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_), "sense completion microtasks");
}

std::string JsScene::AudioRequests() {
    return audio_.DrainMediaCommands();
}

void JsScene::AudioPlace(uint32_t id, double seconds, bool playing) {
    audio_.MediaPlace(id, seconds, playing);
}

void JsScene::AudioEnded(uint32_t id) {
    audio_.MediaEnded(id);
}

void JsScene::Viewport(const SurfaceMeasure& measured) {
    Scope active(*this);
    const JSVM_Value args[] = { Number(measured.revision), Number(measured.width), Number(measured.height), Number(measured.density),
        Number(measured.insets[0]), Number(measured.insets[1]), Number(measured.insets[2]), Number(measured.insets[3]) };
    Call("EgretHarmonyViewport", args, 8);
    Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_), "surface measure microtasks");
}

std::string JsScene::Place() {
    Scope active(*this);
    return Text(Call("EgretHarmonyPlace"));
}

void JsScene::Pointer(const char* phase, int32_t id, double x, double y) {
    Scope active(*this);
    const JSVM_Value args[] = { String(phase, std::strlen(phase)), Number(id), Number(x), Number(y) };
    Call("EgretHarmonyPointer", args, 4);
}

void JsScene::CancelPointers() {
    if (!env_) return;
    Scope active(*this);
    Call("EgretHarmonyCancel");
}

bool JsScene::GaveWay() {
    return std::exchange(gaveWay_, false);
}

void JsScene::MemoryPressure(const std::string& level) {
    Scope active(*this);
    bool available = false;
    Require(OH_JSVM_IsFunction(env_, Global("EgretHarmonyMemoryPressure"), &available), "memory pressure gate");
    if (!available) return;
    const JSVM_Value value = String(level.data(), level.size());
    Call("EgretHarmonyMemoryPressure", &value, 1);
}

void JsScene::Pause() {
    audio_.Active(false);
    Scope active(*this);
    Call("EgretHarmonyPause");
    Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_), "paused editor completion microtasks");
}

void JsScene::Resume() {
    audio_.Active(true);
    Scope active(*this);
    Call("EgretHarmonyResume");
}

void JsScene::Close() {
    if (!env_) return;
    try {
        {
            Scope active(*this);
            Call("EgretHarmonyClose");
            Require(OH_JSVM_PerformMicrotaskCheckpoint(vm_), "close microtasks");
            auto state = Global("EgretHarmonyStatus");
            auto label = Text(Get(state, "state"));
            if (label == "error") throw std::runtime_error(Words(Get(state, "message")));
            if (label != "closed") throw std::runtime_error("Harmony game close did not settle; native host retired");
        }
    } catch (...) {
        Dispose();
        throw;
    }
    Dispose();
}

void JsScene::Dispose() noexcept {
    audio_.Reset();
    if (!vm_) return;
    if (env_) {
        JSVM_VMScope scope = nullptr;
        if (OH_JSVM_OpenVMScope(vm_, &scope) == JSVM_OK) {
#if defined(EGRET_HARMONY_JS_INSPECTOR) && EGRET_HARMONY_JS_INSPECTOR
            OH_JSVM_CloseInspector(env_);
#endif
            OH_JSVM_DestroyEnv(env_);
            OH_JSVM_CloseVMScope(vm_, scope);
        }
        env_ = nullptr;
    }
    OH_JSVM_DestroyVM(vm_);
    vm_ = nullptr;
    saves_.Reset();
    shaders_.Reset();
}
