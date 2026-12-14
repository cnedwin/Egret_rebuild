// SPDX-License-Identifier: Apache-2.0
// Build-machine helper only. Neither this program nor libate ships in the game.
#import "app/ImageDecoder.h"
#import <AppleTextureEncoder.h>
#import <CommonCrypto/CommonDigest.h>
#import <math.h>

// Wing chooses smaller base pages by averaging encoded bytes. Once selected,
// mip filtering for the Metal sRGB sampler must instead average linear light.
static NSData *halfSize(NSData *rgba, NSUInteger w, NSUInteger h, BOOL linearLight) {
    static double linear[256];
    static uint8_t srgb[65536];
    if (linearLight && !linear[255]) {
        for (int i=0;i<256;i++) {
            double c=i/255.;
            linear[i]=c<=.04045 ? c/12.92 : pow((c+.055)/1.055,2.4);
        }
        for (int i=0;i<65536;i++) {
            double c=i/65535.;
            srgb[i]=lround(255*(c<=.0031308 ? 12.92*c : 1.055*pow(c,1./2.4)-.055));
        }
    }
    NSUInteger width=MAX(1,w/2), height=MAX(1,h/2);
    NSMutableData *out=[NSMutableData dataWithLength:width*height*4];
    const uint8_t *in=rgba.bytes;
    uint8_t *dst=out.mutableBytes;
    // An odd mip must include its last row and column. The independent
    // Wing-base path below deliberately follows Wing's integer crop rule.
    if (linearLight && ((w>1 && (w&1)) || (h>1 && (h&1)))) {
        for (NSUInteger y=0;y<height;y++) for (NSUInteger x=0;x<width;x++) {
            double rgb[3]={0};
            const NSUInteger x0=x*w, x1=x0+w, y0=y*h, y1=y0+h;
            for (NSUInteger j=y0/height;j*height<y1;j++) {
                NSUInteger vertical=MIN(y1,(j+1)*height)-MAX(y0,j*height);
                for (NSUInteger i=x0/width;i*width<x1;i++) {
                    NSUInteger area=vertical*(MIN(x1,(i+1)*width)-MAX(x0,i*width));
                    for (NSUInteger k=0;k<3;k++) rgb[k]+=linear[in[(j*w+i)*4+k]]*area;
                }
            }
            for (NSUInteger k=0;k<3;k++) *dst++=srgb[lround(65535*rgb[k]/(w*h))];
            *dst++=255;
        }
        return out;
    }
    for (NSUInteger y=0;y<height;y++) for (NSUInteger x=0;x<width;x++) {
        const uint8_t *a=in+4*(2*y*w+2*x), *b=a+(w>1?4:0), *c=a+(h>1?4*w:0), *d=c+(b-a);
        for (int i=0;i<3;i++) *dst++=linearLight ?
            srgb[lround((linear[a[i]]+linear[b[i]]+linear[c[i]]+linear[d[i]])*(65535./4))] :
            (a[i]+b[i]+c[i]+d[i]+2)/4;
        *dst++=255;
    }
    return out;
}

static NSUInteger sizeOfChain(NSUInteger w, NSUInteger h) {
    NSUInteger bytes=0;
    for (;;) {
        bytes+=((w+3)/4)*((h+3)/4)*16;
        if (w==1 && h==1) return bytes;
        w=MAX(1,w/2);h=MAX(1,h/2);
    }
}

// Reuse a larger page's mip tail only if it also represents Wing's
// independently downsampled bytes. A high-contrast edge can disqualify it.
static NSData *checkChain(at_encoder_t encoder, NSData *pixels, NSUInteger w, NSUInteger h, NSData *reuse, double *rms) {
    NSUInteger count=sizeOfChain(w,h);
    NSMutableData *encoded=reuse ? nil : [NSMutableData dataWithLength:count];
    NSData *data=reuse ?: encoded;
    if (!data || data.length<count) return nil;
    uint8_t *blocks=reuse ? (uint8_t *)reuse.bytes+(reuse.length-count) : encoded.mutableBytes;
    if ((uintptr_t)blocks%16) return nil;
    uint64_t squaredError=0, samples=0;
    for (;;) {
        @autoreleasepool {
            NSUInteger row=((w+3)/4)*16, length=row*((h+3)/4);
            at_texel_region_t src={(void *)pixels.bytes,{(uint32_t)w,(uint32_t)h,1},w*4,w*h*4};
            at_block_buffer_t dest={blocks,row,length};
            if (!reuse && !(at_encoder_compress_texels(encoder,&src,&dest,0x1p-15f,at_flags_default)>=0)) return nil;
            // Compare the actual decoded RGB bytes, including every small mip.
            NSMutableData *decoded=[NSMutableData dataWithLength:pixels.length];
            at_texel_region_t check={decoded.mutableBytes,src.validSize,src.rowBytes,src.sliceBytes};
            if (at_encoder_decompress_texels(encoder,&dest,&check,at_flags_default)!=at_error_success) return nil;
            const uint8_t *a=pixels.bytes, *b=decoded.bytes;
            for (NSUInteger i=0;i<pixels.length;i+=4) {
                for (int j=0;j<3;j++) {
                    int delta=a[i+j]-b[i+j];
                    squaredError+=delta*delta;
                }
            }
            samples+=w*h*3;
            if (w==1 && h==1) break;
            pixels=halfSize(pixels,w,h,YES);
            w=MAX(1,w/2);h=MAX(1,h/2);blocks+=length;
        }
    }
    *rms=sqrt((double)squaredError/samples);
    return data;
}

int main(int argc, const char **argv) {
    @autoreleasepool {
        if (argc!=2) return 1;
        NSUInteger budget=strtoul(argv[1],NULL,10), w=0, h=0;
        NSData *image=[NSFileHandle.fileHandleWithStandardInput readDataToEndOfFile];
        NSData *rgba=EgretDecodeImage(image,&w,&h);
        if (!rgba || !budget || budget>8*1024*1024) return 0;
        const uint8_t *bytes=rgba.bytes;
        for (NSUInteger i=3;i<rgba.length;i+=4) if (bytes[i]!=255) return 0;
        at_encoder_t encoder=at_encoder_create(at_texel_format_rgba8_unorm,at_alpha_opaque,
            at_block_format_astc_4x4_ldr,at_alpha_opaque,NULL);
        if (!encoder) return 1;
        NSData *chain=nil;
        while (w>=128 && h>=128) {
            @autoreleasepool {
                NSUInteger count=sizeOfChain(w,h);
                double rms=0;
                BOOL shared=chain && checkChain(encoder,rgba,w,h,chain,&rms) && rms<=4;
                NSData *data=shared ? chain : count<=budget ? checkChain(encoder,rgba,w,h,nil,&rms) : nil;
                if (data && rms<=5) {
                    // A negative length references the tail of the last accepted
                    // chain. The private build-host pipe is little endian.
                    int32_t header[]={(int32_t)w,(int32_t)h,shared ? -(int32_t)count : (int32_t)count};
                    uint8_t digest[CC_SHA256_DIGEST_LENGTH];
                    CC_SHA256(rgba.bytes,(CC_LONG)rgba.length,digest);
                    fwrite(header,sizeof(header),1,stdout);
                    fwrite(&rms,sizeof(rms),1,stdout);
                    fwrite(digest,sizeof(digest),1,stdout);
                    if (!shared) {
                        fwrite(data.bytes,count,1,stdout);
                        chain=data;
                        budget-=count;
                    }
                }
                rgba=halfSize(rgba,w,h,NO);
                w/=2;h/=2;
            }
        }
        return ferror(stdout) ? 1 : 0;
    }
}
