// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>

@class JSContext;

// A single PNG or JPEG frame, oriented top-left, straight sRGB RGBA8.
FOUNDATION_EXPORT NSData *EgretDecodeImage(NSData *encoded, NSUInteger *width, NSUInteger *height);
FOUNDATION_EXPORT NSDictionary *EgretDecodeImageForJS(NSData *encoded, JSContext *context);

// Publish the decoder or text painter's fresh allocation. The producer gives
// up all access to the bytes on this call.
FOUNDATION_EXPORT NSDictionary *EgretRgbaForJS(NSMutableData *rgba,NSUInteger width,NSUInteger height,JSContext *context);
