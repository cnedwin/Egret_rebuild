// SPDX-License-Identifier: Apache-2.0
#import "MetalFrame.h"
#import "MetalWorld.h"
#import "MetalProject2D.h"
#import "egret_frame2d.h"
#import "egret_etc2.h"
#import "egret_layers2d.h"
#import <simd/simd.h>
#import <math.h>
#include <string.h>

static NSError *failure(NSString *reason) {
    return [NSError errorWithDomain:@"EgretMetal" code:1 userInfo:@{NSLocalizedDescriptionKey:reason}];
}
static double linear(uint8_t code) {
    double c = code / 255.0;
    return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
}
static const NSUInteger TextureBudget=64*1024*1024;
static BOOL hasLayeredWorldHud(NSData *packet){
    if(packet.length<172||memcmp(packet.bytes,"E3DB",4)!=0)return NO;
    const uint8_t *bytes=packet.bytes;uint32_t hud=0;memcpy(&hud,bytes+8,4);
    return hud>=120&&hud<=packet.length-172&&!memcmp(bytes+packet.length-hud,"LFR2",4);
}
static BOOL hasCodedWorldHud(NSData *packet){
    if(packet.length<172||memcmp(packet.bytes,"E3DB",4)!=0)return NO;
    const uint8_t *bytes=packet.bytes;uint32_t hud=0;memcpy(&hud,bytes+8,4);
    return hud>=48&&hud<=packet.length-172&&!memcmp(bytes+packet.length-hud,"CBR1",4);
}
static NSUInteger pageBytes(NSUInteger width, NSUInteger height, BOOL mipmapped) {
    NSUInteger bytes = 0;
    for (;;) {
        bytes += width * height * 4;
        if (!mipmapped || (width == 1 && height == 1)) return bytes;
        width = MAX(1,width / 2);
        height = MAX(1,height / 2);
    }
}
@implementation MetalFrame {
    EgretFrame2D *_decoder;
    EgretWorld3D *_worldDecoder;
    MetalWorld *_world;
    MetalProject2D *_project2D;
    id<MTLLibrary> _shaders;
    id<MTLDevice> _device;
    id<MTLCommandQueue> _queue;
    id<MTLCommandBuffer> _lastCommittedCommand;
    id<MTLRenderPipelineState> _pipeline,_codedResolve;
    id<MTLTexture> _codedHud,_codedWorld;
    NSMutableDictionary<NSNumber *,id<MTLTexture>> *_pages;
    NSMutableDictionary<NSNumber *,id<MTLTexture>> *_worldPages;
    NSMutableDictionary<NSNumber *,id<MTLTexture>> *_dataPages;
    NSMutableDictionary<NSNumber *,NSNumber *> *_pageCharges;
    NSUInteger _residentBytes;
    NSUInteger _residentGeneration;
    EgretLayerCache2D *_layerCache;
    NSMutableDictionary<NSNumber *,id<MTLTexture>> *_layerTextures;
    NSUInteger _layerBakeCount,_layerDrawCalls,_encodedLayerPlacements,_layerGeneration;
#if EGRET_DUEL_DIAGNOSTICS
    NSMutableDictionary<NSNumber *,NSNumber *> *_pageVersions;
    NSUInteger _pageSerial;
#endif
}
- (instancetype)initWithDevice:(id<MTLDevice>)device error:(NSError **)error {
    if (!(self = [super init])) return nil;
    _confirmedFrameId = -1;
    _device = device;
    _queue = [device newCommandQueue];
    NSURL *shaderURL = [NSBundle.mainBundle URLForResource:@"Quad" withExtension:@"metal.txt"];
    NSString *source = shaderURL ? [NSString stringWithContentsOfURL:shaderURL encoding:NSUTF8StringEncoding error:error] : nil;
    if (!source) { if (error) *error = failure(@"Missing bundled Metal shader"); return nil; }
    id<MTLLibrary> shaders = [device newLibraryWithSource:source options:nil error:error];
    if (!shaders) return nil;
    _shaders = shaders;
    MTLRenderPipelineDescriptor *desc = [MTLRenderPipelineDescriptor new];
    desc.vertexFunction = [shaders newFunctionWithName:@"quadVertex"];
    desc.fragmentFunction = [shaders newFunctionWithName:@"quadFragment"];
    desc.vertexDescriptor=EgretMetalQuadVertexDescriptor();
    MTLRenderPipelineColorAttachmentDescriptor *color = desc.colorAttachments[0];
    color.pixelFormat = MTLPixelFormatBGRA8Unorm_sRGB;
    color.blendingEnabled = YES;
    color.sourceRGBBlendFactor = color.sourceAlphaBlendFactor = MTLBlendFactorOne;
    color.destinationRGBBlendFactor = color.destinationAlphaBlendFactor = MTLBlendFactorOneMinusSourceAlpha;
    if (!_queue || !desc.vertexFunction || !desc.fragmentFunction) {
        if (error) *error = failure(@"Metal command queue or bundled shader missing");
        return nil;
    }
    _pipeline = [device newRenderPipelineStateWithDescriptor:desc error:error];
    if (!_pipeline) return nil;
    _decoder = egret_frame2d_create();
    _pages = [NSMutableDictionary new];
    _worldPages = [NSMutableDictionary new];
    _dataPages = [NSMutableDictionary new];
    _pageCharges=[NSMutableDictionary new];
#if EGRET_DUEL_DIAGNOSTICS
    _pageVersions=[NSMutableDictionary new];
#endif
    const uint8_t white[4] = {255,255,255,255};
    id<MTLTexture> solid = [self texture:[NSData dataWithBytes:white length:4] width:1 height:1 mipmapped:NO linearData:NO];
    if (!solid) { if (error) *error = failure(@"Cannot allocate the solid page"); return nil; }
    _pages[@0] = solid;
    _worldPages[@0] = solid;
    _dataPages[@0] = solid;
    return self;
}
- (void)commitCommand:(id<MTLCommandBuffer>)command {
    [command commit];
    _lastCommittedCommand = command;
}
- (MTLCommandBufferStatus)waitForLastScheduledCommand {
    id<MTLCommandBuffer> command = _lastCommittedCommand;
    if (!command) return MTLCommandBufferStatusNotEnqueued;
    // All uploads and draws share this ordered queue. Scheduling its tail also covers earlier work.
    if (command.status < MTLCommandBufferStatusScheduled) [command waitUntilScheduled];
    _lastCommittedCommand = nil;
    return command.status;
}
- (id<MTLTexture>)texture:(NSData *)data width:(NSUInteger)w height:(NSUInteger)h
               mipmapped:(BOOL)mipmapped linearData:(BOOL)linearData {
    MTLPixelFormat format = linearData ? MTLPixelFormatRGBA8Unorm : MTLPixelFormatRGBA8Unorm_sRGB;
    MTLTextureDescriptor *desc = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:format
        width:w height:h mipmapped:mipmapped];
    desc.usage = MTLTextureUsageShaderRead;
    desc.storageMode = MTLStorageModeShared;
    id<MTLTexture> texture = [_device newTextureWithDescriptor:desc];
    [texture replaceRegion:MTLRegionMake2D(0,0,w,h) mipmapLevel:0 withBytes:data.bytes bytesPerRow:w*4];
    if (texture.mipmapLevelCount > 1) {
        id<MTLCommandBuffer> command = [_queue commandBuffer];
        id<MTLBlitCommandEncoder> blit = [command blitCommandEncoder];
        if (!blit) return nil;
        [blit generateMipmapsForTexture:texture];
        [blit endEncoding];
        // Draws are submitted to this same queue after the immutable page is published.
        [self commitCommand:command];
    }
    return texture;
}
- (BOOL)upload:(NSData *)rgba slot:(NSUInteger)slot width:(NSUInteger)width height:(NSUInteger)height worldColor:(BOOL)worldColor {
    return [self upload:rgba slot:slot width:width height:height worldColor:worldColor worldData:NO];
}
- (BOOL)upload:(NSData *)rgba slot:(NSUInteger)slot width:(NSUInteger)width height:(NSUInteger)height
    worldColor:(BOOL)worldColor worldData:(BOOL)worldData {
    // Charge both generations during replacement. The previous texture can still be retained by GPU work.
    if (slot == 0 || slot > 255 || width == 0 || width > 16384 || height == 0 || height > 16384
        || width*height*4 != rgba.length || rgba.length > 16*1024*1024)
        return NO;
    NSUInteger bytes = pageBytes(width,height,worldColor) + (worldData ? pageBytes(width,height,YES) : 0);
    if (self.residentTexturePayloadBytes + bytes > TextureBudget) return NO;
    id<MTLTexture> replacement = [self texture:rgba width:width height:height mipmapped:worldColor linearData:NO];
    id<MTLTexture> maps = worldData ? [self texture:rgba width:width height:height mipmapped:YES linearData:YES] : nil;
    if (!replacement || (worldData && !maps) ||
        egret_frame2d_page(_decoder,(uint32_t)slot,(uint32_t)width,(uint32_t)height)) return NO;
    _residentBytes+=bytes;_residentBytes-=[_pageCharges[@(slot)] unsignedIntegerValue];
    _pageCharges[@(slot)]=@(bytes);
    [_world invalidateEnvironmentPage:slot];
    _dataPages[@(slot)] = maps;
    _pages[@(slot)] = replacement;
#if EGRET_DUEL_DIAGNOSTICS
    _pageVersions[@(slot)]=@(++_pageSerial);
#endif
    if (worldColor) _worldPages[@(slot)] = replacement;
    else [_worldPages removeObjectForKey:@(slot)];
    return YES;
}
+ (BOOL)supportsCompressedEtc2:(id<MTLDevice>)device {
    // Apple's feature tables require the Apple2 GPU family for EAC/ETC.
    // A source exporter or an Intel Mac is not a device capability probe.
    if(@available(iOS 13.0,macOS 10.15,*))return device&&[device supportsFamily:MTLGPUFamilyApple2];
    return NO;
}
- (id<MTLTexture>)etc2Texture:(NSData *)packet info:(EgretEtc2Info)info linearData:(BOOL)linearData {
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:(linearData?MTLPixelFormatEAC_RGBA8:MTLPixelFormatEAC_RGBA8_sRGB)
        width:info.width height:info.height mipmapped:YES];
    desc.usage=MTLTextureUsageShaderRead;desc.storageMode=MTLStorageModeShared;
    id<MTLTexture> texture=[_device newTextureWithDescriptor:desc];
    if(!texture||texture.mipmapLevelCount!=info.level_count)return nil;
    const uint8_t *bytes=packet.bytes;NSUInteger at=20,w=info.width,h=info.height;
    for(NSUInteger level=0;level<info.level_count;level++){
        NSUInteger row=((w+3)/4)*16,length=row*((h+3)/4);
        [texture replaceRegion:MTLRegionMake2D(0,0,w,h) mipmapLevel:level withBytes:bytes+at bytesPerRow:row];
        at+=length;w=MAX(1,w/2);h=MAX(1,h/2);
    }
    return texture;
}
- (BOOL)uploadEtc2:(NSData *)packet slot:(NSUInteger)slot {
    EgretEtc2Info info={0};
    if(slot<1||slot>255||![MetalFrame supportsCompressedEtc2:_device]||egret_etc2_page_info(packet.bytes,packet.length,&info))return NO;
    NSUInteger bytes=info.payload_bytes*((info.roles&1?1:0)+(info.roles&2?1:0));
    if(self.residentTexturePayloadBytes+bytes>TextureBudget)return NO;
    id<MTLTexture> color=info.roles&1?[self etc2Texture:packet info:info linearData:NO]:nil;
    id<MTLTexture> linearData=info.roles&2?[self etc2Texture:packet info:info linearData:YES]:nil;
    if(((info.roles&1)&&!color)||((info.roles&2)&&!linearData)||egret_frame2d_world_only_page(_decoder,(uint32_t)slot,info.roles))return NO;
    // No HUD texture or generated RGBA mip storage. Keep the old generation
    // alive through all allocations, then atomically publish exactly its roles.
    NSNumber *key=@(slot);_residentBytes+=bytes;_residentBytes-=[_pageCharges[key] unsignedIntegerValue];_pageCharges[key]=@(bytes);
    [_world invalidateEnvironmentPage:slot];
    [_pages removeObjectForKey:key];_worldPages[key]=color;_dataPages[key]=linearData;
#if EGRET_DUEL_DIAGNOSTICS
    _pageVersions[key]=@(++_pageSerial);
#endif
    return YES;
}
- (NSUInteger)residentTexturePayloadBytes{return _residentBytes+self.residentLayerBytes+_world.environmentCubeBytes;}
- (NSUInteger)residentLayerBytes{return egret_layers2d_resident_bytes(_layerCache);}
- (NSUInteger)readyLayers{return egret_layers2d_ready_count(_layerCache);}
- (NSUInteger)layerBakeCount{return _layerBakeCount;}
- (NSUInteger)layerDrawCalls{return _layerDrawCalls;}
- (NSUInteger)stagedGeometryPayloadBytes {return egret_world3d_staged_geometry_bytes(_worldDecoder);}
- (NSUInteger)geometryAssemblyPeakBytes {return egret_world3d_geometry_assembly_peak(_worldDecoder);}
- (NSUInteger)residentMeshCount { return _world.meshCount; }
- (NSUInteger)postTargetCount { return _world.postTargetCount; }
- (NSUInteger)postTargetAllocations { return _world.postTargetAllocations; }
- (NSUInteger)shadowAtlasSize { return _world.shadowAtlasSize; }
- (NSUInteger)shadowAtlasAllocations { return _world.shadowAtlasAllocations; }
- (NSUInteger)shadowTileCount { return _world.shadowTileCount; }
- (NSUInteger)shadowDrawCalls { return _world.shadowDrawCalls; }
- (NSUInteger)environmentCubeCount { return _world.environmentCubeCount; }
- (NSUInteger)environmentCubeAllocations { return _world.environmentCubeAllocations; }
- (NSUInteger)environmentCubeBytes { return _world.environmentCubeBytes; }
#if EGRET_DUEL_DIAGNOSTICS
- (NSDictionary<NSNumber *,NSNumber *> *)pageVersions { return [_pageVersions copy]; }
- (NSArray<NSNumber *> *)residentMeshIds { return [_world residentMeshIds] ?: @[]; }
- (NSArray<NSNumber *> *)lastDefinitions { return [_world lastDefinitions] ?: @[]; }
- (NSDictionary *)liveWorldResources {
    // Slot zero is the renderer-owned white fallback and survives page retirement.
    return @{@"pages":@(_pageCharges.count), @"color":@(_worldPages.count-1),
             @"linear":@(_dataPages.count-1), @"meshes":@(self.residentMeshCount)};
}
#endif
- (NSUInteger)wireGeometryBytes { return _world.wireGeometryBytes; }
- (NSUInteger)uploadedGeometryBytes { return _world.uploadedGeometryBytes; }
- (NSUInteger)instanceGroupCount { return _world.instanceGroupCount; }
- (NSUInteger)residentInstanceBytes { return _world.residentInstanceBytes; }
- (NSUInteger)uploadedInstanceBytes { return _world.uploadedInstanceBytes; }
- (NSUInteger)copiedInstanceBytes { return _world.copiedInstanceBytes; }
- (NSUInteger)instancedDrawCalls { return _world.instancedDrawCalls; }
- (void)discardBatches {
    if (_worldDecoder) egret_world3d_discard_batches(_worldDecoder);
    [_world discardBatches];
}
- (BOOL)stageBatch:(NSData *)packet error:(NSError **)error {
    if (!_worldDecoder) _worldDecoder = egret_world3d_create();
    __attribute__((objc_precise_lifetime)) NSData *owned = packet;
    const EgretGeometry3D *geometry = NULL;
    size_t count = 0;
    int status = egret_world3d_stage_batch(_worldDecoder,owned.bytes,owned.length,&geometry,&count);
    if (!status) {
        if (!_world) _world = [[MetalWorld alloc] initWithDevice:_device error:error];
        if (_world && [_world stage:geometry count:count error:error]) return YES;
    } else if (error) *error = [NSError errorWithDomain:@"EgretFrame" code:status userInfo:nil];
    [self discardBatches];
    return NO;
}
- (void)resetResidency {
    ++_residentGeneration;
    [_project2D releaseTargets];
    if (_worldDecoder) egret_world3d_reset_resident(_worldDecoder);
    _confirmedFrameId = -1;
    _world = nil;
}
- (BOOL)releasePage:(NSUInteger)slot {
    if (!slot || slot>255) return NO;
    NSNumber *key=@(slot);
    NSNumber *charge=_pageCharges[key];
    if(!charge)return YES;
    if(egret_frame2d_page(_decoder,(uint32_t)slot,0,0))return NO;
    _residentBytes-=charge.unsignedIntegerValue;[_pageCharges removeObjectForKey:key];
    [_world invalidateEnvironmentPage:slot];
    // Earlier command buffers retain their textures until their work completes.
    [_pages removeObjectForKey:key];
#if EGRET_DUEL_DIAGNOSTICS
    [_pageVersions removeObjectForKey:key];
#endif
    [_worldPages removeObjectForKey:key];
    [_dataPages removeObjectForKey:key];
    return YES;
}
// All reads, draws and bakes use the same command queue. An empty trailing
// command is a real retirement fence even if a background wait previously
// discarded the most recent command handle. Never block ordinary presentation.
- (BOOL)waitLayerReaders:(NSError **)error {
    id<MTLCommandBuffer> fence=[_queue commandBuffer];
    if(!fence){if(error)*error=failure(@"Cannot enqueue retained-layer retirement fence");return NO;}
    [self commitCommand:fence];[fence waitUntilCompleted];
    if(fence.status!=MTLCommandBufferStatusCompleted){if(error)*error=fence.error;return NO;}
    return YES;
}
- (BOOL)bakeLayer:(NSData *)packet error:(NSError **)error {
    if(error)*error=nil;
    if(!_layerCache)_layerCache=egret_layers2d_create();
    if(!_layerTextures)_layerTextures=[NSMutableDictionary new];
    EgretLayerBake2D bake={0};EgretProjectFrame2D frame={0};
    int status=egret_layers2d_begin_bake(_layerCache,_decoder,packet.bytes,packet.length,
        _residentBytes+_world.environmentCubeBytes,TextureBudget,&bake,&frame);
    if(status){if(error)*error=[NSError errorWithDomain:@"EgretLayer" code:status userInfo:nil];return NO;}
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:bake.width height:bake.height mipmapped:NO];
    desc.storageMode=MTLStorageModePrivate;desc.usage=MTLTextureUsageRenderTarget|MTLTextureUsageShaderRead;
    id<MTLTexture> candidate=[_device newTextureWithDescriptor:desc];
    if(!_project2D&&candidate)_project2D=[[MetalProject2D alloc] initWithDevice:_device library:_shaders error:error];
    id<MTLCommandBuffer> command=candidate&&_project2D?[_queue commandBuffer]:nil;
    BOOL accepted=command&&[_project2D encode:&frame decoder:_decoder target:candidate loadExistingColor:NO
        command:command pages:_pages error:error];
    if(accepted){
        // Completion rather than mere submission authorizes publication and
        // releases all earlier GPU readers of the superseded target.
        [self commitCommand:command];[command waitUntilCompleted];
        accepted=command.status==MTLCommandBufferStatusCompleted;
        if(!accepted&&error)*error=command.error?:failure(@"Retained layer bake did not complete");
    }else if(error&&!*error)*error=failure(@"Cannot allocate or encode retained GPU layer");
    EgretLayerKey2D retired={0};status=egret_layers2d_finish_bake(_layerCache,bake.key,accepted?1:0,&retired);
    if(status){if(error)*error=[NSError errorWithDomain:@"EgretLayer" code:status userInfo:nil];return NO;}
    if(!accepted)return NO;
    _layerTextures[@(bake.key.id)]=candidate;
    if(retired.id&&egret_layers2d_complete_retirement(_layerCache,retired)){
        if(error)*error=failure(@"Retained layer retirement ledger mismatch");return NO;
    }
    ++_layerBakeCount;return YES;
}
- (BOOL)releaseLayer:(NSData *)packet error:(NSError **)error {
    if(packet.length!=16||memcmp(packet.bytes,"LRL1",4)){if(error)*error=failure(@"Invalid retained layer release");return NO;}
    // A refused or never-admitted first use may still explicitly retire its
    // empty identity. No native target can be resurrected by a late packet.
    if(!_layerCache)_layerCache=egret_layers2d_create();
    uint32_t identifier=0;memcpy(&identifier,(const uint8_t *)packet.bytes+8,sizeof(identifier));
    if(_layerTextures[@(identifier)]&&![self waitLayerReaders:error])return NO;
    EgretLayerKey2D retired={0};int status=egret_layers2d_release(_layerCache,packet.bytes,packet.length,&retired);
    if(status){if(error)*error=[NSError errorWithDomain:@"EgretLayer" code:status userInfo:nil];return NO;}
    if(retired.id){
        [_layerTextures removeObjectForKey:@(retired.id)];
        if(egret_layers2d_complete_retirement(_layerCache,retired)){if(error)*error=failure(@"Retained layer retirement ledger mismatch");return NO;}
    }
    return YES;
}
- (void)resetLayers {
    ++_layerGeneration;
    // Context retirement is the one boundary where all revisions can be
    // invalidated together. Queue commands also retain their own attachments.
    if(_layerTextures.count)[self waitLayerReaders:NULL];
    [_layerTextures removeAllObjects];egret_layers2d_reset(_layerCache);_layerDrawCalls=0;
}
- (void)releaseCodedTargets{_codedHud=nil;_codedWorld=nil;}
- (BOOL)prepareCodedTargets:(id<MTLTexture>)target world:(BOOL)world error:(NSError **)error{
    if(target.pixelFormat!=MTLPixelFormatBGRA8Unorm_sRGB){if(error)*error=failure(@"Invalid coded UI output target");return NO;}
    if(!_codedResolve){
        MTLRenderPipelineDescriptor *desc=[MTLRenderPipelineDescriptor new];
        desc.vertexFunction=[_shaders newFunctionWithName:@"filterVertex"];
        desc.fragmentFunction=[_shaders newFunctionWithName:@"codedUiResolve"];
        desc.colorAttachments[0].pixelFormat=MTLPixelFormatBGRA8Unorm_sRGB;
        if(!desc.vertexFunction||!desc.fragmentFunction)return NO;
        _codedResolve=[_device newRenderPipelineStateWithDescriptor:desc error:error];if(!_codedResolve)return NO;
    }
    if(_codedHud&&(_codedHud.width!=target.width||_codedHud.height!=target.height))[self releaseCodedTargets];
    if(!world)_codedWorld=nil;
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm
        width:target.width height:target.height mipmapped:NO];
    desc.storageMode=MTLStorageModePrivate;desc.usage=MTLTextureUsageRenderTarget|MTLTextureUsageShaderRead;
    if(!_codedHud)_codedHud=[_device newTextureWithDescriptor:desc];
    if(world&&!_codedWorld){desc.pixelFormat=MTLPixelFormatBGRA8Unorm_sRGB;_codedWorld=[_device newTextureWithDescriptor:desc];}
    if(!_codedHud||(world&&!_codedWorld)){[self releaseCodedTargets];if(error)*error=failure(@"Cannot allocate admitted coded UI planes");return NO;}
    return YES;
}
- (BOOL)resolveCoded:(id<MTLTexture>)target world:(BOOL)world command:(id<MTLCommandBuffer>)command error:(NSError **)error{
    if(!_codedHud||target==_codedHud||(world&&(!_codedWorld||target==_codedWorld)))return NO;
    MTLRenderPassDescriptor *pass=[MTLRenderPassDescriptor renderPassDescriptor];
    pass.colorAttachments[0].texture=target;pass.colorAttachments[0].loadAction=MTLLoadActionDontCare;
    pass.colorAttachments[0].storeAction=MTLStoreActionStore;
    id<MTLRenderCommandEncoder> encoder=[command renderCommandEncoderWithDescriptor:pass];
    if(!encoder){if(error)*error=failure(@"Cannot resolve coded UI");return NO;}
    uint32_t hasWorld=world?1u:0u;
    [encoder setRenderPipelineState:_codedResolve];[encoder setFragmentBytes:&hasWorld length:sizeof(hasWorld) atIndex:0];
    [encoder setFragmentTexture:_codedHud atIndex:0];[encoder setFragmentTexture:world?_codedWorld:_codedHud atIndex:1];
    [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];[encoder endEncoding];return YES;
}
- (void)releasePages {
    [self releaseCodedTargets];
    [self resetLayers];
    [_project2D releaseTargets];
    for(NSNumber *slot in _pageCharges.allKeys)[self releasePage:slot.unsignedIntegerValue];
    _residentBytes = 0;
    [self resetResidency];
}
- (void)dealloc {
    egret_layers2d_destroy(_layerCache);
    egret_world3d_destroy(_worldDecoder);
    egret_frame2d_destroy(_decoder);
}
- (BOOL)draw:(NSData *)packet target:(id<MTLTexture>)target drawable:(id<CAMetalDrawable>)drawable error:(NSError **)error {
    BOOL isWorld = packet.length >= 4 && !memcmp(packet.bytes,"E3D",3);
    BOOL hasLayers=(packet.length>=4&&!memcmp(packet.bytes,"LFR1",4))||hasLayeredWorldHud(packet);
    _encodedLayerPlacements=0;
    if (!isWorld) [self discardBatches];
    id<MTLCommandBuffer> command = [self encode:packet world:isWorld target:target error:error];
    if(command&&drawable&&hasLayers){
        NSUInteger generation=_layerGeneration;__weak MetalFrame *weakSelf=self;
        [command addCompletedHandler:^(id<MTLCommandBuffer> buffer){
            if(buffer.status!=MTLCommandBufferStatusError)return;
            dispatch_async(dispatch_get_main_queue(),^{MetalFrame *owner=weakSelf;
                if(owner&&owner->_layerGeneration==generation)[owner resetLayers];});
        }];
    }
    BOOL accepted = command && [self submit:command world:isWorld drawable:drawable error:error];
    if(accepted)_layerDrawCalls=_encodedLayerPlacements;
    if (isWorld) {
        if (_worldDecoder) egret_world3d_finish_resident(_worldDecoder,accepted ? 1 : 0);
        [_world finishSubmission:accepted];
        if (accepted) {
            uint32_t frameId;
            memcpy(&frameId,(const uint8_t *)packet.bytes + 4,sizeof(frameId));
            _confirmedFrameId = frameId;
        }
    } else if (accepted && (_world || _confirmedFrameId >= 0)) {
        [self resetResidency];
    }
    return accepted;
}
- (BOOL)discardPreparedWorld:(NSData *)packet target:(id<MTLTexture>)target error:(NSError **)error {
    id<MTLCommandBuffer> command = [self encode:packet world:YES target:target error:error];
    if (_worldDecoder) egret_world3d_finish_resident(_worldDecoder,0);
    [_world finishSubmission:NO];
    return command != nil;
}
- (id<MTLCommandBuffer>)encode:(NSData *)packet world:(BOOL)isWorld target:(id<MTLTexture>)target error:(NSError **)error {
    EgretDecoded2D scene = {0};
    EgretDecoded3D world = {0};
    // Rust's validated geometry ranges borrow the original input throughout copying to Metal.
    __attribute__((objc_precise_lifetime)) NSData *source = packet;
    const BOOL codedStandalone=!isWorld&&source.length>=4&&!memcmp(source.bytes,"CBR1",4);
    const BOOL codedWorld=isWorld&&hasCodedWorldHud(source);
    if(!codedStandalone&&!codedWorld)[self releaseCodedTargets];
    if(codedStandalone){
        EgretProjectFrame2D project={0};
        int status=egret_frame2d_decode_coded_project(_decoder,source.bytes,source.length,(uint32_t)target.width,(uint32_t)target.height,&project);
        if(status){if(error)*error=[NSError errorWithDomain:@"EgretFrame" code:status userInfo:nil];return nil;}
        [_project2D releaseTargets];
        if(![self prepareCodedTargets:target world:NO error:error])return nil;
        if(!_project2D)_project2D=[[MetalProject2D alloc] initWithDevice:_device library:_shaders error:error];
        id<MTLCommandBuffer> command=[_queue commandBuffer];
        if(!_project2D||!command||![_project2D encodeCoded:&project decoder:_decoder target:_codedHud command:command pages:_pages error:error]||
            ![self resolveCoded:target world:NO command:command error:error])return nil;
        return command;
    }
    // A retained frame is standalone and validated by the exact committed
    // layer revision table before any actual render command is encoded.
    if(!isWorld&&source.length>=4&&!memcmp(source.bytes,"LFR1",4)){
        EgretProjectFrame2D project={0};const EgretLayerPlacement2D *placements=NULL;size_t count=0;
        int status=egret_layers2d_decode_frame(_layerCache,_decoder,source.bytes,source.length,
            (uint32_t)target.width,(uint32_t)target.height,&project,&placements,&count);
        if(status){if(error)*error=[NSError errorWithDomain:@"EgretLayer" code:status userInfo:nil];return nil;}
        NSMutableArray<id<MTLTexture>> *textures=[NSMutableArray arrayWithCapacity:count];
        for(size_t i=0;i<count;i++){
            id<MTLTexture> layer=_layerTextures[@(placements[i].key.id)];
            if(!layer||layer==target){if(error)*error=failure(@"Missing or feedback retained layer target");return nil;}
            [textures addObject:layer];
        }
        if(!_project2D)_project2D=[[MetalProject2D alloc] initWithDevice:_device library:_shaders error:error];
        id<MTLCommandBuffer> command=[_queue commandBuffer];
        if(!_project2D||!command||![_project2D encode:&project decoder:_decoder target:target loadExistingColor:NO command:command
            pages:_pages layerTextures:textures layerPlacements:placements layerCount:count error:error])return nil;
        _encodedLayerPlacements=count;return command;
    }
    // Standalone advanced UI remains separate; EGR2 keeps the compact quad pipeline.
    if (!isWorld && source.length >= 4 && memcmp(source.bytes,"EGR2",4) != 0) {
        EgretProjectFrame2D project = {0};
        int status = egret_frame2d_decode_project(_decoder,source.bytes,source.length,
                                                  (uint32_t)target.width,(uint32_t)target.height,&project);
        if (status) {
            if (error) *error = [NSError errorWithDomain:@"EgretFrame" code:status userInfo:nil];
            return nil;
        }
        if (!_project2D) _project2D = [[MetalProject2D alloc] initWithDevice:_device library:_shaders error:error];
        id<MTLCommandBuffer> command = [_queue commandBuffer];
        if (!_project2D || ![_project2D encode:&project decoder:_decoder target:target loadExistingColor:NO command:command pages:_pages error:error]) return nil;
        return command;
    }
    const EgretProjectFrame2D *projectHUD = NULL;
    const EgretLayerPlacement2D *layeredHUD=NULL;size_t layeredCount=0;
    NSMutableArray<id<MTLTexture>> *layeredTextures=nil;
    int status;
    if (isWorld) {
        if (!_worldDecoder) _worldDecoder = egret_world3d_create();
        // Distinct decoder entry points preserve legacy material and HUD limits.
        BOOL mixed = source.length >= 4 && !memcmp(source.bytes,"E3DA",4);
        BOOL composable = source.length >= 4 && !memcmp(source.bytes,"E3DB",4);
        if(composable&&codedWorld)
            status=egret_world3d_decode_composable_coded_resident(_worldDecoder,_decoder,source.bytes,source.length,
                    (uint32_t)target.width,(uint32_t)target.height,&world);
        else if(composable&&hasLayeredWorldHud(source))
            status=egret_world3d_decode_composable_layered_resident(_worldDecoder,_decoder,_layerCache,source.bytes,source.length,
                                      (uint32_t)target.width,(uint32_t)target.height,&world);
        else if (composable)
            status = egret_world3d_decode_composable_resident(_worldDecoder,_decoder,source.bytes,source.length,
                                      (uint32_t)target.width,(uint32_t)target.height,&world);
        else if (mixed)
            status = egret_world3d_decode_mixed_resident(_worldDecoder,_decoder,source.bytes,source.length,
                                      (uint32_t)target.width,(uint32_t)target.height,&world);
        else
            status = egret_world3d_decode_resident(_worldDecoder,_decoder,source.bytes,source.length,
                                      (uint32_t)target.width,(uint32_t)target.height,&world);
        if(!status&&composable){
            projectHUD=egret_world3d_get_project_hud(_worldDecoder);
            layeredHUD=egret_world3d_get_layered_hud(_worldDecoder,&layeredCount);
            if(layeredCount){
                if(!projectHUD||!layeredHUD){if(error)*error=failure(@"Missing layered World3D HUD descriptor");return nil;}
                layeredTextures=[NSMutableArray arrayWithCapacity:layeredCount];
                for(size_t i=0;i<layeredCount;i++){
                    id<MTLTexture> layer=_layerTextures[@(layeredHUD[i].key.id)];
                    if(!layer||layer==target){if(error)*error=failure(@"Missing or feedback retained World3D HUD target");return nil;}
                    [layeredTextures addObject:layer];
                }
            }
        }
        scene = world.hud;
    } else {
        status = egret_frame2d_decode(_decoder,source.bytes,source.length,(uint32_t)target.width,
                                     (uint32_t)target.height,&scene);
    }
    if (status) {
        if (error) *error = [NSError errorWithDomain:@"EgretFrame" code:status userInfo:nil];
        return nil;
    }
    if(codedWorld){
        if(!projectHUD||layeredCount){if(error)*error=failure(@"Missing coded World3D HUD");return nil;}
        [_project2D releaseTargets];
        if(![self prepareCodedTargets:target world:YES error:error])return nil;
    }
    if (projectHUD) [_project2D trimPlanes:projectHUD->auxiliary_count target:target];
    else [_project2D releaseTargets];
    // A registered HUD page may lack the sRGB mipmapped World view, even at 1x1.
    // Check its declared usage before we allocate meshes or encode a command.
    for (size_t i = 0; i < world.draw_count; ++i) {
        const EgretMaterial3D *material = egret_world3d_get_material(_worldDecoder,i);
        const EgretSurfaceMaps3D *maps = egret_world3d_get_surface_maps(_worldDecoder,i);
        if (!material || !_worldPages[@(world.draws[i].page)] ||
            !_dataPages[@(material->normal_page)] || !_dataPages[@(material->metal_rough_page)] ||
            (maps && (!_worldPages[@(maps->emissive_page)] || !_dataPages[@(maps->occlusion_page)]))) {
            if (error) *error = [NSError errorWithDomain:@"EgretFrame" code:2
                                                userInfo:@{NSLocalizedDescriptionKey:@"Required World3D texture usage was not prepared"}];
            return nil;
        }
    }
    id<MTLBuffer> vertices = scene.vertex_count ? [_device newBufferWithBytes:scene.vertices
        length:scene.vertex_count*sizeof(EgretVertex2D) options:MTLResourceStorageModeShared] : nil;
    MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
    MTLRenderPassColorAttachmentDescriptor *color = pass.colorAttachments[0];
    color.texture = target;
    color.loadAction = isWorld ? MTLLoadActionLoad : MTLLoadActionClear;
    color.storeAction = MTLStoreActionStore;
    color.clearColor = MTLClearColorMake(linear(scene.clear_rgba[0]),linear(scene.clear_rgba[1]),linear(scene.clear_rgba[2]),1);
    id<MTLCommandBuffer> command = [_queue commandBuffer];
    if (isWorld) {
        if (!_world) _world = [[MetalWorld alloc] initWithDevice:_device error:error];
        MTLClearColor clear = MTLClearColorMake(linear(world.clear_rgba[0]),linear(world.clear_rgba[1]),
                                                linear(world.clear_rgba[2]),1);
        uint8_t format = ((const uint8_t *)source.bytes)[3];
        BOOL delta = format == '3' || format == '4' || format == '6';
        BOOL mixed = format == 'A';
        BOOL composable = format == 'B';
        BOOL stream = format == '7' || format == '9' || mixed || composable;
        // Rust has checked the streamed header. A reset may only draw definitions in this transaction.
        uint8_t flags = stream ? ((const uint8_t *)source.bytes)[160] : 0;
        if (stream) delta = !(flags & 1);
        // The source pages and derived cube share this native texture
        // residency budget. The independent World/HUD attachment budget is
        // still enforced by the decoder; neither one substitutes the other.
        if(!_world)return nil;
        if(![_world canPrepareEnvironment:egret_world3d_get_ibl(_worldDecoder) remainingBytes:TextureBudget-_residentBytes-self.residentLayerBytes]){
            if(error)*error=failure(@"Metal environment cube exceeds texture residency budget");return nil;
        }
        if (![_world encode:&world delta:delta streamed:stream retainHidden:((flags & 2) != 0) mixed:mixed composable:composable decoder:_worldDecoder
            target:(codedWorld?_codedWorld:target) command:command pages:_worldPages dataPages:_dataPages clear:clear error:error]) return nil;
        if (projectHUD) {
            // The world and every HUD effect share this submission. Begin with
            // load, not clear, so advanced HUDs preserve previously drawn pixels.
            if (!_project2D) _project2D = [[MetalProject2D alloc] initWithDevice:_device library:_shaders error:error];
            if(codedWorld){
                if(!_project2D||![_project2D encodeCoded:projectHUD decoder:_decoder target:_codedHud command:command pages:_pages error:error]||
                    ![self resolveCoded:target world:YES command:command error:error])return nil;
                return command;
            }
            if (!_project2D || ![_project2D encode:projectHUD decoder:_decoder target:target loadExistingColor:YES command:command pages:_pages
                layerTextures:layeredTextures layerPlacements:layeredHUD layerCount:layeredCount error:error]) return nil;
            _encodedLayerPlacements=layeredCount;
            return command;
        }
    }
    id<MTLRenderCommandEncoder> encoder = [command renderCommandEncoderWithDescriptor:pass];
    if (!encoder || (scene.vertex_count && !vertices)) {
        if (error) *error = failure(@"Metal frame allocation failed");
        [encoder endEncoding];
        return nil;
    }
    [encoder setRenderPipelineState:_pipeline];
    [encoder setViewport:(MTLViewport){0,0,target.width,target.height,0,1}];
    [encoder setVertexBuffer:vertices offset:0 atIndex:0];
    [encoder setVertexBytes:scene.logical_size length:sizeof(scene.logical_size) atIndex:1];
    for (size_t i=0; i<scene.draw_count; ++i) {
        const EgretDraw2D *draw = &scene.draws[i];
        if (!draw->scissor[2] || !draw->scissor[3]) continue;
        [encoder setScissorRect:(MTLScissorRect){draw->scissor[0],draw->scissor[1],draw->scissor[2],draw->scissor[3]}];
        id<MTLTexture> page=_pages[@(draw->page)];
        if(!page){[encoder endEncoding];if(error)*error=failure(@"Missing resident quad page");return nil;}
        struct { vector_float4 region; float opacity,padding; vector_float2 pageSize; } params = {
            {draw->region[0], draw->region[1], draw->region[2], draw->region[3]}, draw->opacity,0,
            {(float)page.width,(float)page.height}};
        _Static_assert(sizeof(params)==32,"Metal quad sample parameter layout");
        [encoder setFragmentTexture:page atIndex:0];
        [encoder setFragmentBytes:&params length:sizeof(params) atIndex:0];
        [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:draw->first vertexCount:draw->count];
    }
    [encoder endEncoding];
    return command;
}
- (BOOL)submit:(id<MTLCommandBuffer>)command world:(BOOL)isWorld drawable:(id<CAMetalDrawable>)drawable
         error:(NSError **)error {
    if (drawable) {
        [command presentDrawable:drawable];
        if (isWorld) {
            NSUInteger generation = _residentGeneration;
            __weak MetalFrame *weakSelf = self;
            // Submitted immutable buffers can feed the next frame on this queue. An asynchronous
            // GPU error retires that lineage on the renderer's main thread without blocking a draw.
            [command addCompletedHandler:^(id<MTLCommandBuffer> buffer) {
                if (buffer.status != MTLCommandBufferStatusError) return;
                dispatch_async(dispatch_get_main_queue(),^{
                    MetalFrame *owner = weakSelf;
                    if (owner && owner->_residentGeneration == generation) [owner resetResidency];
                });
            }];
        }
    }
    [self commitCommand:command];
    if (!drawable) {
        // Diagnostic offscreen frames alone wait for completion before pixel inspection.
        [command waitUntilCompleted];
        if (command.status != MTLCommandBufferStatusCompleted) {
            if (error) *error = command.error ?: failure(@"Offscreen GPU frame failed");
            return NO;
        }
    }
    return YES;
}
- (NSData *)readbackRetainedLayer:(NSUInteger)identifier {
    id<MTLTexture> texture=_layerTextures[@(identifier)];
    return texture?[self readback:texture]:nil;
}
- (NSData *)readbackProjectPage:(NSUInteger)slot {
    id<MTLTexture> texture=_pages[@(slot)];
    return texture?[self readback:texture]:nil;
}
- (NSDictionary<NSString *,NSData *> *)finishDiagnosticTarget:(id<MTLTexture>)target command:(id<MTLCommandBuffer>)command {
    NSUInteger width=target.width,height=target.height;
    // An independent compute read into linear shared storage distinguishes the
    // renderer from the tiny private-target blit/readback implementation.
    id<MTLFunction> function=[_shaders newFunctionWithName:@"quadUvReadProbe"];
    if(!function)return nil;
    id<MTLComputePipelineState> readState=[_device newComputePipelineStateWithFunction:function error:nil];
    id<MTLBuffer> values=[_device newBufferWithLength:width*height*sizeof(vector_float4) options:MTLResourceStorageModeShared];
    id<MTLComputeCommandEncoder> compute=[command computeCommandEncoder];
    if(!readState||!values||!compute){[compute endEncoding];return nil;}
    vector_uint2 dims={(uint32_t)width,(uint32_t)height};
    [compute setComputePipelineState:readState];[compute setTexture:target atIndex:0];
    [compute setBuffer:values offset:0 atIndex:0];[compute setBytes:&dims length:sizeof(dims) atIndex:1];
    [compute dispatchThreadgroups:MTLSizeMake((width+3)/4,(height+3)/4,1) threadsPerThreadgroup:MTLSizeMake(4,4,1)];
    [compute endEncoding];[self commitCommand:command];[command waitUntilCompleted];
    if(command.status!=MTLCommandBufferStatusCompleted)return nil;
    NSData *blit=[self readback:target];
    NSData *raw=[NSData dataWithBytes:values.contents length:width*height*sizeof(vector_float4)];
    return blit?@{@"blit":blit,@"compute":raw}:nil;
}
- (NSDictionary<NSString *,NSData *> *)readbackQuadUV:(NSData *)packet width:(NSUInteger)width height:(NSUInteger)height {
    if(!width||width>64||!height||height>64)return nil;
    EgretDecoded2D scene={0};
    if(egret_frame2d_decode(_decoder,packet.bytes,packet.length,(uint32_t)width,(uint32_t)height,&scene))return nil;
    id<MTLBuffer> vertices=[_device newBufferWithBytes:scene.vertices length:scene.vertex_count*sizeof(EgretVertex2D) options:MTLResourceStorageModeShared];
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm width:width height:height mipmapped:NO];
    desc.usage=MTLTextureUsageRenderTarget|MTLTextureUsageShaderRead;desc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> target=[_device newTextureWithDescriptor:desc];
    MTLRenderPipelineDescriptor *pipeline=[MTLRenderPipelineDescriptor new];
    pipeline.vertexFunction=[_shaders newFunctionWithName:@"quadVertex"];
    pipeline.fragmentFunction=[_shaders newFunctionWithName:@"quadUvProbeFragment"];
    pipeline.vertexDescriptor=EgretMetalQuadVertexDescriptor();
    pipeline.colorAttachments[0].pixelFormat=MTLPixelFormatBGRA8Unorm;
    id<MTLRenderPipelineState> state=[_device newRenderPipelineStateWithDescriptor:pipeline error:nil];
    if(!vertices||!target||!state)return nil;
    MTLRenderPassDescriptor *pass=[MTLRenderPassDescriptor renderPassDescriptor];
    pass.colorAttachments[0].texture=target;pass.colorAttachments[0].loadAction=MTLLoadActionClear;
    pass.colorAttachments[0].storeAction=MTLStoreActionStore;
    id<MTLCommandBuffer> command=[_queue commandBuffer];
    id<MTLRenderCommandEncoder> encoder=[command renderCommandEncoderWithDescriptor:pass];
    if(!encoder)return nil;
    [encoder setViewport:(MTLViewport){0,0,width,height,0,1}];
    [encoder setRenderPipelineState:state];[encoder setVertexBuffer:vertices offset:0 atIndex:0];
    [encoder setVertexBytes:scene.logical_size length:sizeof(scene.logical_size) atIndex:1];
    for(size_t i=0;i<scene.draw_count;i++){
        const EgretDraw2D *draw=&scene.draws[i];if(!draw->scissor[2]||!draw->scissor[3])continue;
        [encoder setScissorRect:(MTLScissorRect){draw->scissor[0],draw->scissor[1],draw->scissor[2],draw->scissor[3]}];
        [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:draw->first vertexCount:draw->count];
    }
    [encoder endEncoding];
    // The same immutable VBO is also copied as raw words into shared storage.
    // Neither Metal vertex attributes nor varying interpolation participate.
    if(scene.vertex_count>UINT32_MAX/5)return nil;
    uint32_t wordCount=(uint32_t)scene.vertex_count*5;
    if(!wordCount||vertices.length!=wordCount*sizeof(uint32_t))return nil;
    NSData *cpuVertices=[NSData dataWithBytes:scene.vertices length:vertices.length];
    id<MTLFunction> rawFunction=[_shaders newFunctionWithName:@"quadRawVertexReadProbe"];

    id<MTLComputePipelineState> rawState=rawFunction?[_device newComputePipelineStateWithFunction:rawFunction error:nil]:nil;
    id<MTLBuffer> rawVertices=[_device newBufferWithLength:vertices.length options:MTLResourceStorageModeShared];
    id<MTLComputeCommandEncoder> rawCompute=[command computeCommandEncoder];
    BOOL rawPrepared=rawState&&rawVertices&&rawCompute;
    if(rawPrepared){
        [rawCompute setComputePipelineState:rawState];[rawCompute setBuffer:vertices offset:0 atIndex:0];
        [rawCompute setBuffer:rawVertices offset:0 atIndex:1];[rawCompute setBytes:&wordCount length:sizeof(wordCount) atIndex:2];
        [rawCompute dispatchThreadgroups:MTLSizeMake((wordCount+15)/16,1,1) threadsPerThreadgroup:MTLSizeMake(16,1,1)];
    }
    [rawCompute endEncoding];
    NSDictionary *result=[self finishDiagnosticTarget:target command:command];
    if(!result)return nil;
    NSMutableDictionary<NSString *,NSData *> *combined=[result mutableCopy];
    combined[@"cpuVertices"]=cpuVertices;
    if(rawPrepared)combined[@"gpuVertices"]=[NSData dataWithBytes:rawVertices.contents length:rawVertices.length];
    return combined;
}
- (NSDictionary<NSString *,NSDictionary<NSString *,NSData *> *> *)readbackPositionControls:(NSUInteger)slot width:(NSUInteger)width height:(NSUInteger)height {
    if(!width||width>64||!height||height>64)return nil;
    id<MTLTexture> source=_pages[@(slot)];if(!source)return nil;
    id<MTLFunction> vertex=[_shaders newFunctionWithName:@"filterVertex"];if(!vertex)return nil;
    MTLTextureDescriptor *patternDesc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatRGBA8Unorm width:2 height:2 mipmapped:NO];
    patternDesc.usage=MTLTextureUsageShaderRead|MTLTextureUsageShaderWrite;patternDesc.storageMode=MTLStorageModePrivate;
    id<MTLTexture> generated=[_device newTextureWithDescriptor:patternDesc];
    id<MTLFunction> pattern=[_shaders newFunctionWithName:@"pixelPatternProbe"];
    id<MTLComputePipelineState> patternState=generated&&pattern?[_device newComputePipelineStateWithFunction:pattern error:nil]:nil;
    if(patternState){
        id<MTLCommandBuffer> generate=[_queue commandBuffer];
        id<MTLComputeCommandEncoder> write=[generate computeCommandEncoder];
        if(write){
            [write setComputePipelineState:patternState];[write setTexture:generated atIndex:0];
            [write dispatchThreadgroups:MTLSizeMake(1,1,1) threadsPerThreadgroup:MTLSizeMake(2,2,1)];
            [write endEncoding];[self commitCommand:generate];[generate waitUntilCompleted];
            if(generate.status!=MTLCommandBufferStatusCompleted)generated=nil;
        }else generated=nil;
    }else generated=nil;
    NSDictionary<NSString *,NSString *> *names=@{@"ramp":@"pixelRampProbe",@"read":@"pixelReadProbe",@"nearest":@"pixelNearestProbe",
        @"generatedRead":@"pixelReadProbe",@"generatedNearest":@"pixelNearestProbe"};
    NSMutableDictionary<NSString *,NSDictionary<NSString *,NSData *> *> *results=[NSMutableDictionary dictionary];
    for(NSString *lane in @[@"ramp",@"read",@"nearest",@"generatedRead",@"generatedNearest"]){
        id<MTLTexture> page=[lane hasPrefix:@"generated"]?generated:source;if(!page)continue;
        MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm width:width height:height mipmapped:NO];
        desc.usage=MTLTextureUsageRenderTarget|MTLTextureUsageShaderRead;desc.storageMode=MTLStorageModePrivate;
        id<MTLTexture> target=[_device newTextureWithDescriptor:desc];
        MTLRenderPipelineDescriptor *pipeline=[MTLRenderPipelineDescriptor new];pipeline.vertexFunction=vertex;
        pipeline.fragmentFunction=[_shaders newFunctionWithName:names[lane]];pipeline.colorAttachments[0].pixelFormat=MTLPixelFormatBGRA8Unorm;
        if(!target||!pipeline.fragmentFunction)continue;
        id<MTLRenderPipelineState> state=[_device newRenderPipelineStateWithDescriptor:pipeline error:nil];if(!state)continue;
        MTLRenderPassDescriptor *pass=[MTLRenderPassDescriptor renderPassDescriptor];
        pass.colorAttachments[0].texture=target;pass.colorAttachments[0].loadAction=MTLLoadActionClear;
        pass.colorAttachments[0].storeAction=MTLStoreActionStore;
        id<MTLCommandBuffer> command=[_queue commandBuffer];
        id<MTLRenderCommandEncoder> encoder=[command renderCommandEncoderWithDescriptor:pass];if(!encoder)continue;
        [encoder setViewport:(MTLViewport){0,0,width,height,0,1}];[encoder setRenderPipelineState:state];
        vector_float4 sizes={(float)width,(float)height,(float)page.width,(float)page.height};
        [encoder setFragmentBytes:&sizes length:sizeof(sizes) atIndex:0];
        if(![lane isEqualToString:@"ramp"])[encoder setFragmentTexture:page atIndex:0];
        [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];[encoder endEncoding];
        NSDictionary *result=[self finishDiagnosticTarget:target command:command];if(!result)continue;
        results[lane]=result;
    }
    return results;
}
- (NSData *)readback:(id<MTLTexture>)target {
    NSUInteger row = ((target.width * 4 + 255) / 256) * 256;
    id<MTLBuffer> copy = [_device newBufferWithLength:row*target.height options:MTLResourceStorageModeShared];
    id<MTLCommandBuffer> command = [_queue commandBuffer];
    id<MTLBlitCommandEncoder> blit = [command blitCommandEncoder];
    if (!copy || !blit) return nil;
    [blit copyFromTexture:target sourceSlice:0 sourceLevel:0 sourceOrigin:MTLOriginMake(0,0,0)
        sourceSize:MTLSizeMake(target.width,target.height,1) toBuffer:copy destinationOffset:0
        destinationBytesPerRow:row destinationBytesPerImage:row*target.height];
    [blit endEncoding];
    [self commitCommand:command];
    [command waitUntilCompleted];
    if (command.status != MTLCommandBufferStatusCompleted) return nil;
    NSMutableData *pixels = [NSMutableData dataWithLength:target.width*target.height*4];
    for (NSUInteger y=0; y<target.height; y++)
        memcpy((uint8_t *)pixels.mutableBytes+y*target.width*4,(uint8_t *)copy.contents+y*row,target.width*4);
    return pixels;
}
@end
