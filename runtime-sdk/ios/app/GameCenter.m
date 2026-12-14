// SPDX-License-Identifier: Apache-2.0
#import "GameCenter.h"
#import <CoreFoundation/CoreFoundation.h>
#import <math.h>
#if TARGET_OS_IOS
#import <GameKit/GameKit.h>
#import <UIKit/UIKit.h>
@interface EgretGameKit : NSObject <EgretGameCenterProvider>
@property(nonatomic,weak) UIViewController *presenter;
@end
#endif

static BOOL integerInRange(id value, double low, double high) {
    if (![value isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)value)==CFBooleanGetTypeID()) return NO;
    double x=[value doubleValue];
    return x>=low && x<=high && x==trunc(x);
}

static NSDictionary *objectFromData(NSData *data) {
    if (!data.length || data.length>65536) return nil;
    id object=[NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
    return [object isKindOfClass:NSDictionary.class] ? object : nil;
}

static NSSet *identifiers(id list) {
    if (![list isKindOfClass:NSArray.class] || [list count]>100) return nil;
    NSMutableSet *ids=[NSMutableSet set];
    for (id key in list) {
        if (![key isKindOfClass:NSString.class] || [key length]>100 ||
            [key rangeOfString:@"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\\z" options:NSRegularExpressionSearch].location==NSNotFound ||
            [ids containsObject:key]) return nil;
        [ids addObject:key];
    }
    return [ids copy];
}

@implementation EgretGameCenter {
    id<EgretGameCenterProvider> _provider;
    EgretGameCenterReply _reply;
    NSSet *_boards, *_achievements;
    uint32_t _active, _lastID;
    BOOL _suspended, _authenticating;
    dispatch_block_t _deferred;
    NSTimer *_timeout;
}
#if TARGET_OS_IOS
- (instancetype)initWithProfile:(NSData *)profile presenter:(UIViewController *)presenter reply:(EgretGameCenterReply)reply {
    EgretGameKit *provider=[EgretGameKit new];
    provider.presenter=presenter;
    return [self initWithProfile:profile provider:provider reply:reply];
}
#endif

- (instancetype)initWithProfile:(NSData *)data provider:(id<EgretGameCenterProvider>)provider reply:(EgretGameCenterReply)reply {
    if (!(self=[super init])) return nil;
    NSDictionary *profile=objectFromData(data), *center=profile[@"gameCenter"];
    NSMutableSet *keys=[NSMutableSet setWithArray:@[@"schemaVersion",@"gameCenter"]];
#if EGRET_APPLE_SIGN_IN
    [keys addObject:@"signInWithApple"];
#endif
#if EGRET_STORE_KIT
    [keys addObject:@"storeKit"];
#endif
    if (!profile || ![keys isEqualToSet:[NSSet setWithArray:profile.allKeys]] || !integerInRange(profile[@"schemaVersion"],1,1) ||
        ![center isKindOfClass:NSDictionary.class] || center.count!=2) return nil;
    _boards=identifiers(center[@"leaderboardIDs"]);
    _achievements=identifiers(center[@"achievementIDs"]);
    if (!_boards || !_achievements || !provider || !reply) return nil;
    _provider=provider;
    _reply=[reply copy];
    return self;
}

- (BOOL)valid:(NSDictionary *)command {
    NSString *op=command[@"operation"];
    if (![op isKindOfClass:NSString.class]) return NO;
    if (command.count==1)
        return [op isEqual:@"status"] || [op isEqual:@"authenticate"] ||
            ([op isEqual:@"showLeaderboards"] && _boards.count) ||
            ([op isEqual:@"showAchievements"] && _achievements.count);
    if (command.count!=3) return NO;
    // Scores use exact JavaScript integers. GameKit percentages are whole numbers.
    if ([op isEqual:@"submitScore"]) return [command[@"leaderboardID"] isKindOfClass:NSString.class] &&
        [_boards containsObject:command[@"leaderboardID"]] && integerInRange(command[@"score"],-9007199254740991.,9007199254740991.);
    if ([op isEqual:@"reportAchievement"]) return [command[@"achievementID"] isKindOfClass:NSString.class] &&
        [_achievements containsObject:command[@"achievementID"]] && integerInRange(command[@"percentComplete"],0,100);
    return NO;
}

- (void)retire {
    [_timeout invalidate];
    _timeout=nil;
    _active=0;
    _deferred=nil;
    [_provider cancel];
}

- (void)finish:(uint32_t)request failure:(NSString *)failure {
    if (request!=_active || !_reply || _deferred) return;
    [_timeout invalidate];
    if (_suspended) {
        __weak EgretGameCenter *owner=self;
        _deferred=^{ [owner finish:request failure:failure]; };
        return;
    }
    BOOL auth=_authenticating;
    [self retire];
    if (auth && !failure && ![_provider authenticated]) failure=@"GAME_CENTER_NOT_AUTHENTICATED";
    _reply(request,!failure,failure ?: (auth ? @"{\"authenticated\":true}" : @"{\"ok\":true}"));
}

- (void)start:(uint32_t)request json:(id)json {
    NSDictionary *command=nil;
    if ([json isKindOfClass:NSString.class] && [json length]<=1024)
        command=objectFromData([json dataUsingEncoding:NSUTF8StringEncoding]);
    if (![self valid:command]) { _reply(request,NO,@"GAME_CENTER_INVALID_REQUEST"); return; }
    if (_suspended) { _reply(request,NO,@"GAME_CENTER_SUSPENDED"); return; }
    NSString *op=command[@"operation"];
    BOOL auth=[op isEqual:@"authenticate"];
    if ([op isEqual:@"status"] || (auth && [_provider authenticated])) {
        _reply(request,YES,[_provider authenticated] ? @"{\"authenticated\":true}" : @"{\"authenticated\":false}");
        return;
    }
    if (_active) { _reply(request,NO,@"GAME_CENTER_BUSY"); return; }
    if (!auth && ![_provider authenticated]) { _reply(request,NO,@"GAME_CENTER_NOT_AUTHENTICATED"); return; }
    _active=request;
    _authenticating=auth;
    __weak EgretGameCenter *owner=self;
    _timeout=[NSTimer scheduledTimerWithTimeInterval:180 repeats:NO block:^(NSTimer *timer){
        [owner finish:request failure:@"GAME_CENTER_TIMEOUT"];
    }];
    [_provider performCommand:command completion:^(NSString *failure){
        [owner finish:request failure:failure];
    }];
}

- (void)dispatchJobs:(NSArray *)jobs {
    for (id job in jobs) {
        if (!_reply) return;
        if (![job isKindOfClass:NSDictionary.class] || !integerInRange(job[@"id"],1,INT32_MAX)) continue;
        uint32_t request=[job[@"id"] unsignedIntValue];
        if ([job[@"cancel"] isEqual:@YES]) {
            if (_active==request) [self retire];
        } else if (request>_lastID) {
            _lastID=request;
            [self start:request json:job[@"json"]];
        }
    }
}

- (void)setSuspended:(BOOL)suspended {
    if (!_reply || _suspended==suspended) return;
    _suspended=suspended;
    if (!suspended && _deferred) {
        dispatch_block_t deliver=_deferred;
        _deferred=nil;
        deliver();
    }
    [_provider setSuspended:suspended];
}

- (void)close {
    _reply=nil;
    [self retire];
    _provider=nil;
}
@end

#if TARGET_OS_IOS
static NSString *gameKitFailure(NSError *error) {
    if (!error) return nil;
    if ([error.domain isEqual:GKErrorDomain]) {
        switch (error.code) {
            case GKErrorCancelled: case GKErrorUserDenied: return @"GAME_CENTER_CANCELED";
            case GKErrorNotAuthenticated: return @"GAME_CENTER_NOT_AUTHENTICATED";
            case GKErrorParentalControlsBlocked: case GKErrorNotAuthorized: return @"GAME_CENTER_RESTRICTED";
            case GKErrorAuthenticationInProgress: return @"GAME_CENTER_BUSY";
            case GKErrorConnectionTimeout: return @"GAME_CENTER_TIMEOUT";
        }
    }
    return @"GAME_CENTER_UNAVAILABLE";
}

@implementation EgretGameKit {
    void (^_handler)(UIViewController *, NSError *);
    __weak UIViewController *_presented;
    UIViewController *_waiting;
    EgretGameCenterCompletion _login;
    BOOL _suspended;
}

- (BOOL)authenticated { return GKLocalPlayer.local.isAuthenticated; }

- (void)presentLogin {
    if (!_waiting || _suspended) return;
    UIViewController *host=self.presenter;
    if (!host.viewIfLoaded.window || host.presentedViewController || host.isBeingDismissed) {
        _login(@"GAME_CENTER_BUSY");
        return;
    }
    _presented=_waiting;
    [host presentViewController:_waiting animated:YES completion:nil];
    _waiting=nil;
}

- (void)setSuspended:(BOOL)suspended {
    _suspended=suspended;
    if (!suspended) [self presentLogin];
}

- (void)performCommand:(NSDictionary *)command completion:(EgretGameCenterCompletion)completion {
    NSString *op=command[@"operation"];
    if ([op isEqual:@"authenticate"]) {
        GKLocalPlayer *player=GKLocalPlayer.local;
        // Never replace another scene's or the embedding game's login UI.
        if (player.authenticateHandler) { completion(@"GAME_CENTER_BUSY"); return; }
        _login=[completion copy];
        EgretGameCenterCompletion login=_login;
        __weak EgretGameKit *owner=self;
        _handler=^(UIViewController *controller,NSError *error){
            dispatch_async(dispatch_get_main_queue(), ^{
                EgretGameKit *service=owner;
                if (!service || service->_login!=login) return;
                if (controller && !error) {
                    if (!service->_presented) {
                        service->_waiting=controller;
                        [service presentLogin];
                    }
                    return;
                }
                login(gameKitFailure(error));
            });
        };
        player.authenticateHandler=_handler;
        return;
    }
    if ([op isEqual:@"showLeaderboards"] || [op isEqual:@"showAchievements"]) {
        GKAccessPoint *access=GKAccessPoint.shared;
        UIViewController *host=self.presenter;
        if (access.isPresentingGameCenter || !host.viewIfLoaded.window || host.presentedViewController) {
            completion(@"GAME_CENTER_BUSY");
            return;
        }
        GKGameCenterViewControllerState state=[op isEqual:@"showLeaderboards"] ?
            GKGameCenterViewControllerStateLeaderboards : GKGameCenterViewControllerStateAchievements;
        [access triggerAccessPointWithState:state handler:^{
            dispatch_async(dispatch_get_main_queue(), ^{ completion(nil); });
        }];
        return;
    }
    void (^done)(NSError *)=^(NSError *error){
        dispatch_async(dispatch_get_main_queue(), ^{ completion(gameKitFailure(error)); });
    };
    if ([op isEqual:@"submitScore"]) {
        [GKLeaderboard submitScore:[command[@"score"] integerValue] context:0 player:GKLocalPlayer.local
            leaderboardIDs:@[command[@"leaderboardID"]] completionHandler:done];
    } else if ([op isEqual:@"reportAchievement"]) {
        GKAchievement *achievement=[[GKAchievement alloc] initWithIdentifier:command[@"achievementID"]];
        achievement.percentComplete=[command[@"percentComplete"] doubleValue];
        [GKAchievement reportAchievements:@[achievement] withCompletionHandler:done];
    } else {
        completion(@"GAME_CENTER_INVALID_REQUEST");
    }
}

- (void)cancel {
    // Only the specific login controller presented by this provider belongs to
    // the scene. Retiring a request cannot undo a score already sent to GameKit.
    if (_handler && GKLocalPlayer.local.authenticateHandler==_handler) GKLocalPlayer.local.authenticateHandler=nil;
    _handler=nil;
    _login=nil;
    _waiting=nil;
    UIViewController *controller=_presented;
    _presented=nil;
    if (controller && controller.presentingViewController==self.presenter && !controller.isBeingDismissed)
        [controller dismissViewControllerAnimated:NO completion:nil];
}
@end
#endif
