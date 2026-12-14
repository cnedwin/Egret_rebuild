// SPDX-License-Identifier: Apache-2.0
// A controlled NSURLProtocol drives the production delegate, cache, chunk
// reader and audio URL resolver. No listener, credentials or device required.
#import "app/AssetPacks.h"
#import "app/AssetReads.h"
#import <AVFoundation/AVFoundation.h>
#import <CommonCrypto/CommonDigest.h>

#define CHECK(...) do { if (!(__VA_ARGS__)) { fprintf(stderr,"asset pack check failed at line %d\n",__LINE__); @throw [NSException exceptionWithName:@"AssetTest" reason:@"Failed control" userInfo:nil]; } } while (0)

static NSString *sha(NSData *data) {
    unsigned char value[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes,(CC_LONG)data.length,value);
    NSMutableString *text=[NSMutableString new];
    for (NSUInteger i=0;i<sizeof(value);i++) [text appendFormat:@"%02x",value[i]];
    return text;
}

#define waitFor(...) waitForLine(__LINE__,__VA_ARGS__)
static void waitForLine(int line,BOOL (^ready)(void)) {
    NSDate *deadline=[NSDate dateWithTimeIntervalSinceNow:5];
    while (!ready()) {
        if (deadline.timeIntervalSinceNow<=0) { fprintf(stderr,"Timed out at line %d\n",line);CHECK(NO); }
        [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.002]];
    }
}

static NSDictionary *blobs;
static NSUInteger calls;
static NSString *mode,*lastRange;
@interface PackOrigin : NSURLProtocol
@end
@implementation PackOrigin
+ (BOOL)canInitWithRequest:(NSURLRequest *)request { return YES; }
+ (NSURLRequest *)canonicalRequestForRequest:(NSURLRequest *)request { return request; }
- (void)stopLoading {}
- (void)startLoading {
    NSString *range=[self.request valueForHTTPHeaderField:@"Range"];
    NSString *behavior;
    @synchronized(PackOrigin.class) {
        calls++;
        lastRange=range;
        behavior=mode;
    }
    NSURL *url=self.request.URL;
    NSData *body=blobs[url.lastPathComponent];
    CHECK(body && [url.absoluteString isEqual:[@"https://cdn.example.org/game/" stringByAppendingString:url.lastPathComponent]]);
    CHECK([self.request.HTTPMethod isEqual:@"GET"]);
    CHECK([[self.request valueForHTTPHeaderField:@"Accept-Encoding"] isEqual:@"identity"]);
    CHECK(![self.request valueForHTTPHeaderField:@"Cookie"] && ![self.request valueForHTTPHeaderField:@"Authorization"]);
    if ([behavior isEqual:@"hold"]) return;
    if ([behavior isEqual:@"offline"]) {
        [self.client URLProtocol:self didFailWithError:[NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorNotConnectedToInternet userInfo:nil]];
        return;
    }
    NSUInteger start=range ? (NSUInteger)[[range substringFromIndex:6] integerValue] : 0;
    BOOL resume=start && ![behavior isEqual:@"restart"];
    NSInteger status=resume ? 206 : 200;
    NSMutableDictionary *headers=[NSMutableDictionary new];
    if (resume) {
        headers[@"Content-Range"]=[behavior isEqual:@"wrong-range"] ? @"bytes 0-1/2" :
            [NSString stringWithFormat:@"bytes %lu-%lu/%lu",(unsigned long)start,(unsigned long)body.length-1,(unsigned long)body.length];
        body=[body subdataWithRange:NSMakeRange(start,body.length-start)];
    }
    if ([behavior isEqual:@"redirect"]) { status=302;headers[@"Location"]=@"https://outside.invalid/"; }
    if ([behavior isEqual:@"bad-coding"]) headers[@"Content-Encoding"]=@"unknown";
    if ([behavior isEqual:@"corrupt"]) body=[NSMutableData dataWithLength:body.length];
    headers[@"Content-Length"]=@(body.length).stringValue;
    if ([behavior isEqual:@"cut"]) body=[body subdataWithRange:NSMakeRange(0,8193)];
    if ([behavior isEqual:@"overflow"]) body=[NSMutableData dataWithLength:body.length+1];
    NSHTTPURLResponse *response=[[NSHTTPURLResponse alloc] initWithURL:url statusCode:status HTTPVersion:@"HTTP/1.1" headerFields:headers];
    [self.client URLProtocol:self didReceiveResponse:response cacheStoragePolicy:NSURLCacheStorageNotAllowed];
    [self.client URLProtocol:self didLoadData:body];
    [self.client URLProtocolDidFinishLoading:self];
}
@end

