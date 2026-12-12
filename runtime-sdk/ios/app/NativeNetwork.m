// SPDX-License-Identifier: Apache-2.0
#import "NativeNetwork.h"
#import <CoreFoundation/CoreFoundation.h>
#import <math.h>
#import <stdint.h>

static const NSUInteger HTTPLimit=4*1024*1024;
static const NSUInteger SocketLimit=1024*1024;
static const NSUInteger SocketTextLimit=256*1024;
static const NSUInteger SocketQueueLimit=64;
static const NSUInteger MaxConcurrentSockets=4;
static const NSTimeInterval Timeout=12;

static NSArray<NSString *> *methods(void){return @[@"GET",@"HEAD",@"POST",@"PUT",@"DELETE",@"OPTIONS"];}
static NSArray<NSString *> *requestFields(void){return @[@"accept",@"accept-language",@"authorization",@"cache-control",
    @"if-match",@"if-none-match",@"if-modified-since",@"if-unmodified-since",@"x-request-id",@"x-api-key"];}
static NSArray<NSString *> *forbiddenCustomFields(void){return @[@"x-forwarded-for",@"x-forwarded-host",@"x-forwarded-proto",
    @"x-forwarded-port",@"x-real-ip"];}
static NSArray<NSString *> *responseFields(void){return @[@"content-type",@"content-length",@"content-language",@"etag",
    @"last-modified",@"cache-control",@"location",@"retry-after",@"www-authenticate"];}
