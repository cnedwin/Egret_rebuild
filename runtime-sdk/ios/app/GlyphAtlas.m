// SPDX-License-Identifier: Apache-2.0
#import "GlyphAtlas.h"
#import <CoreText/CoreText.h>
#import <CoreGraphics/CoreGraphics.h>
#import <math.h>

NSData *EgretGlyphAtlas(NSString *characters, NSInteger cell, NSInteger fontSize) {
    if (![characters isKindOfClass:NSString.class] || !characters.length || characters.length > 2048 ||
        cell < 8 || cell > 64 || fontSize < 1 || fontSize > cell - 2) return nil;
    NSUInteger count = 0;
    NSRange ranges[1024];
    for (NSUInteger start = 0; start < characters.length;) {
        if (count == 1024) return nil;
        unichar c = [characters characterAtIndex:start];
        NSUInteger length = 1;
        if (CFStringIsSurrogateHighCharacter(c)) {
            if (start + 1 >= characters.length || !CFStringIsSurrogateLowCharacter([characters characterAtIndex:start+1])) return nil;
            length = 2;
        } else if (CFStringIsSurrogateLowCharacter(c)) return nil;
        ranges[count++] = NSMakeRange(start,length);
        start += length;
    }
    NSUInteger columns = MIN(count,32), width = columns * cell, height = (count + columns - 1) / columns * cell;
    NSMutableData *result = [NSMutableData dataWithLength:width * height + count];
    CGContextRef bitmap = CGBitmapContextCreate(result.mutableBytes,width,height,8,width,NULL,(CGBitmapInfo)kCGImageAlphaOnly);
    if (!bitmap) return nil;
    CTFontRef font = CTFontCreateWithName(CFSTR("PingFangSC-Regular"),fontSize,NULL);
    NSDictionary *attributes = @{(__bridge NSString *)kCTFontAttributeName:(__bridge id)font};
    CGContextSetShouldAntialias(bitmap,true);
    CGContextSetTextMatrix(bitmap,CGAffineTransformIdentity);
    CGContextSetGrayFillColor(bitmap,1,1);
    uint8_t *advances = (uint8_t *)result.mutableBytes + width * height;
    for (NSUInteger i = 0; i < count; i++) {
        @autoreleasepool {
            NSString *character = [characters substringWithRange:ranges[i]];
            NSAttributedString *string = [[NSAttributedString alloc] initWithString:character attributes:attributes];
            CTLineRef line = CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)string);
            CGFloat x = (i % columns) * cell;
            CGFloat top = height - (i / columns) * cell;
            advances[i] = (uint8_t)MIN(cell,ceil(CTLineGetTypographicBounds(line,NULL,NULL,NULL)));
            CGContextSaveGState(bitmap);
            CGContextClipToRect(bitmap,CGRectMake(x,top-cell,cell,cell));
            CGContextSetTextPosition(bitmap,x+2,top-round((cell-fontSize)*0.5+fontSize*0.90));
            CTLineDraw(line,bitmap);
            CGContextRestoreGState(bitmap);
            CFRelease(line);
        }
    }
    CFRelease(font);
    CGContextRelease(bitmap);
    return result;
}
