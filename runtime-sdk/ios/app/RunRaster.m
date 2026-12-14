// SPDX-License-Identifier: Apache-2.0
#import "RunRaster.h"
#import <CoreText/CoreText.h>
#import <CoreGraphics/CoreGraphics.h>
#import <math.h>

static const NSUInteger MaxRuns=256, MaxTextUnits=43690, MaxJSONBytes=512*1024, MaxPixels=1024*1024;

static BOOL unicodeString(id value,NSUInteger max,BOOL rejectNul) {
    if (![value isKindOfClass:NSString.class] || [value length]>max) return NO;
    NSString *text=value;
    for(NSUInteger i=0;i<text.length;i++){
        unichar c=[text characterAtIndex:i];
        if(rejectNul && !c)return NO;
        if(CFStringIsSurrogateHighCharacter(c)){
            if(++i>=text.length || !CFStringIsSurrogateLowCharacter([text characterAtIndex:i]))return NO;
        }else if(CFStringIsSurrogateLowCharacter(c))return NO;
    }
    return YES;
}
static BOOL booleanValue(id value) {
    return [value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value)==CFBooleanGetTypeID();
}
static BOOL number(id value,double min,double max,BOOL integer) {
    if(![value isKindOfClass:NSNumber.class] || booleanValue(value))return NO;
    double n=[value doubleValue];
    return isfinite(n) && n>=min && n<=max && (!integer || floor(n)==n);
}

