// SPDX-License-Identifier: Apache-2.0
#import "VoiceFiles.h"
#import <math.h>

enum { WholeBytes = 4*1024*1024, BlockFrames = 8192 };

/// A long file, and the voice that it is decoded for.
@interface EgretVoiceStream : NSObject
@property(nonatomic) EgretVoiceRequest request;
@property(nonatomic,strong) AVAudioFile *file;
@property(nonatomic,strong) AVAudioPCMBuffer *block;
/// The next frame of the range, whose first one is `request.first` and which has `count` frames.
@property(nonatomic) uint32_t next, count;
@property(nonatomic,strong) id lease;
@end
@implementation EgretVoiceStream
@end

@implementation EgretVoiceFiles {
    uintptr_t _output;
    dispatch_queue_t _reader;
    // Only the reader queue uses these.
    NSMutableArray<EgretVoiceStream *> *_streams;
    BOOL _waiting;
}
- (instancetype)init {
    if ((self=[super init])) {
        _mixer=egret_audio_create();
        _output=egret_audio_output_open(_mixer);
        _streams=[NSMutableArray new];
        _reader=dispatch_queue_create("org.egret.runtime.voices",
            dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL,QOS_CLASS_USER_INITIATED,0));
    }
    return self;
}
- (void)dealloc {
    // A callback that is still under way finds no output under this number.
    egret_audio_output_retire(_output);
    egret_audio_destroy(_mixer);
}
- (AVAudioSourceNodeRenderBlock)render {
    const uintptr_t output=_output;
    return ^OSStatus(BOOL *silence,const AudioTimeStamp *time,AVAudioFrameCount frames,AudioBufferList *data) {
        (void)silence;(void)time;
        float *left=data->mBuffers[0].mData, *right=data->mBuffers[1].mData;
        int16_t pcm[2048];
        for (AVAudioFrameCount done=0;done<frames;) {
            const AVAudioFrameCount n=MIN(frames-done,(AVAudioFrameCount)1024);
            egret_audio_output_render(output,pcm,n*2);
            for (AVAudioFrameCount i=0;i<n;i++) {
                left[done+i]=pcm[2*i]/32768.f;
                right[done+i]=pcm[2*i+1]/32768.f;
            }
            done+=n;
        }
        return noErr;
    };
}
- (NSUInteger)voices {
    EgretAudioStats stats;
    egret_audio_stats(_mixer,&stats);
    return stats.voices;
}
// The mixer takes names of at most 128 bytes, and only a path can be longer.
static NSData *mixerName(NSString *name) {
    NSData *bytes=[name dataUsingEncoding:NSUTF8StringEncoding];
    if (bytes.length<=128) return bytes;
    return [[NSString stringWithFormat:@"%lx/%@",(unsigned long)name.hash,[name substringFromIndex:name.length-24]]
        dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:YES];
}
- (BOOL)attach:(NSString *)name voice:(uint32_t)voice {
    NSData *key=mixerName(name);
    return egret_audio_cached(_mixer,voice,key.bytes,key.length)==1;
}
- (BOOL)stop:(uint32_t)voice { return egret_audio_stop(_mixer,voice); }
- (BOOL)store:(NSString *)name bytes:(NSData *)wav {
    NSData *key=mixerName(name);
    return egret_audio_store(_mixer,key.bytes,key.length,wav.bytes,wav.length);
}
- (BOOL)forget:(NSString *)name {
    NSData *key=mixerName(name);
    return egret_audio_forget(_mixer,key.bytes,key.length);
}
- (void)open:(NSURL *)url name:(NSString *)name request:(EgretVoiceRequest)request keeping:(id)lease {
    dispatch_async(_reader,^{
        if (!egret_audio_alive(self->_mixer,request.voice) || [self attach:name voice:request.voice]) return;
        if (![self read:url name:name request:request keeping:lease]) egret_audio_stop(self->_mixer,request.voice);
    });
}
- (void)close {
    egret_audio_active(_mixer,false);
    egret_audio_clear(_mixer);
}

