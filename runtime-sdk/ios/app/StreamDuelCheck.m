// SPDX-License-Identifier: Apache-2.0
#import "StreamDuelCheck.h"
#import <CommonCrypto/CommonDigest.h>

static uint32_t word(NSData *packet, NSUInteger at) {
    uint32_t value;
    memcpy(&value,(const uint8_t *)packet.bytes+at,4);
    return value;
}
static NSString *hash(NSData *data) {
    uint8_t out[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes,(CC_LONG)data.length,out);
    NSMutableString *result = [NSMutableString stringWithCapacity:64];
    for (unsigned i=0; i<sizeof(out); ++i) [result appendFormat:@"%02x",out[i]];
    return result;
}
static BOOL reject(NSError **error,NSString *message) {
    if (error) *error = [NSError errorWithDomain:@"EgretStreamDuel" code:1
                                       userInfo:@{NSLocalizedDescriptionKey:message}];
    return NO;
}
static NSArray *color(NSData *bgra,unsigned x,unsigned y) {
    const uint8_t *c = (const uint8_t *)bgra.bytes + (y*768+x)*4;
    return @[@(c[2]),@(c[1]),@(c[0]),@(c[3])];
}

// Compare the standing fighter and the fallen fighter separately. Average 8x8 tiles
// so a different drawable scale or texel footprint does not turn one edge into a false failure.
static NSArray *actorTiles(NSData *bgra,int left,int top,int right,int bottom) {
    const uint8_t *image=bgra.bytes, *background=image+(72*768+16)*4;
    NSMutableArray *tiles=[NSMutableArray new];
    for (unsigned sample=0; sample<3; sample++) {
        int best=0, bestX=0, bestY=0, mean[3]={0};
        for (int y=top; y<=bottom-8; y+=4) for (int x=left; x<=right-8; x+=4) {
            BOOL near=NO;
            for (NSArray *tile in tiles) {
                if (abs(x-[tile[0] intValue])<20 && abs(y-[tile[1] intValue])<20) { near=YES; break; }
            }
            if (near) continue;
            int sum[3]={0}, lo[3]={255,255,255}, hi[3]={0};
            for (int dy=0; dy<8; dy++) for (int dx=0; dx<8; dx++) {
                const uint8_t *v=image+((y+dy)*768+x+dx)*4;
                for (unsigned c=0; c<3; c++) { sum[c]+=v[c]; lo[c]=MIN(lo[c],v[c]); hi[c]=MAX(hi[c],v[c]); }
            }
            int contrast=0, range=0;
            for (unsigned c=0; c<3; c++) {
                sum[c]=(sum[c]+32)/64;
                contrast=MAX(contrast,abs(sum[c]-background[c]));
                range=MAX(range,hi[c]-lo[c]);
            }
            int score=contrast-MIN(48,range)/2;
            if (contrast>=36 && score>best) { best=score; bestX=x; bestY=y; memcpy(mean,sum,sizeof(mean)); }
        }
        if (!best) break;
        [tiles addObject:@[@(bestX),@(bestY),@(mean[2]),@(mean[1]),@(mean[0])]];
    }
    return tiles;
}

// Read only a packet already accepted by the Rust decoder. The counts distinguish
// material channels actually used by the game from packaged but unused textures.
static NSDictionary *materials(NSData *draw) {
    uint32_t count = word(draw,16) & 0xffff;
    NSUInteger at = draw.length - word(draw,8) - count*128;
    unsigned colorMaps=0, normals=0, mr=0, tints=0, emission=0, palettes=0;
    NSMutableArray *order=[NSMutableArray new];
    for (unsigned i=0; i<count; i++, at+=128) {
        [order addObject:@(word(draw,at))];
        colorMaps += word(draw,at+88)!=0;
        tints += (word(draw,at+92)&2)!=0;
        mr += word(draw,at+96)!=0;
        normals += word(draw,at+100)!=0;
        palettes += word(draw,at+104)!=0;
        emission += (word(draw,at+116)|word(draw,at+120)|word(draw,at+124))!=0;
    }
    return @{@"drawOrder":order,@"baseColor":@(colorMaps),@"metalRough":@(mr),@"normal":@(normals),
             @"vertexTint":@(tints),@"emissive":@(emission),@"skinned":@(palettes)};
}

