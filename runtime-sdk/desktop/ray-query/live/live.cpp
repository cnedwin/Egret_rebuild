// SPDX-License-Identifier: Apache-2.0
// The live path shares the host's adapter and may share its D3D12 device. Never remove that device.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <d3d12.h>
#include <dxgi1_6.h>
#include <wrl/client.h>
#include <algorithm>
#include "live.h"
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <memory>
#include <mutex>
#include <unordered_map>
#include "live_shader.h"

namespace {
using Microsoft::WRL::ComPtr;
using Device = ID3D12Device5;
using Buffer = ComPtr<ID3D12Resource>;
using List = ID3D12GraphicsCommandList4;

struct Failure {
    int code;
    const char* step;
    HRESULT result = S_OK;
};

void check(HRESULT result, const char* step) {
    if (FAILED(result)) throw Failure{1, step, result};
}

struct Hardware {
    ComPtr<Device> device;
    DXGI_ADAPTER_DESC1 adapter{};
    ComPtr<IDXGIAdapter3> memory;
    ComPtr<ID3D12CommandQueue> queue;
    UINT64 frequency = 0;
    ComPtr<ID3D12RootSignature> root;
    ComPtr<ID3D12PipelineState> pipeline;
};

void makePipeline(Hardware& hw) {
    D3D12_ROOT_PARAMETER bindings[5]{};
    for (UINT i = 0; i < 3; ++i) {
        bindings[i].ParameterType = D3D12_ROOT_PARAMETER_TYPE_SRV;
        bindings[i].Descriptor.ShaderRegister = i;
    }
    bindings[3].ParameterType = D3D12_ROOT_PARAMETER_TYPE_UAV;
    bindings[4].ParameterType = D3D12_ROOT_PARAMETER_TYPE_32BIT_CONSTANTS;
    bindings[4].Constants.Num32BitValues = 26;
    D3D12_ROOT_SIGNATURE_DESC root{};
    root.NumParameters = 5;
    root.pParameters = bindings;
    ComPtr<ID3DBlob> serialized;
    check(D3D12SerializeRootSignature(&root, D3D_ROOT_SIGNATURE_VERSION_1, &serialized, nullptr), "serialize signature");
    check(hw.device->CreateRootSignature(0, serialized->GetBufferPointer(), serialized->GetBufferSize(),
                                         IID_PPV_ARGS(&hw.root)), "create signature");
    D3D12_COMPUTE_PIPELINE_STATE_DESC desc{};
    desc.pRootSignature = hw.root.Get();
    desc.CS = {kLiveShader, sizeof(kLiveShader)};
    check(hw.device->CreateComputePipelineState(&desc, IID_PPV_ARGS(&hw.pipeline)), "create cs_6_5 pipeline");
}

uint64_t luid(const DXGI_ADAPTER_DESC1& desc) {
    return (static_cast<uint64_t>(static_cast<UINT>(desc.AdapterLuid.HighPart)) << 32) | desc.AdapterLuid.LowPart;
}

void describe(const Hardware& hw, uint64_t* info) {
    info[0] = luid(hw.adapter);
    info[1] = hw.adapter.DedicatedVideoMemory;
    DXGI_QUERY_VIDEO_MEMORY_INFO local{};
    info[2] = hw.memory && SUCCEEDED(hw.memory->QueryVideoMemoryInfo(0, DXGI_MEMORY_SEGMENT_GROUP_LOCAL, &local))
            ? local.CurrentUsage : UINT64_MAX;
    info[3] = hw.frequency;
}

Hardware selectHardware(uint64_t requested) {
    ComPtr<IDXGIFactory6> factory;
    const HRESULT start = CreateDXGIFactory2(0, IID_PPV_ARGS(&factory));
    if (FAILED(start)) throw Failure{2, "DXGI 1.6 unavailable", start};
    for (UINT index = 0; ; ++index) {
        ComPtr<IDXGIAdapter1> adapter;
        const HRESULT result = factory->EnumAdapterByGpuPreference(
            index, DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE, IID_PPV_ARGS(&adapter));
        if (result == DXGI_ERROR_NOT_FOUND) break;
        check(result, "enumerate adapters");
        Hardware hw;
        check(adapter->GetDesc1(&hw.adapter), "adapter descriptor");
        if (requested && requested != luid(hw.adapter)) continue;
        if (hw.adapter.Flags & (DXGI_ADAPTER_FLAG_SOFTWARE | DXGI_ADAPTER_FLAG_REMOTE)) continue;
        if (hw.adapter.VendorId == 0x1414 && hw.adapter.DeviceId == 0x008c) continue; // WARP
        if (FAILED(D3D12CreateDevice(adapter.Get(), D3D_FEATURE_LEVEL_12_0, IID_PPV_ARGS(&hw.device)))) continue;
        D3D12_FEATURE_DATA_D3D12_OPTIONS5 options{};
        D3D12_FEATURE_DATA_SHADER_MODEL model{D3D_SHADER_MODEL_6_5};
        if (FAILED(hw.device->CheckFeatureSupport(D3D12_FEATURE_D3D12_OPTIONS5, &options, sizeof(options))) ||
            options.RaytracingTier < D3D12_RAYTRACING_TIER_1_1 ||
            FAILED(hw.device->CheckFeatureSupport(D3D12_FEATURE_SHADER_MODEL, &model, sizeof(model))) ||
            model.HighestShaderModel < D3D_SHADER_MODEL_6_5) continue;
        makePipeline(hw);
        adapter.As(&hw.memory);
        D3D12_COMMAND_QUEUE_DESC queue{};
        queue.Type = D3D12_COMMAND_LIST_TYPE_DIRECT;
        check(hw.device->CreateCommandQueue(&queue, IID_PPV_ARGS(&hw.queue)), "create DXR queue");
        if (FAILED(hw.queue->GetTimestampFrequency(&hw.frequency))) hw.frequency = 0;
        return hw;
    }
    if (requested) throw Failure{2, "requested LUID unavailable or missing DXR 1.1 and shader model 6.5"};
    throw Failure{2, "no local hardware adapter with D3D12 DXR 1.1 and shader model 6.5"};
}

Buffer buffer(Device* device, UINT64 bytes, D3D12_HEAP_TYPE heapType, D3D12_RESOURCE_STATES state,
              D3D12_RESOURCE_FLAGS flags = D3D12_RESOURCE_FLAG_NONE) {
    D3D12_HEAP_PROPERTIES heap{};
    heap.Type = heapType;
    heap.CreationNodeMask = heap.VisibleNodeMask = 1;
    D3D12_RESOURCE_DESC desc{};
    desc.Dimension = D3D12_RESOURCE_DIMENSION_BUFFER;
    desc.Width = bytes;
    desc.Height = desc.DepthOrArraySize = desc.MipLevels = 1;
    desc.SampleDesc.Count = 1;
    desc.Layout = D3D12_TEXTURE_LAYOUT_ROW_MAJOR;
    desc.Flags = flags;
    Buffer resource;
    check(device->CreateCommittedResource(&heap, D3D12_HEAP_FLAG_NONE, &desc, state, nullptr,
                                          IID_PPV_ARGS(&resource)), "allocate buffer");
    return resource;
}

Buffer upload(Device* device, const void* source, size_t bytes) {
    auto dst = buffer(device, bytes, D3D12_HEAP_TYPE_UPLOAD, D3D12_RESOURCE_STATE_GENERIC_READ);
    void* data = nullptr;
    const D3D12_RANGE noRead{0, 0};
    check(dst->Map(0, &noRead, &data), "map upload");
    std::memcpy(data, source, bytes);
    dst->Unmap(0, nullptr);
    return dst;
}

struct Acceleration {
    D3D12_BUILD_RAYTRACING_ACCELERATION_STRUCTURE_DESC desc{};
    Buffer result;
    UINT64 scratch = 0;

