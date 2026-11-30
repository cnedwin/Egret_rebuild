// SPDX-License-Identifier: Apache-2.0
#import "MetalProject2D.h"
#import <simd/simd.h>
#include <math.h>
#include <string.h>
#include <stddef.h>

_Static_assert(sizeof(EgretVertex2D)==20 && offsetof(EgretVertex2D,uv)==8 && offsetof(EgretVertex2D,color)==16,
               "Metal project vertex attribute identity");

MTLVertexDescriptor *EgretMetalQuadVertexDescriptor(void){
    // The Rust record is tightly packed; describe its exact attributes to
    // Metal rather than relying on shader-side packed aggregate loads.
    MTLVertexDescriptor *desc=[MTLVertexDescriptor vertexDescriptor];
    desc.attributes[0].format=MTLVertexFormatFloat2;desc.attributes[0].offset=offsetof(EgretVertex2D,position);desc.attributes[0].bufferIndex=0;
    desc.attributes[1].format=MTLVertexFormatFloat2;desc.attributes[1].offset=offsetof(EgretVertex2D,uv);desc.attributes[1].bufferIndex=0;
    desc.attributes[2].format=MTLVertexFormatUChar4Normalized;desc.attributes[2].offset=offsetof(EgretVertex2D,color);desc.attributes[2].bufferIndex=0;
    desc.layouts[0].stride=sizeof(EgretVertex2D);desc.layouts[0].stepFunction=MTLVertexStepFunctionPerVertex;desc.layouts[0].stepRate=1;
    return desc;
}

typedef struct {
    vector_float4 region;
    vector_int4 logicalTrim;
    float opacity;
    int32_t turn;
    uint32_t linearFilter,codedOutput;
    vector_float2 pageSize,reserved;
} ProjectDraw;
_Static_assert(sizeof(ProjectDraw)==64,"Metal project sample parameter layout");

typedef struct {
    int32_t operation, radius, dx, dy;
    uint32_t hasMatrix, hasGlow, inner, knockout, outline, glowRGB;
    float strength, alpha, matrix[20];
    uint32_t hasMask;
    float maskInverse[6], maskRect[4], logicalScale[2];
} FilterParams;

_Static_assert(sizeof(EgretDarkColor2D)==12&&sizeof(EgretMaterialTint2D)==28,"Metal two-color lane ABI");
enum { MaxAffineClips=8 };
typedef struct {
    uint32_t count;
    float logicalScale[2];
    EgretAffineClip2D clips[MaxAffineClips];
} ClipParams;
_Static_assert(sizeof(ClipParams)==332,"Metal affine clip uniform block layout");

typedef struct {vector_float4 rectangle,bounds,multiply,add;vector_float2 viewport;uint32_t hasEffect,reserved;vector_float2 sourceSize,padding;} LayerParams;
_Static_assert(sizeof(LayerParams)==96 && sizeof(EgretLayerPlacement2D)==72,"Metal retained layer uniform layout");

enum { Normal, Add, Multiply, Screen, Replace };
enum { BlurHorizontal, BlurVertical, SpreadHorizontal, Composite };

static BOOL fail(NSError **error, NSString *reason) {
    if (error) *error = [NSError errorWithDomain:@"EgretMetal2D" code:1 userInfo:@{NSLocalizedDescriptionKey:reason}];
    return NO;
}

static double linear(uint8_t code) {
    double c = code / 255.0;
    return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
}

static MTLScissorRect scissor(const uint32_t s[4]) {
    return (MTLScissorRect){s[0],s[1],s[2],s[3]};
}

// The borrowed table belongs only to this decoded frame. Metal copies the
// fixed uniform image into the command; no decoder pointer survives encoding.
static BOOL copyClips(ClipParams *out,const EgretAffineClip2D *clips,size_t count,
                     const float logicalSize[2],id<MTLTexture> target) {
    memset(out,0,sizeof(*out));
    if(count>MaxAffineClips||(!clips&&count)||!target.width||!target.height)return NO;
    out->count=(uint32_t)count;
    if(count){
        out->logicalScale[0]=logicalSize[0]/target.width;
        out->logicalScale[1]=logicalSize[1]/target.height;
        memcpy(out->clips,clips,count*sizeof(*clips));
    }
    return YES;
}

