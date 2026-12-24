// SPDX-License-Identifier: Apache-2.0
#import "NativeTextEditor.h"
#import <math.h>
#import <stdint.h>

static NSString *boundedText(NSString *text, BOOL multiline, BOOL digitsOnly, NSUInteger limit) {
    NSMutableString *out;
    if (digitsOnly) {
        out=[NSMutableString stringWithCapacity:MIN(text.length,limit)];
        for (NSUInteger i=0; i<text.length && out.length<limit; i++) {
            unichar code=[text characterAtIndex:i];
            if (code>='0' && code<='9') [out appendFormat:@"%C",code];
        }
    } else {
        out=[text mutableCopy];
        if (!multiline) {
            for (NSString *newline in @[@"\r\n",@"\r",@"\n"])
                [out replaceOccurrencesOfString:newline withString:@" " options:0 range:NSMakeRange(0,out.length)];
        }
        if (out.length>limit) [out deleteCharactersInRange:NSMakeRange(limit,out.length-limit)];
    }
    // The shared mailbox limits UTF-16 code units, never half of a surrogate pair.
    if (out.length) {
        unichar last=[out characterAtIndex:out.length-1];
        if (last>=0xd800 && last<=0xdbff) [out deleteCharactersInRange:NSMakeRange(out.length-1,1)];
    }
    return out;
}

@implementation EgretNativeTextEditor {
    __weak UIView *_container;
    EgretEditorEvent _event;
    EgretEditorResult _result;
    UIView *_overlay;
    UITextField *_field;
    UITextView *_area;
    UIButton *_confirm;
    UIButton *_cancel;
    NSString *_lastReported;
    // What the game wrote while the keyboard still composed.
    NSString *_draft;
    uint32_t _request;
    NSUInteger _limit;
    BOOL _multiline, _digitsOnly, _password, _focused, _focusAttempted, _normalizing;
}

- (instancetype)initWithContainer:(UIView *)container event:(EgretEditorEvent)event result:(EgretEditorResult)result {
    if ((self=[super init])) {
        _container=container;
        _event=[event copy];
        _result=[result copy];
    }
    return self;
}

- (BOOL)isActive { return _request!=0; }
- (UIView<UITextInput> *)input {
    if (_field) return _field;
    return _area;
}
- (NSString *)text { return _field ? _field.text ?: @"" : _area.text ?: @""; }

- (void)retire {
    // Retire identity and delegates *before* resignation, which can dispatch
    // selection/end-edit callbacks from the old input synchronously.
    _request=0;
    _field.delegate=nil;
    _area.delegate=nil;
    [_field removeTarget:self action:NULL forControlEvents:UIControlEventAllEvents];
    [_confirm removeTarget:self action:NULL forControlEvents:UIControlEventAllEvents];
    [_cancel removeTarget:self action:NULL forControlEvents:UIControlEventAllEvents];
    [[self input] resignFirstResponder];
    [_overlay removeFromSuperview];
    _overlay=nil; _field=nil; _area=nil; _confirm=nil; _cancel=nil;
    _lastReported=nil; _draft=nil; _focused=NO; _focusAttempted=NO; _normalizing=NO;
}

- (void)applyRequests:(NSArray *)jobs {
    for (id raw in jobs) {
        if (![raw isKindOfClass:NSDictionary.class]) continue;
        NSDictionary *job=raw;
        NSNumber *identifier=job[@"id"];
        if (![identifier isKindOfClass:NSNumber.class]) continue;
        double value=identifier.doubleValue;
        if (!isfinite(value) || value<1 || value>INT32_MAX || floor(value)!=value) continue;
        uint32_t request=identifier.unsignedIntValue;
        if ([job[@"cancel"] isEqual:@YES]) {
            if (request==_request) [self retire];
            continue;
        }
        if (job[@"was"]) {
            // It follows the words that the game was told last. Where the field has others by now, the game is told of
            // those, and writes again.
            if (request==_request && [job[@"text"] isKindOfClass:NSString.class] && [_lastReported isEqual:job[@"was"]]) [self write:job[@"text"]];
            continue;
        }
        NSDictionary *options=job[@"options"];
        [self retire];
        if (![options isKindOfClass:NSDictionary.class] || !_container) {
            _result(request,NO,@"");
            continue;
        }
        id text=options[@"text"];
        id length=options[@"maxLength"];
        if ((text && ![text isKindOfClass:NSString.class]) ||
            (length && ![length isKindOfClass:NSNumber.class])) {
            _result(request,NO,@"");
            continue;
        }
        NSUInteger limit=length ? [length unsignedIntegerValue] : 8192;
        BOOL multiline=[options[@"multiline"] isEqual:@YES], password=[options[@"password"] isEqual:@YES];
        // UIKit hides what is typed in a field of one line alone.
        if (limit<1 || limit>8192 || [text length]>8192 || (password && multiline)) {
            _result(request,NO,@"");
            continue;
        }
        _request=request; _limit=limit;
        _multiline=multiline;
        _password=password;
        _digitsOnly=[options[@"digitsOnly"] isEqual:@YES];
        _lastReported=boundedText(text ?: @"",_multiline,_digitsOnly,_limit);
        UIKeyboardType keyboard=_digitsOnly ? UIKeyboardTypeNumberPad :
            [options[@"inputMode"] isEqual:@"tel"] ? UIKeyboardTypePhonePad : UIKeyboardTypeDefault;
        [self install:keyboard];
        [self focusIfNeeded];
    }
}

