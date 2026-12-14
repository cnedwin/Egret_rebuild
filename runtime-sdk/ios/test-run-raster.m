// SPDX-License-Identifier: Apache-2.0
#import "app/RunRaster.h"
#import <Foundation/Foundation.h>
#import <JavaScriptCore/JavaScriptCore.h>
#import <math.h>

#define REQUIRE(...) do { if (!(__VA_ARGS__)) { NSLog(@"CoreText run test failed: %s (%d)",#__VA_ARGS__,__LINE__);return 1; } } while(0)

static NSString *json(NSArray *runs) {
    NSData *bytes=[NSJSONSerialization dataWithJSONObject:runs options:0 error:NULL];
    return [[NSString alloc] initWithData:bytes encoding:NSUTF8StringEncoding];
}

static NSDictionary *run(NSString *text,NSString *family,double size,NSUInteger weight,BOOL italic) {
    return @{@"text":text,@"fontFamily":family,@"size":@(size),@"weight":@(weight),@"italic":@(italic)};
}

static NSDictionary *paint(NSDictionary *source,double x,double y,double width,uint32_t fill,double stroke,uint32_t outline) {
    NSMutableDictionary *result=[source mutableCopy];
    [result addEntriesFromDictionary:@{@"x":@(x),@"y":@(y),@"maxWidth":@(width),@"color":@(fill),
        @"strokeWidth":@(stroke),@"strokeColor":@(outline)}];
    return result;
}

static size_t rowInk(NSData *data,NSUInteger width,NSUInteger first,NSUInteger end) {
    const uint8_t *p=data.bytes;
    size_t count=0;
    for(NSUInteger y=first;y<end;y++)for(NSUInteger x=0;x<width;x++)count += p[4*(y*width+x)+3]>0;
    return count;
}

