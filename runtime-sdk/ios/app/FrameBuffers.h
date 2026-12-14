// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
@class JSValue;

/// One renderer owns the cache. CPU readers and GPU commands retain their own
/// storage, including after a trim or the destruction of the renderer.
@interface EgretFrameBuffers : NSObject
- (id<MTLBuffer>)reserveUpload:(NSUInteger)length command:(id<MTLCommandBuffer>)command;
- (id<MTLBuffer>)upload:(const void *)bytes length:(NSUInteger)length command:(id<MTLCommandBuffer>)command;
- (void)trim;
@end

/// Exactly one synchronous snapshot. Nil cache keeps the one-shot transfer.
FOUNDATION_EXPORT NSData *EgretCaptureBuffer(JSValue *value, NSUInteger maximum, EgretFrameBuffers *cache);
