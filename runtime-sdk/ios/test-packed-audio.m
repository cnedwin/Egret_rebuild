// SPDX-License-Identifier: Apache-2.0
#import "app/PackedAudio.h"
#import "app/AssetReads.h"

#define REQUIRE(condition) do { if (!(condition)) { fprintf(stderr,"failed at line %d: %s\n",__LINE__,#condition); return 1; } } while (0)

static BOOL equalRange(NSURL *url, NSData *source, NSUInteger offset, NSUInteger size) {
    @autoreleasepool {
        NSData *restored=EgretReadPackedAudio(url,source.length,offset,size);
        if (restored && restored.length==size &&
            (!size || !memcmp(restored.bytes,(const uint8_t *)source.bytes+offset,size))) return YES;
        fprintf(stderr,"Different WAV range at %lu + %lu\n",(unsigned long)offset,(unsigned long)size);
        return NO;
    }
}

int main(int argc, char **argv) {
    @autoreleasepool {
        REQUIRE(argc==4 || argc==5);
        REQUIRE(!EgretStreamAudio(480000,2,48000,0,500));
        REQUIRE(!EgretStreamAudio(480000,2,48000,1,0));
        REQUIRE(EgretStreamAudio(480000,2,48000,0,480000));
        REQUIRE(EgretStreamAudio(480000,2,48000,0,0));
        REQUIRE(!EgretStreamAudio(479999,2,48000,0,0));
        REQUIRE(EgretStreamAudio(2097153,2,48000,0,256));
        NSURL *original=[NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[1]]];
        NSURL *url=[NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[2]]];
        NSString *digest=[NSString stringWithUTF8String:argv[3]];
        NSData *source=[NSData dataWithContentsOfURL:original];
        NSUInteger bytes=source.length, stored=[NSData dataWithContentsOfURL:url].length;
        REQUIRE(bytes>46 && stored<bytes && [url.pathExtension isEqual:@"data"]);
        REQUIRE(EgretCheckPackedAudio(url,stored,digest));
        if (argc==4) {
            // Exercise manifest lookup and repeated pulls through the real worker.
            NSBundle *bundle=[NSBundle bundleWithPath:url.URLByDeletingLastPathComponent.path];
            __block NSString *status=nil;
            AssetReads *reads=[[AssetReads alloc] initWithBundle:bundle diagnostics:YES
                completion:^(int identifier,NSString *result) { if (identifier==7) status=result; }];
            REQUIRE([reads startRange:7 path:@"copy.wav" offset:3 length:(int)bytes-4]);
            NSMutableData *received=[NSMutableData new];
            NSTimeInterval deadline=NSProcessInfo.processInfo.systemUptime+10;
            for (;;) {
                while (!status && NSProcessInfo.processInfo.systemUptime<deadline)
                    [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.005]];
                if ([status isEqual:@"eof"]) break;
                REQUIRE(status && !status.length);
                NSData *part=[reads takeBytes:7];
                REQUIRE(part.length && part.length<=65536);
                [received appendData:part];
                status=nil;
                REQUIRE([reads next:7]);
            }
            REQUIRE([received isEqual:[source subdataWithRange:NSMakeRange(3,bytes-4)]]);
            REQUIRE([reads.diagnostics[@"liveRequests"] intValue]==0);
            REQUIRE([reads.diagnostics[@"packedAudioParts"] intValue]>0);
            [reads close];
        }
        REQUIRE(!EgretCheckPackedAudio(url,stored+1,digest) && !EgretCheckPackedAudio(url,stored-1,digest));
        REQUIRE(!EgretCheckPackedAudio(url,stored,@"invalid"));
        REQUIRE(!EgretReadPackedAudio(original,bytes,0,1));
        REQUIRE(!EgretReadPackedAudio(url,bytes-1,0,1));
        REQUIRE(!EgretReadPackedAudio(url,bytes,bytes,1));
        REQUIRE(!EgretReadPackedAudio(url,bytes,NSUIntegerMax,1));
        REQUIRE(!EgretReadPackedAudio(url,bytes,0,256*1024+1));
        REQUIRE(equalRange(url,source,bytes,0));
        REQUIRE(equalRange(url,source,bytes-1,1));
        REQUIRE(equalRange(url,source,1,42));
        REQUIRE(equalRange(url,source,43,4));
        REQUIRE(equalRange(url,source,45,MIN(65536,bytes-45)));
        REQUIRE(equalRange(url,source,0,MIN(bytes,256*1024)));
        for (NSUInteger offset=0;offset<bytes;offset+=65536)
            REQUIRE(equalRange(url,source,offset,MIN(bytes-offset,65536)));
        // An AVAudioFile opened just like GameAudio must play the same channels
        // and exact frame count, even with the content-addressed .data suffix.
        AVAudioFile *play=[[AVAudioFile alloc] initForReading:url commonFormat:AVAudioPCMFormatFloat32
                                                 interleaved:NO error:NULL];
        const uint8_t *wav=source.bytes;
        NSUInteger channels=wav[22];
        REQUIRE(play && play.processingFormat.channelCount==channels && play.length==(AVAudioFramePosition)((bytes-44)/(channels*2)));
        AVAudioPCMBuffer *pcm=[[AVAudioPCMBuffer alloc] initWithPCMFormat:play.processingFormat frameCapacity:4096];
        REQUIRE(pcm && [play readIntoBuffer:pcm error:NULL] && pcm.frameLength>0);
        const int16_t *samples=(const int16_t *)(wav+44);
        for (NSUInteger frame=0;frame<pcm.frameLength;frame++)
            for (NSUInteger channel=0;channel<channels;channel++)
                REQUIRE(pcm.floatChannelData[channel][frame]==samples[frame*channels+channel]/32768.0f);
        if (argc==5) {
            NSURL *damaged=[NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[4]]];
            REQUIRE(!EgretCheckPackedAudio(damaged,stored,digest));
            REQUIRE(!EgretReadPackedAudio(damaged,bytes,0,1));
        }
    }
    return 0;
}
