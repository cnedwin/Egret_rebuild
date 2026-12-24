// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.util.List;

/** The parts of the log that need no device: the line for the app, and the entries that Android keeps whole. */
public final class ProjectLogTest {
    private ProjectLogTest() {}

    public static void main(String[] args) {
        String error = "EgretError: No such picture\n    at open (game.js:12:34)\nCaused by: Error: closed";
        same("EgretError: No such picture", ProjectLog.firstLine(error));
        same(512, ProjectLog.firstLine(repeat("x", 600)).length());
        // A character of two units is never cut in half.
        same(511, ProjectLog.firstLine(repeat("x", 511) + "\uD83D\uDE00" + "x").length());

        same("java.io.FileNotFoundException: \u2026 (No such file)",
            ProjectLog.withoutPaths("java.io.FileNotFoundException: /data/user/0/org.example.game/files/a.json (No such file)"));
        same("Cannot read \u2026 or \u2026 today", ProjectLog.withoutPaths("Cannot read C:\\games\\a.txt or assets/a.txt today"));
        same("EgretError: Nothing to hide", ProjectLog.withoutPaths("EgretError: Nothing to hide"));

        String missing = "java.io.FileNotFoundException: scripts/battle.js\n\tat android.content.res.AssetManager.open(AssetManager.java:1)";
        same(missing, new ProjectLog(true).told(missing));
        same("java.io.FileNotFoundException: \u2026", new ProjectLog(false).told(missing));

        same(1, ProjectLog.entries(error).size());
        same(error, ProjectLog.entries(error).get(0));
        same("", ProjectLog.entries("").get(0));
        StringBuilder calls = new StringBuilder("Error: deep");
        for (int i = 0; i < 200; i++) calls.append("\n    at call").append(i).append(" (game.js:1:").append(i).append(')');
        List<String> entries = ProjectLog.entries(calls.toString());
        same(calls.toString(), String.join("\n", entries));
        for (String entry : entries) check(entry.length() <= ProjectLog.ENTRY && !entry.startsWith("\n") && !entry.endsWith("\n"));
        // One long line in three-byte characters, and one whose cut would fall inside a character of two units.
        String words = repeat("\u706F", 5000);
        same(words, String.join("", ProjectLog.entries(words)));
        for (String entry : ProjectLog.entries(words))
            check(entry.getBytes(java.nio.charset.StandardCharsets.UTF_8).length < 4000);
        String faces = "x" + repeat("\uD83D\uDE00", 2000);
        same(faces, String.join("", ProjectLog.entries(faces)));
        for (String entry : ProjectLog.entries(faces)) check(!Character.isLowSurrogate(entry.charAt(0)));
        System.out.println("ProjectLogTest: PASS");
    }

    private static String repeat(String part, int count) {
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < count; i++) text.append(part);
        return text.toString();
    }

    private static void same(Object expected, Object actual) {
        if (!expected.equals(actual)) throw new AssertionError("Expected " + expected + ", got " + actual);
    }

    private static void check(boolean holds) {
        if (!holds) throw new AssertionError();
    }
}
