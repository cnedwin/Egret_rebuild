// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/** Runs on a host JDK against the actual player classes, without an Activity or GL context. */
public final class ProjectReplayTapeTest {
    private static final int W = 360, H = 640;
    private interface Checked { void run() throws Exception; }
    private static void require(boolean passes) {
        if (!passes) throw new AssertionError();
    }
    private static void reject(Checked operation) throws Exception {
        try { operation.run(); } catch (IOException expected) { return; }
        throw new AssertionError("Expected an invalid tape to be rejected");
    }
    private static byte[] packet(int id, int slot) {
        ByteBuffer b = ByteBuffer.allocate(88).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(0x32524745).putInt(id).putInt(W).putInt(H).putInt(0x123456ff).putInt(1);
        b.put((byte)slot).put((byte)0xa0).put((byte)0x21).put((byte)0xfe).putFloat(0.75f);
        return b.array();
    }
    private static PlayerGraphics.Page page(int value) {
        return new PlayerGraphics.Page(1, 1, new byte[]{(byte)value, 25, (byte)190, (byte)127});
    }
    private static Map<Integer, PlayerGraphics.Page> slots(PlayerGraphics.Page page, boolean reverse) {
        Map<Integer, PlayerGraphics.Page> pages = new HashMap<>();
        pages.put(reverse ? 9 : 2, page);
        pages.put(reverse ? 2 : 9, page);
        return Collections.unmodifiableMap(pages);
    }
    private static ProjectReplayTape.Recorder fixture(boolean reverse) throws Exception {
        ProjectReplayTape.Recorder recorder = new ProjectReplayTape.Recorder(W, H);
        PlayerGraphics.Page first = page(120), second = page(36);
        first.data.position(2);
        Map<Integer, PlayerGraphics.Page> a = slots(first, reverse);
        Map<Integer, PlayerGraphics.Page> b = Collections.singletonMap(9, second);
        for (int i = 0; i < ProjectReplayTape.FRAMES; i++) {
            Map<Integer, PlayerGraphics.Page> pages = i < 2 ? a : i == 2 ? Collections.emptyMap() : b;
            int slot = i < 2 ? 2 : i == 2 ? 0 : 9;
            byte[] original = packet(i, slot);
            require(recorder.add(new PlayerGraphics.Frame(7, original, pages)) == (i == ProjectReplayTape.FRAMES - 1));
            original[16] = 0; // The captured packet owns its bytes.
        }
        require(first.data.position() == 2);
        return recorder;
    }

    private static void malformed(File file, byte[] original, int at, int value, boolean resign) throws Exception {
        byte[] bytes = original.clone();
        ByteBuffer.wrap(bytes).putInt(at, value);
        if (resign) {
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            sha.update(bytes, 0, bytes.length - 32);
            System.arraycopy(sha.digest(), 0, bytes, bytes.length - 32, 32);
        }
        Files.write(file.toPath(), bytes);
        reject(() -> ProjectReplayTape.read(file, W, H));
    }

    private static byte[] atlasPacket(int frameId, int width, int trimX, int turn) {
        ByteBuffer data = ByteBuffer.allocate(112).order(ByteOrder.LITTLE_ENDIAN);
        data.put(packet(frameId, 9));
        data.putInt(0, 0x33524745);
        // The single captured texel occupies one pixel inside a larger logical image.
        data.put(25, (byte)255).put(26, (byte)255).put(27, (byte)255);
        data.putFloat(40, 3f).putFloat(52, 3f);
        data.putFloat(64, 1f).putFloat(68, 1f).putFloat(80, W).putFloat(84, H);
        data.putInt(0).putInt(width).putInt(3).putInt(trimX).putInt(1).putInt(turn);
        return data.array();
    }

    private static void atlasReplay(File file) throws Exception {
        Map<Integer, PlayerGraphics.Page> pages = Collections.singletonMap(9, page(120));
        ProjectReplayTape.Recorder recorder = new ProjectReplayTape.Recorder(W, H);
        for (int i = 0; i < ProjectReplayTape.FRAMES; i++) {
            byte[] bytes = i % 2 == 0 ? atlasPacket(i, 3, 1, 1) : packet(i, 9);
            recorder.add(new PlayerGraphics.Frame(4, bytes, pages));
        }
        recorder.write(file);
        ProjectReplayTape replay = ProjectReplayTape.read(file, W, H);
        require(Arrays.equals(replay.frame(0, 5).bytes, atlasPacket(0, 3, 1, 1)));
        require(Arrays.equals(replay.frame(1, 5).bytes, packet(1, 9)));

        ProjectReplayTape.Recorder empty = new ProjectReplayTape.Recorder(W, H);
        byte[] good = atlasPacket(0, 3, 1, 3);
        for (byte[] bad : new byte[][] {Arrays.copyOf(good, 88), Arrays.copyOf(good, 111),
                Arrays.copyOf(good, 136), atlasPacket(0, 3, 3, 0), atlasPacket(0, 1 << 21, 0, 0),
                atlasPacket(0, 3, 0, 4)}) {
            reject(() -> empty.add(new PlayerGraphics.Frame(2, bad, pages)));
        }
        for (int at : new int[]{0, 24, 88}) {
            byte[] bad = good.clone();
            if (at == 0) ByteBuffer.wrap(bad).order(ByteOrder.LITTLE_ENDIAN).putInt(0x32524745);
            else if (at == 24) bad[at] = 0;
            else bad[at] = 1;
            reject(() -> empty.add(new PlayerGraphics.Frame(2, bad, pages)));
        }
        byte[] two = new byte[24 + 2 * 64 + 2 * 24];
        ByteBuffer buffer = ByteBuffer.wrap(two).order(ByteOrder.LITTLE_ENDIAN);
        buffer.put(good, 0, 88).put(good, 24, 64).put(good, 88, 24).put(good, 88, 24);
        buffer.putInt(20, 2);
        reject(() -> empty.add(new PlayerGraphics.Frame(2, two, pages))); // Duplicate draw ordinal.
        buffer.putInt(152, 1);
        reject(() -> empty.add(new PlayerGraphics.Frame(2, two, pages))); // Out of order.
        buffer.putInt(152, 0).putInt(176, 1);
        require(empty.size() == 0);
        empty.add(new PlayerGraphics.Frame(2, two, pages));
        require(empty.size() == 1);
    }


    private static byte[] indexedPacket(int id, boolean mapped) {
        ByteBuffer b = ByteBuffer.allocate(24 + 52 + (mapped ? 20 : 0) + 3 * 16 + 3 * 4)
            .order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(0x34524745).putInt(id).putInt(W).putInt(H).putInt(0x123456ff).putInt(1);
        b.putInt(mapped ? 3 : 2).putInt(9).putFloat(1);
        for (float f : new float[]{0, 0, W, H, 0, 0, 1, 1}) b.putFloat(f);
        b.putInt(3).putInt(3);
        if (mapped) b.putInt(4).putInt(5).putInt(1).putInt(2).putInt(1);
        for (float f : new float[]{8, 8, 0, 0, 24, 8, 1, 0, 8, 24, 0, 1}) b.putFloat(f);
        b.putInt(2).putInt(0).putInt(1);
        return b.array();
    }

    private static byte[] mixedPacket(int id) {
        byte[] atlas = atlasPacket(id, 3, 1, 1);
        byte[] plainMesh = indexedPacket(id, false);
        byte[] mappedMesh = indexedPacket(id, true);
        ByteBuffer b = ByteBuffer.allocate(24 + 68 + 88 + plainMesh.length - 24 + mappedMesh.length - 24)
            .order(ByteOrder.LITTLE_ENDIAN);
        b.put(plainMesh, 0, 24).putInt(20, 4);
        b.putInt(0).put(atlas, 24, 64);
        b.put(plainMesh, 24, plainMesh.length - 24);
        b.putInt(1).put(atlas, 24, 64).put(atlas, 92, 20);
        b.put(mappedMesh, 24, mappedMesh.length - 24);
        return b.array();
    }

    private static byte[] isolatedPacket(int id) {
        byte[] quad = packet(id, 0);
        ByteBuffer b = ByteBuffer.allocate(24 + 28 + 68 + 4).order(ByteOrder.LITTLE_ENDIAN);
        b.put(quad, 0, 24).putInt(0, 0x36524745).putInt(20, 3);
        b.putInt(128).putInt(2).putFloat(0).putFloat(0).putFloat(W).putFloat(H).putFloat(3);
        b.putInt(0).put(quad, 24, 64).putInt(129);
        // The draw begins at byte 56. Use the whole UV region and logical surface.
        b.putFloat(96, 1).putFloat(100, 1).putFloat(112, W).putFloat(116, H);
        return b.array();
    }

    private static void effectReplay(File file) throws Exception {
        ProjectReplayTape.Recorder recorder = new ProjectReplayTape.Recorder(W, H);
        byte[] original = isolatedPacket(0);
        for (int[] edit : new int[][]{{24, 129}, {28, 0}, {28, 32}, {48, 0x7fc00000}, {48, 0x41200000}, {120, 128}, {20, 2},
                {60, 0x7fc00000}, {64, 0x4c000000}, {96, 0}, {116, 0x7fc00000}}) {
            byte[] bad = original.clone();
            ByteBuffer.wrap(bad).order(ByteOrder.LITTLE_ENDIAN).putInt(edit[0], edit[1]);
            reject(() -> recorder.add(new PlayerGraphics.Frame(1, bad, Collections.emptyMap())));
        }
        for (int i = 0; i < ProjectReplayTape.FRAMES; i++)
            recorder.add(new PlayerGraphics.Frame(1, isolatedPacket(i), Collections.emptyMap()));
        recorder.write(file);
        ProjectReplayTape tape = ProjectReplayTape.read(file, W, H);
        require(Arrays.equals(tape.frame(2, 1).bytes, isolatedPacket(2)));
    }

    private static byte[] maskedPacket(int id) {
        byte[] old = isolatedPacket(id);
        ByteBuffer b=ByteBuffer.allocate(old.length+44).order(ByteOrder.LITTLE_ENDIAN);
        b.put(old,0,52).putInt(28,10).putInt(9);
        for (float value : new float[]{1,0,0,1,0,0,0,0,8,8}) b.putFloat(value);
        b.put(old,52,old.length-52);
        return b.array();
    }
    private static void maskReplay(File file) throws Exception {
        ProjectReplayTape.Recorder recorder=new ProjectReplayTape.Recorder(W,H);
        byte[] original=maskedPacket(0);
        Map<Integer,PlayerGraphics.Page> pages=Collections.singletonMap(9,page(80));
        reject(() -> recorder.add(new PlayerGraphics.Frame(1,original,Collections.emptyMap())));
        for (int[] edit : new int[][]{{52,0},{56,0},{56,0x7fc00000},{88,0xbf800000},{28,16}}) {
            byte[] invalid=original.clone();
            ByteBuffer.wrap(invalid).order(ByteOrder.LITTLE_ENDIAN).putInt(edit[0],edit[1]);
            reject(() -> recorder.add(new PlayerGraphics.Frame(1,invalid,pages)));
        }
        for (int i=0;i<ProjectReplayTape.FRAMES;i++)
            recorder.add(new PlayerGraphics.Frame(1,maskedPacket(i),pages));
        recorder.write(file);
        ProjectReplayTape tape=ProjectReplayTape.read(file,W,H);
        require(Arrays.equals(tape.frame(2,1).bytes,maskedPacket(2)));
    }

    private static void materialReplay() throws Exception {
        byte[] mesh = indexedPacket(0, false);
        ByteBuffer colored = ByteBuffer.allocate(mesh.length + 3 * 16).order(ByteOrder.LITTLE_ENDIAN);
        colored.put(mesh, 0, 76).putInt(0, 0x35524745).putInt(24, 2 | 8 | 32);
        for (int i = 0; i < 3; i++) {
            colored.put(mesh, 76 + 16*i, 16);
            for (float c : new float[]{0.25f, 0.5f, 0.7f, 1f}) colored.putFloat(c);
        }
        colored.put(mesh, mesh.length - 12, 12);
        Map<Integer, PlayerGraphics.Page> pages = Collections.singletonMap(9, page(100));
        ProjectReplayTape.Recorder recorder = new ProjectReplayTape.Recorder(W, H);
        for (int[] edit : new int[][]{{24, 64}, {24, 2 | 4 | 8}, {92, 0x7fc00000}, {92, 0xbf800000}}) {
            byte[] bad = colored.array().clone();
            ByteBuffer.wrap(bad).order(ByteOrder.LITTLE_ENDIAN).putInt(edit[0], edit[1]);
            reject(() -> recorder.add(new PlayerGraphics.Frame(1, bad, pages)));
        }
        recorder.add(new PlayerGraphics.Frame(1, colored.array(), pages));
        require(recorder.size() == 1);
    }

