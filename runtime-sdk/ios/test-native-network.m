// SPDX-License-Identifier: Apache-2.0
#import "app/NativeNetwork.h"

static BOOL waitFor(BOOL (^check)(void)) {
    NSDate *deadline=[NSDate dateWithTimeIntervalSinceNow:3];
    while(!check() && deadline.timeIntervalSinceNow>0)
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:.01]];
    return check();
}
static void spin(void){[NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:.12]];}
static NSDictionary *job(uint32_t request,NSDictionary *call){
    NSData *body=[NSJSONSerialization dataWithJSONObject:call options:0 error:NULL];
    return @{@"id":@(request),@"json":[[NSString alloc] initWithData:body encoding:NSUTF8StringEncoding]};
}
static id decoded(NSArray *reply){
    return reply ? [NSJSONSerialization JSONObjectWithData:[reply[1] dataUsingEncoding:NSUTF8StringEncoding]
                  options:NSJSONReadingFragmentsAllowed error:NULL] : nil;
}
static BOOL outcome(NSArray *reply,BOOL ok,NSString *expected){
    return reply && [reply[0] boolValue]==ok && (!expected || [reply[1] isEqual:expected]);
}
static NSData *profile(NSArray *origins){
    return [NSJSONSerialization dataWithJSONObject:@{@"schemaVersion":@2,@"origins":origins,
        @"webSocketRedirects":@"reject"} options:0 error:NULL];
}
static NSUInteger started; static BOOL holdStopped;
static BOOL allowedHeader;

@interface ControlledHTTP : NSURLProtocol
@end
@implementation ControlledHTTP
+ (BOOL)canInitWithRequest:(NSURLRequest *)request {return [request.URL.scheme isEqual:@"https"];}
+ (NSURLRequest *)canonicalRequestForRequest:(NSURLRequest *)request {return request;}
- (void)startLoading {
    @synchronized(ControlledHTTP.class){started++;}
    NSString *path=self.request.URL.path;
    if([path isEqual:@"/hold"])return;
    if([path isEqual:@"/data"]){
        @synchronized(ControlledHTTP.class){
            allowedHeader=[[self.request valueForHTTPHeaderField:@"X-Request-ID"] isEqual:@"proof"] &&
                [self.request.HTTPMethod isEqual:@"POST"];
        }
    }
    NSData *body=[path isEqual:@"/large"]?[NSMutableData dataWithLength:4*1024*1024+1]:[NSData dataWithBytes:(uint8_t[]){0,1,255} length:3];
    NSHTTPURLResponse *response=[[NSHTTPURLResponse alloc] initWithURL:self.request.URL statusCode:200
        HTTPVersion:@"HTTP/1.1" headerFields:@{@"Content-Type":@"application/octet-stream",@"ETag":@"proof"}];
    [self.client URLProtocol:self didReceiveResponse:response cacheStoragePolicy:NSURLCacheStorageNotAllowed];
    [self.client URLProtocol:self didLoadData:body];
    [self.client URLProtocolDidFinishLoading:self];
}
- (void)stopLoading {@synchronized(ControlledHTTP.class){if([self.request.URL.path isEqual:@"/hold"])holdStopped=YES;}}
@end

