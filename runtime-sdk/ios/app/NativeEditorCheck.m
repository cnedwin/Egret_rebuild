// SPDX-License-Identifier: Apache-2.0
#import "NativeTextEditor.h"

#if EGRET_DUEL_DIAGNOSTICS
static UIView *control(UIView *parent, NSString *identifier) {
    if ([parent.accessibilityIdentifier isEqual:identifier]) return parent;
    for (UIView *child in parent.subviews) {
        UIView *result = control(child,identifier);
        if (result) return result;
    }
    return nil;
}

NSDictionary *EgretCheckNativeEditor(UIView *view) {
    NSMutableArray *events=[NSMutableArray new], *results=[NSMutableArray new];
    EgretNativeTextEditor *editor=[[EgretNativeTextEditor alloc] initWithContainer:view
        event:^(uint32_t request, NSString *type, NSString *text) {
            [events addObject:@[@(request),type,text]];
        } result:^(uint32_t request, BOOL confirmed, NSString *text) {
            [results addObject:@[@(request),@(confirmed),text]];
        }];
    [editor applyRequests:@[@{@"id":@1,@"options":@{@"text":@"中",@"maxLength":@5}}]];
    UITextField *field=(UITextField *)control(view,@"egret-editor-field");
    UIButton *confirm=(UIButton *)control(view,@"egret-editor-confirm");
    BOOL focused=field.isFirstResponder && [events isEqual:@[@[@1,@"focus",@""]]];
    BOOL selection=field.selectedTextRange &&
        [field offsetFromPosition:field.beginningOfDocument toPosition:field.selectedTextRange.start]==1 &&
        [field offsetFromPosition:field.beginningOfDocument toPosition:field.selectedTextRange.end]==1;
    field.text=@"a b😀z";
    [field sendActionsForControlEvents:UIControlEventEditingChanged];
    BOOL normalized=[field.text isEqual:@"a b😀"] && [events.lastObject isEqual:@[@1,@"change",@"a b😀"]];
    [confirm sendActionsForControlEvents:UIControlEventTouchUpInside];
    BOOL single=!editor.active && [results.lastObject isEqual:@[@1,@YES,@"a b😀"]];

    [editor applyRequests:@[@{@"id":@2,@"options":@{@"text":@"中文\nA",@"maxLength":@16,@"multiline":@YES}}]];
    UITextView *area=(UITextView *)control(view,@"egret-editor-area");
    BOOL multiline=area.isFirstResponder && [area.text isEqual:@"中文\nA"];
    area.selectedRange=NSMakeRange(area.text.length,0);
    NSUInteger eventCount=events.count;
    [area setMarkedText:@"pin" selectedRange:NSMakeRange(3,0)];
    // Exercise the delegate during UIKit's actual marked-text state.
    if ([area.delegate respondsToSelector:@selector(textViewDidChange:)]) [area.delegate textViewDidChange:area];
    BOOL marked=area.markedTextRange != nil && events.count==eventCount;
    [area unmarkText];
    if ([area.delegate respondsToSelector:@selector(textViewDidChange:)]) [area.delegate textViewDidChange:area];
    BOOL committed=area.markedTextRange==nil && [events.lastObject isEqual:@[@2,@"change",@"中文\nApin"]];
    // Retired controls cannot finish the new request.
    [confirm sendActionsForControlEvents:UIControlEventTouchUpInside];
    BOOL stale=editor.active && results.count==1;
    UIButton *cancel=(UIButton *)control(view,@"egret-editor-cancel");
    [cancel sendActionsForControlEvents:UIControlEventTouchUpInside];
    BOOL canceled=!editor.active && [results.lastObject isEqual:@[@2,@NO,@""]];

    [editor applyRequests:@[@{@"id":@3,@"options":@{@"text":@"123",@"maxLength":@3,@"digitsOnly":@YES,@"inputMode":@"tel"}}]];
    field=(UITextField *)control(view,@"egret-editor-field");
    BOOL keypad=field.keyboardType==UIKeyboardTypeNumberPad;
    field.text=@"a12中34";
    [field sendActionsForControlEvents:UIControlEventEditingChanged];
    BOOL digits=[field.text isEqual:@"123"];
    [editor applyRequests:@[@{@"id":@3,@"cancel":@YES}]];
    BOOL retired=!editor.active && results.count==2;

    [editor applyRequests:@[@{@"id":@4,@"options":@{@"text":@"old1",@"maxLength":@6,@"password":@YES}}]];
    field=(UITextField *)control(view,@"egret-editor-field");
    // UIKit empties a hidden field at the first key. The words that the game gave it stay.
    [field insertText:@"x"];
    BOOL hidden=field.secureTextEntry && [field.text isEqual:@"old1x"] && [events.lastObject isEqual:@[@4,@"change",@"old1x"]];
    // So does what was typed before the keyboard was put away.
    [field resignFirstResponder];
    [field becomeFirstResponder];
    [field insertText:@"y"];
    hidden=hidden && [field.text isEqual:@"old1xy"] && [events.lastObject isEqual:@[@4,@"change",@"old1xy"]];
    [editor applyRequests:@[@{@"id":@4,@"cancel":@YES},@{@"id":@5,@"options":@{@"text":@"",@"password":@YES,@"multiline":@YES}}]];
    hidden=hidden && !editor.active && results.count==3 && [results.lastObject isEqual:@[@5,@NO,@""]];
    [editor retire];
    return @{@"source":@"controlled-uikit",@"focused":@(focused),@"selection":@(selection),@"normalized":@(normalized),
        @"single":@(single),@"multiline":@(multiline),@"marked":@(marked),@"committed":@(committed),
        @"stale":@(stale),@"canceled":@(canceled),@"keypad":@(keypad),@"digits":@(digits),@"retired":@(retired),@"hidden":@(hidden)};
}
#endif
