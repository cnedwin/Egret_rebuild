// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;
import java.util.Collections;
import java.util.concurrent.FutureTask;

/** Exercises the command representation shipped in the WebView AAR, without a device. */
public final class WebViewFrameTransportTest {
    private static void check(boolean value){if(!value)throw new AssertionError();}
    private static void worldBudget(int magic, int limit) {
        int[] words = new int[limit / Integer.BYTES];
        words[0] = ByteOrder.nativeOrder() == ByteOrder.LITTLE_ENDIAN ? magic : Integer.reverseBytes(magic);
        byte[] packet = PlayerScripts.unpackCommandWords(words);
        if (packet == null || packet.length != limit || ByteBuffer.wrap(packet).order(ByteOrder.LITTLE_ENDIAN).getInt() != magic
                || PlayerScripts.unpackCommandWords(Arrays.copyOf(words, words.length + 1)) != null)
            throw new AssertionError("World packet budget or wire format changed: " + Integer.toHexString(magic));
    }

    private static void refuse(PlayerFramePacket.Pool pool, ByteBuffer source, int offset, int length) {
        try {
            pool.copy(source, offset, length);
            throw new AssertionError("Invalid direct frame accepted");
        } catch (IOException expected) { }
    }

    private static void directFrames() throws Exception {
        PlayerFramePacket.Pool pool = new PlayerFramePacket.Pool();
        ByteBuffer raw = ByteBuffer.allocateDirect(100).order(ByteOrder.LITTLE_ENDIAN);
        raw.position(9);
        raw.putInt(9, 0x38524745).putInt(13, 12).put(25, (byte)255).put(40, (byte)77);
        PlayerFramePacket prior = pool.copy(raw, 9, 32);
        ByteBuffer view = prior.view();
        check(raw.position() == 9 && prior.heap == null && view.isDirect() && view.isReadOnly());
        check(view.remaining() == 32 && view.capacity() == 32 && view.getInt(4) == 12);
        view.position(8);
        check(prior.view().position() == 0 && PlayerStaticFrame.opaqueView(prior.view()));
        raw.putInt(13, 13);
        PlayerFramePacket equivalent = pool.copy(raw, 9, 32);
        check(PlayerStaticFrame.sameOpaqueViews(prior.view(), equivalent.view()));
        equivalent.retire();
        raw.put(40, (byte)78);
        PlayerFramePacket next = pool.copy(raw, 9, 32);
        equivalent.retire();
        PlayerFramePacket nested = pool.copy(raw, 9, 24);
        check(nested.view().capacity() == 24);
        check(!PlayerStaticFrame.sameOpaqueViews(prior.view(), next.view()));
        check(next.view().get(31) == 78 && prior.view().get(31) == 77);
        try { equivalent.view(); throw new AssertionError("Retired storage escaped"); }
        catch (IllegalStateException expected) { }
        byte[] archive = next.archive();
        next.retire();
        raw.putInt(13, 199);
        PlayerFramePacket shortPacket = pool.copy(raw, 9, 24);
        check(shortPacket.view().capacity() == 24 && shortPacket.view().getInt(4) == 199);
        check(archive.length == 32 && archive[4] == 13 && archive[31] == 78);
        // No GL-side reader may depend on a live VM, current slot or source cursor.
        FutureTask<Boolean> render = new FutureTask<>(() -> prior.view().getInt(4) == 12 && prior.view().get(31) == 77);
        new Thread(render).start();
        check(render.get());
        prior.retire();
        nested.retire();
        shortPacket.retire();

        refuse(pool, raw, -1, 24);
        refuse(pool, raw, Integer.MAX_VALUE, 24);
        refuse(pool, raw, 9, 23);
        refuse(pool, raw, 77, 24);
        ByteBuffer limited = raw.duplicate();
        limited.limit(24);
        refuse(pool, limited, 32, 24);
        refuse(pool, limited, 1, 24);
        check(limited.limit() == 24);
        int cap = WorldProjectPacket.TEXTURED_LIMIT;
        ByteBuffer large = ByteBuffer.allocateDirect(cap + 1).order(ByteOrder.LITTLE_ENDIAN);
        large.putInt(0, 0x38524745);
        refuse(pool, large, 0, PlayerGraphics.MAX_FRAME_BYTES + 1);
        large.putInt(0, WorldProjectPacket.TEXTURED_MAGIC);
        refuse(pool, large, 0, cap + 1);
        PlayerFramePacket complete = pool.copy(large, 0, cap);
        check(complete.view().isDirect() && complete.view().capacity() == cap);
        large.putInt(0, WorldProjectPacket.TEXTURED_DELTA_MAGIC);
        PlayerFramePacket rejected = pool.copy(large, 0, 164);
        check(WorldProjectPacket.recovers(rejected.view(), complete.view()));
        large.putInt(4, 3).putInt(0, WorldProjectPacket.TEXTURED_MAGIC);
        check(!WorldProjectPacket.recovers(rejected.view(), pool.copy(large, 0, 160).view()));
        large.putInt(0, WorldProjectPacket.BATCH_MAGIC);
        PlayerFramePacket batch = pool.copy(large, 0, 96);
        large.putInt(4, 4);
        check(batch.heap.length == 96 && batch.view().getInt(4) == 3);
        check(pool.copy(ByteBuffer.wrap(batch.heap), 0, 96).heap != batch.heap);
        complete.retire();
        rejected.retire();
    }

