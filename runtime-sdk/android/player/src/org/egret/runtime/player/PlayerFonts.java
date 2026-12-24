// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.graphics.Typeface;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** The fonts of a game, named as in a page: a list, of which the first that the phone has is taken. */
final class PlayerFonts {
    // The font of the phone, under the names that every Android gives it. A name that it lacks is answered with it too.
    private static final List<String> OWN = Arrays.asList("sans-serif", "system-ui", "arial", "helvetica", "tahoma", "verdana");
    private static final Map<String, Typeface> KNOWN = new ConcurrentHashMap<>();
    private static final int KEPT = 256;

    private PlayerFonts() {}

    /** The names of a list, as they are written but for their quotes. */
    static List<String> names(String list) {
        List<String> names = new ArrayList<>();
        for (String entry : list.split(",")) {
            String name = entry.trim();
            if (name.length() > 1 && (name.charAt(0) == '"' || name.charAt(0) == '\'') && name.charAt(0) == name.charAt(name.length() - 1))
                name = name.substring(1, name.length() - 1).trim();
            if (!name.isEmpty()) names.add(name);
        }
        return names;
    }

    static boolean isOwn(String name) { return OWN.contains(name.toLowerCase(Locale.ROOT)); }

    static Typeface of(String list) {
        Typeface face = KNOWN.get(list);
        if (face == null) {
            if (KNOWN.size() >= KEPT) KNOWN.clear();
            KNOWN.put(list, face = find(list));
        }
        return face;
    }

    private static Typeface find(String list) {
        for (String name : names(list)) {
            if (isOwn(name)) break;
            // The system knows its fonts in small letters, and one that a maker added as the maker wrote it.
            for (String written : new String[]{name, name.toLowerCase(Locale.ROOT)}) {
                Typeface face = Typeface.create(written, Typeface.NORMAL);
                if (!face.equals(Typeface.DEFAULT)) return face;
            }
        }
        return Typeface.DEFAULT;
    }
}
