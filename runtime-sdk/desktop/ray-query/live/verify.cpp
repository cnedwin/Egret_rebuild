// SPDX-License-Identifier: Apache-2.0
// Consume the actual C ABI. With no arguments, every rejection happens before adapter selection.
#include "live.h"
#include <array>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <limits>

namespace {
char error[192]{};
int checks = 0;
struct Session {
    void* ptr = nullptr;
    ~Session() { egret_live_destroy(ptr); }
};

void expect(bool ok, const char* what) {
    if (!ok) {
        std::fprintf(stderr, "Failed %s: %s\n", what, error);
        throw 1;
    }
    ++checks;
}

void offline() {
    float xyz[9]{};
    float rgb[3] = {0, 0.5f, 1};
    uint64_t info[4]{};
    expect(egret_live_probe(0, nullptr, error, sizeof(error)) == 3, "missing probe result");
    auto reject = [&](const float* vertices, const float* colors, uint32_t n, uint32_t w, uint32_t h) {
        void* out = xyz;
        char small[3] = {'?', '?', '?'};
        int status = egret_live_create(vertices, colors, n, w, h, 0, &out, info, small, 2);
        expect(status == 3 && !out && small[0] && !small[1] && small[2] == '?', "invalid scene and bounded diagnostic");
    };
    reject(nullptr, rgb, 1, 1, 1);
    reject(xyz, nullptr, 1, 1, 1);
    reject(xyz, rgb, 0, 1, 1);
    reject(xyz, rgb, 4194305, 1, 1);
    reject(xyz, rgb, 1, 0, 1);
    reject(xyz, rgb, 1, 640, 0);
    reject(xyz, rgb, 1, 641, 1);
    reject(xyz, rgb, 1, 1, 401);
    xyz[8] = std::numeric_limits<float>::infinity();
    reject(xyz, rgb, 1, 640, 400);
    xyz[8] = std::numeric_limits<float>::quiet_NaN();
    reject(xyz, rgb, 1, 1, 1);
    xyz[8] = -1e11f;
    reject(xyz, rgb, 1, 1, 1);
    xyz[8] = 1;
    for (float value : {-0.1f, 1.1f, std::numeric_limits<float>::quiet_NaN()}) {
        rgb[2] = value;
        reject(xyz, rgb, 1, 1, 1);
    }
    double ms = 123;
    expect(egret_live_frame(nullptr, nullptr, nullptr, 0, &ms, nullptr, 0) == 3 && ms == -1, "invalid frame");
    expect(egret_live_create(xyz, rgb, 1, 1, 1, 0, nullptr, info, nullptr, 0) == 3, "missing context");
    egret_live_destroy(nullptr);
    egret_live_destroy(xyz);
    expect(egret_live_frame(xyz, nullptr, nullptr, 0, &ms, nullptr, 0) == 3, "foreign token");
}

// A red receiver lies between the virtual camera and water. Only its green neighbour behind the
// waterline can appear at the centre. A small overhang blocks exactly half the centred sun disk.
int hardware() {
    constexpr uint32_t width = 17, height = 9;
    float xyz[] = {
        -4, -3, 2,   4, -3, 2,  0, 3, 2,
        -4, -3, 4,   4, -3, 4,  0, 3, 4,
         0, 1.5f, 0.98f,  0.45f, 1.5f, 1.25f,  0, 1.5f, 1.55f,
         8, -3, 4,  12, -3, 4,  10, 3, 4 // Black reflector target, away from the main fixture.
    };
    float rgb[] = {1, 0, 0,  0, 1, 0,  0, 0, 1,  0, 0, 0};
    float p[24] = {
        0, 2, 0, 0,  0, -0.6f, 0.8f, 0.9f,  1, 0, 0, float(width) / height,
        0, 0.8f, 0.6f, 80,  0, 0.8f, -0.6f, 0.01f,  1, 4, 0, 0
    };
    uint64_t info[4]{};
    const int probe = egret_live_probe(0, info, error, sizeof(error));
    if (probe == 2) {
        std::fprintf(stderr, "Unavailable: %s\n", error);
        return 2;
    }
    expect(probe == 0 && info[0] != 0, "probe");
    const auto adapter = info[0];
    Session session;
    expect(egret_live_create(xyz, rgb, 4, width, height, adapter, &session.ptr, info, error, sizeof(error)) == 0 &&
           session.ptr && info[0] == adapter, "create on matching adapter");
    // The scene belongs to the context after creation.
    std::memset(xyz, 0, sizeof(xyz));
    std::memset(rgb, 0, sizeof(rgb));
    std::array<uint8_t, width * height * 4> pixels{};
    double ms = -1;
    const auto submit = [&] {
        return egret_live_frame(session.ptr, p, pixels.data(), sizeof(pixels), &ms, error, sizeof(error));
    };
    expect(egret_live_frame(session.ptr, p, pixels.data(), sizeof(pixels) - 1, &ms, error, sizeof(error)) == 3, "short frame");
    for (auto index : {2, 4, 7, 9, 11, 12, 15, 16, 19, 20, 21}) {
        const float saved = p[index];
        p[index] = index == 2 ? std::numeric_limits<float>::quiet_NaN() : -3;
        expect(submit() == 3, "invalid camera, light or mode");
        p[index] = saved;
    }
    const uint8_t* center = pixels.data() + ((height / 2) * width + width / 2) * 4;
    int timed = 0, frames = 0;
    const auto frame = [&] {
        expect(submit() == 0, "submit");
        expect(ms == -1 || (ms > 0 && std::isfinite(ms)), "timestamp");
        ++frames;
        if (ms > 0) ++timed;
        const uint32_t packed = static_cast<uint32_t>(p[23]);
        const uint32_t w = packed ? packed % 1024 : width, h = packed ? packed / 1024 : height;
        const uint8_t* pixel = pixels.data() + ((h / 2) * w + w / 2) * 4;
        std::printf("frame=%d size=%ux%u eyeY=%.2f sea=%.2f lightX=%.2f reflection=%.0f shadows=%.0f "
                    "center=%d,%d,%d,%d gpuMs=%.7f\n",
                    frames, w, h, p[1], p[3], p[16], p[20], p[21], pixel[0], pixel[1], pixel[2], pixel[3], ms);
    };
    frame();
    const auto first = pixels;
    expect(center[1] > 20 && center[0] <= 1 && center[2] <= 1, "virtual camera near side clipped");
    expect(center[width * 4] > 20 && center[-static_cast<int>(width * 4)] == 0, "top-down screen UV");
    for (float samples : {4.0f, 8.0f, 16.0f}) {
        p[21] = samples;
        frame();
        expect(center[3] == 128, "symmetric disk penumbra");
    }
    p[16] = 0.08f;
    p[17] = std::sqrt(0.6336f);
    frame();
    expect(center[3] == 1, "sun blocked, valid visibility");
    p[19] = 0;
    frame();
    expect(center[3] == 1, "point sun blocked");
    p[16] = -0.08f;
    frame();
    expect(center[3] == 255, "point sun clear");
    p[19] = 0.01f;
    frame();
    expect(center[3] == 255, "sun clear");
    p[16] = 0;
    p[17] = 0.8f;
    p[21] = 4;
    p[15] = 1;
    frame();
    expect(!center[3], "clipped primary ray preserves raster shadow");
    p[15] = 80;
    p[0] = 50;
    frame();
    expect(!center[0] && !center[1] && !center[2] && !center[3], "absent receiver and mirror hit");
    p[0] = 10;
    frame();
    expect(center[0] == 1 && center[1] == 1 && center[2] == 1, "black reflected hit differs from a miss");
    p[0] = 0;
    p[18] = 0.6f;
    p[22] = 1;
    frame();
    expect(!center[3] && center[1] > 1, "skipped backlit surface preserves raster shadow and mirror");
    p[22] = 0;
    frame();
    expect(center[3] != 0, "backlit surface sampled without the skip option");
    p[18] = -0.6f;
    p[20] = 0;
    frame();
    expect(!center[0] && !center[1] && !center[2] && center[3] == 128, "shadow only");
    p[21] = 0;
    frame();
    for (size_t i = 0; i < pixels.size(); i += 4)
        expect(!pixels[i] && !pixels[i + 1] && !pixels[i + 2] && pixels[i + 3] == 0, "both disabled");
    p[20] = 1;
    frame();
    expect(center[1] > 20 && center[3] == 0, "reflection only");
    p[3] = 1;
    frame();
    expect(center[0] > 20 && center[1] <= 1, "moved water level");
    p[3] = 0;
    p[1] = 3.2f;
    frame();
    expect(!center[0] && !center[1] && !center[2], "moved eye");
    p[1] = 2;
    p[21] = 4;
    frame();
    expect(pixels == first, "stable after camera and mode changes");
    // A malformed size cannot dispatch or poison the context. In particular, an area below
    // the capacity is not sufficient if one of the two dimensions is outside the allocation.
    for (float packed : {-1.0f, 1.0f, 1024.0f, 1025.5f, 1042.0f, 10241.0f, 1e9f,
                         std::numeric_limits<float>::quiet_NaN()}) {
        p[23] = packed;
        expect(submit() == 3 && ms == -1 && pixels == first, "invalid packed size");
    }
    const auto reduced = [&](uint32_t w, uint32_t h) {
        p[23] = static_cast<float>(w + h * 1024);
        pixels.fill(0xa5);
        frame();
        const uint8_t* pixel = pixels.data() + ((h / 2) * w + w / 2) * 4;
        const size_t mid = ((height / 2) * width + width / 2) * 4;
        expect(!std::memcmp(pixel, first.data() + mid, 4), "reduced centre hit");
        bool intact = true;
        for (size_t i = w * h * 4; i < pixels.size(); ++i) intact &= pixels[i] == 0xa5;
        expect(intact, "reduced readback changes only the active prefix");
    };
    reduced(9, 5);
    reduced(1, 1);
    p[23] = 0;
    frame();
    expect(pixels == first, "original size restored after reductions and rejections");
    egret_live_destroy(session.ptr);
    expect(submit() == 3 && ms == -1, "stale token");
    std::printf("live adapter=%016llx capacity=%llu local=%llu ticks/s=%llu frames=%d timed=%d\n",
                info[0], info[1], info[2], info[3], frames, timed);
    return 0;
}
} // namespace

int main(int argc, char** argv) {
    try {
        if (argc > 2 || (argc == 2 && std::strcmp(argv[1], "--hardware"))) return 3;
        offline();
        if (argc == 2) {
            const int code = hardware();
            if (code) return code;
        }
        std::printf("egret_live %s checks=%d passed\n", argc == 2 ? "hardware" : "offline", checks);
        return 0;
    } catch (...) {
        return 1;
    }
}
