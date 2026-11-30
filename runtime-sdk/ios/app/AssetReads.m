// SPDX-License-Identifier: Apache-2.0
#import "AssetReads.h"

static const NSUInteger WholeMaximum = 256*1024, ChunkMaximum = 64*1024, PendingMaximum = 8;

@interface AssetRequest : NSObject
@property(nonatomic,strong) NSURL *url;
@property(nonatomic,copy) NSString *format;
@property(nonatomic,copy) NSString *result;
@property(nonatomic) unsigned long long bytes, offset;
@property(nonatomic) BOOL running;
@end
@implementation AssetRequest
@end

@implementation AssetReads {
    NSBundle *_bundle;
    NSDictionary *_manifest;
    NSMutableDictionary<NSNumber *,AssetRequest *> *_requests;
    dispatch_queue_t _worker;
    void (^_completion)(int,NSString *);
    BOOL _closed;
    NSUInteger _workerOps;
    BOOL _diagnose;
    NSUInteger _chunkStreams, _deliveredParts, _deliveredBytes, _canceledPulls, _lateResults;
}
- (instancetype)initWithBundle:(NSBundle *)bundle diagnostics:(BOOL)diagnostics completion:(void (^)(int,NSString *))completion {
    if ((self=[super init])) {
        _bundle=bundle;
        _diagnose=diagnostics;
        NSURL *manifest=[bundle URLForResource:@"assets" withExtension:@"json"];
        NSData *bytes=manifest ? [NSData dataWithContentsOfURL:manifest] : nil;
        id parsed=bytes ? [NSJSONSerialization JSONObjectWithData:bytes options:0 error:nil] : nil;
        _manifest=[parsed isKindOfClass:NSDictionary.class] ? parsed : @{};
        _worker=dispatch_queue_create("org.egret.runtime.ios.assets",DISPATCH_QUEUE_SERIAL);
        _requests=[NSMutableDictionary new];
        _completion=[completion copy];
    }
    return self;
}

- (void)deliver:(int)identifier request:(AssetRequest *)request status:(NSString *)status value:(NSString *)value count:(NSUInteger)count {
    // The dictionary is owner-thread state. A late worker cannot resurrect an aborted request.
    _workerOps--;
    if (_closed || _requests[@(identifier)]!=request) {
        if (_diagnose && [request.format isEqual:@"chunks"]) _lateResults++;
        return;
    }
    request.running=NO;
    request.result=value;
    request.offset+=count;
    if (_diagnose && !status.length && [request.format isEqual:@"chunks"]) {
        _deliveredParts++;
        _deliveredBytes+=count;
    }
    if (status.length) [_requests removeObjectForKey:@(identifier)];
    void (^completion)(int,NSString *)=_completion;
    if (completion) completion(identifier,status ?: @"");
}

- (BOOL)begin:(int)identifier request:(AssetRequest *)request {
    if (request.running || request.result || _closed || _workerOps>=PendingMaximum) return NO;
    request.running=YES;
    _workerOps++;
    const BOOL chunks=[request.format isEqual:@"chunks"], text=[request.format isEqual:@"text"];
    const unsigned long long offset=request.offset, size=request.bytes;
    NSURL *url=request.url;
    // Each operation opens and closes its own bounded file segment. Parked streams keep
    // only offset and metadata; no descriptor is left behind by return(), cancellation or close.
    __weak AssetReads *owner=self;
    dispatch_async(_worker,^{
        NSString *status=nil,*value=nil;
        NSData *bytes=nil;
        if (!url) status=@"NotFoundError";
        else if (!chunks && size>WholeMaximum) status=@"RangeError";
        else if (chunks && offset==size) status=@"eof";
        else {
            const NSUInteger wanted=(NSUInteger)MIN(size-offset,chunks ? ChunkMaximum : WholeMaximum);
            NSError *error=nil;
            if (!wanted) bytes=[NSData data];
            else {
                NSFileHandle *file=[NSFileHandle fileHandleForReadingFromURL:url error:&error];
                if (file && [file seekToOffset:offset error:&error]) bytes=[file readDataUpToLength:wanted error:&error];
                if (file && ![file closeAndReturnError:&error]) bytes=nil;
            }
            if (!bytes || bytes.length!=wanted) status=@"NotReadableError";
            else if (text) {
                value=[[NSString alloc] initWithData:bytes encoding:NSUTF8StringEncoding];
                if (!value) status=@"TypeError";
            } else value=[bytes base64EncodedStringWithOptions:0];
        }
        dispatch_async(dispatch_get_main_queue(),^{
            [owner deliver:identifier request:request status:status value:value count:status ? 0 : bytes.length];
        });
    });
    return YES;
}

