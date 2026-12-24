// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.util.ArrayList;
import java.util.List;

/**
 * Where the phone is, for a game that asks. The system asks the user at the first question of a session, and once: a
 * refusal holds until the user allows it in the settings. The phone looks for its place from the first question to the last.
 */
final class ProjectLocation {
    /** The codes of an error in a page. */
    private static final int DENIED = 1, UNAVAILABLE = 2;
    /** A source of worse places is heard again when the better one has said nothing for this long. */
    private static final long SILENCE_MS = 10000;

    /** What the phone does for this. */
    interface Source {
        boolean isAllowed();
        /**
         * Shows the question of the system, which covers the game until the user has answered. Android need not show one
         * that was refused for good, so the phone also calls `answered` when it has had the time to cover the game.
         */
        void askUser();
        /** Looks for the place from now on. False: every way to find it is turned off, and one may be turned on later. */
        boolean start(boolean exact);
        void stop();
    }

    private final Source source;
    private final SenseFeed feed = new SenseFeed();
    private final List<ProjectHostServices.Reply> asking = new ArrayList<>();
    private boolean foreground, isAsked, isRefused, isWanted, isExact, isOpen, isOff;
    private Object finder;
    private float accuracy;
    private long told;

    ProjectLocation(Source source) { this.source = source; }

    /** Answers whether the game may know the place, after the user was asked where needed. */
    Runnable permission(ProjectHostServices.Reply reply) {
        if (isRefused || source.isAllowed()) {
            settle(reply);
            return null;
        }
        asking.add(reply);
        ask();
        return () -> asking.remove(reply);
    }

    private void ask() {
        if (isAsked || !foreground || asking.isEmpty()) return;
        isAsked = true;
        source.askUser();
    }

    private void settle(ProjectHostServices.Reply reply) { reply.resolve("{\"granted\":" + source.isAllowed() + "}"); }

    /** A game that is not seen looks for no place. The question of the system goes on: its answer brings the game back. */
    void setForeground(boolean value) {
        foreground = value;
        if (!value) {
            rest();
            return;
        }
        // A game that is seen again asks anew. One that was still loading did not hear that it was away, and waits.
        if (isWanted) look();
        if (isAsked) answered();
        else ask();
    }

    /** The question of the system is over. While it covers the game it is not. */
    void answered() {
        if (!foreground || asking.isEmpty()) return;
        isRefused = !source.isAllowed();
        List<ProjectHostServices.Reply> answered = new ArrayList<>(asking);
        asking.clear();
        for (ProjectHostServices.Reply reply : answered) settle(reply);
    }

    /** `after` 0 begins anew, and a place of before is not given again. */
    Runnable read(boolean exact, int after, ProjectHostServices.Reply reply) {
        if (after == 0) {
            stop();
            isWanted = true;
            isExact = exact;
            if (foreground) look();
        }
        return feed.read(after, reply);
    }

    private void look() {
        if (!source.isAllowed()) {
            lost(DENIED, "User denied Geolocation");
            return;
        }
        isOpen = true;
        isOff = false;
        if (!source.start(isExact)) off();
    }

    /** The game asks no more. */
    void stop() {
        isWanted = false;
        rest();
        feed.clear();
    }

    private void rest() {
        if (isOpen) source.stop();
        isOpen = false;
        finder = null;
    }

    /**
     * Several finders tell of places at once, such as the satellites and the networks nearby. The one that knows best is
     * heard, so that the place of a game does not jump between them.
     */
    void found(Object by, long now, float meters, String fields) {
        if (!isOpen || (finder != null && !finder.equals(by) && meters > accuracy && now - told < SILENCE_MS)) return;
        finder = by;
        accuracy = meters;
        told = now;
        isOff = false;
        feed.publish(() -> fields);
    }

    /** Every way to find the place is turned off. The game hears it once, and of the next place when one is turned on. */
    void off() {
        if (!isOpen || isOff) return;
        isOff = true;
        lost(UNAVAILABLE, "The location of this phone is turned off");
    }

    private void lost(int code, String message) {
        feed.publish(() -> ",\"error\":" + code + ",\"message\":\"" + message + "\"");
    }
}
