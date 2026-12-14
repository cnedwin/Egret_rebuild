// SPDX-License-Identifier: Apache-2.0
#import "app/AssetReads.h"
#import "app/BinaryBridge.h"
#import "app/FrameBuffers.h"

#define CHECK(test) do { if (!(test)) { fprintf(stderr,"failed at line %d: %s\n",__LINE__,#test); abort(); } } while (0)

static void drained(AssetReads *reads) {
    NSTimeInterval deadline=NSProcessInfo.processInfo.systemUptime+5;
    while ([[reads diagnostics][@"workerOperations"] unsignedIntegerValue]) {
        CHECK(NSProcessInfo.processInfo.systemUptime<deadline);
        [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.005]];
    }
}

static void assetChecks(NSBundle *bundle, JSContext *js) {
    NSMutableArray *events=[NSMutableArray new];
    AssetReads *reads=[[AssetReads alloc] initWithBundle:bundle diagnostics:YES completion:^(int identifier, NSString *status) {
        [events addObject:@[@(identifier),status]];
    }];
    js[@"takeBytesResult"]=^JSValue *(int identifier) {
        return EgretTransferBytes([reads takeBytes:identifier],JSContext.currentContext);
    };
    CHECK(![reads startRange:1 path:@"map.bin" offset:262145 length:3]);
    CHECK([reads start:1 path:@"map.bin" format:@"chunks"]);
    [reads cancel:1];
    // Even an immediate native ID reuse cannot publish the first request's late result.
    CHECK([reads startRange:1 path:@"map.bin" offset:19 length:65537]);
    CHECK(![reads take:1] && ![reads takeBytes:1] && ![reads next:1]);
    drained(reads);
    CHECK(events.count==1 && [events[0][1] isEqual:@""]);
    CHECK(![reads next:1]);
    CHECK([[js evaluateScript:@"const first=takeBytesResult(1); first instanceof Uint8Array && first.length===65536 && first[0]===19*17%251"] toBool]);
    CHECK(![reads takeBytes:1] && [reads next:1]);
    drained(reads);
    CHECK([[js evaluateScript:@"const last=takeBytesResult(1); first[0]=255; last.length===1 && last[0]===(65536+19)*17%251"] toBool]);
    CHECK([reads next:1]);
    drained(reads);
    CHECK([events.lastObject[1] isEqual:@"eof"] && ![reads next:1]);
    CHECK([reads startRange:2 path:@"map.bin" offset:19 length:1]);
    CHECK([reads start:3 path:@"level.json" format:@"text"]);
    CHECK([reads start:4 path:@"level.json" format:@"bytes"]);
    CHECK([reads start:5 path:@"level.json" format:@"bytes"]);
    drained(reads);
    CHECK([[js evaluateScript:@"takeBytesResult(2)[0]===19*17%251 && first[0]===255"] toBool]);
    [reads cancel:2];
    CHECK(![reads takeBytes:3]);
    NSData *level=[[reads take:3] dataUsingEncoding:NSUTF8StringEncoding];
    CHECK(level.length>0 && [[reads take:4] isEqual:[level base64EncodedStringWithOptions:0]]);
    CHECK([[reads takeBytes:5] isEqual:level] && ![reads take:5]);
    CHECK([reads start:6 path:@"map.bin" format:@"chunks"]);
    [reads close];
    drained(reads);
    CHECK(![reads start:7 path:@"level.json" format:@"bytes"]);
    NSDictionary *stats=reads.diagnostics;
    CHECK(events.count==7 && [stats[@"lateResults"] intValue]==2 && [stats[@"liveRequests"] intValue]==0);
    CHECK([stats[@"binaryTransfers"] intValue]==4 && [stats[@"base64Transfers"] intValue]==1);
    js[@"empty"]=EgretTransferBytes([NSMutableData data],js);
    CHECK([[js evaluateScript:@"empty instanceof Uint8Array && !empty.length && first[0]===255"] toBool]);
    CHECK(!js.exception);
}

