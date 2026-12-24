// SPDX-License-Identifier: Apache-2.0
#import "PhoneLocation.h"
#import <CoreLocation/CoreLocation.h>

/// The codes of an error in a page.
enum { DENIED=1, UNAVAILABLE=2 };
/// The system begins with the last place that it knew. One of longer ago than this is not where the phone is now.
static const NSTimeInterval RECENT=10;

@interface EgretPhoneLocation () <CLLocationManagerDelegate>
@end
@implementation EgretPhoneLocation {
    CLLocationManager *_manager;
    EgretSenseFeed *_feed;
    EgretSenseReply _reply;
    NSMutableArray<NSNumber *> *_asking;
    BOOL _open, _wanted, _exact, _suspended;
}
- (instancetype)initWithReply:(EgretSenseReply)reply {
    if (!(self=[super init])) return nil;
    _reply=[reply copy];
    _feed=[[EgretSenseFeed alloc] initWithReply:reply];
    _asking=[NSMutableArray array];
    _manager=[CLLocationManager new];
    // The game is on the screen all the time that it looks, and a phone that lies still is a place too.
    _manager.pausesLocationUpdatesAutomatically=NO;
    _manager.delegate=self;
    return self;
}
- (BOOL)allowed {
    CLAuthorizationStatus status=_manager.authorizationStatus;
    return status==kCLAuthorizationStatusAuthorizedWhenInUse || status==kCLAuthorizationStatusAuthorizedAlways;
}
- (void)settle:(uint32_t)request { _reply(request,YES,self.allowed ? @"{\"granted\":true}" : @"{\"granted\":false}"); }

- (void)ask:(NSDictionary *)question request:(uint32_t)request {
    if ([question[@"permission"] boolValue]) {
        if (_manager.authorizationStatus!=kCLAuthorizationStatusNotDetermined) { [self settle:request]; return; }
        [_asking addObject:@(request)];
        if (_asking.count==1) [_manager requestWhenInUseAuthorization];
        return;
    }
    if ([question[@"stop"] boolValue]) {
        [self stop];
        _reply(request,YES,@"true");
        return;
    }
    uint32_t after=[question[@"after"] unsignedIntValue];
    if (!after) {
        [self stop];
        _wanted=YES;
        _exact=[question[@"highAccuracy"] boolValue];
        if (!_suspended) [self look];
    }
    [_feed answer:request after:after];
}
- (void)look {
    if (!self.allowed) { [self lose:DENIED because:@"User denied Geolocation"]; return; }
    _open=YES;
    _manager.desiredAccuracy=_exact ? kCLLocationAccuracyBest : kCLLocationAccuracyHundredMeters;
    [_manager startUpdatingLocation];
}
- (void)lose:(int)code because:(NSString *)message { [_feed publish:@{@"error":@(code),@"message":message}]; }
- (void)cancel:(uint32_t)request {
    [_asking removeObject:@(request)];
    [_feed cancel:request];
}
/// The question of the system goes on when the game is not seen: it covers the game itself. That of the game does too: it
/// asks anew when it is seen again, but one that was still loading did not hear that it was away, and waits.
- (void)setSuspended:(BOOL)suspended {
    _suspended=suspended;
    if (suspended) [self rest];
    else if (_wanted) [self look];
}
- (void)rest {
    if (_open) [_manager stopUpdatingLocation];
    _open=NO;
}
- (void)stop {
    _wanted=NO;
    [self rest];
    [_feed clear];
}

- (void)locationManagerDidChangeAuthorization:(CLLocationManager *)manager {
    if (manager.authorizationStatus==kCLAuthorizationStatusNotDetermined) return;
    NSArray<NSNumber *> *answered=[_asking copy];
    [_asking removeAllObjects];
    for (NSNumber *request in answered) [self settle:request.unsignedIntValue];
    // The user can take it back in the settings while the game goes on.
    if (_open && !self.allowed) [self lose:DENIED because:@"User denied Geolocation"];
}
- (void)locationManager:(CLLocationManager *)manager didUpdateLocations:(NSArray<CLLocation *> *)locations {
    CLLocation *place=locations.lastObject;
    if (!_open || place.horizontalAccuracy<0 || place.timestamp.timeIntervalSinceNow< -RECENT) return;
    NSMutableDictionary *fields=[@{@"latitude":@(place.coordinate.latitude),@"longitude":@(place.coordinate.longitude),
        @"accuracy":@(place.horizontalAccuracy),@"timestamp":@(floor(place.timestamp.timeIntervalSince1970*1000))} mutableCopy];
    if (place.verticalAccuracy>0) {
        fields[@"altitude"]=@(place.altitude);
        fields[@"altitudeAccuracy"]=@(place.verticalAccuracy);
    }
    if (place.speed>=0) fields[@"speed"]=@(place.speed);
    // A phone that stands still goes nowhere.
    if (place.speed>0 && place.course>=0) fields[@"heading"]=@(place.course);
    [_feed publish:fields];
}
- (void)locationManager:(CLLocationManager *)manager didFailWithError:(NSError *)error {
    // A refusal comes with the change of the permission.
    if (_open && error.code!=kCLErrorDenied) [self lose:UNAVAILABLE because:@"The phone does not know where it is"];
}
@end
