// SPDX-License-Identifier: Apache-2.0
#import "app/MetalFrame.h"
#import "app/MetalShaders2D.h"
#include "egret_world3d.h"
#include <stdlib.h>
#include <string.h>
#include <math.h>

static NSData *load(NSString *dir, NSString *name) {
    return [NSData dataWithContentsOfFile:[dir stringByAppendingPathComponent:name]];
}

// Compare one instanced sequence with equivalent independent rigid draws, and
// inspect CPU upload and actual hardware draw accounting. A rejected prepared
// candidate must leave confirmed geometry and instance rows usable.
static BOOL checkInstances(NSString *dir,id<MTLDevice> device) {
    NSArray *cases=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-instances.json") options:0 error:nil];
    NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MetalFrame *plain=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc],reference=[device newTextureWithDescriptor:desc];
    if (!frame || !plain || !target || !reference || cases.count!=9) return NO;
    NSData *firstImage=nil;
    for (NSDictionary *test in cases) {
        NSString *name=test[@"name"]; NSUInteger batches=[test[@"batches"] unsignedIntegerValue];
        if ([name isEqualToString:@"inst-recover"]) {
            [frame releasePages];
            if (frame.instanceGroupCount || frame.residentInstanceBytes || frame.confirmedFrameId!=-1) return NO;
        }
        NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        for (NSUInteger i=0;i<batches;i++) {
            NSData *batch=load(dir,[NSString stringWithFormat:@"%@.batch%lu",name,(unsigned long)i]);
            if (![frame stageBatch:batch error:&error]) { NSLog(@"%@ batch refused: %@",name,error);return NO; }
        }
        if ([test[@"discard"] boolValue]) {
            int64_t before=frame.confirmedFrameId;NSUInteger groups=frame.instanceGroupCount,bytes=frame.residentInstanceBytes;
            if (![frame discardPreparedWorld:packet target:target error:&error] ||
                frame.confirmedFrameId!=before || frame.instanceGroupCount!=groups || frame.residentInstanceBytes!=bytes) return NO;
        }
        if (![frame draw:packet target:target drawable:nil error:&error] ||
            ![plain draw:load(dir,[name stringByAppendingPathExtension:@"plain"]) target:reference drawable:nil error:&error]) {
            NSLog(@"%@ draw refused: %@",name,error);return NO;
        }
        NSData *actual=[frame readback:target],*expected=[plain readback:reference];
        if (actual.length!=144*96*4 || expected.length!=actual.length) return NO;
        const uint8_t *a=actual.bytes,*b=expected.bytes;
        for (NSUInteger i=0;i<actual.length;i++) {
            if (abs(a[i]-b[i])>1) { NSLog(@"%@ instance differs at byte %lu: %u vs %u",name,(unsigned long)i,a[i],b[i]);return NO; }
        }
        if ([name isEqualToString:@"inst-reset"]) firstImage=actual;
        if ([name isEqualToString:@"inst-static"] && ![actual isEqual:firstImage]) return NO;
        if (frame.instanceGroupCount!=[test[@"group"] unsignedIntegerValue] ||
            frame.residentInstanceBytes!=[test[@"residentBytes"] unsignedIntegerValue] ||
            frame.instancedDrawCalls!=[test[@"draws"] unsignedIntegerValue] ||
            frame.uploadedInstanceBytes!=[test[@"upload"] unsignedIntegerValue] ||
            frame.copiedInstanceBytes!=[test[@"copy"] unsignedIntegerValue]) {
            NSLog(@"%@ counters: groups=%lu bytes=%lu draws=%lu upload=%lu copy=%lu",name,(unsigned long)frame.instanceGroupCount,
                (unsigned long)frame.residentInstanceBytes,
                (unsigned long)frame.instancedDrawCalls,(unsigned long)frame.uploadedInstanceBytes,(unsigned long)frame.copiedInstanceBytes);
            return NO;
        }
    }
    [frame releasePages];[plain releasePages];
    if (frame.instanceGroupCount || frame.residentInstanceBytes) return NO;
    printf("9 Metal instancing frames: matched pixels, retained streams, update ranges and rejection passed\n");
    return YES;
}

// E3DA uses exact ordinary draw depth/alpha semantics alongside retained instances.
// Analytical probes distinguish sorted blending from depth writes and compare
// each instanced result with an equivalent scene of separate opaque draws.
static BOOL stageMixedBatches(MetalFrame *frame,NSString *dir,NSString *prefix,NSUInteger count,NSError **error) {
    for (NSUInteger i=0;i<count;i++) {
        NSData *batch=load(dir,[NSString stringWithFormat:@"%@.batch%lu",prefix,(unsigned long)i]);
        if (!batch || ![frame stageBatch:batch error:error]) return NO;
    }
    return YES;
}
static BOOL checkMixed(NSString *dir,id<MTLDevice> device) {
    NSArray *cases=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-mixed.json") options:0 error:nil];
    NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MetalFrame *plain=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc],reference=[device newTextureWithDescriptor:desc];
    NSData *alpha=load(dir,@"mixed-alpha.rgba");
    if (!frame || !plain || !target || !reference || cases.count!=7 || alpha.length!=4 ||
        ![frame upload:alpha slot:1 width:1 height:1 worldColor:YES] ||
        ![plain upload:alpha slot:1 width:1 height:1 worldColor:YES]) return NO;
    for (NSDictionary *test in cases) {
        NSString *name=test[@"name"],*plainName=[name stringByAppendingString:@".plain"];
        NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        if (!packet || !stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error) ||
            !stageMixedBatches(plain,dir,plainName,[test[@"plainBatches"] unsignedIntegerValue],&error)) {
            NSLog(@"%@ mixed batch refused: %@",name,error);return NO;
        }
        if ([test[@"discard"] boolValue]) {
            int64_t before=frame.confirmedFrameId;
            NSUInteger meshes=frame.residentMeshCount,bytes=frame.residentInstanceBytes;
            NSData *old=[frame readback:target];
            if (![frame discardPreparedWorld:packet target:target error:&error] ||
                frame.confirmedFrameId!=before || frame.residentMeshCount!=meshes || frame.residentInstanceBytes!=bytes ||
                ![old isEqual:[frame readback:target]]) return NO;
        }
        if (![frame draw:packet target:target drawable:nil error:&error] ||
            ![plain draw:load(dir,[plainName stringByAppendingPathExtension:@"bin"]) target:reference drawable:nil error:&error]) {
            NSLog(@"%@ mixed draw refused: %@",name,error);return NO;
        }
        NSData *actual=[frame readback:target],*expected=[plain readback:reference];
        if (actual.length!=144*96*4 || expected.length!=actual.length) return NO;
        const uint8_t *a=actual.bytes,*b=expected.bytes;
        for (NSUInteger i=0;i<actual.length;i++) {
            if (abs(a[i]-b[i])>1) { NSLog(@"%@ mixed instance differs at byte %lu",name,(unsigned long)i);return NO; }
        }
        for (NSArray *probe in test[@"probes"]) {
            unsigned x=[probe[0] unsignedIntValue],y=[probe[1] unsignedIntValue];
            const uint8_t *pixel=a+4*(144*y+x);
            int tolerance=[probe[5] intValue];
            if (abs(pixel[2]-[probe[2] intValue])>tolerance || abs(pixel[1]-[probe[3] intValue])>tolerance ||
                abs(pixel[0]-[probe[4] intValue])>tolerance || pixel[3]!=255) {
                NSLog(@"%@ expected %@ read RGBA %u,%u,%u,%u",name,probe,pixel[2],pixel[1],pixel[0],pixel[3]);return NO;
            }
        }
        if (frame.instanceGroupCount!=[test[@"group"] unsignedIntegerValue] ||
            frame.residentInstanceBytes!=[test[@"residentBytes"] unsignedIntegerValue] ||
            frame.instancedDrawCalls!=[test[@"draws"] unsignedIntegerValue] ||
            frame.uploadedInstanceBytes!=[test[@"upload"] unsignedIntegerValue] ||
            frame.copiedInstanceBytes!=[test[@"copy"] unsignedIntegerValue] ||
            frame.residentMeshCount!=3 ||
            (frame.confirmedFrameId>1 && (frame.wireGeometryBytes || frame.uploadedGeometryBytes))) {
            NSLog(@"%@ unexpected mixed retention or upload counters",name);return NO;
        }
        if ([test[@"recover"] boolValue]) {
            int64_t tick=frame.confirmedFrameId;
            [frame releasePages];
            if (frame.residentMeshCount || frame.residentInstanceBytes || frame.confirmedFrameId!=-1 ||
                ![frame upload:alpha slot:1 width:1 height:1 worldColor:YES]) return NO;
            NSString *fullName=[name stringByAppendingString:@".recover"];
            if (!stageMixedBatches(frame,dir,fullName,[test[@"recoveryBatches"] unsignedIntegerValue],&error) ||
                ![frame draw:load(dir,[fullName stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error] ||
                ![actual isEqual:[frame readback:target]] || frame.confirmedFrameId!=tick ||
                frame.residentMeshCount!=3 || frame.residentInstanceBytes!=128 ||
                frame.uploadedInstanceBytes!=128 || frame.copiedInstanceBytes || !frame.wireGeometryBytes) {
                NSLog(@"%@ mixed same-tick full recovery failed: %@",name,error);return NO;
            }
        }
    }
    [frame releasePages];[plain releasePages];
    if (frame.residentMeshCount || frame.instanceGroupCount || frame.residentInstanceBytes || frame.confirmedFrameId!=-1) return NO;
    printf("7 Metal mixed frames: sorted straight alpha, opaque depth, vertex/texture/opacity, retained streams and recovery passed\n");
    return YES;
}

// Exercise actual Metal depth writes for alpha cutouts, per-draw blend changes,
// unlit tone mapping and a transparent advanced UI pass on the same target.
// Recovery of the previous captured transaction must reproduce exact pixels.
static BOOL checkComposable(NSString *dir,id<MTLDevice> device) {
    NSData *json=load(dir,@"world-composable.json"),*alpha=load(dir,@"composable-alpha.rgba");
    if (!json || alpha.length!=4) return NO;
    NSArray *cases=[NSJSONSerialization JSONObjectWithData:json options:0 error:nil];
    NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];
    if (!frame || !target || cases.count!=3 || ![frame upload:alpha slot:1 width:1 height:1 worldColor:YES]) return NO;
    for (NSDictionary *test in cases) {
        NSString *name=test[@"name"];
        NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        if (!packet || !stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error)) {
            NSLog(@"%@ composable stage refused: %@",name,error);return NO;
        }
        if ([test[@"discard"] boolValue]) {
            int64_t tick=frame.confirmedFrameId;
            NSData *old=[frame readback:target];
            NSUInteger resident=frame.residentInstanceBytes;
            if (![frame discardPreparedWorld:packet target:target error:&error] ||
                frame.confirmedFrameId!=tick || frame.residentInstanceBytes!=resident ||
                ![old isEqual:[frame readback:target]]) return NO;
        }
        if (![frame draw:packet target:target drawable:nil error:&error]) {
            NSLog(@"%@ composable draw refused: %@",name,error);return NO;
        }
        NSData *actual=[frame readback:target];
        if (actual.length!=144*96*4 || frame.instanceGroupCount!=1 || frame.instancedDrawCalls!=1 ||
            frame.residentMeshCount!=4 || frame.residentInstanceBytes!=128 ||
            (![test[@"initial"] boolValue] && (frame.wireGeometryBytes || frame.uploadedGeometryBytes ||
                                               frame.uploadedInstanceBytes || frame.copiedInstanceBytes))) return NO;
        for (NSArray *probe in test[@"probes"]) {
            unsigned x=[probe[0] unsignedIntValue],y=[probe[1] unsignedIntValue];
            const uint8_t *p=(const uint8_t *)actual.bytes+4*(144*y+x);
            int tolerance=[probe[5] intValue];
            if (abs(p[2]-[probe[2] intValue])>tolerance || abs(p[1]-[probe[3] intValue])>tolerance ||
                abs(p[0]-[probe[4] intValue])>tolerance || p[3]!=255) {
                NSLog(@"%@ expected %@ read RGBA %u,%u,%u,%u",name,probe,p[2],p[1],p[0],p[3]);return NO;
            }
        }
        if ([test[@"recover"] boolValue]) {
            int64_t tick=frame.confirmedFrameId;[frame releasePages];
            if (frame.residentMeshCount || frame.residentInstanceBytes || frame.confirmedFrameId!=-1 ||
                ![frame upload:alpha slot:1 width:1 height:1 worldColor:YES]) return NO;
            NSString *full=[name stringByAppendingString:@".recover"];
            if (!stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error) ||
                ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error] ||
                ![actual isEqual:[frame readback:target]] || frame.confirmedFrameId!=tick ||
                frame.residentMeshCount!=4 || frame.uploadedInstanceBytes!=128 || !frame.wireGeometryBytes) {
                NSLog(@"%@ composable recovery failed: %@",name,error);return NO;
            }
        }
    }
    [frame releasePages];
    if (frame.residentMeshCount || frame.residentInstanceBytes || frame.confirmedFrameId!=-1) return NO;
    printf("3 Metal composable frames: mask depth, unlit, additive/normal order, EGR6 HUD and same-tick recovery passed\n");
    return YES;
}

// Final alpha coverage belongs to the existing effect composite, after the
// color/blur/glow work. Rotated logical masks and world HUDs use the same path.
static BOOL checkMasks(NSString *dir,id<MTLDevice> device) {
    NSData *json=load(dir,@"effect-masks.json");
    NSArray *cases=json?[NSJSONSerialization JSONObjectWithData:json options:0 error:nil]:nil;
    if(cases.count!=5)return NO;
    for(NSDictionary *test in cases){
        NSError *error=nil;
        NSString *name=test[@"name"];
        NSUInteger w=[test[@"width"] unsignedIntegerValue],h=[test[@"height"] unsignedIntegerValue];
        NSUInteger pw=[test[@"pageWidth"] unsignedIntegerValue],ph=[test[@"pageHeight"] unsignedIntegerValue];
        NSData *mask=load(dir,test[@"file"]),*packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
        MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
            width:w height:h mipmapped:NO];
        desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
        id<MTLTexture> target=[device newTextureWithDescriptor:desc];
        if(!frame||!target||!packet||mask.length!=pw*ph*4||![frame upload:mask slot:1 width:pw height:ph worldColor:NO]||
           !stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error)||
           ![frame draw:packet target:target drawable:nil error:&error]){
            NSLog(@"%@ mask draw refused: %@",name,error);return NO;
        }
        NSData *first=[frame readback:target];
        if(first.length!=w*h*4)return NO;
        for(NSArray *probe in test[@"probes"]){
            NSUInteger x=[probe[0] unsignedIntValue],y=[probe[1] unsignedIntValue];
            if(x>=w||y>=h)return NO;
            const uint8_t *pixel=(const uint8_t *)first.bytes+4*(y*w+x);
            int tolerance=[probe[5] intValue];
            if(abs(pixel[2]-[probe[2] intValue])>tolerance||abs(pixel[1]-[probe[3] intValue])>tolerance||
               abs(pixel[0]-[probe[4] intValue])>tolerance||pixel[3]!=255){
                NSLog(@"%@ mask expected %@ read RGBA %u,%u,%u,%u",name,probe,pixel[2],pixel[1],pixel[0],pixel[3]);return NO;
            }
        }
        if([test[@"replacement"] boolValue]){
            // Only a resident mask is replaced. The unchanged command must
            // sample the new alpha image, not a cached old effect result.
            NSData *empty=load(dir,@"effect-mask-empty.rgba");
            if(![frame upload:empty slot:1 width:pw height:ph worldColor:NO]||
               ![frame draw:packet target:target drawable:nil error:&error])return NO;
            NSData *blank=[frame readback:target];
            if(blank.length!=first.length||[blank isEqual:first])return NO;
            const uint8_t *p=blank.bytes;
            for(NSUInteger i=0;i<blank.length;i+=4)if(p[i]||p[i+1]||p[i+2]||p[i+3]!=255)return NO;
            error=nil;
            if(![frame releasePage:1]||[frame draw:packet target:target drawable:nil error:&error]||error.code!=2||
               ![blank isEqual:[frame readback:target]])return NO;
            [frame releasePages];
            if(![frame upload:mask slot:1 width:pw height:ph worldColor:NO]||
               ![frame draw:packet target:target drawable:nil error:&error]||![first isEqual:[frame readback:target]])return NO;
        }
        if([test[@"world"] boolValue]){
            int64_t tick=frame.confirmedFrameId;
            if(tick<0||frame.residentMeshCount!=1)return NO;
            [frame releasePages];
            if(frame.confirmedFrameId!=-1||frame.residentMeshCount||
               ![frame upload:mask slot:1 width:pw height:ph worldColor:NO])return NO;
            NSString *recovery=[name stringByAppendingString:@".recover"];
            if(!stageMixedBatches(frame,dir,recovery,[test[@"recoveryBatches"] unsignedIntegerValue],&error)||
               ![frame draw:load(dir,[recovery stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
               ![first isEqual:[frame readback:target]]||frame.confirmedFrameId!=tick||frame.residentMeshCount!=1)return NO;
        }
        [frame releasePages];
        if(frame.confirmedFrameId!=-1||frame.residentMeshCount||frame.residentInstanceBytes)return NO;
    }
    printf("5 Metal alpha-mask frames: nearest alpha, affine transform, post-filter composite, resident replacement and E3DB recovery passed\n");
    return YES;
}

static BOOL checkComposableLighting(NSString *dir,id<MTLDevice> device) {
    NSData *json=load(dir,@"world-lighting-composable.json");
    NSArray *cases=json?[NSJSONSerialization JSONObjectWithData:json options:0 error:nil]:nil;
    NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];
    if (!frame || !target || cases.count!=4) return NO;
    NSMutableArray<NSData *> *images=[NSMutableArray array];
    for (NSDictionary *test in cases) {
        NSString *name=test[@"name"];
        NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        if (!packet || !stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error) ||
            ![frame draw:packet target:target drawable:nil error:&error]) {
            NSLog(@"%@ lighting failed: %@",name,error);return NO;
        }
        NSData *actual=[frame readback:target];
        if (actual.length!=144*96*4 || frame.instanceGroupCount!=1 || frame.instancedDrawCalls!=1 ||
            (images.count && (frame.wireGeometryBytes || frame.uploadedGeometryBytes || frame.uploadedInstanceBytes || frame.copiedInstanceBytes))) return NO;
        [images addObject:actual];
        if ([test[@"recover"] boolValue]) {
            int64_t tick=frame.confirmedFrameId;
            [frame releasePages];
            NSString *full=[name stringByAppendingString:@".recover"];
            if (!stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error) ||
                ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error] ||
                frame.confirmedFrameId!=tick || ![actual isEqual:[frame readback:target]]) return NO;
        }
    }
    const uint8_t *dark=images[0].bytes,*direct=images[1].bytes,*fog=images[2].bytes;
    size_t left=4*(48*144+51),right=4*(48*144+93);
    // A red directional fill and green point light illuminate the left panel.
    // Exponential blue fog changes only its opted-in pixels. The unlit panel
    // disables fog and stays identical through every lighting state.
    if (direct[left+2] <= dark[left+2]+10 || direct[left+1] <= dark[left+1]+10 ||
        fog[left] <= direct[left]+10 || memcmp(dark+right,direct+right,4) ||
        memcmp(direct+right,fog+right,4) || ![images[0] isEqual:images[3]]) return NO;
    printf("4 Metal composable lighting states: direct point/fill, per-draw fog, resident and zero stale-light return passed\n");
    return YES;
}

