// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/** How a list of fonts is read. Which of them a phone has is for the phone to say. */
public final class PlayerFontsTest {
    private static void check(List<String> found, String... expected) {
        if (!found.equals(Arrays.asList(expected))) throw new AssertionError(found + " instead of " + Arrays.toString(expected));
    }

    public static void main(String[] args) {
        check(PlayerFonts.names("PingFang SC,Microsoft YaHei,sans-serif"), "PingFang SC", "Microsoft YaHei", "sans-serif");
        check(PlayerFonts.names(" \"Noto Serif\" , 'Courier New',monospace "), "Noto Serif", "Courier New", "monospace");
        check(PlayerFonts.names("sans-serif"), "sans-serif");
        check(PlayerFonts.names(",, \"\" ,"));
        for (String name : new String[]{"sans-serif", "Arial", "system-ui", "Verdana"})
            if (!PlayerFonts.isOwn(name)) throw new AssertionError(name + " is the font of the phone");
        for (String name : new String[]{"PingFang SC", "serif", "monospace"})
            if (PlayerFonts.isOwn(name)) throw new AssertionError(name + " is asked for");
        if (!PlayerFonts.names("").equals(Collections.emptyList())) throw new AssertionError("an empty list");
        System.out.println("PlayerFontsTest passed");
    }
}
