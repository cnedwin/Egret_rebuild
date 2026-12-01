// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

public final class PlayerStaticFrameTest {
    private static void check(boolean ok, String message) {
        if (!ok) throw new AssertionError(message);
    }
    private static byte[] frame(char version) {
        byte[] bytes=new byte[32];
        bytes[0]='E'; bytes[1]='G'; bytes[2]='R'; bytes[3]=(byte)version;
        bytes[4]=1; bytes[16]=(byte)255; bytes[20]=4; return bytes;
    }
    public static void main(String[] args) {
        for(char version:new char[]{'2','3','4','5','6','7','8'}){
            byte[] a=frame(version), b=a.clone(); b[4]=2; b[5]=5; b[6]=6; b[7]=7;
            check(PlayerStaticFrame.sameOpaque2D(a,b),"id alone does not change an opaque image");
            b[20]=3;check(!PlayerStaticFrame.sameOpaque2D(a,b),"draw data changed");
            b=a.clone();b[16]=0;check(!PlayerStaticFrame.sameOpaque2D(a,b),"transparent capture");
            b=a.clone();b[3]='9';check(!PlayerStaticFrame.sameOpaque2D(a,b),"unknown frame layout");
            b=a.clone();b[0]='L';check(!PlayerStaticFrame.sameOpaque2D(a,b),"layer/delta not reusable");
        }
        byte[] a=frame('2'); check(!PlayerStaticFrame.sameOpaque2D(a,new byte[16]),"truncated");
        check(!PlayerStaticFrame.sameOpaque2D(null,a),"no prior presentation");
        check(!PlayerStaticFrame.sameOpaque2D(frame('1'),frame('1')),"unknown is refused");
        Object s=new Object(), v=new Object(), p=new Object();
        check(PlayerStaticFrame.matchesOwnership(s,s,v,v,p,p,1,1,0),"same immutable owners");
        check(!PlayerStaticFrame.matchesOwnership(s,new Object(),v,v,p,p,1,1,0),"same-size new surface refuses");
        check(!PlayerStaticFrame.matchesOwnership(s,s,v,new Object(),p,p,1,1,0),"new viewport refuses");
        check(!PlayerStaticFrame.matchesOwnership(s,s,v,v,p,new Object(),1,1,0),"new page snapshot refuses");
        check(!PlayerStaticFrame.matchesOwnership(s,s,v,v,p,p,1,2,0),"new context epoch refuses");
        check(!PlayerStaticFrame.matchesOwnership(s,s,v,v,p,p,1,1,1),"geometry staging refuses");
        System.out.println("Identical opaque standalone frame proof passed.");
    }
}
