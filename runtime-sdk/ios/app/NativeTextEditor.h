// SPDX-License-Identifier: Apache-2.0
#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN
typedef void (^EgretEditorEvent)(uint32_t request, NSString *type, NSString *text);
typedef void (^EgretEditorResult)(uint32_t request, BOOL confirmed, NSString *text);

@interface EgretNativeTextEditor : NSObject <UITextFieldDelegate, UITextViewDelegate>
- (instancetype)initWithContainer:(UIView *)container event:(EgretEditorEvent)event result:(EgretEditorResult)result;
@property(nonatomic, readonly, getter=isActive) BOOL active;
- (void)applyRequests:(NSArray *)jobs;
- (void)focusIfNeeded;
// The mailbox owns settlement. Retirement never sends a second callback.
- (void)retire;
@end

#if EGRET_DUEL_DIAGNOSTICS
// Controlled UIKit controls, not physical keyboard or human IME acceptance.
NSDictionary *EgretCheckNativeEditor(UIView *view);
#endif
NS_ASSUME_NONNULL_END