static BOOL checkComposableShadow(NSString *dir,id<MTLDevice> device) {
    NSData *json=load(dir,@"world-shadow-composable.json"), *alpha=load(dir,@"shadow-alpha.rgba");
    NSArray *cases=json?[NSJSONSerialization JSONObjectWithData:json options:0 error:nil]:nil;
    NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];
    if (!frame || !target || cases.count!=5 || alpha.length!=16 ||
        ![frame upload:alpha slot:1 width:2 height:2 worldColor:YES]) return NO;
    NSMutableArray<NSData *> *images=[NSMutableArray array];
    for(NSDictionary *test in cases) {
        NSString *name=test[@"name"];
        NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        if(!packet || !stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error) ||
           ![frame draw:packet target:target drawable:nil error:&error]) {
            NSLog(@"%@ shadow failed: %@",name,error);return NO;
        }
        NSData *actual=[frame readback:target];
        if(actual.length!=144*96*4 || frame.instanceGroupCount!=1 ||
           (images.count && (frame.wireGeometryBytes || frame.uploadedGeometryBytes ||
                             frame.uploadedInstanceBytes || frame.copiedInstanceBytes))) return NO;
        [images addObject:actual];
        if([test[@"recover"] boolValue]){
            int64_t tick=frame.confirmedFrameId;[frame releasePages];
            NSString *full=[name stringByAppendingString:@".recover"];
            if(![frame upload:alpha slot:1 width:2 height:2 worldColor:YES] ||
               !stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error) ||
               ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error] ||
               frame.confirmedFrameId!=tick || ![actual isEqual:[frame readback:target]])return NO;
        }
    }
    if(![images[0] isEqual:images[1]] || [images[2] isEqual:images[3]] ||
       ![images[2] isEqual:images[4]])return NO;
    const uint8_t *plain=images[2].bytes,*shadow=images[3].bytes;
    NSUInteger darker=0;
    for(NSUInteger i=0;i<144*96;i++)if((int)plain[i*4+1]>(int)shadow[i*4+1]+10)darker++;
    if(darker<16)return NO;
    printf("5 Metal composable shadow states: alpha-cutout shadow discard, visible caster, recovery and retirement passed (%lu darker pixels)\n",(unsigned long)darker);
    return YES;
}

static BOOL checkPbrMaps(NSString *dir,id<MTLDevice> device) {
    NSArray *cases=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-pbr-composable.json") options:0 error:nil];
    NSData *emission=load(dir,@"pbr-emission.rgba"), *replacement=load(dir,@"pbr-emission-replacement.rgba");
    NSData *occlusion=load(dir,@"pbr-occlusion.rgba");
    NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];
    if (!frame || !target || cases.count!=6 || emission.length!=4 || replacement.length!=4 || occlusion.length!=4 ||
        ![frame upload:emission slot:1 width:1 height:1 worldColor:YES worldData:NO] ||
        ![frame upload:occlusion slot:2 width:1 height:1 worldColor:NO worldData:YES]) return NO;
    NSMutableArray<NSData *> *images=[NSMutableArray array];
    for(NSDictionary *test in cases) {
        NSString *name=test[@"name"];
        NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        if ([name isEqualToString:@"pbr-mapped"]) {
            int64_t tick=frame.confirmedFrameId;
            NSUInteger meshes=frame.residentMeshCount,rows=frame.residentInstanceBytes;
            if (![frame upload:occlusion slot:2 width:1 height:1 worldColor:YES worldData:NO] ||
                [frame draw:packet target:target drawable:nil error:&error] || frame.confirmedFrameId!=tick ||
                ![images[0] isEqual:[frame readback:target]] ||
                ![frame upload:occlusion slot:2 width:1 height:1 worldColor:NO worldData:YES] ||
                ![frame upload:emission slot:1 width:1 height:1 worldColor:NO worldData:YES] ||
                [frame draw:packet target:target drawable:nil error:&error] || frame.confirmedFrameId!=tick ||
                frame.residentMeshCount!=meshes || frame.residentInstanceBytes!=rows ||
                ![frame upload:emission slot:1 width:1 height:1 worldColor:YES worldData:NO]) return NO;
            error=nil;
        }
        if ([test[@"replace"] boolValue]) {
            if (![frame upload:replacement slot:1 width:1 height:1 worldColor:YES worldData:NO]) return NO;
            emission=replacement;
        }
        if (!packet || !stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error) ||
            ![frame draw:packet target:target drawable:nil error:&error]) {
            NSLog(@"%@ map drawing refused: %@",name,error);return NO;
        }
        NSData *actual=[frame readback:target];
        if(actual.length!=144*96*4 || frame.instanceGroupCount!=1 || frame.instancedDrawCalls!=1 ||
           (images.count && (frame.wireGeometryBytes || frame.uploadedGeometryBytes ||
                             frame.uploadedInstanceBytes || frame.copiedInstanceBytes))) return NO;
        const uint8_t *pixels=actual.bytes;
        for(NSArray *probe in test[@"expected"]) {
            NSUInteger x=[probe[0] unsignedIntegerValue], y=[probe[1] unsignedIntegerValue], offset=(y*144+x)*4;
            for(NSUInteger c=0;c<3;c++) if(abs((int)pixels[offset+2-c]-[probe[c+2] intValue])>[probe[5] intValue]) {
                NSLog(@"%@ map probe (%lu,%lu) channel %lu actual %u expected %@",name,(unsigned long)x,(unsigned long)y,
                    (unsigned long)c,pixels[offset+2-c],probe[c+2]);return NO;
            }
            if(pixels[offset+3]!=255)return NO;
        }
        [images addObject:actual];
        if ([test[@"recover"] boolValue]) {
            int64_t tick=frame.confirmedFrameId;
            [frame releasePages];
            NSString *full=[name stringByAppendingString:@".recover"];
            if (![frame upload:emission slot:1 width:1 height:1 worldColor:YES worldData:NO] ||
                ![frame upload:occlusion slot:2 width:1 height:1 worldColor:NO worldData:YES] ||
                !stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error) ||
                ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error] ||
                frame.confirmedFrameId!=tick || ![actual isEqual:[frame readback:target]])return NO;
        }
    }
    if([images[0] isEqual:images[1]] || [images[1] isEqual:images[2]] || ![images[0] isEqual:images[3]] ||
       ![images[4] isEqual:images[5]])return NO; // Occlusion never attenuates direct light or emission.
    [frame releasePages];
    if(frame.residentMeshCount || frame.residentInstanceBytes || frame.confirmedFrameId!=-1)return NO;
    printf("6 Metal PBR map states: sRGB emission, linear ambient occlusion, direct-light parity, usage refusal, replacement and recovery passed\n");
    return YES;
}

// Exact raw versus compressed comparisons use independent native world roles.
static BOOL checkAstc(NSString *dir,id<MTLDevice> device) {
    NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MetalFrame *reference=[[MetalFrame alloc] initWithDevice:device error:&error];
    NSData *rgba=load(dir,@"astc-0.rgba");
    if (!frame || !reference || ![reference upload:rgba slot:1 width:256 height:256 worldColor:YES]) return NO;
    NSUInteger raw=reference.residentTexturePayloadBytes;
    NSUInteger charge=[frame uploadMaterial:rgba slot:1 width:256 height:256];
    if (![device supportsFamily:MTLGPUFamilyApple2]) return charge==raw && !frame.astcUploads;
    if (charge!=87408 || charge!=frame.residentTexturePayloadBytes || frame.astcUploads!=1 ||
        frame.astcBytes!=charge || frame.astcRgbaBytes!=raw || frame.astcCandidates!=1) return NO;

    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];
    NSData *packet=load(dir,@"astc.bin"), *expected=nil;
    for (MetalFrame *renderer in @[reference,frame]) {
        if (!target || !stageMixedBatches(renderer,dir,@"astc",1,&error) ||
            ![renderer draw:packet target:target drawable:nil error:&error]) return NO;
        NSData *image=[renderer readback:target];
        if (image.length!=144*96*4) return NO;
        const uint8_t *a=image.bytes, *b=expected.bytes;
        // Linear checker average .5 through the shared ACES fit gives sRGB 206.
        if (abs((int)a[4*(48*144+72)]-206)>2) {
            NSLog(@"Unexpected checkerboard mip value %u",a[4*(48*144+72)]);return NO;
        }
        if (expected) for (NSUInteger i=0;i<image.length;i++) if (abs((int)a[i]-b[i])>2) return NO;
        expected=image;
    }
    if ([frame draw:load(dir,@"etc2-forged-hud.bin") target:target drawable:nil error:&error]) return NO;
    // Incorrect pixel bytes, truncation, same-length corruption and non-opaque
    // sources must each take the ordinary path even on a capable Apple GPU.
    NSMutableData *changed=[rgba mutableCopy];
    ((uint8_t *)changed.mutableBytes)[0]^=1;
    for (NSData *fallback in @[changed,load(dir,@"astc-1.rgba"),load(dir,@"astc-2.rgba"),load(dir,@"astc-3.rgba")]) {
        if ([frame uploadMaterial:fallback slot:1 width:256 height:256]!=raw ||
            frame.residentTexturePayloadBytes!=raw || frame.astcUploads!=1) return NO;
    }
    if ([frame uploadMaterial:load(dir,@"astc-reduced.rgba") slot:1 width:128 height:128]!=21872 ||
        frame.astcUploads!=2 || [frame uploadMaterial:load(dir,@"astc-shared.rgba") slot:1 width:128 height:128]!=21872 ||
        frame.astcUploads!=3 || [frame uploadMaterial:load(dir,@"astc-corrupt-tail.rgba") slot:1 width:128 height:128]!=87380 ||
        frame.astcUploads!=3 || ![frame releasePage:1] || frame.residentTexturePayloadBytes) return NO;
    if ([frame uploadMaterial:rgba slot:1 width:256 height:256]!=charge ||
        [frame uploadMaterial:rgba slot:1 width:255 height:256] || frame.residentTexturePayloadBytes!=charge) return NO;
    [frame releasePages];
    if (frame.residentTexturePayloadBytes) return NO;
    printf("Metal ASTC 4x4 %lu -> %lu bytes, sRGB mip pixels, integrity fallback, HUD exclusion and release passed\n",
        (unsigned long)raw,(unsigned long)charge);
    return YES;
}

static BOOL checkCompressedEtc2(NSString *dir,id<MTLDevice> device) {
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-etc2.json") options:0 error:nil];
    NSUInteger size=[manifest[@"size"] unsignedIntegerValue],payload=[manifest[@"compressedPayloadBytes"] unsignedIntegerValue];
    if(size!=256 || payload!=87408)return NO;
    NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];
    NSData *first=load(dir,@"etc2-first.rgba"),*etc2=load(dir,@"etc2-first.ecp");
    if(!frame||!target||first.length!=size*size*4||etc2.length!=payload+20||
       ![frame upload:first slot:1 width:size height:size worldColor:YES worldData:YES])return NO;
    NSUInteger rgbaCharge=frame.residentTexturePayloadBytes;
    if(![MetalFrame supportsCompressedEtc2:device]){
        if([frame uploadEtc2:etc2 slot:1]||frame.residentTexturePayloadBytes!=rgbaCharge)return NO;
        printf("Metal ETC2 unsupported on this device; RGBA fallback retained (no compressed pixel claim)\n");return YES;
    }
    NSMutableDictionary<NSString *,NSData *> *images=[NSMutableDictionary dictionary];
    for(NSDictionary *row in manifest[@"cases"]){
        NSString *name=row[@"name"];NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]),*page=load(dir,row[@"file"]);
        BOOL compressed=[row[@"compressed"] boolValue];
        if([name isEqualToString:@"etc2-compressed"]){
            int64_t oldTick=frame.confirmedFrameId;
            for(NSString *role in @[@"color",@"data"]){
                NSData *part=load(dir,[NSString stringWithFormat:@"etc2-first-%@.ecp",role]);
                if(![frame uploadEtc2:part slot:1]||frame.residentTexturePayloadBytes!=payload||
                   [frame draw:packet target:target drawable:nil error:&error]||frame.confirmedFrameId!=oldTick)return NO;
            }
        }
        BOOL admitted=compressed?[frame uploadEtc2:page slot:1]:[frame upload:page slot:1 width:size height:size worldColor:YES worldData:YES];
        NSUInteger charge=compressed?2*payload:rgbaCharge;
        if(!admitted||frame.residentTexturePayloadBytes!=charge||!packet)return NO;
        if(compressed && ([frame uploadEtc2:[page subdataWithRange:NSMakeRange(0,page.length-1)] slot:1]||
           frame.residentTexturePayloadBytes!=charge))return NO;
        if(!stageMixedBatches(frame,dir,name,[row[@"batches"] unsignedIntegerValue],&error)||
           ![frame draw:packet target:target drawable:nil error:&error]){NSLog(@"%@ ETC2 drawing refused: %@",name,error);return NO;}
        NSData *actual=[frame readback:target];
        if(actual.length!=144*96*4)return NO;
        images[name]=actual;
        NSString *reference=row[@"compareTo"];
        if(reference){
            NSData *raw=images[reference];const uint8_t *a=actual.bytes,*b=raw.bytes;
            if(raw.length!=actual.length)return NO;
            for(NSUInteger i=0;i<actual.length;i++)if(abs((int)a[i]-(int)b[i])>1){
                NSLog(@"%@ ETC2 differs from RGBA at byte %lu: %u vs %u",name,(unsigned long)i,a[i],b[i]);return NO;
            }
        }
        if(compressed){
            MetalFrame *fresh=[[MetalFrame alloc] initWithDevice:device error:&error];
            NSString *full=[name stringByAppendingString:@".recover"];
            if(!fresh||![fresh uploadEtc2:page slot:1]||
               !stageMixedBatches(fresh,dir,full,[row[@"recoveryBatches"] unsignedIntegerValue],&error)||
               ![fresh draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
               ![actual isEqual:[fresh readback:target]]||![fresh releasePage:1]||fresh.residentTexturePayloadBytes)return NO;
        }
    }
    NSData *complete=load(dir,@"etc2-full.ecp"),*reduced=load(dir,@"etc2-reduced.ecp");
    NSUInteger completeCharge=2*(1024*1024+512*512+payload);
    if(![frame uploadEtc2:complete slot:1]||frame.residentTexturePayloadBytes!=completeCharge||
       ![frame uploadEtc2:reduced slot:1]||frame.residentTexturePayloadBytes!=2*payload||
       [frame uploadEtc2:[complete subdataWithRange:NSMakeRange(0,complete.length-1)] slot:1]||
       frame.residentTexturePayloadBytes!=2*payload||
       ![frame uploadEtc2:complete slot:1]||frame.residentTexturePayloadBytes!=completeCharge)return NO;
    printf("Metal ETC2 dual-role texture payload %lu -> %lu -> %lu bytes, refused replacement kept both roles\n",
           (unsigned long)completeCharge,(unsigned long)(2*payload),(unsigned long)frame.residentTexturePayloadBytes);
    NSData *base=images[@"etc2-raw"],*replacement=images[@"etc2-new-raw"],*cutout=images[@"etc2-low-alpha"];
    if([base isEqual:replacement]||[base isEqual:cutout])return NO;
    if(![frame uploadEtc2:etc2 slot:1]||
       [frame draw:load(dir,@"etc2-forged-hud.bin") target:target drawable:nil error:&error]||
       ![frame releasePage:1]||frame.residentTexturePayloadBytes)return NO;
    [frame releasePages];
    if(frame.residentMeshCount||frame.confirmedFrameId!=-1)return NO;
    printf("7 Metal ETC2/RGBA states: role checks, replacement, alpha cutout, HUD refusal, exact recovery and release passed\n");return YES;
}

