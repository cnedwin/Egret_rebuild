// SPDX-License-Identifier: Apache-2.0
#import "MetalShaders2D.h"
#import "MetalProject2D.h"
#import "MetalWorld.h"
#include <unistd.h>

// What a program may take, and how many a scene has at once: as in the PC host.
static const NSUInteger MaxText = 256*1024, MaxPrograms = 512;
enum { Tries = 3 };

@interface ShaderProgram2D : NSObject {
@public
    NSString *fragment, *vertex, *prefix;
    BOOL filters, asked[EgretShaderBlends2D], released;
    id<MTLLibrary> library;
    id<MTLRenderPipelineState> pipelines[EgretShaderBlends2D];
    NSDictionary *failure;
}
@end
@implementation ShaderProgram2D
@end

static NSUInteger lineCount(NSString *text) {
    return [text componentsSeparatedByString:@"\n"].count - 1;
}
// Which function is wrong is told only where the words of the system say it.
static NSDictionary *failed(NSString *stage, NSString *log) {
    return @{@"stage":stage, @"log":[log substringToIndex:MIN(log.length,2000u)]};
}
// Yes for the first word, no for the second, and nothing for anything else.
static BOOL readsChoice(NSDictionary *from, NSString *key, NSString *yes, NSString *no, BOOL *value) {
    *value = [from[key] isEqual:yes];
    return *value || [from[key] isEqual:no];
}

@implementation EgretMetalShaders2D {
    id<MTLDevice> _device;
    NSCondition *_changed;
    NSMutableDictionary<NSNumber *, ShaderProgram2D *> *_programs;
    NSOperationQueue *_builders;
    NSArray<NSString *> *_template;
}
- (instancetype)initWithDevice:(id<MTLDevice>)device {
    if (!(self = [super init]) || !device) return nil;
    _device = device;
    _changed = [NSCondition new];
    _programs = [NSMutableDictionary new];
    _builders = [NSOperationQueue new];
    // The game goes on beside them.
    _builders.maxConcurrentOperationCount = 3;
    _builders.qualityOfService = NSQualityOfServiceUserInitiated;
    return self;
}
- (void)dealloc { [_builders cancelAllOperations]; }

- (BOOL)registerProgram:(uint32_t)number description:(NSString *)description {
    NSData *json = [description dataUsingEncoding:NSUTF8StringEncoding];
    if (!number || number > 65535 || !json || json.length > MaxText) return NO;
    NSDictionary *said = [NSJSONSerialization JSONObjectWithData:json options:0 error:NULL];
    if (![said isKindOfClass:NSDictionary.class]) return NO;
    ShaderProgram2D *made = [ShaderProgram2D new];
    BOOL premultiplied, tints = [said[@"appliesTint"] isEqual:@YES], local = [said[@"usesLocal"] isEqual:@YES];
    if (!readsChoice(said,@"drawing",@"offscreen",@"direct",&made->filters) ||
        !readsChoice(said,@"alpha",@"premultiplied",@"straight",&premultiplied)) return NO;
    made->fragment = said[@"fragment"];
    made->vertex = said[@"vertex"];
    NSArray *textures = said[@"textures"] ?: @[];
    // A vertex function needs the matrix of its node.
    if (![made->fragment isKindOfClass:NSString.class] || (made->vertex && (![made->vertex isKindOfClass:NSString.class] || !local)) ||
        ![textures isKindOfClass:NSArray.class] || textures.count > 4) return NO;
    uint32_t data = 0, repeat = 0, smooth = 0;
    for (NSUInteger i = 0; i < textures.count; i++) {
        NSDictionary *texture = textures[i];
        if (![texture isKindOfClass:NSDictionary.class]) return NO;
        if ([texture[@"kind"] isEqual:@"data"]) data |= 1u << i;
        if ([texture[@"wrap"] isEqual:@"repeat"]) repeat |= 1u << i;
        if ([texture[@"filter"] isEqual:@"linear"]) smooth |= 1u << i;
    }
    // `shaderSource2D` in metal-libraries.mjs writes the same bytes, whose hash names a library that was built ahead.
    made->prefix = [NSString stringWithFormat:@"#define S2D_HEAD %uu\n#define S2D_PREMULTIPLIED %u\n#define S2D_TINTS %u\n"
        "#define S2D_MOVES %u\n#define S2D_FILTERS %u\n#define S2D_DATA %uu\n#define S2D_REPEAT %uu\n#define S2D_SMOOTH %uu\n",
        local ? 2 : 0, premultiplied, tints, made->vertex != nil, made->filters, data, repeat, smooth];
    [_changed lock];
    BOOL taken = !_programs[@(number)] && _programs.count < MaxPrograms;
    if (taken) {
        _programs[@(number)] = made;
        // The usual pipeline is built at once, and one for another blend when a draw first has it.
        [self ask:number blend:made->filters ? EgretShaderFilter2D : 0];
    }
    [_changed unlock];
    if (taken && [said[@"usesScreen"] isEqual:@YES]) _readsScreen = YES;
    return taken;
}
- (void)releaseProgram:(uint32_t)number {
    [_changed lock];
    ShaderProgram2D *program = _programs[@(number)];
    if (program) program->released = YES;
    [_programs removeObjectForKey:@(number)];
    [_changed unlock];
}