// Foundation's WSS handshakes cannot be intercepted by NSURLProtocol across
// all supported Apple OS versions. Exercise the production owner/delegate and
// ACK/cancel logic with a controlled task, without weakening TLS or connecting.
@interface ControlledSocket : NSObject
@property(nonatomic) NSUInteger taskIdentifier;
@property(nonatomic) NSInteger maximumMessageSize,closeCode;
@property(nonatomic) BOOL canceled,resumed;
@property(nonatomic) NSInteger requestedCloseCode;
@property(nonatomic,strong) NSURLRequest *originalRequest,*currentRequest;
@property(nonatomic,strong) NSURLSessionWebSocketMessage *sent;
@property(nonatomic,copy) void (^receive)(NSURLSessionWebSocketMessage *,NSError *);
- (void)resume;
- (void)cancel;
- (void)cancelWithCloseCode:(NSURLSessionWebSocketCloseCode)code reason:(NSData *)reason;
- (void)sendMessage:(NSURLSessionWebSocketMessage *)message completionHandler:(void (^)(NSError *))done;
- (void)receiveMessageWithCompletionHandler:(void (^)(NSURLSessionWebSocketMessage *,NSError *))done;
- (void)deliver:(NSURLSessionWebSocketMessage *)message;
@end
@implementation ControlledSocket
- (void)resume{self.resumed=YES;}
- (void)cancel{self.canceled=YES;self.receive=nil;}
- (void)cancelWithCloseCode:(NSURLSessionWebSocketCloseCode)code reason:(NSData *)reason {self.requestedCloseCode=code;}
- (void)sendMessage:(NSURLSessionWebSocketMessage *)message completionHandler:(void (^)(NSError *))done{
    self.sent=message;done(nil);
}
- (void)receiveMessageWithCompletionHandler:(void (^)(NSURLSessionWebSocketMessage *,NSError *))done{self.receive=done;}
- (void)deliver:(NSURLSessionWebSocketMessage *)message {
    void (^reply)(NSURLSessionWebSocketMessage *,NSError *)=self.receive;self.receive=nil;if(reply)reply(message,nil);
}
@end
@interface EgretNativeNetwork (ControlledFactory)
- (NSURLSessionWebSocketTask *)makeWebSocketTask:(NSURL *)url;
@end
@interface ControlledProvider : EgretNativeNetwork
@property(nonatomic,strong) ControlledSocket *latest;
@property(nonatomic) NSUInteger nextTask;
@end
@implementation ControlledProvider
- (NSURLSessionWebSocketTask *)makeWebSocketTask:(NSURL *)url{
    ControlledSocket *task=[ControlledSocket new];
    task.taskIdentifier=10000+(++self.nextTask);
    task.originalRequest=[NSURLRequest requestWithURL:url];task.currentRequest=task.originalRequest;
    self.latest=task;return (NSURLSessionWebSocketTask *)(id)task;
}
@end

#define CHECK(condition, explanation) do { if(!(condition)){NSLog(@"Native network: %@",explanation);return 1;} } while(0)

