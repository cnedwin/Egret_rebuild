// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.locks.ReentrantReadWriteLock;

/**
 * The custom 2D shaders of one game. Its scripts register programs and ask for them on their thread, and the thread of the
 * GL context builds them. The list outlives a context, which has nothing built after it was lost.
 */
final class PlayerShaders {
    /** What a script is told of a program: what it waits for, what it draws with, and what it cannot have. */
    static final int BUILDING = 0, FAILED = 2;
    private final Runnable build;
    // A question of the scripts never waits for the driver. Only the end of the game waits for a step of building.
    private final ReentrantReadWriteLock lock = new ReentrantReadWriteLock();
    private final Map<Integer, String> descriptions = new HashMap<>();
    private volatile long handle;
    private boolean closed;

    /** `build` asks for a step of building on the thread of the context, where `step` is then called. */
    PlayerShaders(Runnable build) { this.build = build; }

    boolean register(int number, String description) {
        if (number < 1 || number > 65535 || description == null) return false;
        lock.readLock().lock();
        try {
            // Descriptions belong to the scripts, which call one at a time; a recording reads them from another thread.
            synchronized (descriptions) {
                if (handle == 0 && !open()) return false;
                if (!PlayerGpu.registerShader(handle, number, description.getBytes(StandardCharsets.UTF_8))) return false;
                descriptions.put(number, description);
                return true;
            }
        } finally { lock.readLock().unlock(); }
    }

    private boolean open() {
        if (closed || PlayerGpu.projectShaderVersion() < 1) return false;
        handle = PlayerGpu.createShaders();
        return handle != 0;
    }

    int state(int number, int blend) {
        lock.readLock().lock();
        try {
            if (handle == 0) return FAILED;
            int state = PlayerGpu.shaderState(handle, number, blend);
            if (state == BUILDING) build.run();
            return state;
        } finally { lock.readLock().unlock(); }
    }

    /** Why a program cannot be used, as JSON. */
    String log(int number) {
        lock.readLock().lock();
        try {
            byte[] log = handle == 0 ? null : PlayerGpu.shaderLog(handle, number);
            return log == null ? "{}" : new String(log, StandardCharsets.UTF_8);
        } finally { lock.readLock().unlock(); }
    }

    void release(int number) {
        lock.readLock().lock();
        try {
            if (handle != 0) PlayerGpu.releaseShader(handle, number);
            synchronized (descriptions) { descriptions.remove(number); }
        } finally { lock.readLock().unlock(); }
    }

    /** What was registered under a number, for a recording. */
    String description(int number) {
        synchronized (descriptions) { return descriptions.get(number); }
    }

    /** On the thread of the context: one step of building, or the list alone, which a frame then builds what it needs of. */
    void step(long renderer, boolean builds) {
        lock.readLock().lock();
        try {
            if (handle != 0 && renderer != 0) PlayerGpu.buildShaders(renderer, handle, builds);
        } finally { lock.readLock().unlock(); }
    }

    void close() {
        lock.writeLock().lock();
        try {
            closed = true;
            if (handle != 0) PlayerGpu.destroyShaders(handle);
            handle = 0;
        } finally { lock.writeLock().unlock(); }
    }
}
