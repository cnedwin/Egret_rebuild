// SPDX-License-Identifier: Apache-2.0
#import "GameHost.h"
#if TARGET_OS_SIMULATOR || EGRET_JS_INSPECTOR
#import "SubmissionProfile.h"
#endif
#import "ThermalPacing.h"
#import "MetalFrame.h"
#import "MetalShaders2D.h"
#import "FrameBuffers.h"
#import "AssetReads.h"
#import "BinaryBridge.h"
#import "GlyphAtlas.h"
#import "RunRaster.h"
#import "ImageDecoder.h"
#import "GameAudio.h"
#import "egret_audio.h"
#import "NativeTextEditor.h"
#import "NativeNetwork.h"
#if EGRET_APPLE_SERVICES
#import "EgretPlayer-Swift.h"
#endif
#if EGRET_GAME_CENTER
#import "GameCenter.h"
#endif
#import "PhoneSenses.h"
#if EGRET_DUEL_DIAGNOSTICS
#import "StreamDuelCheck.h"
#endif
#import "egret_frame2d.h"
#import "egret_texture_budget.h"
#import "egret_world3d.h"
#import <JavaScriptCore/JavaScriptCore.h>
#import <CommonCrypto/CommonDigest.h>
#import <QuartzCore/QuartzCore.h>
#import <os/signpost.h>
#import <stdint.h>
#import <math.h>

@interface EgretTouchSurface : MTKView
@property(copy,nonatomic) void (^contact)(NSString *phase, UITouch *touch, CGPoint point);
@end
@implementation EgretTouchSurface
- (void)emitTouches:(NSSet<UITouch *> *)touches phase:(NSString *)phase {
    for (UITouch *touch in touches) if (self.contact) self.contact(phase,touch,[touch locationInView:self]);
}
- (void)touchesBegan:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    [self emitTouches:touches phase:@"down"];
}
- (void)touchesMoved:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    [self emitTouches:touches phase:@"move"];
}
- (void)touchesEnded:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    [self emitTouches:touches phase:@"up"];
}
- (void)touchesCancelled:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    [self emitTouches:touches phase:@"cancel"];
}
@end

static NSString *digest(NSData *data) {
    unsigned char value[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes, (CC_LONG)data.length, value);
    NSMutableString *text = [NSMutableString string];
    for (NSUInteger i=0; i<sizeof(value); i++) [text appendFormat:@"%02x",value[i]];
    return text;
}
// All callers check packet length first. World3D words are little-endian on Apple targets.
static uint32_t packetWord(NSData *data,NSUInteger offset) {
    uint32_t value;
    memcpy(&value,(const uint8_t *)data.bytes+offset,sizeof(value));
    return value;
}
static NSUInteger streamHeaderLength(uint8_t format) {
    return format == '7' ? 176u : (format == '9' || format == 'A' || format=='B' ? 184u : 0u);
}
static BOOL streamDraw(NSData *packet) {
    return packet.length >= 4 && !memcmp(packet.bytes,"E3D",3) &&
        streamHeaderLength(((const uint8_t *)packet.bytes)[3]) != 0;
}
static NSData *bufferData(JSValue *value, NSUInteger maximum) {
    return EgretCaptureBuffer(value,maximum,nil);
}

#if EGRET_DUEL_DIAGNOSTICS
@interface GameHost () <EgretDuelCheckHost>
@end
#endif
@interface GameHost () <MTKViewDelegate>
- (BOOL)routeContact:(NSString *)phase contact:(NSObject *)contact point:(CGPoint)point;
- (void)cancelContacts;
- (void)queueEditorDrain;
- (void)queueNetworkDrain;
- (void)queuePluginDrain;
- (void)drainEditor;
- (void)beginDiagnostics;
- (BOOL)verifyResidentWorld:(id<MTLTexture>)target originalPixels:(NSData *)pixels;
@end
@implementation GameHost {
    JSContext *_context;
    AssetReads *_assetReads;
    GameAudio *_audio;
    EgretNativeTextEditor *_editor;
    EgretNativeNetwork *_network;
    BOOL _networkDrainScheduled;
#if EGRET_GAME_CENTER
    EgretGameCenter *_gameCenter;
#endif
#if EGRET_APPLE_SERVICES
    EgretAppleServices *_appleServices;
#endif
    EgretPhoneSenses *_senses;
    BOOL _pluginDrainScheduled;
    BOOL _editorDrainScheduled, _editorCheckPending;
    id<MTLDevice> _device;
    EgretMetalCache *_metalCache;
    // Registered by the scripts once, so it stays while renderers come and go with the foreground.
    EgretMetalShaders2D *_shaders;
    dispatch_block_t _prime;
    os_log_t _startup;
    MetalFrame *_frame;
    EgretTouchSurface *_surface;
    EgretThermalPacing _thermal;
    uint32_t _requestedRate;
    NSMapTable<NSObject *,NSNumber *> *_touchIds;
    uint32_t _nextTouchId;
    UILabel *_label;
    NSMutableDictionary *_receipt;
    NSMutableDictionary<NSNumber *,NSNumber *> *_timers;
    NSUInteger _timerGeneration;
#if TARGET_OS_SIMULATOR || EGRET_JS_INSPECTOR
    EgretSubmissionProfile *_submissionProfile;
#endif
    uint32_t _tick;
    NSData *_resizePacket;
    uint32_t _rendererEpoch;
    BOOL _layerOpeningRenderer,_layerSession;
#if EGRET_DUEL_DIAGNOSTICS
    NSUInteger _streamBatches, _streamBatchBytes, _largestBatch;
    void (^_yardPresented)(NSArray *);
    void (^_yardForeground)(NSDictionary *);
    NSDictionary *_yardReleased;
    BOOL _yardDidBackground, _yardGPUWorkScheduled;
#endif
    CGSize _stageSize;
    // What the scripts hear of a surface that fills the view, and how often it has changed.
    NSString *_viewport;
    CGRect _viewportFrame;
    UIEdgeInsets _viewportInsets;
    CGFloat _viewportRatio, _viewportAspect;
    uint32_t _viewportRevision;
    BOOL _fillsView, _keepsClear;
    BOOL _ready, _suspended, _closed, _diagnose, _finished, _awaitingPresentation;
}
- (void)viewDidLoad {
    [super viewDidLoad];
    os_log_t trace=os_log_create("org.egret.runtime", "Startup");
    if (os_signpost_enabled(trace)) {
        _startup=trace;
        os_signpost_event_emit(trace, OS_SIGNPOST_ID_EXCLUSIVE, "Game view loaded");
    }
    self.view.backgroundColor = UIColor.blackColor;
    _diagnose = EGRET_QA_RECEIPT || [NSProcessInfo.processInfo.arguments containsObject:@"--egret-verify"];
#if TARGET_OS_SIMULATOR || EGRET_JS_INSPECTOR
    if (!_diagnose && [NSProcessInfo.processInfo.arguments containsObject:@"--egret-soak"])
        _submissionProfile=[EgretSubmissionProfile new];
#endif
    _receipt = [NSMutableDictionary new];
    _timers = [NSMutableDictionary new];
    // UITouch identity is retained only while that contact is active.
    _touchIds = [NSMapTable mapTableWithKeyOptions:NSPointerFunctionsStrongMemory | NSPointerFunctionsObjectPointerPersonality
                                     valueOptions:NSPointerFunctionsStrongMemory];
    _label = [[UILabel alloc] initWithFrame:self.view.bounds];
    _label.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    _label.textColor = UIColor.whiteColor;
    _label.textAlignment = NSTextAlignmentCenter;
    _label.numberOfLines = 0;
    _label.text = @"Opening the Egret scene…";
    [self.view addSubview:_label];
    _device = MTLCreateSystemDefaultDevice();
    if (_device) {
        EgretMetalCache *cache=[[EgretMetalCache alloc] initWithDevice:_device];
        _metalCache=cache;
        _shaders=[[EgretMetalShaders2D alloc] initWithDevice:_device];
        // Every renderer needs this single pipeline. Overlap it with script loading.
        // The worker owns the cache exclusively until first use on the main thread.
        if (NSProcessInfo.processInfo.thermalState==NSProcessInfoThermalStateNominal) {
            _prime=dispatch_block_create(0, ^{
                @autoreleasepool { [MetalFrame primeQuad:cache error:NULL]; }
            });
            dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), _prime);
        }
        _surface = [[EgretTouchSurface alloc] initWithFrame:CGRectZero device:_device];
        _surface.multipleTouchEnabled = YES;
        _surface.userInteractionEnabled = !_diagnose;
        __weak GameHost *owner = self;
        _surface.contact = ^(NSString *phase, UITouch *touch, CGPoint point) {
            [owner routeContact:phase contact:touch point:point];
        };
        _surface.colorPixelFormat = MTLPixelFormatBGRA8Unorm_sRGB;
        NSURL *rateURL=[NSBundle.mainBundle URLForResource:@"frame-rate" withExtension:@"txt"];
        NSString *rate=rateURL?[[NSString stringWithContentsOfURL:rateURL encoding:NSUTF8StringEncoding error:NULL]
            stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]]:@"60";
        if (!rate || ![@[@"30",@"60",@"90",@"120"] containsObject:rate]) {
            [self fail:@"Invalid native frame-rate request"];return;
        }
        // MetalKit negotiates the actual display cadence; this is a request, not a GPU time claim.
        _surface.paused = YES;
        _requestedRate = rate.intValue;
        _surface.preferredFramesPerSecond = _requestedRate;
        [self startThermalPacing];
        _surface.delegate = self;
        [self.view insertSubview:_surface belowSubview:_label];
    }
    __weak GameHost *owner=self;
    _editor=[[EgretNativeTextEditor alloc] initWithContainer:self.view
        event:^(uint32_t request, NSString *type, NSString *text) {
            GameHost *host=owner;
            if (host && !host->_closed && !host->_suspended)
                [host->_context[@"EgretIosScene"] invokeMethod:@"editorNativeEvent" withArguments:@[@(request),type,text]];
        } result:^(uint32_t request, BOOL confirmed, NSString *text) {
            GameHost *host=owner;
            if (host && !host->_closed && !host->_suspended)
                [host->_context[@"EgretIosScene"] invokeMethod:@"editorResult" withArguments:@[@(request),@(confirmed),text]];
        }];
    NSURL *networkURL=[NSBundle.mainBundle URLForResource:@"network-profile" withExtension:@"json"];
    if(networkURL){
        NSData *profile=[NSData dataWithContentsOfURL:networkURL];
        _network=[[EgretNativeNetwork alloc] initWithProfile:profile reply:^(uint32_t request,BOOL ok,NSString *text){
            GameHost *host=owner;
            if(host && !host->_closed && !host->_receipt[@"failure"])
                [host->_context[@"EgretIosScene"] invokeMethod:@"networkResult" withArguments:@[@(request),@(ok),text]];
        }];
        if(!_network){[self fail:@"Invalid packaged network profile"];return;}
    }
#if EGRET_GAME_CENTER || EGRET_APPLE_SERVICES
    NSURL *plugins=[NSBundle.mainBundle URLForResource:@"ios-plugins" withExtension:@"json"];
    NSData *manifest=plugins ? [NSData dataWithContentsOfURL:plugins] : nil;
