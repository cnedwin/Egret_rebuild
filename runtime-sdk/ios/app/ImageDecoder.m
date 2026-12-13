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

// A terminal EOI does not imply that the first scan header was complete.
// ImageIO can otherwise report success even with EOI inside the SOS fields.
static BOOL hasJpegScan(const uint8_t *bytes, NSUInteger count) {
    const uint8_t *p=bytes+2, *end=bytes+count-2;
    while (p<end && *p==255) {
        while (p<end && *p==255) p++;
        if (end-p<3) return NO;
        unsigned tag=*p++;
        if (tag==1) continue;
        if (!tag || (tag>=0xd0 && tag<=0xd9)) return NO;
        unsigned length=256*p[0]+p[1];
        if (length<2 || length>=end-p) return NO;
        if (tag==0xda) return length>=8 && p[2]>=1 && p[2]<=4 && length==6+2*p[2];
        p+=length;
    }
    return NO;
}

// ImageIO can return a complete raster and report UnexpectedEOF on baseline
// 4:4:4 JPEGs with two vertically stacked blocks per component. Only recover
// that layout after independently walking every encoded block through EOI.
// ImageIO still owns pixel decoding, color management and orientation.
typedef struct {
    const uint8_t *counts, *values;
} ScanTable;

typedef struct {
    const uint8_t *next, *end;
    unsigned byte, left;
} ScanBits;

static int scanBit(ScanBits *bits) {
    if (!bits->left) {
        if (bits->next==bits->end) return -1;
        bits->byte=*bits->next++;
        if (bits->byte==255 && (bits->next==bits->end || *bits->next++!=0)) return -1;
        bits->left=8;
    }
    return (bits->byte>>--bits->left)&1;
}

static int scanSymbol(ScanBits *bits, ScanTable table) {
    int code=0, offset=0;
    for (int i=0;i<16;i++) {
        int bit=scanBit(bits);
        if (bit<0) return -1;
        code=2*code+bit;
        if (code<table.counts[i]) return table.values[offset+code];
        code-=table.counts[i];
        offset+=table.counts[i];
    }
    return -1;
}

static BOOL scanBlock(ScanBits *bits, ScanTable dc, ScanTable ac) {
    int size=scanSymbol(bits,dc);
    if (size<0 || size>11) return NO;
    for (int i=0;i<size;i++) if (scanBit(bits)<0) return NO;
    for (int k=1;k<64;) {
        int symbol=scanSymbol(bits,ac);
        if (symbol<0) return NO;
        if (!symbol) return YES;
        size=symbol&15;
        k+=1+(symbol>>4);
        if (k>64 || size>10 || (!size && symbol!=0xf0)) return NO;
        for (int i=0;i<size;i++) if (scanBit(bits)<0) return NO;
    }
    return YES;
}

static BOOL completeVerticalJpeg(const uint8_t *bytes, NSUInteger count, NSUInteger w, NSUInteger h) {
    static const uint8_t components[]={3,1,0x12,0,2,0x12,0,3,0x12,0};
    static const uint8_t scan[]={3,1,0,2,0x11,3,0x11,0,63,0};
    ScanTable tables[2][2]={0};
    BOOL frame=NO, quantizer=NO;
    // The caller already required SOI and a terminal EOI.
    const uint8_t *p=bytes+2, *end=bytes+count-2;
    while (end-p>=4 && p[0]==255) {
        unsigned tag=p[1], length=256*p[2]+p[3];
        if (length<2 || length>end-p-2) return NO;
        const uint8_t *limit=p+2+length;
        p+=4;
        if (tag==0xc0) {
            if (frame || length!=17 || p[0]!=8 || 256u*p[1]+p[2]!=h || 256u*p[3]+p[4]!=w ||
                memcmp(p+5,components,sizeof(components))) return NO;
            frame=YES;
        } else if (tag==0xdb) {
            if (quantizer || length!=67 || p[0]!=0 || memchr(p+1,0,64)) return NO;
            quantizer=YES;
        } else if (tag==0xc4) {
            while (p<limit) {
                if (limit-p<17 || (*p&~0x11)) return NO;
                ScanTable *table=&tables[*p>>4][*p&1];
                if (table->counts) return NO;
                table->counts=++p;
                int symbols=0, available=1;
                for (int i=0;i<16;i++) {
                    available=2*available-p[i];
                    if (available<1) return NO;
                    symbols+=p[i];
                }
                p+=16;
                if (!symbols || symbols>256 || symbols>limit-p) return NO;
                table->values=p;
                p+=symbols;
            }
        } else if (tag==0xda) {
            if (!frame || !quantizer || length!=sizeof(scan)+2 || memcmp(p,scan,sizeof(scan))) return NO;
            for (int i=0;i<2;i++) if (!tables[0][i].values || !tables[1][i].values) return NO;
            ScanBits bits={limit,end,0,0};
            NSUInteger units=((w+7)/8)*((h+15)/16);
            for (NSUInteger i=0;i<units;i++) {
                for (int block=0;block<6;block++) {
                    int index=block<2?0:1;
                    if (!scanBlock(&bits,tables[0][index],tables[1][index])) return NO;
                }
            }
            if (bits.next!=end) return NO;
            while (bits.left) if (scanBit(&bits)!=1) return NO;
            return YES;
        } else if (tag!=0xfe && (tag<0xe0 || tag>0xef)) return NO;
        p=limit;
    }
    return NO;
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
    if (jpeg && !hasJpegScan(bytes,count)) return nil;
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
    CGImageSourceStatus status=CGImageSourceGetStatusAtIndex(source,0);
    BOOL complete=status==kCGImageStatusComplete || (jpeg && status==kCGImageStatusUnexpectedEOF &&
        completeVerticalJpeg(bytes,count,w,h));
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
