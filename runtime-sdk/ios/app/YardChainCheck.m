// SPDX-License-Identifier: Apache-2.0
#import "StreamDuelCheck.h"
#import <CommonCrypto/CommonDigest.h>

// All packet fields inspected here belong to a draw already accepted by Rust.
static uint32_t word(NSData *packet,NSUInteger at) {
    uint32_t result;
    memcpy(&result,(const uint8_t *)packet.bytes+at,4);
    return result;
}
static NSString *digest(NSData *data) {
    uint8_t bytes[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes,(CC_LONG)data.length,bytes);
    NSMutableString *s=[NSMutableString new];
    for (unsigned i=0; i<sizeof(bytes); i++) [s appendFormat:@"%02x",bytes[i]];
    return s;
}
static BOOL fail(NSError **error,NSString *reason) {
    if (error) *error=[NSError errorWithDomain:@"EgretYard" code:1 userInfo:@{NSLocalizedDescriptionKey:reason}];
    return NO;
}

@interface EgretYardRun : NSObject
@end
@implementation EgretYardRun {
    id<EgretDuelCheckHost> _host;
    id<MTLDevice> _device;
    id<MTLTexture> _target;
    EgretDuelResult _completion;
    NSMutableDictionary *_evidence;
    NSMutableArray *_changes;
    NSDictionary *_sharedPages;
    NSArray *_visibleShield;
    uint32_t _frame;
    NSUInteger _stable, _largest;
    BOOL _chosen, _presenting, _restarting, _finished;
}
- (void)start:(id<EgretDuelCheckHost>)host device:(id<MTLDevice>)device result:(EgretDuelResult)result {
    _host=host; _device=device; _completion=[result copy];
    _evidence=[NSMutableDictionary new]; _changes=[NSMutableArray new];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:768 height:432 mipmapped:NO];
    desc.storageMode=MTLStorageModePrivate;
    desc.usage=MTLTextureUsageRenderTarget;
    _target=[device newTextureWithDescriptor:desc];
    [self schedule];
}
- (void)schedule {
    dispatch_async(dispatch_get_main_queue(),^{
        NSError *error=nil;
        for (unsigned i=0; i<4 && !self->_finished && !self->_presenting; i++) {
            BOOL ok;
            @autoreleasepool { ok=[self step:&error]; }
            if (!ok) { self->_finished=YES; self->_completion(nil,error); return; }
        }
        if (!self->_finished && !self->_presenting) [self schedule];
    });
}
- (BOOL)step:(NSError **)error {
    if (!_target || ![_host duelRenderer] || _frame>6000) return fail(error,@"Yard renderer or progress unavailable");
    NSDictionary *before=[_host yardCheckpoint];
    if (![before[@"tick"] isKindOfClass:NSNumber.class] || [before[@"loadError"] isKindOfClass:NSString.class])
        return fail(error,@"Game checkpoint or asset load failed");
    if (_frame==1 && ![_host tapStageX:576 y:398]) return fail(error,@"Fight party button refused");
    if (!_chosen && [before[@"phase"] isEqual:@"choice"]) {
        if ([before[@"tick"] intValue]!=1060 || [before[@"heroHp"] intValue]!=104) return fail(error,@"Different first party");
        _evidence[@"choice"]=before;
        if (![_host tapStageX:192 y:398] || ![_host tapStageX:192 y:398]) return fail(error,@"Lesson or follow-up input refused");
        _chosen=YES;
    }
    MetalFrame *renderer=[_host duelRenderer];
    NSArray *previous=[renderer residentMeshIds];
    uint32_t idFrame=_frame++;
    NSData *packet=[_host residentPacket:idFrame];
    if (packet.length<176 || memcmp(packet.bytes,"E3D7",4) || word(packet,4)!=idFrame)
        return fail(error,@"Expected a streamed yard draw");
    if (![_host submitPacket:packet target:_target drawable:nil recovery:NULL error:error]) return NO;
    NSDictionary *s=[_host yardCheckpoint], *versions=[renderer pageVersions];
    if (!_sharedPages) _sharedPages=versions;
    for (NSNumber *key in _sharedPages) if (![_sharedPages[key] isEqual:versions[key]])
        return fail(error,@"An unchanged game or HUD page was replaced in its device generation");
    NSUInteger count,bytes,largest;
    [_host batchCount:&count bytes:&bytes largest:&largest];
    _largest=MAX(_largest,largest);
    NSArray *adds=[renderer lastDefinitions];
    uint32_t flags=word(packet,160);
    if (!(flags&1)) {
        NSSet *old=[NSSet setWithArray:previous];
        for (NSNumber *key in adds) if ([old containsObject:key]) return fail(error,@"An unchanged live definition was retransmitted");
    }
    if (count || flags!=2) {
        [_changes addObject:@{@"frame":@(idFrame),@"tick":s[@"tick"],@"round":s[@"round"],@"flags":@(flags),
            @"batches":@(count),@"bytes":@(bytes),@"added":adds,@"resident":[renderer residentMeshIds]}];
    } else {
        if (bytes || renderer.wireGeometryBytes || renderer.uploadedGeometryBytes) return fail(error,@"Unaccounted native mesh upload");
        _stable++;
    }
    if (idFrame==0) {
        _evidence[@"initial"]=[renderer liveWorldResources];
        _evidence[@"initialState"]=s;
        if (versions.count!=10) return fail(error,@"Second-party pages loaded during opening");
    }
    if (!_restarting && [s[@"party"] intValue]==1 && [s[@"tick"] intValue]>=1272 && !_presenting)
        return [self compareAndPresent:packet state:s error:error];
    if (_restarting) {
        if ([s[@"round"] intValue]!=2 || [s[@"tick"] intValue]!=0 || versions.count!=10 || flags!=0)
            return fail(error,@"Hot restart failed to return to party one or trim residency");
        NSSet *live=[NSSet setWithArray:[renderer residentMeshIds]];
        for (NSNumber *key in _visibleShield) if ([live containsObject:key])
            return fail(error,@"A retired shield-only mesh survived the restart");
        _evidence[@"restart"]=[renderer liveWorldResources]; _evidence[@"restartState"]=s;
        _evidence[@"restartPages"]=[versions.allKeys sortedArrayUsingSelector:@selector(compare:)];
        _evidence[@"changes"]=_changes; _evidence[@"stableFrames"]=@(_stable); _evidence[@"largestBatch"]=@(_largest);
        _finished=YES;
        _completion(_evidence,nil);
    }
    return YES;
}