static id<MTLRenderCommandEncoder> begin(id<MTLCommandBuffer> command, id<MTLTexture> target,
                                          MTLLoadAction load, MTLClearColor clear) {
    MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
    pass.colorAttachments[0].texture = target;
    pass.colorAttachments[0].loadAction = load;
    pass.colorAttachments[0].storeAction = MTLStoreActionStore;
    pass.colorAttachments[0].clearColor = clear;
    id<MTLRenderCommandEncoder> encoder=[command renderCommandEncoderWithDescriptor:pass];
    [encoder setViewport:(MTLViewport){0,0,target.width,target.height,0,1}];
    return encoder;
}

static id<MTLRenderPipelineState> pipelineWithFormat(id<MTLDevice> device, id<MTLLibrary> lib,
                                           NSString *vertex, NSString *fragment, int blend, MTLPixelFormat format,NSError **error) {
    MTLRenderPipelineDescriptor *desc = [MTLRenderPipelineDescriptor new];
    desc.vertexFunction = [lib newFunctionWithName:vertex];
    desc.fragmentFunction = [lib newFunctionWithName:fragment];
    if (!desc.vertexFunction || !desc.fragmentFunction) { fail(error,@"Missing project shader function"); return nil; }
    if([vertex isEqualToString:@"quadVertex"]||[vertex isEqualToString:@"projectVertex"]||[vertex isEqualToString:@"projectTintVertex"])
        desc.vertexDescriptor=EgretMetalQuadVertexDescriptor();
    MTLRenderPipelineColorAttachmentDescriptor *color = desc.colorAttachments[0];
    color.pixelFormat = format;
    color.blendingEnabled = blend != Replace;
    color.sourceRGBBlendFactor = blend == Multiply ? MTLBlendFactorDestinationColor : MTLBlendFactorOne;
    color.sourceAlphaBlendFactor = MTLBlendFactorOne;
    color.destinationRGBBlendFactor = color.destinationAlphaBlendFactor =
        blend == Add ? MTLBlendFactorOne : MTLBlendFactorOneMinusSourceAlpha;
    if (blend == Screen) color.destinationRGBBlendFactor = MTLBlendFactorOneMinusSourceColor;
    return [device newRenderPipelineStateWithDescriptor:desc error:error];
}

static id<MTLRenderPipelineState> pipeline(id<MTLDevice> device,id<MTLLibrary> library,NSString *vertex,NSString *fragment,int blend,NSError **error){
    return pipelineWithFormat(device,library,vertex,fragment,blend,MTLPixelFormatBGRA8Unorm_sRGB,error);
}

@interface MetalProject2D ()
- (BOOL)encode:(const EgretProjectFrame2D *)scene decoder:(const EgretFrame2D *)decoder target:(id<MTLTexture>)target
    loadExistingColor:(BOOL)loadExistingColor command:(id<MTLCommandBuffer>)command
    pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages layerTextures:(NSArray<id<MTLTexture>> *)layers
    layerPlacements:(const EgretLayerPlacement2D *)placements layerCount:(size_t)count codedOutput:(BOOL)coded error:(NSError **)error;
@end
@implementation MetalProject2D {
    id<MTLDevice> _device;
    id<MTLLibrary> _library;
    id<MTLBuffer> _premultipliedCodes;
    id<MTLRenderPipelineState> _draw[4], _tintDraw[4], _filter, _composite, _layers,_codedDraw;
    NSMutableArray<id<MTLTexture>> *_planes;
}

- (instancetype)initWithDevice:(id<MTLDevice>)device library:(id<MTLLibrary>)library error:(NSError **)error {
    if (!(self = [super init])) return nil;
    _device = device; _library = library;
    _premultipliedCodes = [device newBufferWithBytes:egret_frame2d_premultiplied_codes() length:256*256
                                             options:MTLResourceStorageModeShared];
    if (!_premultipliedCodes) { fail(error,@"Cannot allocate the project color table"); return nil; }
    for (int blend=Normal; blend<=Multiply; ++blend) {
        _draw[blend] = pipeline(device,library,@"projectVertex",@"projectFragment",blend,error);
        if (!_draw[blend]) return nil;
    }
    _filter = pipeline(device,library,@"filterVertex",@"filterFragment",Replace,error);
    if (!_filter) return nil;
    _composite = pipeline(device,library,@"filterVertex",@"filterFragment",Normal,error);
    if (!_composite) return nil;
    _planes = [NSMutableArray new];
    return self;
}

- (void)releaseTargets { [_planes removeAllObjects]; }

