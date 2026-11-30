// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN
typedef void (^EgretNetworkReply)(uint32_t request, BOOL ok, NSString *text);

// All calls and callbacks belong to the game's owning main thread.
// A validated package profile is required; this is not a browser network API.
@interface EgretNativeNetwork : NSObject <NSURLSessionDataDelegate, NSURLSessionWebSocketDelegate>
- (nullable instancetype)initWithProfile:(NSData *)profile reply:(EgretNetworkReply)reply;
// The production caller uses the initializer above. A controlled test may
// inject URLProtocol through an ephemeral configuration.
- (nullable instancetype)initWithProfile:(NSData *)profile
      configuration:(NSURLSessionConfiguration *)configuration reply:(EgretNetworkReply)reply;
- (void)dispatchJobs:(NSArray *)jobs;
- (void)close;
@end
NS_ASSUME_NONNULL_END