    void allocate(Device* device) {
        D3D12_RAYTRACING_ACCELERATION_STRUCTURE_PREBUILD_INFO info{};
        device->GetRaytracingAccelerationStructurePrebuildInfo(&desc.Inputs, &info);
        constexpr UINT64 maximum = 1024ull << 20;
        if (!info.ResultDataMaxSizeInBytes || !info.ScratchDataSizeInBytes ||
            info.ResultDataMaxSizeInBytes > maximum || info.ScratchDataSizeInBytes > maximum)
            throw Failure{1, "invalid or oversized acceleration structure"};
        result = buffer(device, info.ResultDataMaxSizeInBytes, D3D12_HEAP_TYPE_DEFAULT,
                        D3D12_RESOURCE_STATE_RAYTRACING_ACCELERATION_STRUCTURE, D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);
        desc.DestAccelerationStructureData = result->GetGPUVirtualAddress();
        scratch = info.ScratchDataSizeInBytes;
    }

    void build(List* commands, ID3D12Resource* temporary) {
        desc.ScratchAccelerationStructureData = temporary->GetGPUVirtualAddress();
        commands->BuildRaytracingAccelerationStructure(&desc, 0, nullptr);
        // Order both the AS write and the reuse of the same scratch allocation by the next build.
        D3D12_RESOURCE_BARRIER barrier{};
        barrier.Type = D3D12_RESOURCE_BARRIER_TYPE_UAV;
        barrier.UAV.pResource = nullptr;
        commands->ResourceBarrier(1, &barrier);
    }
};


// Upload into default memory once. These buffers feed the BLAS and the material lookups in every dispatch.
Buffer makeLocal(Device* device, List* list, ID3D12Resource* source) {
    const auto bytes = source->GetDesc().Width;
    auto local = buffer(device, bytes, D3D12_HEAP_TYPE_DEFAULT, D3D12_RESOURCE_STATE_COPY_DEST);
    list->CopyBufferRegion(local.Get(), 0, source, 0, bytes);
    D3D12_RESOURCE_BARRIER barrier{};
    barrier.Type = D3D12_RESOURCE_BARRIER_TYPE_TRANSITION;
    barrier.Transition.pResource = local.Get();
    barrier.Transition.StateBefore = D3D12_RESOURCE_STATE_COPY_DEST;
    barrier.Transition.StateAfter = D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE;
    list->ResourceBarrier(1, &barrier);
    return local;
}

void validateScene(const float* positions, const float* albedo, uint32_t count, uint32_t width, uint32_t height) {
    if (!positions || !albedo || !count || count > 4194304) throw Failure{3, "invalid triangle snapshot"};
    if (!width || width > 640 || !height || height > 400) throw Failure{3, "invalid DXR resolution"};
    for (uint32_t i = 0; i < count * 9; ++i)
        if (!(std::abs(positions[i]) <= 1e9f)) throw Failure{3, "invalid world coordinate"};
    for (uint32_t i = 0; i < count * 3; ++i)
        if (!(albedo[i] >= 0 && albedo[i] <= 1)) throw Failure{3, "invalid linear albedo"};
}

void validateView(const float* p) {
    if (!p) throw Failure{3, "missing view"};
    for (size_t i = 0; i < 24; ++i) if (!(std::abs(p[i]) <= 1e9f)) throw Failure{3, "invalid view number"};
    const auto dot = [p](size_t a, size_t b) {
        return p[a] * p[b] + p[a + 1] * p[b + 1] + p[a + 2] * p[b + 2];
    };
    for (size_t i = 4; i <= 16; i += 4)
        if (std::abs(dot(i, i) - 1.0f) > 0.004f) throw Failure{3, "expected unit axes and sun"};
    if (std::abs(dot(4, 8)) > 0.002f || std::abs(dot(4, 12)) > 0.002f || std::abs(dot(8, 12)) > 0.002f)
        throw Failure{3, "expected orthogonal camera axes"};
    if (p[7] <= 0 || p[11] <= 0 || p[15] <= 0 || p[19] < 0 || p[19] > 1.56f)
        throw Failure{3, "invalid projection, reach or sun radius"};
    if ((p[20] != 0 && p[20] != 1) || (p[21] != 0 && p[21] != 4 && p[21] != 8 && p[21] != 16))
        throw Failure{3, "expected reflection 0/1 and shadow samples 0/4/8/16"};
}

struct Context {
    Hardware hw;
    uint32_t size[2]{};
    uint32_t bytes = 0;
    ComPtr<ID3D12CommandAllocator> allocator;
    ComPtr<List> commands;
    ComPtr<ID3D12Fence> fence;
    ComPtr<ID3D12QueryHeap> timestamps;
    UINT64 serial = 0;
    Buffer vertices, colors, bottom, top, output, readback;
    std::mutex frameLock;
    HANDLE completion = nullptr;
    // Startup uploads must outlive a timed-out AS build too.
    Buffer source, paint, instances, scratch;
    bool failed = false;
    bool signaled = false;
    ~Context() { if (completion) CloseHandle(completion); }