static BOOL textMatches(id value,NSString *pattern,NSUInteger limit) {
    if (![value isKindOfClass:NSString.class] || [value length]>limit) return NO;
    NSRange range=[value rangeOfString:pattern options:NSRegularExpressionSearch];
    return range.location==0 && range.length==[value length];
}
static BOOL allowedRequestField(NSString *name) {
    return [requestFields() containsObject:name] ||
        (textMatches(name,@"^x-[a-z0-9-]+$",64) && ![forbiddenCustomFields() containsObject:name]);
}
static NSString *json(id value) {
    NSData *data=[NSJSONSerialization dataWithJSONObject:value options:NSJSONWritingFragmentsAllowed error:NULL];
    return data ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : nil;
}
static NSDictionary *object(NSString *value) {
    if (![value isKindOfClass:NSString.class] || value.length>6*1024*1024) return nil;
    NSData *data=[value dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];
    if (!data) return nil;
    id parsed=[NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
    return [parsed isKindOfClass:NSDictionary.class]?parsed:nil;
}
static BOOL number(id value,uint32_t *out) {
    if (![value isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)value)==CFBooleanGetTypeID())return NO;
    double d=[value doubleValue];
    if (!isfinite(d) || d<1 || d>INT32_MAX || floor(d)!=d)return NO;
    *out=(uint32_t)d;return YES;
}
static BOOL validURLText(id value,NSString *scheme) {
    if (![value isKindOfClass:NSString.class] || [value length]>2048 ||
        ![value hasPrefix:[scheme stringByAppendingString:@"://"]])return NO;
    for (NSUInteger i=0;i<[value length];i++) {
        unichar c=[value characterAtIndex:i];
        if (c<=0x20 || c==0x5c || c==0x7f) return NO;
    }
    return YES;
}
static BOOL asciiHost(NSString *host) {
    if(!host.length || host.length>255)return NO;
    for(NSUInteger i=0;i<host.length;i++){
        unichar c=[host characterAtIndex:i];
        if(!((c>='a' && c<='z') || (c>='0' && c<='9') || c=='.' || c=='-' || c==':' || c=='[' || c==']'))return NO;
    }
    return YES;
}
static NSString *origin(NSURLComponents *components) {
    NSString *scheme=components.scheme, *host=components.host.lowercaseString;
    if (!([scheme isEqual:@"https"] || [scheme isEqual:@"wss"]) || !host.length ||
        components.user!=nil || components.password!=nil || components.fragment!=nil ||
        !asciiHost(host) ||
        [components.percentEncodedHost containsString:@"%"]) return nil;
    if ([host containsString:@":"] && ![host hasPrefix:@"["])host=[NSString stringWithFormat:@"[%@]",host];
    NSNumber *port=components.port;
    if(port && (port.integerValue<1 || port.integerValue>65535))return nil;
    if(port && port.integerValue!=443)return [NSString stringWithFormat:@"%@://%@:%@",scheme,host,port];
    return [NSString stringWithFormat:@"%@://%@",scheme,host];
}
static NSSet<NSString *> *profileOrigins(NSData *data) {
    if (!data || !data.length || data.length>16384) return nil;
    id value=[NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
    if (![value isKindOfClass:NSDictionary.class] || [value count]!=3 ||
        ![value[@"schemaVersion"] isEqual:@2] || ![value[@"webSocketRedirects"] isEqual:@"reject"])return nil;
    NSArray *list=value[@"origins"];
    if (![list isKindOfClass:NSArray.class] || !list.count || list.count>32)return nil;
    NSMutableSet *approved=[NSMutableSet new];
    for (id raw in list) {
        if (!(validURLText(raw,@"https") || validURLText(raw,@"wss")))return nil;
        NSURLComponents *parts=[NSURLComponents componentsWithString:raw];
        if (!parts.URL || parts.path.length || parts.query!=nil || ![raw isEqual:origin(parts)])return nil;
        [approved addObject:raw];
    }
    return approved;
}
static NSData *decode(id body, NSUInteger limit) {
    if (![body isKindOfClass:NSString.class] || [body length]>4*((limit+2)/3))return nil;
    NSData *data=[[NSData alloc] initWithBase64EncodedString:body options:0];
    if(!data || data.length>limit || ![body isEqual:[data base64EncodedStringWithOptions:0]])return nil;
    return data;
}
static NSString *checkedSocketText(id text) {
    if (![text isKindOfClass:NSString.class]) return nil;
    NSData *utf8=[(NSString *)text dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];
    if (!utf8 || utf8.length>SocketTextLimit) return nil;
    return (NSString *)text;
}
static NSDictionary *headers(id source,NSArray<NSString *> *allowed,BOOL filter) {
    if(!source)return @{};
    if(![source isKindOfClass:NSDictionary.class])return nil;
    NSMutableDictionary *out=[NSMutableDictionary new];
    NSUInteger total=0;
    for(id key in source) {
        if(![key isKindOfClass:NSString.class])return nil;
        NSString *name=[key lowercaseString];
        BOOL ok=filter ? [allowed containsObject:name] : allowedRequestField(name);
        if(!ok){if(filter)continue;return nil;}
        id value=source[key];
        if(filter && [value isKindOfClass:NSNumber.class])value=[value stringValue];
        if(!textMatches(value,@"^[ -~]*$",2048)||out[name] ||
           (total+=name.length+[value length])>4096)return nil;
        out[name]=value;
    }
    return out;
}

@interface EgretHTTPJob : NSObject
@property(nonatomic) uint32_t identifier;
@property(nonatomic,strong) NSURLSessionDataTask *task;
@property(nonatomic,copy) NSString *method;
@property(nonatomic,strong) NSHTTPURLResponse *response;
@property(nonatomic,strong) NSMutableData *body;
@end
@implementation EgretHTTPJob
@end

@interface EgretSocketJob : NSObject
@property(nonatomic) uint32_t identifier,opening,reader,sender,sequence;
@property(nonatomic) NSInteger closeCode;
@property(nonatomic) BOOL allowText,textOffered,connected,ended,receiving,closing,explicitlyClosed;
@property(nonatomic,copy) NSString *failure;
@property(nonatomic,strong) NSURLSessionWebSocketTask *task;
@property(nonatomic,strong) NSURL *url;
@property(nonatomic,strong) NSMutableArray<id> *messages;
@property(nonatomic,strong) NSMutableArray<NSNumber *> *closeRequests;
@end
@implementation EgretSocketJob
@end

@implementation EgretNativeNetwork {
    NSSet<NSString *> *_origins;
    NSURLSession *_transport;
    EgretNetworkReply _reply;
    NSMutableDictionary<NSNumber *,id> *_pending;
    NSMutableDictionary<NSNumber *,EgretHTTPJob *> *_http;
    NSMutableDictionary<NSNumber *,NSURLSessionTask *> *_retiringHTTP;
    NSMutableDictionary<NSNumber *,EgretSocketJob *> *_sockets;
    NSMutableDictionary<NSNumber *,EgretSocketJob *> *_socketsById;
    NSMutableArray<NSNumber *> *_socketOrder;
    uint32_t _lastSocket;
    BOOL _closed;
}

- (instancetype)initWithProfile:(NSData *)profile reply:(EgretNetworkReply)reply {
    return [self initWithProfile:profile configuration:NSURLSessionConfiguration.ephemeralSessionConfiguration reply:reply];
}
- (instancetype)initWithProfile:(NSData *)profile configuration:(NSURLSessionConfiguration *)configuration reply:(EgretNetworkReply)reply {
    if(!(self=[super init]))return nil;
    _origins=profileOrigins(profile);
    if(!_origins || !reply || !configuration)return nil;
    _reply=[reply copy];_pending=[NSMutableDictionary new];_http=[NSMutableDictionary new];_retiringHTTP=[NSMutableDictionary new];
    _sockets=[NSMutableDictionary new];_socketsById=[NSMutableDictionary new];_socketOrder=[NSMutableArray new];
    // No shared cookies, credentials, cache or exception trust policy survives a game.
    configuration.HTTPCookieStorage=nil;configuration.HTTPShouldSetCookies=NO;
    configuration.URLCredentialStorage=nil;configuration.URLCache=nil;
    configuration.requestCachePolicy=NSURLRequestReloadIgnoringLocalCacheData;
    configuration.timeoutIntervalForRequest=Timeout;
    // Enforce bounded HTTP/open durations individually; an established WSS connection may live for the game.
    _transport=[NSURLSession sessionWithConfiguration:configuration delegate:self delegateQueue:NSOperationQueue.mainQueue];
    return self;
}
- (NSURL *)endpoint:(id)value scheme:(NSString *)scheme {
    if(!validURLText(value,scheme))return nil;
    NSURLComponents *parts=[NSURLComponents componentsWithString:value];
    NSString *key=origin(parts);
    if(!key || ![parts.scheme isEqual:scheme] || ![_origins containsObject:key])return nil;
    return parts.URL;
}
- (void)finish:(uint32_t)request ok:(BOOL)ok text:(NSString *)text {
    if(!_pending[@(request)])return;
    [_pending removeObjectForKey:@(request)];
    if(!_closed)_reply(request,ok,text ?: @"NETWORK_INVALID_REQUEST");
}
- (void)reject:(uint32_t)request reason:(NSString *)reason { [self finish:request ok:NO text:reason]; }
- (void)cancel:(uint32_t)request {
    dispatch_block_t block=_pending[@(request)];
    [_pending removeObjectForKey:@(request)];
    if(block)block();
}
- (void)dispatchJobs:(NSArray *)jobs {
    if(_closed || ![jobs isKindOfClass:NSArray.class] || jobs.count>8)return;
    for(id item in jobs){
        if(_closed)break;
        if(![item isKindOfClass:NSDictionary.class])continue;
        uint32_t request=0;
        if(!number(item[@"id"],&request))continue;
        if([item[@"cancel"] isEqual:@YES]){[self cancel:request];continue;}
        if(_pending[@(request)])continue;
        if(_pending.count>=32){_reply(request,NO,@"NETWORK_BACKPRESSURE");continue;}
        _pending[@(request)]=[^{ } copy];
        [self start:request call:object(item[@"json"])];
    }
}
// ACK and reader registration share the same owner turn. A canceled waiter
// may retry the immediately preceding ACK without consuming a second head.
- (BOOL)acknowledge:(id)value socket:(EgretSocketJob *)socket request:(uint32_t)request combined:(BOOL)combined {
    uint32_t sequence=0;
    if(combined && socket.failure && !socket.messages.count){[self reject:request reason:socket.failure];return NO;}
    if(!number(value,&sequence) || (combined && !socket.allowText)){
        [self reject:request reason:@"NETWORK_STALE_PACKET"];return NO;
    }
    if(sequence==socket.sequence-1)return YES;
    if(sequence!=socket.sequence || !socket.messages.count || (combined && !socket.textOffered)){
        [self reject:request reason:@"NETWORK_STALE_PACKET"];return NO;
    }
    if(socket.sequence==INT32_MAX){
        [self releaseSocket:socket reason:@"NETWORK_BACKPRESSURE"];[self reject:request reason:@"NETWORK_BACKPRESSURE"];return NO;
    }
    [socket.messages removeObjectAtIndex:0];socket.textOffered=NO;socket.sequence++;
    return YES;
}
- (void)start:(uint32_t)request call:(NSDictionary *)call {
    NSString *op=call[@"op"];
    if([op isEqual:@"capabilities"]){
        [self finish:request ok:YES text:json(@{@"httpMethods":methods(),@"httpHeaders":@YES,
           @"webSocket":@YES,@"webSocketRedirects":@"reject",@"maxHttpBytes":@(HTTPLimit),
           @"maxWebSocketBytes":@(SocketLimit),@"maxConcurrentSockets":@(MaxConcurrentSockets)})];return;
    }
    if([op isEqual:@"http"]){[self http:request call:call];return;}
    uint32_t socketId=0;
    if(!number(call[@"id"],&socketId)){[self reject:request reason:@"NETWORK_INVALID_REQUEST"];return;}
    if([op isEqual:@"open"]){
        NSURL *target=[self endpoint:call[@"url"] scheme:@"wss"];
        BOOL allowText=NO;
        if(call[@"allowText"]){
            id rawFlag=call[@"allowText"];
            if(![rawFlag isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)rawFlag)!=CFBooleanGetTypeID()){
                [self reject:request reason:@"NETWORK_INVALID_REQUEST"];return;
            }
            allowText=[rawFlag boolValue];
        }
        if(!target){[self reject:request reason:@"NETWORK_INVALID_REQUEST"];return;}
        [self openSocket:socketId request:request url:target allowText:allowText];return;
    }
    EgretSocketJob *socket=_socketsById[@(socketId)];
    if([op isEqual:@"close"]){
        if(socket && !socket.ended){[self closeSocket:socket request:request];return;}
        [_socketsById removeObjectForKey:@(socketId)];
        [_socketOrder removeObject:@(socketId)];
        [self finish:request ok:YES text:@"null"];return;
    }
    if(!socket || socket.explicitlyClosed){[self reject:request reason:@"NETWORK_STALE_SOCKET"];return;}
    if([op isEqual:@"receive"]){
        if(socket.reader){[self reject:request reason:@"NETWORK_READ_PENDING"];return;}
        if(call[@"ackSequence"] && ![self acknowledge:call[@"ackSequence"] socket:socket request:request combined:YES])return;
        socket.reader=request;
        __weak EgretSocketJob *weakSocket=socket;
        _pending[@(request)]=[^{EgretSocketJob *owner=weakSocket;if(owner.reader==request)owner.reader=0;} copy];
        [self offer:socket];return;
    }
    if([op isEqual:@"ack"]){
        if([self acknowledge:call[@"sequence"] socket:socket request:request combined:NO])[self finish:request ok:YES text:@"null"];
        return;
    }
    if([op isEqual:@"send"]){
        NSData *body=decode(call[@"body"] ?: @"", SocketLimit);
        if(!body){[self reject:request reason:@"NETWORK_INVALID_REQUEST"];return;}
        [self send:request socket:socket message:[[NSURLSessionWebSocketMessage alloc] initWithData:body]];return;
    }
    if([op isEqual:@"sendText"]){
        NSString *text=socket.allowText ? checkedSocketText(call[@"text"]) : nil;
        if(!text){[self reject:request reason:@"NETWORK_INVALID_REQUEST"];return;}
        [self send:request socket:socket message:[[NSURLSessionWebSocketMessage alloc] initWithString:text]];return;
    }
    [self reject:request reason:@"NETWORK_UNKNOWN_OPERATION"];
}
- (void)http:(uint32_t)request call:(NSDictionary *)call {
    if(_http.count+_retiringHTTP.count>=4){[self reject:request reason:@"NETWORK_BACKPRESSURE"];return;}
    NSURL *target=[self endpoint:call[@"url"] scheme:@"https"];
    NSString *method=call[@"method"] ?: @"GET";
    NSString *mime=call[@"contentType"] ?: @"application/octet-stream";
    NSData *body=call[@"body"] ? decode(call[@"body"], HTTPLimit) : nil;
    NSDictionary *fields=headers(call[@"headers"],requestFields(),NO);
    if(!target || ![methods() containsObject:method] || !fields ||
       !textMatches(mime,@"^[A-Za-z0-9.+-]+/[A-Za-z0-9.+-]+(?:;[ ]*[A-Za-z0-9.+-]+=[A-Za-z0-9.+-]+)*$",128) ||
       (call[@"body"] && (!body || !([method isEqual:@"POST"] || [method isEqual:@"PUT"])))) {
        [self reject:request reason:@"NETWORK_INVALID_REQUEST"];return;
    }
    NSMutableURLRequest *wire=[NSMutableURLRequest requestWithURL:target cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:Timeout];
    wire.HTTPMethod=method;wire.HTTPShouldHandleCookies=NO;
    for(NSString *name in fields)[wire setValue:fields[name] forHTTPHeaderField:name];
    if(body){wire.HTTPBody=body;[wire setValue:mime forHTTPHeaderField:@"Content-Type"];}
    EgretHTTPJob *job=[EgretHTTPJob new];job.identifier=request;job.method=method;job.body=[NSMutableData new];
    job.task=[_transport dataTaskWithRequest:wire];
    if(!job.task){[self reject:request reason:@"NETWORK_HTTP_FAILED"];return;}
    NSNumber *key=@(job.task.taskIdentifier);_http[key]=job;
    __weak EgretNativeNetwork *weakSelf=self;
    _pending[@(request)]=[^{[weakSelf retireHTTP:job];} copy];
    __weak EgretHTTPJob *weakJob=job;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,(int64_t)(Timeout*NSEC_PER_SEC)),dispatch_get_main_queue(), ^{
        EgretNativeNetwork *owner=weakSelf;EgretHTTPJob *current=weakJob;
        if(owner && current && owner->_http[key]==current)[owner failHTTP:current reason:@"NETWORK_TIMEOUT"];
    });
    [job.task resume];
}
- (void)retireHTTP:(EgretHTTPJob *)job {
    NSNumber *key=@(job.task.taskIdentifier);
    if(_http[key]!=job)return;
    [_http removeObjectForKey:key];_retiringHTTP[key]=job.task;[job.task cancel];
}
- (void)failHTTP:(EgretHTTPJob *)job reason:(NSString *)reason {
    [self retireHTTP:job];[self reject:job.identifier reason:reason];
}
- (NSURLSessionWebSocketTask *)makeWebSocketTask:(NSURL *)url {
    NSMutableURLRequest *request=[NSMutableURLRequest requestWithURL:url cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:Timeout];
    request.HTTPShouldHandleCookies=NO;
    return [_transport webSocketTaskWithRequest:request];
}
- (NSUInteger)activeSocketCount {
    NSUInteger active=0;
    for(EgretSocketJob *job in _socketsById.allValues) if(!job.ended) active++;
    return active;
}
- (void)trimEndedSockets {
    NSUInteger index=0;
    while(_socketsById.count>=16 && index<_socketOrder.count){
        NSNumber *key=_socketOrder[index];
        EgretSocketJob *job=_socketsById[key];
        if(!job || job.ended){
            [_socketsById removeObjectForKey:key];
            [_socketOrder removeObjectAtIndex:index];
        } else index++;
    }
}
- (void)openSocket:(uint32_t)identifier request:(uint32_t)request url:(NSURL *)url allowText:(BOOL)allowText {
    if(identifier<=_lastSocket || _socketsById[@(identifier)] || [self activeSocketCount]>=MaxConcurrentSockets){
        [self reject:request reason:@"NETWORK_SOCKET_BUSY"];return;
    }
    if(_sockets.count>=MaxConcurrentSockets*2){[self reject:request reason:@"NETWORK_BACKPRESSURE"];return;}
    [self trimEndedSockets];
    _lastSocket=identifier;
    EgretSocketJob *socket=[EgretSocketJob new];socket.identifier=identifier;socket.opening=request;socket.allowText=allowText;
    socket.sequence=1;socket.closeCode=1006;socket.messages=[NSMutableArray new];socket.closeRequests=[NSMutableArray new];socket.url=url;
    socket.task=[self makeWebSocketTask:url];if(!socket.task){[self reject:request reason:@"NETWORK_CONNECT_FAILED"];return;}
    // Delegate buffers no more than one extra byte beyond the 1 MiB frame ceiling.
    socket.task.maximumMessageSize=(NSInteger)(SocketLimit+1);
    _socketsById[@(identifier)]=socket;[_socketOrder addObject:@(identifier)];
    _sockets[@(socket.task.taskIdentifier)]=socket;
    __weak EgretNativeNetwork *weakSelf=self;
    _pending[@(request)]=[^{
        EgretNativeNetwork *owner=weakSelf;
        if(owner){
            [owner->_socketsById removeObjectForKey:@(identifier)];
            [owner->_socketOrder removeObject:@(identifier)];
            [owner releaseSocket:socket reason:@"NETWORK_CANCELED"];
        }
    } copy];
    __weak EgretSocketJob *weakSocket=socket;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,(int64_t)(Timeout*NSEC_PER_SEC)),dispatch_get_main_queue(), ^{
        EgretSocketJob *current=weakSocket;
        if(current.opening==request)[weakSelf releaseSocket:current reason:@"NETWORK_TIMEOUT"];
    });
    [socket.task resume];
}
- (void)offer:(EgretSocketJob *)socket {
    if(!socket.reader || (!socket.messages.count && !socket.ended && !socket.closing))return;
    uint32_t request=socket.reader;socket.reader=0;
    if(socket.messages.count) {
        // A canceled JS receive never consumes the head: only an explicit ACK does.
        id head=socket.messages[0];
        if([head isKindOfClass:NSString.class]) {
            socket.textOffered=YES;
            [self finish:request ok:YES text:json(@{@"done":@NO,@"sequence":@(socket.sequence),@"text":head,@"ackNext":@YES})];
        } else {
            [self finish:request ok:YES text:json(@{@"done":@NO,@"sequence":@(socket.sequence),
                @"body":[(NSData *)head base64EncodedStringWithOptions:0]})];
        }
    } else if(socket.failure) [self reject:request reason:socket.failure];
    else [self finish:request ok:YES text:json(@{@"done":@YES,@"code":@(socket.closeCode)})];
}
- (void)finishSender:(EgretSocketJob *)socket reason:(NSString *)reason {
    if(!socket.sender)return;
    uint32_t request=socket.sender;socket.sender=0;
    [self finish:request ok:reason==nil text:reason ?: @"null"];
}
- (void)finishClosers:(EgretSocketJob *)socket reason:(NSString *)reason {
    if(socket.explicitlyClosed){
        [_socketsById removeObjectForKey:@(socket.identifier)];
        [_socketOrder removeObject:@(socket.identifier)];
    }
    NSArray *requests=[socket.closeRequests copy];[socket.closeRequests removeAllObjects];
    for(NSNumber *request in requests)[self finish:request.unsignedIntValue ok:reason==nil text:reason ?: @"null"];
}
- (void)closeSocket:(EgretSocketJob *)socket request:(uint32_t)request {
    if(!socket.connected && !socket.closing){
        // No established protocol session to close gracefully.
        socket.explicitlyClosed=YES;
        [_socketsById removeObjectForKey:@(socket.identifier)];
        [_socketOrder removeObject:@(socket.identifier)];
        [self releaseSocket:socket reason:@"NETWORK_SOCKET_CLOSED"];
        [self finish:request ok:YES text:@"null"];return;
    }
    if(socket.closeRequests.count>=32){[self reject:request reason:@"NETWORK_BACKPRESSURE"];return;}
    [socket.closeRequests addObject:@(request)];
    __weak EgretSocketJob *weakSocket=socket;
    _pending[@(request)]=[^{[weakSocket.closeRequests removeObject:@(request)];} copy];
    if(socket.closing)return;
    socket.closing=YES;socket.explicitlyClosed=YES;socket.connected=NO;socket.failure=@"NETWORK_SOCKET_CLOSED";
    [socket.messages removeAllObjects];[self finishSender:socket reason:socket.failure];[self offer:socket];
    __weak EgretNativeNetwork *weakSelf=self;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,2*NSEC_PER_SEC),dispatch_get_main_queue(), ^{
        EgretSocketJob *current=weakSocket;
        if(current.closing && !current.ended)[weakSelf releaseSocket:current reason:@"NETWORK_CLOSE_TIMEOUT"];
    });
    // NSURLSession performs the actual I/O asynchronously; ordinary closure
    // waits for the protocol close callback rather than claiming cancel is success.
    [socket.task cancelWithCloseCode:NSURLSessionWebSocketCloseCodeNormalClosure reason:nil];
}
- (void)releaseSocket:(EgretSocketJob *)socket reason:(NSString *)reason {
    if(socket.ended && socket.failure && !socket.messages.count)return;
    // A queued terminal message can outlive its transport. Only an established
    // transport failure may drain admitted packets and accept their remaining ACKs.
    BOOL drain=socket.connected && !socket.closing && [reason isEqual:@"NETWORK_SOCKET_FAILED"];
    socket.ended=YES;socket.connected=NO;socket.closing=NO;socket.failure=reason;
    uint32_t open=socket.opening;socket.opening=0;
    if(open)[self reject:open reason:reason];
    if(!drain)[socket.messages removeAllObjects];
    [self finishSender:socket reason:reason];[self offer:socket];
    [self finishClosers:socket reason:reason];
    [socket.task cancel];
}
- (void)send:(uint32_t)request socket:(EgretSocketJob *)socket message:(NSURLSessionWebSocketMessage *)message {
    if(socket.ended || !socket.connected){[self reject:request reason:@"NETWORK_SOCKET_CLOSED"];return;}
    if(socket.sender){[self reject:request reason:@"NETWORK_BACKPRESSURE"];return;}
    socket.sender=request;
    __weak EgretNativeNetwork *weakSelf=self;
    [socket.task sendMessage:message completionHandler:^(NSError *error){
        dispatch_async(dispatch_get_main_queue(), ^{
            if(socket.sender==request)[weakSelf finishSender:socket reason:error ? @"NETWORK_SOCKET_FAILED" : nil];
        });
    }];
}
- (void)pump:(EgretSocketJob *)socket {
    if(socket.ended || socket.closing || !socket.connected || socket.receiving)return;
    socket.receiving=YES;
    __weak EgretNativeNetwork *weakSelf=self;
    [socket.task receiveMessageWithCompletionHandler:^(NSURLSessionWebSocketMessage *message,NSError *error){
        dispatch_async(dispatch_get_main_queue(), ^{
            EgretNativeNetwork *owner=weakSelf;socket.receiving=NO;
            if(!owner || socket.ended || socket.closing)return;
            if(error){
                NSInteger code=socket.task.closeCode;
                if(code>=1000 && code!=1006)[owner normalClose:socket code:code];
                else [owner releaseSocket:socket reason:@"NETWORK_SOCKET_FAILED"];
                return;
            }
            if(message.type==NSURLSessionWebSocketMessageTypeString){
                if(!socket.allowText || !message.string){
                    [owner releaseSocket:socket reason:@"NETWORK_BINARY_REQUIRED"];return;
                }
                NSData *utf8=[message.string dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];
                if(!utf8 || utf8.length>SocketTextLimit || socket.messages.count>=SocketQueueLimit){
                    [owner releaseSocket:socket reason:@"NETWORK_BACKPRESSURE"];return;
                }
                [socket.messages addObject:[message.string copy]];[owner offer:socket];[owner pump:socket];
                return;
            }
            if(message.type!=NSURLSessionWebSocketMessageTypeData || !message.data){
                [owner releaseSocket:socket reason:@"NETWORK_BINARY_REQUIRED"];return;
            }
            if(message.data.length>SocketLimit || socket.messages.count>=SocketQueueLimit){
                [owner releaseSocket:socket reason:@"NETWORK_BACKPRESSURE"];return;
            }
            [socket.messages addObject:[message.data copy]];[owner offer:socket];[owner pump:socket];
        });
    }];
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response
       newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))complete {
    // NSURLSession invokes this before a WebSocket redirect completes its handshake.
    // Returning nil never starts the redirected request, even if the target is also listed.
    complete(nil);
    EgretSocketJob *socket=_sockets[@(task.taskIdentifier)];
    if(socket && socket.task==task)[self releaseSocket:socket reason:@"NETWORK_WSS_REDIRECT_DENIED"];
}
- (void)URLSession:(NSURLSession *)session didReceiveChallenge:(NSURLAuthenticationChallenge *)challenge
       completionHandler:(void (^)(NSURLSessionAuthChallengeDisposition,NSURLCredential *))complete {
    // Only OS trust and normal TLS validation are permitted. No custom trust anchors or user credentials.
    BOOL server=[challenge.protectionSpace.authenticationMethod isEqual:NSURLAuthenticationMethodServerTrust];
    complete(server?NSURLSessionAuthChallengePerformDefaultHandling:NSURLSessionAuthChallengeCancelAuthenticationChallenge,nil);
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didReceiveChallenge:(NSURLAuthenticationChallenge *)challenge
       completionHandler:(void (^)(NSURLSessionAuthChallengeDisposition,NSURLCredential *))complete {
    [self URLSession:session didReceiveChallenge:challenge completionHandler:complete];
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveResponse:(NSURLResponse *)response
       completionHandler:(void (^)(NSURLSessionResponseDisposition))complete {
    EgretHTTPJob *job=_http[@(task.taskIdentifier)];
    if(!job || job.task!=task){complete(NSURLSessionResponseCancel);return;}
    NSHTTPURLResponse *http=[response isKindOfClass:NSHTTPURLResponse.class]?(NSHTTPURLResponse *)response:nil;
    BOOL empty=[job.method isEqual:@"HEAD"] || http.statusCode==204 || http.statusCode==304;
    if(!http || http.statusCode<100 || http.statusCode>599 || ![self endpoint:http.URL.absoluteString scheme:@"https"] ||
       ![http.URL isEqual:task.originalRequest.URL] || (!empty && http.expectedContentLength>(int64_t)HTTPLimit)){
        complete(NSURLSessionResponseCancel);[self failHTTP:job reason:@"NETWORK_HTTP_FAILED"];return;
    }
    job.response=http;complete(NSURLSessionResponseAllow);
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
    EgretHTTPJob *job=_http[@(task.taskIdentifier)];
    if(!job || job.task!=task)return;
    if([job.method isEqual:@"HEAD"] || job.response.statusCode==204 || job.response.statusCode==304)return;
    if(data.length>HTTPLimit-job.body.length){[self failHTTP:job reason:@"NETWORK_BACKPRESSURE"];return;}
    [job.body appendData:data];
}
// CFNetwork may describe the completed HTTP upgrade as either wss or the
// equivalent https request. Compare the same admitted authority/path/query;
// no redirect is permitted by the earlier task delegate.
- (BOOL)matchesSocketURL:(NSURL *)url socket:(EgretSocketJob *)socket {
    if(!url)return NO;
    NSURLComponents *components=[NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO];
    if([components.scheme isEqual:@"https"])components.scheme=@"wss";
    NSURL *normalized=[self endpoint:components.URL.absoluteString scheme:@"wss"];
    return normalized && [normalized isEqual:socket.url];
}
- (void)URLSession:(NSURLSession *)session webSocketTask:(NSURLSessionWebSocketTask *)task didOpenWithProtocol:(NSString *)protocol {
    EgretSocketJob *socket=_sockets[@(task.taskIdentifier)];
    if(!socket || socket.task!=task || socket.ended){[task cancel];return;}
    // The redirect delegate is the preventive check; this also detects a mismatched eventual URL.
    if(![self matchesSocketURL:task.currentRequest.URL socket:socket] ||
       ![self matchesSocketURL:task.originalRequest.URL socket:socket]){
        [self releaseSocket:socket reason:@"NETWORK_WSS_REDIRECT_DENIED"];return;
    }
    socket.connected=YES;uint32_t request=socket.opening;socket.opening=0;
    [self finish:request ok:YES text:@"null"];[self pump:socket];
}
- (void)normalClose:(EgretSocketJob *)socket code:(NSInteger)code {
    if(socket.ended)return;
    if(socket.opening){[self releaseSocket:socket reason:@"NETWORK_CONNECT_FAILED"];return;}
    BOOL wasClosing=socket.closing;
    socket.ended=YES;socket.connected=NO;socket.closing=NO;socket.closeCode=code;
    [self finishSender:socket reason:@"NETWORK_SOCKET_CLOSED"];[self offer:socket];
    if(wasClosing)[self finishClosers:socket reason:nil];
}
- (void)URLSession:(NSURLSession *)session webSocketTask:(NSURLSessionWebSocketTask *)task
       didCloseWithCode:(NSURLSessionWebSocketCloseCode)code reason:(NSData *)reason {
    EgretSocketJob *socket=_sockets[@(task.taskIdentifier)];
    if(socket && socket.task==task)[self normalClose:socket code:code];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    NSNumber *key=@(task.taskIdentifier);
    if(_retiringHTTP[key]==task){[_retiringHTTP removeObjectForKey:key];return;}
    EgretHTTPJob *job=_http[key];
    if(job && job.task==task){
        [_http removeObjectForKey:key];
        NSDictionary *fields=headers(job.response.allHeaderFields,responseFields(),YES);
        if(error || !job.response || !fields){[self reject:job.identifier reason:@"NETWORK_HTTP_FAILED"];return;}
        [self finish:job.identifier ok:YES text:json(@{@"status":@(job.response.statusCode),
            @"body":[job.body base64EncodedStringWithOptions:0],@"headers":fields})];return;
    }
    EgretSocketJob *socket=_sockets[key];
    if(socket && socket.task==task){
        [_sockets removeObjectForKey:key];
        if(!socket.ended){
            NSInteger code=socket.task.closeCode;
            if(!socket.opening && !socket.closing && code>=1000 && code!=1006)[self normalClose:socket code:code];
            else [self releaseSocket:socket reason:socket.opening?@"NETWORK_CONNECT_FAILED":@"NETWORK_SOCKET_FAILED"];
        }
    }
}
- (void)close {
    if(_closed)return;
    _closed=YES;
    // Detach every pending host identity before cancellation may reenter a completion.
    [_pending removeAllObjects];
    for(EgretHTTPJob *job in _http.allValues)[job.task cancel];
    for(EgretSocketJob *socket in _sockets.allValues){
        socket.ended=YES;socket.connected=NO;socket.closing=NO;socket.opening=socket.reader=socket.sender=0;
        [socket.closeRequests removeAllObjects];
        [socket.messages removeAllObjects];[socket.task cancel];
    }
    [_http removeAllObjects];[_retiringHTTP removeAllObjects];[_sockets removeAllObjects];[_socketsById removeAllObjects];[_socketOrder removeAllObjects];
    [_transport invalidateAndCancel];_transport=nil;
}
@end
