// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>

// One shaped, styled run per descriptor. The host retains line breaking and
// supplies top-origin positions; ink boxes are relative to the alphabetic baseline.
FOUNDATION_EXPORT NSArray<NSNumber *> *EgretMeasureTextRuns(NSString *json);
FOUNDATION_EXPORT NSArray<NSDictionary *> *EgretMeasureTextInkRuns(NSString *json);
// Native Unicode composed-character boundaries, indexed in UTF-16 code units.
FOUNDATION_EXPORT NSArray<NSNumber *> *EgretTextGraphemeEnds(NSString *text);
// Owned, top-to-bottom straight sRGB RGBA8 pixels, or nil on refusal.
FOUNDATION_EXPORT NSMutableData *EgretDrawTextRuns(NSUInteger width,NSUInteger height,NSString *json);

@class JSValue;
// Install the same scoped JavaScriptCore bridge in the player and native tests.
FOUNDATION_EXPORT void EgretInstallRunRaster(JSValue *bridge,BOOL (^available)(void));
