// SPDX-License-Identifier: Apache-2.0
#import "AssetPacks.h"
#import <CoreFoundation/CoreFoundation.h>
#import <CommonCrypto/CommonDigest.h>
#include <errno.h>
#include <fcntl.h>
#include <unistd.h>

static BOOL matches(id text,NSString *pattern) {
    if (![text isKindOfClass:NSString.class]) return NO;
    NSRange match=[text rangeOfString:pattern options:NSRegularExpressionSearch];
    return match.location==0 && match.length==[text length];
}

static BOOL amount(id value,NSUInteger low,NSUInteger high) {
    return [value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID() &&
        [value doubleValue]>=low && [value doubleValue]<=high && [value doubleValue]==[value unsignedIntegerValue];
}

static BOOL validBase(NSString *base) {
    if (![base isKindOfClass:NSString.class] || base.length>2048 || ![base hasPrefix:@"https://"]) return NO;
    NSArray *parts=[[base substringFromIndex:8] componentsSeparatedByString:@"/"];
    NSString *name=parts.firstObject;
    NSArray *labels=[name componentsSeparatedByString:@"."];
    if (name.length>253 || labels.count<2 || !matches(labels.lastObject,@"[a-zA-Z]{2,63}")) return NO;
    for (NSString *label in labels)
        if (!matches(label,@"[a-zA-Z0-9-]{1,63}") || [label hasPrefix:@"-"] || [label hasSuffix:@"-"]) return NO;
    for (NSUInteger i=1;i<parts.count;i++)
        if (!matches(parts[i],@"[a-zA-Z0-9._~-]+") || [parts[i] isEqual:@"."] || [parts[i] isEqual:@".."]) return NO;
    return YES;
}

// Use only resource IDs already present in the packaged asset table. An ALAC
// file has a different physical length and digest from the game's WAV view.
static BOOL validProfile(NSDictionary *plan,NSDictionary *assets) {
    if (![plan isKindOfClass:NSDictionary.class] || plan.count!=4 || !amount(plan[@"schemaVersion"],1,1) ||
        !validBase(plan[@"baseURL"]) || !amount(plan[@"budgetBytes"],1<<20,1<<30) ||
        ![assets isKindOfClass:NSDictionary.class]) return NO;
    NSDictionary *items=plan[@"resources"];
    if (![items isKindOfClass:NSDictionary.class] || !items.count || items.count>4096) return NO;
    NSMutableSet *groups=[NSMutableSet set], *referenced=[NSMutableSet set];
    for (NSString *name in items) {
        NSDictionary *entry=items[name];
        if (!matches(name,@"asset-[a-f0-9]{64}\\.data") || ![entry isKindOfClass:NSDictionary.class] || entry.count!=3 ||
            !matches(entry[@"pack"],@"[a-z][a-z0-9-]{0,39}") || !matches(entry[@"sha256"],@"[a-f0-9]{64}") ||
            !amount(entry[@"bytes"],1,[plan[@"budgetBytes"] unsignedIntegerValue])) return NO;
        [groups addObject:entry[@"pack"]];
        if (groups.count>64) return NO;
    }
    NSUInteger selected=0;
    for (NSString *logical in assets) {
        id entry=assets[logical];
        if (![entry isKindOfClass:NSDictionary.class] || ![entry[@"resource"] isKindOfClass:NSString.class]) return NO;
        NSString *name=entry[@"resource"];
        NSDictionary *item=items[name];
        if (!item) continue;
        // A manifest may only replace data assets. Project entry points and
        // other executable or configuration files always stay in the bundle.
        if (++selected>4096 || ![logical isKindOfClass:NSString.class] || logical.length>1024 ||
            !matches(logical,@"(?:[A-Za-z0-9_][A-Za-z0-9._-]*/)*[A-Za-z0-9_][A-Za-z0-9._-]*[.](?i:png|jpe?g|wav|glb)")) return NO;
        BOOL packed=entry[@"codec"]!=nil;
        if (packed && ![logical.pathExtension.lowercaseString isEqual:@"wav"]) return NO;
        if (!packed && (entry[@"storedBytes"] || entry[@"storedSha256"])) return NO;
        if (packed && (![entry[@"codec"] isEqual:@"alac-caf-v1"] || !amount(entry[@"bytes"],46,16<<20) ||
            !amount(entry[@"storedBytes"],52,[entry[@"bytes"] unsignedIntegerValue]-1) ||
            ![name isEqual:[NSString stringWithFormat:@"asset-%@.data",entry[@"storedSha256"]]])) return NO;
        id length=entry[packed ? @"storedBytes" : @"bytes"];
        if (!amount(length,1,1<<30) || ![length isEqual:item[@"bytes"]] ||
            ![entry[packed ? @"storedSha256" : @"sha256"] isEqual:item[@"sha256"]]) return NO;
        [referenced addObject:name];
    }
    return referenced.count==items.count;
}

static NSString *digest(CC_SHA256_CTX state) {
    unsigned char hash[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256_Final(hash,&state);
    NSMutableString *value=[NSMutableString stringWithCapacity:64];
    for (NSUInteger i=0;i<sizeof(hash);i++) [value appendFormat:@"%02x",hash[i]];
    return value;
}

static BOOL hashFile(NSURL *url,NSUInteger expected,CC_SHA256_CTX *hash,NSUInteger *received,BOOL (^active)(void)) {
    CC_SHA256_Init(hash);
    *received=0;
    int file=open(url.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW|O_NONBLOCK);
    if (file<0) return errno==ENOENT;
    unsigned char buffer[65536];
    BOOL valid=NO;
    while (active()) {
        ssize_t count=read(file,buffer,sizeof(buffer));
        if (count<0 && errno==EINTR) continue;
        if (!count) { valid=YES;break; }
        if (count<0 || (NSUInteger)count>expected - *received) break;
        CC_SHA256_Update(hash,buffer,(CC_LONG)count);
        *received+=(NSUInteger)count;
    }
    close(file);
    return valid;
}

// A shared file queue protects pins during scene handover. It never executes
// JS, ordinary package reads or synchronous HTTP requests.
static NSCountedSet *pins;
static NSMutableSet *writers;
static dispatch_queue_t packQueue(void) {
    static dispatch_queue_t queue;
    static dispatch_once_t once;
    dispatch_once(&once,^{
        queue=dispatch_queue_create("org.egret.runtime.ios.assetpacks",DISPATCH_QUEUE_SERIAL);
        pins=[NSCountedSet new];
        writers=[NSMutableSet new];
    });
    return queue;
}

@interface EgretAssetLease ()
@property(nonatomic,copy) dispatch_block_t releaseFile;
@property(atomic) BOOL canceled;
@end
@implementation EgretAssetLease
- (void)cancel {
    self.canceled=YES;
    dispatch_block_t release=_releaseFile;
    _releaseFile=nil;
    if (release) release();
}
- (void)dealloc { [self cancel]; }
@end

@interface EgretPackRead : NSObject
@property(nonatomic,copy) NSString *resource;
@property(nonatomic,copy) void (^completion)(NSURL *);
@property(nonatomic,weak) EgretAssetLease *lease;
@property(nonatomic,copy) NSString *pin;
@end
@implementation EgretPackRead
@end

@interface EgretAssetPacks ()
@property(atomic) BOOL stopped;
@end

@implementation EgretAssetPacks {
    NSString *_base;
    NSDictionary *_items;
    NSURL *_root;
    NSURLSession *_session;
    NSUInteger _budget, _pendingProbes;
    NSMutableArray<EgretPackRead *> *_pending;
    NSMutableArray<NSString *> *_recent;
    BOOL _closed, _accepted;
    NSURLSessionDataTask *_task;
    NSString *_resource;
    NSURL *_file, *_part;
    int _fd;
    NSUInteger _received, _expected;
    CC_SHA256_CTX _hash;
}

- (instancetype)initWithProfile:(NSData *)profile assets:(NSDictionary *)assets cache:(NSURL *)directory
                  configuration:(NSURLSessionConfiguration *)configuration {
    if (!(self=[super init])) return nil;
    if (!directory.isFileURL || !profile.length || profile.length>(1<<20) || !configuration) return nil;
    NSDictionary *plan=[NSJSONSerialization JSONObjectWithData:profile options:0 error:NULL];
    if (!validProfile(plan,assets)) return nil;
    _base=plan[@"baseURL"];
    _budget=[plan[@"budgetBytes"] unsignedIntegerValue];
    _items=plan[@"resources"];
    // Foundation enumerates /private/var even when the sandbox API returned
    // /var. Resolve the parent once so leases and eviction use one physical
    // directory identity while the cache entry itself must not be a symlink.
    _root=[directory.URLByDeletingLastPathComponent.URLByResolvingSymlinksInPath
        URLByAppendingPathComponent:directory.lastPathComponent isDirectory:YES];
    _fd=-1;
    _recent=[NSMutableArray new];
    _pending=[NSMutableArray new];
    NSURLSessionConfiguration *config=[configuration copy];
    config.URLCache=nil;
    config.HTTPCookieStorage=nil;
    config.URLCredentialStorage=nil;
    config.HTTPShouldSetCookies=NO;
    config.requestCachePolicy=NSURLRequestReloadIgnoringLocalCacheData;
    config.timeoutIntervalForRequest=30;
    config.timeoutIntervalForResource=1800;
    NSOperationQueue *network=[NSOperationQueue new];
    network.maxConcurrentOperationCount=1;
    network.underlyingQueue=packQueue();
    _session=[NSURLSession sessionWithConfiguration:config delegate:self delegateQueue:network];
    return self;
}

- (BOOL)containsResource:(NSString *)resource {
    return [resource isKindOfClass:NSString.class] && _items[resource]!=nil;
}

- (void)deliver:(EgretPackRead *)read result:(NSURL *)result {
    if (result) {
        [_recent removeObject:result.path];
        [_recent addObject:result.path];
        if (_recent.count>4096) [_recent removeObjectAtIndex:0];
        read.pin=result.path;
        [pins addObject:read.pin];
    }
    void (^completion)(NSURL *)=read.completion;
    read.completion=nil;
    dispatch_async(dispatch_get_main_queue(),^{ if (!self.stopped && read.lease && !read.lease.canceled) completion(result); });
}

- (NSURL *)cacheCandidate:(NSString *)resource {
    NSDictionary *entry=_items[resource];
    NSURL *url=[_root URLByAppendingPathComponent:[entry[@"sha256"] stringByAppendingString:@".data"]];
    NSNumber *link=nil;
    if (![_root getResourceValue:&link forKey:NSURLIsSymbolicLinkKey error:NULL] || link.boolValue) return nil;
    NSDictionary *info=[url resourceValuesForKeys:@[NSURLFileSizeKey,NSURLIsRegularFileKey,NSURLIsSymbolicLinkKey] error:NULL];
    if (![info[NSURLIsRegularFileKey] boolValue] || [info[NSURLIsSymbolicLinkKey] boolValue] ||
        ![info[NSURLFileSizeKey] isEqual:entry[@"bytes"]]) return nil;
    return url;
}

- (void)probeCache:(NSString *)resource hit:(dispatch_block_t)hit {
    // The owner counts outstanding hints, including callbacks canceled in
    // JavaScript before this worker runs. Never exceed Wing's waiting bound.
    if (self.stopped || ![self containsResource:resource] || !hit || _pendingProbes>=512) return;
    _pendingProbes++;
    dispatch_async(packQueue(),^{
        BOOL found=!self.stopped && [self cacheCandidate:resource]!=nil;
        dispatch_async(dispatch_get_main_queue(),^{
            self->_pendingProbes--;
            if (!self.stopped && found) hit();
        });
    });
}

- (EgretAssetLease *)acquire:(NSString *)resource cacheOnly:(BOOL)cacheOnly completion:(void (^)(NSURL *))completion {
    if (self.stopped || ![self containsResource:resource] || !completion) return nil;
    EgretAssetLease *lease=[EgretAssetLease new];
    EgretPackRead *read=[EgretPackRead new];
    read.resource=resource;
    read.completion=completion;
    read.lease=lease;
    lease.releaseFile=^{
        dispatch_async(packQueue(),^{
            if (read.pin) [pins removeObject:read.pin];
            [self->_pending removeObject:read];
            if ([self->_resource isEqual:read.resource] && ![self hasReader]) [self finish:NO];
        });
    };
    dispatch_async(packQueue(),^{
        if (self->_closed || !read.lease || read.lease.canceled) return;
        // Validate and pin on the file queue without touching any writer's
        // running digest. An admitted cache-only read never joins a transfer,
        // even if another alias invalidated the file after the size probe.
        if (cacheOnly || (self->_task && ![self->_resource isEqual:read.resource])) {
            NSURL *file=[self cacheCandidate:read.resource];
            NSDictionary *entry=self->_items[read.resource];
            NSUInteger expected=[entry[@"bytes"] unsignedIntegerValue],received=0;
            CC_SHA256_CTX hash;
            if (file) {
                BOOL valid=hashFile(file,expected,&hash,&received,^BOOL{
                    return !self.stopped && read.lease && !read.lease.canceled;
                }) && received==expected && [entry[@"sha256"] isEqual:digest(hash)];
                if (self.stopped || !read.lease || read.lease.canceled) return;
                // An invalid candidate must not strand the reserved permit
                // behind the slow download. A later pull can fetch it again.
                if (!valid && ![pins containsObject:file.path]) unlink(file.fileSystemRepresentation);
                [self deliver:read result:valid ? file : nil];
                return;
            }
            if (cacheOnly) { [self deliver:read result:nil];return; }
        }
        [self->_pending addObject:read];
        [self pump];
    });
    return lease;
}

- (BOOL)hasReader {
    for (EgretPackRead *read in _pending) if (!self.stopped && [read.resource isEqual:_resource] && read.lease && !read.lease.canceled) return YES;
    return NO;
}

- (void)finish:(BOOL)success {
    [_task cancel];
    _task=nil;
    if (_fd>=0) close(_fd);
    _fd=-1;
    if (_resource) [writers removeObject:_root.path];
    NSURL *result=success ? _file : nil;
    for (EgretPackRead *read in [_pending copy]) {
        if (![read.resource isEqual:_resource]) continue;
        [_pending removeObject:read];
        [self deliver:read result:result];
    }
    _resource=nil;
    if (_pending.count) dispatch_async(packQueue(),^{ [self pump]; });
}

- (void)close {
    self.stopped=YES;
    dispatch_async(packQueue(),^{
        if (self->_closed) return;
        self->_closed=YES;
        [self->_pending removeAllObjects];
        [self finish:NO];
        [self->_session invalidateAndCancel];
        self->_session=nil;
    });
}

// Count physical bytes, including resumable prefixes. Prefer evicting entries
// untouched this session, then the least recently used unpinned entries.
- (BOOL)reserve {
    NSFileManager *manager=NSFileManager.defaultManager;
    NSArray *keys=@[NSURLFileSizeKey,NSURLIsRegularFileKey,NSURLIsSymbolicLinkKey];
    NSArray *contents=[manager contentsOfDirectoryAtPath:_root.path error:NULL];
    if (!contents) return NO;
    NSMutableDictionary<NSString *,NSNumber *> *candidates=[NSMutableDictionary dictionary];
    NSUInteger used=_expected;
    for (NSString *name in contents) {
        if (!matches(name,@"[0-9a-f]{64}\\.(data|part)")) continue;
        NSURL *url=[_root URLByAppendingPathComponent:name];
        NSDictionary *info=[url resourceValuesForKeys:keys error:NULL];
        if (!info || [info[NSURLIsSymbolicLinkKey] boolValue] || ![info[NSURLIsRegularFileKey] boolValue]) return NO;
        if ([url.path isEqual:_file.path] || [url.path isEqual:_part.path]) continue;
        NSNumber *size=info[NSURLFileSizeKey];
        if (![size isKindOfClass:NSNumber.class] || size.unsignedLongLongValue>NSUIntegerMax-used) return NO;
        used+=size.unsignedIntegerValue;
        if (![pins containsObject:url.path]) candidates[url.path]=size;
    }
    if (used<=_budget) return YES;
    NSMutableOrderedSet *order=[NSMutableOrderedSet orderedSetWithArray:candidates.allKeys];
    [order removeObjectsInArray:_recent];
    [order addObjectsFromArray:_recent];
    for (NSString *path in order) {
        NSNumber *size=candidates[path];
        if (!size || ![manager removeItemAtPath:path error:NULL]) continue;
        used-=size.unsignedIntegerValue;
        if (used<=_budget) return YES;
    }
    return NO;
}

- (BOOL)hashPrefix:(NSURL *)url {
    return hashFile(url,_expected,&_hash,&_received,^BOOL{ return [self hasReader]; });
}

- (void)commit {
    if (_fd>=0) {
        int result=close(_fd);
        _fd=-1;
        if (result!=0) { [self finish:NO];return; }
    }
    if (![_items[_resource][@"sha256"] isEqual:digest(_hash)]) {
        unlink(_part.fileSystemRepresentation);
        [self finish:NO];
        return;
    }
    [self finish:rename(_part.fileSystemRepresentation,_file.fileSystemRepresentation)==0];
}

- (void)pump {
    if (_closed || _resource || !_pending.count) return;
    if ([writers containsObject:_root.path]) {
        // A disconnected scene can still be draining its last delegate callback.
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,50*NSEC_PER_MSEC),packQueue(),^{ [self pump]; });
        return;
    }
    [writers addObject:_root.path];
    _resource=_pending.firstObject.resource;
    NSDictionary *entry=_items[_resource];
    NSString *hash=entry[@"sha256"];
    _expected=[entry[@"bytes"] unsignedIntegerValue];
    _accepted=NO;
    _file=[_root URLByAppendingPathComponent:[hash stringByAppendingString:@".data"]];
    _part=[_root URLByAppendingPathComponent:[hash stringByAppendingString:@".part"]];
    NSFileManager *manager=NSFileManager.defaultManager;
    NSNumber *link=nil;
    if (![manager createDirectoryAtURL:_root withIntermediateDirectories:YES attributes:nil error:NULL] ||
        ![_root getResourceValue:&link forKey:NSURLIsSymbolicLinkKey error:NULL] || link.boolValue ||
        ![self reserve]) { [self finish:NO];return; }
    if ([self hashPrefix:_file] && _received==_expected && [hash isEqual:digest(_hash)]) {
        unlink(_part.fileSystemRepresentation);
        [self finish:YES];
        return;
    }
    if (![self hasReader] || [pins containsObject:_file.path]) { [self finish:NO];return; }
    if (unlink(_file.fileSystemRepresentation)!=0 && errno!=ENOENT) { [self finish:NO];return; }
    if (![self hashPrefix:_part]) {
        if (![self hasReader]) { [self finish:NO];return; }
        unlink(_part.fileSystemRepresentation);
        _received=0;
        CC_SHA256_Init(&_hash);
    }
    if (_received==_expected) { [self commit];return; }
    NSURL *url=[NSURL URLWithString:[NSString stringWithFormat:@"%@/%@",_base,_resource]];
    NSMutableURLRequest *request=[NSMutableURLRequest requestWithURL:url];
    [request setValue:@"identity" forHTTPHeaderField:@"Accept-Encoding"];
    if (_received)
        [request setValue:[NSString stringWithFormat:@"bytes=%lu-",(unsigned long)_received] forHTTPHeaderField:@"Range"];
    _task=[_session dataTaskWithRequest:request];
    [_task resume];
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
    willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request
    completionHandler:(void (^)(NSURLRequest *))completion {
    completion(nil);
    if (task==_task) [self finish:NO];
}

- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task
    didReceiveResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))completion {
    NSHTTPURLResponse *http=[response isKindOfClass:NSHTTPURLResponse.class] ? (NSHTTPURLResponse *)response : nil;
    if (task!=_task || _accepted) {
        completion(NSURLSessionResponseCancel);
        if (task==_task) [self finish:NO];
        return;
    }
    NSString *coding=[http valueForHTTPHeaderField:@"Content-Encoding"];
    BOOL valid=http && !_accepted && [http.URL isEqual:task.originalRequest.URL] &&
        (!coding || [coding.lowercaseString isEqual:@"identity"]);
    if (http.statusCode==206) {
        NSString *range=[NSString stringWithFormat:@"bytes %lu-%lu/%lu",(unsigned long)_received,
                         (unsigned long)_expected-1,(unsigned long)_expected];
        valid=valid && _received && [[http valueForHTTPHeaderField:@"Content-Range"] isEqual:range];
    } else if (http.statusCode==200 && ![http valueForHTTPHeaderField:@"Content-Range"]) {
        // A server without Range support sent the complete representation.
        _received=0;
        CC_SHA256_Init(&_hash);
    } else valid=NO;
    if (valid && (http.expectedContentLength<0 || http.expectedContentLength==(long long)(_expected-_received))) {
        _fd=open(_part.fileSystemRepresentation,O_WRONLY|O_CREAT|O_NOFOLLOW|(_received ? O_APPEND : O_TRUNC),0600);
        _accepted=_fd>=0 && lseek(_fd,0,SEEK_END)==(off_t)_received;
    }
    completion(_accepted ? NSURLSessionResponseAllow : NSURLSessionResponseCancel);
    if (!_accepted) [self finish:NO];
}

- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
    if (task!=_task) return;
    if (!_accepted || data.length>_expected-_received) { [self finish:NO];return; }
    const unsigned char *source=data.bytes;
    NSUInteger written=0;
    while (written<data.length) {
        ssize_t n=write(_fd,source+written,data.length-written);
        if (n<0 && errno==EINTR) continue;
        if (n<=0) { [self finish:NO];return; }
        written+=(NSUInteger)n;
    }
    CC_SHA256_Update(&_hash,data.bytes,(CC_LONG)data.length);
    _received+=data.length;
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    if (task!=_task) return;
    if (!error && _accepted && _received==_expected) [self commit];
    else [self finish:NO];
}
@end