    public static void main(String[] args) throws Exception {
        directFrames();
        for (int length : new int[]{24, 5208, PlayerGraphics.MAX_FRAME_BYTES}) {
            byte[] source = new byte[length + 8];
            for (int i = 0; i < source.length; i++) source[i] = (byte)(i * 73 + 127);
            int[] words = new int[length / Integer.BYTES];
            ByteBuffer.wrap(source, 4, length).order(ByteOrder.nativeOrder()).asIntBuffer().get(words);
            byte[] packet = PlayerScripts.unpackCommandWords(words);
            Arrays.fill(words, 0);
            if (!Arrays.equals(packet, Arrays.copyOfRange(source, 4, 4 + length))) {
                throw new AssertionError("Command slice or ownership changed at " + length + " bytes");
            }
        }
        worldBudget(WorldProjectPacket.TEXTURED_MAGIC, WorldProjectPacket.TEXTURED_LIMIT);
        worldBudget(WorldProjectPacket.TEXTURED_DELTA_MAGIC, WorldProjectPacket.TEXTURED_LIMIT);
        worldBudget(WorldProjectPacket.SKINNED_MAGIC, WorldProjectPacket.TEXTURED_LIMIT);
        worldBudget(WorldProjectPacket.SKINNED_DELTA_MAGIC, WorldProjectPacket.TEXTURED_LIMIT);
        worldBudget(WorldProjectPacket.INSTANCE_STREAM_MAGIC, WorldProjectPacket.TEXTURED_LIMIT);
        worldBudget(0x41443345, WorldProjectPacket.TEXTURED_LIMIT);
        worldBudget(0x42443345, WorldProjectPacket.TEXTURED_LIMIT);
        worldBudget(WorldProjectPacket.DELTA_MAGIC, PlayerGraphics.MAX_FRAME_BYTES);
        worldBudget(WorldProjectPacket.LAYER_FRAME_MAGIC,WorldProjectPacket.LAYER_WIRE_LIMIT+512*72);
        ByteBuffer layer=ByteBuffer.allocate(120).order(ByteOrder.LITTLE_ENDIAN);
        layer.putInt(WorldProjectPacket.LAYER_FRAME_MAGIC).putInt(120).putInt(24).putInt(1).putInt(0).putInt(0);
        layer.position(96);layer.putInt(0x32524745).putInt(17).putInt(100).putInt(60).putInt(255).putInt(0);
        check(WorldProjectPacket.stageOffset(layer)==96&&WorldProjectPacket.frameId(layer.array())==17);
        ByteBuffer staged = ByteBuffer.allocateDirect(layer.capacity());
        staged.put(layer.array());
        PlayerFramePacket command = new PlayerFramePacket.Pool().copy(staged, 0, staged.capacity());
        PlayerGraphics.Frame draw = new PlayerGraphics.Frame(1, command, Collections.emptyMap(),
            WorldProjectPacket.Batches.EMPTY, null);
        check(draw.id() == 17 && draw.bytes == null);
        layer.putInt(12,513);check(WorldProjectPacket.stageOffset(layer)==-1);
        ByteBuffer mixed=ByteBuffer.allocate(304).order(ByteOrder.LITTLE_ENDIAN);
        mixed.putInt(0,WorldProjectPacket.COMPOSABLE_STREAM_MAGIC).putInt(4,123).putInt(8,120);
        mixed.position(184);mixed.putInt(WorldProjectPacket.LAYER_WORLD_HUD_MAGIC).putInt(120).putInt(24).putInt(1).putInt(0).putInt(0);
        mixed.position(280);mixed.putInt(0x37524745).putInt(123).putInt(100).putInt(60).putInt(0).putInt(0);
        check(WorldProjectPacket.stageOffset(mixed)==280&&WorldProjectPacket.frameId(mixed.array())==123);
        WorldProjectPacket.requireLayeredHud(mixed,2);WorldProjectPacket.requireAffineClip(mixed,7,1);
        try{WorldProjectPacket.requireLayeredHud(mixed,1);throw new AssertionError();}catch(IllegalArgumentException expected){}
        try{WorldProjectPacket.requireAffineClip(mixed,6,1);throw new AssertionError();}catch(IllegalArgumentException expected){}
        mixed.putInt(284,124);check(WorldProjectPacket.stageOffset(mixed)==-1);
        mixed.putInt(284,123).putInt(296,255);check(WorldProjectPacket.stageOffset(mixed)==-1);
        ByteBuffer coded=ByteBuffer.allocate(48).order(ByteOrder.LITTLE_ENDIAN);
        coded.putInt(WorldProjectPacket.CODED_COLOR_MAGIC).putInt(9).putInt(48).putInt(24).putInt(0).putInt(0);
        coded.putInt(0x32524745).putInt(9).putInt(100).putInt(60).putInt(255).putInt(0);
        check(WorldProjectPacket.stageOffset(coded)==24&&WorldProjectPacket.frameId(coded.array())==9);
        WorldProjectPacket.requireSrgbBlend(coded,1);
        try{WorldProjectPacket.requireSrgbBlend(coded,0);throw new AssertionError();}catch(IllegalArgumentException expected){}
        ByteBuffer codedWorld=ByteBuffer.allocate(232).order(ByteOrder.LITTLE_ENDIAN);
        codedWorld.putInt(0,WorldProjectPacket.COMPOSABLE_STREAM_MAGIC).putInt(4,9).putInt(8,48);
        codedWorld.position(184);codedWorld.put(coded.array());codedWorld.putInt(224,0);
        check(WorldProjectPacket.stageOffset(codedWorld)==208&&WorldProjectPacket.frameId(codedWorld.array())==9);
        WorldProjectPacket.requireSrgbBlend(codedWorld,1);
        try{WorldProjectPacket.requireSrgbBlend(codedWorld,0);throw new AssertionError();}catch(IllegalArgumentException expected){}
        codedWorld.putInt(212,8);check(WorldProjectPacket.stageOffset(codedWorld)==-1);
        if (PlayerScripts.unpackCommandWords(null) != null
                || PlayerScripts.unpackCommandWords(new int[5]) != null
                || PlayerScripts.unpackCommandWords(new int[PlayerGraphics.MAX_FRAME_BYTES / Integer.BYTES + 1]) != null) {
            throw new AssertionError("Invalid word count accepted");
        }
    }
}
