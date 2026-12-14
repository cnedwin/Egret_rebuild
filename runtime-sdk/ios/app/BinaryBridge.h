// SPDX-License-Identifier: Apache-2.0
#import <JavaScriptCore/JavaScriptCore.h>

static inline void EgretReleaseStorage(void *bytes, void *owner) {
    (void)bytes;
    CFRelease(owner);
}

// Only pass a fresh, exclusively owned allocation. The producer gives up access
// here. JSC releases its retained owner on finalization or construction error.
static inline JSValue *EgretTransferBytes(NSMutableData *storage, JSContext *context) {
    if (!storage || !context) return nil;
    JSContextRef ctx=context.JSGlobalContextRef;
    JSValueRef exception=NULL;
    JSObjectRef bytes=storage.length ?
        JSObjectMakeTypedArrayWithBytesNoCopy(ctx,kJSTypedArrayTypeUint8Array,storage.mutableBytes,storage.length,
                                              EgretReleaseStorage,(__bridge_retained void *)storage,&exception) :
        JSObjectMakeTypedArray(ctx,kJSTypedArrayTypeUint8Array,0,&exception);
    return !exception && bytes ? [JSValue valueWithJSValueRef:bytes inContext:context] : nil;
}
