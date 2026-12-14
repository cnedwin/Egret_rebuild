// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.nio.ByteBuffer;

/** Only byte-identical, complete, opaque standalone 2D captures may retain the last presented buffer. */
final class PlayerStaticFrame {
    static boolean opaque(byte[] frame) {
        return frame != null && opaqueView(ByteBuffer.wrap(frame));
    }
    static boolean opaqueView(ByteBuffer frame) {
        if (frame.limit() < 24 || frame.limit() > 2 * 1024 * 1024 || frame.get(0) != 'E'
            || frame.get(1) != 'G' || frame.get(2) != 'R' || (frame.get(16) & 255) != 255) return false;
        byte version = frame.get(3);
        return version >= '2' && version <= '8';
    }
    static boolean sameOpaque2D(byte[] before, byte[] after) {
        return before != null && after != null && sameOpaqueViews(ByteBuffer.wrap(before), ByteBuffer.wrap(after));
    }
    static boolean sameOpaqueViews(ByteBuffer before, ByteBuffer after) {
        if (!opaqueView(before) || !opaqueView(after) || before.limit() != after.limit()
            || before.get(3) != after.get(3)) return false;
        // Frame ID is a transport label. Compare all other bytes and leave
        // the GL and UI readers' positions untouched.
        ByteBuffer a = before.duplicate(), b = after.duplicate();
        a.position(8);
        b.position(8);
        return a.equals(b);
    }
    static boolean matchesOwnership(Object priorStamp,Object stamp,Object priorViewport,Object viewport,
        Object priorPages,Object pages,int priorEpoch,int epoch,int geometryBatches){
        return priorStamp!=null&&priorStamp==stamp&&priorViewport==viewport&&priorPages==pages&&
            priorEpoch==epoch&&geometryBatches==0;
    }
    private PlayerStaticFrame(){}
}
