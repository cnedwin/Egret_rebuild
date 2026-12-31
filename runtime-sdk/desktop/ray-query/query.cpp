// SPDX-License-Identifier: Apache-2.0
// A standalone Windows x64 batch query. The engine keeps the scene and the triangle-to-mesh table.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <d3d12.h>
#include <dxgi1_6.h>
#include <wrl/client.h>
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cwchar>
#include <vector>
#include "query_shader.h"

namespace {
using Microsoft::WRL::ComPtr;
using Device = ID3D12Device5;
using Buffer = ComPtr<ID3D12Resource>;
using List = ID3D12GraphicsCommandList4;
using Clock = std::chrono::steady_clock;

struct Failure {
    int code;
    const char* step;
    HRESULT result = S_OK;
};

void check(HRESULT result, const char* step) {
    if (FAILED(result)) throw Failure{1, step, result};
}

struct Handle {
    HANDLE value;
    explicit Handle(HANDLE h) : value(h) {}
    Handle(const Handle&) = delete;
    Handle& operator=(const Handle&) = delete;
    ~Handle() { if (value && value != INVALID_HANDLE_VALUE) CloseHandle(value); }
};

struct Header {
    char tag[4];
    uint32_t triangles, rays, reserved;
};
struct Ray {
    float origin[3], minimum, direction[3], maximum;
};
struct Hit {
    uint32_t primitive;
    float distance, u, v;
};
static_assert(sizeof(Header) == 16 && sizeof(Ray) == 32 && sizeof(Hit) == 16);
constexpr uint32_t limit = 1u << 20;
constexpr float bound = 1.0e9f;

struct Batch {
    Header header{};
    std::vector<float> vertices;
    std::vector<Ray> rays;
};

void readBytes(HANDLE file, void* bytes, DWORD size) {
    DWORD count = 0;
    if (!ReadFile(file, bytes, size, &count, nullptr) || count != size)
        throw Failure{3, "truncated or unreadable file"};
}

bool coordinate(float f) {
    return std::isfinite(f) && std::abs(f) <= bound;
}

Batch load(const wchar_t* path) {
    Handle input(CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
                             FILE_ATTRIBUTE_NORMAL | FILE_FLAG_SEQUENTIAL_SCAN, nullptr));
    if (input.value == INVALID_HANDLE_VALUE || GetFileType(input.value) != FILE_TYPE_DISK)
        throw Failure{3, "expected a readable local input file"};
    Batch batch;
    auto& h = batch.header;
    readBytes(input.value, &h, sizeof(h));
    if (std::memcmp(h.tag, "EGR1", 4) || h.reserved || !h.triangles || !h.rays ||
        h.triangles > limit || h.rays > limit) throw Failure{3, "invalid EGR1 header or count"};
    const auto vertices = h.triangles * 9u;
    const DWORD vertexBytes = vertices * sizeof(float), rayBytes = h.rays * sizeof(Ray);
    LARGE_INTEGER length{};
    if (!GetFileSizeEx(input.value, &length) ||
        length.QuadPart != static_cast<LONGLONG>(sizeof(Header) + vertexBytes + rayBytes))
        throw Failure{3, "incorrect input length"};
    batch.vertices.resize(vertices);
    batch.rays.resize(h.rays);
    readBytes(input.value, batch.vertices.data(), vertexBytes);
    readBytes(input.value, batch.rays.data(), rayBytes);
    for (float x : batch.vertices) if (!coordinate(x)) throw Failure{3, "invalid vertex"};
    for (const auto& ray : batch.rays) {
        for (float x : ray.origin) if (!coordinate(x)) throw Failure{3, "invalid ray origin"};
        double squared = 0;
        for (double x : ray.direction) squared += x * x;
        if (!std::isfinite(squared) || std::abs(std::sqrt(squared) - 1.0) > 1e-4)
            throw Failure{3, "expected a unit direction"};
        if (!(ray.minimum >= 0 && ray.minimum < ray.maximum && ray.maximum <= bound))
            throw Failure{3, "invalid ray interval"};
    }
    return batch;
}

