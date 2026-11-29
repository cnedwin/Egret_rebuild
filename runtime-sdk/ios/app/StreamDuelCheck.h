// SPDX-License-Identifier: Apache-2.0
#import "MetalFrame.h"

// The verification calls the same JavaScriptCore, touch and Metal paths as a playable app.
@protocol EgretDuelCheckHost <NSObject>
- (MetalFrame *)duelRenderer;
- (MetalFrame *)independentDuelRenderer:(NSError **)error;
- (BOOL)restoreRenderer;
- (BOOL)republishDuelPages;
- (void)pauseInput;
- (void)resumeInput;
- (NSData *)residentPacket:(uint32_t)index;
- (NSData *)recoveryPacket:(uint32_t)index;
- (NSData *)batchFor:(uint32_t)frameId ordinal:(uint32_t)ordinal;
- (BOOL)submitPacket:(NSData *)packet target:(id<MTLTexture>)target drawable:(id<CAMetalDrawable>)drawable
            recovery:(NSData **)recovery error:(NSError **)error;
- (BOOL)reference:(MetalFrame *)reference draw:(NSData *)full target:(id<MTLTexture>)target error:(NSError **)error;
- (BOOL)duelContact:(NSString *)phase finger:(NSObject *)finger;
- (BOOL)tapStageX:(unsigned)x y:(unsigned)y;
- (NSDictionary *)yardCheckpoint;
- (BOOL)awaitYardBackgroundRoundTrip:(void (^)(NSDictionary *lifecycle))completion error:(NSError **)error;
- (void)presentYardFrame:(uint32_t)frame completion:(void (^)(NSArray *viewport))completion;
- (void)batchCount:(NSUInteger *)count bytes:(NSUInteger *)bytes largest:(NSUInteger *)largest;
@end

typedef void (^EgretDuelResult)(NSDictionary *receipt, NSError *error);
void EgretCheckStreamDuel(id<EgretDuelCheckHost> host,id<MTLDevice> device,EgretDuelResult result);
void EgretCheckYardChain(id<EgretDuelCheckHost> host,id<MTLDevice> device,EgretDuelResult result);
