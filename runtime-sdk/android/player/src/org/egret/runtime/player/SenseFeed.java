// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.util.function.Supplier;

/** The newest that a sense of the phone told. A game asks for one after another, and has each of them once. */
final class SenseFeed {
    private int count;
    private Supplier<String> newest;
    private ProjectHostServices.Reply waiting;
    private int after;

    /** Answers with what is newer than the last that the game has: now, or as soon as there is any. */
    Runnable read(int last, ProjectHostServices.Reply reply) {
        waiting = reply;
        after = last;
        answer();
        return () -> { if (waiting == reply) waiting = null; };
    }

    /** Takes the fields of an answer. Their text is made for a game that waits, and not for each of sixty a second. */
    void publish(Supplier<String> fields) {
        newest = fields;
        count++;
        answer();
    }

    /** What was told before is not given any more, and a game that waits has left. */
    void clear() {
        newest = null;
        waiting = null;
    }

    private void answer() {
        if (waiting == null || newest == null || count <= after) return;
        ProjectHostServices.Reply reply = waiting;
        waiting = null;
        reply.resolve("{\"at\":" + count + newest.get() + "}");
    }
}
