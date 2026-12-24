// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Iterator;
import java.util.HashSet;
import java.util.Set;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.IntConsumer;

/** Framing and geometry references shared by live and recorded World3D submissions. */
final class WorldProjectPacket {
    static final int MAGIC = 0x31443345, TEXTURED_MAGIC = 0x32443345;
    static final int DELTA_MAGIC = 0x33443345, TEXTURED_DELTA_MAGIC = 0x34443345;
    static final int SKINNED_MAGIC = 0x35443345, SKINNED_DELTA_MAGIC = 0x36443345;
    static final int STREAM_MAGIC = 0x37443345, EFFECT_STREAM_MAGIC = 0x38443345, INSTANCE_STREAM_MAGIC = 0x39443345, MIXED_STREAM_MAGIC = 0x41443345, COMPOSABLE_STREAM_MAGIC = 0x42443345, BATCH_MAGIC = 0x31473345, SEGMENT_MAGIC = 0x32473345;
    static final int RESIDENT_LIMIT = 16 * 1024 * 1024, MAX_BATCHES = 64;
    static final int MAX_SEGMENT_BATCHES = 128, SEGMENT_LIMIT = 64 * 1024 * 1024;
    private static final int HEADER = 160, DRAW = 88, TEXTURED_DRAW = 96, SKINNED_DRAW = 128;
    private static final int MAX_JOINTS = 56;
    private static final int REFLECTION_MAGIC = 0x31464552, REFLECTION_HEADER = 128;
    private WorldProjectPacket() {}

    static final int SHADER_FRAME_MAGIC=0x39524745;
    static final int LAYER_FRAME_MAGIC=0x3152464c,LAYER_WORLD_HUD_MAGIC=0x3252464c,CODED_COLOR_MAGIC=0x31524243,LAYER_WIRE_LIMIT=24+PlayerGraphics.MAX_FRAME_BYTES;
    static final int TEXTURED_LIMIT = 2 * 1024 * 1024;
    static int byteLimit(int magic) {
        return (isTextured(magic) || isBatch(magic)) ? TEXTURED_LIMIT : magic==LAYER_FRAME_MAGIC ? LAYER_WIRE_LIMIT+512*72 : magic==CODED_COLOR_MAGIC?LAYER_WIRE_LIMIT:projectLimit(magic);
    }

    /** The longest frame of the project itself, or HUD over a world, of a format. */
    private static int projectLimit(int magic) { return magic == SHADER_FRAME_MAGIC ? PlayerGraphics.SHADER_FRAME_BYTES : PlayerGraphics.MAX_FRAME_BYTES; }
    /** Whether the project, or the HUD over its world, has draws or filters with custom shaders. */
    static boolean hasShaders(ByteBuffer data) {
        int offset = stageOffset(data);
        return offset >= 0 && data.getInt(offset) == SHADER_FRAME_MAGIC;
    }

    static boolean isBatch(int format) {return format==BATCH_MAGIC||format==SEGMENT_MAGIC;}
    static boolean isDelta(int format) { return format == DELTA_MAGIC || format == TEXTURED_DELTA_MAGIC || format == SKINNED_DELTA_MAGIC; }
    static boolean isInstanceStream(int format) { return format == INSTANCE_STREAM_MAGIC || format == MIXED_STREAM_MAGIC || format == COMPOSABLE_STREAM_MAGIC; }
    static boolean isStreamed(int format) { return format == STREAM_MAGIC || format == EFFECT_STREAM_MAGIC || isInstanceStream(format); }
    static boolean isSkinned(int format) { return format == SKINNED_MAGIC || format == SKINNED_DELTA_MAGIC || isStreamed(format); }
    static boolean isTextured(int format) { return format == TEXTURED_MAGIC || format == TEXTURED_DELTA_MAGIC || isSkinned(format); }
    private static int fullFormat(int format) {
        return isSkinned(format) ? SKINNED_MAGIC : isTextured(format) ? TEXTURED_MAGIC : MAGIC;
    }
    private static int drawSize(int format) {
        return isInstanceStream(format) ? 132 : isSkinned(format) ? SKINNED_DRAW : isTextured(format) ? TEXTURED_DRAW : DRAW;
    }
    static boolean isWorld(int format) { return format == MAGIC || isTextured(format) || format == DELTA_MAGIC; }
    private static int headerSize(int format) { return isInstanceStream(format) ? 184 : isStreamed(format) ? 176 : HEADER + (isDelta(format) ? 4 : 0) + (isSkinned(format) ? 4 : 0); }

    static boolean incremental(ByteBuffer data) {
        int format = data.getInt(0);
        return isDelta(format) || (isStreamed(format) && data.limit() >= headerSize(format) && (data.getInt(160) & 1) == 0);
    }

    static boolean recovers(ByteBuffer rejected, ByteBuffer replacement) {
        if (rejected.limit() < 8 || replacement.limit() < 8 || rejected.getInt(4) != replacement.getInt(4)) return false;
        int format = rejected.getInt(0);
        if (isStreamed(format))
            return replacement.getInt(0) == format && rejected.limit() >= headerSize(format) && replacement.limit() >= headerSize(format) &&
                replacement.getInt(160) == (rejected.getInt(160) | 1) && replacement.getInt(164) == 0;
        return isDelta(format) && replacement.getInt(0) == fullFormat(format);
    }

    static int batchCount(ByteBuffer data) {
        if (!isStreamed(data.getInt(0))) return 0;
        if (data.limit() < headerSize(data.getInt(0)) || data.getInt(12) != 0) throw new IllegalArgumentException("Invalid World3D streamed frame");
        int flags = data.getInt(160), count = data.getInt(168);
        boolean segmented=data.getInt(0)==COMPOSABLE_STREAM_MAGIC&&(flags&4)!=0;
        if ((flags & ~(segmented?7:3)) != 0 || ((flags & 1) != 0 && data.getInt(164) != 0) || count < 0 || count > (segmented?MAX_SEGMENT_BATCHES:MAX_BATCHES))
            throw new IllegalArgumentException("Invalid World3D streamed header");
        return count;
    }

    // The bridge owns the individual buffers until the final frame has arrived. No joined
    // byte array is ever made. Device loss or a cancelled request releases partial batches.
    static final class Batches {
        static final byte[][] EMPTY = new byte[0][];
        private byte[][] packets = EMPTY;
        private int target, epoch, received, definitions, bytes;
        private boolean segmented;
        private int meshId, vertexCount, indexCount, nextOffset, meshBytes;
        private final Set<Integer> ids=new HashSet<>();

        void clear() {
            packets = EMPTY;
            received = definitions = bytes = 0;
            segmented=false;meshId=vertexCount=indexCount=nextOffset=meshBytes=0;ids.clear();
        }

