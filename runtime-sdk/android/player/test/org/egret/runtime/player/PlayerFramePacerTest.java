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
        System.out.println("Native display deadline and frame cap passed.");
    }
}
