// SPDX-License-Identifier: Apache-2.0
#import <AVFoundation/AVFoundation.h>
#import <CommonCrypto/CommonDigest.h>
#include <math.h>
#include <string.h>

// Apply the same threshold before and after a shared bank has been cached.
static inline BOOL EgretStreamAudio(AVAudioFramePosition frames, AVAudioChannelCount channels,
                                    double rate, double first, double count) {
    const BOOL full=first==0 && (count==0 || count==frames);
    return frames*channels*sizeof(float)>16*1024*1024 || (full && frames>=rate*10);
}

// Run on the serial asset worker, once per request before opening the decoder.
// A partial or damaged stream must not publish a plausible prefix of a WAV.
static inline BOOL EgretCheckPackedAudio(NSURL *url, NSUInteger storedBytes, NSString *storedSha256) {
    if (!url.isFileURL || storedBytes<52 || storedBytes>16*1024*1024 ||
        ![storedSha256 isKindOfClass:NSString.class] || storedSha256.length!=64) return NO;
    NSInputStream *stream=[NSInputStream inputStreamWithURL:url];
    if (!stream) return NO;
    CC_SHA256_CTX state;
    CC_SHA256_Init(&state);
    uint8_t block[16384], digest[CC_SHA256_DIGEST_LENGTH];
    NSUInteger count=0;
    [stream open];
    while (count<storedBytes) {
        NSInteger n=[stream read:block maxLength:MIN(sizeof(block),storedBytes-count)];
        if (n<=0) break;
        CC_SHA256_Update(&state,block,(CC_LONG)n);
        count+=(NSUInteger)n;
    }
    BOOL exact=count==storedBytes && [stream read:block maxLength:1]==0;
    [stream close];
    if (!exact) return NO;
    CC_SHA256_Final(digest,&state);
    static const char digits[]="0123456789abcdef";
    for (NSUInteger i=0;i<sizeof(digest);i++) {
        if ([storedSha256 characterAtIndex:2*i]!=digits[digest[i]>>4] ||
            [storedSha256 characterAtIndex:2*i+1]!=digits[digest[i]&15]) return NO;
    }
    return YES;
}

// All Apple player targets are little-endian. Read a bounded byte interval,
// including odd offsets within an interleaved frame and the original RIFF header.
static inline NSMutableData *EgretReadPackedAudio(NSURL *url, NSUInteger logicalBytes,
                                                 NSUInteger offset, NSUInteger length) {
    if (!url.isFileURL || logicalBytes<46 || logicalBytes>16*1024*1024 || offset>logicalBytes ||
        length>logicalBytes-offset || length>256*1024) return nil;
    NSError *error=nil;
    AVAudioFile *file=[[AVAudioFile alloc] initForReading:url commonFormat:AVAudioPCMFormatInt16
                                              interleaved:YES error:&error];
    AVAudioFormat *format=file.processingFormat;
    const AudioStreamBasicDescription *source=file.fileFormat.streamDescription;
    if (!file || !source || source->mFormatID!=kAudioFormatAppleLossless ||
        source->mFormatFlags!=kAppleLosslessFormatFlag_16BitSourceData ||
        source->mFramesPerPacket!=4096 || format.commonFormat!=AVAudioPCMFormatInt16 || !format.isInterleaved ||
        (format.channelCount!=1 && format.channelCount!=2) || format.channelCount!=source->mChannelsPerFrame ||
        !isfinite(format.sampleRate) || format.sampleRate<8000 || format.sampleRate>192000 ||
        format.sampleRate!=floor(format.sampleRate) || format.sampleRate!=source->mSampleRate) return nil;
    const uint16_t channels=(uint16_t)format.channelCount, stride=2*channels;
    const uint32_t rate=(uint32_t)format.sampleRate, byteRate=rate*stride;
    const uint32_t samples=(uint32_t)logicalBytes-44, riffSize=(uint32_t)logicalBytes-8;
    if (samples%stride || file.length!=samples/stride) return nil;
    NSMutableData *result=[NSMutableData dataWithLength:length];
    if (!result || !length) return result;
    uint8_t *out=result.mutableBytes;
    if (offset<44) {
        uint8_t header[44]="RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01";
        memcpy(header+4,&riffSize,4);
        memcpy(header+22,&channels,2);
        memcpy(header+24,&rate,4);
        memcpy(header+28,&byteRate,4);
        memcpy(header+32,&stride,2);
        header[34]=16;
        memcpy(header+36,"data",4);
        memcpy(header+40,&samples,4);
        NSUInteger n=MIN(44-offset,length);
        memcpy(out,header+offset,n);
        if (n==length) return result;
        out+=n;offset+=n;length-=n;
    }
    // Seek to a packet boundary. Discard at most one packet's prefix, then
    // reuse a single buffer of at most 16 KiB until the requested bytes arrive.
    const NSUInteger packet=4096;
    NSUInteger start=(offset-44)/stride/packet*packet;
    NSUInteger skip=(offset-44)-start*stride;
    if (start) file.framePosition=(AVAudioFramePosition)start;
    if (file.framePosition!=(AVAudioFramePosition)start) return nil;
    AVAudioPCMBuffer *buffer=[[AVAudioPCMBuffer alloc] initWithPCMFormat:format frameCapacity:packet];
    if (!buffer) return nil;
    while (length) {
        AVAudioFrameCount frames=(AVAudioFrameCount)MIN(packet,(skip+length+stride-1)/stride);
        if (![file readIntoBuffer:buffer frameCount:frames error:&error] || buffer.frameLength!=frames) return nil;
        const AudioBufferList *audio=buffer.audioBufferList;
        if (!audio || audio->mNumberBuffers!=1 || !audio->mBuffers[0].mData ||
            audio->mBuffers[0].mDataByteSize<frames*stride) return nil;
        NSUInteger n=MIN(length,frames*stride-skip);
        memcpy(out,(const uint8_t *)audio->mBuffers[0].mData+skip,n);
        out+=n;length-=n;skip=0;
    }
    return result;
}
