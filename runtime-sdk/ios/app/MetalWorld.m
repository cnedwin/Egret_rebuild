// SPDX-License-Identifier: Apache-2.0
#import "MetalWorld.h"
#import "FrameBuffers.h"
#import <simd/simd.h>
#include <string.h>
#include <time.h>
#import <CommonCrypto/CommonDigest.h>

static NSError *worldError(NSString *reason) {
    return [NSError errorWithDomain:@"EgretMetalWorld" code:1 userInfo:@{NSLocalizedDescriptionKey:reason}];
}

// Variant slots are fixed for each exact library. Slots 0...5 are the three
// blend modes in direct and linear color, slot 6 is depth-only. Quad uses
// its own slots 0/1. No material ID, uniform or render target is a cache key.
typedef NS_ENUM(NSUInteger, WorldSlot) {
    WorldShadow=6, WorldSky, WorldSkyHDR, WorldAO, WorldDown, WorldUp,
    WorldCompose, WorldComposeLDR, WorldFXAA, WorldSlotCount
};
typedef NS_ENUM(NSUInteger, ProgramKind) {
    QuadProgram, WorldProgram, WaterProgram, ThinProgram, HookProgram, PostProgram
};

@interface EgretMetalProgram () {
@public
    id<MTLRenderPipelineState> states[WorldSlotCount];
}
@property(nonatomic,strong) id<MTLLibrary> library;
@property(nonatomic,copy) NSString *name;
@property(nonatomic) ProgramKind kind;
@end
@implementation EgretMetalProgram
@end

NSString *EgretGeneratedMetalName(NSString *source) {
    NSData *bytes=[source dataUsingEncoding:NSUTF8StringEncoding];
    if(!bytes.length||bytes.length>UINT32_MAX)return nil;
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(bytes.bytes,(CC_LONG)bytes.length,digest);
    static const char digits[]="0123456789abcdef";
    char hex[sizeof(digest)*2+1]={0};
    for(NSUInteger i=0;i<sizeof(digest);i++){
        hex[2*i]=digits[digest[i]>>4];hex[2*i+1]=digits[digest[i]&15];
    }
    return [NSString stringWithFormat:@"Egret-%s",hex];
}

// The decoder owns catalog identity and variant admission. Only immutable
// compiler products cross a foreground restart. New source bindings stay
// private to a candidate until finishSubmission: accepts the entire frame.
@implementation EgretMetalCache {
    EgretMetalProgram *_fixed[HookProgram],*_post;
    NSDictionary<NSString *,EgretMetalProgram *> *_hooks;
    NSUInteger _sourceCompiles,_libraryLoads,_libraryHits,_pipelineBuilds,_pipelineHits,_hookPipelineBuilds,_purges;
    uint64_t _libraryNs,_pipelineNs;
}
- (instancetype)initWithDevice:(id<MTLDevice>)device {
    if(!(self=[super init])||!device)return nil;
    _device=device;
    return self;
}
- (void)purge {
    for(NSUInteger i=0;i<HookProgram;i++)_fixed[i]=nil;
    _post=nil;_hooks=nil;_purges++;
}
- (NSDictionary *)statistics {
    NSMutableArray<EgretMetalProgram *> *all=[NSMutableArray arrayWithArray:_hooks.allValues?:@[]];
    for(NSUInteger i=0;i<HookProgram;i++)if(_fixed[i])[all addObject:_fixed[i]];
    if(_post)[all addObject:_post];
    NSUInteger count=0;
    for(EgretMetalProgram *program in all)
        for(NSUInteger i=0;i<WorldSlotCount;i++)if(program->states[i])count++;
    return @{@"sourceCompiles":@(_sourceCompiles),@"libraryLoads":@(_libraryLoads),@"libraryHits":@(_libraryHits),
        @"pipelineBuilds":@(_pipelineBuilds),@"pipelineHits":@(_pipelineHits),@"hookPipelineBuilds":@(_hookPipelineBuilds),
        @"libraryMs":@(_libraryNs/1e6),@"pipelineMs":@(_pipelineNs/1e6),@"purges":@(_purges),
        @"cachedLibraries":@(all.count),@"cachedPipelines":@(count)};
}
- (void)acceptHooks:(NSDictionary<NSNumber *,EgretMetalProgram *> *)hooks post:(EgretMetalProgram *)post {
    if(hooks){
        NSMutableDictionary *bySource=[NSMutableDictionary dictionaryWithCapacity:hooks.count];
        for(EgretMetalProgram *program in hooks.objectEnumerator)bySource[program.name]=program;
        _hooks=[bySource copy];
    }
    if(post)_post=post;
}
- (EgretMetalProgram *)program:(ProgramKind)kind source:(NSString *)source error:(NSError **)error {
    NSString *name=kind==QuadProgram?@"Quad":kind==WorldProgram?@"World":EgretGeneratedMetalName(source);
    if(!name){if(error)*error=worldError(@"Missing generated Metal shader source");return nil;}
    EgretMetalProgram *prior=kind<HookProgram?_fixed[kind]:kind==HookProgram?_hooks[name]:_post;
    if([prior.name isEqualToString:name]){_libraryHits++;return prior;}
    NSURL *url=[NSBundle.mainBundle URLForResource:name withExtension:@"metallib"];
    if(!url&&!source){
        NSURL *text=[NSBundle.mainBundle URLForResource:name withExtension:@"metal.txt"];
        if(!text){if(error)*error=worldError([NSString stringWithFormat:@"Missing bundled %@ shader",name]);return nil;}
        source=[NSString stringWithContentsOfURL:text encoding:NSUTF8StringEncoding error:error];
        if(!source)return nil;
    }
    // A present but invalid or incompatible offline library is a packaging
    // error. Only an absent artifact permits the original source path.
    uint64_t start=clock_gettime_nsec_np(CLOCK_UPTIME_RAW);
    id<MTLLibrary> library=url?[_device newLibraryWithURL:url error:error]:
        [_device newLibraryWithSource:source options:nil error:error];
    _libraryNs+=clock_gettime_nsec_np(CLOCK_UPTIME_RAW)-start;
    if(url)_libraryLoads++;else _sourceCompiles++;
    if(!library)return nil;
    NSArray *required=kind==QuadProgram?@[@"quadVertex",@"quadFragment"]:
        kind==PostProgram?@[@"worldPostVertex",@"worldPostCompose"]:@[@"worldVertex",@"worldFragment",@"worldShadowFragment"];
    NSArray *names=library.functionNames;
    for(NSString *function in required)if(![names containsObject:function]){
        if(error)*error=worldError([NSString stringWithFormat:@"Missing %@ in %@ Metal library",function,name]);
        return nil;
    }
    EgretMetalProgram *program=[EgretMetalProgram new];
    program.library=library;program.name=name;program.kind=kind;
    if(kind<HookProgram)_fixed[kind]=program;
    return program;
}
- (EgretMetalProgram *)quadProgram:(NSError **)error {
    return [self program:QuadProgram source:nil error:error];
}
- (id<MTLRenderPipelineState>)pipelineFor:(EgretMetalProgram *)program slot:(NSUInteger)slot
    descriptor:(MTLRenderPipelineDescriptor *(^)(id<MTLLibrary>))make error:(NSError **)error {
    if(!program||slot>=WorldSlotCount||program.library.device!=_device){
        if(error)*error=worldError(@"Invalid Metal program or pipeline slot");
        return nil;
    }
    if(program->states[slot]){_pipelineHits++;return program->states[slot];}
    MTLRenderPipelineDescriptor *desc=make(program.library);
    if(!desc.vertexFunction||!desc.fragmentFunction){
        if(error)*error=worldError([NSString stringWithFormat:@"Missing pipeline entry in %@",program.name]);
        return nil;
    }
    uint64_t start=clock_gettime_nsec_np(CLOCK_UPTIME_RAW);
    id<MTLRenderPipelineState> state=[_device newRenderPipelineStateWithDescriptor:desc error:error];
    _pipelineNs+=clock_gettime_nsec_np(CLOCK_UPTIME_RAW)-start;
    if(!state)return nil;
    _pipelineBuilds++;
    if(program.kind==HookProgram)_hookPipelineBuilds++;
    program->states[slot]=state;
    return state;
}
@end

typedef struct {
    matrix_float4x4 viewProjection, model;
    vector_float4 eye, toSun, sun, sky, ground, ambient, albedoRoughness;
    float metallic;
    uint32_t stride, skinned, tint;
    vector_float4 emissive;
    vector_float2 normalScale;
    uint32_t metalMap, normalMap, instanced, instanceColors;
    float blendOpacity; // Negative means opaque, matching GLES3.
    float alphaCutoff;
    uint32_t materialModes, fogEnabled, shadowReceiver;
    float occlusionStrength;
    uint32_t emissiveMap, occlusionMap, sceneLinear;
    uint32_t mirrorPass;
    vector_float2 reflectionFactors;
    // xyz: combined intensity, maximum mip, exclude IBL specular.
    vector_float4 environment;
    vector_float4 uvRow0,uvRow1;
    vector_float4 billboardRight,billboardUp,billboardBack,billboardState;
    vector_float4 mirrorTone;
} WorldParams;
_Static_assert(sizeof(WorldParams)==480,"Metal world uniform layout");

// Sparse surface descriptors are borrowed only for this decode. Set every
// draw's state explicitly so ordinary draws cannot inherit a transformed UV
// or the previous sprite's rotation. Shadow rendering uses UVT1, but BIL1
// never casts a camera-facing shadow (the decoder requires that policy).
static BOOL worldSurfaceState(WorldParams *params,const EgretWorld3D *decoder,size_t draw,const float *axes){
    const float *uv=egret_world3d_get_uv_transform(decoder,draw);
    params->uvRow0=uv?(vector_float4){uv[0],uv[1],uv[2],1}:(vector_float4){0,0,0,0};
    params->uvRow1=uv?(vector_float4){uv[3],uv[4],uv[5],0}:(vector_float4){0,0,0,0};
    params->billboardState=(vector_float4){0,0,0,0};
    params->billboardRight=params->billboardUp=params->billboardBack=(vector_float4){0,0,0,0};
    const EgretBillboard3D *billboard=egret_world3d_get_billboard(decoder,draw);
    if(!billboard)return YES;
    if(!axes)return NO;
    params->billboardState=(vector_float4){1,billboard->rotation,(billboard->flags&1)?1:0,0};
    params->billboardRight=(vector_float4){axes[0],axes[1],axes[2],0};
    params->billboardUp=(vector_float4){axes[3],axes[4],axes[5],0};
    params->billboardBack=(vector_float4){axes[6],axes[7],axes[8],0};
    return YES;
}

// Keep the light block independent of draw/instance data. SIMD float4s mirror
// the MSL layout and avoid sharing Rust's packed arrays with Metal directly.
typedef struct {
    vector_float4 fogColorDensity, fillDirection, fillColor;
    vector_float4 pointAt[8], pointColor[8];
    uint32_t pointCount;
    vector_uint4 tiledGrid;
    vector_float4 linearFog; // near, far, admitted mode, reserved.
} WorldLighting;
_Static_assert(sizeof(WorldLighting)==352,"Metal world lighting uniform layout");
typedef struct { matrix_float4x4 inverseViewProjection; vector_float4 output; } WorldSkyParams;
_Static_assert(sizeof(WorldSkyParams)==80,"Metal sky uniform layout");
typedef struct {
    matrix_float4x4 matrices[4];
    vector_float4 factors[4], rects[4];
    vector_float4 splits, viewDepthPlane, selection;
    vector_uint4 info; // kind 0 legacy / 1 cascade / 2 point, tile count, current view's direct point index.
} WorldShadowParams;
_Static_assert(sizeof(WorldShadowParams)==448,"Metal shadow uniform block layout");
typedef struct { vector_float4 bloom; uint32_t extract; } PostDownParams;
typedef struct { matrix_float4x4 inverseProjection; vector_float4 ao; vector_float2 texel; } PostAoParams;
typedef struct {matrix_float4x4 view,inverseProjection;vector_float4 refraction,attenuation,uniforms[4];} WorldWaterParams;
_Static_assert(sizeof(WorldWaterParams)==224&&sizeof(EgretWaterDraw3D)==96,"Metal water uniform layout");
typedef struct {matrix_float4x4 inverseProjection;vector_float4 uniforms[4];} PostHookParams;
_Static_assert(sizeof(PostHookParams)==128,"Metal custom depth post uniform layout");
typedef struct { vector_float4 grading; vector_float2 finish; uint32_t levels,encodeDisplay; vector_float2 texel; uint32_t aoEnabled,padding; } PostParams;

static vector_float4 direction(const float value[3]) {
    return (vector_float4){value[0], value[1], value[2], 0};
}

@interface EgretMetalMesh : NSObject
@property(nonatomic,strong) id<MTLBuffer> vertices;
@property(nonatomic,strong) id<MTLBuffer> indices;
@property(nonatomic) uint32_t stride;
@end
@implementation EgretMetalMesh
@end

@interface EgretMetalInstances : NSObject
@property(nonatomic,strong) id<MTLBuffer> matrices;
@property(nonatomic,strong) id<MTLBuffer> colors;
@property(nonatomic) NSUInteger count;
@end
@implementation EgretMetalInstances
@end