static void packetChecks(JSContext *js) {
    EgretFrameBuffers *cache=[EgretFrameBuffers new];
    JSValue *frame=[js evaluateScript:@"const scene=new Uint8Array(4096); scene[0]=19; scene.buffer"];
    CHECK(!EgretCaptureBuffer(frame,4095,cache));
    CHECK(!EgretCaptureBuffer([js evaluateScript:@"scene"],4096,cache));
    CHECK(!EgretCaptureBuffer([js evaluateScript:@"new ArrayBuffer(0)"],4096,cache));
    const void *address;
    @autoreleasepool {
        NSData *packet=EgretCaptureBuffer(frame,4096,cache);
        CHECK(packet.length==4096);
        address=packet.bytes;
        [js evaluateScript:@"scene[0]=99"];
        NSData *replay=EgretCaptureBuffer(frame,4096,cache);
        NSData *overflow=EgretCaptureBuffer(frame,4096,cache);
        CHECK(((const uint8_t *)packet.bytes)[0]==19);
        CHECK(replay.bytes!=address && overflow.bytes!=replay.bytes);
        CHECK(((const uint8_t *)replay.bytes)[0]==99 && [replay isEqual:overflow]);
    }
    NSData *shorter=EgretCaptureBuffer([js evaluateScript:@"scene.slice(0,512).buffer"],4096,cache);
    CHECK(shorter.bytes==address && shorter.length==512);
    [cache trim];
    [js evaluateScript:@"scene[0]=79"];
    NSData *next=EgretCaptureBuffer(frame,4096,cache);
    CHECK(((const uint8_t *)next.bytes)[0]==79 && ((const uint8_t *)shorter.bytes)[0]==99);
    CHECK([next isEqual:EgretCaptureBuffer(frame,4096,nil)] && !js.exception);
}

// Exercise actual Metal completion ownership on hosts with a GPU.
static void uploadChecks(void) {
    id<MTLDevice> device=MTLCreateSystemDefaultDevice();
    if (!device) { puts("Metal unavailable. Upload reuse remains unverified on this host."); return; }
    id<MTLCommandQueue> queue=[device newCommandQueue];
    EgretFrameBuffers *cache=[EgretFrameBuffers new];
    uint32_t a=17,b=42;
    id<MTLCommandBuffer> command=[queue commandBuffer];
    id<MTLBuffer> first=[cache upload:&a length:sizeof(a) command:command];
    id<MTLBuffer> second=[cache upload:&b length:sizeof(b) command:command];
    CHECK(first && second && first!=second);
    id<MTLBuffer> result=[device newBufferWithLength:8 options:MTLResourceStorageModeShared];
    id<MTLBlitCommandEncoder> blit=[command blitCommandEncoder];
    [blit copyFromBuffer:first sourceOffset:0 toBuffer:result destinationOffset:0 size:4];
    [blit copyFromBuffer:second sourceOffset:0 toBuffer:result destinationOffset:4 size:4];
    [blit endEncoding];
    [command commit];
    [command waitUntilCompleted];
    CHECK(command.status==MTLCommandBufferStatusCompleted);
    CHECK(((uint32_t *)result.contents)[0]==a && ((uint32_t *)result.contents)[1]==b);
    id<MTLCommandBuffer> pending=[queue commandBuffer];
    CHECK([cache upload:&b length:4 command:pending]==first);
    [cache trim];
    id<MTLCommandBuffer> renewed=[queue commandBuffer];
    id<MTLBuffer> fresh=[cache upload:&a length:4 command:renewed];
    CHECK(fresh && fresh!=first);
    [pending commit];
    [pending waitUntilCompleted];
    // A pre-trim completion must never free a reused index in the new generation.
    CHECK([cache upload:&b length:4 command:renewed]!=fresh);
    [renewed commit];
    [renewed waitUntilCompleted];
    CHECK(renewed.status==MTLCommandBufferStatusCompleted);
    puts("Metal upload reuse and delayed completion after trim passed");
}

int main(int argc, char **argv) {
    @autoreleasepool {
        CHECK(argc==2);
        JSContext *js=[JSContext new];
        assetChecks([NSBundle bundleWithPath:[NSString stringWithUTF8String:argv[1]]],js);
        packetChecks(js);
        puts("JSC direct binary, legacy fallback, cancellation, retry and packet leases passed");
        uploadChecks();
    }
    return 0;
}
