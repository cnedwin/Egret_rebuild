// SPDX-License-Identifier: Apache-2.0
// One opaque, two-sided geometry. Its primitive index is the caller's global triangle index.
RaytracingAccelerationStructure scene : register(t0);
StructuredBuffer<RayDesc> rays : register(t1);
struct Hit {
    uint primitive;
    float distance;
    float2 weights;
};
RWStructuredBuffer<Hit> hits : register(u0);
cbuffer Count : register(b0) {
    uint rayCount;
};

[numthreads(64, 1, 1)]
void main(uint3 tid : SV_DispatchThreadID) {
    if (tid.x >= rayCount) return;
    RayQuery<RAY_FLAG_FORCE_OPAQUE | RAY_FLAG_SKIP_PROCEDURAL_PRIMITIVES> query;
    query.TraceRayInline(scene, RAY_FLAG_NONE, 0xff, rays[tid.x]);
    while (query.Proceed()) {}
    Hit result = { 0xffffffff, 0.0, float2(0.0, 0.0) };
    if (query.CommittedStatus() == COMMITTED_TRIANGLE_HIT) {
        result.primitive = query.CommittedPrimitiveIndex();
        result.distance = query.CommittedRayT();
        result.weights = query.CommittedTriangleBarycentrics();
    }
    hits[tid.x] = result;
}