@implementation MetalWorld {
    EgretFrameBuffers *_buffers;
    id<MTLDevice> _device;
    EgretMetalCache *_metalCache;
    EgretMetalProgram *_worldProgram;
    NSString *_worldShaderSource,*_metalPostSource,*_pendingMetalPostSource;
    NSDictionary<NSNumber *,EgretMetalProgram *> *_metalHookPrograms,*_pendingMetalHookPrograms;
    EgretMetalProgram *_metalPostProgram,*_pendingMetalPostProgram;
    NSDictionary<NSNumber *,id<MTLSamplerState>> *_samplers;
    id<MTLRenderPipelineState> _pipeline, _blendPipeline, _additivePipeline, _shadowPipeline;
    id<MTLRenderPipelineState> _hdrPipeline, _hdrBlendPipeline, _hdrAdditivePipeline, _postDownPipeline, _postUpPipeline, _postComposePipeline;
    id<MTLRenderPipelineState> _postComposeLdrPipeline, _postFxaaPipeline;
    id<MTLRenderPipelineState> _skyPipeline, _skyHdrPipeline, _waterPipeline,_thinHdrPipeline,_thinDirectPipeline;
    EgretMetalProgram *_thinProgram;
    id<MTLTexture> _waterColor,_waterDepth,_mirrorSceneCopy;
    id<MTLDepthStencilState> _skyDepthState;
    id<MTLDepthStencilState> _depthState, _blendDepthState;
    id<MTLBuffer> _rigidPalette, _whiteInstanceColor;
    id<MTLBuffer> _tiledMain,_tiledMirror;
    uint64_t _tiledMainRevision,_tiledMirrorRevision;
    id<MTLTexture> _depth, _shadowDepth, _emptyShadow, _reflectionColor, _reflectionDepth, _postScene, _postLdr, _postAo;
    uint32_t _reflectionId, _reflectionVersion, _reflectionContentFrame, _pendingReflectionContentFrame;
    BOOL _reflectionValid, _pendingReflection;
    id<MTLTexture> _environmentCube, _pendingEnvironmentCube, _emptyEnvironment;
    id<MTLSamplerState> _environmentSampler, _pendingEnvironmentSampler, _emptyEnvironmentSampler;
    EgretIbl3D _environmentDescriptor, _pendingEnvironmentDescriptor;
    NSUInteger _environmentCubeAllocations;
    BOOL _pendingEnvironmentRemoval;
    NSArray<id<MTLTexture>> *_postPyramid;
    id<MTLRenderPipelineState> _postAoPipeline;
    NSUInteger _postTargetAllocations;
    NSUInteger _shadowAtlasAllocations,_shadowTileCount,_shadowDrawCalls;
    NSUInteger _pendingShadowTileCount,_pendingShadowDrawCalls;
    NSUInteger _skyDrawCalls,_pendingSkyDrawCalls;
    NSDictionary<NSNumber *, EgretMetalMesh *> *_meshes;
    NSDictionary<NSNumber *, EgretMetalMesh *> *_pendingMeshes;
    NSUInteger _pendingWireBytes, _pendingUploadBytes;
    NSDictionary<NSNumber *, EgretMetalInstances *> *_instances, *_pendingInstances;
    NSUInteger _pendingInstanceUploadBytes, _pendingInstanceCopyBytes, _pendingInstancedDrawCalls;
    NSMutableDictionary<NSNumber *, EgretMetalMesh *> *_stagedMeshes;
    NSUInteger _stagedWireBytes, _stagedUploadBytes;
#if EGRET_DUEL_DIAGNOSTICS
    NSArray<NSNumber *> *_lastDefinitions;
#endif
}

- (instancetype)initWithDevice:(id<MTLDevice>)device error:(NSError **)error {
    return [self initWithCache:[[EgretMetalCache alloc] initWithDevice:device] buffers:[EgretFrameBuffers new] error:error];
}
- (instancetype)initWithCache:(EgretMetalCache *)cache buffers:(EgretFrameBuffers *)buffers error:(NSError **)error {
    if (!(self = [super init])) return nil;
    _metalCache=cache;
    _buffers=buffers;
    id<MTLDevice> device=cache.device;
    _device = device;
    matrix_float4x4 identity = matrix_identity_float4x4;
    _rigidPalette = [device newBufferWithBytes:&identity length:sizeof(identity) options:MTLResourceStorageModeShared];
    vector_float4 white = {1,1,1,1};
    _whiteInstanceColor = [device newBufferWithBytes:&white length:sizeof(white) options:MTLResourceStorageModeShared];
    if (!_rigidPalette || !_whiteInstanceColor) { if (error) *error = worldError(@"Cannot allocate rigid instance bindings"); return nil; }
    // Metal's shared World function has a cube binding even when indirect
    // environment lighting is absent. Bind a renderer-owned black cube.
    MTLTextureDescriptor *empty=[MTLTextureDescriptor textureCubeDescriptorWithPixelFormat:MTLPixelFormatRGBA8Unorm
        size:1 mipmapped:NO];
    empty.storageMode=MTLStorageModeShared;empty.usage=MTLTextureUsageShaderRead;
    _emptyEnvironment=[device newTextureWithDescriptor:empty];
    MTLSamplerDescriptor *sampler=[MTLSamplerDescriptor new];
    sampler.sAddressMode=sampler.tAddressMode=sampler.rAddressMode=MTLSamplerAddressModeClampToEdge;
    sampler.minFilter=sampler.magFilter=MTLSamplerMinMagFilterNearest;
    sampler.mipFilter=MTLSamplerMipFilterNotMipmapped;
    _emptyEnvironmentSampler=[device newSamplerStateWithDescriptor:sampler];
    if(!_emptyEnvironment||!_emptyEnvironmentSampler){if(error)*error=worldError(@"Cannot bind empty environment cube");return nil;}
    const uint8_t black[4]={0,0,0,255};
    for(NSUInteger face=0;face<6;face++)
        [_emptyEnvironment replaceRegion:MTLRegionMake2D(0,0,1,1) mipmapLevel:0 slice:face
            withBytes:black bytesPerRow:4 bytesPerImage:4];
    _worldProgram=[cache program:WorldProgram source:nil error:error];
    if(!_worldProgram)return nil;
    _pipeline=[self colorPipeline:_worldProgram slot:0 error:error];
    if (!_pipeline) return nil;
    MTLDepthStencilDescriptor *depth = [MTLDepthStencilDescriptor new];
    depth.depthCompareFunction = MTLCompareFunctionLessEqual;
    depth.depthWriteEnabled = YES;
    _depthState = [device newDepthStencilStateWithDescriptor:depth];
    if (!_depthState) {
        if (error) *error = worldError(@"Cannot allocate World3D depth state");
        return nil;
    }
    return self;
}

// Only generated families need the exact template at runtime. A base-only
// game can run entirely from bundled libraries.
- (BOOL)requireWorldTemplate:(NSError **)error {
    if(_worldShaderSource)return YES;
    NSURL *url=[NSBundle.mainBundle URLForResource:@"World" withExtension:@"metal.txt"];
    if(!url){if(error)*error=worldError(@"Missing World3D shader template");return NO;}
    _worldShaderSource=[NSString stringWithContentsOfURL:url encoding:NSUTF8StringEncoding error:error];
    return _worldShaderSource!=nil;
}
- (id<MTLRenderPipelineState>)colorPipeline:(EgretMetalProgram *)program slot:(NSUInteger)slot error:(NSError **)error {
    return [_metalCache pipelineFor:program slot:slot descriptor:^MTLRenderPipelineDescriptor *(id<MTLLibrary> library) {
        BOOL shadow=slot==WorldShadow;
        NSUInteger blend=slot%3;
        MTLRenderPipelineDescriptor *desc=[MTLRenderPipelineDescriptor new];
        desc.vertexFunction=[library newFunctionWithName:@"worldVertex"];
        desc.fragmentFunction=[library newFunctionWithName:shadow?@"worldShadowFragment":@"worldFragment"];
        desc.depthAttachmentPixelFormat=MTLPixelFormatDepth32Float;
        if(!shadow){
            MTLRenderPipelineColorAttachmentDescriptor *color=desc.colorAttachments[0];
            color.pixelFormat=slot>=3?MTLPixelFormatRGBA16Float:MTLPixelFormatBGRA8Unorm_sRGB;
            color.blendingEnabled=blend!=0;
            if(blend){
                color.sourceRGBBlendFactor=MTLBlendFactorSourceAlpha;
                color.destinationRGBBlendFactor=blend==2?MTLBlendFactorOne:MTLBlendFactorOneMinusSourceAlpha;
                color.sourceAlphaBlendFactor=blend==2?MTLBlendFactorZero:MTLBlendFactorOne;
                color.destinationAlphaBlendFactor=blend==2?MTLBlendFactorOne:MTLBlendFactorOneMinusSourceAlpha;
            }
        }
        return desc;
    } error:error];
}
// Load and validate every declared library, including hidden materials. Create
// only the exact PSOs selected by accepted draw policies for this submission.
- (BOOL)prepareMetalSources:(const EgretWorld3D *)decoder error:(NSError **)error {
    size_t count=egret_world3d_get_metal_hook_count(decoder);
    if(count && !_metalHookPrograms){
        // The decoder has already enforced the smaller legacy catalog limit.
        if(count>28){if(error)*error=worldError(@"Metal hook catalog exceeds the decoder bound");return NO;}
        if(![self requireWorldTemplate:error])return NO;
        if(![_worldShaderSource containsString:@"/* EGRET_METAL_MATERIAL_SOURCE */"]){
            if(error)*error=worldError(@"Missing Metal material template marker");return NO;
        }
        NSMutableDictionary *candidate=[NSMutableDictionary dictionaryWithCapacity:count];
        for(uint32_t programId=1;programId<=count;programId++){
            NSMutableString *definitions=[NSMutableString string],*custom=[NSMutableString string];
            NSString * const flags[] = {@"EGRET_METAL_FRAGMENT_HOOK",@"EGRET_METAL_NORMAL_HOOK",@"EGRET_METAL_VERTEX_HOOK"};
            for(uint32_t stage=0;stage<3;stage++){
                size_t length=0;uint32_t variants=0;
                const uint8_t *source=egret_world3d_get_metal_hook_source(decoder,programId,stage,&length,&variants);
                if(!variants||variants>15){if(error)*error=worldError(@"Missing Metal declared hook variants");return NO;}
                if(!length)continue;
                NSString *text=[[NSString alloc] initWithBytes:source length:length encoding:NSASCIIStringEncoding];
                if(!text){if(error)*error=worldError(@"Invalid Metal hook source encoding");return NO;}
                [definitions appendFormat:@"#define %@ 1\n",flags[stage]];[custom appendFormat:@"%@\n",text];
            }
            NSString *body=[_worldShaderSource stringByReplacingOccurrencesOfString:@"/* EGRET_METAL_MATERIAL_SOURCE */" withString:custom];
            EgretMetalProgram *program=[_metalCache program:HookProgram source:[definitions stringByAppendingString:body] error:error];
            if(!program)return NO;
            candidate[@(programId)]=program;
        }
        _pendingMetalHookPrograms=[candidate copy];
    }else if(count&&_metalHookPrograms.count!=count){if(error)*error=worldError(@"Metal hook catalog changed in one renderer generation");return NO;}
    size_t postLength=0;const uint8_t *postBytes=egret_world3d_get_metal_post_source(decoder,&postLength);
    if(postLength){
        NSString *source=[[NSString alloc] initWithBytes:postBytes length:postLength encoding:NSASCIIStringEncoding];
        if(!source){if(error)*error=worldError(@"Invalid Metal post source encoding");return NO;}
        if(![_metalPostSource isEqual:source]){
            if(![self requireWorldTemplate:error])return NO;
            if(![_worldShaderSource containsString:@"/* EGRET_METAL_POST_SOURCE */"]){
                if(error)*error=worldError(@"Missing Metal post template marker");return NO;
            }
            NSString *body=[_worldShaderSource stringByReplacingOccurrencesOfString:@"/* EGRET_METAL_POST_SOURCE */" withString:source];
            NSString *full=[@"#define EGRET_METAL_POST_HOOK 1\n" stringByAppendingString:body];
            _pendingMetalPostProgram=[_metalCache program:PostProgram source:full error:error];
            if(!_pendingMetalPostProgram)return NO;
            _pendingMetalPostSource=source;
        }
    }
    return YES;
}
- (id<MTLRenderPipelineState>)metalHookPipeline:(const EgretMetalHookDraw3D *)hook index:(NSUInteger)index error:(NSError **)error {
    EgretMetalProgram *program=(_pendingMetalHookPrograms?:_metalHookPrograms)[@(hook->program)];
    if(!program||index>WorldShadow){if(error)*error=worldError(@"Missing declared Metal hook or output mode");return nil;}
    return [self colorPipeline:program slot:index error:error];
}