    private static void indexedReplay(File file) throws Exception {
        Map<Integer, PlayerGraphics.Page> pages = Collections.singletonMap(9, page(100));
        ProjectReplayTape.Recorder recorder = new ProjectReplayTape.Recorder(W, H);
        for (int i = 0; i < ProjectReplayTape.FRAMES; i++) {
            byte[] bytes = i % 3 == 0 ? mixedPacket(i) :
                i % 3 == 1 ? indexedPacket(i, true) : atlasPacket(i, 3, 1, 1);
            recorder.add(new PlayerGraphics.Frame(4, bytes, pages));
        }
        recorder.write(file);
        ProjectReplayTape replay = ProjectReplayTape.read(file, W, H);
        require(Arrays.equals(mixedPacket(0), replay.frame(0, 9).bytes));
        require(Arrays.equals(indexedPacket(1, true), replay.frame(1, 9).bytes));
        require(replay.frame(0, 9).pages == replay.frame(1, 9).pages);

        ProjectReplayTape.Recorder empty = new ProjectReplayTape.Recorder(W, H);
        byte[] good = indexedPacket(0, false);
        for (int[] edit : new int[][]{{24, 4}, {28, 0}, {28, 256}, {32, 0x7fc00000},
                {44, 0x7f800000}, {60, 0}, {68, -1}, {68, Integer.MAX_VALUE}, {72, 4},
                {76, 0x7f800000}, {84, 0x7fc00000}, {good.length - 4, 3}}) {
            byte[] bad = good.clone();
            ByteBuffer.wrap(bad).order(ByteOrder.LITTLE_ENDIAN).putInt(edit[0], edit[1]);
            reject(() -> empty.add(new PlayerGraphics.Frame(1, bad, pages)));
        }
        byte[] noMesh = Arrays.copyOf(mixedPacket(0), 24 + 68);
        ByteBuffer.wrap(noMesh).order(ByteOrder.LITTLE_ENDIAN).putInt(20, 1);
        reject(() -> empty.add(new PlayerGraphics.Frame(1, noMesh, pages)));
        byte[] badMapping = indexedPacket(0, true);
        ByteBuffer.wrap(badMapping).order(ByteOrder.LITTLE_ENDIAN).putInt(92, 4);
        reject(() -> empty.add(new PlayerGraphics.Frame(1, badMapping, pages)));
        for (int length : new int[]{24, 72, good.length - 1, good.length + 4}) {
            reject(() -> empty.add(new PlayerGraphics.Frame(1, Arrays.copyOf(good, length), pages)));
        }
        reject(() -> empty.add(new PlayerGraphics.Frame(1, good, Collections.emptyMap())));
        require(empty.size() == 0);
    }

    private static void texturedWorldOverlay() throws Exception {
        int draw = 160 + 12 + 3 * 32 + 3 * 4, hud = draw + 96;
        ByteBuffer data = ByteBuffer.allocate(hud + 24).order(ByteOrder.LITTLE_ENDIAN);
        data.putInt(0, WorldProjectPacket.TEXTURED_MAGIC).putInt(8, 24).putInt(12, 1).putInt(16, 1).putInt(20, 255);
        data.putInt(160, 19).putInt(164, 3).putInt(168, 3);
        data.putInt(draw - 8, 1).putInt(draw - 4, 2).putInt(draw, 19).putInt(draw + 88, 1).putInt(draw + 92, 1);
        data.putInt(hud, 0x32524745).putInt(hud + 8, 960).putInt(hud + 12, 540);
        int[] visited = {0};
        WorldProjectPacket.visitTexturePages(data, id -> visited[0] += id);
        require(visited[0] == 1);
        reject(() -> WorldProjectPacket.validate(data.array(), Collections.emptyMap(), null));
        Map<Integer, PlayerGraphics.Page> pages = Collections.singletonMap(1, new PlayerGraphics.Page(1, 1, new byte[4]));
        require(WorldProjectPacket.validate(data.array(), pages, null).hudOffset == hud);
        data.putInt(draw + 92, 2);
        reject(() -> WorldProjectPacket.validate(data.array(), pages, null));
    }

    /** A quad with the program 7 in a group whose filter is the program 9, each with a row of its own. */
    private static byte[] shaderPacket(int id) {
        final int trailer = 16 + 2 * 16 + 2 * 8;
        ByteBuffer b = ByteBuffer.allocate(32 + (4 + 20 + 4 + 28) + (4 + 64 + 12) + 4 + trailer).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(0x39524745).putInt(id).putInt(W).putInt(H).putInt(0x123456ff).putInt(3).putInt(0).putInt(8);
        b.putInt(128).putInt(32).putFloat(0).putFloat(0).putFloat(W).putFloat(H);
        b.putInt(1).putShort((short)9).putShort((short)1).putInt(0).putInt(2).putFloat(-4).putFloat(-4).putFloat(W).putFloat(H);
        b.putInt(8192).put((byte)2).put((byte)-1).put((byte)-1).put((byte)-1).putFloat(1);
        for (float value : new float[]{1, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, W, H}) b.putFloat(value);
        b.putShort((short)7).putShort((short)0).put((byte)9).put(new byte[3]).putInt(1);
        b.putInt(129);
        for (int i = 0; i < 8; i++) b.putFloat(i);
        b.putShort((short)7).put((byte)1).put((byte)4).put((byte)1).put(new byte[3]);
        b.putShort((short)9).put((byte)1).put((byte)16).put(new byte[4]);
        b.putFloat(1.5f).putShort((short)2).putShort((short)2).putInt(trailer).putInt(0);
        require(!b.hasRemaining());
        return b.array();
    }

    private static void customShaders() throws Exception {
        Map<Integer, PlayerGraphics.Page> pages = slots(page(120), false);
        Map<Integer, String> known = new HashMap<>();
        known.put(7, "{\"name\":\"\u6ce2\"}");
        known.put(9, "{}");
        byte[] sound = shaderPacket(0);
        reject(() -> new ProjectReplayTape.Recorder(W, H).add(new PlayerGraphics.Frame(1, sound, pages), number -> number == 7 ? "{}" : null));
        int row = sound.length - 64, quad = 32 + 56, use = quad + 68;
        // A number that no program has, a row past the last one, no picture, an unknown option, a wrong footer, a value that is
        // no number, a draw that is a filter's, bounds of nothing, and a program that nothing names.
        int[][] wrong = {{use, 8}, {use, 7 | 2 << 16}, {use + 4, 0}, {use + 8, 8}, {sound.length - 8, 63}, {row, 0x7fc00000},
            {use, 9}, {32 + 24 + 4 + 12 + 8, 0}, {quad, 0}, {24, 1}};
        for (int[] change : wrong) {
            byte[] bytes = sound.clone();
            ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).putInt(change[0], change[1]);
            reject(() -> new ProjectReplayTape.Recorder(W, H).add(new PlayerGraphics.Frame(1, bytes, pages), known::get));
        }
        reject(() -> new ProjectReplayTape.Recorder(W, H).add(new PlayerGraphics.Frame(1, sound, Collections.singletonMap(2, page(1))), known::get));

        ProjectReplayTape.Recorder recorder = new ProjectReplayTape.Recorder(W, H);
        for (int i = 0; i < ProjectReplayTape.FRAMES; i++) recorder.add(new PlayerGraphics.Frame(1, i == 0 ? packet(0, 2) : shaderPacket(i), pages), known::get);
        File file = File.createTempFile("egret-shader-replay-", ".bin");
        try {
            String digest = recorder.write(file);
            ProjectReplayTape tape = ProjectReplayTape.read(file, W, H);
            require(tape.sha256().equals(digest) && tape.shaders().equals(known) && Arrays.equals(tape.frame(3, 5).bytes, shaderPacket(3)));
        } finally { Files.deleteIfExists(file.toPath()); }

