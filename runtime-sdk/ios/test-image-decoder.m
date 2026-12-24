// SPDX-License-Identifier: Apache-2.0
#import "app/ImageDecoder.h"
#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>
#import <JavaScriptCore/JavaScriptCore.h>

static NSData *encode(NSData *rgba, size_t width, size_t height, CFStringRef type, int orientation) {
    CGColorSpaceRef space=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGDataProviderRef provider=CGDataProviderCreateWithCFData((__bridge CFDataRef)rgba);
    CGImageRef image=CGImageCreate(width,height,8,32,width*4,space,
        (CGBitmapInfo)kCGImageAlphaLast|kCGBitmapByteOrder32Big,provider,NULL,false,kCGRenderingIntentDefault);
    NSMutableData *encoded=[NSMutableData data];
    CGImageDestinationRef output=CGImageDestinationCreateWithData((__bridge CFMutableDataRef)encoded,type,1,NULL);
    NSDictionary *options=@{(__bridge NSString *)kCGImagePropertyOrientation:@(orientation),
                            (__bridge NSString *)kCGImageDestinationLossyCompressionQuality:@1};
    CGImageDestinationAddImage(output,image,(__bridge CFDictionaryRef)options);
    BOOL ok=CGImageDestinationFinalize(output);
    CFRelease(output);
    CGImageRelease(image);
    CGDataProviderRelease(provider);
    CGColorSpaceRelease(space);
    return ok ? encoded : nil;
}

// A neutral 8x16 baseline JPEG with two vertical blocks per component.
// Each DC zero and AC end-of-block consumes one zero bit. Six blocks need
// twelve bits, then four one bits of fill, followed immediately by EOI.
static NSData *verticalJpeg(BOOL truncated) {
    uint8_t header[]={0xff,0xd8,0xff,0xdb,0,67,0};
    NSMutableData *jpeg=[NSMutableData dataWithBytes:header length:sizeof(header)];
    uint8_t quantizers[64];
    memset(quantizers,1,sizeof(quantizers));
    [jpeg appendBytes:quantizers length:sizeof(quantizers)];
    uint8_t tables[]={0xff,0xc4,0,74};
    [jpeg appendBytes:tables length:sizeof(tables)];
    for (int i=0;i<4;i++) {
        uint8_t table[18]={(uint8_t)((i/2)*16+i%2),1};
        [jpeg appendBytes:table length:sizeof(table)];
    }
    uint8_t scan[]={0xff,0xc0,0,17,8,0,16,0,8,3,1,0x12,0,2,0x12,0,3,0x12,0,
                    0xff,0xda,0,12,3,1,0,2,0x11,3,0x11,0,63,0,0,15};
    [jpeg appendBytes:scan length:sizeof(scan)-(truncated?1:0)];
    uint8_t end[]={0xff,0xd9};
    [jpeg appendBytes:end length:sizeof(end)];
    return jpeg;
}

