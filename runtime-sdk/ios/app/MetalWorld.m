// SPDX-License-Identifier: Apache-2.0
#import "MetalWorld.h"
#import <simd/simd.h>
#include <string.h>

static NSError *worldError(NSString *reason) {
    return [NSError errorWithDomain:@"EgretMetalWorld" code:1 userInfo:@{NSLocalizedDescriptionKey:reason}];
}

typedef struct {
    matrix_float4x4 viewProjection, model;
    vector_float4 eye, toSun, sun, sky, ground, ambient, albedoRoughness;
    float metallic;
    uint32_t stride, skinned, tint;
    vector_float4 emissive;
    vector_float2 normalScale;
    uint32_t metalMap, normalMap;
} WorldParams;

static vector_float4 direction(const float value[3]) {
    return (vector_float4){value[0], value[1], value[2], 0};
}

@interface EgretMetalMesh : NSObject
@property(nonatomic,strong) id<MTLBuffer> vertices;
@property(nonatomic,strong) id<MTLBuffer> indices;
@property(nonatomic) uint32_t stride;
@end
@implementation EgretMetalMesh
@end

@implementation MetalWorld {
    id<MTLDevice> _device;
    id<MTLRenderPipelineState> _pipeline;
    id<MTLDepthStencilState> _depthState;
    id<MTLBuffer> _rigidPalette;
    id<MTLTexture> _depth;
    NSDictionary<NSNumber *, EgretMetalMesh *> *_meshes;
    NSDictionary<NSNumber *, EgretMetalMesh *> *_pendingMeshes;
    NSUInteger _pendingWireBytes, _pendingUploadBytes;
    NSMutableDictionary<NSNumber *, EgretMetalMesh *> *_stagedMeshes;
    NSUInteger _stagedWireBytes, _stagedUploadBytes;
#if EGRET_DUEL_DIAGNOSTICS
    NSArray<NSNumber *> *_lastDefinitions;
#endif
}

- (instancetype)initWithDevice:(id<MTLDevice>)device error:(NSError **)error {
    if (!(self = [super init])) return nil;
    _device = device;
    matrix_float4x4 identity = matrix_identity_float4x4;
    _rigidPalette = [device newBufferWithBytes:&identity length:sizeof(identity) options:MTLResourceStorageModeShared];
    if (!_rigidPalette) { if (error) *error = worldError(@"Cannot allocate rigid palette binding"); return nil; }
    NSURL *url = [NSBundle.mainBundle URLForResource:@"World" withExtension:@"metal.txt"];
    NSString *source = url ? [NSString stringWithContentsOfURL:url encoding:NSUTF8StringEncoding error:error] : nil;
    if (!source) {
        if (error && !url) *error = worldError(@"Missing World3D shader");
        return nil;
    }
    id<MTLLibrary> shaders = [device newLibraryWithSource:source options:nil error:error];
    if (!shaders) return nil;
    MTLRenderPipelineDescriptor *descriptor = [MTLRenderPipelineDescriptor new];
    descriptor.vertexFunction = [shaders newFunctionWithName:@"worldVertex"];
    descriptor.fragmentFunction = [shaders newFunctionWithName:@"worldFragment"];
    descriptor.colorAttachments[0].pixelFormat = MTLPixelFormatBGRA8Unorm_sRGB;
    descriptor.depthAttachmentPixelFormat = MTLPixelFormatDepth32Float;
    _pipeline = [device newRenderPipelineStateWithDescriptor:descriptor error:error];
    if (!_pipeline) return nil;
    MTLDepthStencilDescriptor *depth = [MTLDepthStencilDescriptor new];
    depth.depthCompareFunction = MTLCompareFunctionLessEqual;
    depth.depthWriteEnabled = YES;
    _depthState = [device newDepthStencilStateWithDescriptor:depth];
    if (!_depthState) {
        if (error) *error = worldError(@"Cannot allocate World3D depth state");
        return nil;
    }
    return self;
}

