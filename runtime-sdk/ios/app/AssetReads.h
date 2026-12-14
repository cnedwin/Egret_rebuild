// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>

@interface AssetReads : NSObject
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
