// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

/** Main-thread pacing uses real vsync timestamps, not synthetic game ticks. */
final class PlayerFramePacer {
    static final int RATE_60=1, RATE_90=2, RATE_120=4;
    static final int THERMAL_MODERATE=2;
    private static final int IDLE_FRAMES=24, THERMAL_RECOVERY_FRAMES=60;
    private final boolean adaptive;
    private int targetRate, rates, idle, switches, thermalStatus=-1, thermalRecovery;
    private boolean haveDisplay, samplePending, idleMode, thermalLimited;
    private int displayLimit;
    private long period,tolerance,next=Long.MIN_VALUE,last=Long.MIN_VALUE;

    static boolean supports(int rate){return rate==30||rate==60||rate==90||rate==120;}
    PlayerFramePacer(int rate){this(rate,false);}
    PlayerFramePacer(int rate, boolean adaptive){
        if(rate!=0&&!supports(rate)||adaptive&&rate!=0)throw new IllegalArgumentException("Unsupported native frame rate");
        this.adaptive=adaptive;
        targetRate=adaptive?60:rate;
        setPeriod();
    }
    boolean isAdaptive(){return adaptive;}
    int targetRate(){return targetRate;}
    int switches(){return switches;}
    int thermalStatus(){return thermalStatus;}

    // Use the active mode only to bound an existing intent. Neither a fast
    // display nor a slow callback establishes a new game target.
    void displayRate(float hz){
        displayLimit=hz>=118?120:hz>=88?90:hz>=58?60:hz>=28?30:0;
    }
    static int thermalClass(int status){
        return status<0||status>6 ? 0 : status<THERMAL_MODERATE ? 1 : status==THERMAL_MODERATE ? 2 : 3;
    }
    int worldFrameStatus(){
        int target=displayLimit>0?Math.min(displayLimit,targetRate):targetRate;
        return target|(thermalClass(thermalStatus)<<8);
    }

    private void setPeriod(){
        period=targetRate==0?0:Math.round(1e9/targetRate);
        tolerance=Math.min(period/8,500_000);
    }
    private int highest(){return (rates&RATE_120)!=0?120:(rates&RATE_90)!=0?90:60;}
    private void resetDeadline(){
        next=last=Long.MIN_VALUE;samplePending=false;
    }
    private void change(int rate){
        if(rate==targetRate)return;
        targetRate=rate;switches++;setPeriod();resetDeadline();
    }
    private void applyAdaptiveRate(){
        if(adaptive)change(thermalLimited||idleMode?60:highest());
    }

    void displayRates(int mask){displayRates(mask,0);}
    void displayRates(int mask,float activeHz){
        if(!adaptive)return;
        displayRate(activeHz);
        // An active rate is a display opportunity, not a promise to finish
        // every deadline. Measured host lateness alone cannot justify removing
        // those opportunities (especially on a 60/120-only display).
        int supported=(mask&(RATE_60|RATE_90|RATE_120))|RATE_60;
        if(haveDisplay&&supported==rates)return;
        rates=supported;haveDisplay=true;
        applyAdaptiveRate();
    }
    void thermalStatus(int status){
        if(!adaptive||status==thermalStatus)return;
        thermalStatus=status;thermalRecovery=0;
        if(status>=THERMAL_MODERATE)thermalLimited=true;
        else if(status<0)thermalLimited=false; // Unknown is not a measured thermal limit.
        applyAdaptiveRate();
    }
    private void observeThermalRecovery(){
        if(!thermalLimited||thermalStatus<0||thermalStatus>=THERMAL_MODERATE)return;
        // Avoid flapping at the thermal boundary; only actual admitted
        // captures after the OS reports recovery count toward release.
        if(++thermalRecovery>=THERMAL_RECOVERY_FRAMES){
            thermalLimited=false;thermalRecovery=0;
        }
    }
    void reset(){
        resetDeadline();
        idle=thermalRecovery=0;idleMode=false;
        applyAdaptiveRate();
    }
    boolean admit(long vsyncNs){
        if(period==0)return true;
        // A late renderer never receives multiple catch-up submissions after resuming.
        if(next==Long.MIN_VALUE||vsyncNs<last||vsyncNs-next>=period){
            last=vsyncNs;next=vsyncNs+period;markAccepted();return true;
        }
        last=vsyncNs;
        if(vsyncNs<next-tolerance)return false;
        next+=period;markAccepted();return true;
    }
    private void markAccepted(){if(adaptive)samplePending=true;}

    /** A failed or retired submission did not establish a completion sample. */
    void discard(){
        samplePending=false;
        idle=thermalRecovery=0;idleMode=false;
        applyAdaptiveRate();
    }
    /** Submitted means host completion, not GPU execution or actual display presentation. */
    void complete(long serviceNs){
        if(!adaptive||!samplePending||serviceNs<0)return;
        samplePending=false;idle=0;idleMode=false;
        observeThermalRecovery();
        // A changed frame must promptly wake the active cadence, even when
        // its measured service time exceeds a single high-rate vsync interval.
        applyAdaptiveRate();
    }
    /** A byte-identical full 2D image may keep its last buffer; simulation still ran. */
    void unchanged(){
        if(!adaptive||!samplePending)return;
        samplePending=false;
        if(!idleMode&&++idle>=IDLE_FRAMES)idleMode=true;
        observeThermalRecovery();
        applyAdaptiveRate();
    }
}
