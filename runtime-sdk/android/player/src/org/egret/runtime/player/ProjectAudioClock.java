// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

/** The place in its sound that a MediaPlayer is heard at. The player tells it now and then, and the clock goes on from there. */
final class ProjectAudioClock {
    private final boolean loop;
    /** Seconds of the sound, or 0 before they are known. */
    private double length;
    private double rate = 1, mark, answer = -1;
    private long since;
    private boolean running;

    ProjectAudioClock(boolean loop) { this.loop = loop; }

    boolean running() { return running; }
    double rate() { return rate; }
    void length(double seconds) { length = seconds; }

    void rate(double value, long now) {
        if (running) set(place(now), true, now);
        rate = value;
    }

    /** Goes on from a place, or stays there. */
    void set(double place, boolean goesOn, long now) {
        mark = place;
        since = now;
        running = goesOn;
    }

    /**
     * Sets the clock to what the player answers, unless it is silent between two rounds of a loop. It answers then as it
     * did the last time, and the clock is set to the beginning. Tells whether the answer was one.
     */
    boolean hear(double place, boolean goesOn, long now) {
        boolean between = loop && place == answer && length > 0 && reached(now) >= length;
        answer = place;
        set(between ? length : place, goesOn, now);
        return !between;
    }

    double place(long now) {
        double at = reached(now);
        if (!(length > 0)) return at;
        return loop ? at % length : Math.min(at, length);
    }

    private double reached(long now) { return mark + (running ? (now - since) / 1e9 * rate : 0); }
}