static BOOL checkComposableParticles(NSString *dir,id<MTLDevice> device) {
    NSData *json=load(dir,@"world-particles-composable.json");
    NSArray *cases=json?[NSJSONSerialization JSONObjectWithData:json options:0 error:nil]:nil;
    NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];
    if(!frame||!target||cases.count!=3)return NO;
    size_t tested=0;
    for(NSDictionary *test in cases) {
        NSString *name=test[@"name"];
        NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        if(!packet||!stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error)||
            ![frame draw:packet target:target drawable:nil error:&error]){
            NSLog(@"%@ particle case failed: %@",name,error);return NO;
        }
        NSData *actual=[frame readback:target];
        if(actual.length!=144*96*4||frame.instanceGroupCount!=1||frame.instancedDrawCalls!=1||
            frame.uploadedInstanceBytes!=[test[@"upload"] unsignedIntegerValue]||
            (tested && (frame.wireGeometryBytes||frame.uploadedGeometryBytes)))return NO;
        for(NSArray *probe in test[@"probes"]){
            NSUInteger x=[probe[0] unsignedIntegerValue],y=[probe[1] unsignedIntegerValue];
            if(x>=144||y>=96)return NO;
            const uint8_t *pixel=(const uint8_t *)actual.bytes+4*(y*144+x);
            int tolerance=[probe[5] intValue];
            if(abs(pixel[2]-[probe[2] intValue])>tolerance||abs(pixel[1]-[probe[3] intValue])>tolerance||
                abs(pixel[0]-[probe[4] intValue])>tolerance||pixel[3]!=255){
                NSLog(@"%@ particle expected %@ got RGBA %u %u %u %u",name,probe,pixel[2],pixel[1],pixel[0],pixel[3]);return NO;
            }
            tested++;
        }
        if([test[@"recover"] boolValue]){
            int64_t tick=frame.confirmedFrameId;[frame releasePages];
            NSString *full=[name stringByAppendingString:@".recover"];
            if(!stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error)||
                ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
                frame.confirmedFrameId!=tick||![actual isEqual:[frame readback:target]])return NO;
        }
    }
    [frame releasePages];
    if(frame.residentMeshCount||frame.residentInstanceBytes||frame.confirmedFrameId!=-1)return NO;
    printf("3 Metal composable particle states, %zu probes: additive alpha, ordinary blend order, depth, color/matrix deltas and recovery passed\n",tested);
    return YES;
}

static BOOL checkReflection(NSString *dir,id<MTLDevice> device) {
    NSArray *cases=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-reflection-composable.json") options:0 error:nil];
    NSData *emission=load(dir,@"reflection-emission.rgba");
    NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];
    if(!frame || !target || cases.count!=5 || emission.length!=4 ||
       ![frame upload:emission slot:1 width:1 height:1 worldColor:YES])return NO;
    NSMutableArray<NSData *> *images=[NSMutableArray array];
    for(NSDictionary *record in cases) {
        NSString *name=record[@"name"];
        NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        if(!packet || !stageMixedBatches(frame,dir,name,[record[@"batches"] unsignedIntegerValue],&error) ||
           ![frame draw:packet target:target drawable:nil error:&error]) {
            NSLog(@"%@ reflection refused: %@",name,error);return NO;
        }
        NSData *actual=[frame readback:target];
        if(actual.length!=144*96*4 || !frame.instanceGroupCount)return NO;
        if([name isEqualToString:@"mirror-reuse"] && (frame.wireGeometryBytes || frame.uploadedGeometryBytes ||
             frame.uploadedInstanceBytes || frame.copiedInstanceBytes))return NO;
        [images addObject:actual];
        if([record[@"recover"] boolValue]) {
            int64_t tick=frame.confirmedFrameId;[frame releasePages];
            NSString *full=[name stringByAppendingString:@".recover"];
            if(![frame upload:emission slot:1 width:1 height:1 worldColor:YES] ||
               !stageMixedBatches(frame,dir,full,[record[@"recoveryBatches"] unsignedIntegerValue],&error) ||
               ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error] ||
               frame.confirmedFrameId!=tick || ![actual isEqual:[frame readback:target]])return NO;
        }
    }
    if([images[0] isEqual:images[1]] || ![images[1] isEqual:images[2]] ||
       ![images[0] isEqual:images[3]] || ![images[1] isEqual:images[4]])return NO;
    const uint8_t *off=images[0].bytes,*on=images[1].bytes;
    NSUInteger changed=0;
    for(NSUInteger i=0;i<144*96;i++)if(memcmp(off+i*4,on+i*4,4))++changed;
    if(changed<16)return NO;
    [frame releasePages];
    if(frame.residentMeshCount || frame.residentInstanceBytes || frame.confirmedFrameId!=-1)return NO;
    printf("5 Metal composable reflection states: resident instance/map composition, reuse, retirement and recovery passed (%lu changed pixels)\n",(unsigned long)changed);
    return YES;
}

static BOOL checkHdrPost(NSString *dir,id<MTLDevice> device) {
    NSArray *cases=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-post-composable.json") options:0 error:nil];
    NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *(^targetDescriptor)(NSUInteger,NSUInteger)=^MTLTextureDescriptor *(NSUInteger width,NSUInteger height){
        MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
            width:width height:height mipmapped:NO];
        desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;return desc;
    };
    id<MTLTexture> target=[device newTextureWithDescriptor:targetDescriptor(144,96)];
    if(!frame || !target || cases.count!=9)return NO;
    NSMutableArray<NSData *> *images=[NSMutableArray new];
    for(NSDictionary *test in cases){
        NSString *name=test[@"name"];
        BOOL resized=[test[@"resized"] boolValue];
        if(resized)target=[device newTextureWithDescriptor:targetDescriptor(96,64)];
        NSUInteger before=frame.postTargetAllocations;
        NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        if(!target || !packet || !stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error) ||
           ![frame draw:packet target:target drawable:nil error:&error]){
            NSLog(@"%@ post draw refused: %@",name,error);return NO;
        }
        NSData *actual=[frame readback:target];
        if(actual.length!=target.width*target.height*4 || frame.instanceGroupCount!=1 || frame.instancedDrawCalls!=1 ||
           frame.postTargetCount!=[test[@"targets"] unsignedIntegerValue] ||
           frame.postTargetAllocations-before!=[test[@"allocationDelta"] unsignedIntegerValue] ||
           (images.count && (frame.wireGeometryBytes || frame.uploadedGeometryBytes ||
                             frame.uploadedInstanceBytes || frame.copiedInstanceBytes)))return NO;
        const uint8_t *pixels=actual.bytes;
        for(NSArray *probe in test[@"expected"]){
            NSUInteger offset=([probe[1] unsignedIntegerValue]*target.width+[probe[0] unsignedIntegerValue])*4;
            for(NSUInteger c=0;c<3;c++)if(abs((int)pixels[offset+2-c]-[probe[c+2] intValue])>[probe[5] intValue]){
                NSLog(@"%@ post probe mismatch channel %lu: %u vs %@",name,(unsigned long)c,pixels[offset+2-c],probe[c+2]);return NO;
            }
        }
        // The same EGR6 color matrix HUD is drawn after the resolve, never graded or bloomed.
        NSUInteger hx=resized?5:8,hy=resized?5:8,offset=(hy*target.width+hx)*4;
        if(pixels[offset]!=255 || pixels[offset+1]!=0 || pixels[offset+2]!=0 || pixels[offset+3]!=255)return NO;
        [images addObject:actual];
        if([test[@"recover"] boolValue]){
            int64_t tick=frame.confirmedFrameId;[frame releasePages];
            NSString *full=[name stringByAppendingString:@".recover"];
            if(frame.postTargetCount || frame.residentMeshCount ||
               !stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error) ||
               ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error] ||
               frame.confirmedFrameId!=tick || ![actual isEqual:[frame readback:target]])return NO;
        }
    }
    if([images[0] isEqual:images[1]] || [images[1] isEqual:images[2]] ||
       [images[1] isEqual:images[3]] || ![images[4] isEqual:images[5]] ||
       ![images[0] isEqual:images[6]] || ![images[4] isEqual:images[7]])return NO;
    // Detect a real off-object bloom halo on formerly black right-hand pixels,
    // well away from the one-pixel edge-smoothing neighborhood.
    const uint8_t *plain=images[3].bytes,*bloom=images[4].bytes;
    NSUInteger brightened=0;
    for(NSUInteger y=36;y<60;y++)for(NSUInteger x=104;x<116;x++){
        NSUInteger at=(y*144+x)*4;
        if(plain[at+1]==0 && bloom[at+1]>10)brightened++;
    }
    if(brightened<4)return NO;
    [frame releasePages];if(frame.postTargetCount || frame.residentMeshCount || frame.confirmedFrameId!=-1)return NO;
    printf("9 scene-linear Metal post states: normal/additive HDR, grade, bloom, unaffected HUD, steady targets, resize and recovery passed\n");
    return YES;
}

static BOOL checkComposableSamplers(NSString *dir,id<MTLDevice> device) {
    NSArray *cases=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-samplers-composable.json") options:0 error:nil];
    NSData *atlas=load(dir,@"sampler-atlas.rgba");NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];
    if(!frame||!target||cases.count!=3||atlas.length!=8||![frame upload:atlas slot:1 width:2 height:1 worldColor:YES worldData:YES])return NO;
    size_t probes=0;
    for(NSDictionary *test in cases){
        NSString *name=test[@"name"];
        if(!stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error)||
            ![frame draw:load(dir,[name stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]) {
            NSLog(@"%@ sampler failed: %@",name,error);return NO;
        }
        NSData *image=[frame readback:target];
        if(image.length!=144*96*4 || (probes && (frame.wireGeometryBytes || frame.uploadedGeometryBytes)))return NO;
        for(NSArray *probe in test[@"probes"]){
            NSUInteger x=[probe[0] unsignedIntegerValue],y=[probe[1] unsignedIntegerValue];
            if(x>=144||y>=96)return NO;
            const uint8_t *p=(const uint8_t *)image.bytes+4*(y*144+x);
            int tolerance=[probe[5] intValue];
            if(abs(p[2]-[probe[2] intValue])>tolerance || abs(p[1]-[probe[3] intValue])>tolerance ||
                abs(p[0]-[probe[4] intValue])>tolerance || p[3]!=255){
                NSLog(@"%@ sampler expected %@ got RGBA %u %u %u %u",name,probe,p[2],p[1],p[0],p[3]);return NO;
            }
            probes++;
        }
        if([test[@"recover"] boolValue]){
            int64_t tick=frame.confirmedFrameId;[frame releasePages];
            NSString *full=[name stringByAppendingString:@".recover"];
            if(![frame upload:atlas slot:1 width:2 height:1 worldColor:YES worldData:YES] ||
                !stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error) ||
                ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error] ||
                frame.confirmedFrameId!=tick || ![image isEqual:[frame readback:target]])return NO;
        }
    }
    [frame releasePages];
    if(frame.residentMeshCount||frame.residentInstanceBytes)return NO;
    printf("3 Metal composable sampler states, %zu probes: per-use address/filter state, anisotropy, defaults, residency and recovery passed\n",probes);
    return YES;
}

static BOOL checkComposedPipeline(NSString *dir,id<MTLDevice> device) {
    NSArray *cases=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-composed-pipeline.json") options:0 error:nil];
    NSError *error=nil;MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];NSData *atlas=load(dir,@"composed-pipeline-atlas.rgba");
    if(cases.count!=3||!frame||!target||atlas.length!=8||![frame upload:atlas slot:1 width:2 height:1 worldColor:YES])return NO;
    NSMutableArray<NSData *> *images=[NSMutableArray new];
    for(NSDictionary *record in cases){
        NSString *name=record[@"name"];NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        if(!packet||!stageMixedBatches(frame,dir,name,[record[@"batches"] unsignedIntegerValue],&error)||
           ![frame draw:packet target:target drawable:nil error:&error]){NSLog(@"%@ combined pipeline: %@",name,error);return NO;}
        NSData *actual=[frame readback:target];if(actual.length!=144*96*4||frame.instanceGroupCount!=2||frame.postTargetCount!=5)return NO;
        const uint8_t *p=actual.bytes;size_t at=(8*144+8)*4;
        if(p[at]!=255||p[at+1]!=0||p[at+2]!=0||p[at+3]!=255)return NO;
        if(images.count&&(frame.wireGeometryBytes||frame.uploadedGeometryBytes))return NO;
        [images addObject:actual];
        if([record[@"recover"] boolValue]){
            int64_t tick=frame.confirmedFrameId;[frame releasePages];NSString *full=[name stringByAppendingString:@".recover"];
            if(![frame upload:atlas slot:1 width:2 height:1 worldColor:YES]||
               !stageMixedBatches(frame,dir,full,[record[@"recoveryBatches"] unsignedIntegerValue],&error)||
               ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
               frame.confirmedFrameId!=tick||![actual isEqual:[frame readback:target]])return NO;
        }
    }
    if(![images[0] isEqual:images[1]]||[images[1] isEqual:images[2]])return NO;
    [frame releasePages];if(frame.postTargetCount||frame.residentMeshCount||frame.residentInstanceBytes)return NO;
    printf("3 combined Metal states: LIT1 REF1 MAT1 PST1 SMP1, two instance groups, unchanged EGR6 HUD, reuse and recovery passed\n");return YES;
}

static BOOL checkComposableTransparency(NSString *dir,id<MTLDevice> device) {
    NSData *json=load(dir,@"world-transparency-composable.json");
    NSArray *cases=json?[NSJSONSerialization JSONObjectWithData:json options:0 error:nil]:nil;
    NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];
    if(!frame||!target||cases.count!=5)return NO;
    size_t tested=0;
    for(NSDictionary *test in cases) {
        NSString *name=test[@"name"];
        NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        if(!packet||!stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error)||
            ![frame draw:packet target:target drawable:nil error:&error]){
            NSLog(@"%@ advanced transparency case failed: %@",name,error);return NO;
        }
        NSData *actual=[frame readback:target];
        if(actual.length!=144*96*4||frame.instanceGroupCount!=1||frame.instancedDrawCalls!=1||
            frame.uploadedInstanceBytes!=[test[@"upload"] unsignedIntegerValue]||
            (tested && (frame.wireGeometryBytes||frame.uploadedGeometryBytes)))return NO;
        for(NSArray *probe in test[@"probes"]){
            NSUInteger x=[probe[0] unsignedIntegerValue],y=[probe[1] unsignedIntegerValue];
            if(x>=144||y>=96)return NO;
            const uint8_t *pixel=(const uint8_t *)actual.bytes+4*(y*144+x);
            int tolerance=[probe[5] intValue];
            if(abs(pixel[2]-[probe[2] intValue])>tolerance||abs(pixel[1]-[probe[3] intValue])>tolerance||
                abs(pixel[0]-[probe[4] intValue])>tolerance||pixel[3]!=255){
                NSLog(@"%@ advanced transparency expected %@ got RGBA %u %u %u %u",name,probe,pixel[2],pixel[1],pixel[0],pixel[3]);return NO;
            }
            tested++;
        }
        if([test[@"recover"] boolValue]){
            int64_t tick=frame.confirmedFrameId;[frame releasePages];
            NSString *full=[name stringByAppendingString:@".recover"];
            if(!stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error)||
                ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
                frame.confirmedFrameId!=tick||![actual isEqual:[frame readback:target]])return NO;
        }
    }
    [frame releasePages];
    if(frame.residentMeshCount||frame.residentInstanceBytes||frame.confirmedFrameId!=-1)return NO;
    printf("5 Metal advanced transparency states, %zu probes: normal/additive HDR groups, depth switches, opaque return and recovery passed\n",tested);
    return YES;
}


static BOOL checkTiledLights(NSString *dir,id<MTLDevice> device) {
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-tiled-lights-composable.json") options:0 error:nil];
    NSUInteger w=[manifest[@"width"] unsignedIntegerValue],h=[manifest[@"height"] unsignedIntegerValue];
    NSArray *suites=manifest[@"suites"];if(w!=145||h!=97||suites.count!=2)return NO;
    NSUInteger checked=0;
    for(NSArray *suite in suites) {
        NSError *error=nil;MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
        MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB width:w height:h mipmapped:NO];
        desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
        id<MTLTexture> target=[device newTextureWithDescriptor:desc];NSMutableDictionary<NSString *,NSData *> *images=[NSMutableDictionary new];
        if(!frame||!target)return NO;
        for(NSDictionary *record in suite){
            NSString *name=record[@"name"];NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
            if(!packet||!stageMixedBatches(frame,dir,name,[record[@"batches"] unsignedIntegerValue],&error)||![frame draw:packet target:target drawable:nil error:&error]){NSLog(@"%@ tiled light refused: %@",name,error);return NO;}
            NSData *actual=[frame readback:target];if(actual.length!=w*h*4||(images.count&&(frame.wireGeometryBytes||frame.uploadedGeometryBytes)))return NO;
            NSString *same=record[@"compareTo"],*different=record[@"differenceFrom"];
            if(same){NSData *old=images[same];if(old.length!=actual.length)return NO;
                const uint8_t *a=actual.bytes,*b=old.bytes;for(NSUInteger i=0;i<actual.length;i++)if(abs(a[i]-b[i])>1){NSLog(@"%@ differs from direct/mirror equivalent: %lu",name,(unsigned long)i);return NO;}}
            if(different){NSData *old=images[different];if(old.length!=actual.length)return NO;const uint8_t *a=actual.bytes,*b=old.bytes;NSUInteger changed=0;
                for(NSUInteger i=0;i<actual.length;i+=4)if(abs(a[i]-b[i])+abs(a[i+1]-b[i+1])+abs(a[i+2]-b[i+2])>3)changed++;
                if(changed<16)return NO;}
            images[name]=actual;checked++;
            if([record[@"recover"] boolValue]){int64_t tick=frame.confirmedFrameId;[frame releasePages];NSString *full=[name stringByAppendingString:@".recover"];
                if(!stageMixedBatches(frame,dir,full,[record[@"recoveryBatches"] unsignedIntegerValue],&error)||![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||frame.confirmedFrameId!=tick||![actual isEqual:[frame readback:target]])return NO;}
        }
        [frame releasePages];if(frame.residentMeshCount||frame.residentInstanceBytes||frame.confirmedFrameId!=-1)return NO;
    }
    if(checked!=10)return NO;
    printf("10 Metal tiled point states: direct equivalence, partial tiles, independent mirror lists, recovery and retirement passed\n");return YES;
}