@interface EgretDuelRun : NSObject
@end
@implementation EgretDuelRun {
    id<EgretDuelCheckHost> _host;
    MetalFrame *_reference;
    id<MTLTexture> _target, _control;
    NSObject *_finger;
    NSMutableArray *_samples;
    NSData *_lastPixels;
    NSArray *_screenColors;
    NSDictionary *_screenActors;
    NSMutableDictionary<NSString *,NSNumber *> *_channelDifferences;
    NSUInteger _largestBatch, _steadyFrames;
    uint32_t _nextTick;
    EgretDuelResult _result;
}
- (void)run:(id<EgretDuelCheckHost>)host device:(id<MTLDevice>)device result:(EgretDuelResult)result {
    _host=host;
    _result=[result copy];
    _finger=[NSObject new];
    _samples=[NSMutableArray new];
    _channelDifferences=[NSMutableDictionary new];
    NSError *error=nil;
    _reference=[host independentDuelRenderer:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:768 height:432 mipmapped:NO];
    desc.storageMode=MTLStorageModePrivate;
    desc.usage=MTLTextureUsageRenderTarget;
    _target=[device newTextureWithDescriptor:desc];
    _control=[device newTextureWithDescriptor:desc];
    if (!_reference || !_target || !_control) {
        if (!error) reject(&error,@"Cannot open two offscreen duel targets");
        result(nil,error);
        return;
    }
    [self scheduleFrames];
}
- (void)scheduleFrames {
    // Give the native event loop time to service the window between synchronous QA readbacks.
    dispatch_async(dispatch_get_main_queue(), ^{ [self advance]; });
}
- (void)advance {
    if (![_host duelRenderer]) {
        NSError *error=nil;
        reject(&error,@"Duel renderer closed during verification");
        _result(nil,error);
        return;
    }
    for (unsigned frame=0; frame<4 && _nextTick<=305; frame++) {
        uint32_t tick=_nextTick++;
        BOOL ok;
        NSError *stepError=nil;
        @autoreleasepool { ok=[self step:tick error:&stepError]; }
        if (!ok) {
            _result(nil,stepError ?: [NSError errorWithDomain:@"EgretStreamDuel" code:2
                userInfo:@{NSLocalizedDescriptionKey:[NSString stringWithFormat:@"Failed duel tick %u",tick]}]);
            return;
        }
    }
    if (_nextTick<=305) { [self scheduleFrames]; return; }
    [_reference releasePages];
    _result(@{@"frames":_samples,@"steadyFrames":@(_steadyFrames),@"largestBatch":@(_largestBatch),
             @"screenColors":_screenColors,@"screenActors":_screenActors,@"channelPixelDifferences":_channelDifferences},nil);
}
- (BOOL)verifyChannels:(NSData *)full pixels:(NSData *)expected error:(NSError **)error {
    // Change one material input at a time on the independent renderer. This also catches
    // shaders that accept a valid map or tint binding but never use it in the fragment output.
    uint32_t count=word(full,16)&0xffff;
    NSUInteger start=full.length-word(full,8)-128*count;
    BOOL renderedControl=NO;
    for (NSString *key in @[@"baseColor",@"metalRough",@"normal",@"vertexTint",@"emissive"]) {
        if (_channelDifferences[key].unsignedIntegerValue) continue;
        NSMutableData *changed=[full mutableCopy];
        for (unsigned i=0; i<count; i++) {
            uint8_t *draw=(uint8_t *)changed.mutableBytes+start+128*i;
            if ([key isEqual:@"emissive"]) memset(draw+116,0,12);
            else if ([key isEqual:@"vertexTint"]) draw[92]&=(uint8_t)~2u;
            else memset(draw+([key isEqual:@"normal"] ? 100 : [key isEqual:@"metalRough"] ? 96 : 88),0,4);
        }
        if ([changed isEqual:full]) continue;
        if (![_host reference:_reference draw:changed target:_control error:error]) return NO;
        renderedControl=YES;
        NSData *observed=[_reference readback:_control];
        if (expected.length!=observed.length) return reject(error,@"Missing material pixel control");
        NSUInteger differences=0;
        const uint8_t *a=expected.bytes, *b=observed.bytes;
        for (NSUInteger i=0; i<expected.length; i+=4) if (memcmp(a+i,b+i,4)) ++differences;
        _channelDifferences[key]=@(differences);
    }
    if (!renderedControl) return YES;
    if (![_host reference:_reference draw:full target:_control error:error]) return NO;
    return [expected isEqual:[_reference readback:_control]] || reject(error,@"Material control did not restore the scene");
}
- (BOOL)step:(uint32_t)tick error:(NSError **)error {
    if (tick==1 && ![_host duelContact:@"down" finger:_finger]) return reject(error,@"The thrust control refused the contact");
    if (tick==304 && ![_host duelContact:@"up" finger:_finger]) return reject(error,@"The thrust release was refused");
    if (tick==305) {
        [_host pauseInput];
        [[_host duelRenderer] releasePages];
        if ([_host duelRenderer].residentMeshCount || ![_host restoreRenderer]) return reject(error,@"Renderer replacement failed");
        [_host resumeInput];
    }
    NSData *packet=[_host residentPacket:tick];
    if (packet.length<176 || memcmp(packet.bytes,"E3D7",4) || word(packet,4)!=tick)
        return reject(error,@"Duel did not produce a tracked E3D7 frame");
    BOOL initial=(tick==0 || tick==305);
    if (word(packet,160)!=(initial ? 3u : 2u) || (initial && word(packet,168)<2))
        return reject(error,@"Unexpected duel reset or batch count");
    if (tick==304) {
        // Invalidate native state after capture, forcing the production recovery path on this tick.
        [[_host duelRenderer] releasePages];
        if ([_host duelRenderer].residentMeshCount || ![_host republishDuelPages])
            return reject(error,@"Could not retire the streamed renderer");
    }
    NSData *retry=nil;
    if (![_host submitPacket:packet target:_target drawable:nil recovery:&retry error:error]) return NO;
    if ((retry!=nil)!=(tick==304)) return reject(error,@"Duel recovery was issued at an unexpected tick");
    NSUInteger count, transferred, largest;
    [_host batchCount:&count bytes:&transferred largest:&largest];
    _largestBatch=MAX(_largestBatch,largest);
    MetalFrame *renderer=[_host duelRenderer];
    if (tick==0 || tick>=304) {
        if (count<2 || transferred<=2*1024*1024 || !renderer.uploadedGeometryBytes)
            return reject(error,@"Stream checkpoint did not upload the complete large scene");
    } else {
        if (count || transferred || renderer.wireGeometryBytes || renderer.uploadedGeometryBytes)
            return reject(error,[NSString stringWithFormat:@"Unchanged duel geometry was retransmitted at tick %u",tick]);
        ++_steadyFrames;
    }
    if (!(tick==0 || tick==101 || tick==258 || tick>=303)) return YES;
    NSData *captured=[renderer readback:_target];
    NSData *full=(initial ? packet : [_host recoveryPacket:tick]);
    if (captured.length!=768*432*4 || full.length<176 || word(full,168)<2 || word(full,160)!=3)
        return reject(error,@"Missing same-tick full checkpoint");
    if (tick==101) {
        // Neither an incomplete sequence nor a duplicate may replace the last visible scene.
        NSData *first=[_host batchFor:tick ordinal:0];
        NSData *old=[_reference readback:_control];
        NSError *expected=nil;
        if (!first || ![_reference stageBatch:first error:error] ||
            [_reference draw:full target:_control drawable:nil error:&expected] || expected.code!=1 ||
            ![_reference stageBatch:first error:error] || [_reference stageBatch:first error:&expected] ||
            expected.code!=1 || _reference.confirmedFrameId!=0 || ![old isEqual:[_reference readback:_control]])
            return reject(error,@"An interrupted batch transaction changed the previous complete frame");
    }
    if (![_host reference:_reference draw:full target:_control error:error] || ![captured isEqual:[_reference readback:_control]])
        return reject(error,@"Incremental output differs from the complete batch transaction");
    if ((tick==0 || tick==101 || tick==258) && ![self verifyChannels:full pixels:captured error:error]) return NO;
    if (tick>=304 && ![captured isEqual:_lastPixels]) return reject(error,@"Reconstruction changed the completed duel");
    _lastPixels=captured;
    NSMutableData *actors=[NSMutableData dataWithCapacity:560*244*4];
    for (unsigned y=90; y<334; ++y)
        [actors appendBytes:(const uint8_t *)captured.bytes+(y*768+104)*4 length:560*4];
    [_samples addObject:@{@"tick":@(tick),@"drawBytes":@(packet.length),@"batches":@(count),
        @"batchBytes":@(transferred),@"definitionBytes":@(renderer.wireGeometryBytes),
        @"gpuUploadBytes":@(renderer.uploadedGeometryBytes),@"meshes":@(renderer.residentMeshCount),
        @"pixels":hash(captured),@"actorRegion":hash(actors),@"material":materials(packet)}];
    if (tick==305) {
        _screenColors=@[color(captured,16,72),color(captured,145,411),color(captured,525,411)];
        _screenActors=@{@"hero":actorTiles(captured,394,96,548,280),@"swordsman":actorTiles(captured,177,320,431,373)};
        if ([_screenActors[@"hero"] count]!=3 || [_screenActors[@"swordsman"] count]!=3)
            return reject(error,@"Missing separate high-contrast patches for the standing and fallen fighters");
        NSUInteger hudBytes=word(full,8);
        NSMutableData *hud=[[full subdataWithRange:NSMakeRange(full.length-hudBytes,hudBytes)] mutableCopy];
        if (hud.length<20 || memcmp(hud.bytes,"EGR2",4)) return reject(error,@"Missing opaque HUD control");
        // Standalone EGR2 requires an opaque clear. All actual HUD draws and referenced pages remain identical.
        ((uint8_t *)hud.mutableBytes)[16]=255;
        if (![_reference draw:hud target:_control drawable:nil error:error]) return NO;
        if (_reference.residentMeshCount || _reference.confirmedFrameId!=-1)
            return reject(error,@"HUD-only draw retained World3D geometry");
    }
    return YES;
}
@end

void EgretCheckStreamDuel(id<EgretDuelCheckHost> host,id<MTLDevice> device,EgretDuelResult result) {
    [[EgretDuelRun new] run:host device:device result:result];
}
