// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>
@class AssetReads;

@interface GameAudio : NSObject
- (instancetype)initWithAssets:(AssetReads *)assets meter:(BOOL)meter;
- (int)play:(NSString *)path first:(double)first count:(double)count loop:(BOOL)loop gain:(double)gain pan:(double)pan;
/// Makes a voice of the shared mixer, which begins at a place in its sound, at a speed. It is heard after `beginVoices`,
/// on the same frame as the others made since the last; loops wait for one another's files. A sound that a script made
/// has a name with a colon.
- (int)voice:(NSString *)path first:(double)first count:(double)count start:(double)start loop:(BOOL)loop
        gain:(double)gain pan:(double)pan rate:(double)rate;
- (BOOL)beginVoices;
/// Moves the level of a voice, or of all that is heard for 0, in a straight line.
- (BOOL)gain:(double)value voice:(int)voice seconds:(double)seconds;
- (BOOL)rate:(double)value voice:(int)voice;
- (BOOL)pan:(double)value voice:(int)voice;
/// Seconds into its sound that a voice is heard at, or less than 0 for one that has ended.
- (double)position:(int)voice;
- (BOOL)store:(NSString *)name bytes:(NSData *)wav;
- (BOOL)forget:(NSString *)name;
- (BOOL)gain:(double)value voice:(int)voice;
- (BOOL)alive:(int)voice;
- (BOOL)stop:(int)voice;
- (BOOL)setMaster:(double)value;
- (void)suspend;
- (void)resume;
- (void)close;
@end
