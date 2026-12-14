// SPDX-License-Identifier: Apache-2.0
// macOS control for the production dispatcher. No account or GameKit call.
#import "app/GameCenter.h"
#import <assert.h>

@interface ControlledCenter : NSObject <EgretGameCenterProvider>
@property(nonatomic) BOOL authenticated;
@property(nonatomic) BOOL suspended;
@property(nonatomic,copy) EgretGameCenterCompletion pending;
@property(nonatomic,strong) NSDictionary *command;
@property(nonatomic) NSUInteger calls;
@end
@implementation ControlledCenter
- (void)performCommand:(NSDictionary *)command completion:(EgretGameCenterCompletion)completion {
    self.calls++;
    self.command=command;
    self.pending=completion;
}
- (void)cancel { self.pending=nil; }
@end

static NSData *json(id object) {
    return [NSJSONSerialization dataWithJSONObject:object options:0 error:NULL];
}

static NSData *profile(id version,id boards,id achievements) {
    return json(@{@"schemaVersion":version,@"gameCenter":@{@"leaderboardIDs":boards,@"achievementIDs":achievements}});
}

int main(void) {
    @autoreleasepool {
        ControlledCenter *provider=[ControlledCenter new];
        NSMutableDictionary *replies=[NSMutableDictionary dictionary];
        EgretGameCenterReply reply=^(uint32_t request,BOOL ok,NSString *text){
            assert(!replies[@(request)]);
            assert(ok==[text hasPrefix:@"{"]);
            replies[@(request)]=text;
        };
        NSMutableArray *tooMany=[NSMutableArray array];
        for (int i=0;i<=100;i++) [tooMany addObject:@(i).stringValue];
        for (NSData *bad in @[json(@[]),json(@{}),profile(@YES,@[],@[]),profile(@2,@[],@[]),
            profile(@1,@[],@NO),profile(@1,tooMany,@[]),profile(@1,@[],@[@"a",@"a"]),
            profile(@1,@[@""],@[]),profile(@1,@[@"wrong\n"],@[]),profile(@1,@[@"-x"],@[]),
            profile(@1,@[],@[@"A/B"]),profile(@1,@[@1],@[]),profile(@1,@[],@[[@"x" stringByPaddingToLength:101 withString:@"x" startingAtIndex:0]]),
            json(@{@"schemaVersion":@1,@"gameCenter":@{@"leaderboardIDs":@[],@"achievementIDs":@[]},@"other":@{}})])
            assert(![[EgretGameCenter alloc] initWithProfile:bad provider:provider reply:reply]);
        NSData *data=profile(@1,@[@"Score.S1"],@[@"a_1-2"]);
        EgretGameCenter *service=[[EgretGameCenter alloc] initWithProfile:data provider:provider reply:reply];
        assert(service && provider.calls==0);
        __block uint32_t sequence=0;
        NSNumber *(^send)(NSDictionary *)=^NSNumber *(NSDictionary *command){
            NSNumber *request=@(++sequence);
            NSString *text=[[NSString alloc] initWithData:json(command) encoding:NSUTF8StringEncoding];
            [service dispatchJobs:@[@{@"id":request,@"json":text}]];
            return request;
        };
        NSDictionary *auth=@{@"operation":@"authenticate"};
        NSDictionary *score=@{@"operation":@"submitScore",@"leaderboardID":@"Score.S1",@"score":@42};
        NSDictionary *achievement=@{@"operation":@"reportAchievement",@"achievementID":@"a_1-2",@"percentComplete":@100};
        assert([replies[send(@{@"operation":@"status"})] isEqual:@"{\"authenticated\":false}"]);
        assert([replies[send(score)] isEqual:@"GAME_CENTER_NOT_AUTHENTICATED"]);
        for (NSDictionary *bad in @[@{},@{@"operation":@"resetAchievements"},
            @{@"operation":@"authenticate",@"force":@YES},
            @{@"operation":@"submitScore",@"leaderboardID":@"score.S1",@"score":@42},
            @{@"operation":@"submitScore",@"leaderboardID":@"Score.S1",@"score":@YES},
            @{@"operation":@"submitScore",@"leaderboardID":@"Score.S1",@"score":@9007199254740992LL},
            @{@"operation":@"reportAchievement",@"achievementID":@"a_1-2",@"percentComplete":@2.2},
            @{@"operation":@"reportAchievement",@"achievementID":@"a_1-2",@"percentComplete":@101},
            @{@"operation":@"reportAchievement",@"achievementID":@"a_1-2",@"percentComplete":@(-1)}])
            assert([replies[send(bad)] isEqual:@"GAME_CENTER_INVALID_REQUEST"]);
        assert(provider.calls==0);
        NSNumber *canceled=send(auth);
        EgretGameCenterCompletion stale=provider.pending;
        assert([replies[send(auth)] isEqual:@"GAME_CENTER_BUSY"]);
        [service dispatchJobs:@[@{@"id":canceled,@"cancel":@YES}]];
        assert(!provider.pending);
        NSNumber *login=send(auth);
        stale(nil);
        assert(!replies[canceled] && !replies[login]);
        [service setSuspended:YES];
        assert(provider.suspended);
        provider.authenticated=YES;
        provider.pending(nil);
        assert(!replies[login]);
        [service setSuspended:NO];
        assert(!provider.suspended && [replies[login] isEqual:@"{\"authenticated\":true}"]);
        assert([replies[send(auth)] isEqual:@"{\"authenticated\":true}"]);
        for (NSDictionary *valid in @[score,achievement,@{@"operation":@"showLeaderboards"},@{@"operation":@"showAchievements"}]) {
            NSNumber *key=send(valid);
            assert([provider.command isEqual:valid]);
            EgretGameCenterCompletion complete=provider.pending;
            complete(nil);
            complete(@"GAME_CENTER_CANCELED");
            assert([replies[key] isEqual:@"{\"ok\":true}"]);
        }
        NSNumber *failed=send(score);
        provider.pending(@"GAME_CENTER_UNAVAILABLE");
        assert([replies[failed] isEqual:@"GAME_CENTER_UNAVAILABLE"]);
        NSNumber *final=send(achievement);
        stale=provider.pending;
        [service close];
        [service close];
        stale(nil);
        assert(!replies[final] && !provider.pending && !replies[send(auth)]);
        EgretGameCenter *empty=[[EgretGameCenter alloc] initWithProfile:profile(@1,@[],@[]) provider:provider reply:reply];
        assert(empty);
        [empty dispatchJobs:@[@{@"id":@100,@"json":@"{\"operation\":\"showLeaderboards\"}"}]];
        assert([replies[@100] isEqual:@"GAME_CENTER_INVALID_REQUEST"]);
        [empty close];
        puts("Game Center profile, requests, pause, cancellation, close and stale callbacks passed");
    }
    return 0;
}
