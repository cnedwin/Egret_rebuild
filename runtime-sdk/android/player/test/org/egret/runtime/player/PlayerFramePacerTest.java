// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

/** Uses display timestamps, not sleep or a synthetic game clock. */
public final class PlayerFramePacerTest {
    private static void check(boolean ok, String message) {
        if (!ok) throw new AssertionError(message);
    }
    private static void rate(int screenHz, int requested, int expected) {
        PlayerFramePacer pacer = new PlayerFramePacer(requested);
        int frames = 0;
        for (int i=0; i<screenHz*10; i++) {
            long time=Math.round(i*1e9/screenHz);
            if (pacer.admit(time)) frames++;
        }
        check(Math.abs(frames-expected)<=1, screenHz+" / "+requested+" saw "+frames);
    }
    private static void thermalRate(int requested, int displayHz, int status, int expected) {
        PlayerFramePacer pacer = new PlayerFramePacer(requested);
        pacer.displayRate(displayHz);
        pacer.thermalStatus(status);
        check(pacer.targetRate()==expected,"wrong thermal cap for "+requested+" at "+displayHz+" Hz, status "+status);
        int pressure=status>=3?3:2;
        check(pacer.worldFrameStatus()==pressure*256+Math.min(expected,displayHz),"bridge and admission disagree");
        int frames=0;
        for(int i=0;i<displayHz*5;i++){
            if(pacer.admit(Math.round(i*1e9/displayHz)))frames++;
        }
        check(Math.abs(frames-Math.min(expected,displayHz)*5)<=1,"thermal cap must change actual admissions");
        pacer.thermalStatus(0);
        pacer.admit(5_000_000_000L);
        pacer.admit(20_000_000_000L);
        if(pressure==3)pacer.admit(35_000_000_000L);
        check(pacer.targetRate()==requested,"release must restore the configured rate, including zero");
        check(pacer.worldFrameStatus()==256+Math.min(requested,displayHz),"bridge must restore the original budget");
    }
    private static void thermalRecovery() {
        final long second=1_000_000_000L;
        PlayerFramePacer pacer=new PlayerFramePacer(120);
        pacer.thermalStatus(5);
        check(pacer.worldFrameStatus()==3*256+30,"severe heat takes effect before admission");
        pacer.thermalStatus(0);
        pacer.admit(0);
        pacer.admit(15*second-1);
        check(pacer.worldFrameStatus()==3*256+30,"need a full cool interval");
        pacer.admit(15*second);
        check(pacer.worldFrameStatus()==2*256+60,"recover just one tier at the exact boundary");
        pacer.admit(30*second-1);
        check(pacer.worldFrameStatus()==2*256+60,"no early full recovery");
        pacer.admit(30*second);
        check(pacer.worldFrameStatus()==256+120,"second cool interval restores full rate");

        pacer.thermalStatus(2);
        pacer.thermalStatus(0);
        pacer.admit(31*second);
        pacer.admit(45*second);
        pacer.thermalStatus(1);
        pacer.thermalStatus(0);
        pacer.admit(46*second);
        check(pacer.targetRate()==60,"brief reheating cancels pending recovery");
        pacer.reset();
        pacer.admit(90*second);
        check(pacer.targetRate()==60,"time in background does not count");
        pacer.admit(104*second);
        pacer.admit(100*second);
        pacer.admit(105*second);
        check(pacer.targetRate()==60,"clock rollback restarts the interval");

        pacer.thermalStatus(-1);
        pacer.admit(200*second);
        check(pacer.thermalStatus()==-1&&pacer.worldFrameStatus()==2*256+60,"unknown cannot clear measured heat");
        pacer.thermalStatus(0);
        pacer.admit(201*second);
        pacer.thermalStatus(0);
        for(int t=202;t<216;t++){
            pacer.admit(t*second);
            pacer.discard(); // e.g. a deferred layer frame, still in the foreground.
        }
        pacer.admit(216*second);
        check(pacer.targetRate()==120,"repeated readings and deferred draws do not restart the timer");
        pacer.thermalStatus(7);
        check(pacer.worldFrameStatus()==120,"unknown future readings cannot fabricate heat");

        pacer.thermalStatus(3);
        pacer.thermalStatus(2);
        pacer.admit(217*second);
        pacer.admit(300*second);
        pacer.admit(350*second);
        check(pacer.worldFrameStatus()==2*256+60,"never recover above the observed limit");

        PlayerFramePacer idle=new PlayerFramePacer(0,true);
        idle.displayRates(PlayerFramePacer.RATE_120,120);
        idle.thermalStatus(1);
        idle.thermalStatus(0);
        for(int i=0;i<24;i++){
            check(idle.admit(i*20_000_000L),"idle sample");
            idle.unchanged();
        }
        check(idle.thermalStatus()==0&&idle.effectiveThermalClass()==2,"distinguish cooling from observed status");
        check(idle.admit(15*second),"cooling while idle");
        idle.unchanged();
        check(idle.worldFrameStatus()==256+60,"release pressure without waking an idle surface");
        check(idle.admit(16*second),"wake after recovery");
        idle.complete(1);
        check(idle.worldFrameStatus()==256+120,"changed frame restores the cooled active target");
    }
    public static void main(String[] args) {
        thermalRecovery();
        for(int hz:new int[]{60,90,120}){
            for(int requested:new int[]{0,30,60,90,120}){
                int warm=(requested==0?hz:requested)>60?60:30;
                for(int status=1;status<=6;status++)thermalRate(requested,hz,status,status<=2?warm:30);
            }
        }
        for (int refresh : new int[]{60,90,120}) {
            for (int request : new int[]{0,30,60,90,120}) {
                rate(refresh,request,(request==0?refresh:Math.min(refresh,request))*10);
            }
        }
        PlayerFramePacer pacer=new PlayerFramePacer(30);
        check(pacer.admit(1),"first frame");
        check(!pacer.admit(8_333_334),"too soon");
        check(pacer.admit(700_000_000),"resume after stall");
        check(!pacer.admit(708_333_334),"no catch-up burst");
        pacer.reset();check(pacer.admit(710_000_000),"new surface starts immediately");
        PlayerFramePacer adaptive = new PlayerFramePacer(0, true);
        adaptive.displayRates(PlayerFramePacer.RATE_60 | PlayerFramePacer.RATE_120);
        check(adaptive.targetRate()==120,"fast display begins high");
        long clock=0;
        // Missed high-rate deadlines do not prove that removing display
        // opportunities helps. Keep the highest available active rate.
        for(int i=0;i<48;i++){
            check(adaptive.admit(clock),"high-rate admission at an actual late callback");
            adaptive.complete(10_000_000);
            clock+=16_666_667;
        }
        check(adaptive.targetRate()==120,"late active workload must keep high-rate opportunities");
        for(int i=0;i<24;i++){
            check(adaptive.admit(clock),"identical capture admission");
            adaptive.unchanged();
            clock+=16_666_667;
        }
        check(adaptive.targetRate()==60,"sustained identical opaque captures may lower the hint");
        check(adaptive.admit(clock),"idle changed-frame admission");
        adaptive.complete(12_000_000);
        clock+=16_666_667;
        check(adaptive.targetRate()==120,"first changed active draw immediately restores high rate");

        adaptive.thermalStatus(2);
        check(adaptive.targetRate()==60,"thermal moderate immediately caps adaptive policy");
        for(int i=0;i<80;i++){
            check(adaptive.admit(clock),"thermal-constrained admission");
            adaptive.complete(2_000_000);
            clock+=16_666_667;
        }
        check(adaptive.targetRate()==60,"fast draws cannot override measured moderate thermals");
        adaptive.thermalStatus(0);
        check(adaptive.targetRate()==60,"confirmed thermal recovery has hysteresis");
        for(int i=0;i<900;i++){
            check(adaptive.admit(clock),"thermal recovery admission");
            adaptive.complete(2_000_000);
            clock+=16_666_667;
        }
        check(adaptive.targetRate()==60,"short recovery cannot release the cap");
        check(adaptive.admit(clock),"final thermal recovery admission");
        adaptive.complete(2_000_000);
        clock+=16_666_667;
        check(adaptive.targetRate()==120,"sustained cool status releases active cap");

        adaptive.displayRates(PlayerFramePacer.RATE_60 | PlayerFramePacer.RATE_90);
        check(adaptive.targetRate()==90,"active display mode change admits supported 90 Hz");
        adaptive.displayRates(PlayerFramePacer.RATE_60);
        check(adaptive.targetRate()==60,"folding to a slower display cannot request 120");
        adaptive.displayRates(PlayerFramePacer.RATE_60 | PlayerFramePacer.RATE_120);
        check(adaptive.targetRate()==120,"returning to high-rate active display restores opportunities");
        for(int i=0;i<24;i++){
            check(adaptive.admit(clock),"identical capture after display change");
            adaptive.unchanged();
            clock+=16_666_667;
        }
        check(adaptive.targetRate()==60,"static idle mode is re-entered after sustained identical captures");
        adaptive.reset();
        check(adaptive.targetRate()==120,"a resumed surface begins active rather than inheriting idle hint");
        PlayerFramePacer display=new PlayerFramePacer(0);
        display.thermalStatus(-1);
        check(display.worldFrameStatus()==0,"no frame intent, no fabricated thermal signal");
        display.thermalStatus(1);
        check(display.targetRate()==30,"warm legacy sessions without a display use a conservative limit");
        display.displayRate(119.9f);
        check(display.worldFrameStatus()==2*256+60,"legacy sessions follow active refresh under heat");
        display.displayRate(59.94f);
        check(display.worldFrameStatus()==2*256+30,"slower legacy displays get the lower limit");
        final int modes=PlayerFramePacer.RATE_60|PlayerFramePacer.RATE_120;
        display.displayRate(119.9f,modes);
        check(display.targetRate()==60,"a fast display keeps 60 under heat");
        // Android turns a display down when the game shows 60 frames and nobody touches the screen.
        display.displayRate(59.94f,modes);
        check(display.worldFrameStatus()==2*256+60,"a fast display that rests at 60 must not halve the game again");
        display.displayRate(29.97f,modes);
        check(display.targetRate()==60&&display.worldFrameStatus()==2*256+30,"the active rate still bounds the quality budget");
        display.displayRate(59.94f,PlayerFramePacer.RATE_60);
        check(display.targetRate()==30,"a display without a faster mode gets the lower limit");
        for(int target:new int[]{30,60,90,120}){
            PlayerFramePacer capped=new PlayerFramePacer(target);
            capped.displayRate(120);
            check(capped.worldFrameStatus()==target,"a fast display cannot elevate a fixed request");
            capped.displayRate(59.94f);
            check(capped.worldFrameStatus()==Math.min(60,target),"slow display limits quality budget");
            check(capped.targetRate()==target,"quality observation must not rewrite the pacer");
        }
        adaptive.thermalStatus(-1);
        adaptive.displayRates(PlayerFramePacer.RATE_120,60);
        check(adaptive.worldFrameStatus()==60,"active refresh limits the reported intent");
        adaptive.displayRates(PlayerFramePacer.RATE_120,119.98f);
        check(adaptive.worldFrameStatus()==120,"active rate changes even with the same available modes");
        adaptive.thermalStatus(2);
        check(adaptive.worldFrameStatus()==2*256+60,"moderate heat caps the active request");
        adaptive.thermalStatus(5);
        check(adaptive.worldFrameStatus()==3*256+30,"emergency heat uses the highest pressure class");
        adaptive.thermalStatus(1);
        check(adaptive.worldFrameStatus()==3*256+30,"quality protection persists with the cadence limit");
        adaptive.displayRates(PlayerFramePacer.RATE_60,60);
        adaptive.reset();
        check(adaptive.targetRate()==30,"mode changes and surface reset cannot clear thermal pressure");
        adaptive.displayRates(PlayerFramePacer.RATE_120,120);
        check(adaptive.admit(clock),"first severe frame");
        adaptive.complete(1);
        check(adaptive.targetRate()==30,"active draws cannot lift the cap");
        check(PlayerFramePacer.thermalClass(7)==0,"unknown future statuses are not interpreted");
        System.out.println("Native display deadline, frame cap and thermal bridge passed.");
    }
}