- (BOOL)compareAndPresent:(NSData *)packet state:(NSDictionary *)state error:(NSError **)error {
    uint32_t frame=word(packet,4);
    MetalFrame *active=[_host duelRenderer];
    NSData *before=[active readback:_target], *full=[_host recoveryPacket:frame];
    if (before.length!=768*432*4 || full.length<176 || word(full,160)!=3) return fail(error,@"Missing second-party reset");
    MetalFrame *reference=[_host independentDuelRenderer:error];
    if (!reference || ![_host reference:reference draw:full target:_target error:error]) return NO;
    if (![before isEqual:[reference readback:_target]]) return fail(error,@"Incremental and full second-party pictures differ");
    // Identify the actual shield mesh by its authored base-color page. Recolor only
    // that mesh on a control renderer; the difference locates visible pixels without a game screenshot in Git.
    NSMutableData *mark=[full mutableCopy];
    uint32_t draws=word(full,16)&0xffff;
    NSUInteger start=full.length-word(full,8)-draws*128;
    NSMutableArray *ids=[NSMutableArray new];
    const float emissive[]={8,0,8};
    for (unsigned i=0; i<draws; i++) {
        NSUInteger at=start+i*128;
        if (word(full,at+88)!=224) continue;
        [ids addObject:@(word(full,at))];
        memcpy((uint8_t *)mark.mutableBytes+at+116,emissive,sizeof(emissive));
    }
    if (!ids.count || ![_host reference:reference draw:mark target:_target error:error])
        return fail(error,@"No visible shield draw for the material control");
    NSData *marked=[reference readback:_target];
    if (marked.length!=before.length) return fail(error,@"Missing shield pixel control");
    const uint8_t *a=before.bytes,*b=marked.bytes;
    NSUInteger differences=0, bestOverlap=0; int bestX=0,bestY=0;
    for (unsigned at=0; at<before.length; at+=4) if (memcmp(a+at,b+at,3)) differences++;
    // Prefer a 5x5 patch fully inside the observed shield instead of a fragile silhouette edge.
    for (int y=4; y<428 && bestOverlap<25; y+=2) for (int x=4; x<764 && bestOverlap<25; x+=2) {
        NSUInteger offset=(y*768+x)*4;
        if (!memcmp(a+offset,b+offset,3)) continue;
        unsigned hits=0;
        for (int dy=-2;dy<=2;dy++) for (int dx=-2;dx<=2;dx++) {
            NSUInteger pixel=((y+dy)*768+x+dx)*4;
            if (abs(a[pixel]-b[pixel])+abs(a[pixel+1]-b[pixel+1])+abs(a[pixel+2]-b[pixel+2])>60) hits++;
        }
        if (hits>bestOverlap) { bestOverlap=hits; bestX=x; bestY=y; }
    }
    if (bestOverlap<20) return fail(error,@"Second-party shield has no stable distinguishable patch");
    unsigned sums[3]={0},control[3]={0};
    for (int dy=-2;dy<=2;dy++) for (int dx=-2;dx<=2;dx++) {
        NSUInteger at=((bestY+dy)*768+bestX+dx)*4;
        for (int c=0;c<3;c++) { sums[c]+=a[at+2-c]; control[c]+=b[at+2-c]; }
    }
    NSDictionary *patch=@{@"x":@(bestX),@"y":@(bestY),@"rgb":@[@(sums[0]/25.),@(sums[1]/25.),@(sums[2]/25.)],
        @"control":@[@(control[0]/25.),@(control[1]/25.),@(control[2]/25.)],@"pixels":@(differences)};
    [reference releasePages];
    _visibleShield=ids;
    _evidence[@"partyTwo"]=[active liveWorldResources]; _evidence[@"secondState"]=state;
    _evidence[@"secondPages"]=[active.pageVersions.allKeys sortedArrayUsingSelector:@selector(compare:)];
    _evidence[@"shieldIds"]=ids; _evidence[@"shieldPatch"]=patch; _evidence[@"pixels"]=digest(before);
    _presenting=YES;
    return [_host awaitYardBackgroundRoundTrip:^(NSDictionary *lifecycle) {
        self->_evidence[@"lifecycle"]=lifecycle;
        self->_evidence[@"retiredGeneration"]=lifecycle[@"released"];
        NSError *error=nil;
        if (![self completeForeground:frame full:full pixels:before state:state error:&error]) {
            self->_finished=YES; self->_completion(nil,error);
        }
    } error:error];
}
- (BOOL)completeForeground:(uint32_t)frame full:(NSData *)full pixels:(NSData *)before state:(NSDictionary *)state error:(NSError **)error {
    NSData *after=[_host residentPacket:frame];
    MetalFrame *restored=[_host duelRenderer];
    if (![full isEqual:after]) return fail(error,@"Foreground did not request the same full frame");
    if (![_host submitPacket:after target:_target drawable:nil recovery:NULL error:error]) return NO;
    if (![before isEqual:[restored readback:_target]] || ![state isEqual:[_host yardCheckpoint]])
        return fail(error,@"The recovered second-party picture or game state changed");
    _evidence[@"restored"]=[restored liveWorldResources];
    _sharedPages=nil;
    NSMutableDictionary *shared=[restored.pageVersions mutableCopy];
    for (unsigned i=224;i<=226;i++) [shared removeObjectForKey:@(i)];
    _sharedPages=shared;
    [_host presentYardFrame:frame completion:^(NSArray *viewport) {
        [self waitForScreenshot:viewport poll:0];
    }];
    return YES;
}
- (void)waitForScreenshot:(NSArray *)viewport poll:(unsigned)poll {
    NSURL *documents=[NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
    if (poll==0) {
        NSError *error=nil;
        NSData *json=[NSJSONSerialization dataWithJSONObject:@{@"viewport":viewport,@"patch":_evidence[@"shieldPatch"]} options:0 error:&error];
        if (!json || ![json writeToURL:[documents URLByAppendingPathComponent:@"yard-presented.json"] options:NSDataWritingAtomic error:&error]) {
            _completion(nil,error); return;
        }
    }
    if ([NSFileManager.defaultManager fileExistsAtPath:[documents URLByAppendingPathComponent:@"yard-screen-verified"].path]) {
        _restarting=YES; _presenting=NO;
        if (![_host tapStageX:384 y:26]) {
            NSError *error=nil; fail(&error,@"Hot restart contact refused"); _completion(nil,error); return;
        }
        [self schedule]; return;
    }
    if (poll==240) { NSError *error=nil; fail(&error,@"Screen confirmation timed out"); _completion(nil,error); return; }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,250*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
        [self waitForScreenshot:viewport poll:poll+1];
    });
}
@end

void EgretCheckYardChain(id<EgretDuelCheckHost> host,id<MTLDevice> device,EgretDuelResult result) {
    [[EgretYardRun new] start:host device:device result:result];
}