#endif
#if EGRET_APPLE_SERVICES
    if (manifest) {
        _appleServices=[[EgretAppleServices alloc] initWithProfile:manifest presenter:self
            reply:^(uint32_t request,BOOL ok,NSString *text){
                GameHost *host=owner;
                if (host && !host->_closed && !host->_receipt[@"failure"])
                    [host->_context[@"EgretIosScene"] invokeMethod:@"appleServicesResult" withArguments:@[@(request),@(ok),text]];
            }];
    }
    if (!_appleServices) { [self fail:@"Invalid packaged Apple services profile"];return; }
#endif
#if EGRET_GAME_CENTER
    if (manifest) {
        _gameCenter=[[EgretGameCenter alloc] initWithProfile:manifest presenter:self
            reply:^(uint32_t request,BOOL ok,NSString *text){
                GameHost *host=owner;
                if (host && !host->_closed && !host->_receipt[@"failure"])
                    [host->_context[@"EgretIosScene"] invokeMethod:@"gameCenterResult" withArguments:@[@(request),@(ok),text]];
            }];
    }
    if (!_gameCenter) { [self fail:@"Invalid packaged Game Center profile"];return; }
#endif
    _senses=[[EgretPhoneSenses alloc] initWithReply:^(uint32_t request,BOOL ok,NSString *text){
        GameHost *host=owner;
        if (host && !host->_closed && !host->_receipt[@"failure"])
            [host->_context[@"EgretIosScene"] invokeMethod:@"senseResult" withArguments:@[@(request),@(ok),text]];
    }];
    [self openScripts];
}
- (void)updateThermalPressure:(uint32_t)pressure atTime:(double)now {
    EgretThermalUpdate(&_thermal, pressure, now);
    uint32_t rate = EgretThermalRate(&_thermal, _requestedRate);
    if (_surface.preferredFramesPerSecond != rate) _surface.preferredFramesPerSecond = rate;
}
- (void)refreshThermalPressure {
    if (_closed || _suspended || _diagnose || !_surface) return;
    uint32_t pressure = 0;
    switch (NSProcessInfo.processInfo.thermalState) {
        case NSProcessInfoThermalStateNominal: pressure = 1; break;
        case NSProcessInfoThermalStateFair: pressure = 2; break;
        case NSProcessInfoThermalStateSerious:
        case NSProcessInfoThermalStateCritical: pressure = 3; break;
        default: break;
    }
    [self updateThermalPressure:pressure atTime:CACurrentMediaTime()];
}
- (void)thermalStateChanged:(NSNotification *)notification {
    // Foundation posts on a global queue. Read the current state on the
    // owning queue so an old notification cannot replay a stale reading.
    __weak GameHost *owner = self;
    dispatch_async(dispatch_get_main_queue(), ^{ [owner refreshThermalPressure]; });
}
- (void)startThermalPacing {
    if (_closed || _suspended || _diagnose || !_surface) return;
    // Foundation requires a thermalState read before registering. Sample
    // again after registration to cover a change between the two operations.
    [self refreshThermalPressure];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(thermalStateChanged:)
        name:NSProcessInfoThermalStateDidChangeNotification object:nil];
    [self refreshThermalPressure];
}
- (void)stopThermalPacing {
    [NSNotificationCenter.defaultCenter removeObserver:self name:NSProcessInfoThermalStateDidChangeNotification object:nil];
    EgretThermalUpdate(&_thermal, 0, 0);
}
- (uint32_t)worldFrameStatus {
    if (_closed || _suspended || _diagnose || !_surface) return 0;
    NSInteger target = _surface.preferredFramesPerSecond;
    NSInteger limit = _surface.window.windowScene.screen.maximumFramesPerSecond;
    if (limit > 0 && limit < target) target = limit;
    if (target != 30 && target != 60 && target != 90 && target != 120) target = 0;
    return (_thermal.pressure << 8) | (uint32_t)target;
}
- (void)viewDidAppear:(BOOL)animated {
    [super viewDidAppear:animated];
    [self queueEditorDrain];
#if EGRET_DUEL_DIAGNOSTICS
    if (_ready && _diagnose && !_suspended && !_finished && !_receipt[@"nativeEditor"] &&
        [NSProcessInfo.processInfo.arguments containsObject:@"--egret-editor-check"])
        [self beginDiagnostics];
#endif
}

// A stage that fills the view has the place of the status bar, and the first swipe from an edge of the screen.
- (BOOL)prefersStatusBarHidden { return _fillsView; }
- (UIRectEdge)preferredScreenEdgesDeferringSystemGestures { return _fillsView ? UIRectEdgeAll : UIRectEdgeNone; }

// Lays the surface over the view and measures it, for a stage that takes the shape of the window. The scripts read the
// measure with each frame, so that a frame is never drawn for a size that the surface no longer has.
- (void)fillView {
    CGRect bounds = self.view.bounds;
    UIEdgeInsets safe = self.view.safeAreaInsets;
    CGFloat ratio = self.view.window.windowScene.screen.nativeScale;
    // UIKit may briefly publish insets of another size during a rotation.
    if (!_surface || !(ratio > 0) || !(bounds.size.width-safe.left-safe.right >= 1) ||
        !(bounds.size.height-safe.top-safe.bottom >= 1)) return;
    BOOL turned = _viewportAspect > 0 && (bounds.size.height > bounds.size.width) != (_viewportAspect < 1);
    if (_keepsClear || turned) {
        bounds = UIEdgeInsetsInsetRect(bounds,safe);
        safe = UIEdgeInsetsZero;
    }
    // A window of the other orientation than that of the game shows all of it, with bars.
    if (turned) {
        CGFloat height = MIN(bounds.size.height,bounds.size.width/_viewportAspect);
        bounds = CGRectInset(bounds,(bounds.size.width-height*_viewportAspect)/2,(bounds.size.height-height)/2);
    }
    // Whole pixels, so that nothing is drawn between two of them.
    long left = lround(CGRectGetMinX(bounds)*ratio), top = lround(CGRectGetMinY(bounds)*ratio);
    long width = lround(CGRectGetMaxX(bounds)*ratio)-left, height = lround(CGRectGetMaxY(bounds)*ratio)-top;
    CGRect frame = CGRectMake(left/ratio,top/ratio,width/ratio,height/ratio);
    if (_viewport && CGRectEqualToRect(frame,_viewportFrame) && ratio == _viewportRatio &&
        UIEdgeInsetsEqualToEdgeInsets(safe,_viewportInsets)) return;
    // A viewport change retires the old coordinate mapping before publishing the new one.
    if (_viewport) [self cancelContacts];
    _viewportFrame = frame;
    _viewportInsets = safe;
    _viewportRatio = ratio;
    _surface.contentScaleFactor = ratio;
    _surface.frame = frame;
    NSData *json = [NSJSONSerialization dataWithJSONObject:@{@"revision":@(++_viewportRevision),
        @"width":@(width/ratio),@"height":@(height/ratio),@"pixelWidth":@(width),@"pixelHeight":@(height),@"pixelRatio":@(ratio),
        @"insets":@{@"left":@(safe.left),@"top":@(safe.top),@"right":@(safe.right),@"bottom":@(safe.bottom)}}
        options:0 error:nil];
    _viewport = [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding];
}
- (void)viewSafeAreaInsetsDidChange {
    [super viewSafeAreaInsetsDidChange];
    if (_fillsView) [self fillView];
}
- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    [_editor focusIfNeeded];
    if (_fillsView) { [self fillView]; return; }
    CGRect r = UIEdgeInsetsInsetRect(self.view.bounds,self.view.safeAreaInsets);
    if (!_surface || _stageSize.width <= 0 || _stageSize.height <= 0) return;
    // UIKit may briefly publish an empty safe area during rotation or scene attachment.
    if (!isfinite(r.size.width) || !isfinite(r.size.height) || r.size.width <= 0 || r.size.height <= 0) {
        [self cancelContacts];
        _surface.frame = CGRectZero;
        return;
    }
    CGFloat scale = MIN(r.size.width/_stageSize.width,r.size.height/_stageSize.height);
    CGFloat width = _stageSize.width*scale, height = _stageSize.height*scale;
    CGRect frame = CGRectMake(CGRectGetMidX(r)-width/2,CGRectGetMidY(r)-height/2,width,height);
    // A viewport change retires the old coordinate mapping before publishing the new one.
    if (!CGRectEqualToRect(_surface.frame,frame)) [self cancelContacts];
    _surface.frame = frame;
}
- (BOOL)routeContact:(NSString *)phase contact:(NSObject *)contact point:(CGPoint)point {
    if (!_ready || _suspended || _closed || _finished || _receipt[@"failure"] || !_surface || _editor.active) return NO;
    BOOL down = [phase isEqual:@"down"], terminal = [phase isEqual:@"up"] || [phase isEqual:@"cancel"];
    NSNumber *identity = [_touchIds objectForKey:contact];
    CGSize size = _surface.bounds.size;
    if (down) {
        if (identity || _touchIds.count >= 10 || _nextTouchId == INT32_MAX) return NO;
        identity = @(++_nextTouchId);
        [_touchIds setObject:identity forKey:contact];
    } else if (!identity) return NO;
    if (terminal) [_touchIds removeObjectForKey:contact];
    BOOL accepted = [[_context[@"EgretIosScene"] invokeMethod:@"touch" withArguments:
        @[phase,identity,@(point.x),@(point.y),@(size.width),@(size.height)]] toBool];
    if (down && !accepted) [_touchIds removeObjectForKey:contact];
    return accepted;
}
- (void)cancelContacts {
    [_touchIds removeAllObjects];
    [_context[@"EgretIosScene"] invokeMethod:@"cancelTouches" withArguments:@[]];
}
// The bridge may be called from inside JS. Pull on the next main-queue turn
// so UIKit focus and cancellation cannot reenter a partly updated mailbox.
- (void)queueEditorDrain {
    if (_editorDrainScheduled || _closed) return;
    _editorDrainScheduled=YES;
    __weak GameHost *owner=self;
    dispatch_async(dispatch_get_main_queue(), ^{
        GameHost *host=owner;
        if (!host) return;
        host->_editorDrainScheduled=NO;
        [host drainEditor];
    });
}
- (void)drainEditor {
    if (_closed || _suspended || _receipt[@"failure"] || !_context || !self.view.window) return;
    JSValue *scene=_context[@"EgretIosScene"];
    if (!scene.isObject || [scene[@"editorRequests"] isUndefined]) return;
    JSValue *result=[scene invokeMethod:@"editorRequests" withArguments:@[]];
    if (!result.isArray) return;
    NSArray *jobs=result.toArray;
    for (id job in jobs)
        if ([job isKindOfClass:NSDictionary.class] && job[@"options"]) { [self cancelContacts]; break; }
    [_editor applyRequests:jobs];
    [_editor focusIfNeeded];
}