static NSArray<NSDictionary *> *runsFromJSON(NSString *json,BOOL painted) {
    // The bridge receives only bounded strings, not arbitrary JS object graphs.
    if(![json isKindOfClass:NSString.class] || !json.length || json.length>MaxJSONBytes)return nil;
    NSData *data=[json dataUsingEncoding:NSUTF8StringEncoding];
    if(!data || data.length>MaxJSONBytes)return nil;
    id parsed=[NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
    if(![parsed isKindOfClass:NSArray.class] || [parsed count]>MaxRuns)return nil;
    NSUInteger total=0;
    for(id candidate in parsed){
        if(![candidate isKindOfClass:NSDictionary.class])return nil;
        NSDictionary *run=candidate;
        if(!unicodeString(run[@"text"],4096,YES) || !unicodeString(run[@"fontFamily"],256,YES) ||
            ![run[@"fontFamily"] length] || !number(run[@"size"],1,256,NO) || !number(run[@"weight"],1,1000,YES) ||
            !booleanValue(run[@"italic"]))return nil;
        total += [run[@"text"] length]+[run[@"fontFamily"] length];
        if(total>MaxTextUnits)return nil;
        if(painted && (!number(run[@"x"],-4096,4096,NO) || !number(run[@"y"],-4096,4096,NO) ||
            !number(run[@"maxWidth"],0,4096,NO) || !number(run[@"strokeWidth"],0,512,NO) ||
            !number(run[@"color"],0xff000000,0xffffffff,YES) ||
            !number(run[@"strokeColor"],0xff000000,0xffffffff,YES)))return nil;
    }
    return parsed;
}

// CoreText weights are normalized, not CSS integers. Interpolate conventional
// native weights and allow the font manager to choose the nearest actual face.
static CGFloat nativeWeight(NSUInteger weight) {
    static const CGFloat table[]={-0.8,-0.6,-0.4,0,0.23,0.3,0.4,0.56,0.62};
    double position=(MIN(MAX(weight,100),900)-100)/100.0;
    NSUInteger lo=(NSUInteger)floor(position),hi=MIN(lo+1,8);
    return table[lo]+(table[hi]-table[lo])*(position-lo);
}

static CTFontRef matchingFont(NSString *family,CGFloat size,NSUInteger weight,BOOL italic) CF_RETURNS_RETAINED {
    CTFontSymbolicTraits symbolic=(italic?kCTFontItalicTrait:0)|(weight>=700?kCTFontBoldTrait:0);
    NSDictionary *traits=@{(__bridge NSString *)kCTFontWeightTrait:@(nativeWeight(weight)),
        (__bridge NSString *)kCTFontSymbolicTrait:@(symbolic)};
    NSDictionary *attributes=@{(__bridge NSString *)kCTFontFamilyNameAttribute:family,
        (__bridge NSString *)kCTFontTraitsAttribute:traits};
    CTFontDescriptorRef query=CTFontDescriptorCreateWithAttributes((__bridge CFDictionaryRef)attributes);
    if(!query)return NULL;
    // A missing explicit family must try the next requested family, not merely
    // accept a replacement selected for its weight by the system font manager.
    NSSet *mandatory=[NSSet setWithObject:(__bridge NSString *)kCTFontFamilyNameAttribute];
    CTFontDescriptorRef match=CTFontDescriptorCreateMatchingFontDescriptor(query,(__bridge CFSetRef)mandatory);
    CFRelease(query);
    if(!match)return NULL;
    CTFontRef font=CTFontCreateWithFontDescriptor(match,size,NULL);
    CFRelease(match);
    return font;
}

static CTFontRef systemFont(CGFloat size,NSUInteger weight,BOOL italic) CF_RETURNS_RETAINED {
    CTFontRef base=CTFontCreateUIFontForLanguage(weight>=600?kCTFontUIFontEmphasizedSystem:kCTFontUIFontSystem,size,NULL);
    if(!base)base=CTFontCreateWithName(CFSTR("Helvetica"),size,NULL);
    if(!base)return NULL;
    NSString *family=CFBridgingRelease(CTFontCopyFamilyName(base));
    CTFontRef styled=family.length?matchingFont(family,size,weight,italic):NULL;
    if(styled){CFRelease(base);return styled;}
    return base;
}

static CTFontRef requestedFont(NSString *family,CGFloat size,NSUInteger weight,BOOL italic) CF_RETURNS_RETAINED {
    NSString *name=[family stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if(name.length>=2 && (([name hasPrefix:@"'"]&&[name hasSuffix:@"'"])||([name hasPrefix:@"\""]&&[name hasSuffix:@"\""])))
        name=[name substringWithRange:NSMakeRange(1,name.length-2)];
    if(!name.length)return NULL;
    NSString *lower=name.lowercaseString;
    if([lower isEqualToString:@"sans-serif"] || [lower isEqualToString:@"system-ui"] || [lower isEqualToString:@"-apple-system"])
        return systemFont(size,weight,italic);
    if([lower isEqualToString:@"serif"])name=@"Times New Roman";
    else if([lower isEqualToString:@"monospace"])name=@"Menlo";
    return matchingFont(name,size,weight,italic);
}

static CTFontRef fontForRun(NSDictionary *run) CF_RETURNS_RETAINED {
    CGFloat size=[run[@"size"] doubleValue];
    NSUInteger weight=[run[@"weight"] unsignedIntegerValue];
    BOOL italic=[run[@"italic"] boolValue];
    CTFontRef base=NULL;
    NSMutableArray *cascade=[NSMutableArray new];
    // A CSS-style family list precedes the native fallback cascade. CoreText
    // chooses coverage and shapes the complete run, including fallback fonts.
    for(NSString *family in [run[@"fontFamily"] componentsSeparatedByString:@","]){
        CTFontRef resolved=requestedFont(family,size,weight,italic);
        if(!resolved)continue;
        if(!base)base=resolved;
        else {
            id descriptor=CFBridgingRelease(CTFontCopyFontDescriptor(resolved));
            if(descriptor)[cascade addObject:descriptor];
            CFRelease(resolved);
        }
        if(cascade.count>=16)break;
    }
    if(!base)base=systemFont(size,weight,italic);
    if(!base)return NULL;
    if(cascade.count){
        NSArray *system=CFBridgingRelease(CTFontCopyDefaultCascadeListForLanguages(base,NULL));
        if(system)[cascade addObjectsFromArray:system];
        CTFontDescriptorRef descriptor=CTFontCopyFontDescriptor(base);
        CTFontDescriptorRef combined=descriptor?CTFontDescriptorCreateCopyWithAttributes(descriptor,
            (__bridge CFDictionaryRef)@{(__bridge NSString *)kCTFontCascadeListAttribute:cascade}):NULL;
        CTFontRef replacement=combined?CTFontCreateWithFontDescriptor(combined,size,NULL):NULL;
        if(combined)CFRelease(combined);
        if(descriptor)CFRelease(descriptor);
        if(replacement){CFRelease(base);base=replacement;}
    }
    if(weight>=700 && !(CTFontGetSymbolicTraits(base)&kCTFontBoldTrait)){
        CTFontRef bold=CTFontCreateCopyWithSymbolicTraits(base,size,NULL,kCTFontBoldTrait,kCTFontBoldTrait);
        if(bold){CFRelease(base);base=bold;}
    }
    if(italic && !(CTFontGetSymbolicTraits(base)&kCTFontItalicTrait)){
        CTFontRef styled=CTFontCreateCopyWithSymbolicTraits(base,size,NULL,kCTFontItalicTrait,kCTFontItalicTrait);
        if(!styled){
            // Some fallback families provide no italic face. Apply the same
            // font transform for measurement and drawing rather than drop it.
            CGAffineTransform slant=CGAffineTransformMake(1,0,.22,1,0,0);
            styled=CTFontCreateCopyWithAttributes(base,size,&slant,NULL);
        }
        if(styled){CFRelease(base);base=styled;}
    }
    return base;
}

// Retain resolved fonts only for a single bounded request. Repeated styled runs
// share a descriptor without making system-font lifetime a second global cache.
static CTFontRef cachedFont(NSDictionary *run,NSMutableDictionary *fonts) {
    NSArray *key=@[run[@"fontFamily"],run[@"size"],run[@"weight"],run[@"italic"]];
    id previous=fonts[key];
    if(previous)return (__bridge CTFontRef)previous;
    CTFontRef font=fontForRun(run);
    if(font)fonts[key]=CFBridgingRelease(font);
    return (__bridge CTFontRef)fonts[key];
}

static CTLineRef lineForRun(NSDictionary *run,CTFontRef font,CGColorRef color,BOOL outline) CF_RETURNS_RETAINED {
    NSMutableDictionary *attrs=[NSMutableDictionary dictionaryWithObject:(__bridge id)font
        forKey:(__bridge NSString *)kCTFontAttributeName];
    if(color)attrs[(__bridge NSString *)kCTForegroundColorAttributeName]=(__bridge id)color;
    if(outline){
        attrs[(__bridge NSString *)kCTStrokeColorAttributeName]=(__bridge id)color;
        // CoreText wants a positive stroke-only width as a percentage of font
        // size. The shared contract specifies a radius, so the pen is twice it.
        attrs[(__bridge NSString *)kCTStrokeWidthAttributeName]=@(200*[run[@"strokeWidth"] doubleValue]/[run[@"size"] doubleValue]);
    }
    NSAttributedString *attributed=[[NSAttributedString alloc] initWithString:run[@"text"] attributes:attrs];
    return CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)attributed);
}

