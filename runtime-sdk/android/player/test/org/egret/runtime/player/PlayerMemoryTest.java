// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** What a phone keeps of pictures by its memory, and which pixels stay with the player once the graphics card has them. */
public final class PlayerMemoryTest {
    private static void check(boolean isTrue, String what) { if (!isTrue) throw new AssertionError(what); }
    private static ByteBuffer dots(int edge) { return ByteBuffer.allocateDirect(4 * edge * edge).order(ByteOrder.nativeOrder()); }

    public static void main(String[] args) {
        final long gib = 1L << 30; final int mib = 1 << 20;
        // A phone tells less than it is sold with, because the system keeps some for itself.
        check(PlayerMemory.textureBudget(0) == 64 * mib, "an unknown memory");
        check(PlayerMemory.textureBudget(18 * gib / 10) == 64 * mib, "2 GB");
        check(PlayerMemory.textureBudget(37 * gib / 10) == 112 * mib, "4 GB");
        check(PlayerMemory.textureBudget(75 * gib / 10) == 240 * mib, "8 GB");
        check(PlayerMemory.textureBudget(24 * gib) == PlayerMemory.TEXTURE_LIMIT, "24 GB");
        check(PlayerMemory.TEXTURE_LIMIT == 256 * mib, "limit");
        for (int level : new int[]{5, 10, 20, 40, 60}) check(PlayerMemory.pressure(level).equals("moderate"), "level " + level);
        for (int level : new int[]{15, 80}) check(PlayerMemory.pressure(level).equals("critical"), "level " + level);

        PlayerGraphics.Pages pages = new PlayerGraphics.Pages();
        check(pages.publishBinary(1, 4, 4, dots(4), true), "a page that comes again");
        check(pages.publishBinary(2, 4, 4, dots(4)), "a page that stays");
        PlayerGraphics.Page once = pages.snapshot().get(1), kept = pages.snapshot().get(2);
        check(!pages.hasReleasedPixels() && once.data != null, "before the card has it");
        once.uploaded();
        kept.uploaded();
        check(once.data == null && kept.data != null && pages.hasReleasedPixels(), "after the card has it");
        // The card may hold four pictures of 2048 pixels and more, and one of 4096.
        for (int slot = 3; slot < 7; slot++) check(pages.publishBinary(slot, 2048, 2048, dots(2048), true), "page " + slot);
        check(pages.publishBinary(7, 4096, 4096, dots(4096), true), "a page of 4096");
        check(pages.publishBinary(1, 4, 4, dots(4), true) && !pages.hasReleasedPixels(), "what comes again replaces it");
        // Four pages of 4096 pixels fill the renderer, so another one in the place of one of them comes after that has gone.
        PlayerGraphics.Page small = new PlayerGraphics.Page(4, 4, dots(4), true), full = new PlayerGraphics.Page(4096, 4096, dots(4096), true);
        java.util.Map<Integer, PlayerGraphics.Page> held = new java.util.HashMap<>();
        for (int slot = 1; slot < 5; slot++) held.put(slot, full);
        java.util.Map<Integer, PlayerGraphics.Page> next = new java.util.HashMap<>(held);
        check(!PlayerGraphics.isTight(held, next), "the same pages");
        held.put(5, small);
        next.put(5, new PlayerGraphics.Page(4, 4, dots(4), true));
        check(PlayerGraphics.isTight(held, next), "no room for the smallest page");
        held.remove(1);
        next.remove(1);
        check(!PlayerGraphics.isTight(held, next), "room for both");
        held.put(1, full);
        next.put(1, new PlayerGraphics.Page(4096, 4096, dots(4096), true));
        check(PlayerGraphics.isTight(held, next), "a page as large as the old one");
        System.out.println("PlayerMemoryTest passed");
    }
}
