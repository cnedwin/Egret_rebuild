// SPDX-License-Identifier: Apache-2.0
#import "app/SubmissionProfile.h"

int main(void) {
    @autoreleasepool {
        EgretSubmissionProfile *profile = [EgretSubmissionProfile new];
        // Background before startup, then two transitions with no submission
        // between them. Only a real gap splits a measured interval.
        [profile pause];
        [profile pause];
        [profile submittedAtRate:60];
        [profile submittedAtRate:60];
        [profile pause];
        [profile pause];
        [profile submittedAtRate:30];
        [profile submittedAtRate:30];
        if (![[profile valueForKey:@"interruptions"] isEqual:@1] ||
            ![[profile valueForKey:@"frames"] isEqual:@4] ||
            ![[profile valueForKey:@"intervals"] isEqual:@2]) return 1;
        return 0;
    }
}