        ByteBuffer live = ByteBuffer.wrap(sound).order(ByteOrder.LITTLE_ENDIAN);
        require(WorldProjectPacket.hasShaders(live) && WorldProjectPacket.byteLimit(0x39524745) > PlayerGraphics.MAX_FRAME_BYTES);
        WorldProjectPacket.requireProjectExtensions(live, 8, 1, 1);
        try { WorldProjectPacket.requireProjectExtensions(live, 7, 1, 1); throw new AssertionError(); }
        catch (IllegalArgumentException expected) { /* A player without the tints that every such frame may have. */ }
    }

    private static void residentWorldOverlay() throws Exception {
        Map<Integer, PlayerGraphics.Page> pages = Collections.singletonMap(9, page(120));
        for (boolean textured : new boolean[]{false, true}) {
            int stride = textured ? 32 : 24, drawBytes = textured ? 96 : 88;
            int draw = 160 + 12 + 3 * stride + 3 * 4, hud = draw + drawBytes;
            ByteBuffer full = ByteBuffer.allocate(hud + 24).order(ByteOrder.LITTLE_ENDIAN);
            full.putInt(0, textured ? WorldProjectPacket.TEXTURED_MAGIC : WorldProjectPacket.MAGIC);
            full.putInt(8, 24).putInt(12, 1).putInt(16, 1).putInt(20, 255);
            full.putInt(160, 19).putInt(164, 3).putInt(168, 3);
            full.putInt(draw - 8, 1).putInt(draw - 4, 2).putInt(draw, 19);
            if (textured) full.putInt(draw + 88, 9);
            full.putInt(hud, 0x32524745).putInt(hud + 8, W).putInt(hud + 12, H);
            ProjectReplayTape.Recorder recorder = new ProjectReplayTape.Recorder(W, H);
            recorder.add(new PlayerGraphics.Frame(1, full.array(), pages));

            // The next packet borrows the previous mesh but carries its own draw and texture slot.
            ByteBuffer delta = ByteBuffer.allocate(164 + drawBytes + 24).order(ByteOrder.LITTLE_ENDIAN);
            delta.put(full.array(), 0, 160).putInt(0).put(full.array(), draw, drawBytes + 24);
            delta.putInt(0, textured ? WorldProjectPacket.TEXTURED_DELTA_MAGIC : WorldProjectPacket.DELTA_MAGIC);
            delta.putInt(4, 1).putInt(12, 0).putInt(164 + drawBytes + 4, 1);
            require(WorldProjectPacket.stageOffset(delta) == 164 + drawBytes);
            int[] visits = {0, 0};
            WorldProjectPacket.visitTexturePages(delta, id -> { visits[0]++; visits[1] = id; });
            require(visits[0] == (textured ? 1 : 0) && visits[1] == (textured ? 9 : 0));
            reject(() -> new ProjectReplayTape.Recorder(W, H).add(new PlayerGraphics.Frame(1, delta.array(), pages)));
            reject(() -> recorder.add(new PlayerGraphics.Frame(1, null, pages)));
            reject(() -> recorder.add(new PlayerGraphics.Frame(1, new byte[20], pages)));
            require(recorder.size() == 1);
            recorder.add(new PlayerGraphics.Frame(1, delta.array(), pages));
            require(recorder.size() == 2);

            // Keep a complete HUD but truncate the predecessor field. A full-frame header would accept this.
            ByteBuffer truncated = ByteBuffer.allocate(160 + 24).order(ByteOrder.LITTLE_ENDIAN);
            truncated.put(delta.array(), 0, 160).put(delta.array(), 164 + drawBytes, 24);
            require(WorldProjectPacket.stageOffset(truncated) == -1);
            if (textured) {
                delta.putInt(16, 2); // Only one draw record fits before the HUD.
                try {
                    WorldProjectPacket.visitTexturePages(delta, id -> { throw new AssertionError("Partial draw visited"); });
                    throw new AssertionError("Truncated resident draw table accepted");
                } catch (IllegalArgumentException expected) { }
            }
        }
    }

    // Negative definition keys describe a new byte version of the same positive wire ID.
    private static byte[] world(int id, boolean textured, boolean delta, int[] definitions, int[] draws, int vertices) {
        int stride = textured ? 32 : 24, drawBytes = textured ? 96 : 88;
        int header = delta ? 164 : 160;
        ByteBuffer b = ByteBuffer.allocate(header + definitions.length * (24 + vertices * stride)
            + draws.length * drawBytes + 24).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(0, textured ? (delta ? WorldProjectPacket.TEXTURED_DELTA_MAGIC : WorldProjectPacket.TEXTURED_MAGIC)
            : (delta ? WorldProjectPacket.DELTA_MAGIC : WorldProjectPacket.MAGIC));
        b.putInt(4, id).putInt(8, 24).putInt(12, definitions.length).putInt(16, draws.length).putInt(20, 255);
        b.putFloat(88, id); // Changing camera.
        if (delta) b.putInt(160, id - 1);
        b.position(header);
        for (int key : definitions) {
            b.putInt(Math.abs(key)).putInt(vertices).putInt(3);
            int start = b.position();
            b.putFloat(key);
            b.position(start + vertices * stride);
            b.putInt(0).putInt(1).putInt(2);
        }
        for (int i = 0; i < draws.length; i++) {
            int start = b.position();
            b.putInt(start, draws[i]).putFloat(start + 4, id + i);
            if (textured) b.putInt(start + 88, 9);
            b.position(start + drawBytes);
        }
        b.putInt(0x32524745).putInt(id).putInt(W).putInt(H).putInt(0).putInt(0);
        return b.array();
    }

    private static byte[] withLight(byte[] frame, float flash) {
        int hud = frame.length - 24, length = 128 + 28 + 4;
        ByteBuffer dst = ByteBuffer.allocate(frame.length + length).order(ByteOrder.LITTLE_ENDIAN);
        dst.put(frame, 0, hud).putInt(16, (length << 16) | 1);
        dst.putInt(hud, 0x3154494c).putInt(hud + 4, 1).putInt(hud + 8, 1024);
        dst.putFloat(hud + 12, .016f).putFloat(hud + 140, 8).putFloat(hud + 144, flash);
        dst.put(hud + 156, (byte)7);
        dst.position(hud + length);
        dst.put(frame, hud, 24);
        return dst.array();
    }

    private static void lightTableSurvivesReplay() throws Exception {
        Map<Integer, PlayerGraphics.Page> pages = Collections.singletonMap(9, page(45));
        int[] mesh = {19};
        byte[] initial = withLight(world(1, true, false, mesh, mesh, 3), 0);
        WorldProjectPacket.GeometryState prior = WorldProjectPacket.validate(initial, pages, null);
        byte[] next = withLight(world(2, true, true, new int[0], mesh, 3), 12);
        WorldProjectPacket.GeometryState step = WorldProjectPacket.validate(next, pages, prior);
        require(Arrays.equals(step.complete(next), withLight(world(2, true, false, mesh, mesh, 3), 12)));
        ByteBuffer data = ByteBuffer.wrap(next).order(ByteOrder.LITTLE_ENDIAN);
        int[] seen = {0};
        WorldProjectPacket.visitTexturePages(data, id -> seen[0] += id);
        require(seen[0] == 9);
        int light = next.length - 24 - 160;
        for (int[] change : new int[][]{{4,9},{8,63},{12,Float.floatToIntBits(Float.NaN)},{140,Float.floatToIntBits(-1)},
                {156,8},{156,0x10000}}) {
            byte[] bad = next.clone();
            ByteBuffer.wrap(bad).order(ByteOrder.LITTLE_ENDIAN).putInt(light + change[0],change[1]);
            reject(() -> WorldProjectPacket.validate(bad, pages, prior));
        }
    }

    private static void residentReplay(File file) throws Exception {
        int[] empty = {}, a = {19}, b = {27}, both = {19, 27}, reordered = {27, 19};
        Map<Integer, PlayerGraphics.Page> firstPage = Collections.singletonMap(9, page(45));
        Map<Integer, PlayerGraphics.Page> secondPage = Collections.singletonMap(9, page(67));
        ProjectReplayTape.Recorder recorder = new ProjectReplayTape.Recorder(W, H);
        long expectedSize = 20 + 32;
        for (int i = 0; i < ProjectReplayTape.FRAMES; i++) {
            Map<Integer, PlayerGraphics.Page> pages = i < 77 ? firstPage : secondPage;
            int[] defs = i == 0 ? both : i == 50 ? new int[]{-19} : i == 60 ? b : empty;
            int[] draws = i < 50 ? ordered(i, both, reordered) : i < 60 ? a : reordered;
            byte[] bytes = world(i, true, i != 0, defs, draws, 3);
            expectedSize += 8L + bytes.length + (i == 0 || i == 77 ? 17 : 0);
            if (i == 51) {
                // Culling retired #27. Refusing its stale reference must leave #19 available for the retry.
                final int index = i;
                reject(() -> recorder.add(new PlayerGraphics.Frame(4, world(index, true, true, empty, b, 3), pages)));
                reject(() -> recorder.add(new PlayerGraphics.Frame(4, world(index, true, true, b, a, 3), pages)));
                reject(() -> recorder.add(new PlayerGraphics.Frame(4, world(index, false, true, empty, a, 3), pages)));
                reject(() -> recorder.add(new PlayerGraphics.Frame(4, bytes, Collections.emptyMap())));
                byte[] wrongBase = bytes.clone(); ByteBuffer.wrap(wrongBase).order(ByteOrder.LITTLE_ENDIAN).putInt(160, 0);
                reject(() -> recorder.add(new PlayerGraphics.Frame(4, wrongBase, pages)));
                require(recorder.size() == i);
            }
            recorder.add(new PlayerGraphics.Frame(4, bytes, pages));
            Arrays.fill(bytes, (byte)0); // The source bridge may release its buffer after capture.
        }
        String digest = recorder.write(file);
        byte[] contents = Files.readAllBytes(file.toPath());
        require(contents.length == expectedSize && ByteBuffer.wrap(contents).getInt(4) == 2);
        ProjectReplayTape tape = ProjectReplayTape.read(file, W, H);
        require(tape.sha256().equals(digest));
        for (int i = 0; i < ProjectReplayTape.FRAMES; i++) {
            int[] draws = i < 50 ? ordered(i, both, reordered) : i < 60 ? a : reordered;
            int[] expectedDefinitions = i < 50 ? draws : i < 60 ? new int[]{-19} : new int[]{27, -19};
            PlayerGraphics.Frame full = tape.fullFrame(i, 11);
            require(full.epoch == 11 && full.pages == tape.frame(i, 40).pages);
            require(full.pages.get(9).data.get(0) == (i < 77 ? 45 : 67));
            require(Arrays.equals(full.bytes, world(i, true, false, expectedDefinitions, draws, 3)));
        }
        // A valid checksum must not hide a v2 stream masquerading as v1, or a false predecessor.
        malformed(file, contents, 4, 1, true);
        int secondCommand = 20 + 4 + 17 + 4 + world(0, true, false, both, both, 3).length + 8;
        malformed(file, contents, secondCommand + 160, Integer.reverseBytes(17), true);
    }

    private static byte[] posePacket(int id, boolean delta) {
        int definitionBytes = delta ? 0 : 12 + 3 * 68 + 12;
        int palette = (delta ? 168 : 164) + definitionBytes;
        int draw = palette + 68, hud = draw + 128;
        ByteBuffer data = ByteBuffer.allocate(hud + 24).order(ByteOrder.LITTLE_ENDIAN);
        data.putInt(0, delta ? WorldProjectPacket.SKINNED_DELTA_MAGIC : WorldProjectPacket.SKINNED_MAGIC);
        data.putInt(4, id).putInt(8, 24).putInt(12, delta ? 0 : 1).putInt(16, 1).putInt(20, 255);
        if (delta) data.putInt(160, id - 1);
        data.putInt(delta ? 164 : 160, 68);
        if (!delta) {
            data.putInt(164, 19).putInt(168, 3).putInt(172, 3);
            for (int i = 0; i < 3; i++) data.putFloat(176 + 68*i + 36, 1);
            data.putInt(palette - 8, 1).putInt(palette - 4, 2);
        }
        data.putInt(palette, 1).putFloat(palette + 4 + 48, id * 0.125f);
        data.putInt(draw, 19).putInt(draw + 88, 1).putInt(draw + 92, 3);
        data.putInt(draw + 96, 2).putInt(draw + 100, 2).putInt(draw + 104, 1);
        data.putFloat(draw + 108, 1).putFloat(draw + 112, 1).putFloat(draw + 124, 3.2f);
        data.putInt(hud, 0x32524745).putInt(hud + 4, id).putInt(hud + 8, W).putInt(hud + 12, H);
        return data.array();
    }

    private static void skinnedReplay(File file) throws Exception {
        Map<Integer, PlayerGraphics.Page> pages = new java.util.HashMap<>();
        pages.put(1, page(93)); pages.put(2, page(120));
        ProjectReplayTape.Recorder recorder = new ProjectReplayTape.Recorder(W, H);
        for (int id = 0; id < ProjectReplayTape.FRAMES; id++) {
            byte[] pose = posePacket(id, id != 0);
            if (id == 0) {
                byte[] invalidJoint = pose.clone();
                invalidJoint[176 + 32] = 1;
                reject(() -> recorder.add(new PlayerGraphics.Frame(3, invalidJoint, pages)));
            }
            if (id == 1) {
                int draw = 168 + 68;
                for (int[] edit : new int[][]{{164, -4}, {168, 0}, {168, 57}, {172, 0x7fc00000},
                        {draw + 96, 3}, {draw + 104, 2}, {draw + 112, 0x7f800000}, {draw + 124, 0xbf800000}}) {
                    byte[] bad = pose.clone();
                    ByteBuffer.wrap(bad).order(ByteOrder.LITTLE_ENDIAN).putInt(edit[0], edit[1]);
                    reject(() -> recorder.add(new PlayerGraphics.Frame(3, bad, pages)));
                }
                int[] visits = {0, 0};
                WorldProjectPacket.visitTexturePages(ByteBuffer.wrap(pose).order(ByteOrder.LITTLE_ENDIAN),
                    page -> visits[0] += page, page -> visits[1] += page);
                require(visits[0] == 1 && visits[1] == 4);
            }
            recorder.add(new PlayerGraphics.Frame(3, pose, pages));
        }
        recorder.write(file);
        ProjectReplayTape replay = ProjectReplayTape.read(file, W, H);
        for (int i = 0; i < ProjectReplayTape.FRAMES; i++) {
            require(Arrays.equals(posePacket(i, i != 0), replay.frame(i, 9).bytes));
            require(Arrays.equals(posePacket(i, false), replay.fullFrame(i, 10).bytes));
        }
    }

    private static void invalidBatch(Runnable call) {
        try { call.run(); } catch (IllegalArgumentException expected) { return; }
        throw new AssertionError("Expected invalid World3D batch sequence");
    }

    private static ByteBuffer batchHeader(int id, int index, int count) {
        ByteBuffer b = ByteBuffer.allocate(28).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(WorldProjectPacket.BATCH_MAGIC).putInt(id).putInt(index).putInt(count).putInt(1)
            .putInt(WorldProjectPacket.SKINNED_MAGIC);
        return b;
    }

    private static void segmentedTransport() throws Exception {
        final int max=2*1024*1024,chunk=max-32,vertices=32000,indices=3,total=vertices*68+indices*4;
        ByteBuffer first=ByteBuffer.allocate(max).order(ByteOrder.LITTLE_ENDIAN);
        ByteBuffer second=ByteBuffer.allocate(32+total-chunk).order(ByteOrder.LITTLE_ENDIAN);
        first.putInt(WorldProjectPacket.SEGMENT_MAGIC).putInt(38).putInt(0).putInt(2).putInt(17).putInt(vertices).putInt(indices).putInt(0);
        second.putInt(WorldProjectPacket.SEGMENT_MAGIC).putInt(38).putInt(1).putInt(2).putInt(17).putInt(vertices).putInt(indices).putInt(chunk);
        ByteBuffer draw=ByteBuffer.allocate(208).order(ByteOrder.LITTLE_ENDIAN);
        draw.putInt(0,WorldProjectPacket.COMPOSABLE_STREAM_MAGIC).putInt(4,38).putInt(8,24).putInt(160,7).putInt(168,2);
        WorldProjectPacket.Batches batches=new WorldProjectPacket.Batches();
        invalidBatch(()->batches.add(1,second,second.array()));
        batches.add(1,first,first.array());invalidBatch(()->batches.finish(1,draw));
        batches.add(1,first,first.array());second.putInt(28,0);invalidBatch(()->batches.add(1,second,second.array()));second.putInt(28,chunk);
        batches.add(1,first,first.array());batches.add(1,second,second.array());
        byte[][] accepted=batches.finish(1,draw);require(accepted[0]==first.array()&&accepted[1]==second.array());
        require(WorldProjectPacket.byteLimit(WorldProjectPacket.SEGMENT_MAGIC)==max);
        for (int i = 0; i < 128; i++) {
            ByteBuffer small = ByteBuffer.allocate(32 + 3 * 68 + 3 * 4).order(ByteOrder.LITTLE_ENDIAN);
            small.putInt(WorldProjectPacket.SEGMENT_MAGIC).putInt(38).putInt(i).putInt(128)
                .putInt(i + 1).putInt(3).putInt(3).putInt(0);
            batches.add(1, small, small.array());
        }
        draw.putInt(168, 128);
        require(batches.finish(1, draw).length == 128);
        draw.putInt(168, 2);
        batches.add(1,first,first.array());batches.add(1,second,second.array());draw.putInt(160,3);
        invalidBatch(()->batches.finish(1,draw));draw.putInt(160,7);
        draw.putInt(168,129);invalidBatch(()->WorldProjectPacket.batchCount(draw));
        draw.putInt(168,2);draw.putInt(0,WorldProjectPacket.INSTANCE_STREAM_MAGIC);invalidBatch(()->WorldProjectPacket.batchCount(draw));
        draw.putInt(0,WorldProjectPacket.COMPOSABLE_STREAM_MAGIC);
        draw.putInt(160,6).putInt(164,37);ByteBuffer reset=ByteBuffer.wrap(draw.array().clone()).order(ByteOrder.LITTLE_ENDIAN);
        reset.putInt(160,7).putInt(164,0);require(WorldProjectPacket.recovers(draw,reset));reset.putInt(160,3);require(!WorldProjectPacket.recovers(draw,reset));
        ProjectReplayTape.Recorder recorder=new ProjectReplayTape.Recorder(W,H);
        reject(()->recorder.add(new PlayerGraphics.Frame(1,draw.array(),Collections.emptyMap(),accepted)));require(recorder.size()==0);
    }

    private static void streamedTransport(File directory) throws Exception {
        segmentedTransport();
        WorldProjectPacket.Batches batches = new WorldProjectPacket.Batches();
        ByteBuffer first = batchHeader(0, 0, 2), second = batchHeader(0, 1, 2);
        ByteBuffer draw = ByteBuffer.allocate(200).order(ByteOrder.LITTLE_ENDIAN);
        draw.putInt(0, WorldProjectPacket.STREAM_MAGIC).putInt(8, 24).putInt(160, 1).putInt(168, 2);
        draw.putInt(176, 0x32524745).putInt(184, W).putInt(188, H);
        require(WorldProjectPacket.stageOffset(draw) == 176 && !WorldProjectPacket.incremental(draw));
        require(WorldProjectPacket.byteLimit(WorldProjectPacket.BATCH_MAGIC) == 2 * 1024 * 1024);
        invalidBatch(() -> batches.add(4, second, second.array()));
        batches.add(4, first, first.array());
        invalidBatch(() -> batches.finish(4, draw));
        batches.add(4, first, first.array());
        invalidBatch(() -> batches.add(5, second, second.array()));
        batches.add(5, first, first.array());
        batches.add(5, second, second.array());
        invalidBatch(() -> batches.finish(6, draw));
        batches.add(6, first, first.array());
        batches.add(6, second, second.array());
        byte[][] packets = batches.finish(6, draw);
        require(packets.length == 2 && packets[0] == first.array() && packets[1] == second.array());
        batches.add(6, first, first.array());
        batches.clear();
        invalidBatch(() -> batches.add(6, second, second.array()));
        draw.putInt(168, 0).putInt(160, 0);
        require(WorldProjectPacket.incremental(draw) && batches.finish(6, draw).length == 0);
        ByteBuffer reset = ByteBuffer.allocate(176).order(ByteOrder.LITTLE_ENDIAN);
        reset.putInt(0, WorldProjectPacket.STREAM_MAGIC).putInt(160, 1);
        require(WorldProjectPacket.recovers(draw, reset));
        draw.putInt(160, 2);
        require(WorldProjectPacket.incremental(draw) && !WorldProjectPacket.recovers(draw, reset));
        require(WorldProjectPacket.batchCount(draw) == 0);
        reset.putInt(160, 3);
        require(!WorldProjectPacket.incremental(reset) && WorldProjectPacket.recovers(draw, reset));
        reset.putInt(4, 1);
        require(!WorldProjectPacket.recovers(draw, reset));
        reset.putInt(4, 0).putInt(0, WorldProjectPacket.SKINNED_MAGIC);
        require(!WorldProjectPacket.recovers(draw, reset));
        // E3D8 uses exactly the streamed geometry header and a typed auxiliary region,
        // so texture ownership is determined from the draw table before WFX1.
        ByteBuffer effects = ByteBuffer.allocate(176+128+16+24).order(ByteOrder.LITTLE_ENDIAN);
        effects.putInt(0, WorldProjectPacket.EFFECT_STREAM_MAGIC).putInt(8, 24).putInt(16, (16<<16)|1);
        effects.putInt(176+88, 3).putInt(176+96, 4).putInt(176+100, 5);
        effects.putInt(304, 0x31584657).putInt(308, 16);
        effects.putInt(320, 0x32524745).putInt(328,W).putInt(332,H);
        require(WorldProjectPacket.stageOffset(effects)==320 && WorldProjectPacket.incremental(effects));
        int[] views={0,0};
        WorldProjectPacket.visitTexturePages(effects,page->views[0]+=page,page->views[1]+=page);
        require(views[0]==3 && views[1]==9);
        effects.putInt(304,0); invalidBatch(()->WorldProjectPacket.visitTexturePages(effects,page->{}));
        effects.putInt(304,0x31584657);
        ByteBuffer effectReset=ByteBuffer.allocate(176).order(ByteOrder.LITTLE_ENDIAN);
        effectReset.putInt(0,WorldProjectPacket.EFFECT_STREAM_MAGIC).putInt(160,1);
        require(WorldProjectPacket.recovers(effects,effectReset));
        effectReset.putInt(0,WorldProjectPacket.STREAM_MAGIC);require(!WorldProjectPacket.recovers(effects,effectReset));
        // E3D9 has its own instance lane and 132-byte draws. The Java bridge
        // checks framing, batches and page ownership; Rust validates the lanes.
        ByteBuffer instances = ByteBuffer.allocate(184+2*132+24).order(ByteOrder.LITTLE_ENDIAN);
        instances.putInt(0,WorldProjectPacket.INSTANCE_STREAM_MAGIC).putInt(8,24)
            .putInt(16,2).putInt(160,2).putInt(172,4);
        instances.putInt(184+88,3).putInt(184+96,4).putInt(184+100,5)
            .putInt(316+88,6).putInt(316+96,7).putInt(316+100,8);
        int overlay=184+2*132;
        instances.putInt(overlay,0x32524745).putInt(overlay+8,W).putInt(overlay+12,H);
        require(WorldProjectPacket.stageOffset(instances)==overlay && WorldProjectPacket.incremental(instances));
        int[] instanceViews={0,0};
        WorldProjectPacket.visitTexturePages(instances,page->instanceViews[0]+=page,page->instanceViews[1]+=page);
        require(instanceViews[0]==9 && instanceViews[1]==24);
        require(WorldProjectPacket.byteLimit(WorldProjectPacket.INSTANCE_STREAM_MAGIC)==WorldProjectPacket.TEXTURED_LIMIT);
        ByteBuffer instanceReset=ByteBuffer.allocate(184).order(ByteOrder.LITTLE_ENDIAN);
        instanceReset.putInt(0,WorldProjectPacket.INSTANCE_STREAM_MAGIC).putInt(160,3).putInt(172,4);
        require(WorldProjectPacket.recovers(instances,instanceReset));
        instanceReset.putInt(0,WorldProjectPacket.STREAM_MAGIC);
        require(!WorldProjectPacket.recovers(instances,instanceReset));
        ByteBuffer shortHeader=ByteBuffer.allocate(180).order(ByteOrder.LITTLE_ENDIAN);
        shortHeader.putInt(0,WorldProjectPacket.INSTANCE_STREAM_MAGIC);
        invalidBatch(()->WorldProjectPacket.batchCount(shortHeader));
        ProjectReplayTape.Recorder recorder = new ProjectReplayTape.Recorder(W, H);
        PlayerGraphics.Frame instanced = new PlayerGraphics.Frame(6,instances.array(),Collections.emptyMap(),WorldProjectPacket.Batches.EMPTY);
        reject(()->recorder.add(instanced));
        require(recorder.size()==0);
        // The mixed stream shares framing and texture ownership with E3D9,
        // but never replays through the opaque predecessor format.
        ByteBuffer mixed=ByteBuffer.wrap(instances.array().clone()).order(ByteOrder.LITTLE_ENDIAN);
        mixed.putInt(0,0x41443345);
        require(WorldProjectPacket.isWorld(0x41443345) && WorldProjectPacket.isStreamed(0x41443345));
        require(WorldProjectPacket.stageOffset(mixed)==overlay && WorldProjectPacket.incremental(mixed));
        require(WorldProjectPacket.byteLimit(0x41443345)==WorldProjectPacket.TEXTURED_LIMIT);
        int[] mixedViews={0,0};
        WorldProjectPacket.visitTexturePages(mixed,page->mixedViews[0]+=page,page->mixedViews[1]+=page);
        require(mixedViews[0]==9 && mixedViews[1]==24);
        instanceReset.putInt(0,0x41443345);
        require(WorldProjectPacket.recovers(mixed,instanceReset) && !WorldProjectPacket.recovers(instances,instanceReset));
        shortHeader.putInt(0,0x41443345);
        invalidBatch(()->WorldProjectPacket.batchCount(shortHeader));
        mixed.putInt(overlay,0x33524745); require(WorldProjectPacket.stageOffset(mixed)==-1);
        mixed.putInt(overlay,0x32524745);
        mixed.putInt(16, (4<<16)|2);
        invalidBatch(()->WorldProjectPacket.visitTexturePages(mixed,page->{}));
        mixed.putInt(16,2);
        PlayerGraphics.Frame mixedFrame=new PlayerGraphics.Frame(6,mixed.array(),Collections.emptyMap(),WorldProjectPacket.Batches.EMPTY);
        reject(()->recorder.add(mixedFrame));require(recorder.size()==0);
        // E3DB retains the live streamed geometry contract but permits every
        // transparent project HUD revision, without admitting advanced lighting.
        ByteBuffer composable = ByteBuffer.wrap(mixed.array().clone()).order(ByteOrder.LITTLE_ENDIAN);
        composable.putInt(0,0x42443345);
        require(WorldProjectPacket.isWorld(0x42443345) && WorldProjectPacket.isStreamed(0x42443345));
        require(WorldProjectPacket.byteLimit(0x42443345)==WorldProjectPacket.TEXTURED_LIMIT);
        for(int hudMagic : new int[]{0x32524745,0x33524745,0x34524745,0x35524745,0x36524745}) {
            composable.putInt(overlay,hudMagic);
            require(WorldProjectPacket.stageOffset(composable)==overlay && WorldProjectPacket.incremental(composable));
            int[] componentViews={0,0};
            WorldProjectPacket.visitTexturePages(composable,page->componentViews[0]+=page,page->componentViews[1]+=page);
            require(componentViews[0]==9 && componentViews[1]==24);
        }
        composable.putInt(overlay+16,255); require(WorldProjectPacket.stageOffset(composable)==-1);
        composable.putInt(overlay+16,0);
        composable.putInt(16,(4<<16)|2);
        invalidBatch(()->WorldProjectPacket.visitTexturePages(composable,page->{}));
        composable.putInt(16,2);
        // Independent version gate checks both row and ordinary draw markers, before GL.
        WorldProjectPacket.requireAdvancedTransparency(composable,8);
        int materialFlags=184+92;
        composable.putInt(materialFlags,4|64|128);
        invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(composable,8));
        WorldProjectPacket.requireAdvancedTransparency(composable,9);
        composable.putInt(materialFlags,4|128);invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(composable,9));
        composable.putInt(materialFlags,64);invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(composable,9));
        composable.putInt(materialFlags,0);
        ByteBuffer advancedRows=ByteBuffer.allocate(composable.limit()+32).order(ByteOrder.LITTLE_ENDIAN);
        advancedRows.put(composable.array(),0,180).position(212);
        advancedRows.put(composable.array(),180,composable.limit()-180).position(0);
        advancedRows.putInt(172,36).putInt(176,1).putInt(188,1).putInt(192,4);
        invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(advancedRows,8));
        WorldProjectPacket.requireAdvancedTransparency(advancedRows,9);
        advancedRows.putInt(192,6);invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(advancedRows,9));
        advancedRows.putInt(192,2);WorldProjectPacket.requireAdvancedTransparency(advancedRows,8);
        advancedRows.putInt(176,0x80000001).putInt(188,15100).putInt(192,0);
        invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(advancedRows,11));
        WorldProjectPacket.requireAdvancedTransparency(advancedRows,12);
        advancedRows.putInt(188,16385);invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(advancedRows,12));
        advancedRows.putInt(176,0x40000001).putInt(188,1);
        invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(advancedRows,11));
        WorldProjectPacket.requireAdvancedTransparency(advancedRows,12);
        advancedRows.putInt(176,1).putInt(188,4097);invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(advancedRows,12));
        // E3DB has a bounded LIT1 lane. Texture-page visits keep the draw
        // table before it and reject malformed shadow sizes and other effects.
        int litBytes=128+28+4,litHud=overlay+litBytes;
        ByteBuffer lit=ByteBuffer.allocate(composable.limit()+litBytes).order(ByteOrder.LITTLE_ENDIAN);
        lit.put(composable.array(),0,overlay).position(litHud);
        lit.put(composable.array(),overlay,composable.limit()-overlay).position(0);
        lit.putInt(16,(litBytes<<16)|2).putInt(overlay,0x3154494c).putInt(overlay+4,1);
        lit.putFloat(overlay+12,.02f).putFloat(overlay+116,1).putFloat(overlay+140,8);
        lit.put(overlay+156,(byte)4);
        require(WorldProjectPacket.stageOffset(lit)==litHud && WorldProjectPacket.incremental(lit));
        int[] litViews={0,0};
        WorldProjectPacket.visitTexturePages(lit,page->litViews[0]+=page,page->litViews[1]+=page);
        require(litViews[0]==9 && litViews[1]==24);
        // v3 admits one bounded power-of-two shadow tile in the same LIT1.
        lit.putInt(overlay+8,64).put(overlay+156,(byte)7);
        int[] shadowViews={0,0};
        WorldProjectPacket.visitTexturePages(lit,page->shadowViews[0]+=page,page->shadowViews[1]+=page);
        require(shadowViews[0]==9 && shadowViews[1]==24);
        lit.putFloat(overlay+36,33);
        invalidBatch(()->WorldProjectPacket.visitTexturePages(lit,page->{}));
        lit.putFloat(overlay+36,1).putInt(overlay+8,65);
        invalidBatch(()->WorldProjectPacket.visitTexturePages(lit,page->{}));
        lit.putInt(overlay+8,0).put(overlay+156,(byte)1);
        invalidBatch(()->WorldProjectPacket.visitTexturePages(lit,page->{}));
        lit.put(overlay+156,(byte)4).putInt(overlay,0x31584657);
        invalidBatch(()->WorldProjectPacket.visitTexturePages(lit,page->{}));
        lit.putInt(overlay,0x3154494c).putInt(0,0x41443345).putInt(litHud,0x32524745);
        require(WorldProjectPacket.stageOffset(lit)==litHud);
        invalidBatch(()->WorldProjectPacket.visitTexturePages(lit,page->{}));
        // TIL1 has independent bounded point rows; it adds no imported pages.
        int fullLight=128+8*28+4,tiledLength=48,fxLength=16+8+fullLight+8+tiledLength;
        ByteBuffer tiled=ByteBuffer.allocate(composable.limit()+fxLength).order(ByteOrder.LITTLE_ENDIAN);
        tiled.put(composable.array(),0,overlay).position(overlay+fxLength);
        tiled.put(composable.array(),overlay,composable.limit()-overlay).position(0);
        tiled.putInt(16,(fxLength<<16)|2).putInt(overlay,0x31584657).putInt(overlay+4,fxLength).putInt(overlay+8,2);
        int full=overlay+24,tileHeader=full+fullLight,tile=tileHeader+8;
        tiled.putInt(overlay+16,0x3154494c).putInt(overlay+20,fullLight).putInt(full,0x3154494c).putInt(full+4,8);
        tiled.putInt(tileHeader,0x314c4954).putInt(tileHeader+4,tiledLength).putInt(tile,0x314c4954).putInt(tile+4,1).putFloat(tile+32,3);
        int[] tiledViews={0,0};WorldProjectPacket.visitTexturePages(tiled,p->tiledViews[0]+=p,p->tiledViews[1]+=p);
        require(tiledViews[0]==9&&tiledViews[1]==24);
        tiled.putFloat(tile+32,0);invalidBatch(()->WorldProjectPacket.visitTexturePages(tiled,p->{}));
        tiled.putFloat(tile+32,1).putInt(tile+8,1);invalidBatch(()->WorldProjectPacket.visitTexturePages(tiled,p->{}));
        tiled.putInt(tile+8,0).putInt(tile+4,257);invalidBatch(()->WorldProjectPacket.visitTexturePages(tiled,p->{}));
        // A v4 typed auxiliary region keeps the final draw table and both
        // material texture views independently visible to the Android bridge.
        int materialBytes=8+2*12,fxBytes=16+8+materialBytes,mapHud=overlay+fxBytes;
        ByteBuffer maps=ByteBuffer.allocate(composable.limit()+fxBytes).order(ByteOrder.LITTLE_ENDIAN);
        maps.put(composable.array(),0,overlay).position(mapHud);
        maps.put(composable.array(),overlay,composable.limit()-overlay).position(0);
        maps.putInt(16,(fxBytes<<16)|2).putInt(overlay,0x31584657).putInt(overlay+4,fxBytes).putInt(overlay+8,1);
        maps.putInt(overlay+16,0x3154414d).putInt(overlay+20,materialBytes);
        int mat=overlay+24;maps.putInt(mat,0x3154414d).putInt(mat+4,2);
        maps.putInt(mat+8,11).putInt(mat+12,12).putFloat(mat+16,.5f);
        maps.putInt(mat+20,13).putInt(mat+24,14).putFloat(mat+28,1);
        int[] mapViews={0,0};WorldProjectPacket.visitTexturePages(maps,page->mapViews[0]+=page,page->mapViews[1]+=page);
        require(mapViews[0]==33 && mapViews[1]==50);
        // The sampler table names an existing material use, never a new page.
        int sampleBytes=8+12,extra=8+sampleBytes,newFx=fxBytes+extra;
        ByteBuffer sampler=ByteBuffer.allocate(maps.limit()+extra).order(ByteOrder.LITTLE_ENDIAN);
        sampler.put(maps.array(),0,mapHud).position(mapHud+extra);
        sampler.put(maps.array(),mapHud,maps.limit()-mapHud).position(0);
        sampler.putInt(16,(newFx<<16)|2).putInt(overlay+4,newFx).putInt(overlay+8,2);
        sampler.putInt(mapHud,0x31504d53).putInt(mapHud+4,sampleBytes);
        int smp=mapHud+8;sampler.putInt(smp,0x31504d53).putInt(smp+4,1);
        sampler.putInt(smp+8,0).putInt(smp+12,3).putInt(smp+16,133);
        int[] sameViews={0,0};WorldProjectPacket.visitTexturePages(sampler,page->sameViews[0]+=page,page->sameViews[1]+=page);
        require(Arrays.equals(sameViews,mapViews));
        // Adaptive sampling changes no page bindings and cannot override authored filters or anisotropy.
        for(int code:new int[]{0x800,0x1009,0x2085,0x2780}){
            sampler.putInt(smp+16,code);Arrays.fill(sameViews,0);
            WorldProjectPacket.visitTexturePages(sampler,page->sameViews[0]+=page,page->sameViews[1]+=page);
            require(Arrays.equals(sameViews,mapViews));
        }
        for(int code:new int[]{0x1800,0x2000,0x2090,0x20c0,0x2880,0x4080,0x803,0x100c,0x810,0x1020,0x840,0x1080,0xc00}){
            sampler.putInt(smp+16,code);
            invalidBatch(()->WorldProjectPacket.visitTexturePages(sampler,page->{}));
        }
        maps.putFloat(mat+16,Float.NaN);invalidBatch(()->WorldProjectPacket.visitTexturePages(maps,page->{}));
        maps.putFloat(mat+16,.5f).putInt(mat+8,256);invalidBatch(()->WorldProjectPacket.visitTexturePages(maps,page->{}));
        maps.putInt(mat+8,11).putInt(0,WorldProjectPacket.EFFECT_STREAM_MAGIC);invalidBatch(()->WorldProjectPacket.visitTexturePages(maps,page->{}));

        // IBL1 owns six actual face pages: visit the declared transfer-function
        // role before native preparation and refuse old compositor binaries.
        int iblBytes=60+2*8,iblFx=16+8+iblBytes,iblAt=overlay+24;
        ByteBuffer ibl=ByteBuffer.allocate(composable.limit()+iblFx).order(ByteOrder.LITTLE_ENDIAN);
        ibl.put(composable.array(),0,overlay).position(overlay+iblFx);
        ibl.put(composable.array(),overlay,composable.limit()-overlay).position(0);
        ibl.putInt(16,(iblFx<<16)|2).putInt(overlay,0x31584657).putInt(overlay+4,iblFx).putInt(overlay+8,1);
        ibl.putInt(overlay+16,0x314c4249).putInt(overlay+20,iblBytes);
        ibl.putInt(iblAt,0x314c4249).putInt(iblAt+4,iblBytes).putInt(iblAt+8,1).putInt(iblAt+12,1)
            .putInt(iblAt+16,4).putInt(iblAt+20,15).putFloat(iblAt+24,.8f).putInt(iblAt+52,2);
        for(int i=0;i<6;i++)ibl.putInt(iblAt+28+4*i,21+i);
        ibl.putFloat(iblAt+60,1).putFloat(iblAt+68,2);
        int[] iblPages={0,0};WorldProjectPacket.visitTexturePages(ibl,p->iblPages[0]+=p,p->iblPages[1]+=p);
        require(iblPages[0]==150&&iblPages[1]==24);
        invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(ibl,12));
        WorldProjectPacket.requireAdvancedTransparency(ibl,13);
        ibl.putInt(iblAt+20,14);Arrays.fill(iblPages,0);
        WorldProjectPacket.visitTexturePages(ibl,p->iblPages[0]+=p,p->iblPages[1]+=p);
        require(iblPages[0]==9&&iblPages[1]==165);
        ibl.putInt(iblAt+28,0);invalidBatch(()->WorldProjectPacket.visitTexturePages(ibl,p->{}));
        ibl.putInt(iblAt+28,21).putFloat(iblAt+60,Float.NaN);invalidBatch(()->WorldProjectPacket.visitTexturePages(ibl,p->{}));
        ibl.putFloat(iblAt+60,1).putInt(iblAt+72,2);invalidBatch(()->WorldProjectPacket.visitTexturePages(ibl,p->{}));
        // SHD2 uses the original direct-light lane with no legacy shadow tile,
        // adds no page visits, and requires the linked compositor revision 14.
        int shLight=132,shBytes=80+2*80+2*4,shFx=16+8+shLight+8+shBytes;
        ByteBuffer advancedShadow=ByteBuffer.allocate(composable.limit()+shFx).order(ByteOrder.LITTLE_ENDIAN);
        advancedShadow.put(composable.array(),0,overlay).position(overlay+shFx);
        advancedShadow.put(composable.array(),overlay,composable.limit()-overlay).position(0);
        advancedShadow.putInt(16,(shFx<<16)|2).putInt(overlay,0x31584657).putInt(overlay+4,shFx).putInt(overlay+8,2);
        int shLit=overlay+24,shHead=shLit+shLight,sh=shHead+8;
        advancedShadow.putInt(overlay+16,0x3154494c).putInt(overlay+20,shLight).putInt(shLit,0x3154494c);
        advancedShadow.putInt(shHead,0x32444853).putInt(shHead+4,shBytes);
        advancedShadow.putInt(sh,0x32444853).putInt(sh+4,shBytes).putInt(sh+8,128).putInt(sh+12,2)
            .putInt(sh+16,1).putInt(sh+20,-1).putInt(sh+24,-1).putInt(sh+32,2)
            .putFloat(sh+36,.1f).putFloat(sh+40,5).putFloat(sh+44,10).putFloat(sh+64,-1).putFloat(sh+72,.1f);
        for(int shTile=0;shTile<2;shTile++){
            int at=sh+80+80*shTile;
            for(int k=0;k<4;k++)advancedShadow.putFloat(at+20*k,1);
            advancedShadow.putFloat(at+72,1);
        }
        int shRows=sh+80+160;
        advancedShadow.putInt(shRows,17).putInt(shRows+4,18);
        int[] shPages={0,0};WorldProjectPacket.visitTexturePages(advancedShadow,p->shPages[0]+=p,p->shPages[1]+=p);
        require(shPages[0]==9&&shPages[1]==24);
        invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(advancedShadow,13));
        WorldProjectPacket.requireAdvancedTransparency(advancedShadow,14);
        advancedShadow.putInt(shRows,16).putInt(shRows+4,16);invalidBatch(()->WorldProjectPacket.visitTexturePages(advancedShadow,p->{}));
        advancedShadow.putInt(shRows,17).putInt(shRows+4,18).putFloat(sh+64,-2);
        invalidBatch(()->WorldProjectPacket.visitTexturePages(advancedShadow,p->{}));
        advancedShadow.putFloat(sh+64,-1).putFloat(shLit+40,1);
        invalidBatch(()->WorldProjectPacket.visitTexturePages(advancedShadow,p->{}));
        advancedShadow.putFloat(shLit+40,0);
        advancedShadow.putInt(shRows,24);invalidBatch(()->WorldProjectPacket.visitTexturePages(advancedShadow,p->{}));
        advancedShadow.putInt(shRows,17).putInt(sh+8,2560);invalidBatch(()->WorldProjectPacket.visitTexturePages(advancedShadow,p->{}));
        advancedShadow.putInt(sh+8,128).putFloat(sh+44,4);invalidBatch(()->WorldProjectPacket.visitTexturePages(advancedShadow,p->{}));
        // Both surface lanes share existing texture ownership. A v15 renderer
        // admits transformed UV independently of v16 billboard support.
        int uvBytes=40,uvFx=16+8+uvBytes,uvAt=overlay+24;
        ByteBuffer uv=ByteBuffer.allocate(composable.limit()+uvFx).order(ByteOrder.LITTLE_ENDIAN);
        uv.put(composable.array(),0,overlay).position(overlay+uvFx);
        uv.put(composable.array(),overlay,composable.limit()-overlay).position(0);
        uv.putInt(16,(uvFx<<16)|2).putInt(overlay,0x31584657).putInt(overlay+4,uvFx).putInt(overlay+8,1);
        uv.putInt(overlay+16,0x31545655).putInt(overlay+20,uvBytes);
        uv.putInt(uvAt,0x31545655).putInt(uvAt+4,uvBytes).putInt(uvAt+8,1).putInt(uvAt+12,0)
          .putFloat(uvAt+16,2).putFloat(uvAt+32,1);
        int[] surfacePages={0,0};WorldProjectPacket.visitTexturePages(uv,p->surfacePages[0]+=p,p->surfacePages[1]+=p);
        require(surfacePages[0]==9&&surfacePages[1]==24);
        invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(uv,14));
        WorldProjectPacket.requireAdvancedTransparency(uv,15);
        uv.putFloat(uvAt+16,1);invalidBatch(()->WorldProjectPacket.visitTexturePages(uv,p->{}));
        uv.putFloat(uvAt+16,2).putFloat(uvAt+20,-0f);invalidBatch(()->WorldProjectPacket.visitTexturePages(uv,p->{}));
        uv.putFloat(uvAt+20,0).putFloat(uvAt+24,Float.NaN);invalidBatch(()->WorldProjectPacket.visitTexturePages(uv,p->{}));
        uv.putFloat(uvAt+24,0).putInt(uvAt+12,2);invalidBatch(()->WorldProjectPacket.visitTexturePages(uv,p->{}));
        int bilBytes=100,bilFx=16+8+bilBytes,bilAt=overlay+24;
        ByteBuffer bil=ByteBuffer.allocate(composable.limit()+bilFx).order(ByteOrder.LITTLE_ENDIAN);
        bil.put(composable.array(),0,overlay).position(overlay+bilFx);
        bil.put(composable.array(),overlay,composable.limit()-overlay).position(0);
        bil.putInt(16,(bilFx<<16)|2).putInt(overlay,0x31584657).putInt(overlay+4,bilFx).putInt(overlay+8,1);
        bil.putInt(overlay+16,0x314c4942).putInt(overlay+20,bilBytes);
        bil.putInt(bilAt,0x314c4942).putInt(bilAt+4,bilBytes).putInt(bilAt+8,1)
          .putFloat(bilAt+16,1).putFloat(bilAt+32,1).putFloat(bilAt+48,1).putFloat(bilAt+92,.25f).putInt(bilAt+96,1);
        Arrays.fill(surfacePages,0);WorldProjectPacket.visitTexturePages(bil,p->surfacePages[0]+=p,p->surfacePages[1]+=p);
        require(surfacePages[0]==9&&surfacePages[1]==24);
        invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(bil,15));
        WorldProjectPacket.requireAdvancedTransparency(bil,16);
        bil.putInt(bilAt+12,1);invalidBatch(()->WorldProjectPacket.visitTexturePages(bil,p->{}));
        bil.putInt(bilAt+12,0).putFloat(bilAt+52,1);invalidBatch(()->WorldProjectPacket.visitTexturePages(bil,p->{}));
        bil.putFloat(bilAt+52,0).putFloat(bilAt+32,-1);invalidBatch(()->WorldProjectPacket.visitTexturePages(bil,p->{}));
        bil.putFloat(bilAt+32,1).putFloat(bilAt+92,65537);invalidBatch(()->WorldProjectPacket.visitTexturePages(bil,p->{}));
        bil.putFloat(bilAt+92,.25f).putInt(bilAt+96,2);invalidBatch(()->WorldProjectPacket.visitTexturePages(bil,p->{}));
        // FOG2 and SKY1 reuse LIT1 and IBL1; old compositor profiles cannot
        // admit the independently versioned lanes by forging the envelope.
        int lightBytes=132,fogBytes=20,skyBytes=16,fogSkyFx=16+4*8+lightBytes+iblBytes+fogBytes+skyBytes;
        ByteBuffer fogSky=ByteBuffer.allocate(composable.limit()+fogSkyFx).order(ByteOrder.LITTLE_ENDIAN);
        fogSky.put(composable.array(),0,overlay).position(overlay+fogSkyFx);
        fogSky.put(composable.array(),overlay,composable.limit()-overlay).position(0);
        fogSky.putInt(20,255).putInt(16,(fogSkyFx<<16)|2).putInt(overlay,0x31584657).putInt(overlay+4,fogSkyFx).putInt(overlay+8,4);
        int lightAt=overlay+24,sharedAt=lightAt+lightBytes+8,fogAt=sharedAt+iblBytes+8,skyAt=fogAt+fogBytes+8;
        for(int[] section:new int[][]{{lightAt,0x3154494c,lightBytes},{sharedAt,0x314c4249,iblBytes},{fogAt,0x32474f46,fogBytes},{skyAt,0x31594b53,skyBytes}})
            fogSky.putInt(section[0]-8,section[1]).putInt(section[0]-4,section[2]).putInt(section[0],section[1]);
        fogSky.put(lightAt+128,(byte)4).putInt(sharedAt+4,iblBytes).putInt(sharedAt+8,1).putInt(sharedAt+12,1)
            .putInt(sharedAt+16,4).putInt(sharedAt+20,15).putFloat(sharedAt+24,.8f).putInt(sharedAt+52,2);
        for(int i=0;i<6;i++)fogSky.putInt(sharedAt+28+4*i,21+i);
        fogSky.putFloat(sharedAt+60,1).putFloat(sharedAt+68,2).putInt(fogAt+4,20).putFloat(fogAt+8,220).putFloat(fogAt+12,1320)
            .putInt(skyAt+4,16).putFloat(skyAt+8,.5f);
        WorldProjectPacket.visitTexturePages(fogSky,p->{});invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(fogSky,16));
        invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(fogSky,17));WorldProjectPacket.requireAdvancedTransparency(fogSky,18);
        fogSky.putInt(20,0);invalidBatch(()->WorldProjectPacket.visitTexturePages(fogSky,p->{}));
        fogSky.putInt(20,255).putFloat(lightAt+12,.01f);invalidBatch(()->WorldProjectPacket.visitTexturePages(fogSky,p->{}));
        fogSky.putFloat(lightAt+12,0).putFloat(fogAt+12,220);invalidBatch(()->WorldProjectPacket.visitTexturePages(fogSky,p->{}));
        fogSky.putFloat(fogAt+12,1320).putInt(fogAt+16,1);invalidBatch(()->WorldProjectPacket.visitTexturePages(fogSky,p->{}));
        fogSky.putInt(fogAt+16,0).putFloat(skyAt+8,17);invalidBatch(()->WorldProjectPacket.visitTexturePages(fogSky,p->{}));
        // TRN1 borrows only the immutable scene color and ordered final draws.
        int thinBytes=40,thinFx=16+8+thinBytes,thinAt=overlay+24;
        ByteBuffer thin=ByteBuffer.allocate(composable.limit()+thinFx).order(ByteOrder.LITTLE_ENDIAN);
        thin.put(composable.array(),0,overlay).position(overlay+thinFx);
        thin.put(composable.array(),overlay,composable.limit()-overlay).position(0);
        thin.putInt(16,(thinFx<<16)|2).putInt(overlay,0x31584657).putInt(overlay+4,thinFx).putInt(overlay+8,1);
        thin.putInt(overlay+16,0x314e5254).putInt(overlay+20,thinBytes);
        thin.putInt(thinAt,0x314e5254).putInt(thinAt+4,thinBytes).putInt(thinAt+8,1).putInt(thinAt+16,1)
            .putInt(thinAt+24,1).putFloat(thinAt+32,1f).putFloat(thinAt+36,1.5f);
        WorldProjectPacket.visitTexturePages(thin,p->{});invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(thin,19));WorldProjectPacket.requireAdvancedTransparency(thin,20);
        thin.putInt(thinAt+12,1);invalidBatch(()->WorldProjectPacket.visitTexturePages(thin,p->{}));
        thin.putInt(thinAt+12,0).putInt(thinAt+28,1);invalidBatch(()->WorldProjectPacket.visitTexturePages(thin,p->{}));
        thin.putInt(thinAt+28,0).putFloat(thinAt+32,Float.NaN);invalidBatch(()->WorldProjectPacket.visitTexturePages(thin,p->{}));
        thin.putFloat(thinAt+32,1).putFloat(thinAt+36,3.1f);invalidBatch(()->WorldProjectPacket.visitTexturePages(thin,p->{}));
        // WAT1 is a typed camera/scene-copy contract, never a page reference.
        int waterBytes=264,waterFx=16+8+waterBytes,waterAt=overlay+24;
        ByteBuffer water=ByteBuffer.allocate(composable.limit()+waterFx).order(ByteOrder.LITTLE_ENDIAN);
        water.put(composable.array(),0,overlay).position(overlay+waterFx);
        water.put(composable.array(),overlay,composable.limit()-overlay).position(0);
        water.putInt(16,(waterFx<<16)|2).putInt(overlay,0x31584657).putInt(overlay+4,waterFx).putInt(overlay+8,1);
        water.putInt(overlay+16,0x31544157).putInt(overlay+20,waterBytes);
        water.putInt(waterAt,0x31544157).putInt(waterAt+4,waterBytes).putInt(waterAt+8,1)
            .putInt(waterAt+12,1).putFloat(waterAt+24,1).putInt(waterAt+160,1);
        for(int diag=0;diag<4;diag++){water.putFloat(waterAt+32+20*diag,1);water.putFloat(waterAt+96+20*diag,1);}
        float[] waterRow={.7f,1.33f,.5f,6f,1f,.1f,.2f,.3f,2.25f,.06f,7f,1f,1f,0f,.5f,.12f,.9f,.03f,0f,0f,.5f,1f,.35f,3f};
        for(int i=0;i<waterRow.length;i++)water.putFloat(waterAt+164+i*4,waterRow[i]);
        Arrays.fill(surfacePages,0);WorldProjectPacket.visitTexturePages(water,p->surfacePages[0]+=p,p->surfacePages[1]+=p);
        require(surfacePages[0]==9&&surfacePages[1]==24);
        invalidBatch(()->WorldProjectPacket.requireAdvancedTransparency(water,18));
        WorldProjectPacket.requireAdvancedTransparency(water,19);
        water.putInt(waterAt+160,0);invalidBatch(()->WorldProjectPacket.visitTexturePages(water,p->{}));
        water.putInt(waterAt+160,1).putFloat(waterAt+164,Float.NaN);invalidBatch(()->WorldProjectPacket.visitTexturePages(water,p->{}));
        water.putFloat(waterAt+164,.7f).putInt(waterAt+260,1);invalidBatch(()->WorldProjectPacket.visitTexturePages(water,p->{}));
        // PST1 has no resource page fields. Its exact finite descriptor must
        // be validated before any page transfer, and E3D8 still refuses it.
        int postBytes=48,postFx=16+8+postBytes;
        ByteBuffer post=ByteBuffer.allocate(composable.limit()+postFx).order(ByteOrder.LITTLE_ENDIAN);
        post.put(composable.array(),0,overlay).position(overlay+postFx);
        post.put(composable.array(),overlay,composable.limit()-overlay).position(0);
        post.putInt(16,(postFx<<16)|2).putInt(overlay,0x31584657).putInt(overlay+4,postFx).putInt(overlay+8,1);
        post.putInt(overlay+16,0x31545350).putInt(overlay+20,postBytes);
        int pst=overlay+24;
        post.putInt(pst,0x31545350).putInt(pst+4,3).putInt(pst+8,4);
        post.putFloat(pst+16,1).putFloat(pst+20,1.42f).putFloat(pst+24,.36f).putFloat(pst+28,.18f)
            .putFloat(pst+32,.35f).putFloat(pst+36,1).putFloat(pst+40,1.13f).putFloat(pst+44,.94f);
        WorldProjectPacket.visitTexturePages(post,page->{});
        // RSL1 is a new typed post descriptor, never a texture-page reference.
        int scaleExtra=32,scaleStart=overlay+postFx;
        ByteBuffer scaled=ByteBuffer.allocate(post.limit()+scaleExtra).order(ByteOrder.LITTLE_ENDIAN);
        scaled.put(post.array(),0,scaleStart).position(scaleStart+scaleExtra);
        scaled.put(post.array(),scaleStart,post.limit()-scaleStart).position(0);
        scaled.putInt(16,((postFx+scaleExtra)<<16)|2).putInt(overlay+4,postFx+scaleExtra).putInt(overlay+8,2);
        scaled.putInt(scaleStart,0x314c5352).putInt(scaleStart+4,24);
        int scale=scaleStart+8;scaled.putInt(scale,0x314c5352).putInt(scale+4,144).putInt(scale+8,96).putInt(scale+12,288).putInt(scale+16,192);
        WorldProjectPacket.visitTexturePages(scaled,page->{});
        scaled.putInt(scale+20,1);invalidBatch(()->WorldProjectPacket.visitTexturePages(scaled,page->{}));
        scaled.putInt(scale+20,0).putInt(scale+4,289);invalidBatch(()->WorldProjectPacket.visitTexturePages(scaled,page->{}));
        // DPT1 requires the corresponding PST1 and introduces no imported page.
        int depthBytes=160,depthExtra=8+depthBytes,postEnd=overlay+postFx;
        ByteBuffer depth=ByteBuffer.allocate(post.limit()+depthExtra).order(ByteOrder.LITTLE_ENDIAN);
        depth.put(post.array(),0,postEnd).position(postEnd+depthExtra);depth.put(post.array(),postEnd,post.limit()-postEnd).position(0);
        depth.putInt(16,((postFx+depthExtra)<<16)|2).putInt(overlay+4,postFx+depthExtra).putInt(overlay+8,2);
        depth.putInt(postEnd,0x31545044).putInt(postEnd+4,depthBytes);
        int dpt=postEnd+8;depth.putInt(dpt,0x31545044).putInt(dpt+4,depthBytes).putInt(dpt+8,1);
        for(int i=0;i<4;i++)depth.putFloat(dpt+16+20*i,1);
        depth.putFloat(dpt+80,.67f).putFloat(dpt+84,1.14f).putFloat(dpt+88,.025f);
        WorldProjectPacket.visitTexturePages(depth,page->{});
        depth.putInt(dpt+8,4);invalidBatch(()->WorldProjectPacket.visitTexturePages(depth,page->{}));
        depth.putInt(dpt+8,1).putInt(dpt+12,1);invalidBatch(()->WorldProjectPacket.visitTexturePages(depth,page->{}));
        post.putFloat(pst+24,1.1f);invalidBatch(()->WorldProjectPacket.visitTexturePages(post,page->{}));
        post.putFloat(pst+24,.36f).putInt(pst+8,7);invalidBatch(()->WorldProjectPacket.visitTexturePages(post,page->{}));
        post.putInt(pst+8,4).putInt(0,WorldProjectPacket.EFFECT_STREAM_MAGIC);
        invalidBatch(()->WorldProjectPacket.visitTexturePages(post,page->{}));
        instanceReset.putInt(0,0x42443345);
        require(WorldProjectPacket.recovers(composable,instanceReset) && !WorldProjectPacket.recovers(mixed,instanceReset));
        shortHeader.putInt(0,0x42443345);
        invalidBatch(()->WorldProjectPacket.batchCount(shortHeader));
        PlayerGraphics.Frame composedFrame=new PlayerGraphics.Frame(6,composable.array(),Collections.emptyMap(),WorldProjectPacket.Batches.EMPTY);
        reject(()->recorder.add(composedFrame));require(recorder.size()==0);
        PlayerGraphics.Frame streamed = new PlayerGraphics.Frame(6, draw.array(), Collections.emptyMap(), packets);
        reject(() -> recorder.add(streamed));
        require(recorder.size() == 0);
        ProjectBenchmark capture = new ProjectBenchmark("capture", null, directory, W, H);
        reject(() -> capture.enqueued(streamed));
        reject(() -> capture.enqueued(instanced));
        require(!new File(directory, "egret-project-replay.egrp").exists());
    }

    private static final int REF1 = 0x31464552, LIT1 = 0x3154494c, S3D1 = 0x31443353, C3D1 = 0x31443343;

    private static ByteBuffer reflectionPacket(int... kinds) {
        int draws = 4, length = 16;
        for (int kind : kinds) length += 8 + (kind == REF1 ? 148 : kind == LIT1 ? 132 : 4);
        int start = 176 + draws * 128, hud = start + length;
        ByteBuffer b = ByteBuffer.allocate(hud + 24).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(0, WorldProjectPacket.EFFECT_STREAM_MAGIC).putInt(4, 9).putInt(8, 24)
            .putInt(16, (length << 16) | draws);
        for (int i = 0, draw = 176; i < draws; i++, draw += 128)
            b.putInt(draw + 88, i + 1).putInt(draw + 96, i + 11).putInt(draw + 100, i + 21);
        b.putInt(start, 0x31584657).putInt(start + 4, length).putInt(start + 8, kinds.length);
        int cursor = start + 16;
        for (int kind : kinds) {
            int size = kind == REF1 ? 148 : kind == LIT1 ? 132 : 4;
            b.putInt(cursor, kind).putInt(cursor + 4, size);
            cursor += 8;
            b.putInt(cursor, kind);
            if (kind == REF1) {
                b.putInt(cursor + 4, size).putInt(cursor + 8, 7).putInt(cursor + 12, 3)
                    .putInt(cursor + 16, 640).putInt(cursor + 20, 360).putInt(cursor + 24, 9)
                    .putInt(cursor + 28, 1).putInt(cursor + 32, 3).putInt(cursor + 36, 2)
                    .putInt(cursor + 40, 1);
                for (int i = 0; i < 4; i++) b.putFloat(cursor + 48 + i * 20, 1);
                b.putInt(cursor + 128, 0).putInt(cursor + 132, 3).putInt(cursor + 136, 1)
                    .putFloat(cursor + 140, 0.5f).putFloat(cursor + 144, 0.01f);
            }
            // The two shader markers test only the outer framing in the Java visitor;
            // complete shader records and draw indices are validated by Rust.
            cursor += size;
        }
        b.putInt(hud, 0x32524745).putInt(hud + 4, 9).putInt(hud + 8, W).putInt(hud + 12, H);
        return b;
    }

    private static ByteBuffer composableReflectionPacket() {
        int draws=4,start=184+draws*132,reflectionBytes=148,materialBytes=8+12*draws;
        int length=16+8+reflectionBytes+8+materialBytes,hud=start+length;
        ByteBuffer b=ByteBuffer.allocate(hud+24).order(ByteOrder.LITTLE_ENDIAN),old=reflectionPacket(REF1);
        b.putInt(0,0x42443345).putInt(4,9).putInt(8,24).putInt(16,(length<<16)|draws);
        for(int i=0,draw=184;i<draws;i++,draw+=132)b.putInt(draw+88,i+1).putInt(draw+96,i+11).putInt(draw+100,i+21);
        b.putInt(start,0x31584657).putInt(start+4,length).putInt(start+8,2).putInt(start+16,REF1).putInt(start+20,reflectionBytes);
        int ref=start+24;for(int i=0;i<reflectionBytes;i++)b.put(ref+i,old.get(176+4*128+24+i));
        int header=ref+reflectionBytes; b.putInt(header,0x3154414d).putInt(header+4,materialBytes);
        int mat=header+8;b.putInt(mat,0x3154414d).putInt(mat+4,draws).putInt(mat+8,33).putInt(mat+12,34).putFloat(mat+16,.5f);
        b.putInt(hud,0x32524745).putInt(hud+4,9).putInt(hud+8,W).putInt(hud+12,H);
        return b;
    }

    private static void reflectionTransport() {
        // Include the mirror-only draw's color and linear pages in ownership scanning.
        // REF1 owns a private target, so there are no additional imported page IDs.
        for (ByteBuffer b : new ByteBuffer[]{reflectionPacket(REF1), reflectionPacket(LIT1, S3D1, C3D1, REF1)}) {
            int[] views = {0, 0};
            require(WorldProjectPacket.stageOffset(b) == b.limit() - 24);
            WorldProjectPacket.visitTexturePages(b, page -> views[0] += page, page -> views[1] += page);
            require(views[0] == 10 && views[1] == 140);
        }
        int reflection = 176 + 4 * 128 + 16 + 8;
        for (int[] changed : new int[][]{{4, 144}, {36, -1}, {36, 5}, {36, 1}, {40, 0}, {40, 5}, {40, Integer.MAX_VALUE}}) {
            ByteBuffer bad = reflectionPacket(REF1);
            bad.putInt(reflection + changed[0], changed[1]);
            invalidBatch(() -> WorldProjectPacket.visitTexturePages(bad, page -> {}));
        }
        ByteBuffer duplicate = reflectionPacket(REF1, REF1);
        invalidBatch(() -> WorldProjectPacket.visitTexturePages(duplicate, page -> {}));
        ByteBuffer outOfOrder = reflectionPacket(REF1, C3D1);
        invalidBatch(() -> WorldProjectPacket.visitTexturePages(outOfOrder, page -> {}));
        ByteBuffer old = reflectionPacket(REF1);
        old.putInt(0, WorldProjectPacket.STREAM_MAGIC);
        invalidBatch(() -> WorldProjectPacket.visitTexturePages(old, page -> {}));
        ByteBuffer composed=composableReflectionPacket();int[] combinedViews={0,0};
        WorldProjectPacket.visitTexturePages(composed,page->combinedViews[0]+=page,page->combinedViews[1]+=page);
        require(combinedViews[0]==43 && combinedViews[1]==174);
        int ref=184+4*132+24;
        composed.putInt(ref+36,5);invalidBatch(()->WorldProjectPacket.visitTexturePages(composed,page->{}));
        composed.putInt(ref+36,2).putInt(ref+148,REF1);invalidBatch(()->WorldProjectPacket.visitTexturePages(composed,page->{}));
        composed.putInt(ref+148,0x3154414d).putInt(0,WorldProjectPacket.EFFECT_STREAM_MAGIC);
        invalidBatch(()->WorldProjectPacket.visitTexturePages(composed,page->{}));
        // A typed HKD1 (no import pages) may follow existing material/reflection sections.
        ByteBuffer original=composableReflectionPacket();int start=184+4*132,hud=original.limit()-24,extra=8+16;
        ByteBuffer hooked=ByteBuffer.allocate(original.limit()+extra).order(ByteOrder.LITTLE_ENDIAN);
        hooked.put(original.array(),0,hud).position(hud+extra);hooked.put(original.array(),hud,24).position(0);
        int length=(hooked.getInt(16)>>>16)+extra;hooked.putInt(16,(length<<16)|4).putInt(start+4,length).putInt(start+8,3);
        hooked.putInt(hud,0x31444b48).putInt(hud+4,16).putInt(hud+8,0x31444b48).putInt(hud+12,4);
        int[] hookViews={0,0};WorldProjectPacket.visitTexturePages(hooked,page->hookViews[0]+=page,page->hookViews[1]+=page);require(hookViews[0]==43&&hookViews[1]==174);
        // Only the outer framing is visited here. Native admission validates the compressed tokens.
        int add=8+32,catalog=hud+8;
        ByteBuffer packed=ByteBuffer.allocate(hooked.limit()+add).order(ByteOrder.LITTLE_ENDIAN);
        packed.put(hooked.array(),0,hud).position(hud+add);packed.put(hooked.array(),hud,hooked.limit()-hud).position(0);
        packed.putInt(16,((length+add)<<16)|4).putInt(start+4,length+add).putInt(start+8,4);
        packed.putInt(hud,0x31534b48).putInt(hud+4,32).putInt(catalog,0x31534b48);
        packed.putInt(catalog+4,28).putInt(catalog+8,32).putInt(catalog+16,0x31485a4c).putInt(catalog+20,4096).putInt(catalog+24,4);
        WorldProjectPacket.visitTexturePages(packed,page->{});
        for(int[] change:new int[][]{{4,29},{16,1},{20,98308},{24,5}}){
            int pos=catalog+change[0],oldWord=packed.getInt(pos);
            packed.putInt(pos,change[1]);invalidBatch(()->WorldProjectPacket.visitTexturePages(packed,page->{}));packed.putInt(pos,oldWord);
        }
        hooked.putInt(hud+12,5);invalidBatch(()->WorldProjectPacket.visitTexturePages(hooked,page->{}));
    }
    private static int[] ordered(int id, int[] first, int[] reversed) { return id % 2 == 0 ? first : reversed; }

    private static void expandedBudget() throws Exception {
        int[] a = {19}, b = {27}, both = {19, 27}, empty = {};
        Map<Integer, PlayerGraphics.Page> pages = Collections.emptyMap();
        ProjectReplayTape.Recorder r = new ProjectReplayTape.Recorder(W, H);
        r.add(new PlayerGraphics.Frame(2, world(0, false, false, a, a, 8000), pages));
        // Both wire packets individually fit. Their two distinct resident definitions would exceed 360,472 bytes.
        reject(() -> r.add(new PlayerGraphics.Frame(2, world(1, false, true, b, both, 8000), pages)));
        require(r.size() == 1);
        r.add(new PlayerGraphics.Frame(2, world(1, false, true, empty, a, 3), pages));
        r.add(new PlayerGraphics.Frame(2, packet(2, 0), pages)); // 2D clears the world predecessor.
        reject(() -> r.add(new PlayerGraphics.Frame(2, world(3, false, true, empty, a, 3), pages)));
    }

    private static void worldOverlay() throws Exception {
        byte[] hud = packet(0,0);
        hud[16] = 0;
        ByteBuffer world = ByteBuffer.allocate(160 + hud.length).order(ByteOrder.LITTLE_ENDIAN);
        world.putInt(0, WorldProjectPacket.MAGIC).putInt(8, hud.length).putInt(20, 255);
        world.position(160);
        world.put(hud);
        require(WorldProjectPacket.stageOffset(world) == 160);
        ProjectReplayTape.Recorder recorder = new ProjectReplayTape.Recorder(W,H);
        require(!recorder.add(new PlayerGraphics.Frame(1, world.array(), Collections.emptyMap())));
        world.putInt(4, 1);
        require(WorldProjectPacket.stageOffset(world) == -1);
        world.putInt(4, 0).putInt(8, Integer.MAX_VALUE);
        require(WorldProjectPacket.stageOffset(world) == -1);
        world.putInt(8, hud.length).putInt(12, 1);
        reject(() -> WorldProjectPacket.validate(world.array(), Collections.emptyMap(), null));
        world.putInt(12, 0).putInt(160, WorldProjectPacket.MAGIC);
        require(WorldProjectPacket.stageOffset(world) == -1);
    }

    private static void compressedPageAdmission() throws Exception {
        byte[] raw=ByteBuffer.allocate(36).order(ByteOrder.LITTLE_ENDIAN).putInt(0x31504345).putInt(1).putInt(1).putInt(1).putInt(3).array();
        Etc2PagePacket parsed=Etc2PagePacket.parse(raw);require(parsed.width==1&&parsed.height==1&&parsed.roles==3);
        for(int[] change:new int[][]{{0,1},{4,0},{8,4097},{12,2},{16,0},{16,4}}){
            byte[] bad=raw.clone();ByteBuffer.wrap(bad).order(ByteOrder.LITTLE_ENDIAN).putInt(change[0],change[1]);
            try {Etc2PagePacket.parse(bad);throw new AssertionError("Invalid compressed page accepted");}catch(IllegalArgumentException expected){}
        }
        int size=20;
        for(int edge=1024;edge>0;edge>>=1)size+=((edge+3)/4)*((edge+3)/4)*16;
        ByteBuffer chain=ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN);
        chain.putInt(0x31504345).putInt(1024).putInt(1024).putInt(11).putInt(3);
        for(int edge=1024,marker=0;edge>0;edge>>=1,marker++){
            int bytes=((edge+3)/4)*((edge+3)/4)*16;
            for(int i=0;i<bytes;i++)chain.put((byte)marker);
        }
        PlayerGraphics.Page original=new PlayerGraphics.Page(1024,1024,chain.array(),3);
        require(original.level(-1)==null&&original.level(3)==null&&original.level(0)==original);
        require(new PlayerGraphics.Page(1,1,raw,3).level(1)==null);
        require(new PlayerGraphics.Page(1,1,new byte[4]).level(0)==null);
        PlayerGraphics.Page selected=original;
        for(int first:new int[]{1,2,0}) {
            selected=selected.level(first);
            require(selected!=null&&selected==selected.level(first));
            ByteBuffer packet=selected.etc2Packet().duplicate();
            require(packet.isDirect());
            byte[] copy=new byte[packet.remaining()];packet.get(copy);
            Etc2PagePacket layout=Etc2PagePacket.parse(copy);
            require(layout.width==(1024>>first)&&layout.height==layout.width&&layout.roles==3&&copy[20]==first);
            require(copy[copy.length-1]==10 && selected.data==original.data && selected.chargedBytes==original.chargedBytes);
            require(original.etc2Packet()==original.data&&original.data.position()==0&&original.data.get(20)==0);
        }
        PlayerGraphics.Page page=new PlayerGraphics.Page(1,1,raw,3);
        ProjectReplayTape.Recorder tape=new ProjectReplayTape.Recorder(W,H);
        reject(()->tape.add(new PlayerGraphics.Frame(1,packet(0,0),Collections.singletonMap(9,page))));
        require(tape.size()==0);
    }

    private static byte[] affinePacket(int id, boolean effect) {
        byte[] old = isolatedPacket(id);
        ByteBuffer b = ByteBuffer.allocate(24 + 52 + 72 + (effect ? 32 + 4 : 0)).order(ByteOrder.LITTLE_ENDIAN);
        b.put(old,0,24).putInt(0,0x37524745).putInt(20,effect ? 3 : 1);
        b.putInt(1).putInt(52).putInt(1);
        for(float f:new float[]{1,-.5f,.25f,1,-2,4,0,0,8,6})b.putFloat(f);
        if(effect)b.putInt(128).putInt(18).putFloat(0).putFloat(0).putFloat(W).putFloat(H).putFloat(3).putInt(1);
        b.putInt(256).put(old,56,64).putInt(1);
        if(effect)b.putInt(129);
        return b.array();
    }

    private static void affineReplay(File file) throws Exception {
        ProjectReplayTape.Recorder rejected=new ProjectReplayTape.Recorder(W,H);
        byte[] valid=affinePacket(0,false);
        for(int[] edit:new int[][]{{24,0},{24,129},{28,48},{28,56},{32,0},{32,9},{36,Float.floatToIntBits(Float.NaN)},
                {68,0},{76,0},{144,0},{144,2},{0,0x36524745}}){
            byte[] bad=valid.clone();ByteBuffer.wrap(bad).order(ByteOrder.LITTLE_ENDIAN).putInt(edit[0],edit[1]);
            reject(()->rejected.add(new PlayerGraphics.Frame(1,bad,Collections.emptyMap())));
        }
        byte[] axis=valid.clone();ByteBuffer.wrap(axis).order(ByteOrder.LITTLE_ENDIAN).putInt(40,0).putInt(44,0);
        reject(()->rejected.add(new PlayerGraphics.Frame(1,axis,Collections.emptyMap())));
        for(int n=24;n<valid.length;n++){
            final byte[] truncated=Arrays.copyOf(valid,n);
            reject(()->rejected.add(new PlayerGraphics.Frame(1,truncated,Collections.emptyMap())));
        }
        require(rejected.size()==0);
        ProjectReplayTape.Recorder tape=new ProjectReplayTape.Recorder(W,H);
        for(int i=0;i<ProjectReplayTape.FRAMES;i++){
            byte[] bytes=i%3==2?isolatedPacket(i):affinePacket(i,i%3==1);
            tape.add(new PlayerGraphics.Frame(3,bytes,Collections.emptyMap()));
        }
        tape.write(file);ProjectReplayTape replay=ProjectReplayTape.read(file,W,H);
        require(Arrays.equals(replay.frame(0,5).bytes,affinePacket(0,false)));
        require(Arrays.equals(replay.frame(1,5).bytes,affinePacket(1,true)));
        require(Arrays.equals(replay.frame(2,5).bytes,isolatedPacket(2)));
        ByteBuffer standalone=ByteBuffer.wrap(valid).order(ByteOrder.LITTLE_ENDIAN);
        invalidBatch(()->WorldProjectPacket.requireAffineClip(standalone,6,1));
        invalidBatch(()->WorldProjectPacket.requireAffineClip(standalone,7,0));
        WorldProjectPacket.requireAffineClip(standalone,7,1);
        ByteBuffer world=ByteBuffer.allocate(184+valid.length).order(ByteOrder.LITTLE_ENDIAN);
        world.putInt(0,WorldProjectPacket.COMPOSABLE_STREAM_MAGIC).putInt(8,valid.length).position(184);
        world.put(valid).putInt(184+16,0);
        require(WorldProjectPacket.stageOffset(world)==184);
        invalidBatch(()->WorldProjectPacket.requireAffineClip(world,6,1));
        invalidBatch(()->WorldProjectPacket.requireAffineClip(world,7,0));
        WorldProjectPacket.requireAffineClip(world,7,1);
        world.putInt(0,WorldProjectPacket.MIXED_STREAM_MAGIC);
        require(WorldProjectPacket.stageOffset(world)==-1);
        invalidBatch(()->WorldProjectPacket.requireAffineClip(world,7,1));
    }

    private static byte[] tintPacket(int id,boolean affine){
        if(affine){
            byte[] b=affinePacket(id,false);
            ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).putInt(0,0x38524745).putInt(76,256|512);
            return b;
        }
        byte[] old=isolatedPacket(id);
        ByteBuffer b=ByteBuffer.allocate(128).order(ByteOrder.LITTLE_ENDIAN);
        b.put(old,0,24).putInt(0,0x38524745).putInt(20,1);
        b.putInt(0).putInt(8).putInt(512|2048).put(old,56,64);
        for(float v:new float[]{1,.5f,1,1,.2f,0,0})b.putFloat(v);
        return b.array();
    }
    /** A group whose only draw takes away from it. */
    private static byte[] erasePacket(int id){
        byte[] old=isolatedPacket(id);
        ByteBuffer b=ByteBuffer.allocate(24+8+28+68+4).order(ByteOrder.LITTLE_ENDIAN);
        b.put(old,0,24).putInt(0,0x38524745);
        b.putInt(0).putInt(8).put(old,24,28).putInt(4096).put(old,56,64).putInt(129);
        return b.array();
    }
    private static void groupEraseReplay(File file)throws Exception{
        ProjectReplayTape.Recorder tape=new ProjectReplayTape.Recorder(W,H);
        byte[] valid=erasePacket(0);
        for(int blend:new int[]{4,8,512,1024}){
            byte[] bad=valid.clone();ByteBuffer.wrap(bad).order(ByteOrder.LITTLE_ENDIAN).putInt(60,4096|blend);
            reject(()->tape.add(new PlayerGraphics.Frame(1,bad,Collections.emptyMap())));
        }
        // The stage itself has nothing under it to show.
        byte[] bare=tintPacket(0,false);ByteBuffer.wrap(bare).order(ByteOrder.LITTLE_ENDIAN).putInt(32,4096|2048);
        reject(()->tape.add(new PlayerGraphics.Frame(1,bare,Collections.emptyMap())));
        require(tape.size()==0);
        for(int i=0;i<ProjectReplayTape.FRAMES;i++)tape.add(new PlayerGraphics.Frame(7,erasePacket(i),Collections.emptyMap()));
        tape.write(file);
        require(Arrays.equals(ProjectReplayTape.read(file,W,H).frame(1,5).bytes,erasePacket(1)));
    }
    private static void spineTintReplay(File file)throws Exception{
        ProjectReplayTape.Recorder rejected=new ProjectReplayTape.Recorder(W,H);
        byte[] valid=tintPacket(0,false);
        for(int[] change:new int[][]{{24,1},{28,4},{32,0},{32,512|2048|4},{32,1024},{100,Float.floatToIntBits(Float.NaN)},{116,Float.floatToIntBits(2f)},{0,0x37524745}}){
            byte[] bad=valid.clone();ByteBuffer.wrap(bad).order(ByteOrder.LITTLE_ENDIAN).putInt(change[0],change[1]);
            reject(()->rejected.add(new PlayerGraphics.Frame(1,bad,Collections.emptyMap())));
        }
        for(int n=24;n<valid.length;n++){
            final byte[] bad=Arrays.copyOf(valid,n);
            reject(()->rejected.add(new PlayerGraphics.Frame(1,bad,Collections.emptyMap())));
        }
        require(rejected.size()==0);
        ProjectReplayTape.Recorder tape=new ProjectReplayTape.Recorder(W,H);
        for(int i=0;i<ProjectReplayTape.FRAMES;i++)
            tape.add(new PlayerGraphics.Frame(7,tintPacket(i,i%2==1),Collections.emptyMap()));
        tape.write(file);ProjectReplayTape replay=ProjectReplayTape.read(file,W,H);
        require(Arrays.equals(replay.frame(0,5).bytes,valid));
        require(Arrays.equals(replay.frame(1,5).bytes,tintPacket(1,true)));
        ByteBuffer plain=ByteBuffer.wrap(valid).order(ByteOrder.LITTLE_ENDIAN);
        invalidBatch(()->WorldProjectPacket.requireProjectExtensions(plain,7,1,1));
        invalidBatch(()->WorldProjectPacket.requireProjectExtensions(plain,8,1,0));
        WorldProjectPacket.requireProjectExtensions(plain,8,0,1);
        byte[] clipped=tintPacket(0,true);
        ByteBuffer c=ByteBuffer.wrap(clipped).order(ByteOrder.LITTLE_ENDIAN);
        invalidBatch(()->WorldProjectPacket.requireProjectExtensions(c,8,0,1));
        WorldProjectPacket.requireProjectExtensions(c,8,1,1);
        ByteBuffer world=ByteBuffer.allocate(184+valid.length).order(ByteOrder.LITTLE_ENDIAN);
        world.putInt(0,WorldProjectPacket.COMPOSABLE_STREAM_MAGIC).putInt(8,valid.length).position(184);
        world.put(valid).putInt(184+16,0);
        require(WorldProjectPacket.stageOffset(world)==184);
        invalidBatch(()->WorldProjectPacket.requireProjectExtensions(world,8,1,0));
        WorldProjectPacket.requireProjectExtensions(world,8,0,1);
        world.putInt(0,WorldProjectPacket.MIXED_STREAM_MAGIC);
        require(WorldProjectPacket.stageOffset(world)==-1);
    }

    public static void main(String[] args) throws Exception {
        compressedPageAdmission();
        worldOverlay();
        texturedWorldOverlay();
        lightTableSurvivesReplay();
        residentWorldOverlay();
        customShaders();
        File dir = Files.createTempDirectory("egret-project-tape-test").toFile();
        File file = new File(dir, "scene.bin");
        try {
            ProjectReplayTape.Recorder recorder = fixture(false);
            require(recorder.size() == 210);
            String digest = recorder.write(file);
            byte[] original = Files.readAllBytes(file.toPath());
            require(original.length < 210 * 100 + 100 && ByteBuffer.wrap(original).getInt(4) == 1);
            require(digest.equals(fixture(true).write(file)));
            require(Arrays.equals(original, Files.readAllBytes(file.toPath())));
            ProjectReplayTape tape = ProjectReplayTape.read(file, W, H);
            require(digest.equals(tape.sha256()) && digest.matches("[0-9a-f]{64}"));
            PlayerGraphics.Frame first = tape.frame(0, 19), second = tape.frame(1, 19);
            require(first.epoch == 19 && tape.frame(0, 23).epoch == 23);
            require(Arrays.equals(first.bytes, packet(0, 2)) && Arrays.equals(second.bytes, packet(1, 2)));
            require(first.pages == second.pages && first.pages.get(2) == first.pages.get(9));
            require(first.pages.get(2).data.get(0) == 120 && first.pages.get(2).data.get(3) == 127);
            require(tape.frame(2, 19).pages.isEmpty());
            require(tape.frame(3, 19).pages.size() == 1 && tape.frame(3, 19).pages.get(9).data.get(0) == 36);
            require(tape.frame(3, 19).pages == tape.frame(209, 19).pages);
            require(tape.frame(209, 19).id() == 209);
            reject(() -> ProjectReplayTape.read(file, W + 1, H));
            ProjectReplayTape.Recorder partial = new ProjectReplayTape.Recorder(W, H);
            reject(() -> partial.write(file));
            require(Arrays.equals(original, Files.readAllBytes(file.toPath())));
            reject(() -> partial.add(new PlayerGraphics.Frame(1, packet(0, 9), Collections.emptyMap())));
            partial.add(new PlayerGraphics.Frame(1, packet(0, 0), Collections.emptyMap()));
            reject(() -> partial.add(new PlayerGraphics.Frame(2, packet(1, 0), Collections.emptyMap())));
            reject(() -> partial.add(new PlayerGraphics.Frame(1, packet(2, 0), Collections.emptyMap())));
            require(partial.size() == 1);
            malformed(file, original, 0, 3, false);
            malformed(file, original, 16, Integer.MAX_VALUE, true);
            malformed(file, original, 20, -1, true); // No previous snapshot to reuse.
            malformed(file, original, 25, 8, true); // Forward page-generation reference.
            malformed(file, original, 29, Integer.MAX_VALUE, true); // Invented page width.
            byte[] damaged = original.clone();
            damaged[damaged.length - 1] ^= 0x10;
            Files.write(file.toPath(), damaged);
            reject(() -> ProjectReplayTape.read(file, W, H));
            Files.write(file.toPath(), Arrays.copyOf(original, original.length - 10));
            reject(() -> ProjectReplayTape.read(file, W, H));
            Files.write(file.toPath(), Arrays.copyOf(original, original.length + 1));
            reject(() -> ProjectReplayTape.read(file, W, H));
            atlasReplay(file);
            indexedReplay(file);
            materialReplay();
            effectReplay(file);
            maskReplay(file);
            affineReplay(file);
            spineTintReplay(file);
            groupEraseReplay(file);
            expandedBudget();
            residentReplay(file);
            skinnedReplay(file);
            streamedTransport(dir);
            reflectionTransport();
            System.out.println("Project replay: legacy and resident tapes, full-frame recovery, page generations, identity and rejection passed.");
        } finally {
            Files.deleteIfExists(file.toPath());
            Files.deleteIfExists(dir.toPath());
        }
    }
    private ProjectReplayTapeTest() {}
}
