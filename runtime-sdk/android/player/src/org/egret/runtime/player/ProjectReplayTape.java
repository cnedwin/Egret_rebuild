// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.DigestInputStream;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.IntFunction;

/** A bounded, local recording of the exact project submissions and immutable RGBA page versions. */
final class ProjectReplayTape {
    static final int FRAMES = 210;
    private static final int MAGIC = 0x45475250, FULL_VERSION = 1, RESIDENT_VERSION = 2, EGR2 = 0x32524745, EGR3 = 0x33524745, EGR4 = 0x34524745, EGR5 = 0x35524745, EGR6 = 0x36524745, EGR7 = 0x37524745, EGR8=0x38524745, EGR9 = WorldProjectPacket.SHADER_FRAME_MAGIC;
    /** Added to the version of a tape whose frames have custom shaders. It has their descriptions before its frames. */
    private static final int WITH_SHADERS = 16, MAX_SHADERS = 1024;
    private static final int MAX_BYTES = 64 << 20, MAX_GENERATIONS = 4096, CHECKSUM = 32;
    private static final int HEADER = 5 * Integer.BYTES, REUSE = -1;
    private final PlayerGraphics.Frame[] frames;
    private final WorldProjectPacket.GeometryState[] geometry;
    private final String digest;

    private final Map<Integer, String> shaders;

    private ProjectReplayTape(PlayerGraphics.Frame[] frames, WorldProjectPacket.GeometryState[] geometry, Map<Integer, String> shaders, byte[] checksum) {
        this.shaders = shaders;
        this.frames = frames;
        this.geometry = geometry;
        digest = hex(checksum);
    }
    String sha256() { return digest; }
    /** The descriptions of the custom shaders that its frames name, by their numbers. */
    Map<Integer, String> shaders() { return shaders; }
    PlayerGraphics.Frame frame(int index, int epoch) {
        PlayerGraphics.Frame stored = frames[index];
        return new PlayerGraphics.Frame(epoch, stored.bytes, stored.pages);
    }

    PlayerGraphics.Frame fullFrame(int index, int epoch) {
        PlayerGraphics.Frame stored = frames[index];
        WorldProjectPacket.GeometryState world = geometry[index];
        return new PlayerGraphics.Frame(epoch, world == null ? stored.bytes : world.complete(stored.bytes), stored.pages);
    }

    static final class Recorder {
        private final int width, height;
        private final ArrayList<PlayerGraphics.Frame> frames = new ArrayList<>(FRAMES);
        private final IdentityHashMap<PlayerGraphics.Page, Boolean> pages = new IdentityHashMap<>();
        private final TreeMap<Integer, String> shaders = new TreeMap<>();
        private long fileBytes = HEADER + CHECKSUM;
        private int version = FULL_VERSION;
        private WorldProjectPacket.GeometryState previousWorld;

        Recorder(int width, int height) {
            if (!dimension(width) || !dimension(height)) throw new IllegalArgumentException("Invalid replay stage");
            this.width = width;
            this.height = height;
        }
        int size() { return frames.size(); }

        // Call after a successful native draw. Published page maps and Page objects are
        // immutable; the command packet is copied only on this opt-in capture path.
        boolean add(PlayerGraphics.Frame frame) throws IOException { return add(frame, number -> null); }

        /** `descriptions` has what the game registered under the number of a custom shader. */
        boolean add(PlayerGraphics.Frame frame, IntFunction<String> descriptions) throws IOException {
            int index = frames.size();
            if (index == FRAMES || (index != 0 && frame.epoch != frames.get(0).epoch))
                throw new IOException("Replay collection crossed its session boundary");
            if (frame.bytes == null || frame.bytes.length < 24) throw new IOException("Missing or truncated project packet");
            long next = fileBytes + 8L + frame.bytes.length;
            if (next > MAX_BYTES || frame.bytes.length > WorldProjectPacket.TEXTURED_LIMIT)
                throw new IOException("Replay capture exceeds its storage budget");
            byte[] owned = frame.bytes.clone();
            WorldProjectPacket.GeometryState world = validatePacket(owned, index, width, height, frame.pages, previousWorld);
            Map<Integer, String> named = new HashMap<>();
            for (int number : shaderNumbers(owned)) {
                String description = descriptions.apply(number), known = shaders.get(number);
                if (description == null || (known != null && !known.equals(description)))
                    throw new IOException("Unknown or replaced custom shader " + number);
                if (known == null) {
                    named.put(number, description);
                    next += 8L + description.getBytes(StandardCharsets.UTF_8).length;
                }
            }
            if (shaders.isEmpty() && !named.isEmpty()) next += 4;
            if (shaders.size() + named.size() > MAX_SHADERS || next > MAX_BYTES)
                throw new IOException("Replay capture exceeds its storage budget");
            Map<Integer, PlayerGraphics.Page> previous = index == 0 ? null : frames.get(index - 1).pages;
            if (!frame.pages.equals(previous)) {
                if (frame.pages.size() > 255) throw new IOException("Too many replay slots");
                IdentityHashMap<PlayerGraphics.Page, Boolean> added = new IdentityHashMap<>();
                next += 5L * frame.pages.size();
                for (Map.Entry<Integer, PlayerGraphics.Page> entry : frame.pages.entrySet()) {
                    Integer slot = entry.getKey();
                    PlayerGraphics.Page page = entry.getValue();
                    if (slot == null || slot < 1 || slot > 255 || page == null)
                        throw new IOException("Invalid replay page slot");
                    if(page.etc2Roles!=0)throw new IOException("Recording ETC2 world-only pages is not supported by the RGBA replay format");
                    if (!pages.containsKey(page) && added.put(page, true) == null) {
                        int length = pageLength(page.width, page.height);
                        if (page.data.capacity() != length) throw new IOException("Invalid RGBA storage");
                        next += 8L + length;
                    }
                }
                if (pages.size() + added.size() > MAX_GENERATIONS || next > MAX_BYTES)
                    throw new IOException("Replay capture exceeds its storage budget");
                pages.putAll(added);
            }
            if (world != null && world.incremental()) version = RESIDENT_VERSION;
            frames.add(new PlayerGraphics.Frame(frame.epoch, owned, frame.pages));
            previousWorld = world;
            shaders.putAll(named);
            fileBytes = next;
            return frames.size() == FRAMES;
        }

