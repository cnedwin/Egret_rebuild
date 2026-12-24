// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.util.Log;
import java.util.ArrayList;
import java.util.List;

/** The log of a game. A debuggable app has the whole of an error in it, and what the game says; another app has a line. */
final class ProjectLog {
    static final String TAG = "Egret";
    /** Android cuts an entry at about 4,000 bytes. A UTF-16 unit takes three of them at most. */
    static final int ENTRY = 1300;
    private static final int LINE = 512;
    final boolean debug;

    ProjectLog(boolean debug) { this.debug = debug; }

    /** Writes a failure down, and returns the line that tells the app of it. */
    String failure(String text) {
        String told = text == null || text.trim().isEmpty() ? "Project session failed" : text.trim();
        String line = firstLine(told);
        if (debug) {
            write(Log.ERROR, told);
            return line;
        }
        line = withoutPaths(line);
        Log.e(TAG, line);
        return line;
    }

    /** What a game itself is told of a failure, and may show: all of it in a debuggable app, and in another the line of its log. */
    String told(String text) { return debug ? text : withoutPaths(firstLine(text)); }

    /** What a game writes to its console. */
    void said(String level, String text) { if (debug) write(priority(level), text); }

    void write(int priority, String text) {
        for (String entry : entries(text)) Log.println(priority, TAG, entry);
    }

    private static int priority(String level) {
        switch (level) {
            case "error": return Log.ERROR;
            case "warn": return Log.WARN;
            case "debug": return Log.DEBUG;
            default: return Log.INFO;
        }
    }

    static String firstLine(String text) {
        int end = text.indexOf('\n');
        String line = end < 0 ? text : text.substring(0, end).trim();
        return line.length() <= LINE ? line : line.substring(0, cut(line, 0, LINE));
    }

    /** A word with a slash may be a place in the storage of the app. */
    static String withoutPaths(String line) { return line.replaceAll("\\S*[/\\\\]\\S*", "\u2026"); }

    /** Whole lines together, as many as an entry holds. */
    static List<String> entries(String text) {
        List<String> entries = new ArrayList<>();
        int start = 0;
        while (text.length() - start > ENTRY) {
            int end = text.lastIndexOf('\n', start + ENTRY);
            boolean line = end > start;
            if (!line) end = cut(text, start, start + ENTRY);
            entries.add(text.substring(start, end));
            start = line ? end + 1 : end;
        }
        entries.add(text.substring(start));
        return entries;
    }

    /** A character of two units stays in one piece. */
    private static int cut(String text, int start, int end) {
        return end - 1 > start && Character.isHighSurrogate(text.charAt(end - 1)) ? end - 1 : end;
    }
}
