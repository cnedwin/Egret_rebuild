// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

/** Only byte-identical, complete, opaque standalone 2D captures may retain the last presented buffer. */
final class PlayerStaticFrame {
    static boolean opaque(byte[] frame){
        if(frame==null||frame.length<24||frame.length>2*1024*1024||frame[0]!='E'||frame[1]!='G'||frame[2]!='R'||(frame[16]&255)!=255)return false;
        byte version=frame[3];
        return version>='2'&&version<='8';
    }
    static boolean sameOpaque2D(byte[] before,byte[] after){
        if(!opaque(before)||!opaque(after)||before.length!=after.length||before[3]!=after[3])return false;
        // Frame ID is a transport label, not a pixel input. All other fields and
        // draw bytes must agree. Page snapshot and viewport identity are checked by the view.
        for(int i=8;i<after.length;i++)if(before[i]!=after[i])return false;
        return true;
    }
    static boolean matchesOwnership(Object priorStamp,Object stamp,Object priorViewport,Object viewport,
        Object priorPages,Object pages,int priorEpoch,int epoch,int geometryBatches){
        return priorStamp!=null&&priorStamp==stamp&&priorViewport==viewport&&priorPages==pages&&
            priorEpoch==epoch&&geometryBatches==0;
    }
    private PlayerStaticFrame(){}
}