// What stands before the functions and what stands after them.
- (NSArray<NSString *> *)templateParts {
    @synchronized (self) {
        if (!_template) {
            NSURL *url = [NSBundle.mainBundle URLForResource:@"Shader2D" withExtension:@"metal.txt"];
            NSString *text = url ? [NSString stringWithContentsOfURL:url encoding:NSUTF8StringEncoding error:NULL] : nil;
            NSArray *parts = [text componentsSeparatedByString:@"/* EGRET_SHADER_2D_FUNCTIONS */"];
            if (parts.count == 2) _template = parts;
        }
        return _template;
    }
}
// The compiler tells of a line of the whole source. An author knows those of the function.
static NSDictionary *compileFailure(ShaderProgram2D *program, NSString *before, NSString *log) {
    static NSRegularExpression *pattern;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        pattern = [NSRegularExpression regularExpressionWithPattern:@"^program_source:(\\d+):\\d+: (?:fatal )?error: (.*)$"
            options:NSRegularExpressionAnchorsMatchLines error:NULL];
    });
    NSTextCheckingResult *found = [pattern firstMatchInString:log options:0 range:NSMakeRange(0,log.length)];
    if (!found) return failed(@"compile",log);
    NSMutableDictionary *said = [failed(@"compile",[log substringWithRange:[found rangeAtIndex:2]]) mutableCopy];
    NSInteger line = [log substringWithRange:[found rangeAtIndex:1]].integerValue - (NSInteger)lineCount(before);
    // Each function text ends with a line of its own, wherever the text does.
    NSInteger fragmentLines = (NSInteger)lineCount(program->fragment) + 1;
    if (line >= 1 && line <= fragmentLines) {
        said[@"part"] = @"fragment";
        said[@"line"] = @(line);
    } else if (program->vertex && line > fragmentLines && line <= fragmentLines + (NSInteger)lineCount(program->vertex) + 1) {
        said[@"part"] = @"vertex";
        said[@"line"] = @(line - fragmentLines);
    }
    return said;
}
- (id<MTLLibrary>)compile:(ShaderProgram2D *)program failure:(NSDictionary **)failure {
    NSArray<NSString *> *parts = [self templateParts];
    if (!parts) { *failure = failed(@"device",@"Missing bundled Shader2D template"); return nil; }
    NSString *before = [program->prefix stringByAppendingString:parts[0]];
    NSString *source = [NSString stringWithFormat:@"%@%@\n%@\n%@",before,program->fragment,program->vertex ?: @"",parts[1]];
    NSString *name = EgretGeneratedMetalName(source);
    NSURL *url = name ? [NSBundle.mainBundle URLForResource:name withExtension:@"metallib"] : nil;
    NSError *error = nil;
    if (!url) { [_changed lock]; _sourceCompiles++; [_changed unlock]; }
    // Going to the background ends the compiler of the system under a compilation. That says nothing of the source.
    for (int i = 0; i < Tries; i++) {
        if (i) usleep(200*1000);
        error = nil;
        id<MTLLibrary> library = url ? [_device newLibraryWithURL:url error:&error] : [_device newLibraryWithSource:source options:nil error:&error];
        if (library) return library;
        if ([error.domain isEqual:MTLLibraryErrorDomain] && error.code == MTLLibraryErrorCompileFailure) {
            *failure = compileFailure(program,before,error.localizedDescription ?: @"");
            return nil;
        }
    }
    *failure = failed(@"device",error.localizedDescription ?: @"The Metal compiler gave no library");
    return nil;
}
- (void)build:(ShaderProgram2D *)program blend:(uint32_t)blend {
    NSDictionary *failure = nil;
    id<MTLRenderPipelineState> pipeline = nil;
    id<MTLLibrary> library = nil;
    // One thread compiles a source, and those for its other blends wait for that.
    @synchronized (program) {
        [_changed lock];
        BOOL needed = !program->released && !program->failure;
        library = program->library;
        [_changed unlock];
        if (!needed) return;
        if (!library) {
            library = [self compile:program failure:&failure];
            [_changed lock];
            program->library = library;
            [_changed unlock];
        }
    }
    NSError *error = nil;
    for (int i = 0; library && !pipeline && i < Tries; i++) {
        if (i) usleep(200*1000);
        error = nil;
        pipeline = EgretShaderPipeline2D(_device,library,program->filters,blend,&error);
    }
    [_changed lock];
    if (pipeline) program->pipelines[blend] = pipeline;
    else if (!program->failure) program->failure = failure ?: failed(@"link",error.localizedDescription ?: @"No pipeline");
    [_changed broadcast];
    [_changed unlock];
}
// With the lock. Nil for a program that has no such blend.
- (ShaderProgram2D *)ask:(uint32_t)number blend:(uint32_t)blend {
    ShaderProgram2D *program = _programs[@(number)];
    if (!program || blend >= EgretShaderBlends2D || (blend == EgretShaderFilter2D) != program->filters) return nil;
    if (!program->failure && !program->pipelines[blend] && !program->asked[blend]) {
        program->asked[blend] = YES;
        __weak EgretMetalShaders2D *weakSelf = self;
        [_builders addOperationWithBlock:^{ @autoreleasepool { [weakSelf build:program blend:blend]; } }];
    }
    return program;
}
- (uint32_t)stateOf:(uint32_t)number blend:(uint32_t)blend {
    [_changed lock];
    ShaderProgram2D *program = [self ask:number blend:blend];
    uint32_t state = !program || program->failure ? 2 : program->pipelines[blend] ? 1 : 0;
    [_changed unlock];
    return state;
}
- (id<MTLRenderPipelineState>)pipelineFor:(uint32_t)number blend:(uint32_t)blend {
    [_changed lock];
    ShaderProgram2D *program = [self ask:number blend:blend];
    // The system ends an app whose main thread stands still for long.
    NSDate *latest = [NSDate dateWithTimeIntervalSinceNow:4];
    while (program && !program->failure && !program->pipelines[blend] && [_changed waitUntilDate:latest]) {}
    id<MTLRenderPipelineState> pipeline = program && !program->failure ? program->pipelines[blend] : nil;
    [_changed unlock];
    return pipeline;
}
- (NSString *)logOf:(uint32_t)number {
    [_changed lock];
    ShaderProgram2D *program = _programs[@(number)];
    NSDictionary *said = program ? program->failure : nil;
    [_changed unlock];
    if (!said) said = failed(@"device",@"No such shader");
    NSData *json = [NSJSONSerialization dataWithJSONObject:said options:0 error:NULL];
    return json ? [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding] : @"{}";
}
- (void)purge {
    [_changed lock];
    for (ShaderProgram2D *program in _programs.objectEnumerator) program->library = nil;
    [_changed unlock];
}
- (NSUInteger)programCount {
    [_changed lock];
    NSUInteger count = _programs.count;
    [_changed unlock];
    return count;
}
- (NSUInteger)libraryCount {
    NSUInteger count = 0;
    [_changed lock];
    for (ShaderProgram2D *program in _programs.objectEnumerator) if (program->library) count++;
    [_changed unlock];
    return count;
}
@end