int main(void) {
    @autoreleasepool {
        uint8_t input[]={64,127,220,1,0,255,0,255,0,0,255,255,77,88,99,0};
        NSData *png=encode([NSData dataWithBytes:input length:sizeof(input)],2,2,CFSTR("public.png"),1);
        NSUInteger width=0,height=0;
        NSData *raw=EgretDecodeImage(png,&width,&height);
        if (width!=2 || height!=2 || raw.length!=sizeof(input) || memcmp(raw.bytes,input,sizeof(input))) return 1;
        JSContext *js=[JSContext new];
        js[@"decode"] = ^NSDictionary *{ return EgretDecodeImageForJS(png,JSContext.currentContext); };
        if (![[js evaluateScript:@"const im=decode(); im.width===2 && im.height===2 && im.pixels instanceof Uint8Array && im.pixels.length===16 && im.pixels[0]===64 && im.pixels[3]===1"] toBool]) return 2;
        if (![[js evaluateScript:@"im.pixels[0]=0; decode().pixels[0]===64 && im.pixels[0]===0"] toBool]) return 44;
        if (js.exception) return 3;
        // A self-authored lossless still and two-frame animated WebP exercise the same admission path.
        NSData *webp=[[NSData alloc] initWithBase64EncodedString:@"UklGRjAAAABXRUJQVlA4TCMAAAAvAUAAEB8gEEjeHzqN+RcQFPwfnYCgaLrnImYPwg0YIvofAgA=" options:0];
        const uint8_t webpPixels[]={255,0,0,255,0,255,0,255,0,0,255,255,255,255,255,127};
        raw=EgretDecodeImage(webp,&width,&height);
        if (width!=2 || height!=2 || raw.length!=sizeof(webpPixels) || memcmp(raw.bytes,webpPixels,sizeof(webpPixels))) return 37;
        if (EgretDecodeImage([webp subdataWithRange:NSMakeRange(0,webp.length-1)],&width,&height)) return 38;
        NSData *animated=[[NSData alloc] initWithBase64EncodedString:@"UklGRpQAAABXRUJQVlA4WAoAAAASAAAAAQAAAQAAQU5JTQYAAAAAAAAAAABBTk1GOgAAAAAAAAAAAAEAAAEAAGQAAAJWUDhMIQAAAC8BQAAQH7D/AoKC/6MTEBT5P5qAoOg506OzF8AuRPQ/AgBBTk1GJgAAAAAAAAAAAAEAAAEAAGQAAABWUDhMDgAAAC8BQAAABxAR/Q9ERP8D" options:0];
        if (EgretDecodeImage(animated,&width,&height)) return 39;
        raw=EgretDecodeImage(verticalJpeg(NO),&width,&height);
        if (width!=8 || height!=16 || raw.length!=8*16*4) return 40;
        const uint8_t *gray=raw.bytes;
        for (int i=0;i<8*16*4;i++) if (gray[i]!=(i%4==3?255:128)) return 41;
        if (EgretDecodeImage(verticalJpeg(YES),&width,&height)) return 42;
        NSMutableData *shortHeader=[verticalJpeg(NO) mutableCopy];
        [shortHeader replaceBytesInRange:NSMakeRange(shortHeader.length-8,6) withBytes:NULL length:0];
        if (EgretDecodeImage(shortHeader,&width,&height)) return 43;
        // Each source quadrant has a distinct dominant color; sample their centers away from JPEG boundaries.
        const uint8_t palette[][4]={{255,0,0,255},{0,255,0,255},{0,0,255,255},{255,255,0,255}};
        const uint8_t oriented[][4]={{0,1,2,3},{1,0,3,2},{3,2,1,0},{2,3,0,1},
                                     {0,2,1,3},{2,0,3,1},{3,1,2,0},{1,3,0,2}};
        NSMutableData *pixels=[NSMutableData dataWithLength:48*32*4];
        for (int y=0;y<32;y++) for (int x=0;x<48;x++)
            memcpy((uint8_t *)pixels.mutableBytes+4*(y*48+x),palette[(y>=16)*2+(x>=24)],4);
        for (int orientation=1;orientation<=8;orientation++) {
            NSData *jpeg=encode(pixels,48,32,CFSTR("public.jpeg"),orientation);
            if (orientation==1 && EgretDecodeImage([jpeg subdataWithRange:NSMakeRange(0,jpeg.length-1)],&width,&height)) return 30;
            raw=EgretDecodeImage(jpeg,&width,&height);
            if (width!=(orientation<=4?48:32) || height!=(orientation<=4?32:48) || raw.length!=48*32*4) return 10+orientation;
            for (int q=0;q<4;q++) {
                NSUInteger x=(q%2*2+1)*width/4,y=(q/2*2+1)*height/4;
                const uint8_t *color=(const uint8_t *)raw.bytes+4*(y*width+x);
                for (int channel=0;channel<4;channel++)
                    if (abs(color[channel]-palette[oriented[orientation-1][q]][channel])>4) return 20+orientation;
            }
        }
        if (EgretDecodeImage([png subdataWithRange:NSMakeRange(0,png.length/2)],&width,&height)) return 31;
        if (EgretDecodeImage(encode(pixels,48,32,CFSTR("com.compuserve.gif"),1),&width,&height)) return 32;
        if (EgretDecodeImage(encode([NSMutableData dataWithLength:4097*4],4097,1,CFSTR("public.png"),1),&width,&height)) return 33;
        if (EgretDecodeImage([NSMutableData dataWithLength:16*1024*1024+1],&width,&height)) return 34;
        if (EgretDecodeImage([png subdataWithRange:NSMakeRange(0,png.length-1)],&width,&height)) return 35;
        // Any size within 4096 pixels on each side is a picture, whatever its area.
        if (EgretDecodeImage(encode([NSMutableData dataWithLength:2049*2048*4],2049,2048,CFSTR("public.png"),1),&width,&height).length!=2049*2048*4
            || width!=2049 || height!=2048) return 36;
        return 0;
    }
}