typedef struct {double width;CGFloat ascent,descent;CGRect ink;} RunMetrics;
static BOOL metrics(CTLineRef line,CTFontRef font,BOOL hasText,BOOL wantInk,RunMetrics *out) {
    out->width=CTLineGetTypographicBounds(line,&out->ascent,&out->descent,NULL);
    // Empty runs have no advance or ink, but the same nominal baseline metrics.
    if(!hasText){out->ascent=CTFontGetAscent(font);out->descent=CTFontGetDescent(font);}
    CGRect ink=wantInk&&hasText?CTLineGetImageBounds(line,NULL):CGRectZero;
    out->ink=CGRectIsNull(ink)||CGRectIsEmpty(ink)?CGRectZero:ink;
    return isfinite(out->width)&&out->width>=0&&isfinite(out->ascent)&&out->ascent>=0&&
        isfinite(out->descent)&&out->descent>=0&&isfinite(out->ink.origin.x)&&isfinite(out->ink.origin.y)&&
        isfinite(out->ink.size.width)&&isfinite(out->ink.size.height);
}

static NSArray *measureRuns(NSString *json,BOOL wantInk) {
    NSArray *runs=runsFromJSON(json,NO);
    if(!runs)return nil;
    NSMutableArray *values=[NSMutableArray arrayWithCapacity:runs.count];
    NSMutableDictionary *fonts=[NSMutableDictionary new];
    for(NSDictionary *run in runs){
        @autoreleasepool {
            CTFontRef font=cachedFont(run,fonts);
            if(!font)return nil;
            CTLineRef line=lineForRun(run,font,NULL,NO);
            RunMetrics m={0};
            BOOL valid=line&&metrics(line,font,[run[@"text"] length]>0,wantInk,&m);
            if(line)CFRelease(line);
            if(!valid)return nil;
            if(wantInk)[values addObject:@{@"width":@(m.width),@"ascent":@(m.ascent),@"descent":@(m.descent),
                @"left":@(CGRectGetMinX(m.ink)),@"right":@(CGRectGetMaxX(m.ink)),
                @"top":@(-CGRectGetMaxY(m.ink)),@"bottom":@(-CGRectGetMinY(m.ink))}];
            else [values addObject:@(m.width)];
        }
    }
    return values;
}

