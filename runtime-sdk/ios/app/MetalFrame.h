// SPDX-License-Identifier: Apache-2.0
#import <MetalKit/MetalKit.h>

/// Thread-confined 2D and indexed World3D renderer. -1 means the next World frame needs a full packet.
@interface MetalFrame : NSObject
@property(nonatomic,readonly) int64_t confirmedFrameId;
@property(nonatomic,readonly) NSUInteger residentMeshCount, wireGeometryBytes, uploadedGeometryBytes;
@property(nonatomic,readonly) NSUInteger stagedGeometryPayloadBytes, geometryAssemblyPeakBytes;
@property(nonatomic,readonly) NSUInteger postTargetCount, postTargetAllocations, waterTargetBytes, sceneCopyTargetBytes;
@property(nonatomic,readonly) NSUInteger shadowAtlasSize, shadowAtlasAllocations, shadowTileCount, shadowDrawCalls;
@property(nonatomic,readonly) NSUInteger skyDrawCalls;
@property(nonatomic,readonly) NSUInteger environmentCubeCount, environmentCubeAllocations, environmentCubeBytes;
@property(nonatomic,readonly) NSUInteger instanceGroupCount, residentInstanceBytes, uploadedInstanceBytes, copiedInstanceBytes, instancedDrawCalls;
#if EGRET_DUEL_DIAGNOSTICS
- (NSDictionary *)liveWorldResources;
- (NSDictionary<NSNumber *,NSNumber *> *)pageVersions;
- (NSArray<NSNumber *> *)residentMeshIds;
- (NSArray<NSNumber *> *)lastDefinitions;
#endif
- (instancetype)initWithDevice:(id<MTLDevice>)device error:(NSError **)error;
- (BOOL)upload:(NSData *)rgba slot:(NSUInteger)slot width:(NSUInteger)width height:(NSUInteger)height worldColor:(BOOL)worldColor;
- (BOOL)upload:(NSData *)rgba slot:(NSUInteger)slot width:(NSUInteger)width height:(NSUInteger)height
    worldColor:(BOOL)worldColor worldData:(BOOL)worldData;
+ (BOOL)supportsCompressedEtc2:(id<MTLDevice>)device;
- (BOOL)uploadEtc2:(NSData *)packet slot:(NSUInteger)slot;
@property(nonatomic,readonly) NSUInteger residentTexturePayloadBytes;
@property(nonatomic,readonly) NSUInteger residentLayerBytes,readyLayers,layerBakeCount,layerDrawCalls;
/// Complete and acknowledge one GPU-only retained layer bake/replacement.
- (BOOL)bakeLayer:(NSData *)packet error:(NSError **)error;
/// Retire the exact retained layer revision after previous GPU readers finish.
- (BOOL)releaseLayer:(NSData *)packet error:(NSError **)error;
- (BOOL)stageBatch:(NSData *)packet error:(NSError **)error;
- (void)discardBatches;
- (BOOL)draw:(NSData *)packet target:(id<MTLTexture>)target drawable:(id<CAMetalDrawable>)drawable error:(NSError **)error;
/// Diagnostic: encode a real World and HUD, then abandon this command without submitting its replacements.
- (BOOL)discardPreparedWorld:(NSData *)packet target:(id<MTLTexture>)target error:(NSError **)error;
- (NSData *)readback:(id<MTLTexture>)target;
/// Test-only: inspect an already completed retained bake without invoking its placement pipeline.
- (NSData *)readbackRetainedLayer:(NSUInteger)identifier;
/// Test-only: inspect the exact immutable source page before its first bake.
- (NSData *)readbackProjectPage:(NSUInteger)slot;
/// Test-only: read the compact EGR2 vertex UVs after actual GPU interpolation.
- (NSDictionary<NSString *,NSData *> *)readbackQuadUV:(NSData *)packet width:(NSUInteger)width height:(NSUInteger)height;
/// Test-only procedural position ramp, raw texel read and nearest source sampling.
- (NSDictionary<NSString *,NSDictionary<NSString *,NSData *> *> *)readbackPositionControls:(NSUInteger)slot width:(NSUInteger)width height:(NSUInteger)height;
/// Wait only for scheduling when retiring the foreground queue. No pending command returns NotEnqueued.
- (MTLCommandBufferStatus)waitForLastScheduledCommand;
- (void)releasePages;
- (BOOL)releasePage:(NSUInteger)slot;
@end