static BOOL checkDepthPost(NSString *dir,id<MTLDevice> device) {
    NSArray *cases=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-depth-post-composable.json") options:0 error:nil];
    NSError *error=nil;MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];if(cases.count!=6||!frame||!target)return NO;
    NSMutableArray<NSData *> *images=[NSMutableArray new];
    for(NSDictionary *record in cases){
        NSString *name=record[@"name"];NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        if([record[@"custom"] boolValue]){
            if([name isEqualToString:@"depth-custom"]){if([frame draw:packet target:target drawable:nil error:&error])return NO;}
            continue; // The next ordinary checkpoint must recover after this explicit refusal.
        }
        BOOL reset=[name isEqualToString:@"depth-disabled"];
        NSString *stem=reset?[name stringByAppendingString:@".recover"]:name;
        if(reset){[frame releasePages];packet=load(dir,[stem stringByAppendingPathExtension:@"bin"]);}
        if(!packet||!stageMixedBatches(frame,dir,stem,[record[reset?@"recoveryBatches":@"batches"] unsignedIntegerValue],&error)||
           ![frame draw:packet target:target drawable:nil error:&error]){NSLog(@"%@ depth post: %@",name,error);return NO;}
        NSData *actual=[frame readback:target];if(actual.length!=144*96*4||frame.postTargetCount!=[record[@"targets"] unsignedIntegerValue])return NO;
        const uint8_t *p=actual.bytes;size_t at=(8*144+8)*4;if(p[at]!=255||p[at+1]!=0||p[at+2]!=0||p[at+3]!=255)return NO;
        if(images.count&&!reset&&(frame.wireGeometryBytes||frame.uploadedGeometryBytes))return NO;
        [images addObject:actual];
        if([record[@"recover"] boolValue]&&!reset){int64_t tick=frame.confirmedFrameId;[frame releasePages];NSString *full=[name stringByAppendingString:@".recover"];
          if(!stageMixedBatches(frame,dir,full,[record[@"recoveryBatches"] unsignedIntegerValue],&error)||
             ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
             frame.confirmedFrameId!=tick||![actual isEqual:[frame readback:target]])return NO;}
    }
    if(images.count!=4||![images[1] isEqual:images[2]]||![images[0] isEqual:images[3]])return NO;
    NSUInteger darker=0;const uint8_t *off=images[0].bytes,*on=images[1].bytes;
    for(NSUInteger i=0;i<144*96;i++)if(off[4*i+1]>on[4*i+1]+2)darker++;
    if(darker<8)return NO;
    [frame releasePages];if(frame.postTargetCount||frame.residentMeshCount)return NO;
    printf("Metal depth SSAO: %lu contact pixels, steady reuse, recovery and explicit GLSL refusal passed\n",(unsigned long)darker);return YES;
}


static BOOL checkLargeInstances(NSString *dir,id<MTLDevice> device) {
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-large-instance.json") options:0 error:nil];
    NSUInteger w=[manifest[@"width"] unsignedIntegerValue],h=[manifest[@"height"] unsignedIntegerValue],count=[manifest[@"count"] unsignedIntegerValue];
    NSArray *cases=manifest[@"cases"];
    if(w!=144||h!=96||count!=4097||cases.count!=2)return NO;
    NSError *error=nil;MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB width:w height:h mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];NSUInteger index=0;
    if(!frame||!target)return NO;
    for(NSDictionary *record in cases){
        NSString *name=record[@"name"];
        if(!stageMixedBatches(frame,dir,name,[record[@"batches"] unsignedIntegerValue],&error)||
            ![frame draw:load(dir,[name stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]){NSLog(@"Large group %@ refused: %@",name,error);return NO;}
        NSData *actual=[frame readback:target];
        if(actual.length!=w*h*4||frame.instanceGroupCount!=1||frame.residentInstanceBytes!=count*80||
            frame.uploadedInstanceBytes!=[record[@"upload"] unsignedIntegerValue]||
            (index&&(frame.wireGeometryBytes||frame.uploadedGeometryBytes)))return NO;
        const uint8_t *center=(const uint8_t *)actual.bytes+4*((h/2)*w+w/2);
        if(center[3]!=255||center[0]>2||(index?(center[1]<220||center[2]>2):(center[2]<220||center[1]>2)))return NO;
        if(index){
            int64_t tick=frame.confirmedFrameId;[frame releasePages];NSString *full=[name stringByAppendingString:@".recover"];
            if(!stageMixedBatches(frame,dir,full,[record[@"recoveryBatches"] unsignedIntegerValue],&error)||
                ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
                frame.confirmedFrameId!=tick||![actual isEqual:[frame readback:target]])return NO;
        }
        index++;
    }
    [frame releasePages];if(frame.residentMeshCount||frame.residentInstanceBytes||frame.confirmedFrameId!=-1)return NO;
    printf("Metal v12 large HDR instance group: 4097 rows, single color delta, pixel recovery and retirement passed\n");return YES;
}

// E3G2 admits each whole original mesh only after all ordered fragments.
static BOOL checkSegmentedGeometry(NSString *dir,id<MTLDevice> device) {
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-segmented.json") options:0 error:nil];
    NSArray *series=manifest[@"series"];if(series.count!=2||egret_world3d_segmented_geometry_version()!=1)return NO;
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:144 height:96 mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];if(!target)return NO;
    NSMutableDictionary<NSString*,NSData*> *baseline=[NSMutableDictionary dictionary];
    for(NSDictionary *row in series){
        BOOL segmented=[row[@"large"] boolValue];
        NSArray *cases=row[@"cases"],*batches=row[@"initial"];
        NSUInteger payload=[row[@"geometryPayloadBytes"] unsignedIntegerValue],largest=[row[@"largestMeshBytes"] unsignedIntegerValue];
        if(cases.count!=2||(segmented&&(payload<=54000000||payload>64*1024*1024||largest>16*1024*1024||batches.count>128)))return NO;
        NSError *error=nil;MetalFrame *frame=[[MetalFrame alloc]initWithDevice:device error:&error];if(!frame)return NO;
        for(NSDictionary *batch in batches) @autoreleasepool {
            NSData *data=load(dir,batch[@"file"]);
            if(!data||data.length>2*1024*1024||![frame stageBatch:data error:&error]||frame.residentMeshCount)return NO;
        }
        if(frame.stagedGeometryPayloadBytes!=payload||frame.geometryAssemblyPeakBytes!=largest)return NO;
        NSString *initial=cases[0][@"name"],*motion=cases[1][@"name"];
        NSData *packet=load(dir,[initial stringByAppendingPathExtension:@"bin"]);
        if(![frame draw:packet target:target drawable:nil error:&error]||frame.residentMeshCount!=5||
           frame.stagedGeometryPayloadBytes||frame.instanceGroupCount!=1||frame.instancedDrawCalls!=1)return NO;
        NSData *first=[frame readback:target];if(first.length!=144*96*4)return NO;
        if(segmented&&![first isEqual:baseline[@"initial"]])return NO;
        if(!segmented)baseline[@"initial"]=first;
        packet=load(dir,[motion stringByAppendingPathExtension:@"bin"]);
        if(segmented){
            NSMutableData *incomplete=[load(dir,batches[0][@"file"]) mutableCopy];
            uint32_t tick=2;[incomplete replaceBytesInRange:NSMakeRange(4,4) withBytes:&tick];
            NSMutableData *claimed=[packet mutableCopy];uint32_t n=(uint32_t)batches.count;
            [claimed replaceBytesInRange:NSMakeRange(168,4) withBytes:&n];
            if(![frame stageBatch:incomplete error:&error]||[frame draw:claimed target:target drawable:nil error:&error]||
               frame.confirmedFrameId!=1||frame.stagedGeometryPayloadBytes||frame.residentMeshCount!=5||
               ![first isEqual:[frame readback:target]])return NO;
        }
        if(![frame draw:packet target:target drawable:nil error:&error]||
           frame.wireGeometryBytes||frame.uploadedGeometryBytes||frame.residentMeshCount!=5)return NO;
        NSData *next=[frame readback:target];
        if(next.length!=first.length||[next isEqual:first]||(segmented&&![next isEqual:baseline[@"motion"]]))return NO;
        if(!segmented)baseline[@"motion"]=next;
        // Recovery changes only the packet target ID. The fixture generator
        // checks each recovered wire packet against its immutable initial body.
        [frame releasePages];if(frame.residentMeshCount||frame.confirmedFrameId!=-1)return NO;
        for(NSDictionary *batch in batches) @autoreleasepool {
            NSMutableData *data=[load(dir,batch[@"file"]) mutableCopy];
            uint32_t tick=2;[data replaceBytesInRange:NSMakeRange(4,4) withBytes:&tick];
            if(![frame stageBatch:data error:&error])return NO;
        }
        if(frame.stagedGeometryPayloadBytes!=payload||
           ![frame draw:load(dir,[motion stringByAppendingString:@".recover.bin"]) target:target drawable:nil error:&error]||
           frame.confirmedFrameId!=2||![next isEqual:[frame readback:target]])return NO;
        [frame releasePages];if(frame.residentMeshCount||frame.residentInstanceBytes||frame.stagedGeometryPayloadBytes)return NO;
    }
    printf("Metal 54MB segmented mesh fixture: five original geometries, skin/instances, exact control, partial refusal and fresh recovery passed\n");
    return YES;
}

static BOOL uploadIblPage(MetalFrame *frame,NSString *dir,NSDictionary *page,BOOL wrongRole) {
    BOOL color=[page[@"worldColor"] boolValue],data=[page[@"worldData"] boolValue];
    return [frame upload:load(dir,page[@"file"]) slot:[page[@"slot"] unsignedIntegerValue]
        width:[page[@"width"] unsignedIntegerValue] height:[page[@"height"] unsignedIntegerValue]
        worldColor:wrongRole?!color:color worldData:wrongRole?!data:data];
}

static NSUInteger iblPageCharge(NSArray<NSDictionary *> *pages) {
    NSUInteger total=0;
    for(NSDictionary *page in pages){
        NSUInteger width=[page[@"width"] unsignedIntegerValue],height=[page[@"height"] unsignedIntegerValue];
        NSUInteger level0=width*height*4,chain=0;
        for(;;){
            chain+=width*height*4;
            if(width==1&&height==1)break;
            width=MAX(1,width/2);height=MAX(1,height/2);
        }
        total+=[page[@"worldColor"] boolValue]?chain:level0;
        if([page[@"worldData"] boolValue])total+=chain;
    }
    return total;
}
static BOOL checkIbl(NSString *dir,id<MTLDevice> device) {
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-ibl-composable.json") options:0 error:nil];
    NSUInteger width=[manifest[@"width"] unsignedIntegerValue],height=[manifest[@"height"] unsignedIntegerValue];
    NSArray<NSDictionary *> *cases=manifest[@"cases"];
    if(!width||!height||!cases.count)return NO;
    NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:width height:height mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];
    if(!frame||!target)return NO;
    NSMutableArray<NSData *> *images=[NSMutableArray array];
    for(NSDictionary *test in cases){
        NSString *name=test[@"name"];
        NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        NSUInteger batches=[test[@"batches"] unsignedIntegerValue];
        if([name isEqualToString:@"ibl-same-slot-replacement"]){
            // Prepare a different cube version from unchanged published faces,
            // then abandon the actual encoded command. The acknowledged cube
            // and visible target must not be replaced until submission.
            NSMutableData *candidate=[packet mutableCopy];
            NSData *magic=[@"IBL1" dataUsingEncoding:NSUTF8StringEncoding];
            NSRange at=[candidate rangeOfData:magic options:0 range:NSMakeRange(0,candidate.length)];
            // WFX1 has an eight-byte section header followed by the IBL1
            // payload header, each spelling the capability tag.
            if(at.location==NSNotFound||at.location+8+60>candidate.length||
                memcmp((const uint8_t *)candidate.bytes+at.location+8,"IBL1",4))return NO;
            NSUInteger payload=at.location+8;
            uint32_t version=0;memcpy(&version,(const uint8_t *)candidate.bytes+payload+12,4);++version;
            [candidate replaceBytesInRange:NSMakeRange(payload+12,4) withBytes:&version];
            NSUInteger bytes=frame.residentTexturePayloadBytes,alloc=frame.environmentCubeAllocations;
            int64_t tick=frame.confirmedFrameId;
            if(!stageMixedBatches(frame,dir,name,batches,&error)||
                ![frame discardPreparedWorld:candidate target:target error:&error]||
                frame.confirmedFrameId!=tick||frame.environmentCubeCount!=1||
                frame.environmentCubeAllocations!=alloc+1||frame.residentTexturePayloadBytes!=bytes||
                ![images.lastObject isEqual:[frame readback:target]])return NO;
        }
        for(NSNumber *slot in test[@"releases"])
            if(![frame releasePage:slot.unsignedIntegerValue])return NO;
        for(NSDictionary *page in test[@"uploads"])
            if(!uploadIblPage(frame,dir,page,NO))return NO;
        if(!images.count){
            NSDictionary *first=test[@"livePages"][0];
            // The raw RGBA registration alone is not enough: a linear page
            // must not silently satisfy a declared sRGB cube face.
            if(!uploadIblPage(frame,dir,first,YES)||!stageMixedBatches(frame,dir,name,batches,&error)||
                [frame draw:packet target:target drawable:nil error:&error]||
                frame.confirmedFrameId!=-1||frame.environmentCubeCount)return NO;
            if(!uploadIblPage(frame,dir,first,NO)||!stageMixedBatches(frame,dir,name,batches,&error)||
                ![frame discardPreparedWorld:packet target:target error:&error]||
                frame.confirmedFrameId!=-1||frame.environmentCubeCount)return NO;
        }
        // Deriving a cube must neither replay resident geometry nor allocate
        // another cube when only material/scene factors change.
        BOOL wantsCube=[test[@"cube"] boolValue],allocates=[test[@"allocatesCube"] boolValue];
        NSUInteger priorAllocations=frame.environmentCubeAllocations;
        if(!packet||!stageMixedBatches(frame,dir,name,batches,&error)||
            ![frame draw:packet target:target drawable:nil error:&error]){
            NSLog(@"%@ IBL drawing refused: %@",name,error);return NO;
        }
        NSUInteger expectedCubeBytes=[test[@"cubeBytes"] unsignedIntegerValue];
        NSUInteger expectedResidentBytes=iblPageCharge(test[@"livePages"])+expectedCubeBytes;
        if(frame.environmentCubeCount!=(NSUInteger)wantsCube||frame.environmentCubeBytes!=expectedCubeBytes||
            frame.residentTexturePayloadBytes!=expectedResidentBytes||
            frame.environmentCubeAllocations!=priorAllocations+(NSUInteger)allocates||
            (images.count&&(frame.wireGeometryBytes||frame.uploadedGeometryBytes||frame.uploadedInstanceBytes||frame.copiedInstanceBytes))){
            NSLog(@"%@ unexpected IBL ownership or geometry replay",name);return NO;
        }
        NSData *actual=[frame readback:target];
        if(actual.length!=width*height*4)return NO;
        const uint8_t *pixels=actual.bytes;
        for(NSArray *probe in test[@"expected"]){
            NSUInteger x=[probe[0] unsignedIntegerValue],y=[probe[1] unsignedIntegerValue],at=(y*width+x)*4;
            if(x>=width||y>=height||pixels[at+3]!=255)return NO;
            for(NSUInteger c=0;c<3;c++)if(abs((int)pixels[at+2-c]-[probe[2+c] intValue])>[probe[5] intValue]){
                NSLog(@"%@ IBL (%lu,%lu) channel %lu actual %u expected %@",name,(unsigned long)x,(unsigned long)y,
                    (unsigned long)c,pixels[at+2-c],probe[2+c]);return NO;
            }
        }
        [images addObject:actual];
        if([test[@"recover"] boolValue]){
            int64_t tick=frame.confirmedFrameId;
            [frame releasePages];
            if(frame.environmentCubeCount||frame.environmentCubeBytes||frame.residentTexturePayloadBytes||frame.residentMeshCount)return NO;
            for(NSDictionary *page in test[@"livePages"])
                if(!uploadIblPage(frame,dir,page,NO))return NO;
            NSString *full=[name stringByAppendingString:@".recover"];
            if(!stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error)||
                ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
                frame.confirmedFrameId!=tick||frame.environmentCubeCount!=(NSUInteger)wantsCube||
                frame.environmentCubeBytes!=expectedCubeBytes||frame.residentTexturePayloadBytes!=expectedResidentBytes||
                ![actual isEqual:[frame readback:target]])return NO;
        }
    }
    // The scene's zero intensity and no environment forms must agree even
    // though the former may retain a live cube. Replacement changes pixels.
    if(images.count<5||[images[0] isEqual:images[1]]||![images[3] isEqual:images[4]])return NO;
    [frame releasePages];
    if(frame.environmentCubeCount||frame.environmentCubeBytes||frame.residentTexturePayloadBytes||frame.residentMeshCount||frame.confirmedFrameId!=-1)return NO;
    printf("%lu Metal IBL states: six-face color/linear probes, cube reuse, native replacement, refused role, abandoned submission and fresh residency recovery passed\n",(unsigned long)cases.count);
    return YES;
}

