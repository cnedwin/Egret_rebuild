// SPDX-License-Identifier: Apache-2.0
#import <Metal/Metal.h>
#import "egret_world3d.h"

/// World and HUD use the same sRGB color target and command buffer. Only World owns depth.
@interface MetalWorld : NSObject
- (instancetype)initWithDevice:(id<MTLDevice>)device error:(NSError **)error;
@property(nonatomic,readonly) NSUInteger meshCount, wireGeometryBytes, uploadedGeometryBytes;
- (void)finishSubmission:(BOOL)accepted;
- (BOOL)encode:(const EgretDecoded3D *)world
         delta:(BOOL)delta
       decoder:(const EgretWorld3D *)decoder
        target:(id<MTLTexture>)target
       command:(id<MTLCommandBuffer>)command
         pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages
         clear:(MTLClearColor)clear
         error:(NSError **)error;
@end