// Only opted-in blended frames need these pipelines. The fragment color uses
// straight alpha in a linear sRGB target, with independent RGB and alpha factors.
- (BOOL)prepareBlendPipeline:(BOOL)additive sceneLinear:(BOOL)sceneLinear error:(NSError **)error {
    id<MTLRenderPipelineState> cached=sceneLinear ?
        (additive ? _hdrAdditivePipeline : _hdrBlendPipeline) : (additive ? _additivePipeline : _blendPipeline);
    if (cached && _blendDepthState) return YES;
    NSUInteger slot=(sceneLinear?3:0)+(additive?2:1);
    id<MTLRenderPipelineState> pipeline=[self colorPipeline:_worldProgram slot:slot error:error];
    if (!pipeline) return NO;
    if (!_blendDepthState) {
        MTLDepthStencilDescriptor *depth = [MTLDepthStencilDescriptor new];
        depth.depthCompareFunction = MTLCompareFunctionLessEqual;
        depth.depthWriteEnabled = NO;
        _blendDepthState = [_device newDepthStencilStateWithDescriptor:depth];
        if (!_blendDepthState) {
            if (error) *error = worldError(@"Cannot allocate blended World3D depth state");
            return NO;
        }
    }
    if(sceneLinear){if(additive)_hdrAdditivePipeline=pipeline;else _hdrBlendPipeline=pipeline;}
    else if (additive) _additivePipeline = pipeline;
    else _blendPipeline = pipeline;
    return YES;
}

// SKY1 owns no new texture. It samples the same already-admitted IBL cube after
// opaque depth writes and before transparent draws, without changing the depth plane.
- (BOOL)prepareSky:(BOOL)linear error:(NSError **)error {
    id<MTLRenderPipelineState> current=linear?_skyHdrPipeline:_skyPipeline;
    if(current&&_skyDepthState)return YES;
    if(!current){
        current=[_metalCache pipelineFor:_worldProgram slot:linear?WorldSkyHDR:WorldSky
            descriptor:^MTLRenderPipelineDescriptor *(id<MTLLibrary> library) {
                MTLRenderPipelineDescriptor *desc=[MTLRenderPipelineDescriptor new];
                desc.vertexFunction=[library newFunctionWithName:@"worldSkyVertex"];
                desc.fragmentFunction=[library newFunctionWithName:@"worldSkyFragment"];
                desc.colorAttachments[0].pixelFormat=linear?MTLPixelFormatRGBA16Float:MTLPixelFormatBGRA8Unorm_sRGB;
                desc.depthAttachmentPixelFormat=MTLPixelFormatDepth32Float;
                return desc;
            } error:error];
        if(!current)return NO;
    }
    if(!_skyDepthState){
        MTLDepthStencilDescriptor *depth=[MTLDepthStencilDescriptor new];
        depth.depthCompareFunction=MTLCompareFunctionLessEqual;depth.depthWriteEnabled=NO;
        _skyDepthState=[_device newDepthStencilStateWithDescriptor:depth];
        if(!_skyDepthState){if(error)*error=worldError(@"Cannot allocate sky depth state");return NO;}
    }
    if(linear)_skyHdrPipeline=current;else _skyPipeline=current;
    return YES;
}
- (void)encodeSky:(const EgretSky3D *)sky mirror:(BOOL)mirror linear:(BOOL)linear
            water:(const EgretWater3D *)water encoder:(id<MTLRenderCommandEncoder>)encoder {
    WorldSkyParams params={0};
    memcpy(&params.inverseViewProjection,mirror?sky->mirror_inverse:sky->main_inverse,sizeof(params.inverseViewProjection));
    // Native direct World3D uses ACES at exposure 1; HDR and the original
    // explicit-none mirror path leave linear color for their target policy.
    float tone=!mirror&&!linear?2.0f:0.0f,exposure=1.0f;
    if(mirror&&water&&water->mirror_tone){tone=water->mirror_tone==1?2.0f:1.0f;exposure=water->mirror_exposure;}
    params.output=(vector_float4){sky->intensity,tone,exposure,0};
    [encoder setRenderPipelineState:linear?_skyHdrPipeline:_skyPipeline];
    [encoder setCullMode:MTLCullModeNone];[encoder setDepthStencilState:_skyDepthState];
    [encoder setVertexBytes:&params length:sizeof(params) atIndex:0];
    [encoder setFragmentBytes:&params length:sizeof(params) atIndex:0];
    // The pass has already bound the shared cube and sampler at slot 7.
    [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
    ++_pendingSkyDrawCalls;
}

// The real opaque and sky prefix is immutable for every scene-sampling
// draw. Water owns the depth copy; thin Standard glass needs only color.
// The shared decoder conservatively budgets the full color/depth pair.
- (BOOL)prepareMainSceneCopy:(id<MTLTexture>)target water:(BOOL)water error:(NSError **)error {
    if(water&&!_waterPipeline){
        if(![self requireWorldTemplate:error])return NO;
        NSString *full=[@"#define EGRET_METAL_WATER 1\n" stringByAppendingString:_worldShaderSource];
        EgretMetalProgram *program=[_metalCache program:WaterProgram source:full error:error];
        if(!program)return NO;
        _waterPipeline=[self colorPipeline:program slot:3 error:error];
        if(!_waterPipeline)return NO;
    }
    id<MTLTexture> nextColor=_waterColor,nextDepth=water?_waterDepth:nil;
    if(!nextColor){
        MTLTextureDescriptor *color=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatRGBA16Float
            width:target.width height:target.height mipmapped:NO];
        color.storageMode=MTLStorageModePrivate;color.usage=MTLTextureUsageShaderRead;
        nextColor=[_device newTextureWithDescriptor:color];
    }
    if(water&&!nextDepth){
        MTLTextureDescriptor *depth=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatDepth32Float
            width:target.width height:target.height mipmapped:NO];
        depth.storageMode=MTLStorageModePrivate;depth.usage=MTLTextureUsageShaderRead;
        nextDepth=[_device newTextureWithDescriptor:depth];
    }
    if(!nextColor||(water&&!nextDepth)){if(error)*error=worldError(@"Cannot allocate admitted Metal opaque scene copies");return NO;}
    _waterColor=nextColor;_waterDepth=nextDepth;return YES;
}
- (BOOL)prepareThinMain:(BOOL)main mirror:(BOOL)mirror error:(NSError **)error{
    if(!_thinProgram){
        if(![self requireWorldTemplate:error])return NO;
        NSString *full=[@"#define EGRET_METAL_THIN_TRANSMISSION 1\n" stringByAppendingString:_worldShaderSource];
        _thinProgram=[_metalCache program:ThinProgram source:full error:error];
        if(!_thinProgram)return NO;
    }
    if(main&&!_thinHdrPipeline){
        _thinHdrPipeline=[self colorPipeline:_thinProgram slot:4 error:error];
        if(!_thinHdrPipeline)return NO;
    }
    if(mirror&&!_thinDirectPipeline){
        _thinDirectPipeline=[self colorPipeline:_thinProgram slot:1 error:error];
        if(!_thinDirectPipeline)return NO;
    }
    return YES;
}
- (BOOL)prepareMirrorSceneCopy:(const EgretReflection3D *)reflection error:(NSError **)error{
    if(!reflection||!reflection->width||!reflection->height)return NO;
    if(!_mirrorSceneCopy){
        MTLTextureDescriptor *copy=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
            width:reflection->width height:reflection->height mipmapped:NO];
        copy.storageMode=MTLStorageModePrivate;copy.usage=MTLTextureUsageShaderRead;
        _mirrorSceneCopy=[_device newTextureWithDescriptor:copy];
    }
    if(!_mirrorSceneCopy){if(error)*error=worldError(@"Cannot allocate admitted mirror scene copy");return NO;}
    return YES;
}
- (BOOL)snapshotScene:(id<MTLCommandBuffer>)command mirror:(BOOL)mirror water:(BOOL)water error:(NSError **)error {
    id<MTLTexture> source=mirror?_reflectionColor:_postScene,copyColor=mirror?_mirrorSceneCopy:_waterColor;
    if(!source||!copyColor||source.width!=copyColor.width||source.height!=copyColor.height||
        (water&&(!_depth||!_waterDepth||_depth.width!=_waterDepth.width||_depth.height!=_waterDepth.height))){
        if(error)*error=worldError(@"Scene-copy sources do not match the admitted physical view");return NO;
    }
    id<MTLBlitCommandEncoder> copy=[command blitCommandEncoder];
    if(!copy){if(error)*error=worldError(@"Cannot encode opaque scene copy");return NO;}
    MTLSize extent=MTLSizeMake(copyColor.width,copyColor.height,1);MTLOrigin origin=MTLOriginMake(0,0,0);
    [copy copyFromTexture:source sourceSlice:0 sourceLevel:0 sourceOrigin:origin sourceSize:extent
        toTexture:copyColor destinationSlice:0 destinationLevel:0 destinationOrigin:origin];
    if(water)[copy copyFromTexture:_depth sourceSlice:0 sourceLevel:0 sourceOrigin:origin sourceSize:extent
        toTexture:_waterDepth destinationSlice:0 destinationLevel:0 destinationOrigin:origin];
    [copy endEncoding];return YES;
}
- (NSUInteger)waterTargetBytes{return _waterColor&&_waterDepth?_waterColor.width*_waterColor.height*12:0;}
- (NSUInteger)sceneCopyTargetBytes{
    return (_waterColor?_waterColor.width*_waterColor.height*8:0)+(_waterDepth?_waterDepth.width*_waterDepth.height*4:0)+
           (_mirrorSceneCopy?_mirrorSceneCopy.width*_mirrorSceneCopy.height*4:0);
}

- (NSUInteger)postTargetCount { return _postScene ? 1+_postPyramid.count+(_postLdr?1:0)+(_postAo?1:0) : 0; }
- (NSUInteger)postTargetAllocations { return _postTargetAllocations; }

