// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>

@interface AssetReads : NSObject
- (instancetype)initWithBundle:(NSBundle *)bundle completion:(void (^)(int, NSString *))completion;
- (BOOL)start:(int)identifier path:(NSString *)path format:(NSString *)format;
- (BOOL)next:(int)identifier;
- (NSString *)take:(int)identifier;
- (void)cancel:(int)identifier;
- (void)close;
@end
