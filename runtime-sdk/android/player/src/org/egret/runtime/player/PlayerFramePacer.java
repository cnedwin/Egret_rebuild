// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

/** Main-thread pacing uses real vsync timestamps, not synthetic game ticks. */
final class PlayerFramePacer {
    static final int RATE_60=1, RATE_90=2, RATE_120=4;
    private static final int IDLE_FRAMES=24, WARM=2, HOT=3;
    private static final long RECOVERY_NS=15_000_000_000L;
    private final boolean adaptive;
    private final int configuredRate;
    private int targetRate, rates, idle, switches, thermalStatus=-1, pressure;
    private boolean haveDisplay, samplePending, idleMode;
    private long coolSince=Long.MIN_VALUE, lastCoolVsync;
    private int displayLimit, displayFastest;
    private long period,tolerance,next=Long.MIN_VALUE,last=Long.MIN_VALUE;

    static boolean supports(int rate){return rate==30||rate==60||rate==90||rate==120;}
    PlayerFramePacer(int rate){this(rate,false);}
    PlayerFramePacer(int rate, boolean adaptive){
        if(rate!=0&&!supports(rate)||adaptive&&rate!=0)throw new IllegalArgumentException("Unsupported native frame rate");
        configuredRate=rate;
        this.adaptive=adaptive;
        targetRate=adaptive?60:rate;
        setPeriod();
    }
    boolean isAdaptive(){return adaptive;}
    int targetRate(){return targetRate;}
    int switches(){return switches;}
    int thermalStatus(){return thermalStatus;}
    int effectiveThermalClass(){return pressure;}

    void displayRate(float hz){displayRate(hz,0);}
    // An active display bounds the quality budget. Only legacy sessions
    // without an authored target use its fastest mode to select a thermal
    // ceiling. The active rate cannot: Android lowers it by itself, also
    // because a ceiling already holds the game at 60, and would halve it again.
    void displayRate(float hz,int mask){
        displayLimit=hz>=118?120:hz>=88?90:hz>=58?60:hz>=28?30:0;
        displayFastest=Math.max(displayLimit,(mask&RATE_120)!=0?120:(mask&RATE_90)!=0?90:0);
        if(!adaptive&&configuredRate==0&&pressure==WARM)applyRate();
    }
    static int thermalClass(int status){
        // Android reports NONE, LIGHT/MODERATE and SEVERE through SHUTDOWN.
        return status<0||status>6 ? 0 : status==0 ? 1 : status<=2 ? WARM : HOT;
    }
    int worldFrameStatus(){
        int target=displayLimit>0?Math.min(displayLimit,targetRate):targetRate;
        return target|(pressure<<8);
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
    private void applyRate(){
        int intent=adaptive?highest():configuredRate;
        int target=idleMode?60:intent;
        if(pressure>=WARM){
            int base=intent==0?displayFastest:intent;
            int cap=pressure==HOT||base<=60?30:60;
            target=target==0?cap:Math.min(target,cap);
        }
        change(target);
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
        applyRate();
    }
    void thermalStatus(int status){
        if(status==thermalStatus)return;
        int observed=thermalClass(status);
        if(observed!=thermalClass(thermalStatus))coolSince=Long.MIN_VALUE;
        thermalStatus=observed==0?-1:status;
        // An unavailable sample cannot lift an existing cap or start one.
        if(observed>=pressure||pressure<WARM){
            pressure=observed;
            applyRate();
        }
    }
    private void observeThermalRecovery(long vsyncNs){
        int observed=thermalClass(thermalStatus);
        if(observed==0||observed>=pressure)return;
        // Count foreground display time independently of the throttled FPS.
        // A stalled callback can release at most one step.
        if(coolSince==Long.MIN_VALUE||vsyncNs<lastCoolVsync)coolSince=vsyncNs;
        lastCoolVsync=vsyncNs;
        if(vsyncNs-coolSince>=RECOVERY_NS){
            pressure--;
            coolSince=vsyncNs;
            applyRate();
        }
    }
    void reset(){
        resetDeadline();
        idle=0;idleMode=false;coolSince=Long.MIN_VALUE;
        applyRate();
    }
    boolean admit(long vsyncNs){
        if(pressure>=WARM)observeThermalRecovery(vsyncNs);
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
        // A deferred frame can still be in the same foreground interval.
        samplePending=false;
        idle=0;idleMode=false;
        applyRate();
    }
    /** Submitted means host completion, not GPU execution or actual display presentation. */
    void complete(long serviceNs){
        if(!adaptive||!samplePending||serviceNs<0)return;
        samplePending=false;idle=0;idleMode=false;
        // A changed frame must promptly wake the active cadence, even when
        // its measured service time exceeds a single high-rate vsync interval.
        applyRate();
    }
    /** A byte-identical full 2D image may keep its last buffer; simulation still ran. */
    void unchanged(){
        if(!adaptive||!samplePending)return;
        samplePending=false;
        if(!idleMode&&++idle>=IDLE_FRAMES)idleMode=true;
        applyRate();
    }
}
