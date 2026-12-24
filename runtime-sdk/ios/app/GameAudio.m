// SPDX-License-Identifier: Apache-2.0
#import "GameAudio.h"
#import "AssetReads.h"
#if EGRET_ASSET_PACKS
#import "AssetPacks.h"
#endif
#import "PackedAudio.h"
#import "VoiceFiles.h"
#import <AVFoundation/AVFoundation.h>
#import <math.h>
#import <stdatomic.h>
#import <stdint.h>

@interface EgretVoice : NSObject
@property(nonatomic,strong) AVAudioPlayerNode *node;
#if EGRET_ASSET_PACKS
@property(nonatomic,strong) EgretAssetLease *lease;
@property(nonatomic,copy) dispatch_block_t ready;
#endif
@property(nonatomic,strong) AVAudioPCMBuffer *buffer;
@property(nonatomic,strong) AVAudioFile *file;
@property(nonatomic) AVAudioFramePosition startFrame;
@property(nonatomic) AVAudioFrameCount frameCount;
@property(nonatomic) uint64_t generation;
@property(nonatomic) BOOL loop;
@property(nonatomic) BOOL needsReschedule;
@property(nonatomic) NSUInteger queuedSegments;
@property(nonatomic) float gain;
@end
@implementation EgretVoice
@end

// The voices of the shared mixer have numbers of their own, apart from those of a player node.
enum { EgretMixed = 1<<30 };
static uint32_t mixed(int voice) { return voice>EgretMixed ? (uint32_t)(voice-EgretMixed) : 0; }

// This optional output-only observer retains scalar levels. It never opens an input node.
@interface EgretOutputMeter : NSObject {
@public
    atomic_uint_fast64_t frames, audible;
    atomic_uint peak, latest;
}
@end
@implementation EgretOutputMeter
@end