- (id<MTLTexture>)newPostTargetWidth:(NSUInteger)width height:(NSUInteger)height format:(MTLPixelFormat)format {
    MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:format
        width:width height:height mipmapped:NO];
    desc.storageMode=MTLStorageModePrivate;
    desc.usage=MTLTextureUsageRenderTarget | MTLTextureUsageShaderRead;
    return [_device newTextureWithDescriptor:desc];
}
- (id<MTLRenderPipelineState>)postPipeline:(EgretMetalProgram *)program slot:(WorldSlot)slot error:(NSError **)error {
    return [_metalCache pipelineFor:program slot:slot descriptor:^MTLRenderPipelineDescriptor *(id<MTLLibrary> library) {
        NSString *fragment;
        MTLPixelFormat format=MTLPixelFormatBGRA8Unorm_sRGB;
        switch(slot){
            case WorldAO: fragment=@"worldPostAo";format=MTLPixelFormatRGBA8Unorm;break;
            case WorldDown: fragment=@"worldPostDown";format=MTLPixelFormatRGBA16Float;break;
            case WorldUp: fragment=@"worldPostUp";format=MTLPixelFormatRGBA16Float;break;
            case WorldCompose: fragment=@"worldPostCompose";break;
            case WorldComposeLDR: fragment=@"worldPostCompose";format=MTLPixelFormatRGBA8Unorm;break;
            case WorldFXAA: fragment=@"worldPostFxaa";break;
            default: return nil;
        }
        MTLRenderPipelineDescriptor *desc=[MTLRenderPipelineDescriptor new];
        desc.vertexFunction=[library newFunctionWithName:@"worldPostVertex"];
        desc.fragmentFunction=[library newFunctionWithName:fragment];
        MTLRenderPipelineColorAttachmentDescriptor *color=desc.colorAttachments[0];
        color.pixelFormat=format;
        if(slot==WorldUp){
            color.blendingEnabled=YES;
            color.sourceRGBBlendFactor=MTLBlendFactorOne;
            color.destinationRGBBlendFactor=MTLBlendFactorOne;
            color.sourceAlphaBlendFactor=MTLBlendFactorOne;
            color.destinationAlphaBlendFactor=MTLBlendFactorOne;
        }
        return desc;
    } error:error];
}
- (BOOL)preparePost:(const EgretWorldPost *)post depthPost:(const EgretDepthPost3D *)depthPost target:(id<MTLTexture>)target error:(NSError **)error {
    if(!post){_postScene=nil;_postPyramid=nil;_postLdr=nil;_postAo=nil;return YES;}
    BOOL aoEnabled=depthPost&&(depthPost->flags&1)&&depthPost->ao[1]>0;
    if(aoEnabled&&!_postAoPipeline){_postAoPipeline=[self postPipeline:_worldProgram slot:WorldAO error:error];if(!_postAoPipeline)return NO;}
    if(!_hdrPipeline){
        _hdrPipeline=[self colorPipeline:_worldProgram slot:3 error:error];
        if(!_hdrPipeline)return NO;
    }
    NSUInteger width=target.width,height=target.height,levels=0;
    if(post->intensity>0)while(levels<post->levels && width>=4 && height>=4){width/=2;height/=2;levels++;}
    BOOL fxaa=(post->flags&2)!=0;
    if(levels){
        if(!_postDownPipeline)_postDownPipeline=[self postPipeline:_worldProgram slot:WorldDown error:error];
        if(!_postDownPipeline)return NO;
        if(!_postUpPipeline)_postUpPipeline=[self postPipeline:_worldProgram slot:WorldUp error:error];
        if(!_postUpPipeline)return NO;
    }
    if(fxaa){
        if(!_postFxaaPipeline)_postFxaaPipeline=[self postPipeline:_worldProgram slot:WorldFXAA error:error];
        if(!_postFxaaPipeline)return NO;
    }
    if(!(depthPost&&(depthPost->flags&4))){
        if(fxaa){
            if(!_postComposeLdrPipeline)_postComposeLdrPipeline=[self postPipeline:_worldProgram slot:WorldComposeLDR error:error];
            if(!_postComposeLdrPipeline)return NO;
        }else{
            if(!_postComposePipeline)_postComposePipeline=[self postPipeline:_worldProgram slot:WorldCompose error:error];
            if(!_postComposePipeline)return NO;
        }
    }
    if(_postScene && _postScene.width==target.width && _postScene.height==target.height &&
       _postPyramid.count==levels && (_postLdr!=nil)==fxaa && (_postAo!=nil)==aoEnabled)return YES;
    // Decoder charged the exact scene/depth/pyramid/LDR layout. Release old
    // targets before allocation; submitted buffers retain their own textures.
    _postScene=nil;_postPyramid=nil;_postLdr=nil;_postAo=nil;
    id<MTLTexture> scene=[self newPostTargetWidth:target.width height:target.height format:MTLPixelFormatRGBA16Float];
    id<MTLTexture> ldr=fxaa?[self newPostTargetWidth:target.width height:target.height format:MTLPixelFormatRGBA8Unorm]:nil;
    id<MTLTexture> ao=aoEnabled?[self newPostTargetWidth:target.width height:target.height format:MTLPixelFormatRGBA8Unorm]:nil;
    NSMutableArray<id<MTLTexture>> *pyramid=[NSMutableArray new];
    if(scene && (!fxaa || ldr)){
        width=target.width;height=target.height;
        for(NSUInteger i=0;i<levels;i++){
            width/=2;height/=2;
            id<MTLTexture> level=[self newPostTargetWidth:width height:height format:MTLPixelFormatRGBA16Float];
            if(!level)break;
            [pyramid addObject:level];
        }
    }
    if(!scene || (fxaa && !ldr) || (aoEnabled&&!ao) || pyramid.count!=levels){
        if(error)*error=worldError(@"Cannot allocate bounded World3D post targets");return NO;
    }
    _postScene=scene;_postLdr=ldr;_postAo=ao;_postPyramid=[pyramid copy];
    _postTargetAllocations+=1+levels+(fxaa?1:0)+(aoEnabled?1:0);
    return YES;
}
- (id<MTLRenderCommandEncoder>)postEncoder:(id<MTLTexture>)target load:(BOOL)load command:(id<MTLCommandBuffer>)command {
    MTLRenderPassDescriptor *pass=[MTLRenderPassDescriptor renderPassDescriptor];
    pass.colorAttachments[0].texture=target;
    pass.colorAttachments[0].loadAction=load?MTLLoadActionLoad:MTLLoadActionDontCare;
    pass.colorAttachments[0].storeAction=MTLStoreActionStore;
    return [command renderCommandEncoderWithDescriptor:pass];
}
- (BOOL)resolvePost:(const EgretWorldPost *)post depthPost:(const EgretDepthPost3D *)depthPost decoder:(const EgretWorld3D *)decoder target:(id<MTLTexture>)target command:(id<MTLCommandBuffer>)command error:(NSError **)error {
    if(_postAo && depthPost){
        id<MTLRenderCommandEncoder> aoEncoder=[self postEncoder:_postAo load:NO command:command];
        if(!aoEncoder){if(error)*error=worldError(@"Cannot encode World3D ambient occlusion");return NO;}
        PostAoParams p={0};memcpy(&p.inverseProjection,depthPost->inverse_projection,sizeof(p.inverseProjection));
        p.ao=(vector_float4){depthPost->ao[0],depthPost->ao[1],depthPost->ao[2],0};p.texel=(vector_float2){1.f/target.width,1.f/target.height};
        [aoEncoder setRenderPipelineState:_postAoPipeline];[aoEncoder setFragmentBytes:&p length:sizeof(p) atIndex:0];
        [aoEncoder setFragmentTexture:_depth atIndex:0];[aoEncoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];[aoEncoder endEncoding];
    }
    id<MTLTexture> input=_postScene;
    PostDownParams down={.bloom={post->threshold,MIN(post->knee,1.0f),0,0},.extract=1};
    for(id<MTLTexture> level in _postPyramid){
        id<MTLRenderCommandEncoder> encoder=[self postEncoder:level load:NO command:command];
        if(!encoder){if(error)*error=worldError(@"Cannot encode World3D post downsample");return NO;}
        [encoder setRenderPipelineState:_postDownPipeline];
        [encoder setFragmentBytes:&down length:sizeof(down) atIndex:0];
        [encoder setFragmentTexture:input atIndex:0];
        [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
        [encoder endEncoding];input=level;down.extract=0;
    }
    for(NSUInteger n=_postPyramid.count;n>1;n--){
        id<MTLTexture> source=_postPyramid[n-1],destination=_postPyramid[n-2];
        // Refine the larger level via additive load; source and destination never alias.
        id<MTLRenderCommandEncoder> encoder=[self postEncoder:destination load:YES command:command];
        if(!encoder){if(error)*error=worldError(@"Cannot encode World3D post upsample");return NO;}
        [encoder setRenderPipelineState:_postUpPipeline];
        [encoder setFragmentTexture:source atIndex:0];
        [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
        [encoder endEncoding];
    }
    id<MTLRenderCommandEncoder> encoder=[self postEncoder:_postLdr?:target load:NO command:command];
    if(!encoder){if(error)*error=worldError(@"Cannot encode World3D post resolve");return NO;}
    PostParams params={.grading={post->exposure,post->vignette,post->brightness,post->contrast},
        .finish={post->saturation,post->intensity},.levels=(uint32_t)_postPyramid.count,.encodeDisplay=_postLdr!=nil,
        .texel={1.f/target.width,1.f/target.height},.aoEnabled=_postAo!=nil};
    if(depthPost&&(depthPost->flags&4)){
        EgretMetalProgram *program=_pendingMetalPostProgram?:_metalPostProgram;
        const float *uniforms=egret_world3d_get_metal_post_uniforms(decoder);
        if(!program||!uniforms||!_depth){[encoder endEncoding];if(error)*error=worldError(@"Missing admitted Metal post source");return NO;}
        id<MTLRenderPipelineState> pipeline=[self postPipeline:program slot:_postLdr?WorldComposeLDR:WorldCompose error:error];
        if(!pipeline){[encoder endEncoding];return NO;}
        PostHookParams custom={0};memcpy(&custom.inverseProjection,depthPost->inverse_projection,sizeof(custom.inverseProjection));
        memcpy(custom.uniforms,uniforms,sizeof(custom.uniforms));
        [encoder setRenderPipelineState:pipeline];
        [encoder setFragmentTexture:_depth atIndex:3];
        [encoder setFragmentBytes:&custom length:sizeof(custom) atIndex:1];
    }else [encoder setRenderPipelineState:_postLdr?_postComposeLdrPipeline:_postComposePipeline];
    [encoder setFragmentBytes:&params length:sizeof(params) atIndex:0];
    [encoder setFragmentTexture:_postScene atIndex:0];
    [encoder setFragmentTexture:_postPyramid.firstObject?:_postScene atIndex:1];
    [encoder setFragmentTexture:_postAo?:_postScene atIndex:2];
    [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
    [encoder endEncoding];
    if(_postLdr){
        encoder=[self postEncoder:target load:NO command:command];
        if(!encoder){if(error)*error=worldError(@"Cannot encode World3D FXAA");return NO;}
        [encoder setRenderPipelineState:_postFxaaPipeline];[encoder setFragmentTexture:_postLdr atIndex:0];
        [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];[encoder endEncoding];
    }
    return YES;
}
// The same resident page may have different sampling at two material uses.
// Pre-create exactly the current bounded state set before any render commands.
- (BOOL)prepareSamplers:(const EgretWorld3D *)decoder count:(size_t)count error:(NSError **)error {
    NSMutableSet<NSNumber *> *codes=[NSMutableSet setWithObject:@0];
    for(size_t i=0;i<count;i++){
        const uint32_t *row=egret_world3d_get_samplers(decoder,i);
        if(!row){if(error)*error=worldError(@"Missing World3D sampler row");return NO;}
        for(size_t lane=0;lane<5;lane++)[codes addObject:@(row[lane])];
    }
    if(codes.count>65){if(error)*error=worldError(@"World3D sampler budget exceeded");return NO;}
    NSMutableDictionary<NSNumber *,id<MTLSamplerState>> *next=[NSMutableDictionary dictionary];
    const MTLSamplerAddressMode wraps[]={MTLSamplerAddressModeRepeat,MTLSamplerAddressModeClampToEdge,MTLSamplerAddressModeMirrorRepeat};
    for(NSNumber *key in codes){
        id<MTLSamplerState> state=_samplers[key];
        if(!state){
            uint32_t code=key.unsignedIntValue;
            MTLSamplerDescriptor *d=[MTLSamplerDescriptor new];
            d.sAddressMode=wraps[code&3];d.tAddressMode=wraps[(code>>2)&3];
            d.magFilter=(code&16)?MTLSamplerMinMagFilterNearest:MTLSamplerMinMagFilterLinear;
            d.minFilter=(code&32)?MTLSamplerMinMagFilterNearest:MTLSamplerMinMagFilterLinear;
            d.mipFilter=(code&64)?MTLSamplerMipFilterNotMipmapped:MTLSamplerMipFilterLinear;
            d.maxAnisotropy=((code>>7)&15)+1;
            d.lodMinClamp=(float)(code>>11);
            state=[_device newSamplerStateWithDescriptor:d];
            if(!state){if(error)*error=worldError(@"Unsupported World3D sampler on this device");return NO;}
        }
        next[key]=state;
    }
    _samplers=next;
    return YES;
}

- (NSUInteger)shadowAtlasSize { return _shadowDepth.width; }
- (NSUInteger)shadowAtlasAllocations { return _shadowAtlasAllocations; }
- (NSUInteger)shadowTileCount { return _shadowTileCount; }
- (NSUInteger)shadowDrawCalls { return _shadowDrawCalls; }
- (NSUInteger)skyDrawCalls { return _skyDrawCalls; }

// Shadow maps are a transient pass of the current candidate, not another
// resource owner. Reuse the tile allocation when size stays unchanged.
- (BOOL)prepareShadow:(uint32_t)size error:(NSError **)error {
    if (!_emptyShadow) {
        MTLTextureDescriptor *empty=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatDepth32Float width:1 height:1 mipmapped:NO];
        empty.storageMode=MTLStorageModePrivate;empty.usage=MTLTextureUsageShaderRead;
        _emptyShadow=[_device newTextureWithDescriptor:empty];
        if(!_emptyShadow){if(error)*error=worldError(@"Cannot allocate empty shadow binding");return NO;}
    }
    if(!size){_shadowDepth=nil;return YES;}
    if(!_shadowPipeline){
        _shadowPipeline=[self colorPipeline:_worldProgram slot:WorldShadow error:error];
        if(!_shadowPipeline)return NO;
    }
    if(!_shadowDepth || _shadowDepth.width!=size){
        MTLTextureDescriptor *desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatDepth32Float width:size height:size mipmapped:NO];
        desc.storageMode=MTLStorageModePrivate;desc.usage=MTLTextureUsageRenderTarget|MTLTextureUsageShaderRead;
        _shadowDepth=[_device newTextureWithDescriptor:desc];
        if(!_shadowDepth){if(error)*error=worldError(@"Cannot allocate shadow depth target");return NO;}
        ++_shadowAtlasAllocations;
    }
    return YES;
}

- (BOOL)encodeShadow:(const EgretDecoded3D *)world decoder:(const EgretWorld3D *)decoder
              shadow:(const EgretShadow3D *)shadow advanced:(const EgretAdvancedShadow3D *)advanced
              meshes:(NSDictionary<NSNumber *,EgretMetalMesh *> *)meshes
           instances:(NSDictionary<NSNumber *,EgretMetalInstances *> *)instances
               pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages command:(id<MTLCommandBuffer>)command
          draws:(NSUInteger *)draws error:(NSError **)error {
    uint32_t size=advanced?advanced->atlas_size:shadow?shadow->map_size:0;
    uint32_t tileCount=advanced?advanced->tile_count:shadow?1:0;
    if(![self prepareShadow:size error:error])return NO;
    _pendingShadowTileCount=tileCount;_pendingShadowDrawCalls=0;
    if(!tileCount)return YES;
    MTLRenderPassDescriptor *pass=[MTLRenderPassDescriptor renderPassDescriptor];
    pass.depthAttachment.texture=_shadowDepth;pass.depthAttachment.loadAction=MTLLoadActionClear;
    pass.depthAttachment.storeAction=MTLStoreActionStore;pass.depthAttachment.clearDepth=1;
    id<MTLRenderCommandEncoder> encoder=[command renderCommandEncoderWithDescriptor:pass];
    if(!encoder){if(error)*error=worldError(@"Cannot encode shadow depth atlas");return NO;}
    [encoder setRenderPipelineState:_shadowPipeline];[encoder setDepthStencilState:_depthState];
    id<MTLRenderPipelineState> shadowPipeline=_shadowPipeline;
    [encoder setCullMode:MTLCullModeNone];
    // Float depth uses a small constant offset plus slope scaling; the
    // material receiver's authored normal/constant biases are applied in the main pass.
    [encoder setDepthBias:0.0000002384f slopeScale:1.5f clamp:0];
    // One immutable depth texture, cleared once. Tiles occupy the same slot
    // coordinates as the WebGPU atlas; Metal uses top-left scissor/viewport.
    uint32_t bound=UINT32_MAX;
    for(uint32_t tile=0;tile<tileCount;tile++){
        WorldParams p={0};
        const float *matrix=shadow?shadow->matrix:NULL;
        if(advanced){
            const EgretAdvancedShadowTile3D *descriptor=egret_world3d_get_advanced_shadow_tile(decoder,tile);
            if(!descriptor){[encoder endEncoding];if(error)*error=worldError(@"Missing shadow atlas tile");return NO;}
            matrix=descriptor->matrix;
            NSUInteger edge=size/2,x=(tile&1)*edge,y=(tile>>1)*edge;
            [encoder setViewport:(MTLViewport){x,y,edge,edge,0,1}];
            [encoder setScissorRect:(MTLScissorRect){x,y,edge,edge}];
        }
        if(!matrix){[encoder endEncoding];if(error)*error=worldError(@"Missing shadow matrix");return NO;}
        memcpy(&p.viewProjection,matrix,sizeof(p.viewProjection));
        for(size_t i=0;i<world->draw_count;i++){
            int32_t mask=advanced?egret_world3d_get_advanced_shadow_mask(decoder,i):egret_world3d_get_draw_shadow(decoder,i);
            if(mask<0){[encoder endEncoding];if(error)*error=worldError(@"Missing shadow caster policy");return NO;}
            if(!(mask&(1u<<tile)))continue;
            const EgretDraw3D *draw=&world->draws[i];
            const EgretMetalHookDraw3D *hook=egret_world3d_get_metal_hook_draw(decoder,i);
            id<MTLRenderPipelineState> selected=hook?[self metalHookPipeline:hook index:WorldShadow error:error]:_shadowPipeline;
            if(!selected){[encoder endEncoding];if(!hook&&error)*error=worldError(@"Missing authored Metal shadow hook");return NO;}
            if(selected!=shadowPipeline){[encoder setRenderPipelineState:selected];shadowPipeline=selected;}
            if(hook)[encoder setVertexBytes:hook->uniforms length:sizeof(hook->uniforms) atIndex:5];
            EgretMetalMesh *mesh=meshes[@(draw->geometry)];
            const EgretMaterial3D *material=egret_world3d_get_material(decoder,i);
            if(!mesh || !material){[encoder endEncoding];if(error)*error=worldError(@"Missing shadow mesh/material");return NO;}
            int32_t modes=egret_world3d_get_material_modes(decoder,i,&p.alphaCutoff);
            if(modes<0){[encoder endEncoding];if(error)*error=worldError(@"Missing shadow alpha mode");return NO;}
            p.materialModes=(uint32_t)modes;p.tint=material->vertex_colors;p.stride=mesh.stride/sizeof(float);
            memcpy(&p.model,draw->world,sizeof(p.model));
            if(!worldSurfaceState(&p,decoder,i,NULL)){
                [encoder endEncoding];if(error)*error=worldError(@"Unexpected billboard shadow caster");return NO;
            }
            size_t joints=0;const float *pose=mesh.stride==68?egret_world3d_get_palette(decoder,i,&joints):NULL;
            if(pose && (!joints || joints>56)){[encoder endEncoding];if(error)*error=worldError(@"Invalid shadow palette");return NO;}
            p.skinned=pose!=NULL;
            if(pose)[encoder setVertexBytes:pose length:joints*sizeof(matrix_float4x4) atIndex:2];
            else [encoder setVertexBuffer:_rigidPalette offset:0 atIndex:2];
            const EgretInstance3D *group=egret_world3d_get_instances(decoder,i);
            EgretMetalInstances *instance=group?instances[@(group->group_id)]:nil;
            p.instanced=instance!=nil;p.instanceColors=instance.colors!=nil;
            [encoder setVertexBuffer:instance.matrices?:_rigidPalette offset:0 atIndex:3];
            [encoder setVertexBuffer:instance.colors?:_whiteInstanceColor offset:0 atIndex:4];
            [encoder setVertexBuffer:mesh.vertices offset:0 atIndex:0];
            [encoder setVertexBytes:&p length:sizeof(p) atIndex:1];[encoder setFragmentBytes:&p length:sizeof(p) atIndex:1];
            [encoder setFragmentTexture:pages[@(draw->page)] atIndex:0];
            const uint32_t code=egret_world3d_get_samplers(decoder,i)[0];
            if(code!=bound){[encoder setFragmentSamplerState:_samplers[@(code)] atIndex:0];bound=code;}
            if(instance){
                [encoder drawIndexedPrimitives:MTLPrimitiveTypeTriangle indexCount:mesh.indices.length/sizeof(uint32_t)
                                     indexType:MTLIndexTypeUInt32 indexBuffer:mesh.indices indexBufferOffset:0 instanceCount:instance.count];
                ++*draws;
            }else [encoder drawIndexedPrimitives:MTLPrimitiveTypeTriangle indexCount:mesh.indices.length/sizeof(uint32_t)
                                     indexType:MTLIndexTypeUInt32 indexBuffer:mesh.indices indexBufferOffset:0];
            ++_pendingShadowDrawCalls;
        }
    }
    [encoder endEncoding];return YES;
}

- (NSUInteger)environmentCubeCount { return _environmentCube?1:0; }
- (NSUInteger)environmentCubeAllocations { return _environmentCubeAllocations; }
- (NSUInteger)environmentCubeBytes {
    NSUInteger edge=_environmentCube.width,bytes=0;
    for(NSUInteger level=0;level<_environmentCube.mipmapLevelCount;level++){
        bytes+=6*edge*edge*4;edge=MAX(1,edge/2);
    }
    return bytes;
}
- (void)clearEnvironment {
    _environmentCube=nil;_environmentSampler=nil;
    _pendingEnvironmentCube=nil;_pendingEnvironmentSampler=nil;_pendingEnvironmentRemoval=NO;
    memset(&_environmentDescriptor,0,sizeof(_environmentDescriptor));
    memset(&_pendingEnvironmentDescriptor,0,sizeof(_pendingEnvironmentDescriptor));
}
- (void)invalidateEnvironmentPage:(NSUInteger)slot {
    // Page identities are native publications, not just JavaScript cube
    // versions. Do not keep stale face owners alive across slot replacement.
    for(NSUInteger face=0;face<6;face++)
        if((_environmentCube&&_environmentDescriptor.faces[face]==slot)||
            (_pendingEnvironmentCube&&_pendingEnvironmentDescriptor.faces[face]==slot)){
            [self clearEnvironment];return;
        }
}
- (BOOL)environmentMatches:(const EgretIbl3D *)ibl {
    return ibl&&_environmentCube&&_environmentDescriptor.cube_id==ibl->cube_id&&
        _environmentDescriptor.cube_version==ibl->cube_version&&_environmentDescriptor.edge==ibl->edge&&
        _environmentDescriptor.flags==ibl->flags&&!memcmp(_environmentDescriptor.faces,ibl->faces,sizeof(ibl->faces));
}
- (BOOL)canPrepareEnvironment:(const EgretIbl3D *)ibl remainingBytes:(NSUInteger)remaining {
    if(!ibl)return YES;
    NSUInteger current=self.environmentCubeBytes;
    if(current>remaining)return NO;
    if([self environmentMatches:ibl])return YES;
    NSUInteger edge=ibl->edge,replacement=0;
    if(!edge||edge>1024||(edge&(edge-1)))return NO;
    for(;;){
        replacement+=6*edge*edge*4;
        if(!(ibl->flags&2)||edge==1)break;
        edge/=2;
    }
    // Earlier command buffers may retain the previous owner while the new
    // cube is created. Charge both generations, even though only one is cached.
    return replacement<=remaining-current;
}
- (BOOL)prepareEnvironment:(const EgretIbl3D *)ibl
        pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages
    dataPages:(NSDictionary<NSNumber *,id<MTLTexture>> *)dataPages
       command:(id<MTLCommandBuffer>)command error:(NSError **)error {
    if(!ibl){_pendingEnvironmentRemoval=YES;return YES;}
    // Every successful native source publication/retirement invalidates the
    // cube. Stable identity needs neither new lookups nor GPU copy work.
    if([self environmentMatches:ibl])return YES;
    BOOL color=(ibl->flags&1)!=0,mips=(ibl->flags&2)!=0;
    MTLPixelFormat format=color?MTLPixelFormatRGBA8Unorm_sRGB:MTLPixelFormatRGBA8Unorm;
    NSDictionary<NSNumber *,id<MTLTexture>> *sourcePages=color?pages:dataPages;
    // Verify actual uploaded role, format and dimensions. A same-numbered
    // compressed, retired or HUD page cannot substitute for a raw face.
    for(NSUInteger face=0;face<6;face++){
        id<MTLTexture> source=sourcePages[@(ibl->faces[face])];
        if(!source||source.textureType!=MTLTextureType2D||source.pixelFormat!=format||
            source.width!=ibl->edge||source.height!=ibl->edge){
            if(error)*error=worldError(@"Required environment face role or extent is missing");return NO;
        }
    }
    // Keep the previously acknowledged cube through a failed candidate.
    // MetalFrame has already charged both full chains plus source pages.
    MTLTextureDescriptor *desc=[MTLTextureDescriptor textureCubeDescriptorWithPixelFormat:format
        size:ibl->edge mipmapped:mips];desc.storageMode=MTLStorageModePrivate;desc.usage=MTLTextureUsageShaderRead;
    id<MTLTexture> cube=[_device newTextureWithDescriptor:desc];
    MTLSamplerDescriptor *sampler=[MTLSamplerDescriptor new];
    sampler.sAddressMode=sampler.tAddressMode=sampler.rAddressMode=MTLSamplerAddressModeClampToEdge;
    sampler.magFilter=(ibl->flags&4)?MTLSamplerMinMagFilterLinear:MTLSamplerMinMagFilterNearest;
    sampler.minFilter=(ibl->flags&8)?MTLSamplerMinMagFilterLinear:MTLSamplerMinMagFilterNearest;
    // Web's nearest spatial sampling with mipmaps also interpolates levels.
    sampler.mipFilter=mips?MTLSamplerMipFilterLinear:MTLSamplerMipFilterNotMipmapped;
    id<MTLSamplerState> state=[_device newSamplerStateWithDescriptor:sampler];
    if(!cube||!state){if(error)*error=worldError(@"Cannot allocate native environment cube");return NO;}
    ++_environmentCubeAllocations;
    id<MTLBlitCommandEncoder> blit=[command blitCommandEncoder];
    if(!blit){if(error)*error=worldError(@"Cannot encode environment faces");return NO;}
    MTLOrigin origin=MTLOriginMake(0,0,0);
    MTLSize size=MTLSizeMake(ibl->edge,ibl->edge,1);
    // Both APIs store cube faces in +X,-X,+Y,-Y,+Z,-Z order. The shared
    // CPU rows match the original Web cube upload, without Y or alpha conversion.
    for(NSUInteger face=0;face<6;face++)
        [blit copyFromTexture:sourcePages[@(ibl->faces[face])] sourceSlice:0 sourceLevel:0
            sourceOrigin:origin sourceSize:size toTexture:cube destinationSlice:face destinationLevel:0 destinationOrigin:origin];
    if(cube.mipmapLevelCount>1)[blit generateMipmapsForTexture:cube];
    [blit endEncoding];
    // Same ordered command as the World pass. Only accepted submissions
    // publish this immutable GPU cube to later frames.
    _pendingEnvironmentCube=cube;_pendingEnvironmentSampler=state;
    _pendingEnvironmentDescriptor=*ibl;
    return YES;
}
- (NSUInteger)meshCount { return _meshes.count; }
- (NSUInteger)instanceGroupCount { return _instances.count; }
- (NSUInteger)residentInstanceBytes {
    NSUInteger bytes = 0;
    for (EgretMetalInstances *group in _instances.objectEnumerator) {
        bytes += group.matrices.length + group.colors.length;
    }
    return bytes;
}
#if EGRET_DUEL_DIAGNOSTICS
- (NSArray<NSNumber *> *)residentMeshIds { return [_meshes.allKeys sortedArrayUsingSelector:@selector(compare:)] ?: @[]; }
- (NSArray<NSNumber *> *)lastDefinitions { return _lastDefinitions ?: @[]; }
#endif
- (void)finishSubmission:(BOOL)accepted {
    if(accepted&&(_pendingMetalHookPrograms||_pendingMetalPostProgram)){
        [_metalCache acceptHooks:_pendingMetalHookPrograms post:_pendingMetalPostProgram];
        if(_pendingMetalHookPrograms)_metalHookPrograms=_pendingMetalHookPrograms;
        if(_pendingMetalPostProgram){_metalPostProgram=_pendingMetalPostProgram;_metalPostSource=_pendingMetalPostSource;}
    }
    _pendingMetalHookPrograms=nil;_pendingMetalPostSource=nil;_pendingMetalPostProgram=nil;
    if(_pendingEnvironmentRemoval&&accepted)[self clearEnvironment];
    _pendingEnvironmentRemoval=NO;
    if(_pendingEnvironmentCube){
        if(accepted){
            _environmentCube=_pendingEnvironmentCube;_environmentSampler=_pendingEnvironmentSampler;
            _environmentDescriptor=_pendingEnvironmentDescriptor;
        }
        _pendingEnvironmentCube=nil;_pendingEnvironmentSampler=nil;
        memset(&_pendingEnvironmentDescriptor,0,sizeof(_pendingEnvironmentDescriptor));
    }
    if (_pendingReflection) {
        _reflectionValid = accepted;
        if (accepted) _reflectionContentFrame = _pendingReflectionContentFrame;
        _pendingReflection = NO;
    }
    if (accepted) {
#if EGRET_DUEL_DIAGNOSTICS
        _lastDefinitions=[_stagedMeshes.allKeys sortedArrayUsingSelector:@selector(compare:)];
#endif
        _meshes = _pendingMeshes;
        _wireGeometryBytes = _pendingWireBytes;
        _uploadedGeometryBytes = _pendingUploadBytes;
        _instances = _pendingInstances;
        _uploadedInstanceBytes = _pendingInstanceUploadBytes;
        _copiedInstanceBytes = _pendingInstanceCopyBytes;
        _instancedDrawCalls = _pendingInstancedDrawCalls;
        _shadowTileCount=_pendingShadowTileCount;_shadowDrawCalls=_pendingShadowDrawCalls;
        _skyDrawCalls=_pendingSkyDrawCalls;
    }
    _pendingMeshes = nil;
    _pendingInstances = nil;
    _pendingInstanceUploadBytes = _pendingInstanceCopyBytes = _pendingInstancedDrawCalls = 0;
    _pendingShadowTileCount=_pendingShadowDrawCalls=0;
    _pendingSkyDrawCalls=0;
    [self discardBatches];
}
- (void)discardBatches {
    _stagedMeshes = nil;
    _stagedWireBytes = _stagedUploadBytes = 0;
}
- (EgretMetalMesh *)meshFor:(const EgretGeometry3D *)g uploaded:(NSUInteger *)uploaded error:(NSError **)error {
    EgretMetalMesh *mesh = _meshes[@(g->id)];
    if (mesh && mesh.stride == g->stride && mesh.vertices.length == g->vertex_bytes &&
        mesh.indices.length == g->index_bytes && !memcmp(mesh.vertices.contents,g->vertices,g->vertex_bytes) &&
        !memcmp(mesh.indices.contents,g->indices,g->index_bytes)) return mesh;
    mesh = [EgretMetalMesh new];
    mesh.stride = g->stride;
    mesh.vertices = [_device newBufferWithBytes:g->vertices length:g->vertex_bytes options:MTLResourceStorageModeShared];
    mesh.indices = [_device newBufferWithBytes:g->indices length:g->index_bytes options:MTLResourceStorageModeShared];
    if (!mesh.vertices || !mesh.indices) {
        if (error) *error = worldError(@"Cannot allocate World3D indexed mesh");
        return nil;
    }
    *uploaded += g->vertex_bytes + g->index_bytes;
    return mesh;
}
- (BOOL)stage:(const EgretGeometry3D *)geometries count:(size_t)count error:(NSError **)error {
    if (!_stagedMeshes) _stagedMeshes = [NSMutableDictionary new];
    for (size_t i = 0; i < count; ++i) {
        const EgretGeometry3D *g = &geometries[i];
        EgretMetalMesh *mesh = [self meshFor:g uploaded:&_stagedUploadBytes error:error];
        if (!mesh) return NO;
        _stagedMeshes[@(g->id)] = mesh;
        _stagedWireBytes += 12 + g->vertex_bytes + g->index_bytes;
    }
    return YES;
}
// Keep confirmed instance buffers immutable. A rejected HUD/draw or outstanding
// drawable can never see an in-place update. Copy only retained ranges on the GPU
// and stage just the changed float32 lanes from the decoded candidate.
- (id<MTLBuffer>)instanceLane:(id<MTLBuffer>)old values:(const float *)values count:(NSUInteger)count
                      stride:(NSUInteger)stride maximum:(NSUInteger)maximum start:(NSUInteger)start changed:(NSUInteger)changed
                     command:(id<MTLCommandBuffer>)command
                        blit:(id<MTLBlitCommandEncoder> __strong *)blit
                    uploaded:(NSUInteger *)uploaded copied:(NSUInteger *)copied error:(NSError **)error {
    if (!values || !count || count > maximum || start > count || changed > count-start) {
        if (error) *error = worldError(@"Invalid World3D instance lane");
        return nil;
    }
    const NSUInteger length = count*stride, offset = start*stride, patch = changed*stride;
    // Shrink to the exact active capacity even when no row changes. Otherwise
    // confirmed allocations could exceed the aggregate active-instance bound.
    if (!patch && old && old.length == length) return old;
    const NSUInteger prefix = offset, suffix = length-offset-patch;
    if ((prefix && (!old || old.length < prefix)) ||
        (suffix && (!old || old.length < length))) {
        if (error) *error = worldError(@"World3D instance lane needs its acknowledged predecessor");
        return nil;
    }
    id<MTLBuffer> next = [_device newBufferWithLength:length options:MTLResourceStorageModePrivate];
    id<MTLBuffer> staging = patch ? [_buffers upload:(const uint8_t *)values+offset length:patch command:command] : nil;
    if (!next || (patch && !staging)) {
        if (error) *error = worldError(@"Cannot allocate World3D instance lane");
        return nil;
    }
    if (!*blit) *blit = [command blitCommandEncoder];
    if (!*blit) {
        if (error) *error = worldError(@"Cannot encode World3D instance transfer");
        return nil;
    }
    if (prefix) [*blit copyFromBuffer:old sourceOffset:0 toBuffer:next destinationOffset:0 size:prefix];
    if (suffix) [*blit copyFromBuffer:old sourceOffset:offset+patch toBuffer:next destinationOffset:offset+patch size:suffix];
    if (patch) [*blit copyFromBuffer:staging sourceOffset:0 toBuffer:next destinationOffset:offset size:patch];
    *uploaded += patch;
    *copied += prefix+suffix;
    return next;
}
- (BOOL)encode:(const EgretDecoded3D *)world delta:(BOOL)delta streamed:(BOOL)streamed retainHidden:(BOOL)retainHidden
         mixed:(BOOL)mixed composable:(BOOL)composable decoder:(const EgretWorld3D *)decoder target:(id<MTLTexture>)target
       command:(id<MTLCommandBuffer>)command pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages
     dataPages:(NSDictionary<NSNumber *,id<MTLTexture>> *)dataPages clear:(MTLClearColor)clear error:(NSError **)error {
    const EgretWorldPost *post=egret_world3d_get_post(decoder);
    BOOL sceneLinear=post!=NULL;
    const EgretDepthPost3D *depthPost=egret_world3d_get_depth_post(decoder);
    if(depthPost&&(depthPost->flags&2)&&!(depthPost->flags&4)){if(error)*error=worldError(@"Custom GLSL depth post is not supported by Metal");return NO;}
    if(![self prepareMetalSources:decoder error:error])return NO;
    const EgretWater3D *water=egret_world3d_get_water(decoder);
    BOOL waterActive=water&&water->row_count>0;
    const EgretThinTransmission3D *thin=egret_world3d_get_thin_transmission(decoder);
    BOOL thinMain=thin&&thin->main_samples,thinMirror=thin&&thin->mirror_samples,mainCopy=waterActive||thinMain;
    if(mainCopy&&!sceneLinear){if(error)*error=worldError(@"Metal main scene transmission requires a readable HDR scene");return NO;}
    if(waterActive&&thinMain&&water->opaque_count!=thin->main_opaque_count){if(error)*error=worldError(@"Scene-copy opaque boundaries differ");return NO;}
    if(_waterColor&&(!mainCopy||_waterColor.width!=target.width||_waterColor.height!=target.height)){
        _waterColor=nil;_waterDepth=nil;
    }
    if(!waterActive)_waterDepth=nil;
    BOOL sampleDepth=waterActive||(depthPost&&((depthPost->flags&4)||((depthPost->flags&1)&&depthPost->ao[1]>0)));
    const EgretReflection3D *reflection = egret_world3d_get_reflection(decoder);
    if(!reflection || !egret_world3d_get_tiled_lights(decoder,1))_tiledMirror=nil;
    if(_mirrorSceneCopy&&(!thinMirror||!reflection||_mirrorSceneCopy.width!=reflection->width||_mirrorSceneCopy.height!=reflection->height))_mirrorSceneCopy=nil;
    if(thinMirror&&!reflection){if(error)*error=worldError(@"Missing thin transmission mirror owner");return NO;}
    // Trim all mismatched owners before allocating the newly admitted combined layout.
    if (_reflectionColor && (!reflection || _reflectionId!=reflection->target_id || _reflectionVersion!=reflection->target_version || _reflectionColor.width!=reflection->width || _reflectionColor.height!=reflection->height)) {
        _reflectionColor=nil; _reflectionDepth=nil; _reflectionValid=NO;
    }
    if(_depth && (_depth.width!=target.width || _depth.height!=target.height || ((_depth.usage&MTLTextureUsageShaderRead)!=0)!=sampleDepth))_depth=nil;
    const EgretShadow3D *desiredShadow=egret_world3d_get_shadow(decoder);
    const EgretAdvancedShadow3D *advancedShadow=egret_world3d_get_advanced_shadow(decoder);
    uint32_t desiredShadowSize=advancedShadow?advancedShadow->atlas_size:desiredShadow?desiredShadow->map_size:0;
    if(_shadowDepth&&_shadowDepth.width!=desiredShadowSize)_shadowDepth=nil;
    const EgretIbl3D *ibl=egret_world3d_get_ibl(decoder);
    float fogRange[2]={0,0};EgretSky3D sky={0};
    const int32_t fogMode=egret_world3d_get_linear_fog(decoder,fogRange),skyMode=egret_world3d_get_sky(decoder,&sky);
    _pendingSkyDrawCalls=0;
    if(fogMode<0||skyMode<0||(skyMode&&!ibl)||
       (skyMode&&reflection&&reflection->update&&!sky.has_mirror)){
        if(error)*error=worldError(@"Invalid native fog/sky descriptor");return NO;
    }
    if(![self preparePost:post depthPost:depthPost target:target error:error])return NO;
    if(mainCopy&&![self prepareMainSceneCopy:target water:waterActive error:error])return NO;
    if((thinMain||thinMirror)&&![self prepareThinMain:thinMain mirror:thinMirror error:error])return NO;
    if(thinMirror&&reflection->update&&![self prepareMirrorSceneCopy:reflection error:error])return NO;
    if(![self prepareEnvironment:ibl pages:pages dataPages:dataPages command:command error:error])return NO;
    if ((mixed || composable) && ![self prepareBlendPipeline:NO sceneLinear:sceneLinear error:error]) return NO;
    BOOL mirrorRefresh = reflection && reflection->update;
    if(skyMode&&(![self prepareSky:sceneLinear error:error]||(mirrorRefresh&&![self prepareSky:NO error:error])))return NO;
    if(mirrorRefresh && ![self prepareBlendPipeline:NO sceneLinear:NO error:error])return NO;
    if (composable && (!(sceneLinear ? _hdrAdditivePipeline : _additivePipeline) || (mirrorRefresh && !_additivePipeline))) {
        // Lazily prepare this additional pipeline before starting a render pass.
        for (size_t i=0; i<world->draw_count; ++i) {
            float cutoff = 0;
            int32_t modes = egret_world3d_get_material_modes(decoder,i,&cutoff);
            if (modes < 0) {
                if (error) *error = worldError(@"Missing composable World3D material descriptor");
                return NO;
            }
            if (modes & 4) {
                if (![self prepareBlendPipeline:YES sceneLinear:sceneLinear error:error] || (mirrorRefresh && ![self prepareBlendPipeline:YES sceneLinear:NO error:error])) return NO;
                break;
            }
        }
    }
    if (!_depth || _depth.width != target.width || _depth.height != target.height) {
        MTLTextureDescriptor *desc = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatDepth32Float
             width:target.width height:target.height mipmapped:NO];
        desc.usage = MTLTextureUsageRenderTarget | (sampleDepth?MTLTextureUsageShaderRead:0);
        desc.storageMode = MTLStorageModePrivate;
        _depth = [_device newTextureWithDescriptor:desc];
        if (!_depth) { if (error) *error = worldError(@"Cannot allocate World3D depth target"); return NO; }
    }
    // Prepare replacements separately. A later HUD allocation or submission can still fail.
    NSMutableDictionary<NSNumber *, EgretMetalMesh *> *next = delta && retainHidden ?
        [_meshes mutableCopy] : [NSMutableDictionary dictionaryWithCapacity:world->geometry_count];
    if (streamed && _stagedMeshes) [next addEntriesFromDictionary:_stagedMeshes];
    NSUInteger wireBytes = streamed ? _stagedWireBytes : 0, uploadBytes = streamed ? _stagedUploadBytes : 0;
    for (size_t i = 0; i < world->geometry_count; i++) {
        const EgretGeometry3D *g = &world->geometries[i];
        wireBytes += 12 + g->vertex_bytes + g->index_bytes;
        EgretMetalMesh *mesh = [self meshFor:g uploaded:&uploadBytes error:error];
        if (!mesh) return NO;
        next[@(g->id)] = mesh;
    }
    for (size_t i = 0; i < world->draw_count; i++) {
        const EgretDraw3D *draw = &world->draws[i];
        NSNumber *key = @(draw->geometry);
        if (!next[key] && delta) next[key] = _meshes[key];
        if (!next[key]) {
            if (error) *error = worldError(@"Missing World3D geometry");
            return NO;
        }
    }
    NSMutableDictionary<NSNumber *, EgretMetalInstances *> *nextInstances = [NSMutableDictionary new];
    NSUInteger instanceUpload = 0, instanceCopy = 0, instanceDraws = 0, instanceRows=0;
    NSUInteger rowLimit=egret_world3d_instance_row_limit(decoder),totalLimit=rowLimit==16384?24576:8192;
    id<MTLBlitCommandEncoder> blit = nil;
    for (size_t i = 0; i < world->draw_count; ++i) {
        const EgretInstance3D *group = egret_world3d_get_instances(decoder,i);
        if (!group || nextInstances[@(group->group_id)]) continue;
        if(group->count>rowLimit || group->count>totalLimit-instanceRows){[blit endEncoding];if(error)*error=worldError(@"World3D instance allocation exceeds decoded budget");return NO;}
        instanceRows+=group->count;
        EgretMetalInstances *old = delta ? _instances[@(group->group_id)] : nil;
        EgretMetalInstances *candidate = [EgretMetalInstances new];
        candidate.count = group->count;
        candidate.matrices = [self instanceLane:old.matrices values:group->matrices count:group->count stride:64 maximum:rowLimit
            start:group->matrix_start changed:group->matrix_count command:command blit:&blit
            uploaded:&instanceUpload copied:&instanceCopy error:error];
        if (!candidate.matrices) { [blit endEncoding]; return NO; }
        if (group->colors) {
            candidate.colors = [self instanceLane:old.colors values:group->colors count:group->count stride:16 maximum:rowLimit
                start:group->color_start changed:group->color_count command:command blit:&blit
                uploaded:&instanceUpload copied:&instanceCopy error:error];
            if (!candidate.colors) { [blit endEncoding]; return NO; }
        }
        nextInstances[@(group->group_id)] = candidate;
    }
    [blit endEncoding];
    if(![self prepareSamplers:decoder count:world->draw_count error:error])return NO;
    const EgretShadow3D *shadow=egret_world3d_get_shadow(decoder);
    if(![self encodeShadow:world decoder:decoder shadow:shadow advanced:advancedShadow meshes:next instances:nextInstances pages:pages
                   command:command draws:&instanceDraws error:error])return NO;
    if (!reflection) {
        _reflectionColor = nil; _reflectionDepth = nil; _reflectionValid = NO;
    } else {
        // The common decoder has charged both target planes in the shared budget.
        // Reuse a target only for its exact identity, dimensions and confirmed content.
        BOOL same = _reflectionColor && _reflectionDepth && _reflectionId == reflection->target_id &&
            _reflectionVersion == reflection->target_version && _reflectionColor.width == reflection->width &&
            _reflectionColor.height == reflection->height;
        if (!same) {
            _reflectionColor = nil; _reflectionDepth = nil; _reflectionValid = NO;
            if (!reflection->update) { if (error) *error = worldError(@"Reflection target is not resident"); return NO; }
            MTLTextureDescriptor *color = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
                width:reflection->width height:reflection->height mipmapped:NO];
            color.usage = MTLTextureUsageRenderTarget | MTLTextureUsageShaderRead;
            color.storageMode = MTLStorageModePrivate;
            MTLTextureDescriptor *depth = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatDepth32Float
                width:reflection->width height:reflection->height mipmapped:NO];
            depth.usage = MTLTextureUsageRenderTarget; depth.storageMode = MTLStorageModePrivate;
            _reflectionColor = [_device newTextureWithDescriptor:color];
            _reflectionDepth = [_device newTextureWithDescriptor:depth];
            if (!_reflectionColor || !_reflectionDepth) { _reflectionColor = nil; _reflectionDepth = nil;
                if (error) *error = worldError(@"Cannot allocate native reflection target"); return NO; }
            _reflectionId = reflection->target_id; _reflectionVersion = reflection->target_version;
        }
        if (reflection->update) {
            // A failed command must never authorize sampling its partially written target.
            _reflectionValid = NO; _pendingReflection = YES;
            _pendingReflectionContentFrame = reflection->content_frame;
        } else if (!_reflectionValid || _reflectionContentFrame != reflection->content_frame) {
            if (error) *error = worldError(@"Reflection content is not confirmed"); return NO;
        }
    }
    const NSUInteger passes = reflection && reflection->update ? 2 : 1;
    for (NSUInteger passIndex=0; passIndex<passes; ++passIndex) {
    BOOL mirror = passes == 2 && passIndex == 0;
    // WAT1 partitions the main draw order, even though water's wire policy
    // is opaque. Keep a real store/copy/load boundary before that suffix.
    BOOL copyPass=mirror?thinMirror:mainCopy;
    const NSUInteger phaseCount=copyPass?2:1;
    const size_t opaqueEnd=copyPass?(mirror?thin->mirror_opaque_count:(waterActive?water->opaque_count:thin->main_opaque_count)):0;
    for(NSUInteger phaseIndex=0;phaseIndex<phaseCount;phaseIndex++){
    BOOL suffix=phaseIndex>0;
    MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
    BOOL linearPass = sceneLinear && !mirror;
    pass.colorAttachments[0].texture = mirror ? _reflectionColor : (linearPass ? _postScene : target);
    pass.colorAttachments[0].loadAction = suffix?MTLLoadActionLoad:MTLLoadActionClear;
    pass.colorAttachments[0].storeAction = MTLStoreActionStore;
    pass.colorAttachments[0].clearColor = clear;
    pass.depthAttachment.texture = mirror ? _reflectionDepth : _depth;
    pass.depthAttachment.loadAction = suffix?MTLLoadActionLoad:MTLLoadActionClear;
    pass.depthAttachment.storeAction = (copyPass&&!suffix)||(linearPass&&sampleDepth) ? MTLStoreActionStore : MTLStoreActionDontCare;
    pass.depthAttachment.clearDepth = 1;
    id<MTLRenderCommandEncoder> encoder = [command renderCommandEncoderWithDescriptor:pass];
    if (!encoder) { if (error) *error = worldError(@"Cannot encode World3D pass"); return NO; }
    id<MTLRenderPipelineState> activePipeline=linearPass ? _hdrPipeline : _pipeline;
    [encoder setRenderPipelineState:activePipeline];
    [encoder setDepthStencilState:_depthState];
    WorldParams params = {0};
    memcpy(&params.viewProjection,mirror ? reflection->view_projection : world->view_projection,sizeof(params.viewProjection));
    params.eye = direction(mirror ? reflection->eye : world->eye);
    params.mirrorPass = mirror;
    params.mirrorTone=(vector_float4){water?(float)water->mirror_tone:0,water?water->mirror_exposure:1,0,0};
    const float *billboardAxes=egret_world3d_get_billboard_basis(decoder,mirror?1:0);
    params.sceneLinear=linearPass;
    params.toSun = direction(world->to_sun);
    params.sun = direction(world->sun);
    params.sky = direction(world->sky);
    params.ground = direction(world->ground);
    params.ambient = direction(world->ambient);
    WorldLighting lights = {0};
    const EgretLighting3D *light = egret_world3d_get_lighting(decoder);
    const EgretTiledLights3D *tiled=egret_world3d_get_tiled_lights(decoder,mirror?1:0);
    if (light) {
        lights.fogColorDensity = direction(light->fog_color);
        lights.fogColorDensity.w = light->fog_density;
        if(fogMode)lights.linearFog=(vector_float4){fogRange[0],fogRange[1],1,0};
        lights.fillDirection = direction(light->fill_direction);
        lights.fillColor = direction(light->fill_color);
        lights.pointCount = tiled?tiled->direct_count:light->point_count;
        const float (*points)[7]=tiled?tiled->direct:light->points;
        if (lights.pointCount > 8) {
            [encoder endEncoding];
            if (error) *error = worldError(@"Invalid World3D point light count");
            return NO;
        }
        for (uint32_t i=0;i<lights.pointCount;i++) {
            lights.pointAt[i] = (vector_float4){points[i][0],points[i][1],points[i][2],points[i][3]};
            lights.pointColor[i] = direction(&points[i][4]);
        }
    }
    id<MTLBuffer> table=mirror?_tiledMirror:_tiledMain;
    uint64_t oldRevision=mirror?_tiledMirrorRevision:_tiledMainRevision;
    if(tiled && tiled->tiled_count){
        if(tiled->tiled_count>256 || tiled->float_count!=512*17*4 || !tiled->texels ||
            !tiled->tiles_x || !tiled->tiles_y || !tiled->tile_size){[encoder endEncoding];if(error)*error=worldError(@"Invalid tiled light descriptor");return NO;}
        lights.tiledGrid=(vector_uint4){tiled->tiles_x,tiled->tiles_y,tiled->tile_size,tiled->tiled_count};
        // The queue may still be reading previous table bytes. New revisions
        // get a new immutable shared buffer instead of mutating in-flight data.
        if(!table || oldRevision!=tiled->revision){table=[_device newBufferWithBytes:tiled->texels length:tiled->float_count*sizeof(float) options:MTLResourceStorageModeShared];}
        if(!table){[encoder endEncoding];if(error)*error=worldError(@"Cannot allocate tiled point lights");return NO;}
    } else table=nil;
    if(mirror){_tiledMirror=table;_tiledMirrorRevision=tiled?tiled->revision:0;}
    else {_tiledMain=table;_tiledMainRevision=tiled?tiled->revision:0;}
    [encoder setFragmentBuffer:table?:_whiteInstanceColor offset:0 atIndex:4];
    [encoder setFragmentBytes:&lights length:sizeof(lights) atIndex:2];
    WorldShadowParams shadowParams={0};
    if(shadow){
        memcpy(&shadowParams.matrices[0],shadow->matrix,sizeof(matrix_float4x4));
        shadowParams.factors[0]=(vector_float4){shadow->bias,shadow->normal_bias,shadow->radius/shadow->map_size,1};
        shadowParams.rects[0]=(vector_float4){0,0,1,1};
        shadowParams.info=(vector_uint4){0,1,UINT32_MAX,0};
    }else if(advancedShadow){
        shadowParams.info=(vector_uint4){advancedShadow->kind,advancedShadow->tile_count,
            mirror?advancedShadow->mirror_point_index:advancedShadow->main_point_index,0};
        memcpy(&shadowParams.splits,advancedShadow->cascade_splits,sizeof(shadowParams.splits));
        memcpy(&shadowParams.viewDepthPlane,advancedShadow->view_depth_plane,sizeof(shadowParams.viewDepthPlane));
        shadowParams.selection.x=advancedShadow->blend;
        for(uint32_t i=0;i<advancedShadow->tile_count;i++){
            const EgretAdvancedShadowTile3D *tile=egret_world3d_get_advanced_shadow_tile(decoder,i);
            if(!tile){[encoder endEncoding];if(error)*error=worldError(@"Missing shadow receiver tile");return NO;}
            memcpy(&shadowParams.matrices[i],tile->matrix,sizeof(matrix_float4x4));
            shadowParams.factors[i]=(vector_float4){tile->bias,tile->normal_bias,tile->radius_pixels/advancedShadow->atlas_size,1};
            shadowParams.rects[i]=(vector_float4){(float)(i&1)*0.5f,(float)(i>>1)*0.5f,0.5f,0.5f};
        }
    }
    [encoder setFragmentBytes:&shadowParams length:sizeof(shadowParams) atIndex:3];
    [encoder setFragmentTexture:_shadowDepth?:_emptyShadow atIndex:3];
    // The mirror pass binds the fallback, never the texture it renders into.
    [encoder setFragmentTexture:!mirror && reflection ? _reflectionColor : pages[@0] atIndex:6];
    id<MTLTexture> environment=ibl?(_pendingEnvironmentCube?:_environmentCube):_emptyEnvironment;
    [encoder setFragmentTexture:environment atIndex:7];
    [encoder setFragmentSamplerState:(ibl?(_pendingEnvironmentSampler?:_environmentSampler):_emptyEnvironmentSampler) atIndex:7];
    BOOL paletteBound = NO;
    int blendMode = 0;
    uint32_t boundSamplers[5]={UINT32_MAX,UINT32_MAX,UINT32_MAX,UINT32_MAX,UINT32_MAX};
    const NSUInteger samplerUnits[5]={0,1,2,4,5};
    int32_t depthWrite = 1;
    const float *lastPose = NULL;
    size_t lastCount = 0;
    size_t receiverOrdinal = 0;
    BOOL skyDrawn=suffix;
    const size_t drawCount = mirror ? reflection->mirror_count : reflection ? reflection->main_count : world->draw_count;
    if(copyPass&&opaqueEnd>drawCount){[encoder endEncoding];if(error)*error=worldError(@"Invalid opaque scene-copy boundary");return NO;}
    size_t firstDraw=suffix?opaqueEnd:0,lastDraw=copyPass&&!suffix?opaqueEnd:drawCount;
    for (size_t ordinal = firstDraw; ordinal < lastDraw; ++ordinal) {
        size_t i = mirror ? egret_world3d_get_reflection_draw(decoder,ordinal) : ordinal;
        if (i >= world->draw_count) { [encoder endEncoding]; if (error) *error = worldError(@"Invalid mirror draw index"); return NO; }
        const EgretDraw3D *draw = &world->draws[i];
        int32_t shadowPolicy=egret_world3d_get_draw_shadow(decoder,i);
        if(shadowPolicy<0){[encoder endEncoding];if(error)*error=worldError(@"Missing shadow draw policy");return NO;}
        if(!mirror && (shadowPolicy&8))continue;
        params.shadowReceiver=(shadow||advancedShadow)&&(shadowPolicy&2)&&(!mirror||reflection->shadows);
        params.reflectionFactors = (vector_float2){0,0};
        if (!mirror && reflection) {
            while (receiverOrdinal < reflection->receiver_count) {
                const EgretReflectionReceiver3D *receiver = egret_world3d_get_reflection_receiver(decoder,receiverOrdinal);
                if (!receiver) { [encoder endEncoding]; if (error) *error = worldError(@"Missing reflection receiver"); return NO; }
                if (receiver->draw_index > i) break;
                ++receiverOrdinal;
                if (receiver->draw_index == i) { params.reflectionFactors = (vector_float2){receiver->strength,receiver->distortion}; break; }
            }
        }
        float opacity = 1;
        int32_t blend = (mixed || composable) ? egret_world3d_get_blend(decoder,i,&opacity) : 0;
        if (blend < 0) {
            [encoder endEncoding];
            if (error) *error = worldError(@"Missing World3D blend descriptor");
            return NO;
        }
        if(skyMode&&!skyDrawn&&blend){
            [self encodeSky:&sky mirror:mirror linear:linearPass water:water encoder:encoder];skyDrawn=YES;
            activePipeline=linearPass?_hdrPipeline:_pipeline;[encoder setRenderPipelineState:activePipeline];
            [encoder setDepthStencilState:depthWrite?_depthState:_blendDepthState];
        }
        params.alphaCutoff = 0;
        int32_t modes = composable ? egret_world3d_get_material_modes(decoder,i,&params.alphaCutoff) : 0;
        if (modes < 0) {
            [encoder endEncoding];
            if (error) *error = worldError(@"Missing composable World3D material descriptor");
            return NO;
        }
        params.materialModes = (uint32_t)modes;
        params.environment=(vector_float4){0,0,0,0};
        if(ibl){
            float strength=0;uint32_t flags=0;
            if(egret_world3d_get_ibl_material(decoder,i,&strength,&flags)){
                [encoder endEncoding];if(error)*error=worldError(@"Missing environment material descriptor");return NO;
            }
            params.environment=(vector_float4){ibl->scene_intensity*strength,(float)(environment.mipmapLevelCount-1),
                (flags&1)?1.0f:0.0f,0};
        }
        params.fogEnabled = light && egret_world3d_get_draw_fog(decoder,i) == 1;
        int nextBlend = blend ? ((modes & 4) ? 2 : 1) : 0;
        // Painter order is unchanged; authored source and blend mode both
        // participate in selecting the already prepared native pipeline.
        const EgretMetalHookDraw3D *hook=egret_world3d_get_metal_hook_draw(decoder,i);
        const EgretWaterDraw3D *waterRow=egret_world3d_get_water_draw(decoder,i);
        const EgretThinTransmissionDraw3D *thinRow=egret_world3d_get_thin_transmission_draw(decoder,i);
        if(waterRow&&(!waterActive||mirror||!suffix||!linearPass||hook||nextBlend)){
            [encoder endEncoding];if(error)*error=worldError(@"Invalid Metal built-in water draw policy");return NO;
        }
        if(thinRow&&(!copyPass||!suffix||hook||waterRow||nextBlend!=1||(mirror?!thinMirror:!thinMain))){
            [encoder endEncoding];if(error)*error=worldError(@"Invalid Metal thin glass draw policy");return NO;
        }
        id<MTLRenderPipelineState> selected=waterRow?_waterPipeline:thinRow?(mirror?_thinDirectPipeline:_thinHdrPipeline):hook?[self metalHookPipeline:hook index:(linearPass?3:0)+nextBlend error:error]:
            (linearPass?(nextBlend==2?_hdrAdditivePipeline:nextBlend==1?_hdrBlendPipeline:_hdrPipeline):
                (nextBlend==2?_additivePipeline:nextBlend==1?_blendPipeline:_pipeline));
        if(!selected){[encoder endEncoding];if(!hook&&error)*error=worldError(@"Missing authored Metal color hook");return NO;}
        if(selected!=activePipeline){[encoder setRenderPipelineState:selected];activePipeline=selected;}
        blendMode=nextBlend;
        if(hook){[encoder setVertexBytes:hook->uniforms length:sizeof(hook->uniforms) atIndex:5];
            [encoder setFragmentBytes:hook->uniforms length:sizeof(hook->uniforms) atIndex:5];}
        if(waterRow){
            WorldWaterParams wp={0};
            memcpy(&wp.view,water->view,sizeof(wp.view));memcpy(&wp.inverseProjection,water->inverse_projection,sizeof(wp.inverseProjection));
            wp.refraction=(vector_float4){waterRow->transmission,waterRow->ior,waterRow->thickness,waterRow->attenuation_distance};
            wp.attenuation=(vector_float4){waterRow->attenuation[0],waterRow->attenuation[1],waterRow->attenuation[2],waterRow->softness};
            memcpy(wp.uniforms,waterRow->uniforms,sizeof(wp.uniforms));
            [encoder setVertexBytes:&wp length:sizeof(wp) atIndex:5];[encoder setFragmentBytes:&wp length:sizeof(wp) atIndex:5];
            [encoder setFragmentTexture:_waterColor atIndex:8];[encoder setFragmentTexture:_waterDepth atIndex:9];
        }
        if(thinRow){
            id<MTLTexture> color=mirror?_mirrorSceneCopy:_waterColor;
            if(!color){[encoder endEncoding];if(error)*error=worldError(@"Missing exact physical thin scene copy");return NO;}
            vector_float4 thinParams={thinRow->transmission,(float)color.width,(float)color.height,0};
            [encoder setFragmentBytes:&thinParams length:sizeof(thinParams) atIndex:6];[encoder setFragmentTexture:color atIndex:8];
        }
        int32_t nextDepthWrite=egret_world3d_get_depth_write(decoder,i);
        if(nextDepthWrite<0){[encoder endEncoding];if(error)*error=worldError(@"Missing World3D depth-write descriptor");return NO;}
        if(nextDepthWrite!=depthWrite){
            depthWrite=nextDepthWrite;
            [encoder setDepthStencilState:(depthWrite ? _depthState : _blendDepthState)];
        }
        params.blendOpacity = blendMode ? opacity : -1;
        EgretMetalMesh *mesh = next[@(draw->geometry)];
        const EgretMaterial3D *m = egret_world3d_get_material(decoder,i);
        params.tint = m->vertex_colors;
        params.metalMap = m->metal_rough_page != 0;
        params.normalMap = m->normal_page != 0;
        params.normalScale = (vector_float2){m->normal_scale[0],m->normal_scale[1]};
        params.emissive = direction(m->emissive);
        const EgretSurfaceMaps3D *maps=egret_world3d_get_surface_maps(decoder,i);
        // Reset all fields for every draw, including legacy/no-map materials.
        // Map pages share the renderer's existing usage-specific texture table.
        uint32_t emissivePage=maps ? maps->emissive_page : 0;
        uint32_t occlusionPage=maps ? maps->occlusion_page : 0;
        params.emissiveMap=emissivePage!=0;
        params.occlusionMap=occlusionPage!=0;
        params.occlusionStrength=maps ? maps->occlusion_strength : 0;
        memcpy(&params.model,draw->world,sizeof(params.model));
        if(!worldSurfaceState(&params,decoder,i,billboardAxes)){
            [encoder endEncoding];if(error)*error=worldError(@"Missing camera basis for billboard draw");return NO;
        }
        params.albedoRoughness = direction(draw->albedo);
        params.albedoRoughness.w = draw->roughness;
        params.metallic = draw->metallic;
        params.stride = mesh.stride / sizeof(float);
        size_t jointCount = 0;
        const float *pose = mesh.stride == 68 ? egret_world3d_get_palette(decoder, i, &jointCount) : NULL;
        if (pose && (!jointCount || jointCount > 56)) {
            [encoder endEncoding];
            if (error) *error = worldError(@"Invalid World3D skeleton size");
            return NO;
        }
        params.skinned = (pose != NULL);
        const EgretInstance3D *group = egret_world3d_get_instances(decoder,i);
        EgretMetalInstances *instance = group ? nextInstances[@(group->group_id)] : nil;
        params.instanced = instance != nil;
        params.instanceColors = instance.colors != nil;
        [encoder setVertexBuffer:instance.matrices ?: _rigidPalette offset:0 atIndex:3];
        [encoder setVertexBuffer:instance.colors ?: _whiteInstanceColor offset:0 atIndex:4];
        // At most 3,584 bytes. Metal copies the inline data for this command buffer.
        // Rust keeps the pointer stable for this decode, so adjacent draws can share the binding.
        if (!paletteBound || pose != lastPose || jointCount != lastCount) {
            if (pose) [encoder setVertexBytes:pose length:jointCount*sizeof(matrix_float4x4) atIndex:2];
            else [encoder setVertexBuffer:_rigidPalette offset:0 atIndex:2];
            paletteBound = YES;
            lastPose = pose;
            lastCount = jointCount;
        }
        matrix_float3x3 basis = {params.model.columns[0].xyz,params.model.columns[1].xyz,params.model.columns[2].xyz};
        [encoder setFrontFacingWinding:(!params.skinned && simd_determinant(basis) < 0) ?
                MTLWindingClockwise : MTLWindingCounterClockwise];
        [encoder setCullMode:draw->double_sided ? MTLCullModeNone : MTLCullModeBack];
        [encoder setVertexBuffer:mesh.vertices offset:0 atIndex:0];
        [encoder setVertexBytes:&params length:sizeof(params) atIndex:1];
        [encoder setFragmentBytes:&params length:sizeof(params) atIndex:1];
        [encoder setFragmentTexture:pages[@(draw->page)] atIndex:0];
        [encoder setFragmentTexture:dataPages[@(m->metal_rough_page)] atIndex:1];
        [encoder setFragmentTexture:dataPages[@(m->normal_page)] atIndex:2];
        [encoder setFragmentTexture:pages[@(emissivePage)] atIndex:4];
        [encoder setFragmentTexture:dataPages[@(occlusionPage)] atIndex:5];
        const uint32_t *codes=egret_world3d_get_samplers(decoder,i);
        for(size_t lane=0;lane<5;lane++)if(codes[lane]!=boundSamplers[lane]){
            [encoder setFragmentSamplerState:_samplers[@(codes[lane])] atIndex:samplerUnits[lane]];
            boundSamplers[lane]=codes[lane];
        }
        if (instance) {
            [encoder drawIndexedPrimitives:MTLPrimitiveTypeTriangle indexCount:mesh.indices.length / sizeof(uint32_t)
                                 indexType:MTLIndexTypeUInt32 indexBuffer:mesh.indices indexBufferOffset:0
                               instanceCount:instance.count];
            ++instanceDraws;
        } else {
            [encoder drawIndexedPrimitives:MTLPrimitiveTypeTriangle indexCount:mesh.indices.length / sizeof(uint32_t)
                                 indexType:MTLIndexTypeUInt32 indexBuffer:mesh.indices indexBufferOffset:0];
        }
    }
    if(skyMode&&!skyDrawn)[self encodeSky:&sky mirror:mirror linear:linearPass water:water encoder:encoder];
    [encoder endEncoding];
    if(copyPass&&!suffix&&![self snapshotScene:command mirror:mirror water:!mirror&&waterActive error:error])return NO;
    }
    }
    if(post && ![self resolvePost:post depthPost:depthPost decoder:decoder target:target command:command error:error])return NO;
    _pendingMeshes = next;
    _pendingInstances = nextInstances;
    _pendingInstanceUploadBytes = instanceUpload;
    _pendingInstanceCopyBytes = instanceCopy;
    _pendingInstancedDrawCalls = instanceDraws;
    _pendingWireBytes = wireBytes;
    _pendingUploadBytes = uploadBytes;
    return YES;
}
@end
