// SPDX-License-Identifier: Apache-2.0
#import "PhoneSenses.h"

NS_ASSUME_NONNULL_BEGIN
/// Where the phone is. The system asks the user at the first question, while the game is used, and once.
@interface EgretPhoneLocation : NSObject <EgretPhoneSense>
- (instancetype)initWithReply:(EgretSenseReply)reply;
@end
NS_ASSUME_NONNULL_END