        // Serialize off the render thread. Rename only after every payload byte and its
        // digest reach disk; a rejected capture or interrupted write leaves the old tape intact.
        String write(File target) throws IOException {
            if (frames.size() != FRAMES) throw new IOException("Incomplete replay");
            File temp = File.createTempFile("egret-replay-", ".tmp", target.getAbsoluteFile().getParentFile());
            try {
                MessageDigest sha = sha256Digest();
                byte[] checksum;
                try (FileOutputStream file = new FileOutputStream(temp);
                     DigestOutputStream hash = new DigestOutputStream(new BufferedOutputStream(file), sha);
                     DataOutputStream out = new DataOutputStream(hash)) {
                    out.writeInt(MAGIC); out.writeInt(version + (shaders.isEmpty() ? 0 : WITH_SHADERS));
                    out.writeInt(width); out.writeInt(height); out.writeInt(FRAMES);
                    if (!shaders.isEmpty()) {
                        out.writeInt(shaders.size());
                        for (Map.Entry<Integer, String> shader : shaders.entrySet()) {
                            byte[] text = shader.getValue().getBytes(StandardCharsets.UTF_8);
                            out.writeInt(shader.getKey()); out.writeInt(text.length);
                            out.write(text);
                        }
                    }
                    IdentityHashMap<PlayerGraphics.Page, Integer> ids = new IdentityHashMap<>();
                    Map<Integer, PlayerGraphics.Page> previous = null;
                    byte[] block = new byte[16384];
                    for (PlayerGraphics.Frame frame : frames) {
                        if (frame.pages.equals(previous)) out.writeInt(REUSE);
                        else {
                            out.writeInt(frame.pages.size());
                            // Insertion order differs between VMs. Slot order defines generation identity.
                            for (Map.Entry<Integer, PlayerGraphics.Page> entry : new TreeMap<>(frame.pages).entrySet()) {
                                out.writeByte(entry.getKey());
                                PlayerGraphics.Page page = entry.getValue();
                                Integer known = ids.get(page);
                                if (known != null) out.writeInt(known);
                                else {
                                    int id = ids.size() + 1;
                                    ids.put(page, id);
                                    out.writeInt(id); out.writeInt(page.width); out.writeInt(page.height);
                                    ByteBuffer data = page.data.duplicate();
                                    data.clear();
                                    while (data.hasRemaining()) {
                                        int count = Math.min(block.length, data.remaining());
                                        data.get(block, 0, count);
                                        out.write(block, 0, count);
                                    }
                                }
                            }
                            previous = frame.pages;
                        }
                        out.writeInt(frame.bytes.length);
                        out.write(frame.bytes);
                    }
                    checksum = sha.digest();
                    hash.on(false);
                    out.write(checksum);
                    out.flush();
                    file.getFD().sync();
                }
                Files.move(temp.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE,
                    StandardCopyOption.REPLACE_EXISTING);
                return hex(checksum);
            } finally { Files.deleteIfExists(temp.toPath()); }
        }
    }

