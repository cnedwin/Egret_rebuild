// SPDX-License-Identifier: Apache-2.0
#import <UIKit/UIKit.h>
@interface GameHost : UIViewController
- (void)suspendGame;
#if EGRET_DUEL_DIAGNOSTICS
- (void)yardDidEnterBackground;
#endif
- (void)resumeGame;
- (void)closeGame;
@end