// The words of a button as UIKit has them in the language of the phone, of those that the app declares.
static NSString *systemWord(NSString *word) {
    return [[NSBundle bundleForClass:UIApplication.class] localizedStringForKey:word value:word table:nil];
}

- (UIButton *)button:(NSString *)title identifier:(NSString *)identifier action:(SEL)action {
    UIButton *button=[UIButton buttonWithType:UIButtonTypeSystem];
    [button setTitle:title forState:UIControlStateNormal];
    button.accessibilityIdentifier=identifier;
    [button addTarget:self action:action forControlEvents:UIControlEventTouchUpInside];
    [button.heightAnchor constraintGreaterThanOrEqualToConstant:44].active=YES;
    return button;
}

- (void)install:(UIKeyboardType)keyboard {
    UIView *container=_container;
    _overlay=[[UIView alloc] initWithFrame:container.bounds];
    _overlay.backgroundColor=[UIColor colorWithWhite:0 alpha:.45];
    _overlay.autoresizingMask=UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    _overlay.accessibilityViewIsModal=YES;
    [container addSubview:_overlay];

    UIScrollView *panel=[UIScrollView new];
    panel.translatesAutoresizingMaskIntoConstraints=NO;
    panel.backgroundColor=UIColor.systemBackgroundColor;
    panel.layer.cornerRadius=12;
    panel.clipsToBounds=YES;
    // A narrow landscape viewport can still scroll to the controls.
    panel.keyboardDismissMode=UIScrollViewKeyboardDismissModeNone;
    [_overlay addSubview:panel];
    UILayoutGuide *safe=_overlay.safeAreaLayoutGuide;
    NSLayoutConstraint *width=[panel.widthAnchor constraintEqualToAnchor:safe.widthAnchor constant:-32];
    width.priority=UILayoutPriorityDefaultHigh;
    NSLayoutConstraint *height=[panel.heightAnchor constraintEqualToConstant:_multiline ? 180 : 124];
    height.priority=UILayoutPriorityDefaultHigh;
    [NSLayoutConstraint activateConstraints:@[
        [panel.centerXAnchor constraintEqualToAnchor:safe.centerXAnchor],
        [panel.widthAnchor constraintLessThanOrEqualToConstant:480],
        [panel.leadingAnchor constraintGreaterThanOrEqualToAnchor:safe.leadingAnchor constant:8],
        [panel.trailingAnchor constraintLessThanOrEqualToAnchor:safe.trailingAnchor constant:-8],
        [panel.topAnchor constraintGreaterThanOrEqualToAnchor:safe.topAnchor constant:4],
        [panel.bottomAnchor constraintEqualToAnchor:_overlay.keyboardLayoutGuide.topAnchor constant:-4],
        width,height
    ]];

    UIView *control;
    if (_multiline) {
        _area=[UITextView new];
        _area.delegate=self;
        _area.text=_lastReported;
        _area.font=[UIFont preferredFontForTextStyle:UIFontTextStyleBody];
        _area.keyboardType=keyboard;
        _area.accessibilityLabel=@"Text";
        _area.accessibilityIdentifier=@"egret-editor-area";
        _area.backgroundColor=UIColor.secondarySystemBackgroundColor;
        [_area.heightAnchor constraintEqualToConstant:108].active=YES;
        control=_area;
    } else {
        _field=[UITextField new];
        _field.delegate=self;
        _field.text=_lastReported;
        _field.font=[UIFont preferredFontForTextStyle:UIFontTextStyleBody];
        _field.keyboardType=keyboard;
        _field.returnKeyType=UIReturnKeyDone;
        _field.borderStyle=UITextBorderStyleRoundedRect;
        _field.accessibilityLabel=_password ? @"Password" : @"Text";
        _field.accessibilityIdentifier=@"egret-editor-field";
        if (_password) {
            _field.secureTextEntry=YES;
            _field.autocorrectionType=UITextAutocorrectionTypeNo;
            _field.spellCheckingType=UITextSpellCheckingTypeNo;
            _field.autocapitalizationType=UITextAutocapitalizationTypeNone;
        }
        [_field.heightAnchor constraintEqualToConstant:44].active=YES;
        [_field addTarget:self action:@selector(fieldChanged:) forControlEvents:UIControlEventEditingChanged];
        control=_field;
    }
    _confirm=[self button:systemWord(@"Done") identifier:@"egret-editor-confirm" action:@selector(confirmPressed:)];
    _cancel=[self button:systemWord(@"Cancel") identifier:@"egret-editor-cancel" action:@selector(cancelPressed:)];
    UIStackView *buttons=[[UIStackView alloc] initWithArrangedSubviews:@[_cancel,_confirm]];
    buttons.axis=UILayoutConstraintAxisHorizontal;
    buttons.distribution=UIStackViewDistributionFillEqually;
    buttons.spacing=8;
    UIStackView *content=[[UIStackView alloc] initWithArrangedSubviews:@[control,buttons]];
    content.axis=UILayoutConstraintAxisVertical;
    content.spacing=8;
    content.translatesAutoresizingMaskIntoConstraints=NO;
    [panel addSubview:content];
    [NSLayoutConstraint activateConstraints:@[
        [content.leadingAnchor constraintEqualToAnchor:panel.contentLayoutGuide.leadingAnchor constant:8],
        [content.trailingAnchor constraintEqualToAnchor:panel.contentLayoutGuide.trailingAnchor constant:-8],
        [content.topAnchor constraintEqualToAnchor:panel.contentLayoutGuide.topAnchor constant:8],
        [content.bottomAnchor constraintEqualToAnchor:panel.contentLayoutGuide.bottomAnchor constant:-8],
        [content.widthAnchor constraintEqualToAnchor:panel.frameLayoutGuide.widthAnchor constant:-16]
    ]];
}