        void add(int token, ByteBuffer header, byte[] data) {
            int id = header.getInt(4), index = header.getInt(8), count = header.getInt(12), n = header.getInt(16);
            boolean segment=header.getInt(0)==SEGMENT_MAGIC;
            if (index == 0 && packets.length == 0 && count > 0 && count <= (segment?MAX_SEGMENT_BATCHES:MAX_BATCHES)) {
                segmented=segment;
                packets = new byte[count][];
                target = id;
                epoch = token;
            }
            if (!isBatch(header.getInt(0)) || segment!=segmented || data.length <= 24 || data.length > TEXTURED_LIMIT || packets.length == 0 ||
                    token != epoch || id != target || count != packets.length || index != received || index >= count) invalidBatch();
            if(segment) visitSegment(header,data.length,index==count-1);
            else {
                if(header.getInt(20)!=SKINNED_MAGIC||n<1||n>MAX_BATCHES-definitions||data.length-24>RESIDENT_LIMIT-bytes)invalidBatch();
                definitions+=n;bytes+=data.length-24;
            }
            packets[received++] = data;
        }

        private void invalidBatch() {
            clear();throw new IllegalArgumentException("Invalid World3D geometry batch sequence");
        }
        // The script port stores individual immutable packets; the Rust GL
        // owner reconstructs and validates the full vertex/index stream once.
        private void visitSegment(ByteBuffer h,int length,boolean last) {
            final int payloadLimit=TEXTURED_LIMIT-32;
            if(length<36)invalidBatch();
            int mesh=h.getInt(16),vertices=h.getInt(20),indices=h.getInt(24),offset=h.getInt(28);
            long total=(long)vertices*68+(long)indices*4;
            if(mesh==0||vertices<3||indices<3||indices%3!=0||total+12>RESIDENT_LIMIT||offset<0||
                offset%payloadLimit!=0||offset>=total||length-32!=Math.min((long)payloadLimit,total-offset))invalidBatch();
            if(offset==0){
                if(meshBytes!=0||ids.size()>=MAX_SEGMENT_BATCHES||ids.contains(mesh)||total+12>SEGMENT_LIMIT-bytes)invalidBatch();
                ids.add(mesh);meshId=mesh;vertexCount=vertices;indexCount=indices;meshBytes=(int)total;
                bytes+=(int)total+12;
            }
            if(meshBytes==0||meshId!=mesh||vertexCount!=vertices||indexCount!=indices||offset!=nextOffset)invalidBatch();
            nextOffset+=length-32;
            if(nextOffset==meshBytes){meshBytes=nextOffset=0;}
            if(last&&meshBytes!=0)invalidBatch();
        }

        byte[][] finish(int token, ByteBuffer draw) {
            int expected = batchCount(draw);
            boolean segmentDraw=draw.limit()>=172&&draw.getInt(0)==COMPOSABLE_STREAM_MAGIC&&(draw.getInt(160)&4)!=0;
            if (packets.length != expected || received != expected || meshBytes!=0 || (expected>0&&segmented!=segmentDraw) ||
                    (expected != 0 && (epoch != token || target != draw.getInt(4)))) {
                clear();
                throw new IllegalArgumentException("Incomplete World3D geometry batches");
            }
            byte[][] result = packets;
            clear();
            return result;
        }
    }

    // The live bridge only inspects the envelope. Native decoding checks the full packet before drawing.
    private static int layerBodyOffset(ByteBuffer data,int at,int length,int alpha){
        if(length<120||length>LAYER_WIRE_LIMIT+512*72||at<0||at>data.limit()-length)return -1;
        int count=data.getInt(at+12),body=data.getInt(at+8);
        if(count<1||count>512||body<24||body>PlayerGraphics.MAX_FRAME_BYTES||data.getInt(at+4)!=length||
                data.getInt(at+16)!=0||data.getInt(at+20)!=0)return -1;
        int offset=at+24+count*72;
        if(offset>at+length-24||at+length-offset!=body)return -1;
        int nested=data.getInt(offset);
        if(nested<0x32524745||nested>0x38524745||(nested&0xffffff)!=0x524745||(data.getInt(offset+16)&255)!=alpha)return -1;
        return offset;
    }
    private static int codedBodyOffset(ByteBuffer data,int at,int length,int alpha){
        if(length<48||length>LAYER_WIRE_LIMIT||at<0||at>data.limit()-length||
            data.getInt(at+8)!=length||data.getInt(at+12)!=length-24||data.getInt(at+16)!=0||data.getInt(at+20)!=0)return -1;
        int stage=at+24,magic=data.getInt(stage);
        return magic>=0x32524745&&magic<=0x35524745&&(magic&0xffffff)==0x524745&&
            data.getInt(stage+4)==data.getInt(at+4)&&(data.getInt(stage+16)&255)==alpha?stage:-1;
    }
    // Raw HUD suffix offset is the end of the streamed World3D draw/FX lanes,
    // not necessarily the logical stage header of a nested LFR2 HUD.
    private static int hudOffset(ByteBuffer data){
        if(data.limit()<24)return -1;
        int outer=data.getInt(0);
        if(outer==LAYER_FRAME_MAGIC)return layerBodyOffset(data,0,data.limit(),255);
        if(outer==CODED_COLOR_MAGIC)return codedBodyOffset(data,0,data.limit(),255);
        if(!isWorld(outer))return 0;
        int length=data.getInt(8);
        if(length<24||length>LAYER_WIRE_LIMIT+512*72||length>data.limit()-headerSize(outer))return -1;
        int offset=data.limit()-length,format=data.getInt(offset);
        if((offset&3)!=0)return -1;
        if(format==CODED_COLOR_MAGIC){
            if(outer!=COMPOSABLE_STREAM_MAGIC||codedBodyOffset(data,offset,length,0)<0||
                data.getInt(offset+4)!=data.getInt(4))return -1;
            return offset;
        }
        if(format==LAYER_WORLD_HUD_MAGIC){
            if(outer!=COMPOSABLE_STREAM_MAGIC)return -1;
            int stage=layerBodyOffset(data,offset,length,0);
            return stage<0||data.getInt(stage+4)!=data.getInt(4)?-1:offset;
        }
        if(length>projectLimit(format)||(outer==MIXED_STREAM_MAGIC && format!=0x32524745)||
            (format!=0x32524745&&format!=0x33524745&&format!=0x34524745&&format!=0x35524745&&format!=0x36524745&&
                !(outer==COMPOSABLE_STREAM_MAGIC&&(format==0x37524745||format==0x38524745||format==SHADER_FRAME_MAGIC)))||
            data.getInt(offset+4)!=data.getInt(4)||(data.getInt(offset+16)&255)!=0)return -1;
        return offset;
    }
    static int stageOffset(ByteBuffer data){
        int at=hudOffset(data);
        if(at<0)return -1;
        if(data.getInt(0)==COMPOSABLE_STREAM_MAGIC){
            if(data.getInt(at)==LAYER_WORLD_HUD_MAGIC)return layerBodyOffset(data,at,data.limit()-at,0);
            if(data.getInt(at)==CODED_COLOR_MAGIC)return codedBodyOffset(data,at,data.limit()-at,0);
        }
        return at;
    }
    static void requireLayeredHud(ByteBuffer data,int layerVersion){
        int at=hudOffset(data);
        if(at<0)throw new IllegalArgumentException("Invalid World3D HUD envelope");
        if(data.getInt(0)==COMPOSABLE_STREAM_MAGIC&&data.getInt(at)==LAYER_WORLD_HUD_MAGIC&&layerVersion<2)
            throw new IllegalArgumentException("Layered World3D HUD requires retained layer version 2");
    }

