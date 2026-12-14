// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>
#import <CommonCrypto/CommonDigest.h>

// The signed app's optional index is a cache. Neither the index nor game
// input supplies a file path. Match the exact pixels about to be published.
static NSData *astcResource(NSString *name, NSString *extension, NSUInteger cap) {
    NSURL *url=[NSBundle.mainBundle URLForResource:name withExtension:extension];
    NSNumber *size=nil;
    if (![url getResourceValue:&size forKey:NSURLFileSizeKey error:NULL] ||
        !size.unsignedIntegerValue || size.unsignedIntegerValue>cap) return nil;
    return [NSData dataWithContentsOfURL:url options:NSDataReadingMappedIfSafe error:NULL];
}

static NSDictionary *astcIndex(void) {
    NSData *data=astcResource(@"astc-pages",@"json",128*1024);
    if (!data || data.length>128*1024) return nil;
    NSDictionary *index=[NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
    if (![index isKindOfClass:NSDictionary.class] || ![index[@"version"] isEqual:@1] ||
        ![index[@"pages"] isKindOfClass:NSDictionary.class]) return nil;
    return index[@"pages"];
}

static NSString *astcDigest(NSData *data, NSUInteger start) {
    uint8_t hash[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256((const uint8_t *)data.bytes+start,(CC_LONG)(data.length-start),hash);
    const char *digits="0123456789abcdef";
    char text[2*sizeof(hash)];
    for (size_t i=0;i<sizeof(hash);i++) {
        text[2*i]=digits[hash[i]>>4];text[2*i+1]=digits[hash[i]&15];
    }
    return [[NSString alloc] initWithBytes:text length:sizeof(text) encoding:NSASCIIStringEncoding];
}

static NSData *astcPayload(NSDictionary *index, NSData *rgba, NSUInteger width, NSUInteger height, NSUInteger available, NSUInteger *offset) {
    NSString *dimensions=[NSString stringWithFormat:@"%lux%lu",(unsigned long)width,(unsigned long)height];
    NSDictionary *group=index[dimensions];
    if (![group isKindOfClass:NSDictionary.class]) return nil;
    NSArray *record=group[astcDigest(rgba,0)];
    if (![record isKindOfClass:NSArray.class] || record.count!=3 ||
        ![record[0] isKindOfClass:NSNumber.class] || ![record[1] isKindOfClass:NSNumber.class] ||
        ![record[2] isKindOfClass:NSString.class]) return nil;
    NSUInteger identifier=[record[0] unsignedIntegerValue],start=[record[1] unsignedIntegerValue];
    if (identifier>=1024 || start>6*1024*1024 || start%16) return nil;
    NSUInteger bytes=0,w=width,h=height;
    for (;;) {
        bytes+=((w+3)/4)*((h+3)/4)*16;
        if (w==1 && h==1) break;
        w=MAX(1,w/2);h=MAX(1,h/2);
    }
    if (bytes>available || start+bytes>6*1024*1024) return nil;
    NSString *name=[NSString stringWithFormat:@"astc-%lu",(unsigned long)identifier];
    NSData *payload=astcResource(name,@"data",start+bytes);
    if (payload.length!=start+bytes || ![record[2] isEqualToString:astcDigest(payload,start)]) return nil;
    *offset=start;
    return payload;
}