    void finish(DWORD waitMs) {
        check(commands->Close(), "close DXR commands");
        ID3D12CommandList* lists[] = {commands.Get()};
        hw.queue->ExecuteCommandLists(1, lists);
        ++serial;
        signaled = false;
        check(hw.queue->Signal(fence.Get(), serial), "signal DXR fence");
        signaled = true;
        check(fence->SetEventOnCompletion(serial, completion), "register DXR completion");
        const DWORD waited = WaitForSingleObject(completion, waitMs);
        check(hw.device->GetDeviceRemovedReason(), "DXR device removed");
        if (waited == WAIT_TIMEOUT) throw Failure{1, "DXR fence timeout"};
        if (waited != WAIT_OBJECT_0 || fence->GetCompletedValue() != serial) throw Failure{1, "invalid DXR completion"};
    }

    void create(const float* positions, const float* albedo, UINT count, UINT width, UINT height) {
        Device* device = hw.device.Get();
        completion = CreateEventW(nullptr, FALSE, FALSE, nullptr);
        if (!completion) throw Failure{1, "create DXR event", HRESULT_FROM_WIN32(GetLastError())};
        size[0] = width;
        size[1] = height;
        bytes = width * height * 4;
        const size_t stampOffset = (bytes + 7u) & ~7u;
        check(device->CreateCommandAllocator(D3D12_COMMAND_LIST_TYPE_DIRECT, IID_PPV_ARGS(&allocator)), "create allocator");
        check(device->CreateCommandList(0, D3D12_COMMAND_LIST_TYPE_DIRECT, allocator.Get(), nullptr,
                                        IID_PPV_ARGS(&commands)), "create commands");
        check(device->CreateFence(0, D3D12_FENCE_FLAG_NONE, IID_PPV_ARGS(&fence)), "create DXR fence");
        D3D12_QUERY_HEAP_DESC desc{};
        desc.Type = D3D12_QUERY_HEAP_TYPE_TIMESTAMP;
        desc.Count = 2;
        if (hw.frequency && FAILED(device->CreateQueryHeap(&desc, IID_PPV_ARGS(&timestamps)))) hw.frequency = 0;
        output = buffer(device, bytes, D3D12_HEAP_TYPE_DEFAULT, D3D12_RESOURCE_STATE_UNORDERED_ACCESS,
                        D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);
        readback = buffer(device, stampOffset + 16, D3D12_HEAP_TYPE_READBACK, D3D12_RESOURCE_STATE_COPY_DEST);
        source = upload(device, positions, count * 9 * sizeof(float));
        paint = upload(device, albedo, count * 3 * sizeof(float));
        vertices = makeLocal(device, commands.Get(), source.Get());
        colors = makeLocal(device, commands.Get(), paint.Get());
        D3D12_RAYTRACING_GEOMETRY_DESC geometry{};
        geometry.Type = D3D12_RAYTRACING_GEOMETRY_TYPE_TRIANGLES;
        geometry.Flags = D3D12_RAYTRACING_GEOMETRY_FLAG_OPAQUE;
        geometry.Triangles.VertexFormat = DXGI_FORMAT_R32G32B32_FLOAT;
        geometry.Triangles.VertexCount = count * 3;
        geometry.Triangles.VertexBuffer.StartAddress = vertices->GetGPUVirtualAddress();
        geometry.Triangles.VertexBuffer.StrideInBytes = 3 * sizeof(float);

        Acceleration base, root;
        auto& blas = base.desc.Inputs;
        blas.Type = D3D12_RAYTRACING_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL;
        blas.Flags = D3D12_RAYTRACING_ACCELERATION_STRUCTURE_BUILD_FLAG_PREFER_FAST_TRACE;
        blas.NumDescs = 1;
        blas.DescsLayout = D3D12_ELEMENTS_LAYOUT_ARRAY;
        blas.pGeometryDescs = &geometry;
        base.allocate(device);

        D3D12_RAYTRACING_INSTANCE_DESC instance{};
        instance.Transform[0][0] = instance.Transform[1][1] = instance.Transform[2][2] = 1.0f;
        instance.InstanceMask = 0xff;
        instance.Flags = D3D12_RAYTRACING_INSTANCE_FLAG_TRIANGLE_CULL_DISABLE;
        instance.AccelerationStructure = base.desc.DestAccelerationStructureData;
        instances = upload(device, &instance, sizeof(instance));
        auto& tlas = root.desc.Inputs;
        tlas.Type = D3D12_RAYTRACING_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL;
        tlas.NumDescs = 1;
        tlas.DescsLayout = D3D12_ELEMENTS_LAYOUT_ARRAY;
        tlas.InstanceDescs = instances->GetGPUVirtualAddress();
        root.allocate(device);

        scratch = buffer(device, std::max(root.scratch, base.scratch), D3D12_HEAP_TYPE_DEFAULT,
                              D3D12_RESOURCE_STATE_UNORDERED_ACCESS, D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);
        base.build(commands.Get(), scratch.Get());
        root.build(commands.Get(), scratch.Get());
        bottom = base.result;
        top = root.result;
        finish(30000);
        source.Reset();
        paint.Reset();
        instances.Reset();
        scratch.Reset();
    }

