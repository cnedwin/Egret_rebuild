// SPDX-License-Identifier: Apache-2.0
#import <Metal/Metal.h>
#import "egret_frame2d.h"

/// Painter-ordered project packets. All calls share the owning MetalFrame queue.
/// loadExistingColor composes a transparent HUD without clearing the world.
@interface MetalProject2D : NSObject
- (instancetype)initWithDevice:(id<MTLDevice>)device library:(id<MTLLibrary>)library error:(NSError **)error;
- (BOOL)encode:(const EgretProjectFrame2D *)scene decoder:(const EgretFrame2D *)decoder target:(id<MTLTexture>)target
    loadExistingColor:(BOOL)loadExistingColor
       command:(id<MTLCommandBuffer>)command pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages error:(NSError **)error;
- (void)releaseTargets;
- (void)trimPlanes:(NSUInteger)count target:(id<MTLTexture>)target;
@end
