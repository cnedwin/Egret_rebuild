// SPDX-License-Identifier: Apache-2.0
#import "PhoneMotion.h"
#import <CoreMotion/CoreMotion.h>

/// One g in metres per second squared.
static const double GRAVITY=9.80665;
/// Milliseconds between two events. A phone rounds them to what its sensors have: an iPhone 15 Pro Max gives 67 a second
/// for these, and only 33 for the 60 that one would ask for.
static const int INTERVAL=15;

@implementation EgretPhoneMotion {
    CMMotionManager *_sensors;
    EgretSenseFeed *_feed;
    EgretSenseReply _reply;
}
- (instancetype)initWithReply:(EgretSenseReply)reply {
    if (!(self=[super init])) return nil;
    _sensors=[CMMotionManager new];
    if (!_sensors.deviceMotionAvailable) return nil;
    _reply=[reply copy];
    _feed=[[EgretSenseFeed alloc] initWithReply:reply];
    return self;
}
- (void)ask:(NSDictionary *)question request:(uint32_t)request {
    if ([question[@"stop"] boolValue]) {
        [self stop];
        _reply(request,YES,@"true");
        return;
    }
    uint32_t after=[question[@"after"] unsignedIntValue];
    if (!after) {
        [self stop];
        BOOL orientation=[question[@"orientation"] boolValue], motion=[question[@"motion"] boolValue];
        EgretSenseFeed *feed=_feed;
        _sensors.deviceMotionUpdateInterval=INTERVAL/1000.;
        // The first of these has no compass in it, which a magnet or a car would turn. A page gets the same.
        [_sensors startDeviceMotionUpdatesUsingReferenceFrame:CMAttitudeReferenceFrameXArbitraryZVertical
            toQueue:NSOperationQueue.mainQueue withHandler:^(CMDeviceMotion *now, NSError *error) {
                if (now) [feed publish:fields(now,orientation,motion)];
            }];
    }
    [_feed answer:request after:after];
}
/// The axes of a page are those of Apple. The signs of the acceleration are not: at rest on a table, z is 9.8 in a page
/// and -1 here.
static NSDictionary *fields(CMDeviceMotion *now, BOOL orientation, BOOL motion) {
    NSMutableDictionary *fields=[NSMutableDictionary dictionaryWithObject:@(INTERVAL) forKey:@"interval"];
    if (orientation) {
        CMQuaternion q=now.attitude.quaternion;
        fields[@"turned"]=@[@(q.x),@(q.y),@(q.z),@(q.w)];
    }
    if (motion) {
        CMAcceleration own=now.userAcceleration, weight=now.gravity;
        CMRotationRate spin=now.rotationRate;
        fields[@"acceleration"]=@[@(-own.x*GRAVITY),@(-own.y*GRAVITY),@(-own.z*GRAVITY)];
        fields[@"gravity"]=@[@(-(own.x+weight.x)*GRAVITY),@(-(own.y+weight.y)*GRAVITY),@(-(own.z+weight.z)*GRAVITY)];
        fields[@"spin"]=@[@(spin.x),@(spin.y),@(spin.z)];
    }
    return fields;
}
- (void)cancel:(uint32_t)request { [_feed cancel:request]; }
- (void)stop {
    [_sensors stopDeviceMotionUpdates];
    [_feed clear];
}
@end
