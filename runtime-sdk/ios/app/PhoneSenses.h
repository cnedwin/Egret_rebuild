// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN
typedef void (^EgretSenseReply)(uint32_t request, BOOL ok, NSString *text);

/// The newest that a sense of the phone told. A game asks for one after another, and has each of them once.
@interface EgretSenseFeed : NSObject
- (instancetype)initWithReply:(EgretSenseReply)reply;
/// Answers this request with what is newer than `after`: now, or as soon as there is any.
- (void)answer:(uint32_t)request after:(uint32_t)after;
- (void)publish:(NSDictionary *)fields;
- (void)cancel:(uint32_t)request;
/// What was told before is not given any more, and a request that waits has left.
- (void)clear;
@end

/// One sense: it gets the questions of the game, and works from the first of them to the last. Main queue only.
@protocol EgretPhoneSense <NSObject>
- (void)ask:(NSDictionary *)question request:(uint32_t)request;
- (void)cancel:(uint32_t)request;
/// The game asks no more, or is not seen any more, or has ended.
- (void)stop;
@optional
/// Instead of `stop`, for one whose question goes on when the game is seen again.
- (void)setSuspended:(BOOL)suspended;
@end

/// The vibration, the motion and the place of the phone, for a game whose package names them, and for every game a
/// screen that stays awake.
@interface EgretPhoneSenses : NSObject
/// What this phone has of `vibrate`, `motion`, `location` and `keepAwake`, with a space between. The script reads it.
@property(nonatomic,readonly) NSString *names;
- (instancetype)initWithReply:(EgretSenseReply)reply;
- (void)dispatchJobs:(NSArray *)jobs;
/// Nothing vibrates, moves or looks for its place while the game is not seen.
- (void)setSuspended:(BOOL)suspended;
- (void)close;
@end
NS_ASSUME_NONNULL_END