NSArray<NSNumber *> *EgretMeasureTextRuns(NSString *json) {return measureRuns(json,NO);}
NSArray<NSDictionary *> *EgretMeasureTextInkRuns(NSString *json) {return measureRuns(json,YES);}

NSArray<NSNumber *> *EgretTextGraphemeEnds(NSString *text) {
    if(!unicodeString(text,8192,NO))return nil;
    NSMutableArray *ends=[NSMutableArray new];
    for(NSUInteger start=0;start<text.length;){
        NSRange cluster=[text rangeOfComposedCharacterSequenceAtIndex:start];
        if(cluster.location!=start || !cluster.length || cluster.length>text.length-start)return nil;
        start=NSMaxRange(cluster);
        [ends addObject:@(start)];
    }
    return ends;
}

static CGColorRef colorFor(NSNumber *value,CGColorSpaceRef space) CF_RETURNS_RETAINED {
    uint32_t word=value.unsignedIntValue;
    CGFloat rgba[]={((word>>16)&255)/255.,((word>>8)&255)/255.,(word&255)/255.,1};
    return CGColorCreate(space,rgba);
}
static void drawLine(CGContextRef bitmap,CTLineRef line) {
    CGContextSetTextMatrix(bitmap,CGAffineTransformIdentity);
    CGContextSetTextPosition(bitmap,0,0);
    CTLineDraw(line,bitmap);
}

NSMutableData *EgretDrawTextRuns(NSUInteger width,NSUInteger height,NSString *json) {
    if(!width||!height||width>4096||height>4096||width*height>MaxPixels)return nil;
    NSArray *runs=runsFromJSON(json,YES);
    if(!runs)return nil;
    NSMutableData *result=[NSMutableData dataWithLength:width*height*4];
    CGColorSpaceRef space=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    if(!space)return nil;
    CGContextRef bitmap=CGBitmapContextCreate(result.mutableBytes,width,height,8,width*4,space,
        (CGBitmapInfo)kCGBitmapByteOrder32Big|kCGImageAlphaPremultipliedLast);
    if(!bitmap){CGColorSpaceRelease(space);return nil;}
    CGContextSetShouldAntialias(bitmap,true);
    CGContextSetShouldSmoothFonts(bitmap,false);
    CGContextSetLineJoin(bitmap,kCGLineJoinRound);
    BOOL valid=YES;
    NSMutableDictionary *fonts=[NSMutableDictionary new];
    for(NSDictionary *run in runs){
        @autoreleasepool {
            CGFloat fit=[run[@"maxWidth"] doubleValue];
            if(![run[@"text"] length] || !fit)continue;
            CTFontRef font=cachedFont(run,fonts);
            CGColorRef fill=colorFor(run[@"color"],space);
            CTLineRef line=font&&fill?lineForRun(run,font,fill,NO):NULL;
            RunMetrics m={0};
            valid=line&&metrics(line,font,YES,NO,&m);
            if(valid && m.width>0){
                CGContextSaveGState(bitmap);
                // Public y is the logical top. Translate the alphabetic baseline
                // into Quartz' bottom-origin coordinates, then compress to fit.
                CGContextTranslateCTM(bitmap,[run[@"x"] doubleValue],height-[run[@"y"] doubleValue]-m.ascent);
                CGContextScaleCTM(bitmap,MIN(1,fit/m.width),1);
                if([run[@"strokeWidth"] doubleValue]>0){
                    CGColorRef stroke=colorFor(run[@"strokeColor"],space);
                    CTLineRef outline=stroke?lineForRun(run,font,stroke,YES):NULL;
                    valid=outline!=NULL;
                    if(outline){drawLine(bitmap,outline);CFRelease(outline);}
                    if(stroke)CGColorRelease(stroke);
                }
                if(valid)drawLine(bitmap,line);
                CGContextRestoreGState(bitmap);
            }
            if(line)CFRelease(line);
            if(fill)CGColorRelease(fill);
            if(!valid)break;
        }
    }
    CGContextFlush(bitmap);
    CGContextRelease(bitmap);
    CGColorSpaceRelease(space);
    if(!valid)return nil;
    // Quartz blends into a premultiplied sRGB bitmap. Our shared atlas contract
    // owns straight RGBA8; convert once, with transparent channels set to zero.
    uint8_t *p=result.mutableBytes;
    for(NSUInteger i=0;i<width*height;i++,p+=4){
        const unsigned alpha=p[3];
        for(unsigned c=0;c<3;c++)p[c]=alpha?(uint8_t)MIN(255,(p[c]*255u+alpha/2)/alpha):0;
    }
    return result;
}
