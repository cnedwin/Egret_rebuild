// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * A detached frame, never a view into the VM. Only a completed, unretained draw
 * or a skipped (never submitted) capture can return its storage. Abandoned
 * captures are collected normally, even if a stale GL or UI callback survives.
 */
final class PlayerFramePacket {
    // One idle allocation per isolate. An in-flight draw and an optional
    // retained presentation own distinct storage outside the pool.
    static final class Pool {
        private ByteBuffer idle;

        private synchronized ByteBuffer take(int length) {
            ByteBuffer buffer = idle;
            idle = null;
            if (buffer == null || buffer.capacity() < length)
                return ByteBuffer.allocateDirect(length);
            buffer.clear();
            return buffer;
        }

        private synchronized void giveBack(ByteBuffer buffer) {
            if (idle == null || buffer.capacity() > idle.capacity()) idle = buffer;
        }

        PlayerFramePacket copy(ByteBuffer source, int offset, int length) throws IOException {
            if (source == null || length < 24 || length > WorldProjectPacket.TEXTURED_LIMIT
                || offset < 0 || offset > source.limit() - length)
                throw new IOException("Invalid frame buffer range");
            ByteBuffer view = source.duplicate().order(ByteOrder.LITTLE_ENDIAN);
            int magic = view.getInt(offset);
            if (length > WorldProjectPacket.byteLimit(magic))
                throw new IOException("Invalid frame buffer range");
            view.position(offset);
            view.limit(offset + length);
            // Geometry batches have separate retention and replay accounting.
            if (source.isDirect() && !WorldProjectPacket.isBatch(magic)) {
                ByteBuffer storage;
                try { storage = take(length); }
                catch (OutOfMemoryError refused) { storage = null; }
                if (storage != null) {
                    storage.put(view).flip();
                    return new PlayerFramePacket(this, storage);
                }
            }
            byte[] bytes = new byte[length];
            view.get(bytes);
            return new PlayerFramePacket(bytes);
        }
    }

    final byte[] heap;
    final int length;
    private final Pool pool;
    private ByteBuffer storage;

    PlayerFramePacket(byte[] bytes) {
        heap = bytes;
        length = bytes == null ? 0 : bytes.length;
        pool = null;
    }

    private PlayerFramePacket(Pool pool, ByteBuffer storage) {
        this.pool = pool;
        this.storage = storage;
        length = storage.remaining();
        heap = null;
    }

    // Internal borrow only. Neither the adapter nor JNI retains this view.
    ByteBuffer view() {
        if (pool == null) return ByteBuffer.wrap(heap).order(ByteOrder.LITTLE_ENDIAN);
        if (storage == null) throw new IllegalStateException("Retired frame");
        return storage.slice().asReadOnlyBuffer().order(ByteOrder.LITTLE_ENDIAN);
    }

    byte[] archive() {
        if (pool == null) return heap;
        byte[] copy = new byte[length];
        view().get(copy);
        return copy;
    }

    // UI owner only, after GL acknowledgement or before submission.
    void retire() {
        if (storage == null) return;
        ByteBuffer released = storage;
        storage = null;
        pool.giveBack(released);
    }
}
