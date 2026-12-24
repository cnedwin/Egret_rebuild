// SPDX-License-Identifier: Apache-2.0
#import "PhoneSenses.h"

NS_ASSUME_NONNULL_BEGIN
@interface EgretPhoneMotion : NSObject <EgretPhoneSense>
/// Nil on a device without the sensors, such as a simulator.
- (nullable instancetype)initWithReply:(EgretSenseReply)reply;
@end
NS_ASSUME_NONNULL_END