void save(const wchar_t* path, Header h, const std::vector<Hit>& hits) {
    std::memcpy(h.tag, "EGH1", 4);
    // Never truncate a previous result or the source file, including aliases of either.
    Handle output(CreateFileW(path, GENERIC_WRITE | DELETE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr));
    if (output.value == INVALID_HANDLE_VALUE) throw Failure{1, "cannot create output", HRESULT_FROM_WIN32(GetLastError())};
    const DWORD size = h.rays * sizeof(Hit);
    DWORD count = 0;
    if (!WriteFile(output.value, &h, sizeof(h), &count, nullptr) || count != sizeof(h) ||
        !WriteFile(output.value, hits.data(), size, &count, nullptr) || count != size || !FlushFileBuffers(output.value)) {
        FILE_DISPOSITION_INFO discard{TRUE};
        SetFileInformationByHandle(output.value, FileDispositionInfo, &discard, sizeof(discard));
        throw Failure{1, "output write failed"};
    }
}

struct Hardware {
    ComPtr<Device> device;
    DXGI_ADAPTER_DESC1 adapter{};
    ComPtr<ID3D12RootSignature> root;
    ComPtr<ID3D12PipelineState> pipeline;
};

void makePipeline(Hardware& hw) {
    D3D12_ROOT_PARAMETER bindings[4]{};
    bindings[0].ParameterType = D3D12_ROOT_PARAMETER_TYPE_SRV;
    bindings[1].ParameterType = D3D12_ROOT_PARAMETER_TYPE_SRV;
    bindings[1].Descriptor.ShaderRegister = 1;
    bindings[2].ParameterType = D3D12_ROOT_PARAMETER_TYPE_UAV;
    bindings[3].ParameterType = D3D12_ROOT_PARAMETER_TYPE_32BIT_CONSTANTS;
    bindings[3].Constants.Num32BitValues = 1;
    D3D12_ROOT_SIGNATURE_DESC root{};
    root.NumParameters = 4;
    root.pParameters = bindings;
    ComPtr<ID3DBlob> serialized;
    check(D3D12SerializeRootSignature(&root, D3D_ROOT_SIGNATURE_VERSION_1, &serialized, nullptr), "serialize signature");
    check(hw.device->CreateRootSignature(0, serialized->GetBufferPointer(), serialized->GetBufferSize(),
                                         IID_PPV_ARGS(&hw.root)), "create signature");
    D3D12_COMPUTE_PIPELINE_STATE_DESC desc{};
    desc.pRootSignature = hw.root.Get();
    desc.CS = {kRayQueryShader, sizeof(kRayQueryShader)};
    check(hw.device->CreateComputePipelineState(&desc, IID_PPV_ARGS(&hw.pipeline)), "create cs_6_5 pipeline");
}

Hardware selectHardware() {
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
        return hw;
    }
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
        constexpr UINT64 maximum = 512ull << 20;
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

void submit(Device* device, List* commands) {
    D3D12_COMMAND_QUEUE_DESC desc{};
    desc.Type = D3D12_COMMAND_LIST_TYPE_DIRECT;
    ComPtr<ID3D12CommandQueue> queue;
    ComPtr<ID3D12Fence> fence;
    check(device->CreateCommandQueue(&desc, IID_PPV_ARGS(&queue)), "create queue");
    check(device->CreateFence(0, D3D12_FENCE_FLAG_NONE, IID_PPV_ARGS(&fence)), "create fence");
    Handle event(CreateEventW(nullptr, FALSE, FALSE, nullptr));
    if (!event.value) throw Failure{1, "create event", HRESULT_FROM_WIN32(GetLastError())};
    check(commands->Close(), "close commands");
    ID3D12CommandList* lists[] = {commands};
    queue->ExecuteCommandLists(1, lists);
    try {
        check(queue->Signal(fence.Get(), 1), "signal fence");
        check(fence->SetEventOnCompletion(1, event.value), "set completion");
        const DWORD waited = WaitForSingleObject(event.value, 30000);
        check(device->GetDeviceRemovedReason(), "device removed");
        if (waited != WAIT_OBJECT_0 || fence->GetCompletedValue() != 1)
            throw Failure{1, "GPU fence failed or timed out"};
    } catch (...) {
        // Submitted lists do not retain their resources. On an incomplete wait tear down only this
        // process's private D3D12 device before the command allocator or any referenced buffer unwinds.
        if (SUCCEEDED(device->GetDeviceRemovedReason())) device->RemoveDevice();
        throw;
    }
}