int main(void) {
    @autoreleasepool {
        NSArray *source=@[
            run(@"AV", @"serif", 32, 400, NO), run(@"A", @"serif", 32, 400, NO),
            run(@"V", @"serif", 32, 400, NO), run(@"A\u0301", @"serif", 32, 400, NO),
            run(@"中文 العربية 👩‍👧", @"no-such-egret-font, sans-serif", 30, 700, YES),
            run(@"مرحبا", @"sans-serif", 30, 400, NO), run(@"", @"sans-serif", 20, 400, NO),
            run(@"   ", @"sans-serif", 20, 400, NO)
        ];
        NSArray *widths=EgretMeasureTextRuns(json(source)),*ink=EgretMeasureTextInkRuns(json(source));
        REQUIRE(widths.count==source.count && ink.count==source.count);
        for(NSUInteger i=0;i<widths.count;i++){
            double width=[widths[i] doubleValue];
            NSDictionary *m=ink[i];
            REQUIRE(isfinite(width) && width>=0 && width==[m[@"width"] doubleValue]);
            REQUIRE([m[@"left"] doubleValue]<=[m[@"right"] doubleValue] &&
                [m[@"top"] doubleValue]<=[m[@"bottom"] doubleValue] &&
                [m[@"ascent"] doubleValue]>=0 && [m[@"descent"] doubleValue]>=0);
        }
        // Actual serif kerning and a combined accent, not a sum of guessed
        // per-code-unit widths. The mixed fallback run must also have ink.
        REQUIRE([widths[0] doubleValue] < [widths[1] doubleValue]+[widths[2] doubleValue]);
        REQUIRE(fabs([widths[3] doubleValue]-[widths[1] doubleValue])<1);
        REQUIRE([ink[4][@"right"] doubleValue]>[ink[4][@"left"] doubleValue] && [widths[5] doubleValue]>0);
        REQUIRE([widths[6] doubleValue]==0 && [widths[7] doubleValue]>0);
        REQUIRE([EgretTextGraphemeEnds(@"A\u0301👩‍👧中") isEqualToArray:@[@2,@7,@8]]);
        REQUIRE([EgretTextGraphemeEnds(@"") isEqualToArray:@[]]);
        unichar bad=0xd800;
        REQUIRE(!EgretTextGraphemeEnds([NSString stringWithCharacters:&bad length:1]));

        const NSUInteger w=310,h=128;
        NSDictionary *top=paint(run(@"AV 中文 A\u0301",@"sans-serif",29,600,NO),12,5,124,0xffffffff,2,0xff008f00);
        NSDictionary *lower=paint(run(@"مرحبا 中文 👩‍👧",@"no-such-egret-font, serif",30,700,YES),12,65,270,0xffff0000,0,0xff000000);
        NSData *pixels=EgretDrawTextRuns(w,h,json(@[top,lower]));
        REQUIRE(pixels.length==w*h*4);
        REQUIRE(rowInk(pixels,w,0,60)>100 && rowInk(pixels,w,60,h)>100);
        // Compression uses whole-run advance; no text is stretched when the
        // requested maxWidth is larger. Negative bearings and outline may
        // extend a bounded distance beyond the typographic width.
        const uint8_t *p=pixels.bytes;
        NSUInteger green=0,white=0,straightRed=0;
        for(NSUInteger y=0;y<h;y++)for(NSUInteger x=0;x<w;x++){
            const uint8_t *c=p+4*(y*w+x);
            if(y<60 && x>146) REQUIRE(c[3]==0);
            if(c[3]>=128 && c[1]>90 && c[0]<45 && c[2]<45)green++;
            if(c[3]>=128 && c[0]>235 && c[1]>235 && c[2]>235)white++;
            if(y>=60 && c[3]>8 && c[3]<220 && c[0]>235 && c[1]<20 && c[2]<20)straightRed++;
            if(!c[3]) REQUIRE(!c[0] && !c[1] && !c[2]);
        }
        REQUIRE(green>20 && white>20 && straightRed>5);
        REQUIRE(!EgretDrawTextRuns(4096,4096,json(@[top])) &&
            !EgretDrawTextRuns(4,4,json(@[paint(source[0],0,0,4,0xffffffff,513,0xff000000)])));
        REQUIRE(!EgretMeasureTextRuns(@"not json") &&
            !EgretMeasureTextRuns(json(@[run(@"x",@"sans-serif",0,400,NO)])));
        NSArray *empty=@[];
        REQUIRE([EgretDrawTextRuns(4,4,json(empty)) length]==64);
        // Exercise the production bindings on an actual JavaScriptCore context.
        JSContext *context=[JSContext new];
        JSValue *bridge=[JSValue valueWithNewObjectInContext:context];
        context[@"bridge"]=bridge;
        __block BOOL alive=YES;
        EgretInstallRunRaster(bridge,^BOOL{return alive;});
        context[@"metricsInput"]=json(source);
        context[@"paintInput"]=json(@[top,lower]);
        REQUIRE([[context evaluateScript:
            @"const sizes=bridge.measureTextRuns(metricsInput), ink=bridge.measureTextInkRuns(metricsInput);"
             "const image=bridge.drawTextRuns(310,128,paintInput);"
             "Array.isArray(sizes)&&sizes.length===8&&sizes[0]===ink[0].width&&"
             "Array.isArray(bridge.textGraphemeEnds('A\u0301👩‍👧中'))&&"
             "image.width===310&&image.height===128&&image.pixels instanceof Uint8Array&&"
             "image.pixels.length===310*128*4&&image.pixels.some((x,i)=>i%4===3&&x>0)&&"
             "bridge.drawTextRuns(4.5,4,paintInput)==null&&bridge.measureTextRuns({})==null"] toBool]);
        REQUIRE(!context.exception);
        // The test lays out a bounded paragraph using measured complete
        // prefixes and native grapheme boundaries, just as a shared game
        // would supply positioned runs. Check every line before painting.
        REQUIRE([[context evaluateScript:
            @"const paragraph='白鹭 Egret A\u0301 👩‍👧 العربية 中文';"
             "const edges=bridge.textGraphemeEnds(paragraph);"
             "const style={fontFamily:'sans-serif',weight:400,italic:false,size:22};"
             "const measure=text=>bridge.measureTextRuns(JSON.stringify([{...style,text}]))[0];"
             "const limit=110, lines=[]; let start=0,last=0;"
             "for(const end of edges){"
               "if(last!==start&&measure(paragraph.slice(start,end))>limit){lines.push(paragraph.slice(start,last));start=last;}"
               "last=end;"
             "}"
             "if(last>start)lines.push(paragraph.slice(start,last));"
             "const rows=lines.map((text,i)=>({...style,text,x:6,y:i*40+2,maxWidth:110,color:0xffffffff,strokeWidth:0,strokeColor:0xff000000}));"
             "const wrapped=bridge.drawTextRuns(128,lines.length*40,JSON.stringify(rows));"
             "lines.length>=2&&lines.join('')===paragraph&&lines.every(line=>measure(line)<=limit)&&"
             "rows.every((_,i)=>wrapped.pixels.subarray(128*40*4*i,128*40*4*(i+1)).some((alpha,p)=>p%4===3&&alpha>0))"] toBool]);
        REQUIRE(!context.exception);
        REQUIRE([[context evaluateScript:
            @"image.pixels.fill(0); const again=bridge.drawTextRuns(310,128,paintInput);"
             "again.pixels.some(x=>x!==0) && image.pixels.every(x=>x===0)"] toBool]);
        REQUIRE(!context.exception);
        alive=NO;
        REQUIRE([[context evaluateScript:@"bridge.measureTextRuns(metricsInput)==null&&bridge.drawTextRuns(310,128,paintInput)==null"] toBool]);
        REQUIRE(!context.exception);
        printf("CoreText whole-run metrics, kerning, Unicode boundaries, style, fallback, outline and owned RGBA passed\n");
    }
    return 0;
}
