// SPDX-License-Identifier: Apache-2.0
#import <Metal/Metal.h>
#import "egret_frame2d.h"
#import "egret_layers2d.h"
@class EgretFrameBuffers, EgretMetalShaders2D;

/// A pipeline of a library from Shader2D.metal, with a blend as the scene counts them: see MetalShaders2D.h.
FOUNDATION_EXPORT id<MTLRenderPipelineState> EgretShaderPipeline2D(id<MTLDevice> device, id<MTLLibrary> library, BOOL filters,
    uint32_t blend, NSError **error);

/// Painter-ordered project packets. All calls share the owning MetalFrame queue.
/// loadExistingColor composes a transparent HUD without clearing the world.
@interface MetalProject2D : NSObject
- (instancetype)initWithDevice:(id<MTLDevice>)device library:(id<MTLLibrary>)library buffers:(EgretFrameBuffers *)buffers error:(NSError **)error;
- (BOOL)encode:(const EgretProjectFrame2D *)scene decoder:(const EgretFrame2D *)decoder target:(id<MTLTexture>)target
    loadExistingColor:(BOOL)loadExistingColor
       command:(id<MTLCommandBuffer>)command pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages error:(NSError **)error;
/// Retained layers are actual owner-validated GPU attachments composited before foreground draws.
- (BOOL)encode:(const EgretProjectFrame2D *)scene decoder:(const EgretFrame2D *)decoder target:(id<MTLTexture>)target
    loadExistingColor:(BOOL)loadExistingColor command:(id<MTLCommandBuffer>)command
    pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages layerTextures:(NSArray<id<MTLTexture>> *)layers
    layerPlacements:(const EgretLayerPlacement2D *)placements layerCount:(size_t)count error:(NSError **)error;
/** Render normal source-over into a dedicated encoded-PMA BGRA8Unorm plane. */
- (BOOL)encodeCoded:(const EgretProjectFrame2D *)scene decoder:(const EgretFrame2D *)decoder target:(id<MTLTexture>)target
    command:(id<MTLCommandBuffer>)command pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages error:(NSError **)error;
/// The custom shaders that a frame may name. Without them what they colour is not drawn.
@property(nonatomic) EgretMetalShaders2D *shaders;
- (void)releaseTargets;
- (void)trimPlanes:(NSUInteger)count target:(id<MTLTexture>)target;
@end