- (NSUInteger)meshCount { return _meshes.count; }
#if EGRET_DUEL_DIAGNOSTICS
- (NSArray<NSNumber *> *)residentMeshIds { return [_meshes.allKeys sortedArrayUsingSelector:@selector(compare:)] ?: @[]; }
- (NSArray<NSNumber *> *)lastDefinitions { return _lastDefinitions ?: @[]; }
#endif
- (void)finishSubmission:(BOOL)accepted {
    if (accepted) {
#if EGRET_DUEL_DIAGNOSTICS
        _lastDefinitions=[_stagedMeshes.allKeys sortedArrayUsingSelector:@selector(compare:)];
#endif
        _meshes = _pendingMeshes;
        _wireGeometryBytes = _pendingWireBytes;
        _uploadedGeometryBytes = _pendingUploadBytes;
    }
    _pendingMeshes = nil;
    [self discardBatches];
}
- (void)discardBatches {
    _stagedMeshes = nil;
    _stagedWireBytes = _stagedUploadBytes = 0;
}
- (EgretMetalMesh *)meshFor:(const EgretGeometry3D *)g uploaded:(NSUInteger *)uploaded error:(NSError **)error {
    EgretMetalMesh *mesh = _meshes[@(g->id)];
    if (mesh && mesh.stride == g->stride && mesh.vertices.length == g->vertex_bytes &&
        mesh.indices.length == g->index_bytes && !memcmp(mesh.vertices.contents,g->vertices,g->vertex_bytes) &&
        !memcmp(mesh.indices.contents,g->indices,g->index_bytes)) return mesh;
    mesh = [EgretMetalMesh new];
    mesh.stride = g->stride;
    mesh.vertices = [_device newBufferWithBytes:g->vertices length:g->vertex_bytes options:MTLResourceStorageModeShared];
    mesh.indices = [_device newBufferWithBytes:g->indices length:g->index_bytes options:MTLResourceStorageModeShared];
    if (!mesh.vertices || !mesh.indices) {
        if (error) *error = worldError(@"Cannot allocate World3D indexed mesh");
        return nil;
    }
    *uploaded += g->vertex_bytes + g->index_bytes;
    return mesh;
}
- (BOOL)stage:(const EgretGeometry3D *)geometries count:(size_t)count error:(NSError **)error {
    if (!_stagedMeshes) _stagedMeshes = [NSMutableDictionary new];
    for (size_t i = 0; i < count; ++i) {
        const EgretGeometry3D *g = &geometries[i];
        EgretMetalMesh *mesh = [self meshFor:g uploaded:&_stagedUploadBytes error:error];
        if (!mesh) return NO;
        _stagedMeshes[@(g->id)] = mesh;
        _stagedWireBytes += 12 + g->vertex_bytes + g->index_bytes;
    }
    return YES;
}
- (BOOL)encode:(const EgretDecoded3D *)world delta:(BOOL)delta streamed:(BOOL)streamed retainHidden:(BOOL)retainHidden
       decoder:(const EgretWorld3D *)decoder target:(id<MTLTexture>)target
       command:(id<MTLCommandBuffer>)command pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages
     dataPages:(NSDictionary<NSNumber *,id<MTLTexture>> *)dataPages clear:(MTLClearColor)clear error:(NSError **)error {
    if (!_depth || _depth.width != target.width || _depth.height != target.height) {
        MTLTextureDescriptor *desc = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatDepth32Float
             width:target.width height:target.height mipmapped:NO];
        desc.usage = MTLTextureUsageRenderTarget;
        desc.storageMode = MTLStorageModePrivate;
        _depth = [_device newTextureWithDescriptor:desc];
        if (!_depth) { if (error) *error = worldError(@"Cannot allocate World3D depth target"); return NO; }
    }
    // Prepare replacements separately. A later HUD allocation or submission can still fail.
    NSMutableDictionary<NSNumber *, EgretMetalMesh *> *next = delta && retainHidden ?
        [_meshes mutableCopy] : [NSMutableDictionary dictionaryWithCapacity:world->geometry_count];
    if (streamed && _stagedMeshes) [next addEntriesFromDictionary:_stagedMeshes];
    NSUInteger wireBytes = streamed ? _stagedWireBytes : 0, uploadBytes = streamed ? _stagedUploadBytes : 0;
    for (size_t i = 0; i < world->geometry_count; i++) {
        const EgretGeometry3D *g = &world->geometries[i];
        wireBytes += 12 + g->vertex_bytes + g->index_bytes;
        EgretMetalMesh *mesh = [self meshFor:g uploaded:&uploadBytes error:error];
        if (!mesh) return NO;
        next[@(g->id)] = mesh;
    }
    for (size_t i = 0; i < world->draw_count; i++) {
        const EgretDraw3D *draw = &world->draws[i];
        NSNumber *key = @(draw->geometry);
        if (!next[key] && delta) next[key] = _meshes[key];
        if (!next[key]) {
            if (error) *error = worldError(@"Missing World3D geometry");
            return NO;
        }
    }
    MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
    pass.colorAttachments[0].texture = target;
    pass.colorAttachments[0].loadAction = MTLLoadActionClear;
    pass.colorAttachments[0].storeAction = MTLStoreActionStore;
    pass.colorAttachments[0].clearColor = clear;
    pass.depthAttachment.texture = _depth;
    pass.depthAttachment.loadAction = MTLLoadActionClear;
    pass.depthAttachment.storeAction = MTLStoreActionDontCare;
    pass.depthAttachment.clearDepth = 1;
    id<MTLRenderCommandEncoder> encoder = [command renderCommandEncoderWithDescriptor:pass];
    if (!encoder) { if (error) *error = worldError(@"Cannot encode World3D pass"); return NO; }
    [encoder setRenderPipelineState:_pipeline];
    [encoder setDepthStencilState:_depthState];
    WorldParams params = {0};
    memcpy(&params.viewProjection,world->view_projection,sizeof(params.viewProjection));
    params.eye = direction(world->eye);
    params.toSun = direction(world->to_sun);
    params.sun = direction(world->sun);
    params.sky = direction(world->sky);
    params.ground = direction(world->ground);
    params.ambient = direction(world->ambient);
    BOOL paletteBound = NO;
    const float *lastPose = NULL;
    size_t lastCount = 0;
    for (size_t i = 0; i < world->draw_count; i++) {
        const EgretDraw3D *draw = &world->draws[i];
        EgretMetalMesh *mesh = next[@(draw->geometry)];
        const EgretMaterial3D *m = egret_world3d_get_material(decoder,i);
        params.tint = m->vertex_colors;
        params.metalMap = m->metal_rough_page != 0;
        params.normalMap = m->normal_page != 0;
        params.normalScale = (vector_float2){m->normal_scale[0],m->normal_scale[1]};
        params.emissive = direction(m->emissive);
        memcpy(&params.model,draw->world,sizeof(params.model));
        params.albedoRoughness = direction(draw->albedo);
        params.albedoRoughness.w = draw->roughness;
        params.metallic = draw->metallic;
        params.stride = mesh.stride / sizeof(float);
        size_t jointCount = 0;
        const float *pose = mesh.stride == 68 ? egret_world3d_get_palette(decoder, i, &jointCount) : NULL;
        if (pose && (!jointCount || jointCount > 56)) {
            [encoder endEncoding];
            if (error) *error = worldError(@"Invalid World3D skeleton size");
            return NO;
        }
        params.skinned = (pose != NULL);
        // At most 3,584 bytes. Metal copies the inline data for this command buffer.
        // Rust keeps the pointer stable for this decode, so adjacent draws can share the binding.
        if (!paletteBound || pose != lastPose || jointCount != lastCount) {
            if (pose) [encoder setVertexBytes:pose length:jointCount*sizeof(matrix_float4x4) atIndex:2];
            else [encoder setVertexBuffer:_rigidPalette offset:0 atIndex:2];
            paletteBound = YES;
            lastPose = pose;
            lastCount = jointCount;
        }
        matrix_float3x3 basis = {params.model.columns[0].xyz,params.model.columns[1].xyz,params.model.columns[2].xyz};
        [encoder setFrontFacingWinding:(!params.skinned && simd_determinant(basis) < 0) ?
                MTLWindingClockwise : MTLWindingCounterClockwise];
        [encoder setCullMode:draw->double_sided ? MTLCullModeNone : MTLCullModeBack];
        [encoder setVertexBuffer:mesh.vertices offset:0 atIndex:0];
        [encoder setVertexBytes:&params length:sizeof(params) atIndex:1];
        [encoder setFragmentBytes:&params length:sizeof(params) atIndex:1];
        [encoder setFragmentTexture:pages[@(draw->page)] atIndex:0];
        [encoder setFragmentTexture:dataPages[@(m->metal_rough_page)] atIndex:1];
        [encoder setFragmentTexture:dataPages[@(m->normal_page)] atIndex:2];
        [encoder drawIndexedPrimitives:MTLPrimitiveTypeTriangle indexCount:mesh.indices.length / sizeof(uint32_t)
                             indexType:MTLIndexTypeUInt32 indexBuffer:mesh.indices indexBufferOffset:0];
    }
    [encoder endEncoding];
    _pendingMeshes = next;
    _pendingWireBytes = wireBytes;
    _pendingUploadBytes = uploadBytes;
    return YES;
}
@end
