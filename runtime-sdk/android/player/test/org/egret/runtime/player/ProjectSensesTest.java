// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/** What a game hears of the motion and the place of its phone, with a phone of the test's own. */
public final class ProjectSensesTest {
    private static void check(boolean value) { if (!value) throw new AssertionError(); }

    private static final class Heard implements ProjectHostServices.Reply {
        final List<String> answers = new ArrayList<>();
        @Override public void resolve(String json) { answers.add(json); }
        @Override public void reject(String message) { throw new AssertionError(message); }
        void only(String... expected) {
            if (!answers.equals(Arrays.asList(expected))) throw new AssertionError(answers.toString());
            answers.clear();
        }
    }

    private static final class Phone implements ProjectLocation.Source {
        boolean allowed, on = true;
        final List<String> done = new ArrayList<>();
        @Override public boolean isAllowed() { return allowed; }
        @Override public void askUser() { done.add("ask"); }
        @Override public boolean start(boolean exact) { done.add(exact ? "exact" : "near"); return on; }
        @Override public void stop() { done.add("stop"); }
        void did(String... expected) {
            if (!done.equals(Arrays.asList(expected))) throw new AssertionError(done.toString());
            done.clear();
        }
    }

    private static void feed() {
        SenseFeed feed = new SenseFeed();
        Heard game = new Heard();
        feed.read(0, game);
        game.only();
        feed.publish(() -> ",\"x\":1");
        game.only("{\"at\":1,\"x\":1}");
        feed.publish(() -> ",\"x\":2");
        feed.publish(() -> ",\"x\":3");
        feed.read(1, game); // It has the newest, and nothing of what it was too late for.
        game.only("{\"at\":3,\"x\":3}");
        Runnable leave = feed.read(3, game);
        leave.run();
        feed.publish(() -> ",\"x\":4");
        game.only();
        Runnable late = feed.read(4, game);
        feed.clear();
        feed.publish(() -> ",\"x\":5");
        game.only();
        feed.read(0, game);
        late.run(); // The question that left long ago takes no other with it.
        game.only("{\"at\":5,\"x\":5}");
        feed.clear();
        feed.read(0, game);
        game.only();
    }

    private static void permission() {
        Phone phone = new Phone();
        ProjectLocation place = new ProjectLocation(phone);
        Heard game = new Heard();
        place.permission(game);
        phone.did(); // The game is not seen yet: its user is asked nothing.
        place.setForeground(true);
        phone.did("ask");
        place.permission(game);
        place.setForeground(false); // The question of the system covers the game.
        phone.did();
        game.only();
        phone.allowed = true;
        place.setForeground(true);
        game.only("{\"granted\":true}", "{\"granted\":true}");
        place.permission(game);
        game.only("{\"granted\":true}");
        phone.did();

        phone = new Phone();
        place = new ProjectLocation(phone);
        place.setForeground(true);
        place.permission(game);
        Heard left = new Heard();
        place.permission(left).run();
        place.setForeground(false);
        place.setForeground(true);
        game.only("{\"granted\":false}");
        left.only();
        phone.did("ask");
        place.setForeground(false);
        place.setForeground(true);
        place.permission(game); // A refusal holds for the session, without another question.
        game.only("{\"granted\":false}");
        phone.did();
        place.read(true, 0, game);
        game.only("{\"at\":1,\"error\":1,\"message\":\"User denied Geolocation\"}");
        phone.did();
        phone.allowed = true; // In the settings of the phone.
        place.permission(game);
        game.only("{\"granted\":true}");

        phone = new Phone();
        place = new ProjectLocation(phone);
        place.setForeground(true);
        place.permission(game);
        phone.did("ask");
        place.setForeground(false);
        place.answered(); // The user takes time to answer.
        game.only();
        place.setForeground(true);
        game.only("{\"granted\":false}");

        phone = new Phone();
        place = new ProjectLocation(phone);
        place.setForeground(true);
        place.permission(game);
        game.only();
        place.answered(); // Refused for good before: the system shows nothing.
        game.only("{\"granted\":false}");
        place.answered();
        place.permission(game);
        game.only("{\"granted\":false}");
        phone.did("ask");
    }

