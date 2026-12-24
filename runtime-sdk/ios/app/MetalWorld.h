// SPDX-License-Identifier: Apache-2.0
#import "MetalFrame.h"
#import "egret_world3d.h"
@class EgretFrameBuffers;

/// Private compiler interface shared by the Quad and World consumers.
@interface EgretMetalProgram : NSObject
@property(nonatomic,readonly) id<MTLLibrary> library;
@end

/// The name under which a library that was built ahead from this exact source is bundled. Nil without a source.
FOUNDATION_EXPORT NSString *EgretGeneratedMetalName(NSString *source);

@interface EgretMetalCache (Compilation)
- (EgretMetalProgram *)quadProgram:(NSError **)error;
- (id<MTLRenderPipelineState>)pipelineFor:(EgretMetalProgram *)program slot:(NSUInteger)slot
    descriptor:(MTLRenderPipelineDescriptor *(^)(id<MTLLibrary>))make error:(NSError **)error;
@end

/// World and HUD use the same sRGB color target and command buffer. Only World owns depth.
@interface MetalWorld : NSObject
- (instancetype)initWithDevice:(id<MTLDevice>)device error:(NSError **)error;
- (instancetype)initWithCache:(EgretMetalCache *)cache buffers:(EgretFrameBuffers *)buffers error:(NSError **)error;
@property(nonatomic,readonly) NSUInteger meshCount, wireGeometryBytes, uploadedGeometryBytes;
@property(nonatomic,readonly) NSUInteger postTargetCount, postTargetAllocations, waterTargetBytes, sceneCopyTargetBytes;
@property(nonatomic,readonly) NSUInteger shadowAtlasSize, shadowAtlasAllocations, shadowTileCount, shadowDrawCalls;
@property(nonatomic,readonly) NSUInteger skyDrawCalls;
@property(nonatomic,readonly) NSUInteger environmentCubeCount, environmentCubeAllocations, environmentCubeBytes;
/// A native page publication or retirement invalidates any derived cube that used it.
- (void)invalidateEnvironmentPage:(NSUInteger)slot;
/// Charge the retained cube and any replacement generation before allocating.
- (BOOL)canPrepareEnvironment:(const EgretIbl3D *)ibl remainingBytes:(NSUInteger)remaining;
@property(nonatomic,readonly) NSUInteger instanceGroupCount, residentInstanceBytes, uploadedInstanceBytes, copiedInstanceBytes, instancedDrawCalls;
#if EGRET_DUEL_DIAGNOSTICS
- (NSArray<NSNumber *> *)residentMeshIds;
- (NSArray<NSNumber *> *)lastDefinitions;
#endif
- (void)finishSubmission:(BOOL)accepted;
- (BOOL)stage:(const EgretGeometry3D *)geometries count:(size_t)count error:(NSError **)error;
- (void)discardBatches;
- (BOOL)encode:(const EgretDecoded3D *)world
         delta:(BOOL)delta
      streamed:(BOOL)streamed
  retainHidden:(BOOL)retainHidden
         mixed:(BOOL)mixed
    composable:(BOOL)composable
       decoder:(const EgretWorld3D *)decoder
        target:(id<MTLTexture>)target
       command:(id<MTLCommandBuffer>)command
         pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages
     dataPages:(NSDictionary<NSNumber *,id<MTLTexture>> *)dataPages
         clear:(MTLClearColor)clear
         error:(NSError **)error;
@end
