// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.content.ComponentCallbacks2;

/** How much of pictures a player keeps on its graphics card, and how short of memory a phone says it is. */
final class PlayerMemory {
    private static final long MIB = 1 << 20;
    /** What one frame may need. The renderer holds no more in any case. */
    static final int TEXTURE_LIMIT = PlayerGraphics.MAX_RESIDENT_BYTES;

    /**
     * A thirty-second part of the memory of the phone, in steps of 16 MiB, and never less than the 64 MiB of the players
     * before. A phone that is sold with 4 GB tells of about 3.7 and keeps 112 MiB; one with 8 GB keeps 224 to 240.
     */
    static int textureBudget(long totalBytes) {
        long part = totalBytes / 32 / (16 * MIB) * (16 * MIB);
        return (int)Math.min(TEXTURE_LIMIT, Math.max(64 * MIB, part));
    }

    /** `critical` where Android ends programs next, and `moderate` where it only asks for what can be made again. */
    static String pressure(int level) {
        return level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL || level >= ComponentCallbacks2.TRIM_MEMORY_COMPLETE
            ? "critical" : "moderate";
    }

    private PlayerMemory() {}
}
