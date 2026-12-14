// SPDX-License-Identifier: Apache-2.0
#import "AssetReads.h"
#import "PackedAudio.h"
#if EGRET_ASSET_PACKS
#import "AssetPacks.h"
#endif
#include <errno.h>
#include <unistd.h>

static const NSUInteger WholeMaximum = 256*1024, ChunkMaximum = 64*1024, PendingMaximum = 8;

@interface AssetRequest : NSObject
@property(nonatomic,strong) NSURL *url;
#if EGRET_ASSET_PACKS
@property(nonatomic,strong) EgretAssetLease *lease;
#endif
@property(nonatomic,copy) NSString *storedSha256;
@property(nonatomic) NSUInteger logicalBytes, storedBytes;
// Only the serial worker touches this once the request has started.
@property(nonatomic) BOOL verified;
@property(nonatomic,copy) NSString *format;
@property(nonatomic,copy) NSString *result;
@property(nonatomic,strong) NSMutableData *binary;
@property(nonatomic) unsigned long long bytes, offset;
@property(nonatomic) BOOL running;
@end
@implementation AssetRequest
@end

@implementation AssetReads {
    NSBundle *_bundle;
#if EGRET_ASSET_PACKS
    EgretAssetPacks *_packs;
#endif
    NSDictionary *_manifest;
    NSMutableDictionary<NSNumber *,AssetRequest *> *_requests;
    dispatch_queue_t _worker;
    void (^_completion)(int,NSString *);
    BOOL _closed;
    NSUInteger _workerOps;
    BOOL _diagnose;
    NSUInteger _chunkStreams, _deliveredParts, _deliveredBytes, _canceledPulls, _lateResults;
    NSUInteger _binaryTransfers, _base64Transfers, _audioParts, _audioFailures;
}
- (instancetype)initWithBundle:(NSBundle *)bundle diagnostics:(BOOL)diagnostics completion:(void (^)(int,NSString *))completion {
#if EGRET_ASSET_PACKS
    NSURL *root=[NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject;
    return [self initWithBundle:bundle diagnostics:diagnostics cache:[root URLByAppendingPathComponent:@"EgretAssetPacks-v1"]
                  configuration:NSURLSessionConfiguration.ephemeralSessionConfiguration completion:completion];
}
- (instancetype)initWithBundle:(NSBundle *)bundle diagnostics:(BOOL)diagnostics cache:(NSURL *)cache
                  configuration:(NSURLSessionConfiguration *)configuration completion:(void (^)(int,NSString *))completion {
#endif
    if ((self=[super init])) {
        _bundle=bundle;
        _diagnose=diagnostics;
        NSURL *manifest=[bundle URLForResource:@"assets" withExtension:@"json"];
        NSData *bytes=manifest ? [NSData dataWithContentsOfURL:manifest] : nil;
        id parsed=bytes ? [NSJSONSerialization JSONObjectWithData:bytes options:0 error:NULL] : nil;
        _manifest=[parsed isKindOfClass:NSDictionary.class] ? parsed : @{};
#if EGRET_ASSET_PACKS
        NSURL *profile=[bundle URLForResource:@"asset-packs" withExtension:@"json"];
        NSData *plan=profile ? [NSData dataWithContentsOfURL:profile] : nil;
        _packs=[[EgretAssetPacks alloc] initWithProfile:plan assets:_manifest cache:cache configuration:configuration];
#endif
        _worker=dispatch_queue_create("org.egret.runtime.ios.assets",DISPATCH_QUEUE_SERIAL);
        _requests=[NSMutableDictionary new];
        _completion=[completion copy];
    }
    return self;
}

- (void)deliver:(int)identifier request:(AssetRequest *)request status:(NSString *)status value:(NSString *)value
         binary:(NSMutableData *)binary count:(NSUInteger)count {
    // The dictionary is owner-thread state. A late worker cannot resurrect an aborted request.
    _workerOps--;
#if EGRET_ASSET_PACKS
    if (_closed || _requests[@(identifier)]!=request || status.length || ![request.format isEqual:@"chunks"])
        [request.lease cancel];
#endif
    if (_closed || _requests[@(identifier)]!=request) {
        if (_diagnose && [request.format isEqual:@"chunks"]) _lateResults++;
        return;
    }
    if (_diagnose && request.storedSha256) {
        if (!status.length) _audioParts++;
        else if (![status isEqual:@"eof"]) _audioFailures++;
    }
    request.running=NO;
    request.result=value;
    request.binary=binary;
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
    if (request.running || request.result || request.binary || _closed || _workerOps>=PendingMaximum) return NO;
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
        NSMutableData *bytes=nil;
        if (!chunks && size>WholeMaximum) status=@"RangeError";
        else if (!url) status=@"NotFoundError";
        else if (chunks && offset==size) status=@"eof";
        else {
            const NSUInteger wanted=(NSUInteger)MIN(size-offset,chunks ? ChunkMaximum : WholeMaximum);
            NSError *error=nil;
            // File bytes land in the final caller-owned allocation, never in a recycled frame slot.
            if (!request.storedSha256) bytes=[NSMutableData dataWithLength:wanted];
            NSUInteger filled=0;
            if (wanted && request.storedSha256) {
                if (!request.verified)
                    request.verified=EgretCheckPackedAudio(url,request.storedBytes,request.storedSha256);
                bytes=request.verified ? EgretReadPackedAudio(url,request.logicalBytes,(NSUInteger)offset,wanted) : nil;
                filled=bytes.length;
            } else if (wanted) {
                NSFileHandle *file=[NSFileHandle fileHandleForReadingFromURL:url error:&error];
                while (file && bytes && filled<wanted) {
                    ssize_t n=pread(file.fileDescriptor,(uint8_t *)bytes.mutableBytes+filled,wanted-filled,(off_t)(offset+filled));
                    if (n<0 && errno==EINTR) continue;
                    if (n<=0) break;
                    filled+=(NSUInteger)n;
                }
                if (file && ![file closeAndReturnError:&error]) bytes=nil;
            }
            if (!bytes || filled!=wanted) status=@"NotReadableError";
            else if (text) {
                value=[[NSString alloc] initWithData:bytes encoding:NSUTF8StringEncoding];
                if (!value) status=@"TypeError";
            }
        }
        dispatch_async(dispatch_get_main_queue(),^{
            [owner deliver:identifier request:request status:status value:value
                    binary:(text || status) ? nil : bytes count:status ? 0 : bytes.length];
        });
    });
    return YES;
}