- (void)focusIfNeeded {
    UIView<UITextInput> *input=[self input];
    if (!_request || _focusAttempted || !input.window) return;
    _focusAttempted=YES;
    uint32_t request=_request;
    if ([input becomeFirstResponder] && _request==request) {
        input.selectedTextRange=[input textRangeFromPosition:input.endOfDocument toPosition:input.endOfDocument];
        [self didFocus:input];
    } else if (_request==request) _focusAttempted=NO;
}

// Each time that typing begins in a hidden field, its first key takes the place of all that stood there. What has been
// typed since then stays, so the words are typed once more. UIKit shows the letter that was typed last for a while, so
// one more is typed and taken away again.
- (void)keepHiddenText {
    NSString *text=_field.text;
    if (!text.length) return;
    _normalizing=YES;
    _field.text=@"";
    [_field insertText:[text stringByAppendingString:@" "]];
    [_field deleteBackward];
    // A keyboard may refuse some of them, such as Chinese characters.
    if (![_field.text isEqual:text]) _field.text=text;
    _normalizing=NO;
}

- (void)didFocus:(UIView<UITextInput> *)input {
    if (!_request || input != [self input] || _focused) return;
    _focused=YES;
    _event(_request,@"focus",@"");
}

// What a game makes of the words while they are typed, as one that takes away characters does. The caret stays among
// those behind it. Words that the keyboard still composes are left alone until they are done.
- (void)write:(NSString *)text {
    UIView<UITextInput> *input=[self input];
    _draft=nil;
    if (!_focused) return;
    if (input.markedTextRange) { _draft=[text copy]; return; }
    UITextRange *selection=input.selectedTextRange;
    NSInteger behind=selection ? [input offsetFromPosition:selection.end toPosition:input.endOfDocument] : 0;
    _lastReported=boundedText(text,_multiline,_digitsOnly,_limit);
    _normalizing=YES;
    if (_field) _field.text=_lastReported; else _area.text=_lastReported;
    UITextPosition *caret=[input positionFromPosition:input.endOfDocument offset:-MIN(behind,(NSInteger)_lastReported.length)];
    if (caret) input.selectedTextRange=[input textRangeFromPosition:caret toPosition:caret];
    _normalizing=NO;
}