- (NSURL *)URLForAsset:(NSString *)path bytes:(NSUInteger *)bytes {
    if (_closed || ![path isKindOfClass:NSString.class] || path.length>1024) return nil;
    id entry=_manifest[path];
    if ([entry isKindOfClass:NSDictionary.class]) {
        NSString *resource=entry[@"resource"];
        NSNumber *size=entry[@"bytes"];
        NSString *safe=@"^asset-[a-f0-9]{64}\\.data$";
        if ([resource isKindOfClass:NSString.class] && [resource rangeOfString:safe options:NSRegularExpressionSearch].location!=NSNotFound
            && [size isKindOfClass:NSNumber.class] && size.doubleValue>=0 && size.doubleValue<=9007199254740991.0) {
            NSURL *url=[_bundle URLForResource:resource.stringByDeletingPathExtension withExtension:@"data"];
            id actual=nil;
            if ([url getResourceValue:&actual forKey:NSURLFileSizeKey error:nil] && [actual isKindOfClass:NSNumber.class] &&
                [actual unsignedLongLongValue]==size.unsignedLongLongValue) {
                if (bytes) *bytes=[actual unsignedLongLongValue];
                return url;
            }
        }
    }
    return nil;
}
- (BOOL)start:(int)identifier path:(NSString *)path format:(NSString *)format {
    return [self start:identifier path:path format:format offset:0 length:-1];
}
- (BOOL)startRange:(int)identifier path:(NSString *)path offset:(int)offset length:(int)length {
    if(offset<0||length<1||length>64*1024*1024||(int64_t)offset+length>INT32_MAX)return NO;
    return [self start:identifier path:path format:@"chunks" offset:offset length:length];
}
- (BOOL)start:(int)identifier path:(NSString *)path format:(NSString *)format offset:(int)offset length:(int)length {
    if (_closed || identifier<1 || _requests[@(identifier)] || _requests.count>=PendingMaximum ||
        ![path isKindOfClass:NSString.class] || path.length>1024 ||
        ![@[@"text",@"bytes",@"chunks"] containsObject:format]) return NO;
    AssetRequest *request=[AssetRequest new];
    NSUInteger size=0;
    request.url=[self URLForAsset:path bytes:&size];
    if(length>=0 && request.url && (NSUInteger)offset+(NSUInteger)length>size)return NO;
    // The worker already seeks to the exact offset; cap this owner at the
    // admitted end of the range instead of publishing a full-file prefix.
    request.offset=offset;
    request.bytes=length<0?size:(NSUInteger)offset+(NSUInteger)length;
    request.format=format;
    _requests[@(identifier)]=request;
    if ([self begin:identifier request:request]) {
        if (_diagnose && [format isEqual:@"chunks"]) _chunkStreams++;
        return YES;
    }
    [_requests removeObjectForKey:@(identifier)];
    return NO;
}
- (BOOL)next:(int)identifier {
    AssetRequest *request=_requests[@(identifier)];
    return request && [request.format isEqual:@"chunks"] && [self begin:identifier request:request];
}
- (NSString *)take:(int)identifier {
    AssetRequest *request=_requests[@(identifier)];
    NSString *result=request.result;
    request.result=nil;
    if (request && ![request.format isEqual:@"chunks"]) [_requests removeObjectForKey:@(identifier)];
    return result;
}
- (void)cancel:(int)identifier {
    AssetRequest *request=_requests[@(identifier)];
    if (_diagnose && request.running && [request.format isEqual:@"chunks"]) _canceledPulls++;
    [_requests removeObjectForKey:@(identifier)];
}
- (NSDictionary *)diagnostics {
    // These counters describe actual named-file work on the owner thread, including stale deliveries.
    return @{@"chunkStreams":@(_chunkStreams),@"deliveredParts":@(_deliveredParts),@"deliveredBytes":@(_deliveredBytes),
             @"canceledPulls":@(_canceledPulls),@"lateResults":@(_lateResults),@"liveRequests":@(_requests.count),
             @"workerOperations":@(_workerOps)};
}
- (void)close {
    _closed=YES;
    [_requests removeAllObjects];
    _completion=nil;
}
@end
