// SPDX-License-Identifier: Apache-2.0
#import "app/MetalFrame.h"
#include <stdlib.h>

static NSData *load(NSString *dir, NSString *name) {
    return [NSData dataWithContentsOfFile:[dir stringByAppendingPathComponent:name]];
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 2) return 2;
        NSString *dir = [NSString stringWithUTF8String:argv[1]];
        NSArray *cases = [NSJSONSerialization JSONObjectWithData:load(dir,@"cases.json") options:0 error:nil];
        id<MTLDevice> device = MTLCreateSystemDefaultDevice();
        NSError *error = nil;
        MetalFrame *frame = [[MetalFrame alloc] initWithDevice:device error:&error];
        if (!frame || !cases.count) { NSLog(@"Test setup failed: %@",error); return 2; }
        size_t checked = 0;
        for (NSDictionary *test in cases) {
            NSString *name = test[@"name"];
            NSUInteger w = [test[@"width"] unsignedIntegerValue], h = [test[@"height"] unsignedIntegerValue];
            NSArray *pages = test[@"pages"];
            for (NSDictionary *p in pages) {
                if (![frame upload:load(dir,p[@"file"]) slot:[p[@"slot"] unsignedIntegerValue]
                    width:[p[@"w"] unsignedIntegerValue] height:[p[@"h"] unsignedIntegerValue] worldColor:NO]) return 2;
            }
            MTLTextureDescriptor *desc = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm_sRGB
                width:w height:h mipmapped:NO];
            desc.usage = MTLTextureUsageRenderTarget;
            desc.storageMode = MTLStorageModePrivate;
            id<MTLTexture> target = [device newTextureWithDescriptor:desc];
            NSData *packet = load(dir,[name stringByAppendingPathExtension:@"bin"]);
            if (!target || !packet) return 2;
            error = nil;
            if (![frame draw:packet target:target drawable:nil error:&error]) {
                NSLog(@"%@ rejected: %@",name,error); return 1;
            }
            NSData *image = [frame readback:target];
            if (image.length != w*h*4) return 2;
            for (NSArray *probe in test[@"probes"]) {
                unsigned x = [probe[0] unsignedIntValue], y = [probe[1] unsignedIntValue];
                if (x >= w || y >= h) return 2;
                const uint8_t *p = (const uint8_t *)image.bytes + 4*(w*y+x);
                int tolerance = [probe[5] intValue];
                if (abs(p[2]-[probe[2] intValue]) > tolerance || abs(p[1]-[probe[3] intValue]) > tolerance
                    || abs(p[0]-[probe[4] intValue]) > tolerance || p[3] != 255) {
                    NSLog(@"%@ expected %@, read RGBA %u,%u,%u,%u",name,probe,p[2],p[1],p[0],p[3]); return 1;
                }
                ++checked;
            }
            if (pages.count) {
                [frame releasePages];
                if ([frame draw:packet target:target drawable:nil error:&error] || error.code != 2) {
                    NSLog(@"%@ accepted a retired page or returned the wrong error",name); return 1;
                }
            }
        }
        [frame releasePages];
        printf("%lu Metal frames, %zu pixel probes passed on %s\n",(unsigned long)cases.count,checked,device.name.UTF8String);
    }
    return 0;
}