#if EGRET_ASSET_PACKS
- (void)dealloc {
    [_packs close];
}

- (BOOL)isRemoteAsset:(NSString *)path {
    if (_closed || ![path isKindOfClass:NSString.class] || path.length>1024) return NO;
    NSDictionary *entry=_manifest[path];
    return [entry isKindOfClass:NSDictionary.class] && [_packs containsResource:entry[@"resource"]];
}

- (void)probeCache:(NSString *)path hit:(dispatch_block_t)hit {
    if ([self isRemoteAsset:path]) [_packs probeCache:_manifest[path][@"resource"] hit:hit];
}

- (EgretAssetLease *)acquireAudio:(NSString *)path completion:(void (^)(NSURL *))completion {
    if (![self isRemoteAsset:path] || [_manifest[path][@"bytes"] unsignedIntegerValue]>16*1024*1024) return nil;
    return [_packs acquire:_manifest[path][@"resource"] cacheOnly:NO completion:completion];
}

// Only a live owner may publish the verified URL. Keeping the lease on the
// request pins a whole chunk stream, including a worker racing cancellation.
- (BOOL)resolve:(int)identifier request:(AssetRequest *)request resource:(NSString *)resource cacheOnly:(BOOL)cacheOnly {
    __weak AssetReads *owner=self;
    __weak AssetRequest *expected=request;
    request.running=YES;
    request.lease=[_packs acquire:resource cacheOnly:cacheOnly completion:^(NSURL *url){
        AssetReads *host=owner;
        AssetRequest *current=expected;
        if (!host || host->_closed || !current || host->_requests[@(identifier)]!=current) return;
        current.url=url;
        current.running=NO;
        current.verified=url!=nil;
        if (url && [host begin:identifier request:current]) return;
        [current.lease cancel];
        [host->_requests removeObjectForKey:@(identifier)];
        if (host->_completion) host->_completion(identifier,@"NotReadableError");
    }];
    return request.lease!=nil;
}
#endif

