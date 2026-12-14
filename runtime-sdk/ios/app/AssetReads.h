// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>

@class EgretAssetLease;
@interface AssetReads : NSObject
#if EGRET_ASSET_PACKS
- (instancetype)initWithBundle:(NSBundle *)bundle diagnostics:(BOOL)diagnostics cache:(NSURL *)cache
                  configuration:(NSURLSessionConfiguration *)configuration completion:(void (^)(int,NSString *))completion;
- (BOOL)isRemoteAsset:(NSString *)path;
- (BOOL)startCached:(int)identifier path:(NSString *)path format:(NSString *)format offset:(int)offset length:(int)length;
- (void)probeCache:(NSString *)path hit:(dispatch_block_t)hit;
- (EgretAssetLease *)acquireAudio:(NSString *)path completion:(void (^)(NSURL *))completion;
#endif
- (instancetype)initWithBundle:(NSBundle *)bundle diagnostics:(BOOL)diagnostics completion:(void (^)(int, NSString *))completion;
- (NSDictionary *)diagnostics;
- (NSURL *)URLForAsset:(NSString *)path bytes:(NSUInteger *)bytes;
- (BOOL)start:(int)identifier path:(NSString *)path format:(NSString *)format;
- (BOOL)startRange:(int)identifier path:(NSString *)path offset:(int)offset length:(int)length;
- (BOOL)next:(int)identifier;
- (NSString *)take:(int)identifier;
/// Transfer the completed whole file or range part once. The caller owns the mutable allocation.
- (NSMutableData *)takeBytes:(int)identifier;
- (void)cancel:(int)identifier;
- (void)close;
@end
