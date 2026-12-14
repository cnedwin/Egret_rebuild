// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>

@class UIViewController;
NS_ASSUME_NONNULL_BEGIN
typedef void (^EgretGameCenterReply)(uint32_t request, BOOL ok, NSString *text);
typedef void (^EgretGameCenterCompletion)(NSString *_Nullable failure);

// Main queue only. An adapter receives a validated command, never source text
// or a callback into JS. Tests provide a local adapter without an Apple account.
@protocol EgretGameCenterProvider <NSObject>
- (BOOL)authenticated;
- (void)performCommand:(NSDictionary *)command completion:(EgretGameCenterCompletion)completion;
- (void)setSuspended:(BOOL)suspended;
- (void)cancel;
@end

@interface EgretGameCenter : NSObject
#if TARGET_OS_IOS
- (nullable instancetype)initWithProfile:(NSData *)profile presenter:(UIViewController *)presenter
                                   reply:(EgretGameCenterReply)reply;
#endif
- (nullable instancetype)initWithProfile:(NSData *)profile provider:(id<EgretGameCenterProvider>)provider
                                   reply:(EgretGameCenterReply)reply;
- (void)dispatchJobs:(NSArray *)jobs;
- (void)setSuspended:(BOOL)suspended;
- (void)close;
@end
NS_ASSUME_NONNULL_END
