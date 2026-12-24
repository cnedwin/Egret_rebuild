// SPDX-License-Identifier: Apache-2.0
#import "PhoneSenses.h"
#import <UIKit/UIKit.h>
#if EGRET_VIBRATE
#import "PhoneVibration.h"
#endif
#if EGRET_MOTION
#import "PhoneMotion.h"
#endif
#if EGRET_LOCATION
#import "PhoneLocation.h"
#endif

@implementation EgretSenseFeed {
    EgretSenseReply _reply;
    NSDictionary *_newest;
    uint32_t _count, _request, _after;
}
- (instancetype)initWithReply:(EgretSenseReply)reply {
    if ((self=[super init])) _reply=[reply copy];
    return self;
}
- (void)answer:(uint32_t)request after:(uint32_t)after {
    _request=request;
    _after=after;
    [self tell];
}
- (void)publish:(NSDictionary *)fields {
    _newest=fields;
    _count++;
    [self tell];
}
- (void)tell {
    if (!_request || !_newest || _count<=_after) return;
    uint32_t request=_request;
    _request=0;
    NSMutableDictionary *answer=[_newest mutableCopy];
    answer[@"at"]=@(_count);
    NSData *json=[NSJSONSerialization dataWithJSONObject:answer options:0 error:NULL];
    _reply(request,json!=nil,json ? [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding] : @"Invalid answer of a sense");
}
- (void)cancel:(uint32_t)request { if (_request==request) _request=0; }
- (void)clear {
    _newest=nil;
    _request=0;
}
@end

/// The screen of the phone, which does not dim while the game asks for that and is seen.
@interface EgretPhoneAwake : NSObject <EgretPhoneSense>
- (instancetype)initWithReply:(EgretSenseReply)reply;
@end
@implementation EgretPhoneAwake {
    EgretSenseReply _reply;
    BOOL _on;
}
- (instancetype)initWithReply:(EgretSenseReply)reply {
    if ((self=[super init])) _reply=[reply copy];
    return self;
}
- (void)ask:(NSDictionary *)question request:(uint32_t)request {
    _on=[question[@"on"] isEqual:@YES];
    UIApplication.sharedApplication.idleTimerDisabled=_on;
    _reply(request,YES,@"true");
}
- (void)cancel:(uint32_t)request {}
- (void)stop { [self setSuspended:YES]; }
- (void)setSuspended:(BOOL)suspended {
    if (_on) UIApplication.sharedApplication.idleTimerDisabled=!suspended;
}
@end

@implementation EgretPhoneSenses {
    EgretSenseReply _reply;
    NSMutableDictionary<NSString *,id<EgretPhoneSense>> *_senses;
}
- (instancetype)initWithReply:(EgretSenseReply)reply {
    if (!(self=[super init])) return nil;
    _reply=[reply copy];
    _senses=[NSMutableDictionary dictionary];
    _senses[@"egret.keepAwake"]=[[EgretPhoneAwake alloc] initWithReply:reply];
    // A phone that lacks one gives none, and the page of the game has no name of it either.
#if EGRET_VIBRATE
    _senses[@"egret.vibrate"]=[[EgretPhoneVibration alloc] initWithReply:reply];
#endif
#if EGRET_MOTION
    _senses[@"egret.motion"]=[[EgretPhoneMotion alloc] initWithReply:reply];
#endif
#if EGRET_LOCATION
    _senses[@"egret.location"]=[[EgretPhoneLocation alloc] initWithReply:reply];
#endif
    return self;
}
- (NSString *)names {
    return [[_senses.allKeys componentsJoinedByString:@" "] stringByReplacingOccurrencesOfString:@"egret." withString:@""];
}
- (void)dispatchJobs:(NSArray *)jobs {
    for (NSDictionary *job in jobs) {
        uint32_t request=[job[@"id"] unsignedIntValue];
        if ([job[@"cancel"] boolValue]) {
            for (id<EgretPhoneSense> sense in _senses.allValues) [sense cancel:request];
            continue;
        }
        NSData *json=[job[@"json"] dataUsingEncoding:NSUTF8StringEncoding];
        NSDictionary *question=json ? [NSJSONSerialization JSONObjectWithData:json options:0 error:NULL] : nil;
        id<EgretPhoneSense> sense=_senses[job[@"action"]];
        if (sense && [question isKindOfClass:NSDictionary.class]) [sense ask:question request:request];
        else _reply(request,NO,@"Invalid question to a sense");
    }
}
- (void)setSuspended:(BOOL)suspended {
    for (id<EgretPhoneSense> sense in _senses.allValues) {
        if ([sense respondsToSelector:@selector(setSuspended:)]) [sense setSuspended:suspended];
        else if (suspended) [sense stop];
    }
}
- (void)close {
    [self setSuspended:YES];
    [_senses removeAllObjects];
}
@end