static NSUInteger count(void) { @synchronized(PackOrigin.class) { return calls; } }
static void setMode(NSString *value) { @synchronized(PackOrigin.class) { mode=value; } }

static NSData *json(id value) { return [NSJSONSerialization dataWithJSONObject:value options:0 error:NULL]; }
static NSURL *child(NSURL *url,NSString *name) { return [url URLByAppendingPathComponent:name]; }
static NSString *resource(NSString *key) {
    return [NSString stringWithFormat:@"asset-%@.data",sha([key dataUsingEncoding:NSUTF8StringEncoding])];
}

static NSData *chapter(unsigned seed) {
    NSMutableData *data=[NSMutableData dataWithLength:650001];
    for (NSUInteger i=0;i<data.length;i++) ((uint8_t *)data.mutableBytes)[i]=(uint8_t)(seed+i*37);
    return data;
}
static NSData *cue(void) {
    // 4 samples of little-endian mono, 16-bit PCM at 8000 Hz.
    const uint8_t data[]={'R','I','F','F',44,0,0,0,'W','A','V','E','f','m','t',' ',16,0,0,0,
        1,0,1,0,64,31,0,0,128,62,0,0,2,0,16,0,'d','a','t','a',8,0,0,0,1,0,2,0,3,0,4,0};
    return [NSData dataWithBytes:data length:sizeof(data)];
}

