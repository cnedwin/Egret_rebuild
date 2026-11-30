// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>

@class JSContext;

// A single PNG or JPEG frame, oriented top-left, straight sRGB RGBA8.
FOUNDATION_EXPORT NSData *EgretDecodeImage(NSData *encoded, NSUInteger *width, NSUInteger *height);
FOUNDATION_EXPORT NSDictionary *EgretDecodeImageForJS(NSData *encoded, JSContext *context);

// Shared typed-pixel publication for native image decoding and text painting.
FOUNDATION_EXPORT NSDictionary *EgretRgbaForJS(NSData *rgba,NSUInteger width,NSUInteger height,JSContext *context);