- (void)changed:(UIView<UITextInput> *)input {
    if (!_request || !_focused || input != [self input] || _normalizing || input.markedTextRange) return;
    // Do not filter or publish an IME candidate. Enforce the shared limits
    // only after UIKit commits marked text and preserve the corrected caret.
    NSString *original=[self text];
    NSString *normalized=boundedText(original,_multiline,_digitsOnly,_limit);
    if (![original isEqual:normalized]) {
        UITextRange *selection=input.selectedTextRange;
        NSInteger start=selection ? [input offsetFromPosition:input.beginningOfDocument toPosition:selection.start] : (NSInteger)original.length;
        NSInteger end=selection ? [input offsetFromPosition:input.beginningOfDocument toPosition:selection.end] : start;
        NSUInteger a=(NSUInteger)MAX(0,MIN(start,(NSInteger)original.length));
        NSUInteger b=(NSUInteger)MAX(0,MIN(end,(NSInteger)original.length));
        {
            a=boundedText([original substringToIndex:a],_multiline,_digitsOnly,_limit).length;
            b=boundedText([original substringToIndex:b],_multiline,_digitsOnly,_limit).length;
        }
        _normalizing=YES;
        if (_field) _field.text=normalized; else _area.text=normalized;
        UITextPosition *left=[input positionFromPosition:input.beginningOfDocument offset:a];
        UITextPosition *right=[input positionFromPosition:input.beginningOfDocument offset:b];
        if (left && right) input.selectedTextRange=[input textRangeFromPosition:left toPosition:right];
        _normalizing=NO;
    }
    if ([_lastReported isEqual:normalized]) {
        if (_draft) [self write:_draft];
        return;
    }
    _draft=nil;
    _lastReported=normalized;
    _event(_request,@"change",normalized);
}

- (void)confirmPressed:(UIButton *)sender { if (sender==_confirm) [self confirm]; }
- (void)cancelPressed:(UIButton *)sender {
    if (!_request || sender!=_cancel) return;
    uint32_t request=_request;
    [self retire];
    _result(request,NO,@"");
}
- (void)confirm {
    if (!_request) return;
    UIView<UITextInput> *input=[self input];
    uint32_t request=_request;
    if (input.markedTextRange) {
        // One Done commits the pending candidate; a second explicit Done
        // confirms the dialog. Return and multiline newline retain UIKit semantics.
        [input unmarkText];
        [self changed:input];
        return;
    }
    [self changed:input];
    if (_request!=request) return;
    NSString *text=boundedText([self text],_multiline,_digitsOnly,_limit);
    [self retire];
    _result(request,YES,text);
}
- (BOOL)textFieldShouldReturn:(UITextField *)textField {
    if (textField==_field) [self confirm];
    return NO;
}
// Refuse an abnormally large ordinary paste before the control allocates a
// correspondingly large draft; marked IME input remains owned by UIKit.
- (BOOL)canReplace:(UIView<UITextInput> *)input range:(NSRange)range withText:(NSString *)text {
    if (!_request || input!=[self input]) return NO;
    NSUInteger length=[self text].length;
    if (range.location>length || range.length>length-range.location) return NO;
    return input.markedTextRange || (text.length<=32768 && length-range.length<=32768-text.length);
}
- (BOOL)textField:(UITextField *)field shouldChangeCharactersInRange:(NSRange)range replacementString:(NSString *)string {
    return [self canReplace:field range:range withText:string];
}
- (BOOL)textView:(UITextView *)view shouldChangeTextInRange:(NSRange)range replacementText:(NSString *)text {
    return [self canReplace:view range:range withText:text];
}
- (void)fieldChanged:(UITextField *)field { [self changed:field]; }
- (void)textFieldDidBeginEditing:(UITextField *)field {
    if (_password && field==_field) [self keepHiddenText];
    [self didFocus:field];
}
- (void)textFieldDidChangeSelection:(UITextField *)field { [self changed:field]; }
- (void)textViewDidBeginEditing:(UITextView *)view { [self didFocus:view]; }
- (void)textViewDidChange:(UITextView *)view { [self changed:view]; }
- (void)textViewDidChangeSelection:(UITextView *)view { [self changed:view]; }
@end
