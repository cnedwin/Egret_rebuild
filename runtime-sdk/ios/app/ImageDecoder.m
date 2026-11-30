// SPDX-License-Identifier: Apache-2.0
#import "ImageDecoder.h"
#import <Accelerate/Accelerate.h>
#import <ImageIO/ImageIO.h>
#import <JavaScriptCore/JavaScriptCore.h>

static uint32_t littleEndian32(const uint8_t *p) {
    return (uint32_t)p[0]|(uint32_t)p[1]<<8|(uint32_t)p[2]<<16|(uint32_t)p[3]<<24;
}

// Admit exactly one complete still WebP bitstream, including RIFF padding.
static BOOL stillWebP(const uint8_t *p, NSUInteger n) {
    if (n<20 || memcmp(p,"RIFF",4) || memcmp(p+8,"WEBP",4) || littleEndian32(p+4)!=n-8) return NO;
    NSUInteger offset=12, imageCount=0;
    while (offset<n) {
        if (n-offset<8) return NO;
        const uint8_t *chunk=p+offset;
        NSUInteger length=littleEndian32(chunk+4);
        if (length>n-offset-8 || (length&1)>n-offset-8-length) return NO;
        if (!memcmp(chunk,"ANIM",4) || !memcmp(chunk,"ANMF",4)) return NO;
        if (!memcmp(chunk,"VP8X",4) && (length!=10 || (chunk[8]&2))) return NO;
        if (!memcmp(chunk,"VP8 ",4) || !memcmp(chunk,"VP8L",4)) imageCount++;
        offset+=8+length+(length&1);
    }
    return imageCount==1;
}

// EXIF's integer rotations and reflections preserve the straight color of every texel.
static NSData *orientedPixels(NSData *pixels, NSInteger w, NSInteger h, NSUInteger orientation) {
    if (orientation==1) return pixels;
    NSInteger first,step,row;
    switch (orientation) {
        case 2: first=w-1;     step=-1; row=w;  break;
        case 3: first=w*h-1;   step=-1; row=-w; break;
        case 4: first=(h-1)*w; step=1;  row=-w; break;
        case 5: first=0;       step=w;  row=1;  break;
        case 6: first=(h-1)*w; step=-w; row=1;  break;
        case 7: first=w*h-1;   step=-w; row=-1; break;
        case 8: first=w-1;     step=w;  row=-1; break;
        default: return nil;
    }
    NSInteger width=orientation>4?h:w, height=orientation>4?w:h;
    NSMutableData *result=[NSMutableData dataWithLength:pixels.length];
    const uint32_t *source=pixels.bytes;
    uint32_t *out=result.mutableBytes;
    for (NSInteger y=0;y<height;y++) {
        NSInteger i=first+y*row;
        for (NSInteger x=0;x<width;x++,i+=step) *out++=source[i];
    }
    return result;
}