// Network and editor use the same monotonic host IDs, but independent native
// lifetimes. A suspended game may retain network authority; closure retires it.
- (void)queueNetworkDrain {
    if(_networkDrainScheduled || !_network || _closed || _receipt[@"failure"])return;
    _networkDrainScheduled=YES;
    __weak GameHost *owner=self;
    dispatch_async(dispatch_get_main_queue(), ^{
        GameHost *host=owner;if(!host)return;
        host->_networkDrainScheduled=NO;
        if(host->_closed || host->_receipt[@"failure"] || !host->_context || !host->_network)return;
        JSValue *scene=host->_context[@"EgretIosScene"];
        if(!scene.isObject || scene[@"networkRequests"].isUndefined)return;
        // Pull at most four bounded batches per queue turn, then yield.
        for(NSUInteger batch=0;batch<4;batch++){
            JSValue *result=[scene invokeMethod:@"networkRequests" withArguments:@[]];
            if(!result.isArray)return;
            NSArray *jobs=result.toArray;if(!jobs.count)return;
            [host->_network dispatchJobs:jobs];
            if(jobs.count<8)return;
        }
        [host queueNetworkDrain];
    });
}
// Defer platform UI until the current JavaScript call has returned. Drain a
// bounded batch per turn so cancellation can win before a queued login starts.
- (void)drainPlugin:(id)provider requests:(NSString *)method {
    if (!provider || _closed || _receipt[@"failure"]) return;
    JSValue *scene=_context[@"EgretIosScene"];
    if (!scene.isObject || scene[method].isUndefined) return;
    JSValue *result=[scene invokeMethod:method withArguments:@[]];
    if (!result.isArray) return;
    NSArray *jobs=result.toArray;
    [provider dispatchJobs:jobs];
    if (jobs.count==8) [self queuePluginDrain];
}
- (void)queuePluginDrain {
    if (_pluginDrainScheduled || _closed || _receipt[@"failure"]) return;
    _pluginDrainScheduled=YES;
    __weak GameHost *owner=self;
    dispatch_async(dispatch_get_main_queue(), ^{
        GameHost *host=owner;
        if (!host) return;
        host->_pluginDrainScheduled=NO;
#if EGRET_GAME_CENTER
        [host drainPlugin:host->_gameCenter requests:@"gameCenterRequests"];
#endif
#if EGRET_APPLE_SERVICES
        [host drainPlugin:host->_appleServices requests:@"appleServicesRequests"];
#endif
        [host drainPlugin:host->_senses requests:@"senseRequests"];
    });
}

