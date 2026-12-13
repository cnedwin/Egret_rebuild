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
    public static void main(String[] args) {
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
        check(adaptive.targetRate()==60,"confirmed thermal recovery has brief hysteresis");
        for(int i=0;i<59;i++){
            check(adaptive.admit(clock),"thermal recovery admission");
            adaptive.complete(2_000_000);
            clock+=16_666_667;
        }
        check(adaptive.targetRate()==60,"do not release thermal cap on the first cool frame");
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
        adaptive.thermalStatus(2);
        adaptive.thermalStatus(-1);
        check(adaptive.targetRate()==120,"unknown thermal status is not fabricated moderate pressure");
        PlayerFramePacer fixed=new PlayerFramePacer(90);
        fixed.displayRates(PlayerFramePacer.RATE_60);
        fixed.thermalStatus(5);
        check(fixed.targetRate()==90,"explicit legacy cap must not be rewritten");
        PlayerFramePacer display=new PlayerFramePacer(0);
        display.thermalStatus(5);check(display.targetRate()==0,"legacy display pacing remains unchanged");
        check(display.worldFrameStatus()==0,"no frame intent, no fabricated thermal signal");
        for(int target:new int[]{30,60,90,120}){
            PlayerFramePacer capped=new PlayerFramePacer(target);
            capped.displayRate(120);
            check(capped.worldFrameStatus()==target,"a fast display cannot elevate a fixed request");
            capped.displayRate(59.94f);
            check(capped.worldFrameStatus()==Math.min(60,target),"slow display limits quality budget");
            check(capped.targetRate()==target,"quality observation must not rewrite the pacer");
        }
        adaptive.displayRates(PlayerFramePacer.RATE_120,60);
        check(adaptive.worldFrameStatus()==60,"active refresh limits the reported intent");
        adaptive.displayRates(PlayerFramePacer.RATE_120,119.98f);
        check(adaptive.worldFrameStatus()==120,"active rate changes even with the same available modes");
        adaptive.thermalStatus(2);
        check(adaptive.worldFrameStatus()==2*256+60,"moderate heat caps the active request");
        adaptive.thermalStatus(5);
        check(adaptive.worldFrameStatus()==3*256+60,"emergency heat uses the highest pressure class");
        adaptive.thermalStatus(1);
        check(adaptive.worldFrameStatus()==256+60,"cool reading precedes the pacer's recovery");
        adaptive.thermalStatus(-1);
        check(adaptive.worldFrameStatus()==120,"unavailable readings release the heat flag");
        check(PlayerFramePacer.thermalClass(7)==0,"unknown future statuses are not interpreted");
        System.out.println("Native display deadline, frame cap and thermal bridge passed.");
    }
}