    private static void places() {
        Phone phone = new Phone();
        phone.allowed = true;
        ProjectLocation place = new ProjectLocation(phone);
        place.setForeground(true);
        Heard game = new Heard();
        place.found("gps", 0, 5, ",\"n\":0"); // Nobody asks.
        place.read(false, 0, game);
        phone.did("near");
        game.only();
        place.found("network", 1000, 800, ",\"n\":1");
        game.only("{\"at\":1,\"n\":1}");
        place.read(false, 1, game);
        place.found("gps", 2000, 6, ",\"n\":2");
        game.only("{\"at\":2,\"n\":2}");
        place.read(false, 2, game);
        place.found("network", 3000, 800, ",\"n\":3"); // The satellites know better,
        game.only();
        place.found("gps", 4000, 9, ",\"n\":4"); // also when they are less sure than before,
        game.only("{\"at\":3,\"n\":4}");
        place.read(false, 3, game);
        place.found("network", 14000, 800, ",\"n\":5"); // until they say nothing for ten seconds.
        game.only("{\"at\":4,\"n\":5}");

        place.read(true, 0, game); // Another question begins anew.
        phone.did("stop", "exact");
        game.only();
        place.setForeground(false);
        phone.did("stop");
        place.found("gps", 15000, 5, ",\"n\":6");
        game.only();
        place.setForeground(true);
        phone.did("exact"); // It was still loading and did not hear that it was away: its question goes on.
        place.found("gps", 15500, 5, ",\"n\":6");
        game.only("{\"at\":5,\"n\":6}");
        place.setForeground(false);
        place.stop(); // One that heard it asks no more, until it is seen.
        place.setForeground(true);
        phone.did("stop");
        place.setForeground(false);
        place.read(true, 0, game);
        phone.did();
        place.setForeground(true);
        phone.did("exact");
        place.found("gps", 16000, 5, ",\"n\":7");
        game.only("{\"at\":6,\"n\":7}");
        place.stop();
        place.stop();
        phone.did("stop");
        place.off();
        place.read(true, 6, game);
        game.only();
    }

    private static void turnedOff() {
        Phone phone = new Phone();
        phone.allowed = true;
        phone.on = false;
        ProjectLocation place = new ProjectLocation(phone);
        place.setForeground(true);
        Heard game = new Heard();
        place.read(false, 0, game);
        game.only("{\"at\":1,\"error\":2,\"message\":\"The location of this phone is turned off\"}");
        place.off(); // Android says it again for each way to find the place.
        place.read(false, 1, game);
        game.only();
        place.found("gps", 1000, 5, ",\"n\":1");
        game.only("{\"at\":2,\"n\":1}");
        place.read(false, 2, game);
        place.off();
        game.only("{\"at\":3,\"error\":2,\"message\":\"The location of this phone is turned off\"}");
    }

    private static void motion() {
        ProjectMotion.Reading gravity = new ProjectMotion.Reading("gravity", 3, null);
        ProjectMotion.Reading turned = new ProjectMotion.Reading("turned", 4, null);
        gravity.isKnown = true;
        System.arraycopy(new float[] {0.5f, -1e-5f, 9.75f}, 0, gravity.values, 0, 3);
        String text = ProjectMotion.fields(Arrays.asList(gravity, turned));
        if (!text.equals(",\"gravity\":[0.5,-1.0E-5,9.75],\"interval\":16")) throw new AssertionError(text);
        gravity.values[1] = Float.NaN;
        check(ProjectMotion.fields(Collections.singletonList(gravity)).equals(",\"gravity\":[0.5,0.0,9.75],\"interval\":16"));
    }

    public static void main(String[] args) {
        feed();
        permission();
        places();
        turnedOff();
        motion();
        System.out.println("The motion and the place of a phone: PASS");
    }
}
