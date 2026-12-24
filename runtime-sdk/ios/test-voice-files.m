// SPDX-License-Identifier: Apache-2.0
#import "app/VoiceFiles.h"

#define REQUIRE(condition) do { if (!(condition)) { fprintf(stderr,"%s:%d: %s\n",__FILE__,__LINE__,#condition); exit(1); } } while (0)

static NSURL *folder;
static EgretVoiceFiles *files;
static uint32_t voice(double start,BOOL loop,double pan,double rate) {
    const uint32_t made=egret_audio_voice(files.mixer,0,0,start,loop,1,(float)pan,rate,true);
    REQUIRE(made);
    return made;
}
static uint32_t play(NSString *name,double start,BOOL loop,double pan,double rate) {
    const uint32_t made=voice(start,loop,pan,rate);
    if (![files attach:name voice:made])
        [files open:[folder URLByAppendingPathComponent:name] name:name request:(EgretVoiceRequest){made,0,0,loop} keeping:nil];
    return made;
}
/// The mix of some seconds, left then right, at four times its speed: a source node asks for blocks like these.
static NSData *hear(double seconds) {
    const uint32_t frames=(uint32_t)(seconds*48000);
    NSMutableData *heard=[NSMutableData dataWithLength:2*frames*sizeof(float)];
    float *left=heard.mutableBytes, *right=left+frames;
    AVAudioSourceNodeRenderBlock render=files.render;
    for (uint32_t at=0;at<frames;) {
        const uint32_t n=MIN(frames-at,960u);
        struct { AudioBufferList list; AudioBuffer second; } data={{2,{{1,n*sizeof(float),left+at}}},{1,n*sizeof(float),right+at}};
        BOOL silent=NO;
        AudioTimeStamp time={0};
        REQUIRE(render(&silent,&time,n,&data.list)==noErr);
        at+=n;
        usleep(5000);
    }
    return heard;
}
/// The strongest tone of a tenth of a second, or 0 for silence. `side` is 0 for left and 1 for right.
static int tone(NSData *heard,int side,double from) {
    const uint32_t frames=(uint32_t)(heard.length/sizeof(float)/2), n=4800;
    const float *samples=(const float *)heard.bytes+side*frames+(uint32_t)(from*48000);
    double loud=0, best=0;
    int found=0;
    for (uint32_t i=0;i<n;i++) loud+=samples[i]*samples[i];
    if (loud/n<1e-6) return 0;
    for (int hz=100;hz<=3000;hz+=10) {
        double re=0, im=0;
        for (uint32_t i=0;i<n;i++) {
            const double window=.5-.5*cos(2*M_PI*i/n), turn=2*M_PI*hz*i/48000;
            re+=samples[i]*window*cos(turn);
            im+=samples[i]*window*sin(turn);
        }
        if (hypot(re,im)>best) { best=hypot(re,im); found=hz; }
    }
    return found;
}
static BOOL near(double a,double b) { return fabs(a-b)<.05; }
static uint32_t kept(void) {
    EgretAudioStats stats;
    egret_audio_stats(files.mixer,&stats);
    return stats.cache_bytes;
}
/// Waits until the reader has given every voice its sound, or has ended it.
static void settle(uint32_t made) {
    for (int i=0;i<400;i++) {
        if (!egret_audio_alive(files.mixer,made) || egret_audio_stream_room(files.mixer,made)>=0) break;
        usleep(5000);
    }
    usleep(100000);
}

