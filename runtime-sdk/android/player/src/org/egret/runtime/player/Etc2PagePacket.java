// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** Bounded immutable ECP1 source admission before a page can enter the Java snapshot. */
final class Etc2PagePacket {
    static final int MAX_BYTES=6*1024*1024;
    final int width,height,roles;
    private Etc2PagePacket(int w,int h,int roles){width=w;height=h;this.roles=roles;}
    static Etc2PagePacket parse(byte[] raw) {
        if(raw==null||raw.length<20||raw.length>MAX_BYTES)throw invalid();
        ByteBuffer bytes=ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN);
        int w=bytes.getInt(4),h=bytes.getInt(8),levels=bytes.getInt(12),roles=bytes.getInt(16);
        if(bytes.getInt(0)!=0x31504345||w<1||w>4096||h<1||h>4096||(long)w*h*4>16*1024*1024||roles<1||roles>3)throw invalid();
        int width=w,height=h,expected=20,count=0;
        for(;;){expected+=((w+3)/4)*((h+3)/4)*16;count++;if(w==1&&h==1)break;w=Math.max(1,w/2);h=Math.max(1,h/2);}
        if(expected!=raw.length||count!=levels)throw invalid();
        return new Etc2PagePacket(width,height,roles);
    }
    private static IllegalArgumentException invalid(){return new IllegalArgumentException("Invalid ETC2 world page");}
}
