// SPDX-License-Identifier: Apache-2.0
#import <Metal/Metal.h>

/// What a filter does, among the blends as the scene counts them: it replaces a plane.
enum { EgretShaderFilter2D = 5, EgretShaderBlends2D = 6 };

/// The custom 2D shaders of one game on one device. The scene registers each program once under a number, as the text of
/// its functions with what the template has to know of it. Other threads build a pipeline for each blend that is asked
/// for, so no frame waits for the compiler. The host owns this, not a renderer, so programs outlive the background.
@interface EgretMetalShaders2D : NSObject
- (instancetype)initWithDevice:(id<MTLDevice>)device;
/// `description` is the JSON that portable-shaders.mjs writes.
- (BOOL)registerProgram:(uint32_t)number description:(NSString *)description;
- (void)releaseProgram:(uint32_t)number;
/// 0 while it is built, which the first question begins, 1 when it draws, 2 when it cannot.
- (uint32_t)stateOf:(uint32_t)number blend:(uint32_t)blend;
/// Why a program cannot be used, as JSON: `stage`, `part`, `line` in the text of the function, and `log`.
- (NSString *)logOf:(uint32_t)number;
/// The pipeline of a program that a frame names. The scene names only those that are ready, so this waits only when a
/// frame names another. Nil for one that cannot draw.
- (id<MTLRenderPipelineState>)pipelineFor:(uint32_t)number blend:(uint32_t)blend;
/// Lets go of what is needed only to build more pipelines. It is made again from the texts.
- (void)purge;
/// A program that reads what is drawn already was registered: the surface has to allow copies of its pictures.
@property(nonatomic,readonly) BOOL readsScreen;
@property(nonatomic,readonly) NSUInteger programCount, libraryCount;
/// Sources that were compiled on this device, which one with a library of the package is not.
@property(nonatomic,readonly) NSUInteger sourceCompiles;
@end
