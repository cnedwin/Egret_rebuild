// SPDX-License-Identifier: Apache-2.0
#import "MetalProject2D.h"
#import "FrameBuffers.h"
#import "MetalShaders2D.h"
#import <simd/simd.h>
#include <math.h>
#include <string.h>

typedef struct {
    vector_float4 region;
    vector_int4 logicalTrim;
    float opacity;
    int32_t turn;
    uint32_t linearFilter,codedOutput;
} ProjectDraw;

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

typedef struct {vector_float4 rectangle,bounds,multiply,add;vector_float2 viewport;uint32_t hasEffect,reserved;} LayerParams;
_Static_assert(sizeof(LayerParams)==80 && sizeof(EgretLayerPlacement2D)==72,"Metal retained layer uniform layout");

// What the template of a custom shader is told of a draw or a filter.
typedef struct {
    float logical[2], physical[2], time;
    uint32_t flags, row, pad;
    float bounds[4];
} ShaderFrame;
_Static_assert(sizeof(ShaderFrame)==48 && sizeof(EgretShaderVertex2D)==84,"Metal custom shader layout");

// In the order in which the scene counts the blends of custom shaders.
enum { Normal, Add, Multiply, Screen, Erase, Replace };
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
    return [command renderCommandEncoderWithDescriptor:pass];
}

static id<MTLRenderPipelineState> pipelineWithFormat(id<MTLDevice> device, id<MTLLibrary> lib,
                                           NSString *vertex, NSString *fragment, int blend, MTLPixelFormat format,NSError **error) {
    MTLRenderPipelineDescriptor *desc = [MTLRenderPipelineDescriptor new];
    desc.vertexFunction = [lib newFunctionWithName:vertex];
    desc.fragmentFunction = [lib newFunctionWithName:fragment];
    if (!desc.vertexFunction || !desc.fragmentFunction) { fail(error,@"Missing project shader function"); return nil; }
    MTLRenderPipelineColorAttachmentDescriptor *color = desc.colorAttachments[0];
    color.pixelFormat = format;
    color.blendingEnabled = blend != Replace;
    color.sourceRGBBlendFactor = blend == Multiply ? MTLBlendFactorDestinationColor : MTLBlendFactorOne;
    color.sourceAlphaBlendFactor = MTLBlendFactorOne;
    color.destinationRGBBlendFactor = color.destinationAlphaBlendFactor =
        blend == Add ? MTLBlendFactorOne : MTLBlendFactorOneMinusSourceAlpha;
    if (blend == Screen) color.destinationRGBBlendFactor = MTLBlendFactorOneMinusSourceColor;
    // Leaves the plane of a group with less of what it holds, colour and alpha alike.
    if (blend == Erase) color.sourceRGBBlendFactor = color.sourceAlphaBlendFactor = MTLBlendFactorZero;
    return [device newRenderPipelineStateWithDescriptor:desc error:error];
}

static id<MTLRenderPipelineState> pipeline(id<MTLDevice> device,id<MTLLibrary> library,NSString *vertex,NSString *fragment,int blend,NSError **error){
    return pipelineWithFormat(device,library,vertex,fragment,blend,MTLPixelFormatBGRA8Unorm_sRGB,error);
}

id<MTLRenderPipelineState> EgretShaderPipeline2D(id<MTLDevice> device,id<MTLLibrary> library,BOOL filters,uint32_t blend,NSError **error){
    return pipeline(device,library,filters?@"s2dFilterVertex":@"s2dDrawVertex",filters?@"s2dFilterFragment":@"s2dDrawFragment",(int)blend,error);
}

static NSUInteger alignLane(NSUInteger length) { return (length+255)&~(NSUInteger)255; }

@interface MetalProject2D ()
- (BOOL)encode:(const EgretProjectFrame2D *)scene decoder:(const EgretFrame2D *)decoder target:(id<MTLTexture>)target
    loadExistingColor:(BOOL)loadExistingColor command:(id<MTLCommandBuffer>)command
    pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages layerTextures:(NSArray<id<MTLTexture>> *)layers
    layerPlacements:(const EgretLayerPlacement2D *)placements layerCount:(size_t)count codedOutput:(BOOL)coded error:(NSError **)error;