std::vector<Hit> trace(const Hardware& hw, const Batch& batch) {
    Device* device = hw.device.Get();
    const auto count = batch.header.rays;
    const size_t hitBytes = count * sizeof(Hit);
    auto vertices = upload(device, batch.vertices.data(), batch.vertices.size() * sizeof(float));
    auto rays = upload(device, batch.rays.data(), count * sizeof(Ray));

    D3D12_RAYTRACING_GEOMETRY_DESC geometry{};
    geometry.Type = D3D12_RAYTRACING_GEOMETRY_TYPE_TRIANGLES;
    geometry.Flags = D3D12_RAYTRACING_GEOMETRY_FLAG_OPAQUE;
    geometry.Triangles.VertexFormat = DXGI_FORMAT_R32G32B32_FLOAT;
    geometry.Triangles.VertexCount = batch.header.triangles * 3;
    geometry.Triangles.VertexBuffer.StartAddress = vertices->GetGPUVirtualAddress();
    geometry.Triangles.VertexBuffer.StrideInBytes = 3 * sizeof(float);

    Acceleration bottom, top;
    auto& blas = bottom.desc.Inputs;
    blas.Type = D3D12_RAYTRACING_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL;
    blas.Flags = D3D12_RAYTRACING_ACCELERATION_STRUCTURE_BUILD_FLAG_PREFER_FAST_TRACE;
    blas.NumDescs = 1;
    blas.DescsLayout = D3D12_ELEMENTS_LAYOUT_ARRAY;
    blas.pGeometryDescs = &geometry;
    bottom.allocate(device);

    D3D12_RAYTRACING_INSTANCE_DESC instance{};
    instance.Transform[0][0] = instance.Transform[1][1] = instance.Transform[2][2] = 1.0f;
    instance.InstanceMask = 0xff;
    instance.Flags = D3D12_RAYTRACING_INSTANCE_FLAG_TRIANGLE_CULL_DISABLE;
    instance.AccelerationStructure = bottom.desc.DestAccelerationStructureData;
    auto instances = upload(device, &instance, sizeof(instance));
    auto& tlas = top.desc.Inputs;
    tlas.Type = D3D12_RAYTRACING_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL;
    tlas.NumDescs = 1;
    tlas.DescsLayout = D3D12_ELEMENTS_LAYOUT_ARRAY;
    tlas.InstanceDescs = instances->GetGPUVirtualAddress();
    top.allocate(device);

    auto scratch = buffer(device, std::max(top.scratch, bottom.scratch), D3D12_HEAP_TYPE_DEFAULT,
                          D3D12_RESOURCE_STATE_UNORDERED_ACCESS, D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);
    auto hits = buffer(device, hitBytes, D3D12_HEAP_TYPE_DEFAULT, D3D12_RESOURCE_STATE_UNORDERED_ACCESS,
                       D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);
    auto readback = buffer(device, hitBytes, D3D12_HEAP_TYPE_READBACK, D3D12_RESOURCE_STATE_COPY_DEST);
    ComPtr<ID3D12CommandAllocator> allocator;
    ComPtr<List> commands;
    check(device->CreateCommandAllocator(D3D12_COMMAND_LIST_TYPE_DIRECT, IID_PPV_ARGS(&allocator)), "create allocator");
    check(device->CreateCommandList(0, D3D12_COMMAND_LIST_TYPE_DIRECT, allocator.Get(), hw.pipeline.Get(),
                                    IID_PPV_ARGS(&commands)), "create commands");
    bottom.build(commands.Get(), scratch.Get());
    top.build(commands.Get(), scratch.Get());
    commands->SetComputeRootSignature(hw.root.Get());
    commands->SetComputeRootShaderResourceView(0, top.desc.DestAccelerationStructureData);
    commands->SetComputeRootShaderResourceView(1, rays->GetGPUVirtualAddress());
    commands->SetComputeRootUnorderedAccessView(2, hits->GetGPUVirtualAddress());
    commands->SetComputeRoot32BitConstant(3, count, 0);
    commands->Dispatch((count + 63) / 64, 1, 1);

    D3D12_RESOURCE_BARRIER ready{};
    ready.Type = D3D12_RESOURCE_BARRIER_TYPE_TRANSITION;
    ready.Transition.pResource = hits.Get();
    ready.Transition.StateBefore = D3D12_RESOURCE_STATE_UNORDERED_ACCESS;
    ready.Transition.StateAfter = D3D12_RESOURCE_STATE_COPY_SOURCE;
    ready.Transition.Subresource = D3D12_RESOURCE_BARRIER_ALL_SUBRESOURCES;
    commands->ResourceBarrier(1, &ready);
    commands->CopyBufferRegion(readback.Get(), 0, hits.Get(), 0, hitBytes);
    submit(device, commands.Get());

    std::vector<Hit> result(count);
    void* data = nullptr;
    const D3D12_RANGE read{0, hitBytes}, noWrite{0, 0};
    check(readback->Map(0, &read, &data), "map hit results");
    std::memcpy(result.data(), data, hitBytes);
    readback->Unmap(0, &noWrite);
    return result;
}

