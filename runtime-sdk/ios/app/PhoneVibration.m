// SPDX-License-Identifier: Apache-2.0
#import "PhoneVibration.h"
#import <CoreHaptics/CoreHaptics.h>

@implementation EgretPhoneVibration {
    EgretSenseReply _reply;
    CHHapticEngine *_engine;
    id<CHHapticPatternPlayer> _player;
}
- (instancetype)initWithReply:(EgretSenseReply)reply {
    // Every iPhone of the systems that this player runs on has them.
    if (!CHHapticEngine.capabilitiesForHardware.supportsHaptics || !(self=[super init])) return nil;
    _reply=[reply copy];
    return self;
}
/// The times of a page: on, off, on and so on, in milliseconds. A new vibration takes the place of the last.
- (void)ask:(NSDictionary *)question request:(uint32_t)request {
    NSArray *pattern=question[@"pattern"];
    if (![pattern isKindOfClass:NSArray.class] || pattern.count>100) {
        _reply(request,NO,@"Invalid vibration");
        return;
    }
    [self stop];
    NSMutableArray<CHHapticEvent *> *events=[NSMutableArray array];
    double at=0;
    for (NSUInteger i=0; i<pattern.count; i++) {
        double seconds=MAX(0,[pattern[i] doubleValue])/1000;
        if (i%2==0 && seconds>0) [events addObject:[[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticContinuous
            parameters:@[[[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:1],
                         [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness value:.5]]
            relativeTime:at duration:seconds]];
        at+=seconds;
    }
    NSError *error=events.count ? [self play:events] : nil;
    _reply(request,!error,error ? @"The phone does not vibrate now" : @"true");
    if (error) NSLog(@"Egret: vibration: %@",error.localizedDescription);
}
- (NSError *)play:(NSArray<CHHapticEvent *> *)events {
    NSError *error=nil;
    CHHapticPattern *pattern=[[CHHapticPattern alloc] initWithEvents:events parameters:@[] error:&error];
    if (!pattern) return error;
    if (!_engine) {
        _engine=[[CHHapticEngine alloc] initAndReturnError:&error];
        if (!_engine) return error;
        // The sounds of the game go on as they are, and the engine rests when nothing vibrates.
        _engine.playsHapticsOnly=YES;
        _engine.autoShutdownEnabled=YES;
        // After a failure of the system service every player is lost. The next vibration makes its own.
        __weak EgretPhoneVibration *owner=self;
        _engine.resetHandler=^{ dispatch_async(dispatch_get_main_queue(), ^{ [owner forget]; }); };
    }
    _player=[_engine createPlayerWithPattern:pattern error:&error];
    if (!_player || ![_engine startAndReturnError:&error] || ![_player startAtTime:CHHapticTimeImmediate error:&error]) {
        [self forget];
        return error;
    }
    return nil;
}
- (void)forget {
    _player=nil;
    _engine=nil;
}
- (void)cancel:(uint32_t)request {}
- (void)stop {
    [_player stopAtTime:CHHapticTimeImmediate error:NULL];
    _player=nil;
}
@end
