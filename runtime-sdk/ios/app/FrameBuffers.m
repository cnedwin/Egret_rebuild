// SPDX-License-Identifier: Apache-2.0
#import "FrameBuffers.h"
#import <JavaScriptCore/JavaScriptCore.h>

enum { PacketSlots=2, UploadSlots=6, SmallSlots=3, PacketLimit=2*1024*1024, SmallLimit=256*1024 };

@implementation EgretFrameBuffers {
    // The CPU slots normally cover a draw and its current streamed geometry batch.
    NSMutableData *_packets[PacketSlots];
    __weak NSData *_readers[PacketSlots];
    id<MTLBuffer> _uploads[UploadSlots];
    __weak NSObject *_tickets[UploadSlots];
}

// Frame capture and renderer retirement are both owner-thread operations.
- (NSData *)snapshot:(JSObjectRef)object context:(JSContextRef)ctx length:(NSUInteger)length {
    NSUInteger index=0;
    while (index<PacketSlots && _readers[index]) index++;
    BOOL cacheable=index<PacketSlots && length<=PacketLimit;
    NSMutableData *storage=cacheable ? _packets[index] : nil;
    if (storage.length<length) storage=[[NSMutableData alloc] initWithLength:length];
    if (!storage) return nil;
    void *destination=storage.mutableBytes;
    JSValueRef exception=NULL;
    const void *temporary=JSObjectGetArrayBufferBytesPtr(ctx,object,&exception);
    if (exception || !temporary) return nil;
    memcpy(destination,temporary,length);
    if (!cacheable) return storage;
    // Length is exact even when reusing a larger allocation. Keep storage alive
    // independently of the cache for a resize retry or a retained reference frame.
    void *owner=(__bridge_retained void *)storage;
    NSData *packet=[[NSData alloc] initWithBytesNoCopy:destination length:length
        deallocator:^(void *bytes, NSUInteger size){ (void)bytes; (void)size; CFRelease(owner); }];
    _packets[index]=storage;
    _readers[index]=packet;
    return packet;
}

// Completion callbacks can run off the owner thread. Acquire and return under
// the same lock. A command discarded before submission loses its weak claim.
- (id<MTLBuffer>)reserveUpload:(NSUInteger)length command:(id<MTLCommandBuffer>)command {
    if (!length || !command) return nil;
    id<MTLDevice> device=command.device;
    if (length<=PacketLimit) @synchronized (self) {
        for (NSUInteger i=length<=SmallLimit ? 0 : SmallSlots; i<UploadSlots; ++i) {
            if (_tickets[i]) continue;
            id<MTLBuffer> buffer=_uploads[i];
            if (buffer.length<length || buffer.device!=device)
                buffer=[device newBufferWithLength:length options:MTLResourceStorageModeShared];
            if (!buffer) return nil;
            _uploads[i]=buffer;
            NSObject *ticket=[NSObject new];
            _tickets[i]=ticket;
            __weak EgretFrameBuffers *weakSelf=self;
            [command addCompletedHandler:^(id<MTLCommandBuffer> completed) {
                EgretFrameBuffers *pool=weakSelf;
                if (!pool) return;
                @synchronized (pool) {
                    if (pool->_tickets[i]!=ticket) return;
                    if (completed.status!=MTLCommandBufferStatusCompleted) pool->_uploads[i]=nil;
                    pool->_tickets[i]=nil;
                }
            }];
            return buffer;
        }
    }
    // All reusable slots busy or oversized. The command owns this one-shot
    // allocation through normal Metal resource retention, without waiting.
    return [device newBufferWithLength:length options:MTLResourceStorageModeShared];
}
- (id<MTLBuffer>)upload:(const void *)bytes length:(NSUInteger)length command:(id<MTLCommandBuffer>)command {
    if (!bytes) return nil;
    id<MTLBuffer> result=[self reserveUpload:length command:command];
    if (result) memcpy(result.contents,bytes,length);
    return result;
}
- (void)trim {
    for (NSUInteger i=0;i<PacketSlots;i++) {
        _packets[i]=nil;
        _readers[i]=nil;
    }
    @synchronized (self) {
        for (NSUInteger i=0;i<UploadSlots;i++) {
            _uploads[i]=nil;
            _tickets[i]=nil;
        }
    }
}
@end

NSData *EgretCaptureBuffer(JSValue *value, NSUInteger maximum, EgretFrameBuffers *cache) {
    // Keep the JS value rooted until its temporary pointer has been consumed.
    __attribute__((objc_precise_lifetime)) JSValue *root=value;
    JSContextRef ctx=root.context.JSGlobalContextRef;
    JSValueRef exception=NULL;
    if (!ctx || JSValueGetTypedArrayType(ctx,root.JSValueRef,&exception)!=kJSTypedArrayTypeArrayBuffer || exception)
        return nil;
    JSObjectRef object=JSValueToObject(ctx,root.JSValueRef,&exception);
    if (!object || exception) return nil;
    size_t length=JSObjectGetArrayBufferByteLength(ctx,object,&exception);
    if (exception || !length || length>maximum) return nil;
    if (cache) return [cache snapshot:object context:ctx length:length];
    const void *bytes=JSObjectGetArrayBufferBytesPtr(ctx,object,&exception);
    return !exception && bytes ? [NSData dataWithBytes:bytes length:length] : nil;
}
