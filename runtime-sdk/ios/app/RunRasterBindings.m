// SPDX-License-Identifier: Apache-2.0
#import "RunRaster.h"
#import "ImageDecoder.h"
#import <JavaScriptCore/JavaScriptCore.h>
#import <math.h>

void EgretInstallRunRaster(JSValue *bridge,BOOL (^available)(void)) {
    bridge[@"measureTextRuns"] = ^NSArray *(JSValue *runs) {
        return available() && runs.isString ? EgretMeasureTextRuns(runs.toString) : nil;
    };
    bridge[@"measureTextInkRuns"] = ^NSArray *(JSValue *runs) {
        return available() && runs.isString ? EgretMeasureTextInkRuns(runs.toString) : nil;
    };
    bridge[@"textGraphemeEnds"] = ^NSArray *(JSValue *text) {
        return available() && text.isString ? EgretTextGraphemeEnds(text.toString) : nil;
    };
    bridge[@"drawTextRuns"] = ^NSDictionary *(JSValue *widthValue,JSValue *heightValue,JSValue *runs) {
        if(!available() || !widthValue.isNumber || !heightValue.isNumber || !runs.isString)return nil;
        double width=widthValue.toDouble,height=heightValue.toDouble;
        if(!isfinite(width)||!isfinite(height)||width<1||height<1||width>4096||height>4096||
           floor(width)!=width||floor(height)!=height)return nil;
        NSMutableData *rgba=EgretDrawTextRuns((NSUInteger)width,(NSUInteger)height,runs.toString);
        // Use the invocation context rather than retaining the game context
        // inside a block owned by that same context.
        return EgretRgbaForJS(rgba,(NSUInteger)width,(NSUInteger)height,JSContext.currentContext);
    };
}