    static void requireSrgbBlend(ByteBuffer data,int version){
        int raw=hudOffset(data);if(raw<0)throw new IllegalArgumentException("Invalid coded HUD envelope");
        if(version<1&&(data.getInt(0)==CODED_COLOR_MAGIC||
          (data.getInt(0)==COMPOSABLE_STREAM_MAGIC&&data.getInt(raw)==CODED_COLOR_MAGIC)))
            throw new IllegalArgumentException("Encoded sRGB UI requires native blend profile 1");
    }

    static int frameId(byte[] bytes){
        return frameId(ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN));
    }
    static int frameId(ByteBuffer data){
        int offset=data.getInt(0)==LAYER_FRAME_MAGIC?stageOffset(data):0;
        if(offset<0)throw new IllegalArgumentException("Invalid retained layer foreground header");
        return data.getInt(offset+4);
    }

    // Capability preflight precedes page upload and geometry staging. The
    // complete frame remains structurally validated by the shared Rust parser.
    static void requireAffineClip(ByteBuffer data,int projectVersion,int clipVersion) {requireProjectExtensions(data,projectVersion,clipVersion,0);}
    static void requireProjectExtensions(ByteBuffer data,int projectVersion,int clipVersion,int tintVersion) {
        int offset=stageOffset(data);
        if(offset<0)throw new IllegalArgumentException("Invalid World3D project HUD envelope");
        if(data.getInt(offset)==0x37524745 && (projectVersion<7||clipVersion<1))
            throw new IllegalArgumentException("Affine project clips require frame version 7 and clip version 1");
        if((data.getInt(offset)==0x38524745||data.getInt(offset)==SHADER_FRAME_MAGIC)&&(projectVersion<8||tintVersion<1||data.limit()-offset<32||
            (data.getInt(offset+24)!=0&&clipVersion<1)))throw new IllegalArgumentException("Spine tint requires frame version 8, tint version 1 and clip version 1 if used");
    }

    // The high half of the original draw count is zero for every pre-lighting frame.
    // The optional bounded block precedes the HUD and follows the final draw.
    // Sparse surface records own no new page IDs. Reject malformed or
    // noncanonical parameters before any staging; Rust additionally checks the
    // actual resident draw, skin, shader, page and shadow relationships.
    private static boolean canonicalFinite(ByteBuffer data,int at){
        float value=data.getFloat(at);
        return Float.isFinite(value)&&(value!=0||data.getInt(at)==0);
    }
    private static int sparseRows(ByteBuffer data,int at,int bytes,int draws,int header,int stride,int limit){
        if(bytes<header+stride||data.getInt(at+4)!=bytes||draws<1||draws>4096)return -1;
        int rows=data.getInt(at+8);
        return rows>=1&&rows<=Math.min(limit,draws)&&bytes==header+stride*rows?rows:-1;
    }
    private static boolean validUvTransform(ByteBuffer data,int at,int bytes,int draws){
        int rows=sparseRows(data,at,bytes,draws,12,28,1024),last=-1;
        if(rows<1)return false;
        for(int i=0;i<rows;i++){
            int row=at+12+i*28,draw=data.getInt(row);boolean identity=true;
            if(draw<=last||draw>=draws)return false;last=draw;
            for(int j=0;j<6;j++){
                int p=row+4+4*j;if(!canonicalFinite(data,p))return false;
                identity &= data.getFloat(p)==((j==0||j==4)?1:0);
            }
            if(identity)return false;
        }
        return true;
    }
    private static double dot(double[] v,int a,int b){return v[a]*v[b]+v[a+1]*v[b+1]+v[a+2]*v[b+2];}
    private static boolean validBillboardBasis(ByteBuffer data,int at){
        double[] v=new double[9];
        for(int j=0;j<v.length;j++){
            if(!canonicalFinite(data,at+4*j))return false;v[j]=data.getFloat(at+4*j);
        }
        for(int j=0;j<9;j+=3)if(Math.abs(dot(v,j,j)-1)>1e-4)return false;
        if(Math.abs(dot(v,0,3))>1e-4||Math.abs(dot(v,0,6))>1e-4||Math.abs(dot(v,3,6))>1e-4)return false;
        double orientation=(v[1]*v[5]-v[2]*v[4])*v[6]+(v[2]*v[3]-v[0]*v[5])*v[7]+(v[0]*v[4]-v[1]*v[3])*v[8];
        return Math.abs(orientation-1)<=1e-4;
    }
    private static boolean validBillboard(ByteBuffer data,int at,int bytes,int draws,boolean reflected){
        int rows=sparseRows(data,at,bytes,draws,88,12,2048),last=-1;
        if(rows<1||data.getInt(at+12)!=(reflected?1:0)||!validBillboardBasis(data,at+16))return false;
        if(reflected){if(!validBillboardBasis(data,at+52))return false;}
        else for(int p=at+52;p<at+88;p+=4)if(data.getInt(p)!=0)return false;
        for(int i=0;i<rows;i++){
            int row=at+88+i*12,draw=data.getInt(row),flags=data.getInt(row+8);
            float rotation=data.getFloat(row+4);
            if(draw<=last||draw>=draws||!Float.isFinite(rotation)||Math.abs(rotation)>65536||flags<0||flags>1)return false;
            last=draw;
        }
        return true;
    }
    private static boolean validThinTransmission(ByteBuffer data,int at,int bytes,int draws,boolean reflected){
        if(bytes<40||data.getInt(at+4)!=bytes||data.getInt(at+20)!=0)return false;
        int main=data.getInt(at+8),mirror=data.getInt(at+12),rows=data.getInt(at+16);
        if(main<0||main>draws||mirror<0||mirror>draws||!reflected&&mirror!=0||rows<1||rows>Math.min(draws,256)||bytes!=24+16*rows)return false;
        int previous=-1;
        for(int i=0;i<rows;i++){
            int row=at+24+i*16,draw=data.getInt(row);float transmission=data.getFloat(row+8),ior=data.getFloat(row+12);
            if(draw<=previous||draw>=draws||data.getInt(row+4)!=0||!Float.isFinite(transmission)||transmission<.0001f||transmission>1||!Float.isFinite(ior)||ior<1||ior>3)return false;
            previous=draw;
        }
        return true;
    }
    private static boolean validWater(ByteBuffer data,int at,int bytes,int draws,boolean reflected){
        if(bytes<160||data.getInt(at+4)!=bytes||data.getInt(at+20)!=0||data.getInt(at+28)!=0)return false;
        int prefix=data.getInt(at+8),rows=data.getInt(at+12),tone=data.getInt(at+16);float exposure=data.getFloat(at+24);
        if(prefix<0||prefix>draws||rows<0||rows>8||tone<0||tone>2||rows==0&&tone==0||tone!=0&&!reflected||bytes!=160+104*rows||!Float.isFinite(exposure)||exposure<.25f||exposure>4||tone==0&&exposure!=1)return false;
        for(int i=32;i<160;i+=4)if(!Float.isFinite(data.getFloat(at+i)))return false;
        int previous=prefix-1;
        for(int i=0;i<rows;i++){
            int row=at+160+i*104,draw=data.getInt(row);if(draw<=previous||draw>=draws||data.getInt(row+100)!=0)return false;
            for(int p=4;p<100;p+=4)if(!Float.isFinite(data.getFloat(row+p)))return false;
            previous=draw;
        }
        return true;
    }
    private static boolean validDepthPost(ByteBuffer data,int at,int bytes){
        if(bytes<160||data.getInt(at+4)!=bytes)return false;
        int flags=data.getInt(at+8),n=data.getInt(at+12);
        return flags>=1&&flags<=3&&n>=0&&n<=8192&&bytes==160+((n+3)&~3)&&((flags&2)!=0)==(n>0)&&data.getInt(at+92)==0;
    }
    private static int lightingStart(ByteBuffer data, int hud, int count) {
        int length = data.getInt(16) >>> 16;
        int start = hud - length;
        if (data.getInt(0) == MIXED_STREAM_MAGIC && length != 0) return -1;
        if(data.getInt(0)==COMPOSABLE_STREAM_MAGIC && start>=HEADER && length>=4 && data.getInt(start)==0x31584657){
            if(length<16 || (length&3)!=0 || data.getInt(start+4)!=length || data.getInt(start+12)!=0)return -1;
            int blocks=data.getInt(start+8),last=0,cursor=start+16,directCount=-1,legacyShadowSize=-1;
            boolean reflected=false,hookCatalogSeen=false,hookDrawsSeen=false,postSeen=false,legacyShadowZero=false,iblSeen=false;
            float litDensity=Float.NaN;
            if(blocks<1 || blocks>20)return -1;
            for(int i=0;i<blocks;i++){
                if(hud-cursor<8)return -1;
                int kind=data.getInt(cursor),n=data.getInt(cursor+4),order=kind==0x3154494c?1:kind==REFLECTION_MAGIC?4:kind==0x3154414d?5:kind==0x31545350?6:kind==0x31504d53?7:kind==0x31534b48?8:kind==0x31444b48?9:kind==0x314c4954?10:kind==0x31545044?11:kind==0x314c5352?12:kind==0x314c4249?13:kind==0x32444853?14:kind==0x31545655?15:kind==0x314c4942?16:kind==0x32474f46?17:kind==0x31594b53?18:kind==0x31544157?19:kind==0x314e5254?20:0;
                cursor+=8;
                if(order<=last || n<4 || (n&3)!=0 || n>hud-cursor || data.getInt(cursor)!=kind)return -1;
                if(order==1){
                    if(!validLighting(data,cursor,cursor+n,count))return -1;
                    directCount=data.getInt(cursor+4);litDensity=data.getFloat(cursor+12);
                    int size=data.getInt(cursor+8);legacyShadowSize=size;
                    legacyShadowZero=true;for(int at=28;at<104;at+=4)legacyShadowZero &= data.getFloat(cursor+at)==0;
                    if(size!=0 && data.getFloat(cursor+36)>size*.5f)return -1;
                }else if(order==4){
                    // Reflection owns a private target, not an imported page.
                    if(!validReflectionEnvelope(data,cursor,n,count))return -1;
                    reflected=true;
                }else if(order==5 && !validMaterialMaps(data,cursor,n,count))return -1;
                else if(order==6){if(!validPost(data,cursor,n))return -1;postSeen=true;}
                else if(order==7 && !validSamplers(data,cursor,n,count))return -1;
                else if(order==8){
                    if(n<16||data.getInt(cursor+8)!=n||data.getInt(cursor+12)!=0)return -1;
                    int programs=data.getInt(cursor+4);
                    if(programs<1||programs>28)return -1;
                    if(programs>16){
                        // Rust expands and validates the entries before compiling any program.
                        if(n<32||data.getInt(cursor+16)!=0x31485a4c)return -1;
                        int raw=data.getInt(cursor+20),packed=data.getInt(cursor+24);
                        if(raw<20*programs||raw>96*1024||(raw&3)!=0||packed<1||28L+((packed+3L)&~3L)!=n)return -1;
                        for(int pad=28+packed;pad<n;pad++)if(data.get(cursor+pad)!=0)return -1;
                    }
                }
                else if(order==9&&(n<16||data.getInt(cursor+4)!=count||data.getInt(cursor+8)<0||data.getInt(cursor+8)>count||data.getInt(cursor+12)!=0||16L+72L*data.getInt(cursor+8)!=n))return -1;
                else if(order==10 && !validTiledLights(data,cursor,n,directCount,reflected))return -1;
                else if(order==11 && (!postSeen||!validDepthPost(data,cursor,n)))return -1;
                else if(order==12 && (!postSeen||!validSceneScale(data,cursor,n)))return -1;
                else if(order==13){if(!validIbl(data,cursor,n,count))return -1;iblSeen=true;}
                else if(order==14 && (directCount<0||legacyShadowSize!=0||!legacyShadowZero||!validAdvancedShadows(data,cursor,n,count,directCount)))return -1;
                else if(order==15&&!validUvTransform(data,cursor,n,count))return -1;
                else if(order==16&&!validBillboard(data,cursor,n,count,reflected))return -1;
                else if(order==17){
                    if(n!=20||data.getInt(cursor+4)!=20||data.getInt(cursor+16)!=0||litDensity!=0)return -1;
                    float near=data.getFloat(cursor+8),far=data.getFloat(cursor+12);if(!Float.isFinite(near)||!Float.isFinite(far)||near<0||far<=near)return -1;
                }else if(order==18){
                    if(!iblSeen||n!=16||data.getInt(cursor+4)!=16||data.getInt(cursor+12)!=0||(data.getInt(20)&255)!=255)return -1;
                    float intensity=data.getFloat(cursor+8);if(!Float.isFinite(intensity)||intensity<0||intensity>16)return -1;
                }
                else if(order==19&&!validWater(data,cursor,n,count,reflected))return -1;
                else if(order==20&&!validThinTransmission(data,cursor,n,count,reflected))return -1;
                hookCatalogSeen |= order==8;hookDrawsSeen |= order==9;
                cursor+=n;last=order;
            }
            return last>=4 && !(hookCatalogSeen&&!hookDrawsSeen) && cursor==hud?start:-1;
        }
        if (data.getInt(0) == EFFECT_STREAM_MAGIC) {
            if (start < HEADER || length < 16 || (length & 3) != 0 || data.getInt(start) != 0x31584657 ||
                    data.getInt(start+4) != length || data.getInt(start+12) != 0) return -1;
            int blocks = data.getInt(start+8), last = 0, cursor = start+16;
            if (blocks < 0 || blocks > 4) return -1;
            for (int i = 0; i < blocks; i++) {
                if (hud-cursor < 8) return -1;
                int kind = data.getInt(cursor), bytes = data.getInt(cursor+4);
                int order = kind == 0x3154494c ? 1 : kind == 0x31443353 ? 2 : kind == 0x31443343 ? 3 :
                    kind == REFLECTION_MAGIC ? 4 : 0;
                cursor += 8;
                if (order <= last || bytes < 4 || (bytes & 3) != 0 || bytes > hud-cursor || data.getInt(cursor) != kind) return -1;
                if (order == 1 && !validLighting(data, cursor, cursor+bytes, count)) return -1;
                if (order == 4 && !validReflectionEnvelope(data, cursor, bytes, count)) return -1;
                last = order;
                cursor += bytes;
            }
            // Rust validates the full lighting, shader and reflection semantics as part of the draw.
            return cursor == hud ? start : -1;
        }
        if (length == 0) return hud;
        if (!validLighting(data, start, hud, count)) return -1;
        int shadowSize=data.getInt(start+8);
        if (data.getInt(0) == COMPOSABLE_STREAM_MAGIC && shadowSize!=0 && data.getFloat(start+36)>shadowSize*.5f) return -1;
        return start;
    }

    private static boolean validTiledLights(ByteBuffer data,int start,int length,int direct,boolean reflected){
        if(length<20 || direct<0)return false;
        int main=data.getInt(start+4),flags=data.getInt(start+8),mirrorDirect=data.getInt(start+12),mirrorTiled=data.getInt(start+16);
        if(main<0 || main>256 || flags<0 || flags>1 || (flags==1)!=reflected || mirrorDirect<0 || mirrorDirect>8 || mirrorTiled<0 || mirrorTiled>256 ||
            (flags==0 && (mirrorDirect!=0 || mirrorTiled!=0)) || (main!=0 && direct!=8) || (mirrorTiled!=0 && mirrorDirect!=8) ||
            length!=20+28*(main+mirrorDirect+mirrorTiled))return false;
        for(int row=0;row<main+mirrorDirect+mirrorTiled;row++)for(int lane=0;lane<7;lane++){
            float n=data.getFloat(start+20+28*row+4*lane);
            if(!Float.isFinite(n) || (lane>=3 && n<0) || (lane==3 && (row<main || row>=main+mirrorDirect) && n==0))return false;
        }
        return true;
    }

    private static boolean validMaterialMaps(ByteBuffer data,int start,int length,int count){
        if(length!=8+count*12 || length<8 || data.getInt(start+4)!=count)return false;
        boolean used=false;
        for(int row=start+8;row<start+length;row+=12){
            int emission=data.getInt(row),occlusion=data.getInt(row+4);
            float strength=data.getFloat(row+8);
            if(emission<0 || emission>255 || occlusion<0 || occlusion>255 || !Float.isFinite(strength) || strength<0 || strength>1)return false;
            used|=emission!=0 || occlusion!=0;
        }
        return used;
    }

    // SMP1 has no additional page IDs: verify its sparse bounded per-use
    // framing before page preparation and defer actual material-slot matching to Rust.
    private static boolean validSamplers(ByteBuffer data,int start,int length,int draws){
        if(length<8)return false;
        int rows=data.getInt(start+4);
        if(rows<1 || rows>1024 || length!=8+rows*12)return false;
        int last=-1;
        java.util.HashSet<Integer> states=new java.util.HashSet<>();
        for(int row=start+8;row<start+length;row+=12){
            int draw=data.getInt(row),slot=data.getInt(row+4),code=data.getInt(row+8);
            // Bit 13 allows only a valid anisotropic request to fit the GPU.
            if ((code & 0x2000) != 0 && (code & 0x780) == 0) return false;
            int minLod=(code & ~0x2000)>>>11;
            if(draw<0 || draw>=draws || slot<0 || slot>=5 || code<=0 || minLod>2 ||
                (code&3)==3 || ((code>>2)&3)==3 || ((code&0x780)!=0 && (code&0x70)!=0) ||
                (minLod!=0 && (code&0x7f0)!=0))return false;
            int key=draw*5+slot;if(key<=last)return false;last=key;
            states.add(code);if(states.size()>64)return false;
        }
        return true;
    }

    // The v10 E3D8 reflection block holds draw references, not imported page IDs.
    // Bound its framing here before scanning the shared draw table; the Rust
    // executor alone admits target ownership, transforms, feedback and reuse.
    private static boolean validReflectionEnvelope(ByteBuffer data, int start, int length, int count) {
        if (length < REFLECTION_HEADER || length > 65532 || data.getInt(start + 4) != length ||
                count < 1 || count > PlayerGraphics.MAX_QUADS) return false;
        int mirror = data.getInt(start + 36), receivers = data.getInt(start + 40);
        return mirror >= 0 && mirror <= count && receivers >= 1 && receivers <= count &&
            REFLECTION_HEADER + 4L * mirror + 12L * receivers == length;
    }

    private static boolean validLighting(ByteBuffer data, int start, int end, int count) {
        int length = end-start;
        if (start < HEADER || length < 128 || data.getInt(start) != 0x3154494c) return false;
        int points = data.getInt(start + 4), size = data.getInt(start + 8);
        if (points < 0 || points > 8 || length != 128 + points * 28 + ((count + 3) & ~3) ||
                (size != 0 && (size < 64 || size > 2048 || (size & (size - 1)) != 0))) return false;
        int policies = start + 128 + 28 * points;
        for (int p = start + 12; p < policies; p += 4) {
            float value = data.getFloat(p);
            int offset = p - start;
            boolean nonnegative = offset < 28 || offset == 32 || offset == 36 ||
                    (offset >= 116 && offset < 128) || (offset >= 128 && (offset - 128) % 28 >= 12);
            if (!Float.isFinite(value) || (nonnegative && value < 0)) return false;
        }
        for (int i = 0; policies + i < end; i++) {
            int policy = data.get(policies + i) & 255;
            if ((policy & ~15) != 0 || ((policy & 8) != 0 && (policy & 1) == 0) ||
                    (size == 0 && (policy & 11) != 0) || (i >= count && policy != 0)) return false;
        }
        return true;
    }

    // Reject v9 marker bytes if the actually linked native renderer is older.
    // Rust still owns the complete instance/draw relationship and range validation.
    static void requireAdvancedTransparency(ByteBuffer data,int composableVersion) {
        if (data.limit()<4 || data.getInt(0)!=COMPOSABLE_STREAM_MAGIC) return;
        if (data.limit()<184) throw new IllegalArgumentException("Invalid World3D composable envelope");
        int count=data.getInt(16)&0xffff,hud=hudOffset(data),end=lightingStart(data,hud,count);
        long start=176L+Integer.toUnsignedLong(data.getInt(172));
        if(count>PlayerGraphics.MAX_QUADS || start<180 || start>data.limit() || end<HEADER || end-132L*count<start+4)
            throw new IllegalArgumentException("Invalid World3D composable draw table");
        // Capability belongs to the linked native renderer, even for forged
        // direct packets that did not pass through the JS host adapter.
        if(composableVersion<20&&(data.getInt(16)>>>16)!=0&&data.getInt(end)==0x31584657){
            int blocks=data.getInt(end+8),at=end+16;
            for(int i=0;i<blocks;i++){
                if(composableVersion<13&&data.getInt(at)==0x314c4249)throw new IllegalArgumentException("World3D IBL requires renderer version 13");
                if(composableVersion<14&&data.getInt(at)==0x32444853)throw new IllegalArgumentException("World3D advanced shadows require renderer version 14");
                if(composableVersion<15&&data.getInt(at)==0x31545655)throw new IllegalArgumentException("World3D UV transforms require renderer version 15");
                if(composableVersion<16&&data.getInt(at)==0x314c4942)throw new IllegalArgumentException("World3D billboards require renderer version 16");
                if(composableVersion<17&&data.getInt(at)==0x32474f46)throw new IllegalArgumentException("World3D linear fog requires renderer version 17");
                if(composableVersion<18&&data.getInt(at)==0x31594b53)throw new IllegalArgumentException("World3D sky cube requires renderer version 18");
                if(composableVersion<19&&data.getInt(at)==0x31544157)throw new IllegalArgumentException("World3D water requires renderer version 19");
                if(composableVersion<20&&data.getInt(at)==0x314e5254)throw new IllegalArgumentException("World3D thin transmission requires renderer version 20");
                at+=8+data.getInt(at+4);
            }
        }
        int tag=data.getInt(176),groups=tag&0x3fffffff;long cursor=180,total=0,full=4;boolean advanced=false,large=tag<0,hdr=(tag&0x40000000)!=0;
        if(hdr && composableVersion<12)throw new IllegalArgumentException("World3D HDR instance colors require renderer version 12");
        if(large && composableVersion<12)throw new IllegalArgumentException("World3D large instances require renderer version 12");
        if(groups>64)throw new IllegalArgumentException("Invalid World3D instance groups");
        for(int i=0;i<groups;i++) {
            if(cursor+32>start)throw new IllegalArgumentException("Invalid World3D instance range");
            int at=(int)cursor,flags=data.getInt(at+12),rows=data.getInt(at+8);
            total+=rows;full+=32L+rows*((flags&1)!=0?80L:64L);
            if(rows<1 || rows>(large?16384:4096) || total>(large?24576:8192))throw new IllegalArgumentException("Invalid World3D instance row budget");
            if(flags<0 || flags>5)throw new IllegalArgumentException("Invalid World3D instance flags");
            advanced|=(flags&4)!=0;
            cursor+=32+64L*Integer.toUnsignedLong(data.getInt(at+20))+16L*Integer.toUnsignedLong(data.getInt(at+28));
            if(cursor>start)throw new IllegalArgumentException("Invalid World3D instance range");
        }
        if(cursor!=start || (large && data.limit()-(start-176)+full>2L*1024*1024))throw new IllegalArgumentException("Invalid World3D instance length");
        for(int at=end-count*132;at<end;at+=132) {
            int flags=data.getInt(at+92);
            if(((flags&128)!=0 && (flags&64)==0) || ((flags&64)!=0 && (flags&4)==0))
                throw new IllegalArgumentException("Invalid World3D transparency flags");
            advanced|=(flags&64)!=0;
        }
        if(advanced && composableVersion<9)throw new IllegalArgumentException("World3D advanced transparency requires renderer version 9");
    }

    // A single asset may provide both color and data views with different transfer functions.
    static void visitTexturePages(ByteBuffer data, IntConsumer visit) {
        visitTexturePages(data, visit, page -> {});
    }

    private static void visitPage(int page, IntConsumer sink) {
        if (page < 0 || page > 255) throw new IllegalArgumentException("Invalid World3D texture page");
        if (page != 0) sink.accept(page);
    }

    static void visitTexturePages(ByteBuffer data, IntConsumer color, IntConsumer linear) {
        if (data.limit() < 24 || !isTextured(data.getInt(0))) return;
        int draws = data.getInt(16) & 0xffff;
        int end = lightingStart(data, hudOffset(data), draws);
        int header = headerSize(data.getInt(0)), width = drawSize(data.getInt(0));
        if (end < header || draws < 0 || draws > PlayerGraphics.MAX_QUADS || (long) draws * width > end - header)
            throw new IllegalArgumentException("Invalid World3D draw table");
        for (int draw = end - draws * width; draw < end; draw += width) {
            visitPage(data.getInt(draw + DRAW), color);
            if (isSkinned(data.getInt(0))) {
                visitPage(data.getInt(draw + 96), linear);
                visitPage(data.getInt(draw + 100), linear);
            }
        }
        // The checked typed envelope is bounded. Visit MAT1 after
        // the ordinary draw slots, preserving independent color/data preparation.
        if(data.getInt(0)==COMPOSABLE_STREAM_MAGIC && (data.getInt(16)>>>16)!=0 && data.getInt(end)==0x31584657){
            int cursor=end+16,blocks=data.getInt(end+8);
            for(int i=0;i<blocks;i++){
                int kind=data.getInt(cursor),n=data.getInt(cursor+4);cursor+=8;
                if(kind==0x3154414d)for(int row=cursor+8;row<cursor+n;row+=12){
                    visitPage(data.getInt(row),color);visitPage(data.getInt(row+4),linear);
                }
                if(kind==0x314c4249){
                    IntConsumer view=(data.getInt(cursor+20)&1)!=0?color:linear;
                    for(int face=0;face<6;face++)visitPage(data.getInt(cursor+28+4*face),view);
                }
                cursor+=n;
            }
        }
    }

    private static boolean validAdvancedShadows(ByteBuffer data,int at,int n,int draws,int directCount){
        if(n<80||draws<1||draws>4096||data.getInt(at+4)!=n||data.getInt(at+28)!=0||
            data.getInt(at+32)!=draws||data.getInt(at+76)!=0)return false;
        int atlas=data.getInt(at+8),tiles=data.getInt(at+12),kind=data.getInt(at+16);
        if(atlas<128||atlas>2048||(atlas&(atlas-1))!=0||tiles<2||tiles>4||
            n!=80L+80L*tiles+4L*draws)return false;
        int main=data.getInt(at+20),mirror=data.getInt(at+24);
        for(int p=36;p<=72;p+=4)if(!Float.isFinite(data.getFloat(at+p)))return false;
        if(kind==1){
            float near=data.getFloat(at+36),blend=data.getFloat(at+72);
            if(main!=-1||mirror!=-1||near<=0||blend<=0||blend>=1)return false;
            double norm=0;for(int off=56;off<68;off+=4){double v=data.getFloat(at+off);norm+=v*v;}
            if(Math.abs(Math.sqrt(norm)-1)>1e-4)return false;
            for(int i=0;i<tiles;i++){float split=data.getFloat(at+40+4*i);if(split<=near)return false;near=split;}
            for(int i=tiles;i<4;i++)if(data.getInt(at+40+4*i)!=0)return false;
        }else if(kind==2){
            if(tiles!=4||main<0||main>=directCount||mirror< -1||mirror>=8)return false;
            for(int p=36;p<=72;p+=4)if(data.getInt(at+p)!=0)return false;
        }else return false;
        for(int i=0;i<tiles;i++){
            int tile=at+80+80*i;
            for(int p=0;p<=72;p+=4)if(!Float.isFinite(data.getFloat(tile+p)))return false;
            if(data.getFloat(tile+68)<0||data.getFloat(tile+72)<0||data.getFloat(tile+72)>atlas*.25f||data.getInt(tile+76)!=0)return false;
        }
        int allowedMask=(1<<tiles)-1;boolean hasCaster=false;
        for(int i=0;i<draws;i++){
            int row=data.getInt(at+80+80*tiles+4*i),mask=row&15;
            if((row&~63)!=0||(mask&~allowedMask)!=0||((row&32)!=0&&(mask==0||(row&16)!=0)))return false;
            hasCaster|=mask!=0;
        }
        return hasCaster;
    }
    private static boolean validIbl(ByteBuffer data,int at,int n,int draws){
        if(n!=60L+8L*draws||n<60||data.getInt(at+4)!=n||data.getInt(at+8)==0||data.getInt(at+12)==0||
            data.getInt(at+52)!=draws||data.getInt(at+56)!=0)return false;
        int edge=data.getInt(at+16),flags=data.getInt(at+20);float intensity=data.getFloat(at+24);
        if(edge<1||edge>1024||(edge&(edge-1))!=0||(flags&~15)!=0||!Float.isFinite(intensity)||intensity<0||intensity>16)return false;
        for(int i=0;i<6;i++){int slot=data.getInt(at+28+4*i);if(slot<1||slot>255)return false;}
        for(int i=0;i<draws;i++){
            float value=data.getFloat(at+60+8*i);
            if(!Float.isFinite(value)||value<0||value>16||(data.getInt(at+64+8*i)&~1)!=0)return false;
        }
        return true;
    }
    private static boolean validSceneScale(ByteBuffer data,int at,int n){
        if(n!=24||data.getInt(at+20)!=0)return false;
        int w=data.getInt(at+4),h=data.getInt(at+8),pw=data.getInt(at+12),ph=data.getInt(at+16);
        return w>=1&&h>=1&&pw>=1&&ph>=1&&pw<=4096&&ph<=4096&&w<=pw&&h<=ph&&Math.abs((long)w*ph-(long)h*pw)<=pw+ph;
    }

    private static boolean validPost(ByteBuffer data,int start,int length){
        if(length!=48)return false;
        int flags=data.getInt(start+4),levels=data.getInt(start+8);
        if((flags&~3)!=0 || data.getInt(start+12)!=0 || ((flags&1)!=0?(levels<1||levels>6):levels!=0))return false;
        float[] lo={.25f,0,0,0,0,0,0,0},hi={4,16,1,4,1,4,2,2};
        for(int i=0;i<8;i++){float value=data.getFloat(start+16+i*4);
            if(!Float.isFinite(value)||value<lo[i]||value>hi[i]||((flags&1)==0&&i>=1&&i<=3&&value!=0))return false;}
        return true;
    }

    // A definition refers to a slice of an immutable command already owned by the tape.
    private static final class Definition {
        final byte[] bytes;
        final int start, length, maxJoint;
        Definition(byte[] bytes, int start, int length, int maxJoint) {
            this.bytes = bytes; this.start = start; this.length = length; this.maxJoint = maxJoint;
        }
    }

    static final class GeometryState {
        final int hudOffset;
        private final int id, format, tailOffset, fullLength;
        private final Map<Integer, Definition> visible;

        GeometryState(int id, int format, int tailOffset, int hudOffset, int fullLength,
                      Map<Integer, Definition> visible) {
            this.id = id; this.format = format; this.tailOffset = tailOffset;
            this.hudOffset = hudOffset; this.fullLength = fullLength; this.visible = visible;
        }

        boolean incremental() { return isDelta(format); }

        // Materialize only the requested recovery frame. Draw order, page slots, HUD and
        // camera come verbatim from that tick; definitions follow their first draw.
        byte[] complete(byte[] original) {
            if (!incremental()) return original;
            ByteBuffer out = ByteBuffer.allocate(fullLength).order(ByteOrder.LITTLE_ENDIAN);
            out.put(original, 0, HEADER);
            out.putInt(0, fullFormat(format));
            out.putInt(12, visible.size());
            if (isSkinned(format)) out.put(original, HEADER + 4, 4);
            for (Definition geometry : visible.values()) out.put(geometry.bytes, geometry.start, geometry.length);
            out.put(original, tailOffset, original.length - tailOffset);
            return out.array();
        }
    }

    private static boolean hasPage(int id, Map<Integer, PlayerGraphics.Page> pages) {
        return id == 0 || (id > 0 && id <= 255 && pages.containsKey(id));
    }

    // Validate both the compact stream and the equivalent full packet before accepting a frame.
    static GeometryState validate(byte[] owned, Map<Integer, PlayerGraphics.Page> pages,
                                  GeometryState previous) throws IOException {
        ByteBuffer data = ByteBuffer.wrap(owned).order(ByteOrder.LITTLE_ENDIAN);
        if (data.limit() >= 4 && isStreamed(data.getInt(0)))
            throw new IOException("Recording streamed World3D geometry is not supported");
        int end = hudOffset(data);
        if (end < HEADER) throw invalid();
        int format = data.getInt(0), header = headerSize(format);
        boolean delta = isDelta(format), textured = isTextured(format);
        if (delta && (previous == null || previous.id != data.getInt(HEADER) ||
                fullFormat(previous.format) != fullFormat(format))) throw invalid();
        boolean skinned = isSkinned(format);
        int stride = skinned ? 68 : textured ? 32 : 24, drawBytes = drawSize(format);
        int geometries = data.getInt(12), draws = data.getInt(16) & 0xffff;
        int drawEnd = lightingStart(data, end, draws);
        if ((data.getInt(20) & 255) != 255 || geometries < 0 || geometries > 64 ||
            draws < 0 || draws > PlayerGraphics.MAX_QUADS || (long) draws * drawBytes > drawEnd - header) throw invalid();
        for (int offset = 24; offset < HEADER; offset += 4) {
            float value = data.getFloat(offset);
            if (!Float.isFinite(value) || (offset >= 112 && value < 0)) throw invalid();
        }
        int drawOffset = drawEnd - draws * drawBytes, cursor = header;
        int paletteBytes = skinned ? data.getInt(header - 4) : 0;
        if (paletteBytes < 0 || paletteBytes > drawOffset - header || (paletteBytes & 3) != 0) throw invalid();
        int tailOffset = drawOffset - paletteBytes;
        Map<Integer, Definition> defined = new LinkedHashMap<>();
        for (int i = 0; i < geometries; i++) {
            if (cursor > tailOffset - 12) throw invalid();
            int id = data.getInt(cursor), vertices = data.getInt(cursor + 4), indices = data.getInt(cursor + 8);
            int start = cursor;
            cursor += 12;
            if (id == 0 || defined.containsKey(id) || vertices < 3 || indices < 3 || indices % 3 != 0 ||
                (long) vertices * stride + (long) indices * 4 > tailOffset - cursor) throw invalid();
            int maxJoint = 0;
            for (int vertex = 0; vertex < vertices; vertex++, cursor += stride) {
                for (int p = 0; p < stride; p += 4) {
                    if (skinned && p == 32) {
                        for (int lane = 0; lane < 4; lane++) maxJoint = Math.max(maxJoint, data.get(cursor + p + lane) & 255);
                    } else {
                        float value = data.getFloat(cursor + p);
                        if (!Float.isFinite(value) || (skinned && p >= 36 && (value < 0 || value > 1))) throw invalid();
                    }
                }
            }
            if (maxJoint >= MAX_JOINTS) throw invalid();
            for (int stop = cursor + indices * 4; cursor < stop; cursor += 4) {
                int index = data.getInt(cursor);
                if (index < 0 || index >= vertices) throw invalid();
            }
            defined.put(id, new Definition(owned, start, cursor - start, maxJoint));
        }
        if (cursor != tailOffset) throw invalid();
        int[] palettes = skinned ? new int[Math.min(draws, paletteBytes / 68) + 1] : null;
        int paletteCount = 0;
        while (cursor < drawOffset) {
            int joints = data.getInt(cursor);
            cursor += 4;
            if (joints < 1 || joints > MAX_JOINTS || joints * 64 > drawOffset - cursor ||
                    ++paletteCount >= palettes.length) throw invalid();
            palettes[paletteCount] = joints;
            for (int stop = cursor + joints * 64; cursor < stop; cursor += 4)
                if (!Float.isFinite(data.getFloat(cursor))) throw invalid();
        }
        // Legacy full frames may define an undrawn mesh. Delta residency matches
        // the native receiver: retire every ID absent from this complete draw list.
        Map<Integer, Definition> visible = delta ? new LinkedHashMap<>() : defined;
        int fullLength = delta ? headerSize(fullFormat(format)) + owned.length - tailOffset : owned.length;
        for (; cursor < drawEnd; cursor += drawBytes) {
            int id = data.getInt(cursor);
            if (!visible.containsKey(id)) {
                if (!delta || visible.size() >= 64) throw invalid();
                Definition geometry = defined.get(id);
                if (geometry == null) geometry = previous.visible.get(id);
                if (geometry == null || geometry.length > byteLimit(format) - fullLength) throw invalid();
                visible.put(id, geometry);
                fullLength += geometry.length;
            }
            if (textured) {
                int page = data.getInt(cursor + DRAW), flags = data.getInt(cursor + DRAW + 4);
                if (!hasPage(page, pages) || (flags & ~(skinned ? 3 : 1)) != 0) throw invalid();
            }
            if (skinned) {
                int palette = data.getInt(cursor + 104);
                if (!hasPage(data.getInt(cursor + 96), pages) || !hasPage(data.getInt(cursor + 100), pages) ||
                        palette < 0 || palette > paletteCount ||
                        (palette != 0 && visible.get(id).maxJoint >= palettes[palette]) ||
                        !Float.isFinite(data.getFloat(cursor + 108)) || !Float.isFinite(data.getFloat(cursor + 112))) throw invalid();
                for (int p = 116; p < SKINNED_DRAW; p += 4) {
                    float value = data.getFloat(cursor + p);
                    if (!Float.isFinite(value) || value < 0) throw invalid();
                }
            }
            for (int p = 4; p < DRAW; p += 4) {
                float value = data.getFloat(cursor + p);
                if (!Float.isFinite(value) || (p >= 68 && (value < 0 || value > 1))) throw invalid();
            }
        }
        if (delta && !visible.keySet().containsAll(defined.keySet())) throw invalid();
        if (delta && defined.isEmpty() && sameDefinitionOrder(visible, previous.visible))
            visible = previous.visible;
        return new GeometryState(data.getInt(4), format, tailOffset, end, fullLength, visible);
    }

    // Preserve first-draw order for recovery even when a camera reorders unchanged meshes.
    private static boolean sameDefinitionOrder(Map<Integer, Definition> current, Map<Integer, Definition> previous) {
        if (current.size() != previous.size()) return false;
        Iterator<Definition> prior = previous.values().iterator();
        for (Definition definition : current.values()) if (definition != prior.next()) return false;
        return true;
    }

    private static IOException invalid() { return new IOException("Invalid World3D project frame"); }
}