// The same immutable analytical packets and pixel assertions drive GLES and
// Metal. The new sky draw is counted only by an accepted command buffer.
static BOOL checkFogSky(NSString *dir,id<MTLDevice> device) {
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-fog-sky-composable.json") options:0 error:nil];
    NSUInteger width=[manifest[@"width"] unsignedIntegerValue],height=[manifest[@"height"] unsignedIntegerValue];
    NSArray<NSDictionary *> *cases=manifest[@"cases"];
    if(!width||!height||!cases.count)return NO;
    NSError *error=nil;MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB width:width height:height mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];if(!frame||!target)return NO;
    NSUInteger probes=0,recoveries=0;
    for(NSDictionary *test in cases){
        NSString *name=test[@"name"];NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        for(NSNumber *slot in test[@"releases"])if(![frame releasePage:slot.unsignedIntegerValue])return NO;
        for(NSDictionary *page in test[@"uploads"])if(!uploadIblPage(frame,dir,page,NO))return NO;
        NSUInteger cube=[test[@"cube"] boolValue]?1:0,bytes=[test[@"cubeBytes"] unsignedIntegerValue];
        NSUInteger skyDraws=test[@"skyDraws"]?[test[@"skyDraws"] unsignedIntegerValue]:cube;
        NSUInteger alloc=frame.environmentCubeAllocations,oldCube=frame.environmentCubeCount;
        NSUInteger allocationDelta=test[@"allocatesCube"]?[test[@"allocatesCube"] boolValue]:(cube&&!oldCube?1:0);
        if(!packet||!stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error)||
            ![frame draw:packet target:target drawable:nil error:&error]){NSLog(@"%@ fog/sky draw rejected: %@",name,error);return NO;}
        if(frame.skyDrawCalls!=skyDraws||frame.environmentCubeCount!=cube||frame.environmentCubeBytes!=bytes||
            frame.residentTexturePayloadBytes!=iblPageCharge(test[@"livePages"])+bytes||
            frame.environmentCubeAllocations!=alloc+allocationDelta||
            ([test[@"zeroUpload"] boolValue]&&(frame.wireGeometryBytes||frame.uploadedGeometryBytes))){
            NSLog(@"%@ unexpected fog/sky resource or draw accounting",name);return NO;
        }
        NSData *actual=[frame readback:target];if(actual.length!=width*height*4)return NO;
        const uint8_t *pixels=actual.bytes;
        for(NSArray *probe in test[@"expected"]){
            NSUInteger x=[probe[0] unsignedIntegerValue],y=[probe[1] unsignedIntegerValue],at=(y*width+x)*4;
            if(x>=width||y>=height||pixels[at+3]!=255)return NO;
            for(NSUInteger c=0;c<3;c++)if(abs((int)pixels[at+2-c]-[probe[2+c] intValue])>[probe[5] intValue]){
                NSLog(@"%@ fog/sky (%lu,%lu) channel %lu actual %u expected %@",name,(unsigned long)x,(unsigned long)y,
                    (unsigned long)c,pixels[at+2-c],probe[2+c]);return NO;
            }
            ++probes;
        }
        if([test[@"recover"] boolValue]){
            // Fresh recovery must not mutate the sequential executor's mirror predecessor.
            int64_t tick=frame.confirmedFrameId;
            MetalFrame *restored=[[MetalFrame alloc] initWithDevice:device error:&error];
            id<MTLTexture> restoredTarget=[device newTextureWithDescriptor:desc];
            if(!restored||!restoredTarget)return NO;
            for(NSDictionary *page in test[@"livePages"])if(!uploadIblPage(restored,dir,page,NO))return NO;
            NSString *full=[name stringByAppendingString:@".recover"];
            NSUInteger recoverySkyDraws=test[@"recoverySkyDraws"]?[test[@"recoverySkyDraws"] unsignedIntegerValue]:skyDraws;
            if(!stageMixedBatches(restored,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error)||
                ![restored draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:restoredTarget drawable:nil error:&error]||
                restored.confirmedFrameId!=tick||restored.environmentCubeCount!=cube||restored.environmentCubeBytes!=bytes||
                restored.skyDrawCalls!=recoverySkyDraws||![actual isEqual:[restored readback:restoredTarget]])return NO;
            [restored releasePages];if(restored.environmentCubeCount||restored.environmentCubeBytes||restored.residentTexturePayloadBytes||restored.residentMeshCount)return NO;
            ++recoveries;
        }
    }
    [frame releasePages];if(frame.environmentCubeCount||frame.environmentCubeBytes||frame.residentTexturePayloadBytes||frame.residentMeshCount)return NO;
    printf("%lu Metal linear fog/cube sky states, %lu independent probes, %lu exact recoveries and shared cube retirement passed\n",
        (unsigned long)cases.count,(unsigned long)probes,(unsigned long)recoveries);return YES;
}

static NSUInteger shadowDifference(NSData *from,NSData *to,NSInteger sign) {
    if(!from||!to||from.length!=to.length)return 0;
    const uint8_t *a=from.bytes,*b=to.bytes;
    NSUInteger changed=0;
    for(NSUInteger at=0;at<from.length;at+=4){
        int delta=(int)b[at]+b[at+1]+b[at+2]-(int)a[at]-a[at+1]-a[at+2];
        if(sign>0?delta>12:sign<0?delta<-12:abs(delta)>12)++changed;
    }
    return changed;
}

static BOOL checkAdvancedShadows(NSString *dir,id<MTLDevice> device) {
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"world-advanced-shadow.json") options:0 error:nil];
    NSUInteger width=[manifest[@"width"] unsignedIntegerValue],height=[manifest[@"height"] unsignedIntegerValue];
    NSArray<NSDictionary *> *profiles=manifest[@"profiles"];
    if(!width||!height||profiles.count!=2)return NO;
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:width height:height mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];
    if(!target)return NO;
    for(NSDictionary *profile in profiles){
        NSError *error=nil;
        MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
        NSArray *pages=profile[@"pages"],*cases=profile[@"cases"];
        if(!frame||!cases.count)return NO;
        for(NSDictionary *page in pages)if(!uploadIblPage(frame,dir,page,NO))return NO;
        NSMutableDictionary<NSString *,NSData *> *images=[NSMutableDictionary dictionary];
        for(NSDictionary *test in cases){
            NSString *name=test[@"name"];NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
            NSUInteger batches=[test[@"batches"] unsignedIntegerValue],atlas=[test[@"atlasSize"] unsignedIntegerValue];
            NSUInteger tiles=[test[@"tiles"] unsignedIntegerValue],draws=[test[@"shadowDraws"] unsignedIntegerValue];
            NSUInteger allocations=frame.shadowAtlasAllocations;BOOL newAtlas=[test[@"allocatesAtlas"] boolValue];
            if([name hasSuffix:@"-repeat"]){
                int64_t tick=frame.confirmedFrameId;
                NSUInteger priorTiles=frame.shadowTileCount,priorDraws=frame.shadowDrawCalls;
                if(!stageMixedBatches(frame,dir,name,batches,&error)||
                    ![frame discardPreparedWorld:packet target:target error:&error]||frame.confirmedFrameId!=tick||
                    frame.shadowAtlasAllocations!=allocations||frame.shadowTileCount!=priorTiles||frame.shadowDrawCalls!=priorDraws||
                    ![images[test[@"sameAs"]] isEqual:[frame readback:target]])return NO;
            }
            if(!packet||!stageMixedBatches(frame,dir,name,batches,&error)||
                ![frame draw:packet target:target drawable:nil error:&error]){
                NSLog(@"%@ advanced shadow refused: %@",name,error);return NO;
            }
            if(frame.shadowAtlasSize!=atlas||frame.shadowTileCount!=tiles||frame.shadowDrawCalls!=draws||
                frame.shadowAtlasAllocations!=allocations+(NSUInteger)newAtlas||
                (!batches&&(frame.wireGeometryBytes||frame.uploadedGeometryBytes))){
                NSLog(@"%@ atlas/draw/geometry mismatch: %lu %lu %lu",name,(unsigned long)frame.shadowAtlasSize,
                    (unsigned long)frame.shadowTileCount,(unsigned long)frame.shadowDrawCalls);return NO;
            }
            if([name hasSuffix:@"-repeat"]&&(frame.uploadedInstanceBytes||frame.copiedInstanceBytes))return NO;
            NSData *actual=[frame readback:target];
            if(actual.length!=width*height*4)return NO;
            if(test[@"sameAs"]&&![images[test[@"sameAs"]] isEqual:actual]){
                NSLog(@"%@ did not match unchanged or retired reference %@",name,test[@"sameAs"]);return NO;
            }
            for(NSString *relation in @[@"darkerThan",@"brighterThan",@"changedFrom"])if(test[relation]){
                NSInteger sign=[relation isEqualToString:@"darkerThan"]?-1:[relation isEqualToString:@"brighterThan"]?1:0;
                NSUInteger pixels=shadowDifference(images[test[relation]],actual,sign);
                if(pixels<4){NSLog(@"%@ missing visible %@ contribution versus %@",name,relation,test[relation]);return NO;}
                printf("%s %s: %lu changed pixels\n",name.UTF8String,relation.UTF8String,(unsigned long)pixels);
            }
            images[name]=actual;
            if([test[@"recover"] boolValue]){
                int64_t tick=frame.confirmedFrameId;[frame releasePages];
                if(frame.shadowAtlasSize||frame.residentMeshCount||frame.residentInstanceBytes)return NO;
                for(NSDictionary *page in pages)if(!uploadIblPage(frame,dir,page,NO))return NO;
                NSString *full=[name stringByAppendingString:@".recover"];
                if(!stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error)||
                    ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
                    frame.confirmedFrameId!=tick||frame.shadowAtlasSize!=atlas||frame.shadowTileCount!=tiles||
                    frame.shadowDrawCalls!=draws||![actual isEqual:[frame readback:target]])return NO;
            }
        }
        [frame releasePages];
        if(frame.shadowAtlasSize||frame.shadowTileCount||frame.residentMeshCount||
            frame.residentInstanceBytes||frame.residentTexturePayloadBytes||frame.confirmedFrameId!=-1)return NO;
        printf("%s: %lu Metal atlas states, actual caster draws, pixel relations, abandons and fresh recovery passed\n",
            [profile[@"kind"] UTF8String],(unsigned long)cases.count);
    }
    return YES;
}

static id<MTLTexture> affineTarget(id<MTLDevice> device,NSUInteger w,NSUInteger h) {
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:w height:h mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    return [device newTextureWithDescriptor:desc];
}
static BOOL uploadAffinePages(MetalFrame *frame,NSString *dir,NSArray *pages) {
    for(NSDictionary *page in pages)
        if(![frame upload:load(dir,page[@"file"]) slot:[page[@"slot"] unsignedIntegerValue]
            width:[page[@"width"] unsignedIntegerValue] height:[page[@"height"] unsignedIntegerValue] worldColor:NO])return NO;
    return YES;
}
static BOOL checkAffineClips(NSString *dir,id<MTLDevice> device) {
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"project-affine-clips.json") options:0 error:nil];
    NSArray<NSDictionary *> *cases=manifest[@"cases"];
    if(cases.count!=8)return NO;
    NSError *error=nil;MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    if(!frame)return NO;
    NSUInteger total=0;
    NSData *axisImage=nil;
    for(NSDictionary *test in cases){
        NSString *name=test[@"name"];BOOL world=[test[@"world"] boolValue];
        NSUInteger width=[test[@"physical"][0] unsignedIntegerValue],height=[test[@"physical"][1] unsignedIntegerValue];
        id<MTLTexture> target=affineTarget(device,width,height);
        NSArray *pages=test[@"pages"];
        if(!target||!uploadAffinePages(frame,dir,pages))return NO;
        if(world&&!stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error))return NO;
        if(![frame draw:load(dir,[name stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]){
            NSLog(@"%@ affine clip refused: %@",name,error);return NO;
        }
        NSData *actual=[frame readback:target];
        if(actual.length!=width*height*4)return NO;
        const uint8_t *pixels=actual.bytes;
        for(NSArray *probe in test[@"expected"]){
            NSUInteger x=[probe[0] unsignedIntegerValue],y=[probe[1] unsignedIntegerValue],at=(y*width+x)*4;
            if(x>=width||y>=height||pixels[at+3]!=255)return NO;
            for(NSUInteger channel=0;channel<3;channel++)if(abs((int)pixels[at+2-channel]-[probe[2+channel] intValue])>[probe[5] intValue]){
                NSLog(@"%@ affine (%lu,%lu) channel %lu read %u expected %@",name,(unsigned long)x,(unsigned long)y,
                    (unsigned long)channel,pixels[at+2-channel],probe[2+channel]);return NO;
            }
            ++total;
        }
        if([name isEqualToString:@"axis"])axisImage=actual;
        if([name isEqualToString:@"rotated"]){
            // Old EGR2 needs no affine branch, even after this exact renderer
            // has executed a rotated EGR7 frame.
            if(!axisImage||![frame draw:load(dir,@"axis.bin") target:target drawable:nil error:&error]||
                ![axisImage isEqual:[frame readback:target]])return NO;
        }
        if([name isEqualToString:@"effect"]){
            // EGR6 shares the same project/filter pipelines. A prior EGR7
            // effect's transformed clip uniform must never leak into it.
            id<MTLTexture> legacy=affineTarget(device,8,8);
            if(!legacy||![frame draw:load(dir,@"blur-single-texel.bin") target:legacy drawable:nil error:&error])return NO;
            NSData *image=[frame readback:legacy];
            const uint8_t *p=image.bytes;
            if(image.length!=8*8*4||abs((int)p[(3*8+3)*4]-94)>2||
                abs((int)p[(3*8+3)*4+1]-94)>2||abs((int)p[(3*8+3)*4+2]-94)>2)return NO;
        }
        if([test[@"recover"] boolValue]){
            [frame releasePages];
            if(!uploadAffinePages(frame,dir,pages))return NO;
            NSString *full=[name stringByAppendingString:@".recover"];
            if(world&&!stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error))return NO;
            if(![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
                ![actual isEqual:[frame readback:target]])return NO;
            if(world&&frame.confirmedFrameId!=[test[@"id"] longLongValue])return NO;
        }
        [frame releasePages];
        if(frame.residentTexturePayloadBytes||frame.residentMeshCount||frame.confirmedFrameId!=-1)return NO;
    }
    printf("%lu Metal affine clip cases, %lu independent pixel probes, legacy EGR2/EGR6, E3DB HUD and fresh recoveries passed\n",
        (unsigned long)cases.count,(unsigned long)total);
    return YES;
}

// A changed-color relation is not a luminance comparison: equally intense
// red and green are different pixels even though their RGB sums coincide.
static NSUInteger surfaceColorDifference(NSData *from,NSData *to){
    if(!from||!to||from.length!=to.length||from.length%4)return 0;
    const uint8_t *a=from.bytes,*b=to.bytes;NSUInteger changed=0;
    for(NSUInteger at=0;at<from.length;at+=4)
        if(abs((int)b[at]-(int)a[at])>12||abs((int)b[at+1]-(int)a[at+1])>12||
           abs((int)b[at+2]-(int)a[at+2])>12)++changed;
    return changed;
}
static BOOL checkSurfaceDifferenceOracle(void){
    // Readback order is BGRA; the authored MSL uniform changes green to red.
    const uint8_t green[4]={0,232,0,255},red[4]={0,0,232,255},small[4]={0,220,12,255};
    NSData *g=[NSData dataWithBytes:green length:sizeof(green)];
    NSData *r=[NSData dataWithBytes:red length:sizeof(red)];
    NSData *s=[NSData dataWithBytes:small length:sizeof(small)];
    return shadowDifference(g,r,0)==0&&surfaceColorDifference(g,r)==1&&
        surfaceColorDifference(g,g)==0&&surfaceColorDifference(g,s)==0;
}
static BOOL checkLibraryInputs(EgretMetalCache *cache,NSUInteger total,NSUInteger offlineExpected) {
    NSDictionary *stats=cache.statistics;
    NSUInteger loads=getenv("EGRET_TEST_OFFLINE_METAL")?offlineExpected:0;
    if([stats[@"libraryLoads"] unsignedIntegerValue]!=loads||[stats[@"sourceCompiles"] unsignedIntegerValue]!=total-loads||
       [stats[@"cachedLibraries"] unsignedIntegerValue]!=total){
        NSLog(@"Unexpected Metal library inputs: %@",stats);return NO;
    }
    return YES;
}