static void run(NSURL *root) {
    NSFileManager *manager=NSFileManager.defaultManager;
    NSURL *bundleURL=child(root,@"fixture.bundle"), *cache=child(root,@"cache");
    CHECK([manager createDirectoryAtURL:bundleURL withIntermediateDirectories:YES attributes:nil error:NULL]);
    NSString *one=resource(@"one"), *two=resource(@"two"), *sound=resource(@"cue");
    NSData *first=chapter(1), *second=chapter(2), *wav=cue();
    // Build a real lossless physical CAF with the same converter as packaging.
    NSMutableData *music=[[wav subdataWithRange:NSMakeRange(0,44)] mutableCopy];
    uint32_t samples=65536,riffLength=samples+36;
    [music replaceBytesInRange:NSMakeRange(4,4) withBytes:&riffLength];
    [music replaceBytesInRange:NSMakeRange(40,4) withBytes:&samples];
    [music increaseLengthBy:samples];
    for (NSUInteger i=0;i<samples/2;i++) ((int16_t *)((uint8_t *)music.mutableBytes+44))[i]=(int16_t)((i%100)*20);
    NSURL *input=child(root,@"music.wav"), *output=child(root,@"music.caf");
    CHECK([music writeToURL:input atomically:YES]);
    NSTask *converter=[NSTask launchedTaskWithExecutableURL:[NSURL fileURLWithPath:@"/usr/bin/afconvert"]
        arguments:@[@"-f",@"caff",@"-d",@"alac",@"--no-filler",input.path,output.path] error:NULL terminationHandler:nil];
    [converter waitUntilExit];
    NSData *packed=[NSData dataWithContentsOfURL:output];
    CHECK(converter && !converter.terminationStatus && packed.length>52 && packed.length<music.length);
    NSString *album=[NSString stringWithFormat:@"asset-%@.data",sha(packed)];
    blobs=@{one:first,two:second,sound:wav,album:packed};
    NSMutableDictionary *resources=[NSMutableDictionary new], *assets=[NSMutableDictionary new];
    NSDictionary *paths=@{one:@"one.glb",two:@"two.glb",sound:@"cue.wav",album:@"music.wav"};
    for (NSString *name in blobs) {
        NSData *blob=blobs[name];
        resources[name]=@{@"pack":@"chapter2",@"bytes":@(blob.length),@"sha256":sha(blob)};
        assets[paths[name]]=@{@"resource":name,@"bytes":@(blob.length),@"sha256":sha(blob)};
    }
    assets[@"music.wav"]=@{@"resource":album,@"bytes":@(music.length),@"sha256":sha(music),
        @"codec":@"alac-caf-v1",@"storedBytes":@(packed.length),@"storedSha256":sha(packed)};
    assets[@"music-copy.wav"]=assets[@"music.wav"];
    NSData *local=[@"hello" dataUsingEncoding:NSUTF8StringEncoding];
    assets[@"local.txt"]=@{@"resource":resource(@"local"),@"bytes":@(local.length),@"sha256":sha(local)};
    CHECK([local writeToURL:child(bundleURL,resource(@"local")) atomically:YES]);
    NSDictionary *plan=@{@"schemaVersion":@1,@"baseURL":@"https://cdn.example.org/game",
                         @"budgetBytes":@(1<<20),@"resources":resources};
    CHECK([json(plan) writeToURL:child(bundleURL,@"asset-packs.json") atomically:YES]);
    CHECK([json(assets) writeToURL:child(bundleURL,@"assets.json") atomically:YES]);
    NSBundle *bundle=[NSBundle bundleWithURL:bundleURL];
    CHECK(bundle);
    NSURLSessionConfiguration *config=NSURLSessionConfiguration.ephemeralSessionConfiguration;
    config.protocolClasses=@[PackOrigin.class];
    for (NSString *url in @[@"http://cdn.example.org",@"https://cdn.example.org:443",@"https://name@cdn.example.org",
        @"https://cdn.example.org/",@"https://cdn.example.org/path?query",@"https://cdn.example.org/path#x",
        @"https://cdn.example.org/%2e",@"https://cdn.example.org/../other",@"https://127.0.0.1",@"https://localhost"]) {
        NSMutableDictionary *copy=[plan mutableCopy];copy[@"baseURL"]=url;
        CHECK(![[EgretAssetPacks alloc] initWithProfile:json(copy) assets:assets cache:cache configuration:config]);
    }
    for (id field in @[@0,@YES,@(1<<19),@(1073741825)]) {
        NSMutableDictionary *copy=[plan mutableCopy];copy[@"budgetBytes"]=field;
        CHECK(![[EgretAssetPacks alloc] initWithProfile:json(copy) assets:assets cache:cache configuration:config]);
    }
    for (NSString *name in @[@"logic.js",@"../one.glb",@"settings.json",@"file/../x.glb"]) {
        NSMutableDictionary *script=[assets mutableCopy];
        script[name]=script[@"one.glb"];
        [script removeObjectForKey:@"one.glb"];
        CHECK(![[EgretAssetPacks alloc] initWithProfile:json(plan) assets:script cache:cache configuration:config]);
    }
    NSMutableDictionary *bad=[assets mutableCopy];
    bad[@"one.glb"]=@{@"resource":one,@"bytes":@(first.length),@"sha256":sha(second)};
    CHECK(![[EgretAssetPacks alloc] initWithProfile:json(plan) assets:bad cache:cache configuration:config]);
    NSMutableDictionary *done=[NSMutableDictionary new];
    AssetReads *reads=[[AssetReads alloc] initWithBundle:bundle diagnostics:YES cache:cache configuration:config
        completion:^(int identifier,NSString *status){ CHECK(NSThread.isMainThread);done[@(identifier)]=status; }];
    CHECK([reads isRemoteAsset:@"one.glb"] && ![reads isRemoteAsset:@"local.txt"] && ![reads isRemoteAsset:@"https://outside.invalid/"]);
    CHECK(![reads startRange:1 path:@"one.glb" offset:650000 length:2]);
    CHECK([reads start:2 path:@"one.glb" format:@"bytes"]);
    waitFor(^BOOL{ return done[@2]!=nil; });
    CHECK([done[@2] isEqual:@"RangeError"] && !count());
    NSURL *final=child(cache,[sha(first) stringByAppendingString:@".data"]);
    NSURL *partial=child(cache,[sha(first) stringByAppendingString:@".part"]);
    setMode(@"hold");
    CHECK([reads startRange:3 path:@"one.glb" offset:9 length:20]);
    waitFor(^BOOL{ return count()==1; });
    CHECK([reads start:4 path:@"local.txt" format:@"text"]);
    waitFor(^BOOL{ return done[@4]!=nil; });
    CHECK([[reads take:4] isEqual:@"hello"] && !done[@3]);
    [reads cancel:3];
    setMode(@"cut");
    CHECK([reads startRange:5 path:@"one.glb" offset:3 length:40]);
    waitFor(^BOOL{ return done[@5]!=nil; });
    CHECK([done[@5] isEqual:@"NotReadableError"] && [NSData dataWithContentsOfURL:partial].length==8193);
    setMode(@"wrong-range");
    CHECK([reads startRange:6 path:@"one.glb" offset:0 length:5]);
    waitFor(^BOOL{ return done[@6]!=nil; });
    CHECK([done[@6] isEqual:@"NotReadableError"] && ![manager fileExistsAtPath:final.path]);
    setMode(@"success");
    NSUInteger prior=count();
    CHECK([reads startRange:7 path:@"one.glb" offset:60000 length:80000]);
    CHECK([reads startRange:8 path:@"one.glb" offset:0 length:5]);
    waitFor(^BOOL{ return done[@7]!=nil && done[@8]!=nil; });
    CHECK([lastRange isEqual:@"bytes=8193-"] && count()==prior+1 && [done[@7] isEqual:@""] && [done[@8] isEqual:@""]);
    CHECK([[reads takeBytes:7] isEqual:[first subdataWithRange:NSMakeRange(60000,65536)]]);
    CHECK([[reads takeBytes:8] isEqual:[first subdataWithRange:NSMakeRange(0,5)]]);
    [reads cancel:8];
    CHECK(!done[@3] && [[NSData dataWithContentsOfURL:final] isEqual:first] && ![manager fileExistsAtPath:partial.path]);
    // An active reader pins the first 650001-byte object across pulls.
    CHECK([reads startRange:9 path:@"two.glb" offset:0 length:10]);
    waitFor(^BOOL{ return done[@9]!=nil; });
    CHECK([done[@9] isEqual:@"NotReadableError"] && [manager fileExistsAtPath:final.path]);
    [done removeObjectForKey:@7];
    CHECK([reads next:7]);
    waitFor(^BOOL{ return done[@7]!=nil; });
    CHECK([[reads takeBytes:7] isEqual:[first subdataWithRange:NSMakeRange(125536,14464)]]);
    [reads cancel:7];
    prior=count();
    setMode(@"offline");
    CHECK([reads startRange:10 path:@"one.glb" offset:0 length:10]);
    waitFor(^BOOL{ return done[@10]!=nil; });
    CHECK([done[@10] isEqual:@""] && count()==prior);
    [reads cancel:10];
    // Same length, changed bytes. Never serve from a hash-mismatched cache.
    CHECK([second writeToURL:final atomically:YES]);
    CHECK([reads startRange:11 path:@"one.glb" offset:0 length:10]);
    waitFor(^BOOL{ return done[@11]!=nil; });
    CHECK([done[@11] isEqual:@"NotReadableError"] && count()==prior+1 && ![manager fileExistsAtPath:final.path]);
    int key=12;
    for (NSString *behavior in @[@"corrupt",@"overflow",@"bad-coding",@"redirect"]) {
        setMode(behavior);
        CHECK([reads startRange:key path:@"one.glb" offset:0 length:10]);
        waitFor(^BOOL{ return done[@(key)]!=nil; });
        CHECK([done[@(key)] isEqual:@"NotReadableError"] && ![manager fileExistsAtPath:final.path]);
        key++;
    }
    CHECK([[first subdataWithRange:NSMakeRange(0,40)] writeToURL:partial atomically:YES]);
    setMode(@"restart");
    CHECK([reads startRange:20 path:@"one.glb" offset:17 length:20]);
    waitFor(^BOOL{ return done[@20]!=nil; });
    CHECK([lastRange isEqual:@"bytes=40-"] && [[reads takeBytes:20] isEqual:[first subdataWithRange:NSMakeRange(17,20)]]);
    [reads cancel:20];
    setMode(@"success");
    CHECK([reads startRange:21 path:@"two.glb" offset:0 length:10]);
    waitFor(^BOOL{ return done[@21]!=nil; });
    CHECK([done[@21] isEqual:@""] && ![manager fileExistsAtPath:final.path]);
    [reads cancel:21];

    // GameAudio acquires this same lease before AVAudioFile opens the cue.
    __block NSURL *audio=nil;
    EgretAssetLease *lease=[reads acquireAudio:@"cue.wav" completion:^(NSURL *url){ audio=url; }];
    CHECK(lease);
    waitFor(^BOOL{ return audio!=nil; });
    AVAudioFile *file=[[AVAudioFile alloc] initForReading:audio error:NULL];
    CHECK(file && file.length==4 && file.processingFormat.channelCount==1 && lease);
    CHECK([[NSData dataWithContentsOfURL:audio] isEqual:wav]);
    [lease cancel];
    CHECK([reads startRange:24 path:@"music.wav" offset:17 length:65536]);
    waitFor(^BOOL{ return done[@24]!=nil; });
    CHECK([done[@24] isEqual:@""] && [[reads takeBytes:24] isEqual:[music subdataWithRange:NSMakeRange(17,65536)]]);
    [reads cancel:24];
    prior=count();
    audio=nil;
    setMode(@"offline");
    lease=[reads acquireAudio:@"music.wav" completion:^(NSURL *url){ audio=url; }];
    CHECK(lease);
    waitFor(^BOOL{ return audio!=nil; });
    file=[[AVAudioFile alloc] initForReading:audio error:NULL];
    CHECK(file && file.length==samples/2 && count()==prior);
    [lease cancel];
    setMode(@"hold");
    prior=count();
    CHECK([reads startRange:22 path:@"one.glb" offset:0 length:10]);
    waitFor(^BOOL{ return count()==prior+1; });
    // Neither the warmed ALAC stream nor a local UI read should wait for the
    // held GLB transfer. Both consume the same paths used in the player.
    __block BOOL hit=NO;
    [reads probeCache:@"local.txt" hit:^{ CHECK(NO); }];
    [reads probeCache:@"one.glb" hit:^{ CHECK(NO); }];
    [reads probeCache:@"music.wav" hit:^{ CHECK(NSThread.isMainThread); hit=YES; }];
    audio=nil;
    lease=[reads acquireAudio:@"music.wav" completion:^(NSURL *url){ audio=url; }];
    CHECK(lease && [reads startRange:25 path:@"music.wav" offset:17 length:40]);
    CHECK([reads start:26 path:@"local.txt" format:@"text"]);
    waitFor(^BOOL{ return hit && audio && done[@25] && done[@26]; });
    CHECK([[reads take:26] isEqual:@"hello"] && !done[@22] && count()==prior+1);
    CHECK([[reads takeBytes:25] isEqual:[music subdataWithRange:NSMakeRange(17,40)]]);
    CHECK([[NSData dataWithContentsOfURL:audio] isEqual:packed]);
    [lease cancel];
    [reads cancel:25];
    // A size hint grants scheduling priority only. Corruption during the
    // held transfer must release that permit without publishing bytes.
    CHECK([[NSMutableData dataWithLength:packed.length] writeToURL:audio atomically:YES]);
    // Both aliases are scheduled from the same size hint before the first
    // read discovers the bad digest and deletes their shared file.
    __block NSUInteger hints=0;
    for (NSString *path in @[@"music.wav",@"music-copy.wav",@"cue.wav"])
        [reads probeCache:path hit:^{ hints++; }];
    waitFor(^BOOL{ return hints==3; });
    CHECK(![reads startCached:27 path:@"local.txt" format:@"text" offset:0 length:-1]);
    CHECK(![reads startCached:27 path:@"music.wav" format:@"chunks" offset:-1 length:40]);
    CHECK(![reads startCached:27 path:@"music.wav" format:@"bytes" offset:17 length:40]);
    CHECK([reads startCached:27 path:@"music.wav" format:@"chunks" offset:17 length:40]);
    waitFor(^BOOL{ return done[@27]!=nil; });
    CHECK([done[@27] isEqual:@"NotReadableError"] && ![reads takeBytes:27] && !done[@22] && count()==prior+1);
    CHECK(![manager fileExistsAtPath:audio.path]);
    CHECK([reads startCached:28 path:@"music-copy.wav" format:@"chunks" offset:17 length:40]);
    waitFor(^BOOL{ return done[@28]!=nil; });
    CHECK([done[@28] isEqual:@"NotReadableError"] && ![reads takeBytes:28]);
    CHECK([reads startCached:29 path:@"cue.wav" format:@"bytes" offset:0 length:-1]);
    waitFor(^BOOL{ return done[@29]!=nil; });
    CHECK([done[@29] isEqual:@""] && [[reads takeBytes:29] isEqual:wav]);
    CHECK(!done[@22] && count()==prior+1 && [reads.diagnostics[@"liveRequests"] unsignedIntegerValue]==1);
    // The same rule holds without an active writer. A missed hint must
    // not start its own download, but an ordinary retry remains possible.
    [reads cancel:22];
    CHECK([reads startCached:30 path:@"music-copy.wav" format:@"chunks" offset:0 length:-1]);
    waitFor(^BOOL{ return done[@30]!=nil; });
    CHECK([done[@30] isEqual:@"NotReadableError"] && count()==prior+1);
    setMode(@"success");
    CHECK([reads startRange:31 path:@"music-copy.wav" offset:17 length:40]);
    waitFor(^BOOL{ return done[@31]!=nil; });
    CHECK([done[@31] isEqual:@""] && [[reads takeBytes:31] isEqual:[music subdataWithRange:NSMakeRange(17,40)]]);
    CHECK(count()==prior+2);
    [reads cancel:31];
    setMode(@"hold");
    CHECK([reads startRange:32 path:@"one.glb" offset:0 length:10]);
    waitFor(^BOOL{ return count()==prior+3; });
    [reads close];
    CHECK(![reads startRange:23 path:@"one.glb" offset:0 length:10]);
    [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.05]];
    CHECK(!done[@22] && !done[@32] && ![reads.diagnostics[@"liveRequests"] unsignedIntegerValue]);
}

int main(void) {
    @autoreleasepool {
        NSURL *directory=child([NSURL fileURLWithPath:NSTemporaryDirectory() isDirectory:YES],NSUUID.UUID.UUIDString);
        @try {
            run(directory);
            puts("Asset pack manifest, local reads, range recovery, integrity, cache, audio and cancellation passed");
        } @catch (NSException *exception) {
            return 1;
        } @finally {
            [NSFileManager.defaultManager removeItemAtURL:directory error:NULL];
        }
    }
    return 0;
}