int main(void){
    @autoreleasepool{
        NSMutableDictionary<NSNumber *,NSArray *> *replies=[NSMutableDictionary new];
        EgretNetworkReply reply=^(uint32_t identifier,BOOL ok,NSString *text){replies[@(identifier)]=@[@(ok),text];};
        for(NSString *origin in @[@"http://unit.example",@"https://unit.example/path",@"https://user@unit.example",
                                  @"https://unit.example:0",@"https://unit.example:443",@"wss://unit.example#x"]){
            CHECK(![[EgretNativeNetwork alloc] initWithProfile:profile(@[origin]) reply:reply],@"invalid packaged origin");
        }
        NSURLSessionConfiguration *config=NSURLSessionConfiguration.ephemeralSessionConfiguration;
        config.protocolClasses=@[ControlledHTTP.class];
        ControlledProvider *provider=[[ControlledProvider alloc] initWithProfile:profile(@[@"https://unit.example",@"wss://unit.example",
             @"wss://redirect.example"]) configuration:config reply:reply];
        CHECK(provider,@"valid strict profile");
        [provider dispatchJobs:@[job(1,@{@"op":@"capabilities"}),
            job(2,@{@"op":@"http",@"url":@"https://other.example/secret"}),
            job(3,@{@"op":@"http",@"url":@"https://unit.example/data",@"method":@"POST",@"body":@"AAH/",
                     @"headers":@{@"x-request-id":@"proof"}}),
            job(4,@{@"op":@"http",@"url":@"https://unit.example/large"})]];
        CHECK([decoded(replies[@1])[@"webSocketRedirects"] isEqual:@"reject"] &&
              outcome(replies[@2],NO,@"NETWORK_INVALID_REQUEST"),@"capabilities/denied origin");
        CHECK(waitFor(^BOOL{return replies[@3] && replies[@4];}),@"HTTP replies");
        NSDictionary *response=decoded(replies[@3]);
        CHECK(outcome(replies[@3],YES,nil) && [response[@"status"] isEqual:@200] &&
              [response[@"body"] isEqual:@"AAH/"] && [response[@"headers"][@"etag"] isEqual:@"proof"],@"HTTPS binary and safe headers");
        @synchronized(ControlledHTTP.class){CHECK(started==2 && allowedHeader,@"only approved requests reach transport");}
        CHECK(outcome(replies[@4],NO,@"NETWORK_BACKPRESSURE"),@"streaming upper bound");
        [provider dispatchJobs:@[job(5,@{@"op":@"http",@"url":@"https://unit.example/hold"})]];
        CHECK(waitFor(^BOOL{@synchronized(ControlledHTTP.class){return started==3;}}),@"in-flight request");
        [provider dispatchJobs:@[@{@"id":@5,@"cancel":@YES}]];
        CHECK(waitFor(^BOOL{@synchronized(ControlledHTTP.class){return holdStopped;}}),@"cancel transport");
        spin();CHECK(!replies[@5],@"no stale canceled reply");

        NSURLSession *dummy=NSURLSession.sharedSession;
        NSURLSessionDataTask *httpRedirect=[dummy dataTaskWithURL:[NSURL URLWithString:@"https://unit.example/redirect"]];
        NSURLRequest *other=[NSURLRequest requestWithURL:[NSURL URLWithString:@"https://other.example/target"]];
        NSHTTPURLResponse *redirectHTTPResponse=[[NSHTTPURLResponse alloc] initWithURL:httpRedirect.originalRequest.URL
            statusCode:302 HTTPVersion:@"HTTP/1.1" headerFields:@{@"Location":other.URL.absoluteString}];
        __block BOOL refusedHTTP=NO;
        [provider URLSession:dummy task:httpRedirect willPerformHTTPRedirection:redirectHTTPResponse newRequest:other
            completionHandler:^(NSURLRequest *allowed){refusedHTTP=allowed==nil;}];
        CHECK(refusedHTTP,@"HTTPS redirect never follows");[httpRedirect cancel];
        [provider dispatchJobs:@[job(6,@{@"op":@"open",@"id":@1,@"url":@"wss://unit.example/echo"})]];
        ControlledSocket *first=provider.latest;
        NSURLSessionWebSocketTask *task=(NSURLSessionWebSocketTask *)(id)first;
        CHECK(first.resumed && first.maximumMessageSize==1024*1024+1,@"bounded socket task");
        [provider URLSession:dummy webSocketTask:task didOpenWithProtocol:nil];
        CHECK(outcome(replies[@6],YES,@"null") && first.receive,@"open managed task");
        [provider dispatchJobs:@[job(7,@{@"op":@"send",@"id":@1,@"body":@"AAH/"}),
                               job(8,@{@"op":@"receive",@"id":@1})]];
        [provider dispatchJobs:@[@{@"id":@8,@"cancel":@YES}]];
        NSData *expectedBytes=[NSData dataWithBytes:(uint8_t[]){0,1,255} length:3];
        [first deliver:[[NSURLSessionWebSocketMessage alloc] initWithData:expectedBytes]];
        CHECK(waitFor(^BOOL{return replies[@7] && first.receive!=nil;}),@"send and next receive");
        CHECK(outcome(replies[@7],YES,@"null") && [first.sent.data isEqual:expectedBytes] &&
              !replies[@8],@"send bytes and canceled read");
        [provider dispatchJobs:@[job(9,@{@"op":@"receive",@"id":@1})]];
        CHECK([decoded(replies[@9])[@"body"] isEqual:@"AAH/"] && [decoded(replies[@9])[@"sequence"] isEqual:@1],@"retry sees retained packet");
        [provider dispatchJobs:@[job(10,@{@"op":@"ack",@"id":@1,@"sequence":@1}),
                               job(11,@{@"op":@"ack",@"id":@1,@"sequence":@1}),
                               job(12,@{@"op":@"receive",@"id":@1})]];
        CHECK(outcome(replies[@10],YES,@"null") && outcome(replies[@11],YES,@"null") && !replies[@12],@"ack consumes exactly once");
        [provider URLSession:dummy webSocketTask:task didCloseWithCode:NSURLSessionWebSocketCloseCodeNormalClosure reason:nil];
        CHECK([decoded(replies[@12])[@"done"] boolValue] && [decoded(replies[@12])[@"code"] isEqual:@1000],@"normal close");
        [provider URLSession:dummy task:task didCompleteWithError:nil];

        [provider dispatchJobs:@[job(13,@{@"op":@"open",@"id":@2,@"url":@"wss://unit.example/redirect"})]];
        ControlledSocket *redirect=provider.latest;
        NSURLSessionWebSocketTask *redirectTask=(NSURLSessionWebSocketTask *)(id)redirect;
        NSURLRequest *next=[NSURLRequest requestWithURL:[NSURL URLWithString:@"wss://redirect.example/target"]];
        NSHTTPURLResponse *redirectResponse=[[NSHTTPURLResponse alloc] initWithURL:redirect.originalRequest.URL
            statusCode:302 HTTPVersion:@"HTTP/1.1" headerFields:@{@"Location":next.URL.absoluteString}];
        __block BOOL rejected=NO;
        [provider URLSession:dummy task:redirectTask willPerformHTTPRedirection:redirectResponse newRequest:next completionHandler:^(NSURLRequest *allowed){
            rejected=allowed==nil;
        }];
        CHECK(rejected && redirect.canceled && outcome(replies[@13],NO,@"NETWORK_WSS_REDIRECT_DENIED"),
              @"even a listed WSS redirect cannot start");
        [provider URLSession:dummy task:redirectTask didCompleteWithError:nil];
        [provider dispatchJobs:@[job(14,@{@"op":@"open",@"id":@3,@"url":@"wss://unit.example/close"})]];
        ControlledSocket *graceful=provider.latest;
        NSURLSessionWebSocketTask *gracefulTask=(NSURLSessionWebSocketTask *)(id)graceful;
        [provider URLSession:dummy webSocketTask:gracefulTask didOpenWithProtocol:nil];
        [provider dispatchJobs:@[job(15,@{@"op":@"receive",@"id":@3}),job(16,@{@"op":@"close",@"id":@3}),
             job(17,@{@"op":@"close",@"id":@3})]];
        CHECK(graceful.requestedCloseCode==1000 && !replies[@16] && !replies[@17] &&
              outcome(replies[@15],NO,@"NETWORK_SOCKET_CLOSED"),@"graceful normal close waits and retires pending reader");
        [provider URLSession:dummy webSocketTask:gracefulTask didCloseWithCode:NSURLSessionWebSocketCloseCodeNormalClosure reason:nil];
        CHECK(outcome(replies[@16],YES,@"null") && outcome(replies[@17],YES,@"null"),@"both close callers settle after protocol callback");
        [provider URLSession:dummy task:gracefulTask didCompleteWithError:nil];

        [provider dispatchJobs:@[job(18,@{@"op":@"open",@"id":@4,@"url":@"wss://unit.example/timeout"})]];
        ControlledSocket *timeout=provider.latest;
        NSURLSessionWebSocketTask *timeoutTask=(NSURLSessionWebSocketTask *)(id)timeout;
        [provider URLSession:dummy webSocketTask:timeoutTask didOpenWithProtocol:nil];
        [provider dispatchJobs:@[job(19,@{@"op":@"close",@"id":@4})]];
        CHECK(waitFor(^BOOL{return replies[@19]!=nil;}) && outcome(replies[@19],NO,@"NETWORK_CLOSE_TIMEOUT") &&
              timeout.canceled,@"bounded close timeout");
        [provider URLSession:dummy task:timeoutTask didCompleteWithError:nil];
        [provider dispatchJobs:@[job(20,@{@"op":@"open",@"id":@5,@"url":@"wss://unit.example/open"})]];
        ControlledSocket *late=provider.latest;

        [provider dispatchJobs:@[job(21,@{@"op":@"open",@"id":@6,@"url":@"wss://unit.example/stream",@"allowText":@YES})]];
        ControlledSocket *text=provider.latest;
        NSURLSessionWebSocketTask *stream=(NSURLSessionWebSocketTask *)(id)text;
        [provider URLSession:dummy webSocketTask:stream didOpenWithProtocol:nil];
        [provider dispatchJobs:@[job(22,@{@"op":@"receive",@"id":@6})]];
        [text deliver:[[NSURLSessionWebSocketMessage alloc] initWithString:@"白鹭🪶"]];
        CHECK(waitFor(^BOOL{return replies[@22]!=nil;}) && [decoded(replies[@22])[@"ackNext"] isEqual:@YES] &&
              [decoded(replies[@22])[@"text"] isEqual:@"白鹭🪶"],@"text packet offers combined ACK");
        NSDictionary *nextText=@{@"op":@"receive",@"id":@6,@"ackSequence":@1};
        [provider dispatchJobs:@[job(23,nextText),job(24,nextText)]];
        CHECK(!replies[@23] && outcome(replies[@24],NO,@"NETWORK_READ_PENDING"),@"acknowledge and wait once");
        [provider dispatchJobs:@[@{@"id":@23,@"cancel":@YES}]];
        [text deliver:[[NSURLSessionWebSocketMessage alloc] initWithString:@"next"]];
        CHECK(waitFor(^BOOL{return text.receive!=nil;}),@"next text queued");
        [provider dispatchJobs:@[job(29,@{@"op":@"receive",@"id":@6,@"ackSequence":@2})]];
        CHECK(outcome(replies[@29],NO,@"NETWORK_STALE_PACKET"),@"cannot skip a queued but unoffered head");
        [provider dispatchJobs:@[job(25,@{@"op":@"receive",@"id":@6,@"ackSequence":@3}),
                                 job(26,@{@"op":@"receive",@"id":@6,@"ackSequence":@YES}),job(27,nextText)]];
        CHECK(!replies[@23] && outcome(replies[@25],NO,@"NETWORK_STALE_PACKET") &&
              outcome(replies[@26],NO,@"NETWORK_STALE_PACKET") &&
              [decoded(replies[@27])[@"text"] isEqual:@"next"] && [decoded(replies[@27])[@"sequence"] isEqual:@2],
              @"canceled next read leaves the head for an idempotent retry");
        [provider URLSession:dummy webSocketTask:stream didCloseWithCode:NSURLSessionWebSocketCloseCodeNormalClosure reason:nil];
        [provider dispatchJobs:@[job(28,@{@"op":@"receive",@"id":@6,@"ackSequence":@2})]];
        CHECK([decoded(replies[@28])[@"done"] boolValue] && [decoded(replies[@28])[@"code"] isEqual:@1000],@"ACK drains to close");
        [provider dispatchJobs:@[job(30,@{@"op":@"open",@"id":@7,@"url":@"wss://unit.example/full",@"allowText":@YES})]];
        ControlledSocket *full=provider.latest;
        [provider URLSession:dummy webSocketTask:(NSURLSessionWebSocketTask *)(id)full didOpenWithProtocol:nil];
        [provider dispatchJobs:@[job(31,@{@"op":@"receive",@"id":@7})]];
        NSURLSessionWebSocketMessage *frame=[[NSURLSessionWebSocketMessage alloc] initWithString:@"retained"];
        for(int i=0;i<64;i++){
            [full deliver:frame];
            CHECK(waitFor(^BOOL{return full.receive!=nil;}),@"64 frames including the unacknowledged head fit");
        }
        CHECK([decoded(replies[@31])[@"sequence"] isEqual:@1],@"oldest delivered text retains its slot");
        [full deliver:frame];
        CHECK(waitFor(^BOOL{return full.canceled;}),@"overflow retires the transport");
        [provider dispatchJobs:@[job(32,@{@"op":@"receive",@"id":@7,@"ackSequence":@1})]];
        CHECK(outcome(replies[@32],NO,@"NETWORK_BACKPRESSURE"),@"late ACK preserves overflow failure");
        // A task may fail via the receive handler or via its completion delegate.
        // In either order, the offered head and the queued terminal frame survive.
        NSError *lost=[NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorNetworkConnectionLost userInfo:nil];
        for(int n=0;n<2;n++){
            NSNumber *identifier=@(8+n);
            uint32_t base=33+n*10;
            [provider dispatchJobs:@[job(base,@{@"op":@"open",@"id":identifier,@"url":@"wss://unit.example/drain",@"allowText":@YES})]];
            ControlledSocket *failed=provider.latest;
            NSURLSessionWebSocketTask *failedTask=(NSURLSessionWebSocketTask *)(id)failed;
            [provider URLSession:dummy webSocketTask:failedTask didOpenWithProtocol:nil];
            [provider dispatchJobs:@[job(base+1,@{@"op":@"receive",@"id":identifier})]];
            [failed deliver:frame];
            CHECK(waitFor(^BOOL{return failed.receive && replies[@(base+1)];}) &&
                  [decoded(replies[@(base+1)])[@"ackNext"] boolValue],@"first packet awaits combined ACK");
            [failed deliver:[[NSURLSessionWebSocketMessage alloc] initWithString:@"SESSION_REPLACED"]];
            CHECK(waitFor(^BOOL{return failed.receive!=nil;}),@"terminal packet queued");
            if(n==0){
                failed.receive(nil,lost);
                CHECK(waitFor(^BOOL{return failed.canceled;}),@"receive failure stopped transport");
            } else failed.closeCode=1006;
            [provider URLSession:dummy task:failedTask didCompleteWithError:lost];
            NSDictionary *ack=@{@"op":@"receive",@"id":identifier,@"ackSequence":@1};
            NSDictionary *last=@{@"op":@"receive",@"id":identifier,@"ackSequence":@2};
            [provider dispatchJobs:@[job(base+2,last),job(base+3,ack),job(base+4,ack),job(base+5,last),
                job(base+6,@{@"op":@"sendText",@"id":identifier,@"text":@"stale"}),
                job(base+7,@{@"op":@"close",@"id":identifier}),job(base+8,ack)]];
            CHECK(outcome(replies[@(base+2)],NO,@"NETWORK_STALE_PACKET"),
                  [@"cannot skip queued terminal packet: " stringByAppendingString:[replies[@(base+2)] description]]);
            for(int offset=3;offset<=4;offset++){
                NSDictionary *packet=decoded(replies[@(base+offset)]);
                CHECK([packet[@"sequence"] isEqual:@2] && [packet[@"text"] isEqual:@"SESSION_REPLACED"],
                      @"combined ACK and retry keep the terminal packet");
            }
            CHECK(outcome(replies[@(base+5)],NO,@"NETWORK_SOCKET_FAILED") &&
                  outcome(replies[@(base+6)],NO,@"NETWORK_SOCKET_CLOSED"),@"failure after final ACK and no writes");
            CHECK(outcome(replies[@(base+7)],YES,@"null") &&
                  outcome(replies[@(base+8)],NO,@"NETWORK_STALE_SOCKET"),@"closed handle retired");
        }
        [provider dispatchJobs:@[job(53,@{@"op":@"open",@"id":@10,@"url":@"wss://unit.example/binary"})]];
        ControlledSocket *binary=provider.latest;
        NSURLSessionWebSocketTask *binaryTask=(NSURLSessionWebSocketTask *)(id)binary;
        [provider URLSession:dummy webSocketTask:binaryTask didOpenWithProtocol:nil];
        [binary deliver:[[NSURLSessionWebSocketMessage alloc] initWithData:expectedBytes]];
        CHECK(waitFor(^BOOL{return binary.receive!=nil;}),@"binary data queued");
        [provider URLSession:dummy task:binaryTask didCompleteWithError:lost];
        [provider dispatchJobs:@[job(54,@{@"op":@"receive",@"id":@10}),
            job(55,@{@"op":@"ack",@"id":@10,@"sequence":@1}),job(56,@{@"op":@"receive",@"id":@10})]];
        CHECK([decoded(replies[@54])[@"body"] isEqual:@"AAH/"] && outcome(replies[@55],YES,@"null") &&
              outcome(replies[@56],NO,@"NETWORK_SOCKET_FAILED"),@"ordinary binary ACK drains to failure");

        [provider dispatchJobs:@[job(57,@{@"op":@"open",@"id":@11,@"url":@"wss://unit.example/binary"})]];
        ControlledSocket *strict=provider.latest;
        NSURLSessionWebSocketTask *strictTask=(NSURLSessionWebSocketTask *)(id)strict;
        [provider URLSession:dummy webSocketTask:strictTask didOpenWithProtocol:nil];
        [strict deliver:[[NSURLSessionWebSocketMessage alloc] initWithData:expectedBytes]];
        CHECK(waitFor(^BOOL{return strict.receive!=nil;}),@"binary packet queued before refusal");
        [strict deliver:frame];
        CHECK(waitFor(^BOOL{return strict.canceled;}),@"unexpected text stopped transport");
        [provider dispatchJobs:@[job(58,@{@"op":@"receive",@"id":@11})]];
        CHECK(outcome(replies[@58],NO,@"NETWORK_BINARY_REQUIRED"),@"a policy refusal still discards queued packets");
        [provider URLSession:dummy task:strictTask didCompleteWithError:lost];

        [provider close];
        [provider URLSession:dummy webSocketTask:(NSURLSessionWebSocketTask *)(id)late didOpenWithProtocol:nil];
        spin();
        CHECK(late.canceled && !replies[@20],@"close retires handshake and late callback");
        printf("Controlled Foundation HTTPS, binary and text sockets, ACK retry, overflow, redirect refusal, cancellation and close passed\n");
    }
    return 0;
}