    static ProjectReplayTape read(File file, int width, int height) throws IOException {
        // Use the open file's size so a concurrent atomic replacement cannot change
        // the length bound for the inode being parsed.
        try (FileInputStream source = new FileInputStream(file);
             DataInputStream raw = new DataInputStream(new BufferedInputStream(source))) {
            long size = source.getChannel().size();
            if (size < HEADER + CHECKSUM || size > MAX_BYTES || !dimension(width) || !dimension(height))
                throw new IOException("Invalid replay size or stage");
            MessageDigest sha = sha256Digest();
            Input in = new Input(raw, sha, size - CHECKSUM);
            int magic = in.integer(), version = in.integer();
            boolean custom = (version & WITH_SHADERS) != 0;
            version &= ~WITH_SHADERS;
            if (magic != MAGIC || (version != FULL_VERSION && version != RESIDENT_VERSION) || in.integer() != width
                || in.integer() != height || in.integer() != FRAMES) throw new IOException("Replay header mismatch");
            TreeMap<Integer, String> shaders = new TreeMap<>();
            if (custom) {
                int count = in.integer();
                if (count < 1 || count > MAX_SHADERS) throw new IOException("Invalid replay shaders");
                for (int i = 0; i < count; i++) {
                    int number = in.integer();
                    if (number < 1 || number > 65535 || (!shaders.isEmpty() && number <= shaders.lastKey())) throw new IOException("Invalid replay shaders");
                    shaders.put(number, new String(in.bytes(in.integer()), StandardCharsets.UTF_8));
                }
            }
            ArrayList<PlayerGraphics.Page> generations = new ArrayList<>();
            PlayerGraphics.Frame[] frames = new PlayerGraphics.Frame[FRAMES];
            WorldProjectPacket.GeometryState[] geometry = new WorldProjectPacket.GeometryState[FRAMES];
            Map<Integer, PlayerGraphics.Page> snapshot = null;
            for (int index = 0; index < FRAMES; index++) {
                int count = in.integer();
                if (count == REUSE) {
                    if (snapshot == null) throw new IOException("Missing initial page snapshot");
                } else {
                    if (count < 0 || count > 255) throw new IOException("Invalid replay snapshot");
                    Map<Integer, PlayerGraphics.Page> current = new HashMap<>();
                    int last = 0;
                    for (int slotIndex = 0; slotIndex < count; slotIndex++) {
                        int slot = in.slot(), generation = in.integer();
                        if (slot <= last || generation < 1 || generation > generations.size() + 1
                            || generation > MAX_GENERATIONS) throw new IOException("Invalid replay slot or generation");
                        last = slot;
                        if (generation > generations.size()) {
                            int w = in.integer(), h = in.integer();
                            generations.add(new PlayerGraphics.Page(w, h, in.bytes(pageLength(w, h))));
                        }
                        current.put(slot, generations.get(generation - 1));
                    }
                    snapshot = Collections.unmodifiableMap(current);
                }
                byte[] bytes = in.command(in.integer());
                WorldProjectPacket.GeometryState predecessor = version == RESIDENT_VERSION && index > 0 ? geometry[index - 1] : null;
                geometry[index] = validatePacket(bytes, index, width, height, snapshot, predecessor);
                for (int number : shaderNumbers(bytes)) if (!shaders.containsKey(number)) throw new IOException("Unknown custom shader " + number);
                frames[index] = new PlayerGraphics.Frame(0, bytes, snapshot);
            }
            if (in.remaining != 0) throw new IOException("Trailing replay payload");
            byte[] actual = sha.digest(), expected = new byte[CHECKSUM];
            raw.readFully(expected);
            if (!MessageDigest.isEqual(actual, expected) || raw.read() != -1)
                throw new IOException("Replay checksum or length mismatch");
            return new ProjectReplayTape(frames, geometry, Collections.unmodifiableMap(shaders), actual);
        }
    }

