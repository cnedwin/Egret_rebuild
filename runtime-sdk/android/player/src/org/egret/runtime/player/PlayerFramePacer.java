// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

/** Main-thread deadline driven by actual display timestamps, not simulated ticks. */
final class PlayerFramePacer {
    private final long period, tolerance;
    private long next=Long.MIN_VALUE, last=Long.MIN_VALUE;
    static boolean supports(int rate) {return rate==30||rate==60||rate==90||rate==120;}
    PlayerFramePacer(int rate) {
        if (rate!=0 && !supports(rate)) throw new IllegalArgumentException("Unsupported native frame rate");
        period=rate==0?0:Math.round(1e9/rate);
        tolerance=Math.min(period/8,500_000);
    }
    void reset() { next=last=Long.MIN_VALUE; }
    boolean admit(long vsyncNs) {
        if (period==0) return true;
        // A late renderer never receives multiple catch-up submissions after resuming.
        if (next==Long.MIN_VALUE || vsyncNs<last || vsyncNs-next>=period) {
            last=vsyncNs;next=vsyncNs+period;return true;
        }
        last=vsyncNs;
        if (vsyncNs<next-tolerance) return false;
        next+=period;
        return true;
    }
}
