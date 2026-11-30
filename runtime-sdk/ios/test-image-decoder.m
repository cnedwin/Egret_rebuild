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
        if (js.exception) return 3;
        // A self-authored lossless still and two-frame animated WebP exercise the same admission path.
        NSData *webp=[[NSData alloc] initWithBase64EncodedString:@"UklGRjAAAABXRUJQVlA4TCMAAAAvAUAAEB8gEEjeHzqN+RcQFPwfnYCgaLrnImYPwg0YIvofAgA=" options:0];
        const uint8_t webpPixels[]={255,0,0,255,0,255,0,255,0,0,255,255,255,255,255,127};
        raw=EgretDecodeImage(webp,&width,&height);
        if (width!=2 || height!=2 || raw.length!=sizeof(webpPixels) || memcmp(raw.bytes,webpPixels,sizeof(webpPixels))) return 37;
        if (EgretDecodeImage([webp subdataWithRange:NSMakeRange(0,webp.length-1)],&width,&height)) return 38;
        NSData *animated=[[NSData alloc] initWithBase64EncodedString:@"UklGRpQAAABXRUJQVlA4WAoAAAASAAAAAQAAAQAAQU5JTQYAAAAAAAAAAABBTk1GOgAAAAAAAAAAAAEAAAEAAGQAAAJWUDhMIQAAAC8BQAAQH7D/AoKC/6MTEBT5P5qAoOg506OzF8AuRPQ/AgBBTk1GJgAAAAAAAAAAAAEAAAEAAGQAAABWUDhMDgAAAC8BQAAABxAR/Q9ERP8D" options:0];
        if (EgretDecodeImage(animated,&width,&height)) return 39;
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
        if (EgretDecodeImage(encode([NSMutableData dataWithLength:2049*2048*4],2049,2048,CFSTR("public.png"),1),&width,&height)) return 36;
        return 0;
    }
}
