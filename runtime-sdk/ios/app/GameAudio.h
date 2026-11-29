// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>
@class AssetReads;

@interface GameAudio : NSObject
- (instancetype)initWithAssets:(AssetReads *)assets meter:(BOOL)meter;
- (int)play:(NSString *)path first:(double)first count:(double)count loop:(BOOL)loop gain:(double)gain pan:(double)pan;
- (BOOL)gain:(double)value voice:(int)voice;
- (BOOL)alive:(int)voice;
- (BOOL)stop:(int)voice;
- (BOOL)setMaster:(double)value;
- (void)suspend;
- (void)resume;
- (void)close;
@end