NSData *EgretDecodeImage(NSData *encoded, NSUInteger *width, NSUInteger *height) {
    if (!width || !height || !encoded.length || encoded.length > 16*1024*1024) return nil;
    // ImageIO also decodes partial files. Admit complete standalone datastreams before probing.
    static const uint8_t signature[]={137,80,78,71,13,10,26,10};
    static const uint8_t endChunk[]={0,0,0,0,'I','E','N','D',174,66,96,130};
    const uint8_t *bytes=encoded.bytes;
    NSUInteger count=encoded.length;
    BOOL png=count>=sizeof(signature)+sizeof(endChunk) && !memcmp(bytes,signature,sizeof(signature)) &&
        !memcmp(bytes+count-sizeof(endChunk),endChunk,sizeof(endChunk));
    BOOL jpeg=count>=4 && bytes[0]==255 && bytes[1]==216 && bytes[count-2]==255 && bytes[count-1]==217;
    BOOL webp=stillWebP(bytes,count);
    if (!png && !jpeg && !webp) return nil;
    CFStringRef expected=png?CFSTR("public.png"):(jpeg?CFSTR("public.jpeg"):CFSTR("org.webmproject.webp"));
    NSDictionary *probe=@{(__bridge NSString *)kCGImageSourceShouldCache:@NO,
                          (__bridge NSString *)kCGImageSourceTypeIdentifierHint:(__bridge NSString *)expected};
    CGImageSourceRef source=CGImageSourceCreateWithData((__bridge CFDataRef)encoded,(__bridge CFDictionaryRef)probe);
    if (!source) return nil;
    CFStringRef type=CGImageSourceGetType(source);
    if (!type || !CFEqual(type,expected) ||
        CGImageSourceGetCount(source)!=1 || CGImageSourceGetStatus(source)!=kCGImageStatusComplete) {
        CFRelease(source);
        return nil;
    }
    NSDictionary *info=CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source,0,(__bridge CFDictionaryRef)probe));
    NSUInteger w=[info[(__bridge NSString *)kCGImagePropertyPixelWidth] unsignedIntegerValue];
    NSUInteger h=[info[(__bridge NSString *)kCGImagePropertyPixelHeight] unsignedIntegerValue];
    NSNumber *tag=info[(__bridge NSString *)kCGImagePropertyOrientation];
    NSUInteger orientation=tag ? tag.unsignedIntegerValue : 1;
    if (!w || w>4096 || !h || h>4096 || w*h>4194304 || orientation<1 || orientation>8) {
        CFRelease(source);
        return nil;
    }
    CGImageRef image=CGImageSourceCreateImageAtIndex(source,0,(__bridge CFDictionaryRef)probe);
    if (!image || CGImageGetWidth(image)!=w || CGImageGetHeight(image)!=h) {
        if (image) CGImageRelease(image);
        CFRelease(source);
        return nil;
    }
    // Convert the original image directly into straight sRGB RGBA. A premultiplied 8-bit
    // bitmap context or ImageIO thumbnail would discard color precision at low opacity.
    NSMutableData *pixels=[NSMutableData dataWithLength:w*h*4];
    CGColorSpaceRef space=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    vImage_CGImageFormat format={.bitsPerComponent=8,.bitsPerPixel=32,.colorSpace=space,
        .bitmapInfo=(CGBitmapInfo)kCGImageAlphaLast|kCGBitmapByteOrder32Big,.renderingIntent=kCGRenderingIntentDefault};
    vImage_Buffer buffer={pixels.mutableBytes,h,w,w*4};
    vImage_Error error=vImageBuffer_InitWithCGImage(&buffer,&format,NULL,image,kvImageNoAllocate);
    BOOL complete=CGImageSourceGetStatusAtIndex(source,0)==kCGImageStatusComplete;
    CGColorSpaceRelease(space);
    CGImageRelease(image);
    CFRelease(source);
    if (error!=kvImageNoError || !complete) return nil;
    NSData *result=orientedPixels(pixels,w,h,orientation);
    if (result) { *width=orientation>4?h:w; *height=orientation>4?w:h; }
    return result;
}

NSDictionary *EgretDecodeImageForJS(NSData *encoded, JSContext *context) {
    NSUInteger width=0,height=0;
    NSData *rgba=EgretDecodeImage(encoded,&width,&height);
    return EgretRgbaForJS(rgba,width,height,context);
}

NSDictionary *EgretRgbaForJS(NSData *rgba,NSUInteger width,NSUInteger height,JSContext *context) {
    if (!rgba || !context || !width || !height || width>4096 || height>4096 ||
        rgba.length!=width*height*4) return nil;
    JSContextRef ctx=context.JSGlobalContextRef;
    JSValueRef exception=NULL;
    JSObjectRef pixels=JSObjectMakeTypedArray(ctx,kJSTypedArrayTypeUint8Array,rgba.length,&exception);
    if (exception || !pixels) return nil;
    void *bytes=JSObjectGetTypedArrayBytesPtr(ctx,pixels,&exception);
    if (exception || !bytes) return nil;
    memcpy(bytes,rgba.bytes,rgba.length);
    return @{@"width":@(width),@"height":@(height),@"pixels":[JSValue valueWithJSValueRef:pixels inContext:context]};
}
