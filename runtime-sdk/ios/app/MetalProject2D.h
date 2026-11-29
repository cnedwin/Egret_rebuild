// SPDX-License-Identifier: Apache-2.0
#import <Metal/Metal.h>
#import "egret_frame2d.h"

/// Painter-ordered standalone project packets. All calls share the owning MetalFrame queue.
@interface MetalProject2D : NSObject
- (instancetype)initWithDevice:(id<MTLDevice>)device library:(id<MTLLibrary>)library error:(NSError **)error;
- (BOOL)encode:(const EgretProjectFrame2D *)scene target:(id<MTLTexture>)target
       command:(id<MTLCommandBuffer>)command pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages error:(NSError **)error;
- (void)releaseTargets;
@end
