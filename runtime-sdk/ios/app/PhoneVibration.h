// SPDX-License-Identifier: Apache-2.0
#import "PhoneSenses.h"

NS_ASSUME_NONNULL_BEGIN
@interface EgretPhoneVibration : NSObject <EgretPhoneSense>
/// Nil on a device that cannot vibrate, such as an iPad.
- (nullable instancetype)initWithReply:(EgretSenseReply)reply;
@end
NS_ASSUME_NONNULL_END
