// SPDX-License-Identifier: Apache-2.0
#pragma once
// Included only in Simulator and inspectable developer builds. These are
// successful CPU submissions. Display presentation and GPU completion differ.
#import <Foundation/Foundation.h>
#import <mach/mach.h>
#import <QuartzCore/QuartzCore.h>

@interface EgretSubmissionProfile : NSObject
- (void)submittedAtRate:(NSInteger)target;
- (void)pause;
@end

@implementation EgretSubmissionProfile {
    NSUInteger _bins[1002], _intervals, _frames, _windows, _interruptions;
    double _previous, _elapsed, _lastReport, _worst;
    dispatch_queue_t _writer;
    dispatch_semaphore_t _available;
    NSURL *_file;
}
- (instancetype)init {
    if ((self=[super init])) {
        NSURL *docs=[NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
        _file=[docs URLByAppendingPathComponent:@"egret-submissions.json"];
        _writer=dispatch_queue_create("org.egret.ios.profile", DISPATCH_QUEUE_SERIAL);
        _available=dispatch_semaphore_create(1);
    }
    return self;
}
- (void)pause {
    if (!_previous) return;
    _previous=0;
    _interruptions++;
}
- (NSUInteger)percentile:(NSUInteger)percent {
    NSUInteger rank=(_intervals*percent+99)/100;
    for (NSUInteger i=0; i<1001; i++) {
        if (_bins[i]>=rank) return i;
        rank-=_bins[i];
    }
    return 1001; // Overflow bin for intervals longer than one second.
}
- (void)submittedAtRate:(NSInteger)target {
    if (_windows>=360) return;
    double now=CACurrentMediaTime();
    _frames++;
    if (_previous>0) {
        double delta=now-_previous;
        _elapsed+=delta;
        _worst=MAX(_worst,delta*1000);
        _bins[(NSUInteger)MIN(ceil(delta*1000),1001)]++;
        _intervals++;
    }
    _previous=now;
    if (_elapsed-_lastReport<10 || dispatch_semaphore_wait(_available,DISPATCH_TIME_NOW)) return;
    _windows++;
    _lastReport=_elapsed;
    task_vm_info_data_t memory={0};
    mach_msg_type_number_t count=TASK_VM_INFO_COUNT;
    BOOL measured=task_info(mach_task_self(),TASK_VM_INFO,(task_info_t)&memory,&count)==KERN_SUCCESS &&
                  count>=TASK_VM_INFO_REV1_COUNT;
    NSDictionary *row=@{@"schemaVersion":@1,@"pid":@(NSProcessInfo.processInfo.processIdentifier),
        @"window":@(_windows),@"frames":@(_frames),@"intervals":@(_intervals),
        @"activeSeconds":@(_elapsed),@"submissionsPerSecond":@(_intervals/_elapsed),
        @"p50Ms":@([self percentile:50]),@"p95Ms":@([self percentile:95]),@"p99Ms":@([self percentile:99]),
        @"maxMs":@(_worst),@"targetHz":@(target),@"interruptions":@(_interruptions),
        @"thermalState":@(NSProcessInfo.processInfo.thermalState),
        @"footprintBytes":measured ? @(memory.phys_footprint) : NSNull.null};
    // Keep one bounded atomic snapshot and at most one pending write.
    dispatch_async(_writer,^{
        NSData *data=[NSJSONSerialization dataWithJSONObject:row options:0 error:nil];
        [data writeToURL:self->_file options:NSDataWritingAtomic error:nil];
        dispatch_semaphore_signal(self->_available);
    });
}
@end