    void frame(const float* p, uint8_t* rgba, double* gpuMs) {
        if (failed) throw Failure{1, "recreate failed DXR context"};
        // Decode a smaller, tightly packed image within the original allocation. A rejected size
        // must leave the full-sized context usable, including its original BLAS and TLAS.
        uint32_t extent[2] = {size[0], size[1]};
        if (p[23] != 0) {
            if (p[23] < 1 || p[23] > 400 * 1024 + 640 || std::floor(p[23]) != p[23])
                throw Failure{3, "invalid packed DXR resolution"};
            const uint32_t packed = static_cast<uint32_t>(p[23]);
            extent[0] = packed % 1024;
            extent[1] = packed / 1024;
            if (!extent[0] || !extent[1] || extent[0] > size[0] || extent[1] > size[1])
                throw Failure{3, "DXR resolution outside initial dimensions"};
        }
        const uint32_t activeBytes = extent[0] * extent[1] * 4;
        const size_t stampOffset = (activeBytes + 7u) & ~7u;
        // No heap, resource, pipeline, command allocator or acceleration build on a frame.
        failed = true;
        check(allocator->Reset(), "reset allocator");
        check(commands->Reset(allocator.Get(), hw.pipeline.Get()), "reset commands");
        commands->SetComputeRootSignature(hw.root.Get());
        commands->SetComputeRootShaderResourceView(0, top->GetGPUVirtualAddress());
        commands->SetComputeRootShaderResourceView(1, vertices->GetGPUVirtualAddress());
        commands->SetComputeRootShaderResourceView(2, colors->GetGPUVirtualAddress());
        commands->SetComputeRootUnorderedAccessView(3, output->GetGPUVirtualAddress());
        commands->SetComputeRoot32BitConstants(4, 24, p, 0);
        commands->SetComputeRoot32BitConstants(4, 2, extent, 24);
        if (timestamps) commands->EndQuery(timestamps.Get(), D3D12_QUERY_TYPE_TIMESTAMP, 0);
        commands->Dispatch((extent[0] + 7) / 8, (extent[1] + 7) / 8, 1);
        if (timestamps) {
            commands->EndQuery(timestamps.Get(), D3D12_QUERY_TYPE_TIMESTAMP, 1);
            commands->ResolveQueryData(timestamps.Get(), D3D12_QUERY_TYPE_TIMESTAMP, 0, 2, readback.Get(), stampOffset);
        }
        D3D12_RESOURCE_BARRIER copy{};
        copy.Type = D3D12_RESOURCE_BARRIER_TYPE_TRANSITION;
        copy.Transition.pResource = output.Get();
        copy.Transition.StateBefore = D3D12_RESOURCE_STATE_UNORDERED_ACCESS;
        copy.Transition.StateAfter = D3D12_RESOURCE_STATE_COPY_SOURCE;
        commands->ResourceBarrier(1, &copy);
        commands->CopyBufferRegion(readback.Get(), 0, output.Get(), 0, activeBytes);
        std::swap(copy.Transition.StateBefore, copy.Transition.StateAfter);
        commands->ResourceBarrier(1, &copy);
        finish(200);

        void* data = nullptr;
        const D3D12_RANGE read{0, stampOffset + 16}, noWrite{0, 0};
        check(readback->Map(0, &read, &data), "read DXR output");
        std::memcpy(rgba, data, activeBytes);
        if (timestamps) {
            UINT64 ticks[2]{};
            std::memcpy(ticks, static_cast<const uint8_t*>(data) + stampOffset, sizeof(ticks));
            if (ticks[1] > ticks[0]) *gpuMs = 1000.0 * static_cast<double>(ticks[1] - ticks[0]) / static_cast<double>(hw.frequency);
        }
        readback->Unmap(0, &noWrite);
        failed = false;
    }
};

// A timeout cannot free upload or draw resources used by an in-flight list. The caller can immediately
// drop the handle and fall back. Keep this context alone alive until its fence completes or the device is lost.
DWORD WINAPI retire(void* ptr) {
    auto* ctx = static_cast<Context*>(ptr);
    while (ctx->fence->GetCompletedValue() < ctx->serial && SUCCEEDED(ctx->hw.device->GetDeviceRemovedReason())) {
        if (!ctx->signaled) ctx->signaled = SUCCEEDED(ctx->hw.queue->Signal(ctx->fence.Get(), ctx->serial));
        Sleep(10);
    }
    delete ctx;
    return 0;
}

void release(Context* ctx) noexcept {
    if (ctx->serial && ctx->fence->GetCompletedValue() < ctx->serial) {
        if (!QueueUserWorkItem(retire, ctx, WT_EXECUTELONGFUNCTION)) retire(ctx);
    } else delete ctx;
}

// Never reinterpret an incoming opaque value as a C++ object. A dead token cannot claim the next
// allocation at the same address. Lookup holds no registry lock while the caller waits for the GPU.
std::mutex registryLock;
std::unordered_map<void*, std::shared_ptr<Context>> registry;
uintptr_t sequence = 0;

std::shared_ptr<Context> lookup(void* handle) {
    const std::lock_guard<std::mutex> guard(registryLock);
    const auto found = registry.find(handle);
    return found == registry.end() ? nullptr : found->second;
}

template<typename Fn> int32_t guarded(char* error, uint32_t cap, Fn fn) noexcept {
    if (error && cap) error[0] = 0;
    try {
        fn();
        return 0;
    } catch (const Failure& failure) {
        if (error && cap) {
            if (FAILED(failure.result))
                std::snprintf(error, cap, "%s (0x%08x)", failure.step, static_cast<unsigned>(failure.result));
            else std::snprintf(error, cap, "%s", failure.step);
        }
        return failure.code;
    } catch (...) {
        if (error && cap) std::snprintf(error, cap, "unexpected DXR library error");
        return 1;
    }
}
} // namespace