- (void)trimPlanes:(NSUInteger)count target:(id<MTLTexture>)target {
    // Trim the CPU-owned cache before the world acquires any new targets.
    // Earlier submitted command buffers retain their own attachments in flight.
    id<MTLTexture> first = _planes.firstObject;
    if (first && (first.width != target.width || first.height != target.height)) [self releaseTargets];
    while (_planes.count > count) [_planes removeLastObject];
}

- (BOOL)preparePlanes:(NSUInteger)count target:(id<MTLTexture>)target error:(NSError **)error {
    [self trimPlanes:count target:target];
    if (_planes.count == count) return YES;
    MTLTextureDescriptor *desc = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:target.width height:target.height mipmapped:NO];
    desc.usage = MTLTextureUsageRenderTarget | MTLTextureUsageShaderRead;
    desc.storageMode = MTLStorageModePrivate;
    while (_planes.count < count) {
        id<MTLTexture> plane = [_device newTextureWithDescriptor:desc];
        if (!plane) { [self releaseTargets]; return fail(error,@"Cannot allocate isolated effect targets"); }
        [_planes addObject:plane];
    }
    return YES;
}

- (void)filter:(FilterParams *)p radius:(int)radius operation:(int)op source:(id<MTLTexture>)source
        spread:(id<MTLTexture>)spread mask:(id<MTLTexture>)mask
         clips:(const ClipParams *)clips encoder:(id<MTLRenderCommandEncoder>)encoder {
    p->radius = radius;
    p->operation = op;
    [encoder setRenderPipelineState:op == Composite ? _composite : _filter];
    [encoder setFragmentTexture:source atIndex:0];
    [encoder setFragmentTexture:spread atIndex:1];
    // A real texture is bound even for intermediate passes and unmasked groups.
    [encoder setFragmentTexture:mask ?: source atIndex:2];
    [encoder setFragmentBytes:p length:sizeof(*p) atIndex:0];
    // Intermediate blur/spread passes must see every source texel. Only
    // final group composition receives the group's own affine clip stack.
    ClipParams noClips={0};
    [encoder setFragmentBytes:clips?:&noClips length:sizeof(ClipParams) atIndex:2];
    [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
}

- (BOOL)apply:(int)op params:(FilterParams *)p radius:(int)radius from:(id<MTLTexture>)source
           to:(id<MTLTexture>)target command:(id<MTLCommandBuffer>)command {
    id<MTLRenderCommandEncoder> encoder = begin(command,target,MTLLoadActionDontCare,(MTLClearColor){0});
    if (!encoder) return NO;
    [self filter:p radius:radius operation:op source:source spread:source mask:nil clips:NULL encoder:encoder];
    [encoder endEncoding];
    return YES;
}

- (id<MTLRenderCommandEncoder>)exitGroup:(const EgretEffect2D *)effect mask:(const EgretEffectMask2D *)mask
                             maskTexture:(id<MTLTexture>)maskTexture logicalSize:(const float *)logicalSize
                                   clips:(const ClipParams *)clips
                                   depth:(NSUInteger)depth parent:(id<MTLTexture>)parent command:(id<MTLCommandBuffer>)command {
    // After exit, the next deeper slot is free. Reuse it for each complete scratch pass.
    if (!effect->scissor[2] || !effect->scissor[3])
        return begin(command,parent,MTLLoadActionLoad,(MTLClearColor){0});
    FilterParams p = {.dx=effect->shift[0], .dy=effect->shift[1], .hasMatrix=effect->has_matrix,
        .hasGlow=effect->has_glow, .inner=effect->inner, .knockout=effect->knockout, .outline=effect->outline,
        .glowRGB=effect->glow_rgb, .strength=effect->strength, .alpha=effect->alpha};
    memcpy(p.matrix,effect->matrix,sizeof(p.matrix));
    if(mask){
        p.hasMask=1;
        memcpy(p.maskInverse,mask->inverse,sizeof(p.maskInverse));
        memcpy(p.maskRect,mask->rect,sizeof(p.maskRect));
        p.logicalScale[0]=logicalSize[0]/parent.width;
        p.logicalScale[1]=logicalSize[1]/parent.height;
    }
    id<MTLTexture> source = _planes[depth], spread = source;
    if (effect->blur_radius[0] || effect->blur_radius[1]) {
        id<MTLTexture> scratch = _planes[depth+1];
        if (![self apply:BlurHorizontal params:&p radius:effect->blur_radius[0] from:source to:scratch command:command] ||
            ![self apply:BlurVertical params:&p radius:effect->blur_radius[1] from:scratch to:source command:command])
            return nil;
    }
    if (effect->has_glow) {
        spread = _planes[depth+1];
        if (![self apply:SpreadHorizontal params:&p radius:effect->spread_radius[0] from:source to:spread command:command])
            return nil;
    }
    id<MTLRenderCommandEncoder> encoder = begin(command,parent,MTLLoadActionLoad,(MTLClearColor){0});
    if (encoder) {
        [encoder setScissorRect:scissor(effect->scissor)];
        [self filter:&p radius:effect->spread_radius[1] operation:Composite source:source spread:spread mask:maskTexture clips:clips encoder:encoder];
    }
    return encoder;
}

- (BOOL)encode:(const EgretProjectFrame2D *)scene decoder:(const EgretFrame2D *)decoder target:(id<MTLTexture>)target
    loadExistingColor:(BOOL)loadExistingColor command:(id<MTLCommandBuffer>)command
    pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages error:(NSError **)error {
    return [self encode:scene decoder:decoder target:target loadExistingColor:loadExistingColor command:command
          pages:pages layerTextures:nil layerPlacements:NULL layerCount:0 error:error];
}
- (BOOL)encode:(const EgretProjectFrame2D *)scene decoder:(const EgretFrame2D *)decoder target:(id<MTLTexture>)target
    loadExistingColor:(BOOL)loadExistingColor command:(id<MTLCommandBuffer>)command
    pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages layerTextures:(NSArray<id<MTLTexture>> *)layers
    layerPlacements:(const EgretLayerPlacement2D *)placements layerCount:(size_t)count error:(NSError **)error {
    return [self encode:scene decoder:decoder target:target loadExistingColor:loadExistingColor command:command pages:pages
        layerTextures:layers layerPlacements:placements layerCount:count codedOutput:NO error:error];
}
- (BOOL)encodeCoded:(const EgretProjectFrame2D *)scene decoder:(const EgretFrame2D *)decoder target:(id<MTLTexture>)target
    command:(id<MTLCommandBuffer>)command pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages error:(NSError **)error {
    return [self encode:scene decoder:decoder target:target loadExistingColor:NO command:command pages:pages
        layerTextures:nil layerPlacements:NULL layerCount:0 codedOutput:YES error:error];
}
- (BOOL)encode:(const EgretProjectFrame2D *)scene decoder:(const EgretFrame2D *)decoder target:(id<MTLTexture>)target
    loadExistingColor:(BOOL)loadExistingColor command:(id<MTLCommandBuffer>)command
    pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages layerTextures:(NSArray<id<MTLTexture>> *)layers
    layerPlacements:(const EgretLayerPlacement2D *)placements layerCount:(size_t)count codedOutput:(BOOL)coded error:(NSError **)error {
    if(coded){
        if(count||loadExistingColor||scene->effect_count||scene->auxiliary_count||target.pixelFormat!=MTLPixelFormatBGRA8Unorm)
            return fail(error,@"Invalid native coded UI target");
        if(!_codedDraw)_codedDraw=pipelineWithFormat(_device,_library,@"projectVertex",@"projectFragment",Normal,MTLPixelFormatBGRA8Unorm,error);
        if(!_codedDraw)return NO;
    }
    if(count){
        if((loadExistingColor&&scene->clear_rgba[3]!=0)||!placements||count!=layers.count||count>512)return fail(error,@"Invalid retained layer placements");
        if(!_layers)_layers=pipeline(_device,_library,@"retainedLayerVertex",@"retainedLayerFragment",Normal,error);
        if(!_layers)return NO;
    }
    if (![self preparePlanes:scene->auxiliary_count target:target error:error]) return NO;
    size_t darkCount=0;
    const EgretDarkColor2D *darkSource=egret_frame2d_get_vertex_darks(decoder,&darkCount);
    if(darkSource&&darkCount!=scene->vertex_count)return fail(error,@"Invalid decoded vertex dark lane");
    uint32_t tintModes=egret_frame2d_project_tint_modes(decoder);
    BOOL twoColor=(tintModes&2)!=0,hasScreen=(tintModes&1)!=0;
    // Keep old neutral Metal pipelines unchanged. Compile only the new
    // explicitly used mode(s), before submitting any project render pass.
    if(twoColor){
        for(int blend=Normal;blend<=(hasScreen?Screen:Multiply);++blend){
            if(!_tintDraw[blend])_tintDraw[blend]=pipeline(_device,_library,@"projectTintVertex",@"projectTintFragment",blend,error);
            if(!_tintDraw[blend])return NO;
        }
    }else if(hasScreen&&!_draw[Screen]){
        _draw[Screen]=pipeline(_device,_library,@"projectVertex",@"projectFragment",Screen,error);
        if(!_draw[Screen])return NO;
    }
    id<MTLBuffer> vertices = nil, indices = nil, lights = nil,darks=nil;
    if(darkSource)darks=[_device newBufferWithBytes:darkSource length:darkCount*sizeof(*darkSource) options:MTLResourceStorageModeShared];
    if(darkSource&&!darks)return fail(error,@"Cannot allocate project vertex dark colors");
    if (scene->vertex_count) vertices = [_device newBufferWithBytes:scene->vertices
        length:scene->vertex_count*sizeof(*scene->vertices) options:MTLResourceStorageModeShared];
    if (scene->index_count) indices = [_device newBufferWithBytes:scene->indices
        length:scene->index_count*sizeof(*scene->indices) options:MTLResourceStorageModeShared];
    if (scene->lights) lights = [_device newBufferWithBytes:scene->lights
        length:scene->vertex_count*sizeof(*scene->lights) options:MTLResourceStorageModeShared];
    if ((scene->vertex_count && !vertices) || (scene->index_count && !indices) || (scene->lights && !lights))
        return fail(error,@"Cannot allocate project geometry");
    double alpha=scene->clear_rgba[3]/255.0;
    MTLClearColor clear = coded?MTLClearColorMake(scene->clear_rgba[0]/255.0*alpha,scene->clear_rgba[1]/255.0*alpha,
        scene->clear_rgba[2]/255.0*alpha,alpha):
        MTLClearColorMake(linear(scene->clear_rgba[0])*alpha,linear(scene->clear_rgba[1])*alpha,linear(scene->clear_rgba[2])*alpha,alpha);
    id<MTLRenderCommandEncoder> encoder = begin(command,target,loadExistingColor ? MTLLoadActionLoad : MTLLoadActionClear,clear);
    if(count&&encoder){
        [encoder setRenderPipelineState:_layers];
        [encoder setScissorRect:(MTLScissorRect){0,0,target.width,target.height}];
        for(size_t i=0;i<count;i++){
            const EgretLayerPlacement2D *row=&placements[i];
            id<MTLTexture> texture=layers[i];
            LayerParams p={.viewport={(float)target.width,(float)target.height},.hasEffect=row->has_effect,
                .sourceSize={(float)texture.width,(float)texture.height}};
            memcpy(&p.rectangle,row->rectangle,sizeof(row->rectangle));
            memcpy(&p.bounds,row->edges,sizeof(row->edges));
            memcpy(&p.multiply,row->multiply,sizeof(row->multiply));
            memcpy(&p.add,row->add,sizeof(row->add));
            [encoder setVertexBytes:&p length:sizeof(p) atIndex:0];
            [encoder setFragmentBytes:&p length:sizeof(p) atIndex:0];
            [encoder setFragmentTexture:texture atIndex:0];
            [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:6];
        }
    }
    NSUInteger depth = 0;
    BOOL bindGeometry = YES;
    const EgretAffineClip2D *lastClips=NULL;
    size_t lastClipCount=SIZE_MAX;
    for (size_t i=0; encoder && i<scene->command_count; ++i) {
        const EgretCommand2D *draw = &scene->commands[i];
        if (draw->kind == EGRET_2D_ENTER || draw->kind == EGRET_2D_EXIT) {
            [encoder endEncoding];
            if (draw->kind == EGRET_2D_ENTER) {
                encoder = begin(command,_planes[depth++],MTLLoadActionClear,(MTLClearColor){0});
            } else {
                --depth;
                id<MTLTexture> parent = depth ? _planes[depth-1] : target;
                const EgretEffectMask2D *mask=egret_frame2d_get_effect_mask(decoder,draw->first);
                id<MTLTexture> maskTexture=mask?pages[@(mask->page)]:nil;
                if(mask && !maskTexture)return fail(error,@"Missing resident effect mask page");
                size_t count=0;
                const EgretAffineClip2D *source=egret_frame2d_get_effect_clips(decoder,draw->first,&count);
                ClipParams clips;
                if(!copyClips(&clips,source,count,scene->logical_size,parent))
                    return fail(error,@"Invalid decoded effect affine clips");
                encoder = [self exitGroup:&scene->effects[draw->first] mask:mask maskTexture:maskTexture
                              logicalSize:scene->logical_size clips:&clips depth:depth parent:parent command:command];
            }
            bindGeometry = YES;
            lastClips=NULL;lastClipCount=SIZE_MAX;
            continue;
        }
        if (!draw->scissor[2] || !draw->scissor[3]) continue;
        if (bindGeometry) {
            uint32_t lit = lights != nil;
            [encoder setVertexBuffer:vertices offset:0 atIndex:0];
            [encoder setVertexBytes:scene->logical_size length:sizeof(scene->logical_size) atIndex:1];
            if (lights) [encoder setVertexBuffer:lights offset:0 atIndex:2];
            else {
                vector_float4 white = {1,1,1,1};
                [encoder setVertexBytes:&white length:sizeof(white) atIndex:2];
            }
            [encoder setVertexBytes:&lit length:sizeof(lit) atIndex:3];
            if(twoColor){
                uint32_t hasDark=darks!=nil;
                if(darks)[encoder setVertexBuffer:darks offset:0 atIndex:4];
                else{
                    const EgretDarkColor2D zero={{0,0,0}};
                    [encoder setVertexBytes:&zero length:sizeof(zero) atIndex:4];
                }
                [encoder setVertexBytes:&hasDark length:sizeof(hasDark) atIndex:5];
            }
            [encoder setFragmentBuffer:_premultipliedCodes offset:0 atIndex:1];
            bindGeometry = NO;
        }
        int blend = draw->policy & EGRET_2D_SCREEN ? Screen : (draw->policy & EGRET_2D_MULTIPLY ? Multiply : (draw->policy & EGRET_2D_ADD ? Add : Normal));
        if(coded&&(draw->policy&~EGRET_2D_LINEAR)){[encoder endEncoding];return fail(error,@"Coded UI only admits normal source-over");}
        [encoder setRenderPipelineState:coded?_codedDraw:(twoColor?_tintDraw[blend]:_draw[blend])];
        if(twoColor){
            const EgretMaterialTint2D neutral={{1,1,1,1},{0,0,0}};
            const EgretMaterialTint2D *tint=egret_frame2d_get_command_tint(decoder,i);
            [encoder setFragmentBytes:tint?:&neutral length:sizeof(neutral) atIndex:3];
        }
        [encoder setScissorRect:scissor(draw->scissor)];
        id<MTLTexture> page=pages[@(draw->page)];
        if(!page){[encoder endEncoding];return fail(error,@"Missing resident project page");}
        ProjectDraw p = {.opacity=draw->opacity, .turn=draw->turn, .linearFilter=draw->policy & EGRET_2D_LINEAR,.codedOutput=coded?1u:0u,
            .pageSize={(float)page.width,(float)page.height}};
        memcpy(&p.region,draw->region,sizeof(p.region));
        memcpy(&p.logicalTrim,draw->logical_trim,sizeof(p.logicalTrim));
        [encoder setFragmentTexture:page atIndex:0];
        [encoder setFragmentBytes:&p length:sizeof(p) atIndex:0];
        size_t clipCount=0;
        const EgretAffineClip2D *clipSet=egret_frame2d_get_command_clips(decoder,i,&clipCount);
        // Axis-only frames bind a zero stack once per render pass. Adjacent
        // draws sharing one immutable EGR7 set reuse the same uniform binding.
        if(clipSet!=lastClips||clipCount!=lastClipCount){
            ClipParams clips;
            if(!copyClips(&clips,clipSet,clipCount,scene->logical_size,target)){
                [encoder endEncoding];return fail(error,@"Invalid decoded draw affine clips");
            }
            [encoder setFragmentBytes:&clips length:sizeof(clips) atIndex:2];
            lastClips=clipSet;lastClipCount=clipCount;
        }
        if (draw->kind == EGRET_2D_INDEXED)
            [encoder drawIndexedPrimitives:MTLPrimitiveTypeTriangle indexCount:draw->count indexType:MTLIndexTypeUInt32
                             indexBuffer:indices indexBufferOffset:draw->first*sizeof(uint32_t)];
        else [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:draw->first vertexCount:draw->count];
    }
    if (!encoder) return fail(error,@"Cannot encode project render pass");
    [encoder endEncoding];
    return YES;
}
@end