// Replay the identical full caster packet on a new queue, keeping only
// compiler products across foreground loss. A purge must force a cold retry.
static BOOL checkMetalCacheRecovery(EgretMetalCache *cache,NSString *dir,NSString *name,NSUInteger batches,
                                    id<MTLTexture> target,NSData *expected) {
    NSError *error=nil;
    NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
    NSDictionary *before=cache.statistics;
    for(NSUInteger pass=0;pass<2;pass++){
        if(pass){
            [cache purge];
            NSDictionary *empty=cache.statistics;
            if([empty[@"cachedLibraries"] unsignedIntegerValue]||[empty[@"cachedPipelines"] unsignedIntegerValue]||
               [empty[@"purges"] unsignedIntegerValue]!=1)return NO;
        }
        MetalFrame *frame=[[MetalFrame alloc] initWithCache:cache error:&error];
        if(!frame||frame.confirmedFrameId!=-1||frame.residentMeshCount||!stageMixedBatches(frame,dir,name,batches,&error)||
           ![frame draw:packet target:target drawable:nil error:&error]||![expected isEqual:[frame readback:target]]){
            NSLog(@"Metal cache replay failed: %@",error);return NO;
        }
        NSDictionary *after=cache.statistics;
        if(!pass){
            for(NSString *key in @[@"pipelineBuilds",@"libraryLoads",@"sourceCompiles",@"cachedLibraries",@"cachedPipelines"])
                if(![after[key] isEqual:before[key]])return NO;
            if([after[@"libraryHits"] unsignedIntegerValue]!=[before[@"libraryHits"] unsignedIntegerValue]+3||
               [after[@"pipelineHits"] unsignedIntegerValue]<[before[@"pipelineHits"] unsignedIntegerValue]+3)return NO;
        }else if([after[@"hookPipelineBuilds"] unsignedIntegerValue]!=4||[after[@"cachedLibraries"] unsignedIntegerValue]!=3||
                 ![after[@"cachedPipelines"] isEqual:before[@"cachedPipelines"]])return NO;
    }
    printf("Metal cache: identical cold/warm/purged caster pixels, independent frame ownership and color/depth reuse passed\n");
    return YES;
}
static BOOL checkWorldSourceFixtures(NSString *dir,id<MTLDevice> device,NSString *filename) {
    if(!checkSurfaceDifferenceOracle())return NO;
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,filename) options:0 error:nil];
    NSUInteger width=[manifest[@"width"] unsignedIntegerValue],height=[manifest[@"height"] unsignedIntegerValue];
    NSArray<NSDictionary *> *profiles=manifest[@"profiles"];
    if(!width||!height||!profiles.count)return NO;
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:width height:height mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];
    if(!target)return NO;
    for(NSDictionary *profile in profiles){
        NSError *error=nil;
        EgretMetalCache *cache=[[EgretMetalCache alloc] initWithDevice:device];
        BOOL prime=[profile[@"kind"] isEqual:@"metal-fragment-rigid"];
        if(prime&&(![MetalFrame primeQuad:cache error:&error]||!checkLibraryInputs(cache,1,1)||
           [cache.statistics[@"cachedPipelines"] unsignedIntegerValue]!=1))return NO;
        MetalFrame *frame=[[MetalFrame alloc] initWithCache:cache error:&error];
        if(prime){
            NSDictionary *stats=cache.statistics;
            if(!checkLibraryInputs(cache,1,1)||[stats[@"pipelineBuilds"] unsignedIntegerValue]!=1||
               [stats[@"pipelineHits"] unsignedIntegerValue]!=1||[stats[@"libraryHits"] unsignedIntegerValue]!=1)return NO;
        }
        NSArray *pages=profile[@"pages"],*cases=profile[@"cases"];
        if(!frame||!cases.count)return NO;
        for(NSDictionary *page in pages)if(!uploadIblPage(frame,dir,page,NO))return NO;
        NSMutableDictionary<NSString *,NSData *> *images=[NSMutableDictionary dictionary];
        NSUInteger count=0,recoveries=0;
        for(NSDictionary *test in cases){
            NSString *name=test[@"name"];
            NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
            if(!packet||!stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error)){
                NSLog(@"%@ source fixture staging refused: %@",name,error);return NO;
            }
            BOOL accepted=[frame draw:packet target:target drawable:nil error:&error];
            if([test[@"refuse"] boolValue]){
                // The real driver failed to compile the structurally valid
                // authored source; no candidate owner may be published.
                NSDictionary *stats=cache.statistics;
                if(accepted||!error||frame.confirmedFrameId!=-1||frame.residentMeshCount||
                   [stats[@"cachedLibraries"] unsignedIntegerValue]!=2||[stats[@"hookPipelineBuilds"] unsignedIntegerValue]){
                    NSLog(@"%@ expected Metal source compilation refusal: %@ %@",name,error,stats);return NO;
                }
                continue;
            }
            if(!accepted){NSLog(@"%@ surface extension refused: %@",name,error);return NO;}
            if([name hasPrefix:@"metal-"]){
                NSDictionary *stats=cache.statistics;
                // A declared but hidden source needs zero PSOs. Visible rigid
                // draws need only color, a caster additionally needs depth.
                NSUInteger expected=NSNotFound;
                if([name isEqual:@"metal-fragment-rigid-authored"]||[name isEqual:@"metal-vertex-shadow-authored"])expected=0;
                else if([name isEqual:@"metal-vertex-shadow-hook"])expected=2;
                // The independent purge replay rebuilt the same two PSOs.
                else if([name isEqual:@"metal-vertex-shadow-no-shadow"])expected=4;
                else if([name hasPrefix:@"metal-fragment-rigid-"]||[name isEqual:@"metal-compile-refusal-same-owner-retry"])expected=1;
                if(expected!=NSNotFound&&[stats[@"hookPipelineBuilds"] unsignedIntegerValue]!=expected){
                    NSLog(@"%@ unexpected hook PSOs: %@",name,stats);return NO;
                }
                if([name isEqual:@"metal-fragment-rigid-authored"]&&!checkLibraryInputs(cache,3,2))return NO;
                if(([name isEqual:@"metal-vertex-shadow-authored"]||[name isEqual:@"metal-depth-post-depth"])&&
                   !checkLibraryInputs(cache,3,3))return NO;
            }
            if([test[@"zeroUpload"] boolValue]&&(frame.wireGeometryBytes||frame.uploadedGeometryBytes))return NO;
            if([test[@"zeroInstanceUpload"] boolValue]&&(frame.uploadedInstanceBytes||frame.copiedInstanceBytes))return NO;
            if(test[@"id"]&&frame.confirmedFrameId!=[test[@"id"] longLongValue])return NO;
            if(test[@"instancedDraws"]&&frame.instancedDrawCalls!=[test[@"instancedDraws"] unsignedIntegerValue])return NO;
            NSData *image=[frame readback:target];if(image.length!=width*height*4)return NO;
            if(test[@"sameAs"]&&![images[test[@"sameAs"]] isEqual:image]){
                NSLog(@"%@ differs from authored reference %@",name,test[@"sameAs"]);return NO;
            }
            for(NSString *relation in @[@"darkerThan",@"brighterThan",@"changedFrom"])if(test[relation]){
                NSInteger sign=[relation isEqualToString:@"darkerThan"]?-1:[relation isEqualToString:@"brighterThan"]?1:0;
                NSUInteger changed=sign?shadowDifference(images[test[relation]],image,sign):surfaceColorDifference(images[test[relation]],image);
                if(changed<4){
                    NSLog(@"%@ has no visible %@ contribution compared with %@",name,relation,test[relation]);return NO;
                }
            }
            for(NSArray *point in test[@"probes"]){
                NSUInteger x=[point[0] unsignedIntegerValue],y=[point[1] unsignedIntegerValue];
                if(x>=width||y>=height)return NO;
                const uint8_t *pixel=(const uint8_t *)image.bytes+4*(y*width+x);
                int tolerance=[point[5] intValue];
                if(abs(pixel[2]-[point[2] intValue])>tolerance||abs(pixel[1]-[point[3] intValue])>tolerance||
                    abs(pixel[0]-[point[4] intValue])>tolerance||pixel[3]!=255){
                    NSLog(@"%@ surface expected %@ got %u,%u,%u,%u",name,point,pixel[2],pixel[1],pixel[0],pixel[3]);return NO;
                }
                ++count;
            }
            images[name]=image;
            if([test[@"recover"] boolValue]){
                int64_t tick=frame.confirmedFrameId;[frame releasePages];
                if(frame.residentMeshCount||frame.residentInstanceBytes||frame.confirmedFrameId!=-1)return NO;
                for(NSDictionary *page in pages)if(!uploadIblPage(frame,dir,page,NO))return NO;
                NSString *full=[name stringByAppendingString:@".recover"];
                if(!stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error)||
                    ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
                    frame.confirmedFrameId!=tick||![image isEqual:[frame readback:target]]){
                    NSLog(@"%@ surface recovery failed: %@",name,error);return NO;
                }
                if([name isEqual:@"metal-vertex-shadow-hook"]&&
                   !checkMetalCacheRecovery(cache,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],target,image))return NO;
                ++recoveries;
            }
        }
        [frame releasePages];
        if(frame.residentMeshCount||frame.residentInstanceBytes||frame.residentTexturePayloadBytes||frame.confirmedFrameId!=-1)return NO;
        printf("%s: %lu Metal surface states, %lu pixel probes, %lu fresh recoveries passed\n",
            [profile[@"kind"] UTF8String],(unsigned long)cases.count,(unsigned long)count,(unsigned long)recoveries);
    }
    return YES;
}
static NSUInteger waterChangedPixels(NSData *a,NSData *b){
    if(!a||!b||a.length!=b.length)return 0;
    const uint8_t *left=a.bytes,*right=b.bytes;NSUInteger count=0;
    for(NSUInteger i=0;i<a.length;i+=4)if(memcmp(left+i,right+i,4))count++;
    return count;
}
static BOOL checkMetalThin(NSString *dir,id<MTLDevice> device){
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"metal-thin-transmission.json") options:0 error:nil];
    NSUInteger width=[manifest[@"width"] unsignedIntegerValue],height=[manifest[@"height"] unsignedIntegerValue];
    NSArray *profiles=manifest[@"profiles"];if(!width||!height||profiles.count!=4)return NO;
    NSUInteger recovered=0,refused=0,states=0,probes=0;
    for(NSDictionary *profile in profiles){
        EgretMetalCache *cache=[[EgretMetalCache alloc] initWithDevice:device];
        NSError *error=nil;MetalFrame *frame=[[MetalFrame alloc] initWithCache:cache error:&error];
        id<MTLTexture> target=affineTarget(device,width,height);if(!frame||!target)return NO;
        NSMutableDictionary<NSString *,NSData *> *images=[NSMutableDictionary dictionary];
        for(NSDictionary *test in profile[@"cases"]){
            NSString *name=test[@"name"];NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
            if(!packet||!stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error))return NO;
            BOOL accepted=[frame draw:packet target:target drawable:nil error:&error];
            if([test[@"refuse"] boolValue]){
                if(accepted||!error||frame.confirmedFrameId!=-1||frame.residentMeshCount||frame.sceneCopyTargetBytes)return NO;
                ++refused;continue;
            }
            NSUInteger bytes=[test[@"targetBytes"] unsignedIntegerValue];
            if(!accepted||frame.confirmedFrameId!=[test[@"id"] longLongValue]||frame.sceneCopyTargetBytes!=bytes){
                NSLog(@"%@ Metal thin draw/target ownership failed (%lu/%lu): %@",name,(unsigned long)frame.sceneCopyTargetBytes,(unsigned long)bytes,error);return NO;
            }
            if(bytes&&getenv("EGRET_TEST_OFFLINE_METAL")&&[cache.statistics[@"sourceCompiles"] unsignedIntegerValue])return NO;
            if(![test[@"batches"] unsignedIntegerValue]&&(frame.wireGeometryBytes||frame.uploadedGeometryBytes))return NO;
            NSData *image=[frame readback:target];if(image.length!=width*height*4)return NO;
            if(test[@"sameAs"]&&![image isEqual:images[test[@"sameAs"]]]){NSLog(@"%@ thin equality failed %@",name,test[@"sameAs"]);return NO;}
            if(test[@"differentFrom"]&&waterChangedPixels(image,images[test[@"differentFrom"]])<[test[@"minDifferentPixels"] unsignedIntegerValue]){
                NSLog(@"%@ thin authored effect missing %@",name,test[@"differentFrom"]);return NO;
            }
            for(NSArray *point in test[@"expected"]){
                NSUInteger x=[point[0] unsignedIntegerValue],y=[point[1] unsignedIntegerValue];if(x>=width||y>=height)return NO;
                const uint8_t *pixel=(const uint8_t *)image.bytes+4*(y*width+x);int tol=[point[5] intValue];
                if(abs(pixel[2]-[point[2] intValue])>tol||abs(pixel[1]-[point[3] intValue])>tol||
                    abs(pixel[0]-[point[4] intValue])>tol||pixel[3]!=255){
                    NSLog(@"%@ thin expected %@ got %u,%u,%u,%u",name,point,pixel[2],pixel[1],pixel[0],pixel[3]);return NO;
                }
                ++probes;
            }
            images[name]=image;++states;
            if([test[@"recover"] boolValue]){
                int64_t tick=frame.confirmedFrameId;[frame releasePages];
                if(frame.sceneCopyTargetBytes||frame.residentMeshCount||frame.confirmedFrameId!=-1)return NO;
                NSString *full=[name stringByAppendingString:@".recover"];
                if(!stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error)||
                    ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
                    frame.confirmedFrameId!=tick||frame.sceneCopyTargetBytes!=bytes||![image isEqual:[frame readback:target]]){
                    NSLog(@"%@ Metal thin fresh-context recovery failed: %@",name,error);return NO;
                }
                ++recovered;
            }
        }
        [frame releasePages];
        if(frame.sceneCopyTargetBytes||frame.residentTexturePayloadBytes||frame.residentMeshCount||frame.confirmedFrameId!=-1)return NO;
    }
    if(states!=13||recovered!=13||refused!=1||probes!=10)return NO;
    printf("Metal native thin transmission: %lu states, %lu analytical pixels, %lu exact fresh recoveries, %lu direct-main refusal passed\n",
        (unsigned long)states,(unsigned long)probes,(unsigned long)recovered,(unsigned long)refused);
    return YES;
}
static BOOL checkMetalWater(NSString *dir,id<MTLDevice> device){
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"metal-native-water.json") options:0 error:nil];
    NSUInteger width=[manifest[@"width"] unsignedIntegerValue],height=[manifest[@"height"] unsignedIntegerValue];
    NSArray *cases=manifest[@"cases"];if(!width||!height||cases.count!=14)return NO;
    EgretMetalCache *cache=[[EgretMetalCache alloc] initWithDevice:device];
    NSError *error=nil;MetalFrame *frame=[[MetalFrame alloc] initWithCache:cache error:&error];
    id<MTLTexture> target=affineTarget(device,width,height);if(!frame||!target)return NO;
    NSMutableDictionary<NSString *,NSData *> *images=[NSMutableDictionary dictionary];
    NSUInteger recovered=0,refused=0;
    for(NSDictionary *test in cases){
        NSString *name=test[@"name"];NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        if(!packet||!stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error))return NO;
        BOOL accepted=[frame draw:packet target:target drawable:nil error:&error];
        if([test[@"refuse"] boolValue]){
            if(accepted||!error||frame.confirmedFrameId!=-1||frame.residentMeshCount||frame.waterTargetBytes)return NO;
            refused++;continue;
        }
        if(!accepted||frame.confirmedFrameId!=[test[@"id"] longLongValue]||frame.waterTargetBytes!=[test[@"targetBytes"] unsignedIntegerValue]){
            NSLog(@"%@ Metal water draw or target ownership failed: %@",name,error);return NO;
        }
        if(![test[@"batches"] unsignedIntegerValue]&&(frame.wireGeometryBytes||frame.uploadedGeometryBytes))return NO;
        NSData *image=[frame readback:target];if(image.length!=width*height*4)return NO;
        images[name]=image;
        if([test[@"recover"] boolValue]){
            int64_t tick=frame.confirmedFrameId;[frame releasePages];
            if(frame.waterTargetBytes||frame.residentMeshCount||frame.confirmedFrameId!=-1)return NO;
            NSString *full=[name stringByAppendingString:@".recover"];
            if(!stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error)||
                ![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
                frame.confirmedFrameId!=tick||frame.waterTargetBytes!=[test[@"targetBytes"] unsignedIntegerValue]||
                ![image isEqual:[frame readback:target]]){
                NSLog(@"%@ Metal water fresh-context recovery failed: %@",name,error);return NO;
            }
            recovered++;
        }
    }
    if(!checkLibraryInputs(cache,3,3))return NO;
    // Transparent content behind water cannot enter the opaque snapshot.
    // Changing that same opaque floor must visibly change the resolved water.
    for(NSArray *row in @[@[@"water-original",@"water-steady"],
        @[@"water-copy-control",@"water-copy-hidden-blend"],@[@"water-copy-hidden-blend",@"water-copy-hidden-blend-color"]]){
        NSString *a=[@"metal-" stringByAppendingString:row[0]],*b=[@"metal-" stringByAppendingString:row[1]];
        if(!images[a]||![images[a] isEqual:images[b]]){NSLog(@"Metal water unexpected difference %@",row);return NO;}
    }
    for(NSArray *row in @[@[@"water-steady",@"water-wave"],@[@"water-under-transparent",@"water-front-transparent"],
        @[@"water-front-transparent",@"water-opaque-replacement"],@[@"water-opaque-replacement",@"water-mirror-none"],
        @[@"water-mirror-none",@"water-hdr"],@[@"water-hdr",@"water-cleared"],
        @[@"water-copy-hidden-blend-color",@"water-copy-opaque-color"]]){
        NSString *a=[@"metal-" stringByAppendingString:row[0]],*b=[@"metal-" stringByAppendingString:row[1]];
        if(waterChangedPixels(images[a],images[b])<=5){NSLog(@"Metal water missing authored effect %@",row);return NO;}
    }
    [frame releasePages];
    if(frame.waterTargetBytes||frame.residentTexturePayloadBytes||frame.residentMeshCount||refused!=1||recovered!=5)return NO;
    NSDictionary *combined=[NSJSONSerialization JSONObjectWithData:load(dir,@"metal-water-sky.json") options:0 error:nil];
    NSArray *skyCases=combined[@"cases"];if(skyCases.count!=2)return NO;
    for(NSDictionary *test in skyCases){
        NSString *name=test[@"name"];BOOL red=[test[@"red"] boolValue];MetalFrame *owner=[[MetalFrame alloc] initWithDevice:device error:&error];
        for(NSDictionary *page in test[@"pages"])if(!uploadIblPage(owner,dir,page,NO))return NO;
        if(!owner||!stageMixedBatches(owner,dir,name,[test[@"batches"] unsignedIntegerValue],&error)||
            ![owner draw:load(dir,[name stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
            owner.skyDrawCalls!=1||owner.waterTargetBytes!=width*height*12)return NO;
        NSData *image=[owner readback:target];if(image.length!=width*height*4)return NO;
        // The center ray intersects the water plane; no opaque geometry, IBL
        // lighting or mirror exists. Its dominant channel must come from the
        // color-matched sky in the immutable opaque snapshot.
        const uint8_t *pixel=(const uint8_t *)image.bytes+4*((height/2)*width+width/2);
        if(pixel[3]!=255||(red?(int)pixel[2]-pixel[0]:(int)pixel[0]-pixel[2])<16){
            NSLog(@"%@ lacked transmitted sky color %u,%u,%u",name,pixel[2],pixel[1],pixel[0]);return NO;
        }
        [owner releasePages];if(owner.waterTargetBytes||owner.residentTexturePayloadBytes)return NO;
    }
    printf("13 Metal HDR water states, five exact recoveries, two sky-copy color cases, opaque-only snapshot, mirror tone and direct-LDR refusal passed\n");return YES;
}
static BOOL checkSpineTint(NSString *dir,id<MTLDevice> device) {
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"project-spine-tint.json") options:0 error:nil];
    NSArray<NSDictionary *> *cases=manifest[@"cases"];
    if(cases.count!=9)return NO;
    NSError *error=nil;MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    if(!frame)return NO;
    NSUInteger total=0;
    NSData *neutralImage=nil;
    for(NSDictionary *test in cases){
        NSString *name=test[@"name"];BOOL world=[test[@"world"] boolValue];
        NSUInteger width=[test[@"physical"][0] unsignedIntegerValue],height=[test[@"physical"][1] unsignedIntegerValue];
        id<MTLTexture> target=affineTarget(device,width,height);
        NSArray *pages=test[@"pages"];
        if(!target||!uploadAffinePages(frame,dir,pages))return NO;
        if(world&&!stageMixedBatches(frame,dir,name,[test[@"batches"] unsignedIntegerValue],&error))return NO;
        if(![frame draw:load(dir,[name stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]){
            NSLog(@"%@ Spine tint refused: %@",name,error);return NO;
        }
        NSData *actual=[frame readback:target];
        if(actual.length!=width*height*4)return NO;
        const uint8_t *pixels=actual.bytes;
        for(NSArray *probe in test[@"expected"]){
            NSUInteger x=[probe[0] unsignedIntegerValue],y=[probe[1] unsignedIntegerValue],at=(y*width+x)*4;
            if(x>=width||y>=height||pixels[at+3]!=255)return NO;
            for(NSUInteger channel=0;channel<3;channel++)if(abs((int)pixels[at+2-channel]-[probe[2+channel] intValue])>[probe[5] intValue]){
                NSLog(@"%@ Spine tint (%lu,%lu) channel %lu read %u expected %@",name,(unsigned long)x,(unsigned long)y,
                    (unsigned long)channel,pixels[at+2-channel],probe[2+channel]);return NO;
            }
            ++total;
        }
        if([name isEqualToString:@"neutral"])neutralImage=actual;
        if([name isEqualToString:@"both"]){
            // Old EGR2 needs no two-color branch, even after this exact renderer
            // has executed a tinted EGR8 frame.
            if(!neutralImage||![frame draw:load(dir,@"neutral.bin") target:target drawable:nil error:&error]||
                ![neutralImage isEqual:[frame readback:target]])return NO;
        }
        if([test[@"recover"] boolValue]){
            [frame releasePages];
            if(!uploadAffinePages(frame,dir,pages))return NO;
            NSString *full=[name stringByAppendingString:@".recover"];
            if(world&&!stageMixedBatches(frame,dir,full,[test[@"recoveryBatches"] unsignedIntegerValue],&error))return NO;
            if(![frame draw:load(dir,[full stringByAppendingPathExtension:@"bin"]) target:target drawable:nil error:&error]||
                ![actual isEqual:[frame readback:target]])return NO;
            if(world&&frame.confirmedFrameId!=[test[@"id"] longLongValue])return NO;
        }
        [frame releasePages];
        if(frame.residentTexturePayloadBytes||frame.residentMeshCount||frame.confirmedFrameId!=-1)return NO;
    }
    printf("%lu Metal Spine two-color cases, %lu independent pixel probes, legacy EGR2, E3DB HUD and fresh recoveries passed\n",
        (unsigned long)cases.count,(unsigned long)total);
    return YES;
}

static BOOL checkStaticLayers(NSString *dir,id<MTLDevice> device){
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"native-static-layers.json") options:0 error:nil];
    NSArray *physical=manifest[@"physical"],*operations=manifest[@"operations"];
    if(physical.count!=2||!operations.count)return NO;
    NSUInteger width=[physical[0] unsignedIntegerValue],height=[physical[1] unsignedIntegerValue];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:width height:height mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    if(!frame||!target)return NO;
    NSMutableDictionary<NSString *,NSData *> *images=[NSMutableDictionary dictionary];
    NSData *last=nil;NSUInteger bakes=0,probes=0;
    for(NSDictionary *row in operations){
        NSString *name=row[@"name"],*op=row[@"op"];BOOL actual=NO,accept=[row[@"accept"] boolValue];error=nil;
        NSData *packet=row[@"file"]?load(dir,row[@"file"]):nil;
        if([op isEqualToString:@"upload"]){
            actual=[frame upload:packet slot:[row[@"slot"] unsignedIntegerValue] width:[row[@"width"] unsignedIntegerValue]
                height:[row[@"height"] unsignedIntegerValue] worldColor:NO];
        }else if([op isEqualToString:@"releasePage"])actual=[frame releasePage:[row[@"slot"] unsignedIntegerValue]];
        else if([op isEqualToString:@"reset"]){[frame releasePages];actual=YES;}
        else if([op isEqualToString:@"bake"]){actual=[frame bakeLayer:packet error:&error];if(actual)bakes++;}
        else if([op isEqualToString:@"release"])actual=[frame releaseLayer:packet error:&error];
        else if([op isEqualToString:@"draw"])actual=[frame draw:packet target:target drawable:nil error:&error];
        else return NO;
        if(actual!=accept||frame.residentLayerBytes!=[row[@"bytes"] unsignedIntegerValue]||
            frame.readyLayers!=[row[@"ready"] unsignedIntegerValue]||frame.layerBakeCount!=bakes){
            NSLog(@"%@ retained layer status mismatch: accepted %d, bytes %lu, ready %lu: %@",name,actual,
                (unsigned long)frame.residentLayerBytes,(unsigned long)frame.readyLayers,error);return NO;
        }
        if([op isEqualToString:@"releasePage"]&&frame.residentTexturePayloadBytes!=frame.residentLayerBytes)return NO;
        if([op isEqualToString:@"draw"]){
            // Test-only readback verifies actual retained GPU output, including
            // rejected stale placements preserving the preceding target.
            NSData *image=[frame readback:target];if(image.length!=width*height*4)return NO;
            if(!actual){if(last&&![last isEqual:image])return NO;continue;}
            if(frame.layerDrawCalls!=[row[@"drawCalls"] unsignedIntegerValue])return NO;
            if(row[@"sameAs"]&&![images[row[@"sameAs"]] isEqual:image])return NO;
            for(NSArray *point in row[@"probes"]){
                NSUInteger x=[point[0] unsignedIntegerValue],y=[point[1] unsignedIntegerValue];if(x>=width||y>=height)return NO;
                const uint8_t *pixel=(const uint8_t *)image.bytes+4*(y*width+x);int tol=[point[5] intValue];
                if(abs(pixel[2]-[point[2] intValue])>tol||abs(pixel[1]-[point[3] intValue])>tol||
                    abs(pixel[0]-[point[4] intValue])>tol||pixel[3]!=255){
                    NSLog(@"%@ retained layer probe %@ got %u,%u,%u,%u",name,point,pixel[2],pixel[1],pixel[0],pixel[3]);return NO;
                }probes++;
            }
            images[name]=image;last=image;
        }
    }
    if(frame.residentTexturePayloadBytes||frame.residentLayerBytes||frame.readyLayers||bakes!=5)return NO;
    printf("%lu Metal retained-layer operations, %lu real bakes, %lu pixel probes, source release, stale refusal and exact context recovery passed\n",
        (unsigned long)operations.count,(unsigned long)bakes,(unsigned long)probes);return YES;
}
static BOOL checkLayeredWorldHudFile(NSString *dir,id<MTLDevice> device,NSString *manifestName){
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,manifestName) options:0 error:nil];
    NSArray *physical=manifest[@"physical"],*operations=manifest[@"operations"];
    if(physical.count!=2||!operations.count)return NO;
    NSUInteger width=[physical[0] unsignedIntegerValue],height=[physical[1] unsignedIntegerValue];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB width:width height:height mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    if(!frame||!target)return NO;
    NSMutableDictionary<NSString *,NSData *> *images=[NSMutableDictionary dictionary];
    NSUInteger executed=0,bakes=0,probes=0,refusals=0;
    for(NSDictionary *row in operations){
        // RSL1 scene-scale is genuinely GLES-only on this profile. The final
        // following reset is self contained, so skipping those two states
        // neither fabricates a Metal result nor uses their geometry predecessor.
        if([row[@"glesOnly"] boolValue])continue;
        executed++;
        NSString *name=row[@"name"],*op=row[@"op"];BOOL actual=NO,accept=[row[@"accept"] boolValue];error=nil;
        NSData *packet=row[@"file"]?load(dir,row[@"file"]):nil;
        if([op isEqualToString:@"reset"]){[frame releasePages];actual=YES;}
        else if([op isEqualToString:@"upload"])actual=[frame upload:packet slot:[row[@"slot"] unsignedIntegerValue]
            width:[row[@"width"] unsignedIntegerValue] height:[row[@"height"] unsignedIntegerValue] worldColor:NO];
        else if([op isEqualToString:@"bake"]){actual=[frame bakeLayer:packet error:&error];if(actual)bakes++;}
        else if([op isEqualToString:@"release"])actual=[frame releaseLayer:packet error:&error];
        else if([op isEqualToString:@"draw"]){
            for(NSUInteger i=0;i<[row[@"batches"] unsignedIntegerValue];i++){
                NSData *batch=load(dir,[NSString stringWithFormat:@"%@.batch%lu",name,(unsigned long)i]);
                if(!batch||![frame stageBatch:batch error:&error])return NO;
            }
            actual=[frame draw:packet target:target drawable:nil error:&error];
        }else return NO;
        if(actual!=accept||frame.residentLayerBytes!=[row[@"bytes"] unsignedIntegerValue]||
            frame.readyLayers!=[row[@"ready"] unsignedIntegerValue]||frame.layerBakeCount!=bakes){
            NSLog(@"%@ layered world retained status mismatch: %@",name,error);return NO;
        }
        if(![op isEqualToString:@"draw"])continue;
        NSData *image=[frame readback:target];if(image.length!=width*height*4)return NO;
        if(!actual){
            refusals++;
            if(![error.domain isEqual:@"EgretFrame"]||error.code!=2||
                (row[@"unchanged"]&&![images[row[@"unchanged"]] isEqual:image]))return NO;
            continue;
        }
        if(frame.layerDrawCalls!=[row[@"drawCalls"] unsignedIntegerValue])return NO;
        if(row[@"sameAs"]&&![images[row[@"sameAs"]] isEqual:image])return NO;
        for(NSArray *point in row[@"probes"]){
            NSUInteger x=[point[0] unsignedIntegerValue],y=[point[1] unsignedIntegerValue];if(x>=width||y>=height)return NO;
            const uint8_t *pixel=(const uint8_t *)image.bytes+4*(y*width+x);int tol=[point[5] intValue];
            if(abs(pixel[2]-[point[2] intValue])>tol||abs(pixel[1]-[point[3] intValue])>tol||
               abs(pixel[0]-[point[4] intValue])>tol||pixel[3]!=255){
                NSLog(@"%@ layered world probe %@ got %u,%u,%u,%u",name,point,pixel[2],pixel[1],pixel[0],pixel[3]);return NO;
            }probes++;
        }
        for(NSDictionary *point in row[@"equalPixels"]){
            NSData *reference=images[point[@"state"]];
            NSUInteger x=[point[@"x"] unsignedIntegerValue],y=[point[@"y"] unsignedIntegerValue];
            if(reference.length!=image.length||x>=width||y>=height)return NO;
            const uint8_t *pixel=(const uint8_t *)image.bytes+4*(y*width+x);
            const uint8_t *prior=(const uint8_t *)reference.bytes+4*(y*width+x);int tol=[point[@"tolerance"] intValue];
            for(int i=0;i<4;i++)if(abs(pixel[i]-prior[i])>tol)return NO;
            probes++;
        }
        images[name]=image;
    }
    NSUInteger expectedBakes=manifest[@"bakeCount"]?[manifest[@"bakeCount"] unsignedIntegerValue]:3;
    NSUInteger expectedRefusals=manifest[@"refusals"]?[manifest[@"refusals"] unsignedIntegerValue]:2;
    if(frame.residentLayerBytes||frame.readyLayers||bakes!=expectedBakes||refusals!=expectedRefusals)return NO;
    [frame releasePages];if(frame.residentTexturePayloadBytes||frame.residentMeshCount||frame.confirmedFrameId!=-1)return NO;
    printf("%lu Metal layered World3D HUD operations, %lu bakes, %lu probes, post isolation/refusal/exact recovery passed (GLES-only scene scale excluded)\n",
        (unsigned long)executed,(unsigned long)bakes,(unsigned long)probes);return YES;
}
static BOOL checkLayeredWorldHud(NSString *dir,id<MTLDevice> device){
    return checkLayeredWorldHudFile([dir stringByAppendingPathComponent:@"layered-world"],device,@"native-layered-world-hud.json")&&
        checkLayeredWorldHudFile([dir stringByAppendingPathComponent:@"layered-tint"],device,@"native-layered-tint-integration.json");
}
static BOOL checkCodedColorUi(NSString *dir,id<MTLDevice> device){
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"native-coded-ui.json") options:0 error:nil];
    NSArray *physical=manifest[@"physical"],*operations=manifest[@"operations"];
    if(physical.count!=2||!operations.count)return NO;
    NSUInteger width=[physical[0] unsignedIntegerValue],height=[physical[1] unsignedIntegerValue];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB width:width height:height mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[device newTextureWithDescriptor:desc];NSError *error=nil;
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
    if(!frame||!target)return NO;
    NSMutableDictionary<NSString *,NSData *> *images=[NSMutableDictionary dictionary];
    NSUInteger executed=0,probes=0,refusals=0;
    for(NSDictionary *row in operations){
        // The following full reset is independent of GLES-only scaled targets.
        if([row[@"glesOnly"] boolValue])continue;
        executed++;
        NSString *name=row[@"name"],*op=row[@"op"];BOOL actual=NO,accept=[row[@"accept"] boolValue];error=nil;
        NSData *packet=row[@"file"]?load(dir,row[@"file"]):nil;
        if([op isEqualToString:@"upload"]){
            actual=[frame upload:packet slot:[row[@"slot"] unsignedIntegerValue] width:[row[@"width"] unsignedIntegerValue]
                height:[row[@"height"] unsignedIntegerValue] worldColor:NO];
        }else if([op isEqualToString:@"releasePage"])actual=[frame releasePage:[row[@"slot"] unsignedIntegerValue]];
        else if([op isEqualToString:@"reset"]){[frame releasePages];actual=YES;}
        else if([op isEqualToString:@"draw"]){
            for(NSUInteger i=0;i<[row[@"batches"] unsignedIntegerValue];i++){
                NSData *batch=load(dir,[NSString stringWithFormat:@"%@.batch%lu",name,(unsigned long)i]);
                if(!batch||![frame stageBatch:batch error:&error])return NO;
            }
            actual=[frame draw:packet target:target drawable:nil error:&error];
        }else return NO;
        if(actual!=accept){NSLog(@"%@ coded UI status mismatch: %@",name,error);return NO;}
        if(![op isEqualToString:@"draw"])continue;
        NSData *image=[frame readback:target];if(image.length!=width*height*4)return NO;
        if(!actual){
            refusals++;
            if(![error.domain isEqual:@"EgretFrame"]||error.code!=1||
                (row[@"unchanged"]&&![images[row[@"unchanged"]] isEqual:image]))return NO;
            continue;
        }
        if(row[@"sameAs"]&&![images[row[@"sameAs"]] isEqual:image])return NO;
        for(NSArray *point in row[@"probes"]){
            NSUInteger x=[point[0] unsignedIntegerValue],y=[point[1] unsignedIntegerValue];if(x>=width||y>=height)return NO;
            const uint8_t *pixel=(const uint8_t *)image.bytes+4*(y*width+x);int tol=[point[5] intValue];
            if(abs(pixel[2]-[point[2] intValue])>tol||abs(pixel[1]-[point[3] intValue])>tol||
               abs(pixel[0]-[point[4] intValue])>tol||pixel[3]!=255){
                NSLog(@"%@ coded UI probe %@ got %u,%u,%u,%u",name,point,pixel[2],pixel[1],pixel[0],pixel[3]);return NO;
            }probes++;
        }
        for(NSDictionary *point in row[@"equalPixels"]){
            NSData *reference=images[point[@"state"]];NSUInteger x=[point[@"x"] unsignedIntegerValue],y=[point[@"y"] unsignedIntegerValue];
            if(reference.length!=image.length||x>=width||y>=height)return NO;
            const uint8_t *pixel=(const uint8_t *)image.bytes+4*(y*width+x),*prior=(const uint8_t *)reference.bytes+4*(y*width+x);
            int tol=[point[@"tolerance"] intValue];
            for(int i=0;i<4;i++)if(abs(pixel[i]-prior[i])>tol)return NO;
            probes++;
        }
        for(NSDictionary *point in row[@"codedOver"]){
            NSData *reference=images[point[@"state"]];NSUInteger x=[point[@"x"] unsignedIntegerValue],y=[point[@"y"] unsignedIntegerValue];
            if(reference.length!=image.length||x>=width||y>=height)return NO;
            const uint8_t *pixel=(const uint8_t *)image.bytes+4*(y*width+x),*prior=(const uint8_t *)reference.bytes+4*(y*width+x);
            NSArray *rgb=point[@"rgb"];double alpha=[point[@"alpha"] doubleValue];int tol=[point[@"tolerance"] intValue];
            for(int i=0;i<3;i++){
                int want=(int)lround([rgb[2-i] doubleValue]*alpha+prior[i]*(1-alpha));
                if(abs(pixel[i]-want)>tol||pixel[3]!=255)return NO;
            }
            probes++;
        }
        images[name]=image;
    }
    if(refusals!=2||!probes)return NO;
    [frame releasePages];if(frame.residentTexturePayloadBytes||frame.residentMeshCount||frame.confirmedFrameId!=-1)return NO;
    printf("%lu Metal native coded UI operations, %lu independent probes, two refusals and exact fresh recovery passed (GLES-only scale excluded)\n",
        (unsigned long)executed,(unsigned long)probes);return YES;
}
// A renderer has 64 MiB for pictures until its host tells of more, and one of them may have 4096 pixels on each side.
static uint32_t waitForShader(EgretMetalShaders2D *shaders,uint32_t number,uint32_t blend) {
    for(int i=0;i<1000;i++){
        uint32_t state=[shaders stateOf:number blend:blend];
        if(state)return state;
        usleep(10*1000);
    }
    return 0;
}
// The frames of project-shader-fixtures.mjs, whose colours are computed from the formulas alone.
static BOOL checkCustomShaders(NSString *root,id<MTLDevice> device) {
    NSString *dir=[root stringByAppendingPathComponent:@"custom-shaders"];
    NSDictionary *manifest=[NSJSONSerialization JSONObjectWithData:load(dir,@"project-shaders.json") options:0 error:nil];
    NSArray<NSDictionary *> *cases=manifest[@"cases"];
    BOOL offline=[NSProcessInfo.processInfo.environment[@"EGRET_TEST_OFFLINE_METAL"] isEqual:@"1"];
    if(cases.count<13)return NO;
    NSUInteger total=0;NSError *error=nil;
    NSMutableDictionary<NSString *,NSData *> *images=[NSMutableDictionary new];
    CFTimeInterval longest[2]={0,0};
    for(NSDictionary *test in cases){
        NSString *name=test[@"name"];
        EgretMetalShaders2D *shaders=[[EgretMetalShaders2D alloc] initWithDevice:device];
        BOOL reads=NO;
        for(NSDictionary *program in test[@"programs"][@"msl"]){
            if(![shaders registerProgram:[program[@"number"] unsignedIntValue] description:program[@"text"]]||
                [shaders registerProgram:[program[@"number"] unsignedIntValue] description:program[@"text"]])return NO;
            reads|=[program[@"text"] containsString:@"\"usesScreen\":true"];
        }
        if(shaders.readsScreen!=reads)return NO;
        NSUInteger width=[test[@"physical"][0] unsignedIntegerValue],height=[test[@"physical"][1] unsignedIntegerValue];
        id<MTLTexture> target=affineTarget(device,width,height);
        NSData *packet=load(dir,[name stringByAppendingPathExtension:@"bin"]);
        NSArray *pages=test[@"pages"];
        // A renderer that comes after the background or a memory warning draws the same bytes with the same programs.
        for(int round=0;round<2;round++){
            MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
            frame.shaders=shaders;
            for(NSDictionary *page in pages)if(![frame upload:load(dir,page[@"file"]) slot:[page[@"slot"] unsignedIntegerValue]
                width:[page[@"width"] unsignedIntegerValue] height:[page[@"height"] unsignedIntegerValue] worldColor:NO])return NO;
            // A game goes on without a shader until all that a frame needs is built, so no frame waits for a compiler.
            if(!round)for(NSDictionary *program in test[@"programs"][@"msl"])for(uint32_t blend=0;blend<EgretShaderBlends2D;blend++)waitForShader(shaders,[program[@"number"] unsignedIntValue],blend);
            NSData *image=nil;
            for(int again=0;again<2;again++){
                CFTimeInterval begin=CFAbsoluteTimeGetCurrent();
                if(![frame draw:packet target:target drawable:nil error:&error]){NSLog(@"%@ custom shaders refused: %@",name,error);return NO;}
                NSData *read=[frame readback:target];
                // The world of a case has programs of its own to build.
                if(!round&&![test[@"world"] boolValue])longest[again]=MAX(longest[again],(CFAbsoluteTimeGetCurrent()-begin)*1000);
                if(image&&![image isEqual:read]){NSLog(@"%@ custom shaders differ when they are drawn again",name);return NO;}
                image=read;
            }
            if(image.length!=width*height*4)return NO;
            if(round){
                if(![image isEqual:images[name]]){NSLog(@"%@ custom shaders differ after a new renderer",name);return NO;}
                break;
            }
            images[name]=image;
            [shaders purge];
            [frame releasePages];
            if(shaders.libraryCount||(offline&&shaders.sourceCompiles)){NSLog(@"%@ custom shaders compiled again",name);return NO;}
        }
        const uint8_t *pixels=images[name].bytes;
        for(NSArray *probe in test[@"expected"]){
            NSUInteger x=[probe[0] unsignedIntegerValue],y=[probe[1] unsignedIntegerValue],at=(y*width+x)*4;
            if(x>=width||y>=height||pixels[at+3]!=255)return NO;
            for(NSUInteger channel=0;channel<3;channel++)if(abs((int)pixels[at+2-channel]-[probe[2+channel] intValue])>[probe[5] intValue]){
                NSLog(@"%@ custom shaders expected %@, read RGB %u,%u,%u",name,probe,pixels[at+2],pixels[at+1],pixels[at]);return NO;
            }
            ++total;
        }
    }
    printf("custom shaders%s: with programs that are ready the first frame took at most %.1f ms, the next at most %.1f ms\n",offline?" built ahead":"",longest[0],longest[1]);
    if(offline)goto done;
    {
        // What is wrong with a source is told with the line of its function, and only what it colours is not drawn.
        EgretMetalShaders2D *shaders=[[EgretMetalShaders2D alloc] initWithDevice:device];
        NSString *(^described)(NSString *,NSString *)=^NSString *(NSString *fragment,NSString *vertex){
            NSMutableDictionary *said=[@{@"name":@"t",@"drawing":@"direct",@"alpha":@"straight",@"textures":@[],@"fragment":fragment,@"usesLocal":@(vertex!=nil)} mutableCopy];
            said[@"vertex"]=vertex;
            return [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:said options:0 error:nil] encoding:NSUTF8StringEncoding];
        };
        NSString *good=@"float4 s2d_fragment(float4 color, float2 uv) {\n    return color;\n}\n";
        NSString *bad=@"float4 s2d_fragment(float4 color, float2 uv) {\n    return colour;\n}\n";
        NSString *badVertex=@"float2 s2d_vertex(float2 position, float2 uv) {\n    float2 p = position;\n    return q;\n}\n";
        if(![shaders registerProgram:1 description:described(good,nil)]||![shaders registerProgram:2 description:described(bad,nil)]||
            ![shaders registerProgram:3 description:described(good,badVertex)]||[shaders registerProgram:4 description:@"{}"]||
            [shaders registerProgram:0 description:described(good,nil)])return NO;
        // A vertex function may ask for the size of a texel of its picture.
        if(![shaders registerProgram:5 description:described(good,@"float2 s2d_vertex(float2 position, float2 uv) { return position + s2d_pixelSize() * s2d_time(); }\n")]||
            waitForShader(shaders,5,0)!=1)return NO;
        [shaders releaseProgram:5];
        if([shaders stateOf:1 blend:0]==2)return NO;
        for(uint32_t blend=0;blend<EgretShaderFilter2D;blend++)if(waitForShader(shaders,1,blend)!=1)return NO;
        if([shaders stateOf:1 blend:EgretShaderFilter2D]!=2||waitForShader(shaders,2,0)!=2||waitForShader(shaders,3,0)!=2)return NO;
        NSDictionary *(^said)(uint32_t)=^NSDictionary *(uint32_t number){
            return [NSJSONSerialization JSONObjectWithData:[[shaders logOf:number] dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
        };
        if(![said(2)[@"line"] isEqual:@2]||![said(2)[@"part"] isEqual:@"fragment"]||![said(2)[@"stage"] isEqual:@"compile"]||
            ![said(3)[@"line"] isEqual:@3]||![said(3)[@"part"] isEqual:@"vertex"]){NSLog(@"Custom shader log: %@ %@",[shaders logOf:2],[shaders logOf:3]);return NO;}
        NSDictionary *test=cases[0];
        NSData *packet=load(dir,[test[@"name"] stringByAppendingPathExtension:@"bin"]);
        MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:&error];
        EgretMetalShaders2D *broken=[[EgretMetalShaders2D alloc] initWithDevice:device];
        for(NSDictionary *program in test[@"programs"][@"msl"])
            if(![broken registerProgram:[program[@"number"] unsignedIntValue] description:described(bad,nil)])return NO;
        frame.shaders=broken;
        for(NSDictionary *page in test[@"pages"])if(![frame upload:load(dir,page[@"file"]) slot:[page[@"slot"] unsignedIntegerValue]
            width:[page[@"width"] unsignedIntegerValue] height:[page[@"height"] unsignedIntegerValue] worldColor:NO])return NO;
        if(![frame draw:packet target:affineTarget(device,64,32) drawable:nil error:&error])return NO;
        [shaders releaseProgram:1];
        if([shaders stateOf:1 blend:0]!=2||shaders.programCount!=2)return NO;
        // Logs can be requested after release or after registration was refused.
        NSDictionary *missing=@{@"stage":@"device",@"log":@"No such shader"};
        if(![said(1) isEqual:missing]||![said(4) isEqual:missing])return NO;
    }
done:
    printf("%lu Metal custom 2D shader frames, %lu computed colours, new renderers after a purge, and logs by line passed%s\n",
        (unsigned long)cases.count,(unsigned long)total,offline?" with libraries of the package":"");
    return YES;
}
static BOOL checkTextureLimit(id<MTLDevice> device) {
    MetalFrame *frame=[[MetalFrame alloc] initWithDevice:device error:nil];
    NSData *large=[NSMutableData dataWithLength:2048*2048*4],*largest=[NSMutableData dataWithLength:4096*4096*4];
    BOOL (^put)(NSData *,NSUInteger,NSUInteger)=^BOOL(NSData *pixels,NSUInteger slot,NSUInteger edge) {
        return [frame upload:pixels slot:slot width:edge height:edge worldColor:NO];
    };
    for(NSUInteger slot=1;slot<=4;slot++)if(!put(large,slot,2048))return NO;
    if(put(large,5,2048)||frame.residentTexturePayloadBytes!=64*1024*1024)return NO;
    frame.textureLimit=256*1024*1024;
    if(!put(largest,5,4096))return NO;
    for(NSUInteger slot=6;slot<=13;slot++)if(!put(large,slot,2048))return NO;
    if(put(large,14,2048))return NO;
    // What a page gives back is there for the next one.
    return [frame releasePage:5]&&put(large,14,2048);
}
int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 2) return 2;
        NSString *dir = [NSString stringWithUTF8String:argv[1]];
        NSArray *cases = [NSJSONSerialization JSONObjectWithData:load(dir,@"cases.json") options:0 error:nil];
        id<MTLDevice> device = MTLCreateSystemDefaultDevice();
        NSError *error = nil;
        MetalFrame *frame = [[MetalFrame alloc] initWithDevice:device error:&error];
        if (!frame || !cases.count) { NSLog(@"Test setup failed: %@",error); return 2; }
        if (!checkTextureLimit(device)) { NSLog(@"Texture limit failed"); return 1; }
        if (!checkCustomShaders(dir,device)) { NSLog(@"Custom shaders failed"); return 1; }
        size_t checked = 0;
        for (NSDictionary *test in cases) {
            NSString *name = test[@"name"];
            NSUInteger w = [test[@"width"] unsignedIntegerValue], h = [test[@"height"] unsignedIntegerValue];
            NSArray *pages = test[@"pages"];
            for (NSDictionary *p in pages) {
                if (![frame upload:load(dir,p[@"file"]) slot:[p[@"slot"] unsignedIntegerValue]
                    width:[p[@"w"] unsignedIntegerValue] height:[p[@"h"] unsignedIntegerValue] worldColor:NO]) return 2;
            }
            MTLTextureDescriptor *desc = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
                width:w height:h mipmapped:NO];
            desc.usage = MTLTextureUsageRenderTarget;
            desc.storageMode = MTLStorageModePrivate;
            id<MTLTexture> target = [device newTextureWithDescriptor:desc];
            NSData *packet = load(dir,[name stringByAppendingPathExtension:@"bin"]);
            if (!target || !packet) return 2;
            error = nil;
            if (![frame draw:packet target:target drawable:nil error:&error]) {
                NSLog(@"%@ rejected: %@",name,error); return 1;
            }
            NSData *image = [frame readback:target];
            if (image.length != w*h*4) return 2;
            for (NSArray *probe in test[@"probes"]) {
                unsigned x = [probe[0] unsignedIntValue], y = [probe[1] unsignedIntValue];
                if (x >= w || y >= h) return 2;
                const uint8_t *p = (const uint8_t *)image.bytes + 4*(w*y+x);
                int tolerance = [probe[5] intValue];
                if (abs(p[2]-[probe[2] intValue]) > tolerance || abs(p[1]-[probe[3] intValue]) > tolerance
                    || abs(p[0]-[probe[4] intValue]) > tolerance || p[3] != 255) {
                    NSLog(@"%@ expected %@, read RGBA %u,%u,%u,%u",name,probe,p[2],p[1],p[0],p[3]); return 1;
                }
                ++checked;
            }
            if (pages.count) {
                [frame releasePages];
                if ([frame draw:packet target:target drawable:nil error:&error] || error.code != 2) {
                    NSLog(@"%@ accepted a retired page or returned the wrong error",name); return 1;
                }
            }
        }
        [frame releasePages];
        printf("%lu Metal frames, %zu pixel probes passed on %s\n",(unsigned long)cases.count,checked,device.name.UTF8String);
        if (!checkInstances(dir,device) || !checkMixed(dir,device) || !checkComposable(dir,device) || !checkComposableLighting(dir,device) || !checkComposableShadow(dir,device) || !checkPbrMaps(dir,device) || !checkCompressedEtc2(dir,device) || !checkAstc(dir,device) || !checkComposableParticles(dir,device) || !checkMasks(dir,device) || !checkReflection(dir,device) || !checkHdrPost(dir,device) || !checkComposableSamplers(dir,device) || !checkComposedPipeline(dir,device) || !checkComposableTransparency(dir,device) || !checkTiledLights(dir,device) || !checkDepthPost(dir,device) || !checkLargeInstances(dir,device) || !checkSegmentedGeometry(dir,device) || !checkIbl(dir,device) || !checkFogSky([dir stringByAppendingPathComponent:@"fog-sky"],device) || !checkAdvancedShadows(dir,device) || !checkAffineClips(dir,device) || !checkWorldSourceFixtures(dir,device,@"world-surface-extensions.json") || !checkWorldSourceFixtures([dir stringByAppendingPathComponent:@"metal-hooks"],device,@"world-metal-hooks.json") || !checkMetalWater([dir stringByAppendingPathComponent:@"metal-water"],device) || !checkMetalThin([dir stringByAppendingPathComponent:@"metal-thin"],device) || !checkSpineTint([dir stringByAppendingPathComponent:@"spine-tint"],device) || !checkStaticLayers([dir stringByAppendingPathComponent:@"static-layers"],device) || !checkLayeredWorldHud(dir,device) || !checkCodedColorUi([dir stringByAppendingPathComponent:@"coded-color"],device)) return 1;
    }
    return 0;
}