@implementation GameAudio {
    AssetReads *_assets;
    AVAudioEngine *_engine;
    NSMutableDictionary<NSNumber *,EgretVoice *> *_voices;
    NSCache<NSString *,AVAudioPCMBuffer *> *_buffers;
    EgretOutputMeter *_meter;
    NSTimer *_reportTimer;
    NSMutableDictionary<NSString *,NSNumber *> *_plays;
    NSMutableArray<NSDictionary *> *_recent;
    NSUInteger _refused;
    EgretVoiceFiles *_files;
    AVAudioSourceNode *_mix;
    unsigned _next;
    float _master;
    BOOL _suspended, _interrupted, _closed;
}
- (instancetype)initWithAssets:(AssetReads *)assets meter:(BOOL)meter {
    if ((self=[super init])) {
        _assets=assets;
        _master=1;
        _voices=[NSMutableDictionary new];
        _buffers=[NSCache new];
        _buffers.totalCostLimit=32*1024*1024;
        _buffers.countLimit=32;
        if (meter) { _meter=[EgretOutputMeter new]; _plays=[NSMutableDictionary new]; _recent=[NSMutableArray new]; }
        [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(interruption:)
            name:AVAudioSessionInterruptionNotification object:AVAudioSession.sharedInstance];
    }
    return self;
}
- (void)report {
    if (!_meter) return;
    NSDictionary *value=@{@"running":@(_engine.isRunning),@"suspended":@(_suspended),@"master":@(_master),
        @"activeVoices":@(_voices.count+_files.voices),@"plays":[_plays copy],@"recent":[_recent copy],@"refused":@(_refused),
        @"frames":@(atomic_load(&_meter->frames)),
        @"audibleFrames":@(atomic_load(&_meter->audible)),@"peakQ16":@(atomic_load(&_meter->peak)),
        @"lastPeakQ16":@(atomic_load(&_meter->latest))};
    NSURL *directory=[NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject;
    NSData *json=[NSJSONSerialization dataWithJSONObject:value options:0 error:nil];
    [json writeToURL:[directory URLByAppendingPathComponent:@"egret-audio-meter.json"] options:NSDataWritingAtomic error:nil];
}
- (void)installMeter {
    EgretOutputMeter *m=_meter;
    if (!m) return;
    [_engine.mainMixerNode installTapOnBus:0 bufferSize:1024 format:nil
        block:^(AVAudioPCMBuffer *buffer, AVAudioTime *when) {
            (void)when;
            float *const *channels=buffer.floatChannelData;
            if (!channels) return;
            unsigned loud=0, maximum=0;
            for (AVAudioFrameCount i=0;i<buffer.frameLength;i++) {
                float amplitude=0;
                for (AVAudioChannelCount c=0;c<buffer.format.channelCount;c++) amplitude=fmaxf(amplitude,fabsf(channels[c][i*buffer.stride]));
                unsigned q=(unsigned)(fminf(amplitude,1)*65535);
                if (q>32) loud++;
                if (q>maximum) maximum=q;
            }
            atomic_fetch_add(&m->frames,buffer.frameLength);
            atomic_fetch_add(&m->audible,loud);
            atomic_store(&m->latest,maximum);
            unsigned prior=atomic_load(&m->peak);
            while (maximum>prior && !atomic_compare_exchange_weak(&m->peak,&prior,maximum)) {}
        }];
    __weak GameAudio *owner=self;
    _reportTimer=[NSTimer scheduledTimerWithTimeInterval:0.5 repeats:YES block:^(NSTimer *timer){(void)timer; [owner report];}];
}
- (BOOL)startEngine {
    if (_closed || _suspended || _interrupted) return NO;
    if (_engine.isRunning && (_mix || !_files)) return YES;
    AVAudioSession *session=AVAudioSession.sharedInstance;
    NSError *error=nil;
    if (![session setCategory:AVAudioSessionCategoryAmbient error:&error] || ![session setActive:YES error:&error]) return NO;
    if (!_engine) {
        _engine=[AVAudioEngine new];
        [_engine mainMixerNode];
        [self installMeter];
        [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(configurationChanged:)
            name:AVAudioEngineConfigurationChangeNotification object:_engine];
    }
    if (_files && !_mix) {
        // The mixer goes on from its place whenever the engine runs, so an interruption or a new route loses nothing.
        AVAudioFormat *format=[[AVAudioFormat alloc] initStandardFormatWithSampleRate:48000 channels:2];
        _mix=[[AVAudioSourceNode alloc] initWithFormat:format renderBlock:_files.render];
        [_engine attachNode:_mix];
        [_engine connect:_mix to:_engine.mainMixerNode format:format];
    }
    return [_engine startAndReturnError:&error];
}
- (AVAudioPCMBuffer *)buffer:(NSString *)path first:(double)first count:(double)count
                      stream:(AVAudioFile **)stream resolved:(NSURL *)resolved {
    AVAudioPCMBuffer *cached=[_buffers objectForKey:path];
    if (cached && !EgretStreamAudio(cached.frameLength,cached.format.channelCount,
                                    cached.format.sampleRate,first,count)) return cached;
    NSUInteger size=0;
    NSURL *url=resolved ?: [_assets URLForAsset:path bytes:&size];
    if (!url || (!resolved && (!size || size>16*1024*1024))) return nil;
    NSError *error=nil;
    AVAudioFile *file=[[AVAudioFile alloc] initForReading:url commonFormat:AVAudioPCMFormatFloat32 interleaved:NO error:&error];
    AVAudioFormat *format=file.processingFormat;
    if (!file || !format.channelCount || format.channelCount>2 || file.length<=0 ||
        file.length>(AVAudioFramePosition)3600*192000) return nil;
    // Avoid decoding entire long soundtracks on the main thread. Short slices
    // of a shared cue bank still benefit from a single cached PCM allocation.
    if (EgretStreamAudio(file.length,format.channelCount,format.sampleRate,first,count)) {
        *stream=file;
        return nil;
    }
    AVAudioPCMBuffer *pcm=[[AVAudioPCMBuffer alloc] initWithPCMFormat:format frameCapacity:(AVAudioFrameCount)file.length];
    if (!pcm || ![file readIntoBuffer:pcm error:&error] || !pcm.frameLength) return nil;
    [_buffers setObject:pcm forKey:path cost:pcm.frameLength*format.channelCount*sizeof(float)];
    return pcm;
}
// Queue the next loop before playing the first. Completion only replenishes
// the queue. Never let a retired generation schedule into a restarted voice.
- (void)fillStream:(EgretVoice *)voice key:(NSNumber *)key {
    __weak GameAudio *owner=self;
    __weak EgretVoice *expected=voice;
    const uint64_t generation=voice.generation;
    voice.needsReschedule=NO;
    while (voice.queuedSegments<(voice.loop ? 2u : 1u)) {
        voice.queuedSegments++;
        [voice.node scheduleSegment:voice.file startingFrame:voice.startFrame frameCount:voice.frameCount atTime:nil
            completionCallbackType:AVAudioPlayerNodeCompletionDataPlayedBack completionHandler:^(AVAudioPlayerNodeCompletionCallbackType type) {
                (void)type;
                dispatch_async(dispatch_get_main_queue(),^{
                    GameAudio *host=owner; EgretVoice *v=expected;
                    if (!host || !v || v.generation!=generation || host->_voices[key]!=v) return;
                    v.queuedSegments--;
                    if (!v.loop) { [host stop:key.intValue]; return; }
                    if (!host->_closed && !host->_suspended && !host->_interrupted && host->_engine.isRunning)
                        [host fillStream:v key:key];
                    else v.needsReschedule=YES;
                });
            }];
    }
}
- (void)schedule:(EgretVoice *)voice key:(NSNumber *)key {
    __weak GameAudio *owner=self;
    __weak EgretVoice *expected=voice;
    uint64_t generation=++voice.generation;
    voice.needsReschedule=NO;
    if (voice.buffer) {
        [voice.node scheduleBuffer:voice.buffer atTime:nil options:voice.loop ? AVAudioPlayerNodeBufferLoops : 0
            completionCallbackType:AVAudioPlayerNodeCompletionDataPlayedBack completionHandler:^(AVAudioPlayerNodeCompletionCallbackType type) {
                (void)type;
                dispatch_async(dispatch_get_main_queue(),^{
                    GameAudio *host=owner; EgretVoice *v=expected;
                    if (host && v && v.generation==generation && !v.loop && host->_voices[key]==v) [host stop:key.intValue];
                });
            }];
    } else if (voice.file) {
        voice.queuedSegments=0;
        [self fillStream:voice key:key];
    }
    [voice.node play];
}
- (int)play:(NSString *)path first:(double)first count:(double)count loop:(BOOL)loop gain:(double)gain pan:(double)pan {
    if (_closed || _suspended || _interrupted || _voices.count>=24 || _next>=INT32_MAX || ![path isKindOfClass:NSString.class] ||
        !isfinite(first) || !isfinite(count) || first<0 || count<0 || first!=floor(first) || count!=floor(count) ||
        !isfinite(gain) || gain<0 || gain>1 || !isfinite(pan) || pan< -1 || pan>1) return 0;
#if EGRET_ASSET_PACKS
    AVAudioPCMBuffer *cached=[_buffers objectForKey:path];
    if ([_assets isRemoteAsset:path] && (!cached || EgretStreamAudio(cached.frameLength,cached.format.channelCount,
                                                                     cached.format.sampleRate,first,count))) {
        // Reserve the normal handle without starting the audio engine. Gain,
        // stop and scene suspension still apply while a cue is downloading.
        NSNumber *key=@(++_next);
        EgretVoice *pending=[EgretVoice new];
        pending.gain=gain;
        _voices[key]=pending;
        __weak GameAudio *owner=self;
        pending.lease=[_assets acquireAudio:path completion:^(NSURL *url) {
            GameAudio *host=owner;
            if (!host || host->_closed) return;
            EgretVoice *voice=host->_voices[key];
            if (!voice) return;
            if (!url) { host->_refused++;[host stop:key.intValue];return; }
            dispatch_block_t play=^{
                GameAudio *current=owner;
                if (!current || current->_closed || !current->_voices[key]) return;
                if (![current startVoice:path first:first count:count loop:loop gain:current->_voices[key].gain
                                     pan:pan key:key resolved:url]) [current stop:key.intValue];
            };
            if (host->_suspended || host->_interrupted) voice.ready=play;
            else play();
        }];
        if (!pending.lease) { [_voices removeObjectForKey:key];return 0; }
        return key.intValue;
    }
#endif
    return [self startVoice:path first:first count:count loop:loop gain:gain pan:pan key:nil resolved:nil];
}
- (int)startVoice:(NSString *)path first:(double)first count:(double)count loop:(BOOL)loop gain:(double)gain
              pan:(double)pan key:(NSNumber *)key resolved:(NSURL *)url {
    AVAudioFile *stream=nil;
    AVAudioPCMBuffer *pcm=[self buffer:path first:first count:count stream:&stream resolved:url];
    AVAudioFormat *format=nil;
    AVAudioFramePosition startFrame=0;
    AVAudioFrameCount length=0;
    if (pcm) {
        if (first>=pcm.frameLength || count>pcm.frameLength-first) { _refused++; [self report]; return 0; }
        length=count ? (AVAudioFrameCount)count : pcm.frameLength-(AVAudioFrameCount)first;
        if (first || length!=pcm.frameLength) {
            AVAudioPCMBuffer *slice=[[AVAudioPCMBuffer alloc] initWithPCMFormat:pcm.format frameCapacity:length];
            if (!slice) return 0;
            slice.frameLength=length;
            for (AVAudioChannelCount c=0;c<pcm.format.channelCount;c++)
                memcpy(slice.floatChannelData[c],pcm.floatChannelData[c]+(AVAudioFrameCount)first,length*sizeof(float));
            pcm=slice;
        }
        format=pcm.format;
    } else {
        if (!stream || first>=(double)stream.length || count>(double)stream.length-first) { _refused++; [self report]; return 0; }
        startFrame=(AVAudioFramePosition)first;
        length=count ? (AVAudioFrameCount)count : (AVAudioFrameCount)(stream.length-startFrame);
        format=stream.processingFormat;
    }
    if (![self startEngine]) { _refused++; [self report]; return 0; }
    EgretVoice *v=[EgretVoice new];v.node=[AVAudioPlayerNode new];v.buffer=pcm;v.file=stream;
    v.startFrame=startFrame;v.frameCount=length;v.loop=loop;
    [_engine attachNode:v.node];
    [_engine connect:v.node to:_engine.mainMixerNode format:format];
    v.gain=gain;v.node.volume=v.gain*_master;
    v.node.pan=pan;
    if (!key) key=@(++_next);
#if EGRET_ASSET_PACKS
    if (stream) v.lease=_voices[key].lease;
    else if (key) [_voices[key].lease cancel];
#endif
    _voices[key]=v;
    [self schedule:v key:key];
    if (_meter) {
        if (_plays[path] || _plays.count<48) _plays[path]=@([_plays[path] unsignedIntegerValue]+1);
        if (_recent.count==24) [_recent removeObjectAtIndex:0];
        [_recent addObject:@{@"path":path,@"first":@((unsigned)first),@"count":@(length),@"loop":@(loop),@"streamed":@(stream!=nil)}];
    }
    return key.intValue;
}
- (EgretVoiceFiles *)files {
    if (!_files && !_closed) _files=[EgretVoiceFiles new];
    return _files;
}
- (int)voice:(NSString *)path first:(double)first count:(double)count start:(double)start loop:(BOOL)loop
        gain:(double)gain pan:(double)pan rate:(double)rate {
    if (_closed || _suspended || _interrupted || ![path isKindOfClass:NSString.class] || !(first>=0 && first<=UINT32_MAX) ||
        !(count>=0 && count<=UINT32_MAX) || first!=floor(first) || count!=floor(count)) return 0;
    EgretAudioMixer *mixer=self.files.mixer;
    uint32_t voice=egret_audio_voice(mixer,(uint32_t)first,(uint32_t)count,start,loop,(float)gain,(float)pan,rate,true);
    if (!voice) return 0;
    const int key=EgretMixed+(int)voice;
    BOOL made=[path containsString:@":"], playing=[_files attach:path voice:voice];
    if (!playing && !made) {
        EgretVoiceRequest request={voice,(uint32_t)first,(uint32_t)count,loop};
#if EGRET_ASSET_PACKS
        if ([_assets isRemoteAsset:path]) {
            __weak EgretVoiceFiles *files=_files;
            __block EgretAssetLease *lease=nil;
            lease=[_assets acquireAudio:path completion:^(NSURL *url) {
                if (url) [files open:url name:path request:request keeping:lease];
                else [files stop:request.voice];
            }];
            playing=lease!=nil;
        } else
#endif
        {
            NSUInteger size=0;
            NSURL *url=[_assets URLForAsset:path bytes:&size];
            if (url && size && size<=16*1024*1024) {
                [_files open:url name:path request:request keeping:nil];
                playing=YES;
            }
        }
    }
    if (!playing || ![self startEngine]) {
        [_files stop:voice];
        _refused++;
        [self report];
        return 0;
    }
    if (_meter) {
        if (_plays[path] || _plays.count<48) _plays[path]=@([_plays[path] unsignedIntegerValue]+1);
        if (_recent.count==24) [_recent removeObjectAtIndex:0];
        [_recent addObject:@{@"path":path,@"first":@(first),@"count":@(count),@"loop":@(loop),@"start":@(start),@"rate":@(rate)}];
    }
    return key;
}
- (BOOL)beginVoices { return _files && egret_audio_begin(_files.mixer); }
- (BOOL)gain:(double)value voice:(int)voice seconds:(double)seconds {
    if (_closed || (voice && !mixed(voice))) return NO;
    if (!voice && ![self setMaster:value]) return NO;
    return egret_audio_fade(self.files.mixer,mixed(voice),(float)value,(float)seconds);
}
- (BOOL)rate:(double)value voice:(int)voice { return mixed(voice) && _files && egret_audio_speed(_files.mixer,mixed(voice),value); }
- (BOOL)pan:(double)value voice:(int)voice { return mixed(voice) && _files && egret_audio_pan(_files.mixer,mixed(voice),(float)value); }
- (double)position:(int)voice { return mixed(voice) && _files ? egret_audio_position(_files.mixer,mixed(voice)) : -1; }
- (BOOL)store:(NSString *)name bytes:(NSData *)wav {
    return !_closed && wav.length && [name isKindOfClass:NSString.class] && [name containsString:@":"] && [self.files store:name bytes:wav];
}
- (BOOL)forget:(NSString *)name { return [name isKindOfClass:NSString.class] && [_files forget:name]; }
- (BOOL)alive:(int)voice {
    if (mixed(voice)) return _files && egret_audio_alive(_files.mixer,mixed(voice));
    return _voices[@(voice)]!=nil;
}
- (BOOL)gain:(double)value voice:(int)voice {
    if (mixed(voice)) return _files && egret_audio_gain(_files.mixer,mixed(voice),(float)value);
    EgretVoice *v=_voices[@(voice)];
    if (!v || !isfinite(value) || value<0 || value>1) return NO;
    v.gain=value; v.node.volume=v.gain*_master;
    return YES;
}
- (BOOL)stop:(int)voice {
    if (mixed(voice)) return [_files stop:mixed(voice)];
    NSNumber *key=@(voice);EgretVoice *v=_voices[key];
    if (!v) return NO;
    v.generation++;
    [_voices removeObjectForKey:key];
    if (v.node) {
        [v.node stop];
        [_engine detachNode:v.node];
    }
#if EGRET_ASSET_PACKS
    [v.lease cancel];
#endif
    return YES;
}
- (void)reschedulePendingLoops {
    for (NSNumber *key in _voices.allKeys) {
        EgretVoice *v=_voices[key];
#if EGRET_ASSET_PACKS
        if (v.ready) { dispatch_block_t play=v.ready;v.ready=nil;play();continue; }
#endif
        if (v && v.loop && v.needsReschedule) {
            if (v.queuedSegments && v.node.isPlaying) [self fillStream:v key:key];
            else { [v.node stop]; [self schedule:v key:key]; }
        }
    }
}
- (BOOL)setMaster:(double)value {
    if (_closed || !isfinite(value) || value<0 || value>1) return NO;
    _master=value;
    for (EgretVoice *v in _voices.allValues) v.node.volume=v.gain*_master;
    if (_files) egret_audio_master(_files.mixer,_master);
    return YES;
}
- (void)configurationChanged:(NSNotification *)note {
    dispatch_async(dispatch_get_main_queue(),^{
        if (self->_closed || self->_suspended || self->_interrupted || self->_engine.isRunning) return;
        if ([self startEngine]) {
            for (NSNumber *key in self->_voices.allKeys) {
                EgretVoice *v=self->_voices[key];
#if EGRET_ASSET_PACKS
                if (!v.node) continue;
#endif
                if (v.loop) { [v.node stop]; [self schedule:v key:key]; }
                else [self stop:key.intValue];
            }
        }
    });
}
- (void)interruption:(NSNotification *)note {
    NSDictionary *info=note.userInfo;
    dispatch_async(dispatch_get_main_queue(),^{
        if (self->_closed) return;
        BOOL began=[info[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue]==AVAudioSessionInterruptionTypeBegan;
        self->_interrupted=began;
        if (began) [self->_engine pause];
        else if (([info[AVAudioSessionInterruptionOptionKey] unsignedIntegerValue]&AVAudioSessionInterruptionOptionShouldResume) &&
                 (self->_voices.count || self->_files.voices)) {
            if ([self startEngine]) [self reschedulePendingLoops];
        }
    });
}
- (void)suspend {
    if (_closed || _suspended) return;
    _suspended=YES;
    [_engine pause];
    if (_engine) [AVAudioSession.sharedInstance setActive:NO withOptions:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation error:nil];
    [self report];
}
- (void)resume {
    if (!_suspended || _closed) return;
    _suspended=NO;
    // The end of an interruption is not always told. A game that is in front again takes its sound back.
    _interrupted=NO;
    if ((_voices.count || _files.voices) && [self startEngine]) [self reschedulePendingLoops];
}
- (void)close {
    if (_closed) return;
    _closed=YES;
    [_reportTimer invalidate];
    if (_engine && _meter) [_engine.mainMixerNode removeTapOnBus:0];
    for (NSNumber *key in _voices.allKeys) [self stop:key.intValue];
    [_engine stop];
    [_files close];
    if (_engine) [AVAudioSession.sharedInstance setActive:NO withOptions:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation error:nil];
    [NSNotificationCenter.defaultCenter removeObserver:self];
    [_buffers removeAllObjects];
    [self report];
}
@end