extern "C" int32_t egret_live_probe(uint64_t requested, uint64_t* info, char* error, uint32_t cap) {
    return guarded(error, cap, [&] {
        if (!info) throw Failure{3, "missing adapter result"};
        describe(selectHardware(requested), info);
    });
}

extern "C" int32_t egret_live_create(const float* positions, const float* albedo, uint32_t count,
                                     uint32_t width, uint32_t height, uint64_t requested,
                                     void** out, uint64_t* info, char* error, uint32_t cap) {
    if (out) *out = nullptr;
    return guarded(error, cap, [&] {
        if (!out || !info) throw Failure{3, "missing DXR context or adapter result"};
        validateScene(positions, albedo, count, width, height);
        std::shared_ptr<Context> ctx(new Context(), release);
        ctx->hw = selectHardware(requested);
        ctx->create(positions, albedo, count, width, height);
        describe(ctx->hw, info);
        const std::lock_guard<std::mutex> guard(registryLock);
        void* token = reinterpret_cast<void*>(++sequence);
        registry.emplace(token, std::move(ctx));
        *out = token;
    });
}

extern "C" int32_t egret_live_frame(void* handle, const float* p, uint8_t* rgba, uint32_t bytes,
                                    double* gpuMs, char* error, uint32_t cap) {
    if (gpuMs) *gpuMs = -1;
    return guarded(error, cap, [&] {
        auto ctx = lookup(handle);
        if (!ctx || !rgba || !gpuMs || bytes != ctx->bytes) throw Failure{3, "invalid DXR frame buffers"};
        const std::unique_lock<std::mutex> guard(ctx->frameLock, std::try_to_lock);
        if (!guard) throw Failure{3, "concurrent DXR frame"};
        validateView(p);
        ctx->frame(p, rgba, gpuMs);
    });
}

extern "C" void egret_live_destroy(void* handle) {
    std::shared_ptr<Context> last;
    {
        const std::lock_guard<std::mutex> guard(registryLock);
        const auto found = registry.find(handle);
        if (found == registry.end()) return;
        last = std::move(found->second);
        registry.erase(found);
    }
}
