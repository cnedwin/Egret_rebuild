// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

/** Verifies where a sound of a MediaPlayer is said to be, with the answers that a player gives. */
public final class ProjectAudioClockTest {
    private static void at(double expected, double actual, String reason) {
        if (Math.abs(expected - actual) > 1e-6) throw new AssertionError(reason + ": " + actual + ", not " + expected);
    }

    private static void check(boolean value, String reason) {
        if (!value) throw new AssertionError(reason);
    }

    private static long s(double seconds) { return Math.round(seconds * 1e9); }

    public static void main(String[] args) {
        ProjectAudioClock once = new ProjectAudioClock(false);
        once.set(2, false, s(5));
        at(2, once.place(s(9)), "A sound that is held should stay in its place");
        once.length(4);
        once.set(2, true, s(10));
        at(3, once.place(s(11)), "A sound should go on with the time");
        once.rate(2, s(11));
        at(3.5, once.place(s(11.25)), "A new speed should count from where it was set");
        at(4, once.place(s(20)), "A sound should end where it is over");
        check(once.hear(3.75, true, s(11.5)) && once.hear(3.75, false, s(12)), "A player that stands still was not believed");
        at(3.75, once.place(s(13)), "What the player answers should count");

        // A loop of two seconds whose player is silent for a tenth of a second between two rounds.
        ProjectAudioClock loop = new ProjectAudioClock(true);
        loop.length(2);
        loop.set(0, true, 0);
        check(loop.hear(.9, true, s(1)), "The place of a loop was not believed");
        at(.1, loop.place(s(2.2)), "A loop should begin again after its end");
        // The player answers as it did a second ago: it has not begun again yet.
        check(!loop.hear(.9, true, s(2.15)), "An old answer was taken for a new one");
        at(0, loop.place(s(2.15)), "Between two rounds a loop is at its beginning");
        check(!loop.hear(.9, false, s(2.18)), "The same answer was believed the second time");
        at(0, loop.place(s(9)), "A loop that is held between two rounds should stay at its beginning");
        loop.set(loop.place(s(9)), true, s(9));
        check(loop.hear(.3, true, s(9.4)), "The place of the next round was not believed");
        at(1.3, loop.place(s(10.4)), "A loop should go on from what its player answers");
        // One that is late to begin stands still too, and is not at the end of its round.
        check(loop.hear(.3, true, s(9.5)), "A player that is late was taken for one between two rounds");
        at(.3, loop.place(s(9.5)), "A player that is late should be waited for");
        System.out.println("ProjectAudioClockTest passed");
    }
}
