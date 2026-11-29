// SPDX-License-Identifier: Apache-2.0
#import "app/GlyphAtlas.h"

static NSUInteger ink(NSData *data, NSUInteger width, NSRange x, NSRange y) {
    const uint8_t *pixels = data.bytes;
    NSUInteger total = 0;
    for (NSUInteger row = y.location; row < NSMaxRange(y); row++)
        for (NSUInteger col = x.location; col < NSMaxRange(x); col++) total += pixels[row * width + col];
    return total;
}
int main(void) {
    @autoreleasepool {
        // Fill the first row with spaces. F must be in the second row, upright, beside the Chinese glyph.
        NSString *text = [[@"" stringByPaddingToLength:32 withString:@" " startingAtIndex:0] stringByAppendingString:@"F山"];
        NSData *atlas = EgretGlyphAtlas(text,32,24);
        if (atlas.length != 1024 * 64 + 34) return 1;
        if (ink(atlas,1024,NSMakeRange(0,1024),NSMakeRange(0,32)) != 0) return 2;
        if (ink(atlas,1024,NSMakeRange(9,7),NSMakeRange(36,10)) <= ink(atlas,1024,NSMakeRange(9,7),NSMakeRange(52,10))) return 3;
        if (ink(atlas,1024,NSMakeRange(32,32),NSMakeRange(32,32)) == 0) return 4;
        const uint8_t *advances = (const uint8_t *)atlas.bytes + 1024*64;
        if (!advances[32] || advances[32] >= advances[33] || advances[33] > 32) return 5;
        if (EgretGlyphAtlas(@"风",10000,24) || EgretGlyphAtlas(@"",32,24)) return 6;
        if (EgretGlyphAtlas(@"山𠮷",32,24).length != 64*32+2) return 7;
        return 0;
    }
}