    // Reject claimed lengths before allocating from them and exclude the checksum
    // trailer from the hash. The file's outer limit bounds all preloaded frames and pages.
    private static final class Input {
        private final DataInputStream stream;
        private long remaining;
        Input(DataInputStream raw, MessageDigest sha, long remaining) {
            stream = new DataInputStream(new DigestInputStream(raw, sha));
            this.remaining = remaining;
        }
        void take(int n) throws IOException {
            if (n < 0 || n > remaining) throw new IOException("Truncated replay payload");
            remaining -= n;
        }
        int integer() throws IOException { take(4); return stream.readInt(); }
        int slot() throws IOException { take(1); return stream.readUnsignedByte(); }
        // Inspect magic before allocating. Only textured World3D commands can use the larger budget.
        byte[] command(int n) throws IOException {
            take(n);
            if (n < 24 || n > WorldProjectPacket.TEXTURED_LIMIT) throw new IOException("Invalid replay command size");
            int magic = Integer.reverseBytes(stream.readInt());
            if (n > WorldProjectPacket.byteLimit(magic)) throw new IOException("Invalid replay command size");
            byte[] bytes = new byte[n];
            ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).putInt(magic);
            stream.readFully(bytes, 4, n - 4);
            return bytes;
        }
        byte[] bytes(int n) throws IOException {
            take(n);
            byte[] bytes = new byte[n];
            stream.readFully(bytes);
            return bytes;
        }
    }

    private static boolean dimension(int v) { return v >= 1 && v <= 16384; }
    private static int pageLength(int w, int h) throws IOException {
        long bytes = (long)w * h * 4;
        if (!dimension(w) || !dimension(h) || bytes > MAX_BYTES) throw new IOException("Invalid replay page size");
        return (int)bytes;
    }
    private static WorldProjectPacket.GeometryState validatePacket(byte[] bytes, int id, int width, int height,
            Map<Integer, PlayerGraphics.Page> pages, WorldProjectPacket.GeometryState previous) throws IOException {
        if (bytes == null || bytes.length < 24 || bytes.length > WorldProjectPacket.TEXTURED_LIMIT)
            throw new IOException("Invalid project packet length");
        ByteBuffer data = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        if (bytes.length > WorldProjectPacket.byteLimit(data.getInt(0))) throw new IOException("Invalid project packet length");
        WorldProjectPacket.GeometryState world = null;
        if (WorldProjectPacket.isWorld(data.getInt(0))) {
            world = WorldProjectPacket.validate(bytes, pages, previous);
            data.position(world.hudOffset);
            data = data.slice().order(ByteOrder.LITTLE_ENDIAN);
        }
        validateHud(data, id, width, height, pages);
        return world;
    }

    private static void validateHud(ByteBuffer data, int id, int width, int height,
                                    Map<Integer, PlayerGraphics.Page> pages) throws IOException {
        int format = data.getInt(0), quads = data.getInt(20);
        if ((format != EGR2 && format != EGR3 && format != EGR4 && format != EGR5 && format != EGR6 && format != EGR7 && format != EGR8 && format != EGR9) || data.getInt(4) != id || data.getInt(8) != width
            || data.getInt(12) != height || quads < 0 || quads > PlayerGraphics.MAX_QUADS + (format == EGR6 || format == EGR7 || format==EGR8 || format==EGR9 ? 16 : 0))
            throw new IOException("Invalid or discontinuous project frame");
        if (format == EGR9) {
            ShaderTable shaders = ShaderTable.read(data);
            validateIndexedPacket(shaders.records, quads, width, height, pages, true, true, true, true, shaders);
            shaders.finish();
            return;
        }
        if (format == EGR4 || format == EGR5 || format == EGR6 || format == EGR7 || format==EGR8) {
            validateIndexedPacket(data, quads, width, height, pages, format != EGR4, format == EGR6 || format == EGR7 || format==EGR8, format == EGR7 || format==EGR8,format==EGR8,null);
            return;
        }
        int recordsEnd = 24 + quads * PlayerGraphics.QUAD_BYTES;
        int tail = data.limit() - recordsEnd;
        if (format == EGR2 ? tail != 0 :
                tail <= 0 || tail % PlayerGraphics.ATLAS_BYTES != 0 || tail / PlayerGraphics.ATLAS_BYTES > quads)
            throw new IOException("Invalid project atlas table length");
        for (int i = 24; i < recordsEnd; i += PlayerGraphics.QUAD_BYTES) {
            int slot = data.get(i) & 255;
            if (slot != 0 && !pages.containsKey(slot)) throw new IOException("Missing project page " + slot);
        }
        // Saved frames may mix packet versions. The sparse suffix always indexes draw records.
        int previous = -1;
        for (int i = recordsEnd; i < data.limit(); i += PlayerGraphics.ATLAS_BYTES) {
            int ordinal = data.getInt(i);
            if (ordinal <= previous || ordinal >= quads) throw new IOException("Invalid project atlas descriptor");
            int record = 24 + ordinal * PlayerGraphics.QUAD_BYTES;
            validateMapping(data, i + 4, pages.get(data.get(record) & 255), record + 32);
            previous = ordinal;
        }
    }


    /** Immutable frame-local EGR7 table. IDs are one-based, every set must be
     * unique and used; a replay never depends on an external clip object. */
    private static final class ClipTable {
        final int end;
        final boolean[] used;
        ClipTable(int end,int count){this.end=end;used=new boolean[count];}
        int readId(ByteBuffer data,int at) throws IOException {
            requireRemaining(data,at,4);int id=data.getInt(at);
            if(id<1||id>used.length)throw new IOException("Invalid affine clip set ID");
            used[id-1]=true;return at+4;
        }
        void finish() throws IOException {
            for(boolean value:used)if(!value)throw new IOException("Unused affine clip set");
        }
    }
    /** The numbers of the custom shaders that a frame has. */
    private static int[] shaderNumbers(byte[] bytes) throws IOException {
        ByteBuffer data = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        if (!WorldProjectPacket.hasShaders(data)) return new int[0];
        data.position(WorldProjectPacket.stageOffset(data));
        return ShaderTable.read(data.slice().order(ByteOrder.LITTLE_ENDIAN)).numbers;
    }

    /** The end of an EGR9 frame: its programs, the rows of their parameters, and which of the programs were named. */
    private static final class ShaderTable {
        static final int USE_BYTES = 12, WINDOW = 1024, VERTEX = 8, FILTER = 16;
        ByteBuffer records;
        int vectors;
        int[] numbers, strides, flags, textures;
        boolean[] used;

        static ShaderTable read(ByteBuffer data) throws IOException {
            int footer = data.limit() - 16;
            if (footer < 32) throw new IOException("Truncated custom shader table");
            ShaderTable table = new ShaderTable();
            table.vectors = data.getShort(footer + 4) & 0xffff;
            int count = data.getShort(footer + 6) & 0xffff, length = data.getInt(footer + 8), start = data.limit() - length;
            if (!Float.isFinite(data.getFloat(footer)) || table.vectors > 4 * WINDOW || count < 1 || count > 64 || data.getInt(footer + 12) != 0
                || length != 16 + 16 * table.vectors + 8 * count || start < 32) throw new IOException("Invalid custom shader table");
            for (int at = start; at < start + 16 * table.vectors; at += 4)
                if (!Float.isFinite(data.getFloat(at))) throw new IOException("Invalid custom shader parameter");
            table.numbers = new int[count];
            table.strides = new int[count];
            table.flags = new int[count];
            table.textures = new int[count];
            table.used = new boolean[count];
            for (int i = 0, at = start + 16 * table.vectors; i < count; i++, at += 8) {
                int number = table.numbers[i] = data.getShort(at) & 0xffff, stride = table.strides[i] = data.get(at + 2) & 255;
                int flags = table.flags[i] = data.get(at + 3) & 255, columns = data.get(at + 5), rows = data.get(at + 6);
                table.textures[i] = data.get(at + 4) & 255;
                boolean local = (flags & 1) != 0, moves = (flags & VERTEX) != 0;
                int least = moves ? 1 : 0, most = moves ? 64 : 0;
                if (number == 0 || stride > 18 || flags > 31 || table.textures[i] > 4 || data.get(at + 7) != 0 || columns < least || columns > most
                    || rows < least || rows > most || (local ? stride < 2 : stride > 16 || moves) || (moves && (flags & FILTER) != 0))
                    throw new IOException("Invalid custom shader program");
                for (int before = 0; before < i; before++) if (table.numbers[before] == number) throw new IOException("Duplicate custom shader program");
            }
            ByteBuffer records = data.duplicate().order(ByteOrder.LITTLE_ENDIAN);
            records.limit(start);
            table.records = records;
            return table;
        }

        /** Checks what a draw, or a filter, says of its program. */
        int use(ByteBuffer data, int at, Map<Integer, PlayerGraphics.Page> pages, boolean filter) throws IOException {
            requireRemaining(data, at, USE_BYTES);
            int number = data.getShort(at) & 0xffff, row = data.getShort(at + 2) & 0xffff, options = data.getInt(at + 8), program = 0;
            while (program < numbers.length && numbers[program] != number) program++;
            if (program == numbers.length || (flags[program] & FILTER) != 0 != filter || (options & ~(filter ? 6 : 7)) != 0
                || (strides[program] == 0 ? row != 0 : row + strides[program] > vectors || row % WINDOW + strides[program] > WINDOW))
                throw new IOException("Invalid custom shader draw");
            for (int i = 0; i < 4; i++) {
                int slot = data.get(at + 4 + i) & 255;
                if (i < textures[program] != (slot != 0)) throw new IOException("Invalid custom shader pictures");
                if (slot != 0 && !pages.containsKey(slot)) throw new IOException("Missing project page " + slot);
            }
            used[program] = true;
            return at + USE_BYTES;
        }

        int filters(ByteBuffer data, int at, Map<Integer, PlayerGraphics.Page> pages) throws IOException {
            requireRemaining(data, at, 4);
            int count = data.getInt(at);
            if (count < 1 || count > 4) throw new IOException("Invalid custom filters");
            at += 4;
            for (int i = 0; i < count; i++) {
                at = use(data, at, pages, true);
                requireRemaining(data, at, 16);
                for (int axis = 0; axis < 16; axis += 4)
                    if (!(Math.abs(data.getFloat(at + axis)) <= 16777216f) || (axis >= 8 && data.getFloat(at + axis) <= 0)) throw new IOException("Invalid custom filter bounds");
                at += 16;
            }
            return at;
        }
        void finish() throws IOException {
            for (boolean one : used) if (!one) throw new IOException("Unused custom shader program");
        }
    }

    private static ClipTable readClipTable(ByteBuffer data,boolean allowEmpty) throws IOException {
        requireRemaining(data,24,8);
        int count=data.getInt(24),length=data.getInt(28);
        if(count<(allowEmpty?0:1)||count>128||length<8+44*count||length>8+324*count||(length&3)!=0)
            throw new IOException("Invalid affine clip table size");
        requireRemaining(data,24,length);
        int pos=32,end=24+length;
        float[][] prior=new float[count][];
        for(int set=0;set<count;set++){
            if(end-pos<4)throw new IOException("Truncated affine clip set");
            int n=data.getInt(pos);pos+=4;
            if(n<1||n>8||end-pos<40*n)throw new IOException("Invalid affine clip rectangle count");
            float[] rows=new float[n*10];
            for(int row=0;row<n;row++){
                int at=row*10;
                for(int field=0;field<10;field++){
                    float value=data.getFloat(pos+4*field);
                    if(!(Math.abs(value)<=16_777_216f))throw new IOException("Invalid affine clip value");
                    rows[at+field]=value==0?0:value; // Canonical signed zero identity.
                }
                double a=rows[at],b=rows[at+1],c=rows[at+2],d=rows[at+3];
                if(a*d-b*c==0||(b==0&&c==0)||(a==0&&d==0)||rows[at+8]<=0||rows[at+9]<=0||
                    Math.abs((double)rows[at+6]+rows[at+8])>16_777_216||Math.abs((double)rows[at+7]+rows[at+9])>16_777_216)
                    throw new IOException("Invalid affine clip inverse or rectangle");
                pos+=40;
            }
            for(int i=0;i<set;i++)if(Arrays.equals(prior[i],rows))throw new IOException("Duplicate affine clip set");
            prior[set]=rows;
        }
        if(pos!=end)throw new IOException("Invalid affine clip table tail");
        return new ClipTable(end,count);
    }

    // EGR4 records are interleaved in painter order. Bounds-check every variable
    // section before indexing it so malformed tapes cannot publish a partial session.
    private static void validateIndexedPacket(ByteBuffer data, int draws, int width, int height,
                                             Map<Integer, PlayerGraphics.Page> pages, boolean extended, boolean layered, boolean affine,boolean tintFrame,ShaderTable shaders) throws IOException {
        ClipTable clips=affine ? readClipTable(data,tintFrame) : null;
        int pos = affine ? clips.end : 24;
        int depth = 0, groups = 0, paint = 0;
        boolean sawMesh = false, sawPolicy = false,sawTint=false;
        for (int draw = 0; draw < draws; draw++) {
            requireRemaining(data, pos, 4);
            int tag = data.getInt(pos), kind = tag & 3;
            if (layered && tag == 128) {
                if (++depth > 4 || ++groups > 8) throw new IOException("Too many isolated groups");
                pos = validateEffect(data, pos + 4, width, height, pages,clips,shaders);
                continue;
            }
            if (layered && tag == 129) {
                if (--depth < 0) throw new IOException("Unmatched isolated group exit");
                pos += 4;
                continue;
            }
            if (++paint > PlayerGraphics.MAX_QUADS) throw new IOException("Too many project draws");
            boolean light = (tag & 32) != 0, white = (tag & 64) != 0;
            boolean clipped=(tag&256)!=0,dark=(tag&1024)!=0,tint=(tag&2048)!=0,screen=(tag&512)!=0,erase=(tag&4096)!=0;
            int blend=tag&(4|8|512|4096);
            sawTint |= dark||tint||screen||erase;
            // What erases does so in the group that holds it. The stage has nothing under it to show.
            if ((!extended && tag != kind) || (tag & ~((tintFrame?8063:affine?383:127)|(shaders!=null?8192:0))) != 0 || Integer.bitCount(blend)>1 || ((light||dark) && kind < 2) || (white && kind != 2) || (erase && depth == 0))
                throw new IOException("Unknown project draw policy");
            sawPolicy |= tag != kind;
            pos += 4;
            if (kind == 0 || kind == 1) {
                requireRemaining(data, pos, PlayerGraphics.QUAD_BYTES + (kind == 1 ? 20 : 0));
                int slot = data.get(pos) & 255;
                PlayerGraphics.Page page = pages.get(slot);
                if (slot != 0 && page == null) throw new IOException("Missing project page " + slot);
                if (layered) validateEffectFrameQuad(data, pos, width, height, slot);
                if (kind == 1) validateMapping(data, pos + PlayerGraphics.QUAD_BYTES, page, pos + 32);
                pos += PlayerGraphics.QUAD_BYTES + (kind == 1 ? 20 : 0);
                if(clipped)pos=clips.readId(data,pos);
                if(tint)pos=validateMaterialTint(data,pos);
                if ((tag & 8192) != 0) pos = shaders.use(data, pos, pages, false);
                continue;
            }
            if (kind != 2 && kind != 3) throw new IOException("Unknown indexed project draw");
            sawMesh = true;
            requireRemaining(data, pos, 48 + (kind == 3 ? 20 : 0));
            int slot = data.getInt(pos);
            PlayerGraphics.Page page = pages.get(slot);
            if (slot < 0 || slot > 255 || (slot == 0) != white || (!white && page == null)) throw new IOException("Missing mesh texture page");
            float left = data.getFloat(pos + 8), top = data.getFloat(pos + 12);
            float right = data.getFloat(pos + 16), bottom = data.getFloat(pos + 20);
            float u0 = data.getFloat(pos + 24), v0 = data.getFloat(pos + 28);
            float u1 = data.getFloat(pos + 32), v1 = data.getFloat(pos + 36);
            if ((white && (u0 != 0 || v0 != 0 || u1 != 1 || v1 != 1)) || !unit(data.getFloat(pos + 4)) || !(0 <= left && left <= right && right <= width)
                || !(0 <= top && top <= bottom && bottom <= height)
                || !(0 <= u0 && u0 < u1 && u1 <= 1 && 0 <= v0 && v0 < v1 && v1 <= 1))
                throw new IOException("Invalid mesh opacity, clip or texture region");
            int vertices = data.getInt(pos + 40), indices = data.getInt(pos + 44);
            if (vertices < 3 || indices < 3 || indices % 3 != 0) throw new IOException("Invalid triangle counts");
            if (kind == 3) validateMapping(data, pos + 48, page, pos + 24);
            pos += 48 + (kind == 3 ? 20 : 0);
            int stride = 16+(light?16:0)+(dark?12:0);
            boolean usedDark=false;
            requireRemaining(data, pos, (long)stride * vertices + 4L * indices);
            for (int i = 0; i < vertices; i++, pos += stride) {
                if (light) for (int c = 16; c < 32; c += 4)
                    if (!unit(data.getFloat(pos + c))) throw new IOException("Invalid mesh vertex light");
                if(dark)for(int c=16+(light?16:0);c<stride;c+=4){
                    float value=data.getFloat(pos+c);if(!unit(value))throw new IOException("Invalid mesh vertex dark");usedDark|=value!=0;
                }
                if (!(Math.abs(data.getFloat(pos)) <= 16777216f && Math.abs(data.getFloat(pos + 4)) <= 16777216f)
                    || !unit(data.getFloat(pos + 8)) || !unit(data.getFloat(pos + 12)))
                    throw new IOException("Invalid mesh vertex");
            }
            if(dark&&!usedDark)throw new IOException("Redundant mesh dark lane");
            for (int i = 0; i < indices; i++, pos += 4) {
                int index = data.getInt(pos);
                if (index < 0 || index >= vertices) throw new IOException("Mesh index outside its vertex table");
            }
            if(clipped)pos=clips.readId(data,pos);
            if(tint)pos=validateMaterialTint(data,pos);
            if ((tag & 8192) != 0) pos = shaders.use(data, pos, pages, false);
        }
        if (!(layered ? (affine||groups>0)&&depth==0 : extended?sawPolicy:sawMesh) || pos!=data.limit()) throw new IOException("Invalid indexed project packet length or contents");
        if(tintFrame&&shaders==null&&!sawTint)throw new IOException("Empty Spine tint frame");
        if(affine)clips.finish();
    }

    private static int validateMaterialTint(ByteBuffer data,int pos)throws IOException{
        requireRemaining(data,pos,28);boolean used=false;for(int i=0;i<7;i++){float value=data.getFloat(pos+4*i);if(!unit(value))throw new IOException("Invalid material tint");used|=value!=(i<4?1f:0f);}
        if(!used)throw new IOException("Redundant material tint");return pos+28;
    }

    /** Validate EGR6 quad data before the tape can change resident page generations. */
    private static void validateEffectFrameQuad(ByteBuffer data, int pos, int width, int height, int slot) throws IOException {
        if (slot != 0 && (data.get(pos + 1) != -1 || data.get(pos + 2) != -1 || data.get(pos + 3) != -1))
            throw new IOException("Invalid textured quad tint");
        if (!unit(data.getFloat(pos + 4))) throw new IOException("Invalid quad opacity");
        for (int axis = 8; axis < 32; axis += 4)
            if (!(Math.abs(data.getFloat(pos + axis)) <= 16777216f)) throw new IOException("Invalid quad coordinate");
        float u0 = data.getFloat(pos + 32), v0 = data.getFloat(pos + 36);
        float u1 = data.getFloat(pos + 40), v1 = data.getFloat(pos + 44);
        float left = data.getFloat(pos + 48), top = data.getFloat(pos + 52);
        float right = data.getFloat(pos + 56), bottom = data.getFloat(pos + 60);
        if (!(0 <= u0 && u0 < u1 && u1 <= 1 && 0 <= v0 && v0 < v1 && v1 <= 1)
            || !(0 <= left && left <= right && right <= width && 0 <= top && top <= bottom && bottom <= height))
            throw new IOException("Invalid quad UV region or clip");
    }

    /** Admit the complete effect before accepting a replay frame or replacing its page generations. */
    private static int validateEffect(ByteBuffer data, int pos, int width, int height, Map<Integer, PlayerGraphics.Page> pages,ClipTable clips,ShaderTable shaders) throws IOException {
        requireRemaining(data, pos, 20);
        int flags = data.getInt(pos);
        float left = data.getFloat(pos + 4), top = data.getFloat(pos + 8);
        float right = data.getFloat(pos + 12), bottom = data.getFloat(pos + 16);
        if ((flags&(shaders!=null?47:15))==0 || (flags&~((clips!=null?31:15)|(shaders!=null?32:0)))!=0 || !(0 <= left && left <= right && right <= width)
                || !(0 <= top && top <= bottom && bottom <= height))
            throw new IOException("Invalid isolated group clip or options");
        pos += 20;
        if ((flags & 1) != 0) {
            requireRemaining(data, pos, 80);
            for (int i = 0; i < 20; i++, pos += 4)
                if (!(Math.abs(data.getFloat(pos)) <= 65536)) throw new IOException("Invalid color matrix");
        }
        if ((flags & 2) != 0) {
            requireRemaining(data, pos, 4);
            float radius = data.getFloat(pos);
            if (!(0 <= radius && radius <= 8 && radius == (int)radius)) throw new IOException("Invalid group blur");
            pos += 4;
        }
        if ((flags & 4) != 0) {
            requireRemaining(data, pos, 28);
            float spread = data.getFloat(pos), strength = data.getFloat(pos + 4);
            int color = data.getInt(pos + 8), options = data.getInt(pos + 24);
            if (!(0 <= spread && spread <= 16 && 0 <= strength && strength <= 255 && color >= 0 && color <= 0xffffff
                    && unit(data.getFloat(pos + 12)) && Math.abs(data.getFloat(pos + 16)) <= 256
                    && Math.abs(data.getFloat(pos + 20)) <= 256 && options >= 0 && options <= 7))
                throw new IOException("Invalid group glow");
            pos += 28;
        }
        if ((flags & 8) != 0) {
            requireRemaining(data, pos, 44);
            int page = data.getInt(pos);
            if (page < 1 || page > 255 || !pages.containsKey(page)) throw new IOException("Missing alpha mask page");
            for (int i=4;i<44;i+=4) if (!Float.isFinite(data.getFloat(pos+i))) throw new IOException("Invalid alpha mask transform or rect");
            double a=data.getFloat(pos+4), b=data.getFloat(pos+8), c=data.getFloat(pos+12), d=data.getFloat(pos+16);
            if (a*d-b*c == 0 || data.getFloat(pos+36)<=0 || data.getFloat(pos+40)<=0)
                throw new IOException("Invalid alpha mask transform or rect");
            pos += 44;
        }
        if((flags&16)!=0)pos=clips.readId(data,pos);
        if ((flags & 32) != 0) pos = shaders.filters(data, pos, pages);
        return pos;
    }

    private static boolean unit(float value) { return 0 <= value && value <= 1; }
    private static void requireRemaining(ByteBuffer data, int pos, long count) throws IOException {
        if (count > data.limit() - pos) throw new IOException("Truncated indexed project draw");
    }

    private static void validateMapping(ByteBuffer data, int pos, PlayerGraphics.Page page, int uv) throws IOException {
        if (page == null) throw new IOException("Atlas descriptor requires a texture");
        int w = data.getInt(pos), h = data.getInt(pos + 4), x = data.getInt(pos + 8);
        int y = data.getInt(pos + 12), turn = data.getInt(pos + 16);
        if (w < 1 || h < 1 || w > (1 << 20) || h > (1 << 20) || x < 0 || x >= w
            || y < 0 || y >= h || turn < 0 || turn > 3) throw new IOException("Invalid project atlas descriptor");
        int packedWidth = texelEdge(data.getFloat(uv + 8), page.width) - texelEdge(data.getFloat(uv), page.width);
        int packedHeight = texelEdge(data.getFloat(uv + 12), page.height) - texelEdge(data.getFloat(uv + 4), page.height);
        boolean odd = (turn & 1) != 0;
        if (packedWidth <= 0 || packedHeight <= 0 || (odd ? packedHeight : packedWidth) > w - x
            || (odd ? packedWidth : packedHeight) > h - y)
            throw new IOException("Atlas content exceeds its logical region");
    }

    private static int texelEdge(float uv, int extent) throws IOException {
        int texel = Math.round(uv * extent);
        if (!(uv >= 0 && uv <= 1) || (float)texel / extent != uv)
            throw new IOException("Atlas bounds must identify page texel edges");
        return texel;
    }
    private static MessageDigest sha256Digest() {
        try { return MessageDigest.getInstance("SHA-256"); }
        catch (NoSuchAlgorithmException impossible) { throw new AssertionError(impossible); }
    }
    private static String hex(byte[] bytes) {
        char[] digits = "0123456789abcdef".toCharArray(), out = new char[bytes.length * 2];
        for (int i = 0; i < bytes.length; i++) {
            out[2 * i] = digits[(bytes[i] & 255) >>> 4];
            out[2 * i + 1] = digits[bytes[i] & 15];
        }
        return new String(out);
    }
}