@end
@implementation MetalProject2D {
    EgretFrameBuffers *_buffers;
    id<MTLDevice> _device;
    id<MTLLibrary> _library;
    id<MTLBuffer> _premultipliedCodes;
    id<MTLRenderPipelineState> _draw[5], _tintDraw[5], _filter, _composite, _layers,_codedDraw;
    NSMutableArray<id<MTLTexture>> *_planes;
    // What is drawn already, as a custom shader reads it.
    id<MTLTexture> _screen;
    BOOL _isCopied;
}

- (instancetype)initWithDevice:(id<MTLDevice>)device library:(id<MTLLibrary>)library buffers:(EgretFrameBuffers *)buffers error:(NSError **)error {
    if (!(self = [super init])) return nil;
    _buffers = buffers;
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

- (void)releaseTargets { [_planes removeAllObjects]; _screen = nil; }

- (void)trimPlanes:(NSUInteger)count target:(id<MTLTexture>)target {
    // Trim the CPU-owned cache before the world acquires any new targets.
    // Earlier submitted command buffers retain their own attachments in flight.
    id<MTLTexture> first = _planes.firstObject;
    if (first && (first.width != target.width || first.height != target.height)) [self releaseTargets];
    while (_planes.count > count) [_planes removeLastObject];
}

- (BOOL)preparePlanes:(NSUInteger)count screen:(BOOL)screen target:(id<MTLTexture>)target error:(NSError **)error {
    [self trimPlanes:count target:target];
    if (!screen || _screen.width != target.width || _screen.height != target.height) _screen = nil;
    if (_planes.count == count && (_screen != nil) == screen) return YES;
    MTLTextureDescriptor *desc = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:target.width height:target.height mipmapped:NO];
    desc.usage = MTLTextureUsageRenderTarget | MTLTextureUsageShaderRead;
    desc.storageMode = MTLStorageModePrivate;
    while (_planes.count < count) {
        id<MTLTexture> plane = [_device newTextureWithDescriptor:desc];
        if (!plane) { [self releaseTargets]; return fail(error,@"Cannot allocate isolated effect targets"); }
        [_planes addObject:plane];
    }
    if (screen && !_screen) {
        desc.usage = MTLTextureUsageShaderRead;
        _screen = [_device newTextureWithDescriptor:desc];
        if (!_screen) { [self releaseTargets]; return fail(error,@"Cannot allocate the screen of a shader"); }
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

// Copies what is drawn on a target or a plane. A surface that allows no copies has none.
- (void)copyScreen:(id<MTLTexture>)from command:(id<MTLCommandBuffer>)command {
    _isCopied = NO;
    if (!_screen || from.framebufferOnly) return;
    id<MTLBlitCommandEncoder> blit = [command blitCommandEncoder];
    [blit copyFromTexture:from sourceSlice:0 sourceLevel:0 sourceOrigin:MTLOriginMake(0,0,0)
        sourceSize:MTLSizeMake(_screen.width,_screen.height,1) toTexture:_screen destinationSlice:0 destinationLevel:0
        destinationOrigin:MTLOriginMake(0,0,0)];
    [blit endEncoding];
    _isCopied = blit != nil;
}
// Binds what a custom shader reads beside its vertices and its clips. NO for a picture that is not there.
- (BOOL)bindShader:(const EgretShaderUse2D *)use frame:(const EgretShaderFrame2D *)frame linear:(BOOL)linearFilter
        source:(id<MTLTexture>)source rows:(id<MTLBuffer>)rows at:(NSUInteger)at logicalSize:(const float *)logicalSize target:(id<MTLTexture>)target
         pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages encoder:(id<MTLRenderCommandEncoder>)encoder {
    ShaderFrame p = {.logical={logicalSize[0],logicalSize[1]}, .physical={target.width,target.height}, .time=frame->time,
        .flags=use->flags | (linearFilter ? 16u : 0u), .row=use->row};
    memcpy(p.bounds,use->bounds,sizeof(p.bounds));
    [encoder setVertexBytes:&p length:sizeof(p) atIndex:1];
    [encoder setFragmentBytes:&p length:sizeof(p) atIndex:1];
    [encoder setVertexBuffer:rows offset:at+use->window*sizeof(*frame->vectors) atIndex:2];
    [encoder setFragmentBuffer:rows offset:at+use->window*sizeof(*frame->vectors) atIndex:2];
    [encoder setVertexTexture:source atIndex:0];
    [encoder setFragmentTexture:source atIndex:0];
    for (NSUInteger i = 0; i < 4; i++) {
        id<MTLTexture> extra = pages[@(use->textures[i])];
        if (!extra) return NO;
        [encoder setFragmentTexture:extra atIndex:1+i];
    }
    [encoder setFragmentTexture:_screen ?: pages[@0] atIndex:5];
    return source != nil;
}
// Runs the filters of a group one after the other over its plane, which each replaces.
- (BOOL)runFilters:(const EgretShaderUse2D *)uses count:(size_t)count shown:(BOOL)isShown frame:(const EgretShaderFrame2D *)frame depth:(NSUInteger)depth
            parent:(id<MTLTexture>)parent rows:(id<MTLBuffer>)rows at:(NSUInteger)at logicalSize:(const float *)logicalSize
             pages:(NSDictionary<NSNumber *,id<MTLTexture>> *)pages command:(id<MTLCommandBuffer>)command {
    for (size_t i = 0; i < count; i++) {
        const EgretShaderProgram2D *program = &frame->programs[uses[i].program];
        // A filter sees what is behind its group. Draws after it may read that copy too.
        if (uses[i].copies) [self copyScreen:parent command:command];
        // Without its program, or without what it reads, the group stays as it was before this filter.
        id<MTLRenderPipelineState> state = [_shaders pipelineFor:program->number blend:EgretShaderFilter2D];
        if (!state || !isShown || ((program->flags & EGRET_SHADER_SCREEN) && !_isCopied)) continue;
        if (depth+1 >= _planes.count) return NO;
        id<MTLTexture> to = _planes[depth+1];
        id<MTLRenderCommandEncoder> encoder = begin(command,to,MTLLoadActionClear,(MTLClearColor){0});
        [encoder setRenderPipelineState:state];
        BOOL bound = [self bindShader:&uses[i] frame:frame linear:YES source:_planes[depth] rows:rows at:at logicalSize:logicalSize
            target:to pages:pages encoder:encoder];
        if (bound) [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:6];
        [encoder endEncoding];
        if (!encoder || !bound) return NO;
        [_planes exchangeObjectAtIndex:depth withObjectAtIndex:depth+1];
    }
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
    // EGR9: vertices, indices and parameters of the draws with custom shaders have a lane of their own.
    const EgretShaderFrame2D *shaderFrame=egret_frame2d_get_shader_frame(decoder);
    if(shaderFrame&&coded)return fail(error,@"Coded UI has no custom shaders");
    if (![self preparePlanes:scene->auxiliary_count screen:shaderFrame&&shaderFrame->reads_screen target:target error:error]) return NO;
    id<MTLBuffer> shaderLanes=nil;
    NSUInteger shaderIndices=0,shaderRows=0;
    if(shaderFrame){
        const NSUInteger vertexBytes=shaderFrame->vertex_count*sizeof(*shaderFrame->vertices);
        const NSUInteger indexBytes=shaderFrame->index_count*sizeof(*shaderFrame->indices);
        const NSUInteger rowBytes=shaderFrame->vector_count*sizeof(*shaderFrame->vectors);
        shaderIndices=alignLane(vertexBytes);
        shaderRows=alignLane(shaderIndices+indexBytes);
        // A program without parameters has a row to bind too.
        shaderLanes=[_buffers reserveUpload:shaderRows+MAX(rowBytes,(NSUInteger)256) command:command];
        if(!shaderLanes)return fail(error,@"Cannot allocate the parameters of custom shaders");
        uint8_t *lanes=shaderLanes.contents;
        if(vertexBytes)memcpy(lanes,shaderFrame->vertices,vertexBytes);
        if(indexBytes)memcpy(lanes+shaderIndices,shaderFrame->indices,indexBytes);
        if(rowBytes)memcpy(lanes+shaderRows,shaderFrame->vectors,rowBytes);
    }
    size_t darkCount=0;
    const EgretDarkColor2D *darkSource=egret_frame2d_get_vertex_darks(decoder,&darkCount);
    if(darkSource&&darkCount!=scene->vertex_count)return fail(error,@"Invalid decoded vertex dark lane");
    uint32_t tintModes=egret_frame2d_project_tint_modes(decoder);
    BOOL twoColor=(tintModes&2)!=0,uses[Replace]={YES,YES,YES,(tintModes&1)!=0,(tintModes&4)!=0};
    // Keep old neutral Metal pipelines unchanged. Compile only the new
    // explicitly used mode(s), before submitting any project render pass.
    for(int blend=Normal;blend<Replace;++blend){
        if(!uses[blend])continue;
        if(twoColor){
            if(!_tintDraw[blend])_tintDraw[blend]=pipeline(_device,_library,@"projectTintVertex",@"projectTintFragment",blend,error);
            if(!_tintDraw[blend])return NO;
        }else if(!_draw[blend]){
            _draw[blend]=pipeline(_device,_library,@"projectVertex",@"projectFragment",blend,error);
            if(!_draw[blend])return NO;
        }
    }
    // The Rust decoder bounds all four lanes. Share one command-owned allocation
    // and align each binding for both Apple GPUs and the simulator.
    const NSUInteger vertexBytes=scene->vertex_count*sizeof(*scene->vertices);
    const NSUInteger indexBytes=scene->index_count*sizeof(*scene->indices);
    const NSUInteger lightBytes=scene->lights ? scene->vertex_count*sizeof(*scene->lights) : 0;
    const NSUInteger darkBytes=darkSource ? darkCount*sizeof(*darkSource) : 0;
    const NSUInteger indices=alignLane(vertexBytes);
    const NSUInteger lights=alignLane(indices+indexBytes);
    const NSUInteger darks=alignLane(lights+lightBytes);
    const NSUInteger total=darks+darkBytes;
    id<MTLBuffer> geometry=total ? [_buffers reserveUpload:total command:command] : nil;
    if (total && !geometry) return fail(error,@"Cannot allocate project geometry");
    uint8_t *out=geometry.contents;
    if (vertexBytes) memcpy(out,scene->vertices,vertexBytes);
    if (indexBytes) memcpy(out+indices,scene->indices,indexBytes);
    if (lightBytes) memcpy(out+lights,scene->lights,lightBytes);
    if (darkBytes) memcpy(out+darks,darkSource,darkBytes);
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
            LayerParams p={.viewport={(float)target.width,(float)target.height},.hasEffect=row->has_effect};
            memcpy(&p.rectangle,row->rectangle,sizeof(row->rectangle));
            memcpy(&p.bounds,row->edges,sizeof(row->edges));
            memcpy(&p.multiply,row->multiply,sizeof(row->multiply));
            memcpy(&p.add,row->add,sizeof(row->add));
            [encoder setVertexBytes:&p length:sizeof(p) atIndex:0];
            [encoder setFragmentBytes:&p length:sizeof(p) atIndex:0];
            [encoder setFragmentTexture:layers[i] atIndex:0];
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
                size_t filterCount=0;
                const EgretShaderUse2D *filters=shaderFrame?egret_frame2d_get_effect_shaders(decoder,draw->first,&filterCount):NULL;
                const uint32_t *shown=scene->effects[draw->first].scissor;
                if(filterCount&&![self runFilters:filters count:filterCount shown:shown[2]&&shown[3] frame:shaderFrame depth:depth parent:parent
                        rows:shaderLanes at:shaderRows logicalSize:scene->logical_size pages:pages command:command])
                    return fail(error,@"Cannot run the custom filters of a group");
                encoder = [self exitGroup:&scene->effects[draw->first] mask:mask maskTexture:maskTexture
                              logicalSize:scene->logical_size clips:&clips depth:depth parent:parent command:command];
            }
            bindGeometry = YES;
            lastClips=NULL;lastClipCount=SIZE_MAX;
            continue;
        }
        const EgretShaderUse2D *use=NULL;
        if (draw->kind == EGRET_2D_SHADER) {
            use=shaderFrame?egret_frame2d_get_command_shader(decoder,i):NULL;
            if(!use){[encoder endEncoding];return fail(error,@"Missing shader of a draw");}
            if(use->copies){
                id<MTLTexture> current=depth?_planes[depth-1]:target;
                [encoder endEncoding];
                [self copyScreen:current command:command];
                encoder=begin(command,current,MTLLoadActionLoad,(MTLClearColor){0});
                bindGeometry=YES;lastClips=NULL;lastClipCount=SIZE_MAX;
                if(!encoder)return fail(error,@"Cannot encode project render pass");
            }
        }
        if (!draw->scissor[2] || !draw->scissor[3]) continue;
        if (use) {
            const EgretShaderProgram2D *program=&shaderFrame->programs[use->program];
            const uint32_t blend=draw->policy&EGRET_2D_ERASE?Erase:draw->policy&EGRET_2D_SCREEN?Screen:draw->policy&EGRET_2D_MULTIPLY?Multiply:draw->policy&EGRET_2D_ADD?Add:Normal;
            id<MTLRenderPipelineState> state=[_shaders pipelineFor:program->number blend:blend];
            // What a program that cannot be used would colour is not there. The rest of the frame is.
            if(!state||((program->flags&EGRET_SHADER_SCREEN)&&!_isCopied))continue;
            size_t clipCount=0;
            const EgretAffineClip2D *clipSet=egret_frame2d_get_command_clips(decoder,i,&clipCount);
            ClipParams clips;
            [encoder setRenderPipelineState:state];
            [encoder setScissorRect:scissor(draw->scissor)];
            [encoder setVertexBuffer:shaderLanes offset:0 atIndex:0];
            if(!copyClips(&clips,clipSet,clipCount,scene->logical_size,target)||
                ![self bindShader:use frame:shaderFrame linear:(draw->policy&EGRET_2D_LINEAR)!=0 source:pages[@(draw->page)] rows:shaderLanes at:shaderRows
                    logicalSize:scene->logical_size target:target pages:pages encoder:encoder]){
                [encoder endEncoding];return fail(error,@"Missing picture or invalid clips of a custom shader");
            }
            [encoder setFragmentBytes:&clips length:sizeof(clips) atIndex:3];
            [encoder drawIndexedPrimitives:MTLPrimitiveTypeTriangle indexCount:draw->count indexType:MTLIndexTypeUInt32
                             indexBuffer:shaderLanes indexBufferOffset:shaderIndices+draw->first*sizeof(uint32_t)];
            // The lanes and the clips of the other draws are bound again.
            bindGeometry=YES;lastClips=NULL;lastClipCount=SIZE_MAX;
            continue;
        }
        if (bindGeometry) {
            uint32_t lit = lightBytes != 0;
            [encoder setVertexBuffer:geometry offset:0 atIndex:0];
            [encoder setVertexBytes:scene->logical_size length:sizeof(scene->logical_size) atIndex:1];
            if (lightBytes) [encoder setVertexBuffer:geometry offset:lights atIndex:2];
            else {
                vector_float4 white = {1,1,1,1};
                [encoder setVertexBytes:&white length:sizeof(white) atIndex:2];
            }
            [encoder setVertexBytes:&lit length:sizeof(lit) atIndex:3];
            if(twoColor){
                uint32_t hasDark=darkBytes!=0;
                if(darkBytes)[encoder setVertexBuffer:geometry offset:darks atIndex:4];
                else{
                    const EgretDarkColor2D zero={{0,0,0}};
                    [encoder setVertexBytes:&zero length:sizeof(zero) atIndex:4];
                }
                [encoder setVertexBytes:&hasDark length:sizeof(hasDark) atIndex:5];
            }
            [encoder setFragmentBuffer:_premultipliedCodes offset:0 atIndex:1];
            bindGeometry = NO;
        }
        int blend = draw->policy & EGRET_2D_ERASE ? Erase : (draw->policy & EGRET_2D_SCREEN ? Screen : (draw->policy & EGRET_2D_MULTIPLY ? Multiply : (draw->policy & EGRET_2D_ADD ? Add : Normal)));
        if(coded&&(draw->policy&~EGRET_2D_LINEAR)){[encoder endEncoding];return fail(error,@"Coded UI only admits normal source-over");}
        [encoder setRenderPipelineState:coded?_codedDraw:(twoColor?_tintDraw[blend]:_draw[blend])];
        if(twoColor){
            const EgretMaterialTint2D neutral={{1,1,1,1},{0,0,0}};
            const EgretMaterialTint2D *tint=egret_frame2d_get_command_tint(decoder,i);
            [encoder setFragmentBytes:tint?:&neutral length:sizeof(neutral) atIndex:3];
        }
        [encoder setScissorRect:scissor(draw->scissor)];
        ProjectDraw p = {.opacity=draw->opacity, .turn=draw->turn, .linearFilter=draw->policy & EGRET_2D_LINEAR,.codedOutput=coded?1u:0u};
        memcpy(&p.region,draw->region,sizeof(p.region));
        memcpy(&p.logicalTrim,draw->logical_trim,sizeof(p.logicalTrim));
        [encoder setFragmentTexture:pages[@(draw->page)] atIndex:0];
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
                             indexBuffer:geometry indexBufferOffset:indices+draw->first*sizeof(uint32_t)];
        else [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:draw->first vertexCount:draw->count];
    }
    if (!encoder) return fail(error,@"Cannot encode project render pass");
    [encoder endEncoding];
    return YES;
}
@end
