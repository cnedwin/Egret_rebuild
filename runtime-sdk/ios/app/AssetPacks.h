// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>

/// Retain until the worker or audio decoder has finished with the physical file.
/// Releasing a pending lease withdraws just that reader's request.
@interface EgretAssetLease : NSObject
- (void)cancel;
@end

@interface EgretAssetPacks : NSObject <NSURLSessionDataDelegate>
- (instancetype)initWithProfile:(NSData *)profile assets:(NSDictionary *)assets
                          cache:(NSURL *)directory configuration:(NSURLSessionConfiguration *)configuration;
- (BOOL)containsResource:(NSString *)resource;
- (EgretAssetLease *)acquire:(NSString *)resource completion:(void (^)(NSURL *))completion;
- (void)close;
@end
