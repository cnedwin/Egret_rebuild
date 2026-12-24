// SPDX-License-Identifier: Apache-2.0
#import <AVFoundation/AVFoundation.h>
#import "egret_audio.h"

typedef struct { uint32_t voice, first, count; BOOL loop; } EgretVoiceRequest;

/// The shared mixer and the files that its voices play. A sound of some seconds is decoded once and kept. A longer one is
/// decoded as it is heard, so that a piece of music takes little memory. Reading and decoding stay off the main thread.
@interface EgretVoiceFiles : NSObject
@property(nonatomic,readonly) EgretAudioMixer *mixer;
/// Gives the mix to a source node of 48 kHz stereo. It holds no reference to this object.
@property(nonatomic,readonly) AVAudioSourceNodeRenderBlock render;
@property(nonatomic,readonly) NSUInteger voices;
/// Whether a voice has a sound that is there already: one that a script made, or a file that was decoded before.
- (BOOL)attach:(NSString *)name voice:(uint32_t)voice;
/// Decodes a file for a voice, which ends if that fails. `lease` is kept as long as the file is read.
- (void)open:(NSURL *)url name:(NSString *)name request:(EgretVoiceRequest)request keeping:(id)lease;
- (BOOL)stop:(uint32_t)voice;
- (BOOL)store:(NSString *)name bytes:(NSData *)wav;
- (BOOL)forget:(NSString *)name;
- (void)close;
@end