- (NSURL *)URLForAsset:(NSString *)path bytes:(NSUInteger *)bytes {
    if (_closed || ![path isKindOfClass:NSString.class] || path.length>1024) return nil;
    id entry=_manifest[path];
    if ([entry isKindOfClass:NSDictionary.class]) {
        NSString *resource=entry[@"resource"];
        NSNumber *size=entry[@"bytes"], *stored=size;
        if (entry[@"codec"]) {
            stored=entry[@"storedBytes"];
            NSString *sha=entry[@"storedSha256"];
            if (![entry[@"codec"] isEqual:@"alac-caf-v1"] ||
                ![size isKindOfClass:NSNumber.class] || size.doubleValue<46 || size.doubleValue>16*1024*1024 ||
                size.doubleValue!=size.unsignedIntegerValue || ![stored isKindOfClass:NSNumber.class] ||
                stored.doubleValue<52 || stored.doubleValue>=size.doubleValue || stored.doubleValue!=stored.unsignedIntegerValue ||
                ![sha isKindOfClass:NSString.class] || sha.length!=64 ||
                ![resource isEqual:[NSString stringWithFormat:@"asset-%@.data",sha]]) return nil;
        }
        NSString *safe=@"^asset-[a-f0-9]{64}\\.data$";
        if ([resource isKindOfClass:NSString.class] && [resource rangeOfString:safe options:NSRegularExpressionSearch].location!=NSNotFound
            && [size isKindOfClass:NSNumber.class] && size.doubleValue>=0 && size.doubleValue<=9007199254740991.0) {
            NSURL *url=[_bundle URLForResource:resource.stringByDeletingPathExtension withExtension:@"data"];
            id actual=nil;
            if ([url getResourceValue:&actual forKey:NSURLFileSizeKey error:NULL] && [actual isKindOfClass:NSNumber.class] &&
                [actual unsignedLongLongValue]==stored.unsignedLongLongValue) {
                if (bytes) *bytes=size.unsignedIntegerValue;
                return url;
            }
        }
    }
    return nil;
}
static BOOL validRange(int offset,int length) {
    return offset>=0 && length>=1 && length<=64*1024*1024 && (int64_t)offset+length<=INT32_MAX;
}
- (BOOL)start:(int)identifier path:(NSString *)path format:(NSString *)format {
    return [self start:identifier path:path format:format offset:0 length:-1 cacheOnly:NO];
}
- (BOOL)startRange:(int)identifier path:(NSString *)path offset:(int)offset length:(int)length {
    if (!validRange(offset,length)) return NO;
    return [self start:identifier path:path format:@"chunks" offset:offset length:length cacheOnly:NO];
}
#if EGRET_ASSET_PACKS
- (BOOL)startCached:(int)identifier path:(NSString *)path format:(NSString *)format offset:(int)offset length:(int)length {
    if (![self isRemoteAsset:path]) return NO;
    if (length==-1 ? offset!=0 : (![format isEqual:@"chunks"] || !validRange(offset,length))) return NO;
    return [self start:identifier path:path format:format offset:offset length:length cacheOnly:YES];
}
#endif
- (BOOL)start:(int)identifier path:(NSString *)path format:(NSString *)format offset:(int)offset
        length:(int)length cacheOnly:(BOOL)cacheOnly {
    if (_closed || identifier<1 || _requests[@(identifier)] || _requests.count>=PendingMaximum ||
        ![path isKindOfClass:NSString.class] || path.length>1024 ||
        ![@[@"text",@"bytes",@"chunks"] containsObject:format]) return NO;
    AssetRequest *request=[AssetRequest new];
    NSUInteger size=0;
    BOOL remote=NO;
#if EGRET_ASSET_PACKS
    remote=[self isRemoteAsset:path];
    if (remote) size=[_manifest[path][@"bytes"] unsignedIntegerValue];
#endif
    if (!remote) request.url=[self URLForAsset:path bytes:&size];
    if ((remote || request.url) && _manifest[path][@"codec"]) {
        request.logicalBytes=size;
        request.storedBytes=[_manifest[path][@"storedBytes"] unsignedIntegerValue];
        request.storedSha256=_manifest[path][@"storedSha256"];
    }
    if(length>=0 && (remote || request.url) && (NSUInteger)offset+(NSUInteger)length>size)return NO;
    // The worker already seeks to the exact offset; cap this owner at the
    // admitted end of the range instead of publishing a full-file prefix.
    request.offset=offset;
    request.bytes=length<0?size:(NSUInteger)offset+(NSUInteger)length;
    request.format=format;
    _requests[@(identifier)]=request;
    BOOL started;
#if EGRET_ASSET_PACKS
    if (remote && ([format isEqual:@"chunks"] || size<=WholeMaximum))
        started=[self resolve:identifier request:request resource:_manifest[path][@"resource"] cacheOnly:cacheOnly];
    else
#endif
        started=[self begin:identifier request:request];
    if (started) {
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
- (NSMutableData *)consumeBytes:(int)identifier {
    AssetRequest *request=_requests[@(identifier)];
    NSMutableData *result=request.binary;
    if (!result) return nil;
    request.binary=nil;
    if (![request.format isEqual:@"chunks"]) [_requests removeObjectForKey:@(identifier)];
    return result;
}
- (NSMutableData *)takeBytes:(int)identifier {
    NSMutableData *result=[self consumeBytes:identifier];
    if (result && _diagnose) _binaryTransfers++;
    return result;
}
- (NSString *)take:(int)identifier {
    AssetRequest *request=_requests[@(identifier)];
    if (request.binary) {
        // Older packaged scenes still request binary results through the text channel.
        if (_diagnose) _base64Transfers++;
        return [[self consumeBytes:identifier] base64EncodedStringWithOptions:0];
    }
    if (!request.result) return nil;
    [_requests removeObjectForKey:@(identifier)];
    return request.result;
}
- (void)cancel:(int)identifier {
    AssetRequest *request=_requests[@(identifier)];
    if (_diagnose && request.running && [request.format isEqual:@"chunks"]) _canceledPulls++;
#if EGRET_ASSET_PACKS
    // Do not release a pin out from under a dispatched pread or decoder.
    if (!request.running || !request.url) [request.lease cancel];
#endif
    [_requests removeObjectForKey:@(identifier)];
}
- (NSDictionary *)diagnostics {
    // These counters describe actual named-file work on the owner thread, including stale deliveries.
    return @{@"chunkStreams":@(_chunkStreams),@"deliveredParts":@(_deliveredParts),@"deliveredBytes":@(_deliveredBytes),
             @"canceledPulls":@(_canceledPulls),@"lateResults":@(_lateResults),@"liveRequests":@(_requests.count),
             @"workerOperations":@(_workerOps),@"binaryTransfers":@(_binaryTransfers),
             @"base64Transfers":@(_base64Transfers),@"packedAudioParts":@(_audioParts),@"packedAudioFailures":@(_audioFailures)};
}
- (void)close {
    _closed=YES;
#if EGRET_ASSET_PACKS
    for (AssetRequest *request in _requests.allValues)
        if (!request.running || !request.url) [request.lease cancel];
    [_packs close];
    _packs=nil;
#endif
    [_requests removeAllObjects];
    _completion=nil;
}
@end