int main(int argc,char **argv) {
    @autoreleasepool {
        REQUIRE(argc==2);
        folder=[NSURL fileURLWithPath:@(argv[1]) isDirectory:YES];
        files=[EgretVoiceFiles new];

        // A long file begins at its place, and little of it is kept.
        for (NSString *name in @[@"long.m4a",@"long.wav"]) {
            const uint32_t music=play(name,12.5,NO,0,1);
            settle(music);
            egret_audio_begin(files.mixer);
            NSData *heard=hear(1);
            REQUIRE(tone(heard,0,.2)==540 && tone(heard,1,.2)==540 && tone(heard,0,.7)==560);
            REQUIRE(near(egret_audio_position(files.mixer,music),13.5) && kept()==0);
            // It changes its speed as it plays, and goes on from there when it is made again.
            REQUIRE(egret_audio_speed(files.mixer,music,2));
            heard=hear(1);
            REQUIRE(tone(heard,0,.1)==1120 && tone(heard,0,.4)==1160);
            REQUIRE(near(egret_audio_position(files.mixer,music),15.5) && [files stop:music]);
            REQUIRE(tone(hear(.2),0,0)==0);
        }

        // A loop goes round without a gap, at four times its speed too.
        const uint32_t loop=play(@"long.m4a",39.5,YES,0,1);
        settle(loop);
        egret_audio_begin(files.mixer);
        NSData *round=hear(1);
        REQUIRE(tone(round,0,.2)==1080 && tone(round,0,.7)==300 && near(egret_audio_position(files.mixer,loop),.5));
        const float *samples=round.bytes;
        for (uint32_t at=0;at+480<=48000;at+=480) {
            float loud=0;
            for (uint32_t i=0;i<480;i++) loud=fmaxf(loud,fabsf(samples[at+i]));
            REQUIRE(loud>.2);
        }
        REQUIRE(egret_audio_speed(files.mixer,loop,4));
        hear(3);
        REQUIRE(near(egret_audio_position(files.mixer,loop),12.5) && [files stop:loop]);

        // Two that begin together are the same to the frame, and a file of some seconds is kept.
        const uint32_t left=play(@"long.m4a",3,NO,-1,1), right=play(@"long.m4a",3,NO,1,1);
        egret_audio_begin(files.mixer);
        settle(left);
        settle(right);
        NSData *both=hear(1);
        const float *sides=both.bytes;
        REQUIRE(tone(both,0,.5)==360 && !memcmp(sides,sides+48000,48000*sizeof(float)));
        REQUIRE([files stop:left] && [files stop:right]);
        const uint32_t effect=play(@"short.wav",0,NO,0,1.5);
        egret_audio_begin(files.mixer);
        settle(effect);
        REQUIRE(tone(hear(.5),0,.2)==450 && kept()==6*48000*2);
        const uint32_t again=voice(5.5,NO,0,1);
        REQUIRE([files attach:@"short.wav" voice:again] && [files stop:effect]);
        egret_audio_begin(files.mixer);
        NSData *end=hear(1);
        REQUIRE(tone(end,0,.2)==400 && tone(end,0,.7)==0 && !egret_audio_alive(files.mixer,again));

        // A piece of MP3 music from its tenth second, and files that cannot be played.
        const uint32_t mp3=play(@"music.mp3",10,NO,0,1);
        settle(mp3);
        egret_audio_begin(files.mixer);
        REQUIRE(tone(hear(1),0,.3)>0 && near(egret_audio_position(files.mixer,mp3),11) && [files stop:mp3]);
        for (NSString *name in @[@"damaged.m4a",@"none.wav"]) {
            const uint32_t broken=play(name,0,NO,0,1);
            settle(broken);
            REQUIRE(!egret_audio_alive(files.mixer,broken));
        }
        const uint32_t late=play(@"long.m4a",41,NO,0,1);
        settle(late);
        REQUIRE(!egret_audio_alive(files.mixer,late));

        // A sound of a script, by its name.
        NSData *made=[NSData dataWithContentsOfURL:[folder URLByAppendingPathComponent:@"short.wav"]];
        REQUIRE([files store:@"pcm:1" bytes:made] && ![files store:@"pcm:1" bytes:made]);
        const uint32_t own=voice(2,NO,0,.5);
        REQUIRE([files attach:@"pcm:1" voice:own] && [files forget:@"pcm:1"] && ![files forget:@"pcm:1"]);
        egret_audio_begin(files.mixer);
        NSString *name=[@"" stringByPaddingToLength:200 withString:@"音乐/" startingAtIndex:0];
        REQUIRE([files store:name bytes:made] && [files forget:name]);
        REQUIRE(tone(hear(.5),0,.2)==170);
        [files close];
        REQUIRE(files.voices==0 && tone(hear(.2),0,0)==0);
        AVAudioSourceNodeRenderBlock render=files.render;
        files=nil;
        float silence[2][64];
        memset(silence,1,sizeof(silence));
        struct { AudioBufferList list; AudioBuffer second; } data={{2,{{1,sizeof(silence[0]),silence[0]}}},{1,sizeof(silence[1]),silence[1]}};
        BOOL silent=NO;
        AudioTimeStamp time={0};
        REQUIRE(render(&silent,&time,64,&data.list)==noErr && silence[0][5]==0 && silence[1][63]==0);
        puts("Voices of the iOS player: places, loops, speeds, a common start, files that cannot be played. PASS");
    }
    return 0;
}