- (BOOL)read:(NSURL *)url name:(NSString *)name request:(EgretVoiceRequest)request keeping:(id)lease {
    NSError *error=nil;
    AVAudioFile *file=[[AVAudioFile alloc] initForReading:url commonFormat:AVAudioPCMFormatInt16 interleaved:YES error:&error];
    AVAudioFormat *format=file.processingFormat;
    const AVAudioFramePosition frames=file.length;
    const uint32_t channels=format.channelCount;
    const double rate=format.sampleRate;
    if (!file || channels<1 || channels>2 || rate<8000 || rate>192000 || rate!=floor(rate) || frames<=0 ||
        frames>(AVAudioFramePosition)3600*192000) return NO;
    AVAudioPCMBuffer *block=[[AVAudioPCMBuffer alloc] initWithPCMFormat:format frameCapacity:BlockFrames];
    if (!block) return NO;
    if (frames*channels*sizeof(int16_t)<=WholeBytes) {
        NSMutableData *wav=waveHeader((uint32_t)frames,channels,(uint32_t)rate);
        for (AVAudioFramePosition left=frames;left>0;left-=block.frameLength) {
            if (!readBlock(file,block,(AVAudioFrameCount)MIN(left,BlockFrames))) return NO;
            [wav appendBytes:block.int16ChannelData[0] length:block.frameLength*channels*sizeof(int16_t)];
        }
        NSData *key=mixerName(name);
        return egret_audio_load(_mixer,request.voice,key.bytes,key.length,wav.bytes,wav.length);
    }
    // Two seconds are held, or half a second of a voice at four times its speed.
    const int64_t next=egret_audio_stream(_mixer,request.voice,(uint32_t)rate,channels,(uint32_t)frames,(uint32_t)rate*2);
    if (next<0) return NO;
    EgretVoiceStream *stream=[EgretVoiceStream new];
    stream.request=request;
    stream.file=file;
    stream.block=block;
    stream.next=(uint32_t)next;
    stream.count=request.count ?: (uint32_t)frames-request.first;
    stream.lease=lease;
    file.framePosition=request.first+next;
    [_streams addObject:stream];
    [self fill];
    return YES;
}
/// Gives every stream what it has room for, and looks again soon while there is one.
- (void)fill {
    for (EgretVoiceStream *stream in [_streams copy]) {
        const uint32_t voice=stream.request.voice;
        for (;;) {
            const int64_t room=egret_audio_stream_room(_mixer,voice);
            if (stream.next==stream.count && stream.request.loop) {
                stream.next=0;
                stream.file.framePosition=stream.request.first;
            }
            const uint32_t frames=MIN(stream.count-stream.next,(uint32_t)BlockFrames);
            // The mixer plays what it was given of a sound that is at its end.
            if (room<0 || !frames) { [_streams removeObject:stream]; break; }
            if (room<frames) break;
            if (!readBlock(stream.file,stream.block,frames) || !egret_audio_stream_feed(_mixer,voice,
                    stream.block.int16ChannelData[0],frames*stream.block.format.channelCount)) {
                egret_audio_stop(_mixer,voice);
                continue;
            }
            stream.next+=frames;
        }
    }
    if (!_streams.count || _waiting) return;
    _waiting=YES;
    __weak EgretVoiceFiles *owner=self;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,NSEC_PER_SEC/10),_reader,^{
        EgretVoiceFiles *files=owner;
        if (!files) return;
        files->_waiting=NO;
        [files fill];
    });
}
/// Reads exactly `frames`. A compressed file may hold less than it says, and the rest is silent.
static BOOL readBlock(AVAudioFile *file,AVAudioPCMBuffer *block,AVAudioFrameCount frames) {
    NSError *error=nil;
    block.frameLength=0;
    const BOOL read=[file readIntoBuffer:block frameCount:frames error:&error];
    const AVAudioFrameCount got=read ? block.frameLength : 0;
    if (!got && file.framePosition<file.length) return NO;
    const NSUInteger size=block.format.channelCount*sizeof(int16_t);
    block.frameLength=frames;
    memset((uint8_t *)block.int16ChannelData[0]+got*size,0,(frames-got)*size);
    return YES;
}
static NSMutableData *waveHeader(uint32_t frames,uint32_t channels,uint32_t rate) {
    const uint32_t stride=2*channels, samples=frames*stride, riff=samples+36, second=rate*stride;
    const uint16_t sides=(uint16_t)channels, block=(uint16_t)stride;
    uint8_t header[44]="RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01";
    memcpy(header+4,&riff,4);
    memcpy(header+22,&sides,2);
    memcpy(header+24,&rate,4);
    memcpy(header+28,&second,4);
    memcpy(header+32,&block,2);
    header[34]=16;
    memcpy(header+36,"data",4);
    memcpy(header+40,&samples,4);
    NSMutableData *wav=[NSMutableData dataWithCapacity:44+samples];
    [wav appendBytes:header length:sizeof(header)];
    return wav;
}
@end