- (void)pauseInput {
    [_editor retire];
    [_touchIds removeAllObjects];
    [_context[@"EgretIosScene"] invokeMethod:@"pause" withArguments:@[]];
}
- (void)resumeInput {
    [_context[@"EgretIosScene"] invokeMethod:@"resume" withArguments:@[]];
    [self queueEditorDrain];
#if EGRET_APPLE_SERVICES
    if (!_suspended) [_appleServices setSuspended:NO];
#endif
}
- (BOOL)verifyInputRouting {
    // Controlled native bridge exercise with the same coordinate and identity path as UITouch.
    // Actual OS-delivered touch gestures still require an interactive simulator or phone.
    CGSize size = _surface.bounds.size;
    if (size.width <= 0 || size.height <= 0) return NO;
    NSObject *first = [NSObject new], *second = [NSObject new];
    CGPoint a = CGPointMake(size.width*0.125,size.height*0.25);
    CGPoint b = CGPointMake(size.width*0.75,size.height*0.5);
    CGPoint outside = CGPointMake(-size.width*0.125,size.height*0.75);
    CGPoint center = CGPointMake(size.width*0.5,size.height*0.5);
    BOOL accepted = [self routeContact:@"down" contact:first point:a] &&
        [self routeContact:@"down" contact:second point:b] &&
        [self routeContact:@"move" contact:first point:outside] &&
        [self routeContact:@"up" contact:second point:b];
    [self pauseInput];
    [self resumeInput];
    BOOL staleRefused = ![self routeContact:@"move" contact:first point:a];
    BOOL fresh = [self routeContact:@"down" contact:first point:center] &&
        [self routeContact:@"up" contact:first point:center];
    _receipt[@"touchRouting"] = @{@"source":@"controlled-native-bridge",
        @"twoContacts":@(accepted),@"staleRefused":@(staleRefused),
        @"freshAfterResume":@(fresh),@"active":@(_touchIds.count)};
    return accepted && staleRefused && fresh && _touchIds.count == 0;
}
- (void)writeResult:(NSString *)status {
    if (!_diagnose || _finished) return;
    _finished = YES;
    _receipt[@"status"] = status;
    _receipt[@"system"] = UIDevice.currentDevice.systemVersion;
    _receipt[@"metalDevice"] = _device.name ?: NSNull.null;
    NSData *json = [NSJSONSerialization dataWithJSONObject:_receipt options:NSJSONWritingPrettyPrinted error:nil];
    NSURL *dir = [NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
    [json writeToURL:[dir URLByAppendingPathComponent:@"egret-ios-receipt.json"] atomically:YES];
}
- (void)fail:(NSString *)reason {
    // JavaScriptCore can report an exception and then return no frame. Keep
    // the first cause visible instead of replacing it with a packet error.
    if (_receipt[@"failure"]) return;
    [_editor retire];
    [_network close];
#if EGRET_APPLE_SERVICES
    [_appleServices close];
    _appleServices=nil;
#endif
#if EGRET_GAME_CENTER
    [_gameCenter close];
    _gameCenter=nil;
#endif
    [_senses close];
    _senses=nil;
    _surface.paused = YES;
    [_audio close];
    _receipt[@"failure"] = reason ?: @"Unknown error";
    // White words, over the last frame of a game and a page that may be as light as they are.
    _label.backgroundColor = [UIColor colorWithWhite:0 alpha:.8];
    _label.hidden = NO;
    _label.text = _receipt[@"failure"];
    NSLog(@"Egret: %@",_label.text);
    [self writeResult:@"failed"];
}
- (NSURL *)saveURL:(NSString *)key createDirectory:(BOOL)create {
    if (_closed || ![key isKindOfClass:NSString.class] || !key.length || key.length > 256) return nil;
    NSData *name = [key dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];
    if (!name) return nil;
    NSURL *support = [NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory
                                                        inDomains:NSUserDomainMask].firstObject;
    if (!support) return nil;
    NSURL *directory = [support URLByAppendingPathComponent:@"egret-project-saves-v1" isDirectory:YES];
    if (create && ![NSFileManager.defaultManager createDirectoryAtURL:directory
                          withIntermediateDirectories:YES attributes:nil error:nil]) return nil;
    // The bundle sandbox isolates each game. Key strings never become file paths.
    return [directory URLByAppendingPathComponent:[digest(name) stringByAppendingString:@".save"]];
}
- (BOOL)missingSave:(NSError *)error {
    return [error.domain isEqual:NSCocoaErrorDomain] &&
        (error.code == NSFileNoSuchFileError || error.code == NSFileReadNoSuchFileError);
}
- (NSString *)readSave:(NSString *)key {
    NSURL *url = [self saveURL:key createDirectory:NO];
    if (!url) return @"{\"error\":\"read-refused\"}";
    NSError *error = nil;
    NSDictionary *attributes = [NSFileManager.defaultManager attributesOfItemAtPath:url.path error:&error];
    if (!attributes) return [self missingSave:error] ? @"{\"value\":null}" : @"{\"error\":\"read-failed\"}";
    if (![attributes[NSFileType] isEqual:NSFileTypeRegular] ||
        [attributes[NSFileSize] unsignedLongLongValue] > 1024*1024) return @"{\"error\":\"read-refused\"}";
    NSData *bytes = [NSData dataWithContentsOfURL:url options:0 error:&error];
    if (!bytes || bytes.length > 1024*1024) return @"{\"error\":\"read-failed\"}";
    NSString *value = [[NSString alloc] initWithData:bytes encoding:NSUTF8StringEncoding];
    if (!value) return @"{\"error\":\"invalid-text\"}";
    NSData *reply = [NSJSONSerialization dataWithJSONObject:@{@"value":value} options:0 error:nil];
    return [[NSString alloc] initWithData:reply encoding:NSUTF8StringEncoding] ?: @"{\"error\":\"read-failed\"}";
}
- (BOOL)writeSave:(NSString *)key value:(NSString *)value {
    if (![value isKindOfClass:NSString.class] || value.length > 1024*1024) return NO;
    NSData *bytes = [value dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];
    if (!bytes || bytes.length > 1024*1024) return NO;
    NSURL *url = [self saveURL:key createDirectory:YES];
    if (!url) return NO;
    // Foundation writes to an adjacent temporary file and atomically replaces the committed value.
    return [bytes writeToURL:url options:NSDataWritingAtomic error:nil];
}
- (BOOL)removeSave:(NSString *)key {
    NSURL *url = [self saveURL:key createDirectory:NO];
    if (!url) return NO;
    NSError *error = nil;
    return [NSFileManager.defaultManager removeItemAtURL:url error:&error] || [self missingSave:error];
}
- (void)openScripts {
    _context = [JSContext new];
#if EGRET_JS_INSPECTOR
    if (@available(iOS 16.4, *)) { _context.inspectable = YES; }
#endif
    __weak GameHost *owner = self;
    _context.exceptionHandler = ^(JSContext *ctx, JSValue *error) { [owner fail:error.toString]; };
    JSValue *bridge = [JSValue valueWithNewObjectInContext:_context];
    _context[@"EgretNativePlayer"] = bridge;
    _context[@"EgretApple"] = bridge;
    bridge[@"networkVersion"] = ^uint32_t { GameHost *host=owner;return host && host->_network && !host->_closed ? 1 : 0; };
#if EGRET_GAME_CENTER
    bridge[@"gameCenterVersion"] = ^uint32_t {
        GameHost *host=owner;
        return host && host->_gameCenter && !host->_closed ? 1 : 0;
    };
    bridge[@"gameCenterWake"] = ^{ [owner queuePluginDrain]; };
    bridge[@"gameCenterClose"] = ^{
        GameHost *host=owner;
        if (host) { [host->_gameCenter close];host->_gameCenter=nil; }
    };
#endif
#if EGRET_APPLE_SERVICES
    uint32_t (^pluginVersion)(void) = ^uint32_t {
        GameHost *host=owner;
        return host && host->_appleServices && !host->_closed ? 1 : 0;
    };
#if EGRET_APPLE_SIGN_IN
    bridge[@"signInWithAppleVersion"] = pluginVersion;
#endif
#if EGRET_STORE_KIT
    bridge[@"storeKitVersion"] = pluginVersion;
#endif
    bridge[@"appleServicesWake"] = ^{ [owner queuePluginDrain]; };
    bridge[@"appleServicesClose"] = ^{
        GameHost *host=owner;
        if (host) { [host->_appleServices close];host->_appleServices=nil; }
    };
#endif
    bridge[@"senses"] = ^NSString *{ GameHost *host=owner;return host && !host->_closed && host->_senses ? host->_senses.names : @""; };
    bridge[@"sensesWake"] = ^{ [owner queuePluginDrain]; };
    bridge[@"sensesClose"] = ^{ GameHost *host=owner;if (host) { [host->_senses close];host->_senses=nil; } };
    bridge[@"networkWake"] = ^{ [owner queueNetworkDrain]; };
    bridge[@"networkClose"] = ^{ GameHost *host=owner;if(host){[host->_network close];host->_network=nil;} };
    bridge[@"textEditorVersion"] = bridge[@"textEditorPasswordVersion"] = bridge[@"textEditorValueVersion"] = ^uint32_t { GameHost *host=owner; return host && host->_editor ? 1 : 0; };
    bridge[@"editorWake"] = ^{ [owner queueEditorDrain]; };
    bridge[@"worldInstancingVersion"] = ^uint32_t { return egret_world3d_instancing_version(); };
    bridge[@"worldMixedMaterialsVersion"] = ^uint32_t { return egret_world3d_mixed_materials_version(); };
    bridge[@"worldAdaptiveSamplerVersion"] = ^uint32_t { return egret_world3d_adaptive_sampler_version(); };
    bridge[@"worldSegmentedGeometryVersion"] = ^uint32_t { return egret_world3d_segmented_geometry_version(); };
    // Cap the Apple path at implemented composable material features even
    // if a later shared decoder adds a GLES-only profile.
    bridge[@"worldComposableVersion"] = ^uint32_t { return MIN(20u,egret_world3d_composable_version()); };
    bridge[@"worldComposableMetalHooksVersion"] = ^uint32_t { GameHost *host=owner;return host&&host->_device?egret_world3d_metal_hooks_version():0; };
    bridge[@"worldComposableMetalPostVersion"] = ^uint32_t { GameHost *host=owner;return host&&host->_device?egret_world3d_metal_post_version():0; };
    bridge[@"worldTextureResidencyVersion"]=^uint32_t{GameHost *host=owner;return host&&[MetalFrame supportsCompressedEtc2:host->_device]?1:0;};
    bridge[@"worldCompressedEtc2Version"]=^uint32_t{GameHost *host=owner;return host&&[MetalFrame supportsCompressedEtc2:host->_device]?1:0;};
    bridge[@"projectMaskVersion"] = ^uint32_t { return egret_frame2d_project_mask_version(); };
    // This host implements EGR7's per-draw and final-effect affine coverage.
    bridge[@"projectClipVersion"] = ^uint32_t { return MIN(1u,egret_frame2d_project_clip_version()); };
    // Version 2 draws the erasers of a group.
    bridge[@"projectTintVersion"] = ^uint32_t { return MIN(2u,egret_frame2d_project_tint_version()); };
    bridge[@"projectFrameVersion"] = ^uint32_t { return egret_frame2d_project_shader_version()>=1 ? 9u : egret_frame2d_project_tint_version()>=1 ? 8u : egret_frame2d_project_clip_version()>=1 ? 7u : 6u; };
    // Custom 2D shaders, whose functions the scripts give as Metal text. A device that is not there has none.
    bridge[@"projectShaderVersion"] = ^uint32_t { GameHost *host=owner;return host&&host->_shaders?MIN(1u,egret_frame2d_project_shader_version()):0; };
    bridge[@"shader2dLanguage"] = ^NSString * { return @"msl"; };
    bridge[@"shader2d"] = ^BOOL(double number,NSString *description) {
        GameHost *host=owner;
        if (!host || host->_closed || !(number>=1 && number<=65535) || ![host->_shaders registerProgram:(uint32_t)number description:description]) return NO;
        // The pictures of the surface can be copied from now on. The program is not ready before the next one.
        if (host->_shaders.readsScreen) host->_surface.framebufferOnly=NO;
        return YES;
    };
    bridge[@"shader2dState"] = ^uint32_t(double number,double blend) {
        GameHost *host=owner;
        return host && host->_shaders && number>=1 && number<=65535 && blend>=0 && blend<EgretShaderBlends2D
            ? [host->_shaders stateOf:(uint32_t)number blend:(uint32_t)blend] : 2;
    };
    bridge[@"shader2dLog"] = ^NSString *(double number) {
        GameHost *host=owner;
        return (host && number>=1 && number<=65535 ? [host->_shaders logOf:(uint32_t)number] : nil) ?: @"{}";
    };
    bridge[@"releaseShader2d"] = ^(double number) { GameHost *host=owner;if (host && number>=1 && number<=65535) [host->_shaders releaseProgram:(uint32_t)number]; };
    // Actual Metal retained target operations. Do not expose the descriptor
    // capability if this host has no physical/simulated Metal device.
    bridge[@"projectSrgbBlendVersion"]=^uint32_t{GameHost *host=owner;return host&&host->_device?1u:0u;};
    bridge[@"projectLayerVersion"]=^uint32_t{GameHost *host=owner;return host&&host->_device?2u:0u;};
    bridge[@"layerEnsure"]=^BOOL{GameHost *host=owner;return host&&[host ensureLayerRenderer];};
    bridge[@"layerEpoch"]=^NSUInteger{GameHost *host=owner;return host?host->_rendererEpoch:0;};
    bridge[@"layerBake"]=^BOOL(JSValue *value){
        GameHost *host=owner;NSData *packet=bufferData(value,24+24+4096*88);
        return host&&host->_frame&&packet&&[host->_frame bakeLayer:packet error:NULL];
    };
    bridge[@"layerRelease"]=^BOOL(JSValue *value){
        GameHost *host=owner;NSData *packet=bufferData(value,16);
        return host&&host->_frame&&packet&&[host->_frame releaseLayer:packet error:NULL];
    };
    // The stage of such a game takes the size of the surface, which it reads as text before it opens and with each frame.
    bridge[@"projectViewportVersion"] = ^uint32_t { GameHost *host=owner; return host && host->_surface ? 1 : 0; };
    bridge[@"projectViewport"] = ^NSString * { GameHost *host=owner; return (host ? host->_viewport : nil) ?: @"null"; };
    // What a notch and the bar at the bottom cover belongs to the surface, or is of the colour given. A game made for
    // one orientation tells its width divided by its height, and any other 0.
    bridge[@"fillView"] = ^(BOOL keepsClear,uint32_t color,double aspect) {
        GameHost *host=owner;
        if (!host || host->_closed) return;
        host.view.backgroundColor=[UIColor colorWithRed:(color>>16&255)/255. green:(color>>8&255)/255. blue:(color&255)/255. alpha:1];
        host->_keepsClear=keepsClear;
        host->_viewportAspect=aspect;
        if (!host->_fillsView) {
            host->_fillsView=YES;
            [host setNeedsStatusBarAppearanceUpdate];
            [host setNeedsUpdateOfScreenEdgesDeferringSystemGestures];
        }
        [host fillView];
    };
    bridge[@"now"] = ^double { return CACurrentMediaTime()*1000; };
    bridge[@"worldFrameStatusV1"] = ^uint32_t { return [owner worldFrameStatus]; };
    bridge[@"diagnostics"] = @(_diagnose);
    bridge[@"decodeImage"] = ^NSDictionary *(JSValue *input) {
        GameHost *host=owner;
        if (!host || host->_closed) return nil;
        return EgretDecodeImageForJS(bufferData(input,16*1024*1024),host->_context);
    };
    EgretInstallRunRaster(bridge,^BOOL {
        GameHost *host=owner;
        return host && !host->_closed;
    });
    bridge[@"rasterizeGlyphs"] = ^BOOL(NSString *characters, int cell, int fontSize, JSValue *destination) {
        GameHost *host = owner;
        if (!host || host->_closed) return NO;
        NSData *pixels = EgretGlyphAtlas(characters,cell,fontSize);
        if (!pixels || !destination.isObject) return NO;
        JSContextRef context = destination.context.JSGlobalContextRef;
        JSValueRef exception = NULL, value = destination.JSValueRef;
        if (JSValueGetTypedArrayType(context,value,&exception) != kJSTypedArrayTypeArrayBuffer || exception) return NO;
        JSObjectRef buffer = JSValueToObject(context,value,&exception);
        if (!buffer || exception || JSObjectGetArrayBufferByteLength(context,buffer,&exception) != pixels.length || exception) return NO;
        void *target = JSObjectGetArrayBufferBytesPtr(context,buffer,&exception);
        if (!target || exception) return NO;
        memcpy(target,pixels.bytes,pixels.length);
        return YES;
    };
    _assetReads=[[AssetReads alloc] initWithBundle:NSBundle.mainBundle diagnostics:_diagnose completion:^(int identifier, NSString *status) {
        GameHost *host=owner;
        if (host && !host->_closed) [host->_context[@"EgretIosScene"] invokeMethod:@"textResult" withArguments:@[@(identifier),status]];
    }];
#if EGRET_ASSET_PACKS
    bridge[@"readAssetCache"] = ^BOOL(int identifier, NSString *path, NSString *format, int offset, int length) {
        GameHost *host=owner;
        return host && !host->_closed && [host->_assetReads startCached:identifier path:path format:format offset:offset length:length];
    };
    bridge[@"assetPackRead"] = ^BOOL(NSString *path, JSValue *hit) {
        GameHost *host=owner;
        if (!host || host->_closed || ![host->_assetReads isRemoteAsset:path]) return NO;
        if (hit.isObject) [host->_assetReads probeCache:path hit:^{
            GameHost *current=owner;
            if (current && !current->_closed && !current->_receipt[@"failure"]) [hit callWithArguments:@[]];
        }];
        return YES;
    };
#endif
    bridge[@"readText"] = ^BOOL(int identifier, NSString *path) { GameHost *host=owner; return host && [host->_assetReads start:identifier path:path format:@"text"]; };
    bridge[@"readBytes"] = ^BOOL(int identifier, NSString *path) { GameHost *host=owner; return host && [host->_assetReads start:identifier path:path format:@"bytes"]; };
    bridge[@"openChunks"] = ^BOOL(int identifier, NSString *path) { GameHost *host=owner; return host && [host->_assetReads start:identifier path:path format:@"chunks"]; };
    bridge[@"openRangeChunks"] = ^BOOL(int identifier,NSString *path,int offset,int length){GameHost *host=owner;return host && [host->_assetReads startRange:identifier path:path offset:offset length:length];};
    bridge[@"nextChunk"] = ^BOOL(int identifier) { GameHost *host=owner; return host && [host->_assetReads next:identifier]; };
    bridge[@"takeTextResult"] = ^NSString *(int identifier) { GameHost *host=owner; return host ? [host->_assetReads take:identifier] : nil; };
    bridge[@"takeBytesResult"] = ^JSValue *(int identifier) {
        GameHost *host=owner;
        return host ? EgretTransferBytes([host->_assetReads takeBytes:identifier],JSContext.currentContext) : nil;
    };
    bridge[@"cancelReadText"] = ^(int identifier) { GameHost *host=owner; if (host) [host->_assetReads cancel:identifier]; };
    _audio=[[GameAudio alloc] initWithAssets:_assetReads meter:[NSProcessInfo.processInfo.arguments containsObject:@"--egret-audio-meter"]];
    GameAudio *audio=_audio;
    bridge[@"audioPlay"] = ^int(NSString *path,double first,double count,BOOL loop,double gain,double pan) {
        return [audio play:path first:first count:count loop:loop gain:gain pan:pan];
    };
    bridge[@"audioGain"] = ^BOOL(int voice,double gain) { return [audio gain:gain voice:voice]; };
    bridge[@"audioStop"] = ^BOOL(int voice) { return [audio stop:voice]; };
    bridge[@"audioAlive"] = ^BOOL(int voice) { return [audio alive:voice]; };
    bridge[@"audioMaster"] = ^BOOL(double volume) { return [audio setMaster:volume]; };
    bridge[@"audioVoiceVersion"] = ^uint32_t { return egret_audio_voice_version(); };
    bridge[@"audioVoice"] = ^int(NSString *path,double first,double count,double start,BOOL loop,double gain,double pan,double rate) {
        return [audio voice:path first:first count:count start:start loop:loop gain:gain pan:pan rate:rate];
    };
    bridge[@"audioVoiceBegin"] = ^BOOL { return [audio beginVoices]; };
    bridge[@"audioVoiceGain"] = ^BOOL(int voice,double gain,double seconds) { return [audio gain:gain voice:voice seconds:seconds]; };
    bridge[@"audioVoiceRate"] = ^BOOL(int voice,double rate) { return [audio rate:rate voice:voice]; };
    bridge[@"audioVoicePan"] = ^BOOL(int voice,double pan) { return [audio pan:pan voice:voice]; };
    bridge[@"audioVoicePosition"] = ^double(int voice) { return [audio position:voice]; };
    bridge[@"audioStore"] = ^BOOL(NSString *name,JSValue *wav) { return [audio store:name bytes:bufferData(wav,16*1024*1024)]; };
    bridge[@"audioForget"] = ^BOOL(NSString *name) { return [audio forget:name]; };
    bridge[@"languages"] = ^NSString *{ return [NSLocale.preferredLanguages componentsJoinedByString:@","]; };
    bridge[@"saveRead"] = ^NSString *(NSString *key) { return [owner readSave:key]; };
    bridge[@"saveWrite"] = ^BOOL(NSString *key, NSString *value) { return [owner writeSave:key value:value]; };
    bridge[@"saveRemove"] = ^BOOL(NSString *key) { return [owner removeSave:key]; };
    bridge[@"failure"] = bridge[@"fail"] = ^(NSString *message) { [owner fail:message]; };
    bridge[@"ready"] = ^(int width,int height) {
        dispatch_async(dispatch_get_main_queue(), ^{ [owner scriptsReadyWithWidth:width height:height]; });
    };
    bridge[@"schedule"] = ^(int identifier, int delay) { [owner schedule:@(identifier) delay:delay]; };
    bridge[@"cancel"] = ^(int identifier) {
        GameHost *host = owner;
        if (host) [host->_timers removeObjectForKey:@(identifier)];
    };
    if ([NSBundle.mainBundle URLForResource:@"astc-pages" withExtension:@"json"]) {
        bridge[@"uploadMaterial"] = ^NSUInteger(int slot,int width,int height,JSValue *data) {
            GameHost *host=owner;
            NSData *pixels=bufferData(data,16*1024*1024);
            return host && pixels ? [host->_frame uploadMaterial:pixels slot:slot width:width height:height] : 0;
        };
    }
    bridge[@"uploadEtc2"]=^BOOL(int slot,JSValue *data){GameHost *host=owner;NSData *packet=bufferData(data,6*1024*1024);return host&&host->_frame&&packet&&[host->_frame uploadEtc2:packet slot:slot];};
    bridge[@"upload"] = ^BOOL(int slot, int width, int height, JSValue *data, BOOL worldColor, BOOL worldData) {
        GameHost *host = owner;
        NSData *pixels = bufferData(data,64*1024*1024);
        if (!host || !pixels || !host->_frame) return NO;
        return [host->_frame upload:pixels slot:slot width:width height:height worldColor:worldColor worldData:worldData];
    };
    // By the memory of the phone. The scripts keep pictures on the graphics card within it, and one frame within the limit.
    bridge[@"textureBudget"] = ^double { return egret_texture_budget(NSProcessInfo.processInfo.physicalMemory); };
    bridge[@"textureLimit"] = ^double { return EGRET_TEXTURE_LIMIT; };
    bridge[@"release"] = ^BOOL(int slot) {
        GameHost *host=owner;
        return host && host->_frame && [host->_frame releasePage:slot];
    };
    if (_startup) os_signpost_event_emit(_startup, OS_SIGNPOST_ID_EXCLUSIVE, "Scripts begin");
    for (NSString *name in @[@"bootstrap",@"scene"]) {
        NSURL *url = [NSBundle.mainBundle URLForResource:name withExtension:@"js"];
        NSError *error = nil;
        NSString *source = url ? [NSString stringWithContentsOfURL:url encoding:NSUTF8StringEncoding error:&error] : nil;
        if (!source) { [self fail:error.localizedDescription ?: @"Missing JavaScript bundle"]; return; }
        [_context evaluateScript:source withSourceURL:url];
        if (_receipt[@"failure"]) return;
    }
}
- (void)schedule:(NSNumber *)identifier delay:(int)delay {
    NSNumber *generation = @(++_timerGeneration);
    _timers[identifier] = generation;
    __weak GameHost *owner = self;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,(int64_t)MAX(0,delay)*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
        GameHost *host = owner;
        if (!host || ![host->_timers[identifier] isEqual:generation]) return;
        [host->_timers removeObjectForKey:identifier];
        [host->_context[@"EgretRuntimeTasks"] invokeMethod:@"fire" withArguments:@[identifier]];
    });
}
- (NSData *)packet:(NSUInteger)index {
    JSValue *scene = _context[@"EgretIosScene"], *frame = [scene invokeMethod:@"frame" withArguments:@[@(index)]];
    // The native decoder applies the smaller standalone EGR2 limit after identifying the packet.
    NSData *packet = EgretCaptureBuffer(frame,2 * 1024 * 1024,_frame.buffers);
    // A check draws a copy of each frame. A game that fills the window gives no next one before this.
    if (packet && _fillsView) [scene invokeMethod:@"confirmFrame" withArguments:@[@(index)]];
    return packet;
}
- (NSData *)residentPacket:(uint32_t)index {
    JSValue *frame = [_context[@"EgretIosScene"] invokeMethod:@"frame"
        withArguments:@[@(index),@(_rendererEpoch),@(_frame.confirmedFrameId)]];
    return EgretCaptureBuffer(frame,2 * 1024 * 1024,_frame.buffers);
}
- (NSData *)recoveryPacket:(uint32_t)index {
    JSValue *full = [_context[@"EgretIosScene"] invokeMethod:@"recoverWorldFrame"
        withArguments:@[@(_rendererEpoch),@(index)]];
    return EgretCaptureBuffer(full,2 * 1024 * 1024,_frame.buffers);
}
- (NSData *)batchFor:(uint32_t)frameId ordinal:(uint32_t)ordinal {
    JSValue *value = [_context[@"EgretIosScene"] invokeMethod:@"worldGeometryBatch"
        withArguments:@[@(_rendererEpoch),@(frameId),@(ordinal)]];
    return EgretCaptureBuffer(value,2 * 1024 * 1024,_frame.buffers);
}
- (BOOL)deliverPacket:(NSData *)packet target:(id<MTLTexture>)target drawable:(id<CAMetalDrawable>)drawable
                error:(NSError **)error {
#if EGRET_DUEL_DIAGNOSTICS
    _streamBatches = _streamBatchBytes = _largestBatch = 0;
#endif
    if (streamDraw(packet)) {
        const uint8_t format=((const uint8_t *)packet.bytes)[3];
        const BOOL segmented=packet.length>=172&&format=='B'&&(packetWord(packet,160)&4u);
        if (packet.length < streamHeaderLength(format) || packetWord(packet,160) > (segmented?7u:3u) || packetWord(packet,168) > (segmented?128u:64u)) {
            [_frame discardBatches];
            if (error) *error = [NSError errorWithDomain:@"EgretFrame" code:1
                userInfo:@{NSLocalizedDescriptionKey:@"Invalid World3D stream envelope"}];
            return NO;
        }
        uint32_t frameId = packetWord(packet,4), count = packetWord(packet,168);
        NSError *stageError = nil;
        uint32_t i=0;
        for (; i<count; ++i) @autoreleasepool {
            // Copy one JS-owned buffer, admit and upload it, then retire the temporary copy.
            // No drawable command is encoded until every batch validates against this draw.
            NSData *batch = [self batchFor:frameId ordinal:i];
            if (batch.length < (segmented?36u:24u) || memcmp(batch.bytes,segmented?"E3G2":"E3G1",4) || packetWord(batch,4)!=frameId ||
                packetWord(batch,8)!=i || packetWord(batch,12)!=count) {
                stageError = [NSError errorWithDomain:@"EgretFrame" code:1
                    userInfo:@{NSLocalizedDescriptionKey:@"Unexpected World3D geometry batch"}];
                break;
            }
            if (![_frame stageBatch:batch error:&stageError]) break;
#if EGRET_DUEL_DIAGNOSTICS
            _streamBatchBytes += batch.length;
            _largestBatch = MAX(_largestBatch,batch.length);
#endif
        }
#if EGRET_DUEL_DIAGNOSTICS
        _streamBatches=i;
#endif
        if (i != count) {
            [_frame discardBatches];
            if (error) *error = stageError;
            return NO;
        }
    }
    return [_frame draw:packet target:target drawable:drawable error:error];
}
- (BOOL)submitPacket:(NSData *)packet target:(id<MTLTexture>)target
            drawable:(id<CAMetalDrawable>)drawable recovery:(NSData **)recovery error:(NSError **)error {
    NSError *reason = nil;
    if (packet && [self deliverPacket:packet target:target drawable:drawable error:&reason]) return YES;
    if ([reason.domain isEqual:@"EgretFrame"] && reason.code == 4 && packet.length >= 8) {
        // Rust refused the predecessor. Recover this capture, without another update or input poll.
        uint8_t header[8];
        memcpy(header,packet.bytes,sizeof(header));
        uint32_t frameId;
        memcpy(&frameId,header+4,sizeof(frameId));
        NSData *full = [self recoveryPacket:frameId];
        const char *expected = header[3] == '7' ? "E3D7" : header[3] == '9' ? "E3D9" : header[3] == 'A' ? "E3DA" : header[3]=='B' ? "E3DB" :
            (header[3] == '3' ? "E3D1" : header[3] == '4' ? "E3D2" : "E3D5");
        NSUInteger streamLength = streamHeaderLength(header[3]);
        if (full.length < 8 || memcmp(full.bytes,expected,4) ||
            memcmp((const uint8_t *)full.bytes+4,header+4,sizeof(frameId)) ||
            (streamLength &&
                (full.length<streamLength || packet.length<streamLength ||
                 packetWord(full,160)!=(1 | packetWord(packet,160)) || packetWord(full,164)!=0))) {
            if (error) *error = [NSError errorWithDomain:@"EgretFrame" code:1
                userInfo:@{NSLocalizedDescriptionKey:@"Recovery returned the wrong World3D frame"}];
            return NO;
        }
        if (recovery) *recovery = full;
        reason = nil;
        if ([self deliverPacket:full target:target drawable:drawable error:&reason]) return YES;
    }
    if (error) *error = reason;
    return NO;
}
- (MetalFrame *)newRenderer:(NSError **)error {
    MetalFrame *renderer=[[MetalFrame alloc] initWithCache:[self rendererCache] error:error];
    renderer.textureLimit=EGRET_TEXTURE_LIMIT;
    renderer.shaders=_shaders;
    return renderer;
}
- (BOOL)ensureLayerRenderer {
    if(_closed||_suspended||!_device)return NO;
    if(_frame){_layerSession=YES;return YES;}
    NSError *error=nil;++_rendererEpoch;
    _frame=[self newRenderer:&error];
    _layerOpeningRenderer=!_ready&&_frame!=nil;
    if(_frame)_layerSession=YES;return _frame!=nil;
}
- (BOOL)restoreRenderer {
    NSError *error = nil;
    BOOL reuse=_layerOpeningRenderer&&_frame!=nil;_layerOpeningRenderer=NO;
    if(!reuse){++_rendererEpoch;_frame=[self newRenderer:&error];}
    JSValue *scene=_context[@"EgretIosScene"];
    BOOL published=_frame&&[[scene invokeMethod:@"publish" withArguments:@[@(!reuse)]] toBool];
    JSValue *restore=[scene valueForProperty:@"restoreLayersSync"];
    BOOL layers=published&&(restore.isUndefined||[[scene invokeMethod:@"restoreLayersSync" withArguments:@[@(_rendererEpoch)]] toBool]);
    if (!published||!layers) {
        [_frame releasePages];
        _frame = nil;
        [self fail:error.localizedDescription ?: @"Could not restore the scene atlas"];
        return NO;
    }
    return YES;
}
- (void)scriptsReadyWithWidth:(int)width height:(int)height {
    if (_closed) return;
    if (width < 1 || width > 16384 || height < 1 || height > 16384) { [self fail:@"Invalid game dimensions"]; return; }
    _stageSize = CGSizeMake(width,height);
    [self.view setNeedsLayout];
    [self.view layoutIfNeeded];
    if (_startup) os_signpost_event_emit(_startup, OS_SIGNPOST_ID_EXCLUSIVE, "Scene ready");
    _ready = YES;
    if (_suspended) return;
    if (!_device) {
        _label.text = @"Metal device unavailable";
        if (_diagnose) [self beginDiagnostics];
        return;
    }
    if (![self restoreRenderer]) return;
    if (_startup) os_signpost_event_emit(_startup, OS_SIGNPOST_ID_EXCLUSIVE, "Pages published");
    _label.hidden = YES;
    if (_diagnose) [self beginDiagnostics];
    else _surface.paused = NO;
}
- (void)beginDiagnostics {
#if EGRET_DUEL_DIAGNOSTICS
    if ([NSProcessInfo.processInfo.arguments containsObject:@"--egret-editor-check"] && !_receipt[@"nativeEditor"]) {
        if (_editorCheckPending || !self.view.window) return;
        _editorCheckPending=YES;
        __weak GameHost *owner=self;
        dispatch_async(dispatch_get_main_queue(), ^{
            GameHost *host=owner;
            if (!host || host->_closed) return;
            host->_editorCheckPending=NO;
            if (host->_suspended) return;
            NSDictionary *check=EgretCheckNativeEditor(host.view);
            host->_receipt[@"nativeEditor"]=check;
            for (NSString *key in check)
                if (![key isEqual:@"source"] && ![check[key] isEqual:@YES]) {
                    [host fail:[@"Controlled UIKit editor check failed: " stringByAppendingString:key]];
                    return;
                }
            [host beginDiagnostics];
        });
        return;
    }
    if ([NSProcessInfo.processInfo.arguments containsObject:@"--egret-yard"]) {
        if (!_device || !CGSizeEqualToSize(_stageSize,CGSizeMake(768,432))) { [self fail:@"Wrong native yard surface"]; return; }
        EgretCheckYardChain(self,_device,^(NSDictionary *result,NSError *error) {
            if (self->_closed) return;
            if (!result) { [self fail:error.localizedDescription ?: @"Yard check failed"]; return; }
            self->_receipt[@"profile"]=@"yard-chain";
            self->_receipt[@"yard"]=result;
            [self finishDiagnostic:@"passed"];
        });
        return;
    }
    if ([NSProcessInfo.processInfo.arguments containsObject:@"--egret-duel"]) {
        if (!_device || !CGSizeEqualToSize(_stageSize,CGSizeMake(768,432))) { [self fail:@"Wrong native duel surface"]; return; }
        EgretCheckStreamDuel(self,_device,^(NSDictionary *result,NSError *error) {
            if (self->_closed) return;
            if (!result) { [self fail:error.localizedDescription ?: @"Duel check failed"]; return; }
            self->_receipt[@"profile"]=@"stream-duel";
            self->_receipt[@"streamDuel"]=result;
            self->_tick=306;
            self->_awaitingPresentation=YES;
            self->_surface.paused=NO;
        });
        return;
    }
#endif
    NSData *initial = [self packet:0], *animated = [self packet:7];
    if (!initial || !animated) { [self fail:@"JavaScriptCore did not return two frame packets"]; return; }
    if (initial.length >= 4 && !memcmp(initial.bytes,"E3D",3)) {
        if (!_device) { [self fail:@"The World3D pixel check requires a Metal device"]; return; }
        // Compare both poses at one fixed frame number. The diagnostic tap alone
        // advances the fixture's authored glTF animation to its other endpoint.
        [self verifyWorld:(!memcmp(initial.bytes,"E3D5",4) ? animated : initial)];
        return;
    }
    _receipt[@"frame0"] = digest(initial);
    _receipt[@"frame7"] = digest(animated);
    if (!_device) { [self finishDiagnostic:@"metal-unavailable"]; return; }
    if (!_receipt[@"touchRouting"] && ![self verifyInputRouting]) {
        [self fail:@"Touch routing failed"]; return;
    }
    [self verify:initial animated:animated];
}
- (void)verifyWorld:(NSData *)initial {
    BOOL skinned = initial.length >= 4 && !memcmp(initial.bytes, "E3D5", 4);
    _receipt[@"profile"] = skinned ? @"portable-skin" : @"portable-world3d";
    // The reference view has one textured foreground mesh, a later rear mesh, and a HUD.
    // Retain actual sampled colors; the external verifier checks expected colors and the screenshot.
    if (!CGSizeEqualToSize(_stageSize,CGSizeMake(160,120))) { [self fail:@"Expected World3D fixture dimensions"]; return; }
    MTLTextureDescriptor *desc = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:160 height:120 mipmapped:NO];
    desc.usage = MTLTextureUsageRenderTarget;
    desc.storageMode = MTLStorageModePrivate;
    id<MTLTexture> target = [_device newTextureWithDescriptor:desc];
    NSError *error = nil;
    if (!target || ![_frame draw:initial target:target drawable:nil error:&error]) {
        [self fail:error.localizedDescription ?: @"World3D render target unavailable"]; return;
    }
    NSData *before = [_frame readback:target];
    NSObject *contact = [NSObject new];
    CGSize size = _surface.bounds.size;
    CGPoint center = CGPointMake(size.width/2,size.height/2);
    if (!before || ![self routeContact:@"down" contact:contact point:center] ||
        ![self routeContact:@"up" contact:contact point:center]) { [self fail:@"World3D touch failed"]; return; }
    NSData *moved = [self packet:skinned ? 7 : 8];
    if (!moved || ![_frame draw:moved target:target drawable:nil error:&error]) {
        [self fail:error.localizedDescription ?: @"World3D draw after touch failed"]; return;
    }
    NSData *after = [_frame readback:target];
    if (!after || [before isEqual:after]) { [self fail:@"Input did not change the foreground pixels"]; return; }
    const unsigned gatePoints[][2] = {{2,2},{10,10},{80,60},{105,60},{89,47},{80,45}};
    const unsigned skinPoints[][2] = {{2,2},{10,10},{66,67},{102,67},{102,43}};
    const unsigned (*points)[2] = skinned ? skinPoints : gatePoints;
    const size_t pointCount = skinned ? sizeof(skinPoints)/sizeof(*skinPoints) : sizeof(gatePoints)/sizeof(*gatePoints);
    NSMutableArray *frames = [NSMutableArray new];
    for (NSData *pixels in @[before,after]) {
        NSMutableArray *samples = [NSMutableArray new];
        for (size_t i = 0; i < pointCount; ++i) {
            const uint8_t *p = (const uint8_t *)pixels.bytes + 4*(points[i][1]*160 + points[i][0]);
            [samples addObject:@[@(p[2]),@(p[1]),@(p[0]),@(p[3])]];
        }
        [frames addObject:samples];
    }
    _receipt[@"worldSamples"] = frames;
    _receipt[@"pixelsBefore"] = digest(before);
    _receipt[@"pixelsAfter"] = digest(after);
    if (skinned) {
        uint32_t neutralIndex = 0, bentIndex = 0;
        if (initial.length < 8 || moved.length < 8 || memcmp(moved.bytes,"E3D5",4)) {
            [self fail:@"Expected two full skinned frames"]; return;
        }
        memcpy(&neutralIndex, (const uint8_t *)initial.bytes + 4, sizeof(neutralIndex));
        memcpy(&bentIndex, (const uint8_t *)moved.bytes + 4, sizeof(bentIndex));
        if (neutralIndex != 7 || bentIndex != neutralIndex) { [self fail:@"Pose capture ticks differ"]; return; }
        NSURL *dir = [NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
        if (!dir || ![before writeToURL:[dir URLByAppendingPathComponent:@"neutral.bgra"] options:NSDataWritingAtomic error:&error] ||
            ![after writeToURL:[dir URLByAppendingPathComponent:@"bent.bgra"] options:NSDataWritingAtomic error:&error]) {
            [self fail:error.localizedDescription ?: @"Cannot export World3D pose readback"]; return;
        }
        _receipt[@"frameIndex"] = @(neutralIndex);
        _receipt[@"neutralPacket"] = digest(initial);
        _receipt[@"bentPacket"] = digest(moved);
    }
    [self pauseInput];
    const uint8_t pixel[4] = {255,255,255,255};
    BOOL registered2D = [_frame upload:[NSData dataWithBytes:pixel length:4] slot:1 width:1 height:1 worldColor:NO];
    if (!registered2D || [_frame draw:moved target:target drawable:nil error:&error] ||
        ![error.domain isEqual:@"EgretFrame"] || error.code != 2) {
        [self fail:@"World3D accepted a 2D-only replacement"]; return;
    }
    _receipt[@"wrongPageUsageCode"] = @2;
    error = nil;
    [_frame releasePages];
    if ([_frame draw:moved target:target drawable:nil error:&error] ||
        ![error.domain isEqual:@"EgretFrame"] || error.code != 2) {
        [self fail:@"World3D draw accepted a released page"]; return;
    }
    _frame = nil;
    if (![self restoreRenderer]) return;
    [self resumeInput];
    NSData *resumed = [self packet:skinned ? 7 : 9];
    if (!resumed || (skinned && ![moved isEqual:resumed]) ||
        ![_frame draw:resumed target:target drawable:nil error:&error] ||
        ![after isEqual:[_frame readback:target]]) {
        [self fail:error.localizedDescription ?: @"World3D restoration changed the pixels"]; return;
    }
    _receipt[@"missingPageCode"] = @2;
    _receipt[@"restoredPixelsMatch"] = @YES;
    if (skinned && ![self verifyResidentWorld:target originalPixels:after]) return;
    _awaitingPresentation = YES;
    _surface.paused = NO;
}
- (BOOL)tapStageX:(unsigned)x y:(unsigned)y {
    CGSize size = _surface.bounds.size;
    CGPoint point = CGPointMake(x*size.width/_stageSize.width,y*size.height/_stageSize.height);
    NSObject *finger = [NSObject new];
    return [self routeContact:@"down" contact:finger point:point] &&
           [self routeContact:@"up" contact:finger point:point];
}
#if EGRET_DUEL_DIAGNOSTICS
- (MetalFrame *)duelRenderer { return _frame; }
- (NSDictionary *)yardCheckpoint {
    return [[_context[@"EgretObservedCheckpoint"] callWithArguments:@[]] toDictionary];
}
- (BOOL)awaitYardBackgroundRoundTrip:(void (^)(NSDictionary *))completion error:(NSError **)error {
    _yardForeground=[completion copy];
    _yardDidBackground=NO;
    NSURL *docs=[NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
    return [@"ready" writeToURL:[docs URLByAppendingPathComponent:@"yard-ready-for-background"]
                     atomically:YES encoding:NSUTF8StringEncoding error:error];
}
- (void)yardDidEnterBackground {
    if (!_yardForeground || !_yardReleased) return;
    _yardDidBackground=YES;
    NSURL *docs=[NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
    NSError *error=nil;
    if (![@"entered" writeToURL:[docs URLByAppendingPathComponent:@"yard-entered-background"]
                     atomically:YES encoding:NSUTF8StringEncoding error:&error]) [self fail:error.localizedDescription];
}
- (void)presentYardFrame:(uint32_t)frame completion:(void (^)(NSArray *viewport))completion {
    // Present this exact logical capture before the harness asks for a hot restart.
    _tick=frame;
    _yardPresented=[completion copy];
    _awaitingPresentation=YES;
    _surface.paused=NO;
}
- (BOOL)republishDuelPages {
    return [[_context[@"EgretIosScene"] invokeMethod:@"publish" withArguments:@[]] toBool];
}
- (MetalFrame *)independentDuelRenderer:(NSError **)error {
    MetalFrame *active=_frame;
    MetalFrame *reference=[[MetalFrame alloc] initWithDevice:_device error:error];
    reference.textureLimit=EGRET_TEXTURE_LIMIT;
    reference.shaders=_shaders;
    _frame=reference;
    BOOL ok=reference && [self republishDuelPages];
    _frame=active;
    return ok ? reference : nil;
}
- (BOOL)reference:(MetalFrame *)reference draw:(NSData *)full target:(id<MTLTexture>)target error:(NSError **)error {
    MetalFrame *active=_frame;
    _frame=reference;
    BOOL ok=[self deliverPacket:full target:target drawable:nil error:error];
    _frame=active;
    return ok;
}
- (BOOL)duelContact:(NSString *)phase finger:(NSObject *)finger {
    CGSize size=_surface.bounds.size;
    return [self routeContact:phase contact:finger point:CGPointMake(576*size.width/768,398*size.height/432)];
}
- (void)batchCount:(NSUInteger *)count bytes:(NSUInteger *)bytes largest:(NSUInteger *)largest {
    *count=_streamBatches; *bytes=_streamBatchBytes; *largest=_largestBatch;
}
#endif
- (BOOL)verifyResidentWorld:(id<MTLTexture>)target originalPixels:(NSData *)originalPixels {
    [_frame releasePages];
    if (![self restoreRenderer]) return NO;
    // This second Metal consumer sees only full snapshots, on its own queue and resource registry.
    NSError *error = nil;
    MetalFrame *actual = _frame;
    MetalFrame *reference = [[MetalFrame alloc] initWithDevice:_device error:&error];
    reference.textureLimit=EGRET_TEXTURE_LIMIT;
    reference.shaders=_shaders;
    _frame = reference;
    BOOL published = reference && [[_context[@"EgretIosScene"] invokeMethod:@"publish" withArguments:@[]] toBool];
    _frame = actual;
    if (!published) { [self fail:error.localizedDescription ?: @"Cannot publish the full-frame reference"]; return NO; }
    NSMutableArray *rows = [NSMutableArray new];
    for (uint32_t tick = 20; tick <= 25; tick++) {
        BOOL tapped = YES;
        if (tick == 21) tapped = [self tapStageX:145 y:10];       // camera only
        else if (tick == 22) tapped = [self tapStageX:80 y:60];  // pose only
        else if (tick == 23) tapped = [self tapStageX:145 y:108]; // one rigid mesh edited
        if (!tapped) { [self fail:@"Resident fixture input was refused"]; return NO; }
        if (tick == 25) {
            [_frame releasePages];
            if (_frame.residentMeshCount || _frame.confirmedFrameId != -1) {
                [self fail:@"Renderer release kept a mesh or predecessor"]; return NO;
            }
            if (![self restoreRenderer]) return NO;
        }
        NSData *packet = [self residentPacket:tick];
        BOOL delta = tick != 20 && tick != 25;
        if (packet.length < 164 || memcmp(packet.bytes,delta ? "E3D6" : "E3D5",4)) {
            [self fail:@"Unexpected resident packet format"]; return NO;
        }
        NSData *full = delta ? [self recoveryPacket:tick] : packet;
        if (full.length < 164 || memcmp(full.bytes,"E3D5",4)) { [self fail:@"Missing equivalent full frame"]; return NO; }
        uint32_t definitions;
        memcpy(&definitions,(const uint8_t *)packet.bytes + 12,sizeof(definitions));
        if (tick == 23) {
            // Reject this replacement, then retry the exact bytes against the prior committed meshes.
            const uint8_t white[4] = {255,255,255,255};
            BOOL replaced = [_frame upload:[NSData dataWithBytes:white length:sizeof(white)]
                slot:1 width:1 height:1 worldColor:NO];
            if (!replaced || [_frame draw:packet target:target drawable:nil error:&error] ||
                ![error.domain isEqual:@"EgretFrame"] || error.code != 2 ||
                _frame.confirmedFrameId != 22 || _frame.residentMeshCount != 2 ||
                ![[_context[@"EgretIosScene"] invokeMethod:@"publish" withArguments:@[]] toBool]) {
                [self fail:@"Rejected geometry replacement changed the predecessor"]; return NO;
            }
            error = nil;
            // The replacements now encode successfully. Abandon the entire command before commit.
            if (![_frame discardPreparedWorld:packet target:target error:&error] ||
                _frame.confirmedFrameId != 22 || _frame.residentMeshCount != 2 ||
                _frame.wireGeometryBytes || _frame.uploadedGeometryBytes) {
                [self fail:error.localizedDescription ?: @"Discarding a prepared command changed its predecessor"]; return NO;
            }
        }
        if (tick == 24) {
            // Retire native resources after capture to force a stale delta at the production receiver.
            [_frame releasePages];
            if (_frame.confirmedFrameId != -1 || _frame.residentMeshCount ||
                ![[_context[@"EgretIosScene"] invokeMethod:@"publish" withArguments:@[]] toBool]) {
                [self fail:@"Could not retire and republish pages for the missing-base check"]; return NO;
            }
        }
        NSData *recovery = nil;
        if (![self submitPacket:packet target:target drawable:nil recovery:&recovery error:&error] ||
            _frame.confirmedFrameId != tick || _frame.residentMeshCount != 2 ||
            (tick == 24 ? ![recovery isEqual:full] : recovery != nil)) {
            [self fail:error.localizedDescription ?: @"Resident submit or same-tick recovery failed"]; return NO;
        }
        NSData *captured = [_frame readback:target];
        if (!captured || ![reference draw:full target:target drawable:nil error:&error] ||
            ![captured isEqual:[reference readback:target]]) {
            [self fail:error.localizedDescription ?: @"Resident pixels differ from the full-frame renderer"]; return NO;
        }
        const uint8_t *bgra = captured.bytes;
        const uint8_t *camera = bgra + 4*(80*160 + 125), *geometry = bgra + 4*(78*160 + 113);
        [rows addObject:@{@"tick":@(tick), @"packetBytes":@(packet.length), @"fullBytes":@(full.length),
            @"definitions":@(definitions), @"acceptedGeometryBytes":@(_frame.wireGeometryBytes),
            @"uploadedBytes":@(_frame.uploadedGeometryBytes), @"recoveryBytes":@(recovery.length),
            @"pixels":digest(captured), @"cameraPixel":@[@(camera[2]),@(camera[1]),@(camera[0]),@(camera[3])],
            @"geometryPixel":@[@(geometry[2]),@(geometry[1]),@(geometry[0]),@(geometry[3])]}];
    }
    [reference releasePages];
    if (![self tapStageX:145 y:108] || ![self tapStageX:145 y:10] || ![self tapStageX:80 y:60] ||
        ![self submitPacket:[self residentPacket:26] target:target drawable:nil recovery:NULL error:&error] ||
        ![originalPixels isEqual:[_frame readback:target]]) {
        [self fail:error.localizedDescription ?: @"Restoring fixture controls changed the presented pose"]; return NO;
    }
    _receipt[@"residentFrames"] = rows;
    return YES;
}
- (void)verify:(NSData *)packet animated:(NSData *)animated {
    MTLTextureDescriptor *desc = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
        width:320 height:192 mipmapped:NO];
    desc.usage = MTLTextureUsageRenderTarget;
    desc.storageMode = MTLStorageModePrivate;
    id<MTLTexture> target = [_device newTextureWithDescriptor:desc];
    NSError *error = nil;
    if (!target || ![_frame draw:packet target:target drawable:nil error:&error]) {
        [self fail:error.localizedDescription ?: @"Missing offscreen render target"]; return;
    }
    NSData *first = [_frame readback:target];
    if (!first || ![_frame draw:animated target:target drawable:nil error:&error]) { [self fail:@"Animation draw failed"]; return; }
    NSData *next = [_frame readback:target];
    if (!next || [first isEqual:next]) { [self fail:@"Animation did not change the frame"]; return; }
    const uint8_t *bgra = first.bytes;
    const unsigned samples[][5] = {{0,0,0x47,0x47,0x63},{10,10,0x63,0x63,0x89},{20,17,0x89,0x89,0xbc},{20,44,0x63,0xbc,0xbc}};
    for (size_t i=0; i<sizeof(samples)/sizeof(samples[0]); i++) {
        const unsigned *s = samples[i];
        const uint8_t *actual = bgra+4*(s[1]*320+s[0]);
        if (abs((int)actual[2]-(int)s[2])>1 || abs((int)actual[1]-(int)s[3])>1 ||
            abs((int)actual[0]-(int)s[4])>1 || actual[3]!=255) { [self fail:@"Reference pixel differs"]; return; }
    }
    [_frame releasePages];
    if ([_frame draw:packet target:target drawable:nil error:&error] || ![error.domain isEqual:@"EgretFrame"] || error.code != 2) {
        [self fail:@"Released page was not refused"]; return;
    }
    _frame = nil;
    if (![self restoreRenderer]) return;
    if (![_frame draw:packet target:target drawable:nil error:&error] || ![first isEqual:[_frame readback:target]]) {
        [self fail:@"Restoring the renderer changed the pixels"]; return;
    }
    _receipt[@"pixels0"] = digest(first);
    _receipt[@"pixels7"] = digest(next);
    _receipt[@"sampleCount"] = @4;
    _receipt[@"missingPageCode"] = @2;
    _receipt[@"restoredPixelsMatch"] = @YES;
    // Observe a real layer presentation separately from the deterministic offscreen comparison.
    _awaitingPresentation = YES;
    _surface.paused = NO;
}
- (void)finishDiagnostic:(NSString *)status {
    [_editor retire];
    [_network close];
#if EGRET_APPLE_SERVICES
    [_appleServices close];
    _appleServices=nil;
#endif
#if EGRET_GAME_CENTER
    [_gameCenter close];
    _gameCenter=nil;
#endif
    [_senses close];
    _senses=nil;
    _surface.paused = YES;
#if EGRET_DUEL_DIAGNOSTICS
    NSDictionary *before=(_receipt[@"streamDuel"] || _receipt[@"yard"]) ? [_frame liveWorldResources] : nil;
#endif
    [_frame releasePages];
#if EGRET_DUEL_DIAGNOSTICS
    if (before) _receipt[@"duelNativeClose"]=@{@"before":before,@"after":[_frame liveWorldResources]};
#endif
    _frame = nil;
    __weak GameHost *owner = self;
    _context[@"EgretApple"][@"closed"] = ^(JSValue *result) {
        GameHost *host = owner;
        if (!host) return;
        int releases=[result[@"releases"] toInt32];
        host->_receipt[@"releasedAtlases"] = @(releases);
        NSArray *keys=@[@"inputReceipt",@"storageReceipt",@"assetReceipt",@"skinReceipt"
#if EGRET_DUEL_DIAGNOSTICS
            ,@"duelReceipt",@"encounterReceipt"
#endif
        ];
        for (NSString *key in keys) {
            JSValue *value=result[key];
            if (!value.isNull && !value.isUndefined) host->_receipt[key]=value.toObject;
        }
        if (host->_diagnose) host->_receipt[@"nativeAssetReads"] = [host->_assetReads diagnostics];
        [host->_audio close];
        [host->_assetReads close];
        if (releases != 1) [host fail:@"Unexpected scene release count"];
        else [host writeResult:status];
    };
    [_context evaluateScript:@"EgretIosScene.close().then(x=>EgretApple.closed(x),e=>EgretApple.fail(String(e)))"];
}
- (void)mtkView:(MTKView *)view drawableSizeWillChange:(CGSize)size {}
- (void)drawInMTKView:(MTKView *)view {
    if (_closed || _suspended || !_ready) return;
    if (_thermal.observed && _thermal.observed < _thermal.pressure)
        [self updateThermalPressure:_thermal.observed atTime:CACurrentMediaTime()];
    JSValue *scene=_context[@"EgretIosScene"];
    if(!_resizePacket&&_layerSession&&![[scene invokeMethod:@"captureReady" withArguments:@[]] toBool])return;
    id<CAMetalDrawable> drawable = view.currentDrawable;
    if (!drawable) return;
    if (_startup) {
        os_signpost_event_emit(_startup, OS_SIGNPOST_ID_EXCLUSIVE, "Drawable acquired");
#if !TARGET_OS_SIMULATOR
        os_log_t trace=_startup;
        [drawable addPresentedHandler:^(id<MTLDrawable> result) {
            if (result.presentedTime>0)
                os_signpost_event_emit(trace, OS_SIGNPOST_ID_EXCLUSIVE, "First presentation", "at %.6f",result.presentedTime);
        }];
#endif
    }
    BOOL retry = _resizePacket != nil;
    uint32_t index = retry ? _tick - 1 : _tick++;
    NSData *packet = _resizePacket ?: [self residentPacket:index];
    _resizePacket = nil;
    NSError *error = nil;
    if (_startup) os_signpost_event_emit(_startup, OS_SIGNPOST_ID_EXCLUSIVE, "Packet captured");
    if (![self submitPacket:packet target:drawable.texture drawable:drawable recovery:NULL error:&error]) {
        // MTKView owns this drawable until the callback returns. Reuse the
        // capture on the next callback, without replaying input or simulation.
        uint32_t size[2];
        if (!retry && [error.domain isEqual:@"EgretFrame"] && error.code == 1 &&
            egret_world3d_fit_metal_target(packet.bytes, packet.length, (uint32_t)drawable.texture.width,
                                          (uint32_t)drawable.texture.height, size)) {
            _resizePacket = packet;
            view.drawableSize = CGSizeMake(size[0], size[1]);
            return;
        }
        [self fail:error.localizedDescription ?: @"Invalid JavaScriptCore frame"];
        return;
    }
#if TARGET_OS_SIMULATOR || EGRET_JS_INSPECTOR
    if (_submissionProfile) [_submissionProfile submittedAtRate:view.preferredFramesPerSecond];
#endif
    if (_startup) {
        NSDictionary *stats=[_metalCache statistics];
        os_signpost_event_emit(_startup, OS_SIGNPOST_ID_EXCLUSIVE, "First submission",
            "libraries %.3f ms, pipelines %.3f ms, source compiles %u, offline loads %u",
            [stats[@"libraryMs"] doubleValue], [stats[@"pipelineMs"] doubleValue],
            [stats[@"sourceCompiles"] unsignedIntValue], [stats[@"libraryLoads"] unsignedIntValue]);
        _startup=nil;
    }
    if(_layerSession||_fillsView)[scene invokeMethod:@"confirmFrame" withArguments:@[@(index)]];
    if (_awaitingPresentation) {
        _awaitingPresentation = NO;
        // The simulator SDK does not expose the device presentation callback. The verifier reads
        // the actual Simulator screenshot and maps scene pixels into this window viewport.
        UIWindow *window = _surface.window;
        CGRect viewport = [_surface convertRect:_surface.bounds toView:window];
        CGSize screen = window.bounds.size;
        if (screen.width <= 0 || screen.height <= 0) { [self fail:@"Invalid presentation viewport"]; return; }
        _receipt[@"screenViewport"] = @[@(viewport.origin.x/screen.width),@(viewport.origin.y/screen.height),
                                        @(viewport.size.width/screen.width),@(viewport.size.height/screen.height)];
        _receipt[@"drawableSubmitted"] = @YES;
#if EGRET_DUEL_DIAGNOSTICS
        if (_yardPresented) {
            _surface.paused=YES;
            void (^complete)(NSArray *)=_yardPresented;
            _yardPresented=nil;
            complete(_receipt[@"screenViewport"]);
            return;
        }
#endif
        [self finishDiagnostic:@"passed"];
    }
}
- (void)suspendGame {
    if (_suspended || _closed) return;
    _suspended = YES;
#if TARGET_OS_SIMULATOR || EGRET_JS_INSPECTOR
    [_submissionProfile pause];
#endif
#if EGRET_APPLE_SERVICES
    [_appleServices setSuspended:YES];
#endif
#if EGRET_GAME_CENTER
    [_gameCenter setSuspended:YES];
#endif
    [_senses setSuspended:YES];
    [self stopThermalPacing];
    _resizePacket = nil;
    [_audio suspend];
    _surface.paused = YES;
    [self pauseInput];
    __unused MTLCommandBufferStatus lastCommand = [_frame waitForLastScheduledCommand];
    [_frame releasePages];
#if EGRET_DUEL_DIAGNOSTICS
    if (_yardForeground) {
        _yardReleased=[_frame liveWorldResources];
        _yardGPUWorkScheduled = lastCommand == MTLCommandBufferStatusScheduled || lastCommand == MTLCommandBufferStatusCompleted;
    }
#endif
    _frame = nil;
}
- (void)resumeGame {
    if (!_suspended || _closed) return;
    _suspended = NO;
#if EGRET_GAME_CENTER
    [_gameCenter setSuspended:NO];
#endif
    [_senses setSuspended:NO];
    [self startThermalPacing];
    [_audio resume];
    if (!_ready || !_device) { [self resumeInput]; if (_ready && _diagnose && !_finished) [self beginDiagnostics]; return; }
    if (_device && !_finished && [self restoreRenderer]) {
        [self resumeInput];
        if (_receipt[@"failure"]) return;
#if EGRET_DUEL_DIAGNOSTICS
        if (_yardForeground) {
            if (_yardDidBackground) {
                void (^complete)(NSDictionary *)=_yardForeground;
                _yardForeground=nil;
                complete(@{@"enteredBackground":@YES,@"becameActive":@YES,@"released":_yardReleased,
                           @"gpuWorkScheduled":@(_yardGPUWorkScheduled),
                           @"pid":@(NSProcessInfo.processInfo.processIdentifier)});
                _yardReleased=nil;
            }
            return;
        }
#endif
        if (_diagnose) [self beginDiagnostics];
        else { _label.hidden = YES; _surface.paused = NO; }
    }
}
- (EgretMetalCache *)rendererCache {
    if (_prime) {
        dispatch_block_wait(_prime, DISPATCH_TIME_FOREVER);
        _prime=nil;
    }
    return _metalCache;
}
- (void)didReceiveMemoryWarning {
    [super didReceiveMemoryWarning];
    [_frame.buffers trim];
    [_shaders purge];
    // iOS warns once before it ends a program, so the pictures that no frame shows go at once.
    JSValue *scene=_closed ? nil : _context[@"EgretIosScene"];
    if (_ready && scene.isObject && [scene hasProperty:@"memoryPressure"])
        [scene invokeMethod:@"memoryPressure" withArguments:@[@"critical"]];
    if (_prime) {
        // Never wait for compilation while handling pressure. Abandon the private cache.
        dispatch_block_cancel(_prime);
        _prime=nil;
        _metalCache=[[EgretMetalCache alloc] initWithDevice:_device];
    } else [_metalCache purge];
}
- (void)closeGame {
    if (_closed) return;
    _closed = YES;
    [self stopThermalPacing];
    _resizePacket = nil;
    [_editor retire];
    [_network close];
#if EGRET_APPLE_SERVICES
    [_appleServices close];
    _appleServices=nil;
#endif
#if EGRET_GAME_CENTER
    [_gameCenter close];
    _gameCenter=nil;
#endif
    [_senses close];
    _senses=nil;
    [_audio close];
    [_assetReads close];
    _surface.contact = nil;
    [_touchIds removeAllObjects];
    _surface.paused = YES;
    [_frame waitForLastScheduledCommand];
    [_frame releasePages];
    _frame = nil;
    if (_prime) dispatch_block_cancel(_prime);
    _prime = nil;
    _metalCache = nil;
    _shaders = nil;
    _startup = nil;
    JSContext *context = _context;
    if (!context) return;
    // A disconnected scene can still be opening. Keep the host, JSC and its timers alive until
    // the engine has actually returned the resource lease or reported the close failure.
    context[@"EgretApple"][@"retired"] = ^(NSString *message) {
        if (message.length) [self fail:message];
        [self->_timers removeAllObjects];
        self->_context[@"EgretApple"][@"retired"] = nil;
        self->_context = nil;
    };
    [context evaluateScript:@"Promise.resolve().then(()=>EgretIosScene.close()).then(()=>EgretApple.retired(''),e=>EgretApple.retired(String(e)))"];
    __weak GameHost *owner = self;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,10*NSEC_PER_SEC),dispatch_get_main_queue(),^{
        GameHost *host = owner;
        if (!host || !host->_context) return;
        [host fail:@"Scene retirement timed out"];
        [host->_timers removeAllObjects];
        host->_context[@"EgretApple"][@"retired"] = nil;
        host->_context = nil;
    });
}
@end