uint32_t verify(const Batch& batch, const std::vector<Hit>& hits) {
    uint32_t found = 0;
    for (size_t i = 0; i < hits.size(); ++i) {
        const auto& h = hits[i];
        if (h.primitive == UINT32_MAX) {
            if (h.distance != 0 || h.u != 0 || h.v != 0) throw Failure{1, "invalid miss record"};
            continue;
        }
        const auto& r = batch.rays[i];
        if (h.primitive >= batch.header.triangles || !(h.distance >= r.minimum && h.distance <= r.maximum) ||
            !(h.u >= -1e-5f && h.v >= -1e-5f && h.u + h.v <= 1.00001f))
            throw Failure{1, "invalid hardware hit"};
        ++found;
    }
    return found;
}

void metadata(const DXGI_ADAPTER_DESC1& adapter) {
    std::printf("\"adapter\":\"");
    for (wchar_t c : adapter.Description) {
        if (!c) break;
        if (c == '"' || c == '\\' || c < 32 || c > 126) std::printf("\\u%04x", static_cast<unsigned>(c));
        else std::putchar(static_cast<int>(c));
    }
    std::printf("\",\"vendorId\":%u,\"deviceId\":%u,\"luid\":\"%08x%08x\","
                "\"dxrTier\":\"1.1\",\"shaderModel\":\"6.5\",\"software\":false",
                adapter.VendorId, adapter.DeviceId, static_cast<UINT>(adapter.AdapterLuid.HighPart), adapter.AdapterLuid.LowPart);
}

double elapsed(Clock::time_point start) {
    return std::chrono::duration<double, std::milli>(Clock::now() - start).count();
}

int run(int argc, wchar_t** argv) {
    if (argc == 2 && !std::wcscmp(argv[1], L"--probe")) {
        const auto hw = selectHardware();
        std::printf("{\"status\":\"ready\",\"mode\":\"probe\",");
        metadata(hw.adapter);
        std::puts("}");
        return 0;
    }
    const bool validate = argc == 3 && !std::wcscmp(argv[1], L"--validate");
    if (!validate && !(argc == 5 && !std::wcscmp(argv[1], L"--input") && !std::wcscmp(argv[3], L"--output")))
        throw Failure{3, "expected --probe, --validate file, or --input file --output new-file"};
    const Batch batch = load(argv[2]);
    if (validate) {
        std::printf("{\"status\":\"ready\",\"mode\":\"validate\",\"triangles\":%u,\"rays\":%u}\n",
                    batch.header.triangles, batch.header.rays);
        return 0;
    }
    if (!argv[4][0] || GetFileAttributesW(argv[4]) != INVALID_FILE_ATTRIBUTES)
        throw Failure{1, "output must be a new file"};
    const auto before = Clock::now();
    const auto hw = selectHardware();
    const auto setupMs = elapsed(before);
    const auto start = Clock::now();
    const auto hits = trace(hw, batch);
    const auto batchMs = elapsed(start);
    const auto found = verify(batch, hits);
    save(argv[4], batch.header, hits);
    std::printf("{\"status\":\"ready\",\"mode\":\"query\",\"triangles\":%u,\"rays\":%u,\"hits\":%u,"
                "\"setupWallMs\":%.4f,\"batchWallMs\":%.4f,", batch.header.triangles, batch.header.rays,
                found, setupMs, batchMs);
    metadata(hw.adapter);
    std::puts("}");
    return 0;
}
} // namespace

int wmain(int argc, wchar_t** argv) {
    try {
        return run(argc, argv);
    } catch (const Failure& failure) {
        const char* status = failure.code == 2 ? "unavailable" : failure.code == 3 ? "invalid" : "error";
        std::printf("{\"status\":\"%s\",\"reason\":\"%s\",\"hr\":\"0x%08x\"}\n",
                    status, failure.step, static_cast<unsigned>(failure.result));
        return failure.code;
    } catch (...) {
        std::puts("{\"status\":\"error\",\"reason\":\"unexpected native error\"}");
        return 1;
    }
}
