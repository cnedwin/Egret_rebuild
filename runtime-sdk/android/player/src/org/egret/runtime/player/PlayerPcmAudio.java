// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import org.json.JSONException;
import org.json.JSONObject;

/** One shared native PCM mixer per project, with asynchronous prepare and explicit voice admission. */
final class PlayerPcmAudio {
    static final int NEEDS_BYTES = -1;
    private static final int MISSING = 0;
    private static final int READY = 1;
    private static final int TERMINAL = 3;

    private final ReentrantReadWriteLock lifetime = new ReentrantReadWriteLock();
    private final Object transport = new Object();
    private long mixer;
    private long output;
    private volatile long currentToken;
    private volatile boolean foreground;
    private double masterGain = 1;
    private float[] dynamics;
    private boolean closed, nativeUnavailable;

    /** The class and silent projects need no native audio linkage or allocation. */
    private boolean ensureMixer(boolean inBackground) {
        lifetime.writeLock().lock();
        try {
            if (closed || nativeUnavailable || !(foreground || inBackground)) return false;
            if (mixer != 0) return true;
            long handle = 0;
            try {
                // Load inside the optional PCM path, not the player's construction
                // or diagnostics, so an unavailable JNI ABI leaves MediaPlayer usable.
                System.loadLibrary("egret_player");
                handle = create();
                if (handle == 0) return false;
                active(handle, foreground);
                master(handle, (float)masterGain);
                if(dynamics!=null&&!configureLimiterNative(handle,true,dynamics[0],dynamics[1],dynamics[2],dynamics[3],dynamics[4])){destroy(handle);return false;}
                mixer = handle;
                return true;
            } catch (LinkageError | RuntimeException unavailable) {
                nativeUnavailable = true;
                if (handle != 0) {
                    try { destroy(handle); }
                    catch (LinkageError | RuntimeException ignored) {}
                }
                return false;
            }
        } finally { lifetime.writeLock().unlock(); }
    }

    /** To make one waits for the asset worker, which may be opening an output. To use it does not. */
    private boolean hasMixer() {
        lifetime.readLock().lock();
        try { return mixer != 0; }
        finally { lifetime.readLock().unlock(); }
    }

    static boolean wave(byte[] bytes) {
        return bytes != null && bytes.length >= 12
            && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
            && bytes[8] == 'W' && bytes[9] == 'A' && bytes[10] == 'V' && bytes[11] == 'E';
    }

    /**
     * The asset worker may decode while the game still controls earlier voices.
     * Close takes the write lock; no native call can use the freed mixer.
     * A newly decoded clip cannot advance until commit() admits the owner.
     */
    int prepare(String path, byte[] bytes, int first, int count, boolean loop, double gain, double pan) {
        byte[] key = path.getBytes(StandardCharsets.UTF_8);
        if (key.length == 0 || key.length > 128 || (bytes != null && !wave(bytes))) return 0;
        if (bytes != null && !ensureMixer(false)) return 0;
        lifetime.readLock().lock();
        try {
            if (closed || nativeUnavailable || !foreground) return 0;
            if (mixer == 0) return NEEDS_BYTES;
            synchronized (transport) {
                discardTerminal();
                if (output == 0) {
                    // A lookup alone must not create a platform stream on the
                    // first compressed sound or unsupported asset request.
                    if (bytes == null) return NEEDS_BYTES;
                    output = openOutput(mixer);
                    if (output == 0) return 0;
                    currentToken = outputToken(output);
                }
                if (!foreground) return 0;
                outputActive(output, true);
                if (outputState(output) != READY) return 0;
            }
            int id = reserve(mixer, first, count, loop, (float)gain, (float)pan);
            if (id == 0) return 0;
            int result = cached(mixer, id, key);
            if (result == 1) return id;
            if (result == 0 && bytes != null && load(mixer, id, key, bytes)) return id;
            stop(mixer, id);
            return result == 0 && bytes == null ? NEEDS_BYTES : 0;
        } finally { lifetime.readLock().unlock(); }
    }

    boolean commit(int id, double value) {
        lifetime.readLock().lock();
        try {
            return mixer != 0 && outputLive() && gain(mixer, id, (float)value) && start(mixer, id);
        } finally { lifetime.readLock().unlock(); }
    }

    boolean alive(int id) {
        lifetime.readLock().lock();
        try { return mixer != 0 && outputLive() && alive(mixer, id); }
        finally { lifetime.readLock().unlock(); }
    }

    void stop(int id) {
        lifetime.readLock().lock();
        try { if (mixer != 0) stop(mixer, id); }
        finally { lifetime.readLock().unlock(); }
    }

    boolean gain(int id, double value) {
        lifetime.readLock().lock();
        try { return mixer != 0 && gain(mixer, id, (float)value); }
        finally { lifetime.readLock().unlock(); }
    }

    void master(double value) {
        lifetime.readLock().lock();
        try {
            if (closed) return;
            masterGain = value;
            if (mixer != 0) master(mixer, (float)value);
        }
        finally { lifetime.readLock().unlock(); }
    }

    int voiceVersion() {
        try { System.loadLibrary("egret_player"); return voiceVersionNative(); }
        catch (LinkageError unavailable) { return 0; }
    }

    /** A voice of the mixer, heard after begin() once it has a clip. The mixer keeps it when its output is lost. */
    int voice(int first, int count, double start, boolean loop, double gain, double pan, double speed) {
        if (!hasMixer() && !ensureMixer(false)) return 0;
        lifetime.readLock().lock();
        try {
            return closed || !foreground ? 0 : voice(mixer, first, count, start, loop, (float)gain, (float)pan, speed);
        } finally { lifetime.readLock().unlock(); }
    }

    /** Gives a voice a clip that the mixer holds: 1, or 0 when it holds none of this name, or 2 when the voice cannot have it. */
    int attach(int id, String name) {
        lifetime.readLock().lock();
        try { return mixer == 0 ? 2 : cached(mixer, id, name.getBytes(StandardCharsets.UTF_8)); }
        finally { lifetime.readLock().unlock(); }
    }

    boolean load(int id, String path, byte[] bytes) {
        lifetime.readLock().lock();
        try { return mixer != 0 && load(mixer, id, path.getBytes(StandardCharsets.UTF_8), bytes); }
        finally { lifetime.readLock().unlock(); }
    }

    /** Opens the platform's stream unless there is one, on the asset worker: for the first voice, or after a loss. */
    boolean openOutput() {
        lifetime.readLock().lock();
        try {
            if (mixer == 0 || closed || !foreground) return false;
            synchronized (transport) {
                discardTerminal();
                if (output == 0) output = openOutput(mixer);
                if (output == 0) return false;
                currentToken = outputToken(output);
                outputActive(output, foreground);
                return outputState(output) != TERMINAL;
            }
        } finally { lifetime.readLock().unlock(); }
    }

    /** Whether the mixer has this voice, whatever its output does. */
    boolean holds(int id) {
        lifetime.readLock().lock();
        try { return mixer != 0 && alive(mixer, id); }
        finally { lifetime.readLock().unlock(); }
    }

    void begin() {
        lifetime.readLock().lock();
        try { if (mixer != 0) begin(mixer); }
        finally { lifetime.readLock().unlock(); }
    }

    /** Moves the level of a voice, or of the whole mix for voice 0, in a line. */
    boolean fade(int id, double value, double seconds) {
        lifetime.readLock().lock();
        try {
            if (id == 0) masterGain = value;
            return mixer != 0 ? fade(mixer, id, (float)value, (float)seconds) : id == 0;
        } finally { lifetime.readLock().unlock(); }
    }

    boolean speed(int id, double value) {
        lifetime.readLock().lock();
        try { return mixer != 0 && speed(mixer, id, value); }
        finally { lifetime.readLock().unlock(); }
    }

    boolean pan(int id, double value) {
        lifetime.readLock().lock();
        try { return mixer != 0 && pan(mixer, id, (float)value); }
        finally { lifetime.readLock().unlock(); }
    }

    double position(int id) {
        lifetime.readLock().lock();
        try { return mixer != 0 ? position(mixer, id) : -1; }
        finally { lifetime.readLock().unlock(); }
    }

    /** Keeps the samples of a WAV that the game made, under a name that no file has. */
    boolean store(String name, ByteBuffer wav) {
        if (!hasMixer() && !ensureMixer(true)) return false;
        lifetime.readLock().lock();
        try { return mixer != 0 && store(mixer, name.getBytes(StandardCharsets.UTF_8), wav); }
        finally { lifetime.readLock().unlock(); }
    }

    boolean forget(String name) {
        lifetime.readLock().lock();
        try { return mixer != 0 && forget(mixer, name.getBytes(StandardCharsets.UTF_8)); }
        finally { lifetime.readLock().unlock(); }
    }

    int limiterVersion(){try{System.loadLibrary("egret_player");return limiterVersionNative();}catch(LinkageError failure){return 0;}}
    boolean configureLimiter(boolean enabled,double threshold,double knee,double ratio,double attack,double release){
        if((enabled&&!(threshold>=-100&&threshold<=0&&knee>=0&&knee<=40&&ratio>=1&&ratio<=20&&attack>=0&&attack<=1&&release>=0&&release<=1))||limiterVersion()<1)return false;
        lifetime.writeLock().lock();
        try{
            if(closed||nativeUnavailable)return false;
            float[] next={(float)threshold,(float)knee,(float)ratio,(float)attack,(float)release};
            if(mixer!=0&&!configureLimiterNative(mixer,enabled,next[0],next[1],next[2],next[3],next[4]))return false;
            dynamics=enabled?next:null;return true;
        }finally{lifetime.writeLock().unlock();}
    }

    void setForeground(boolean value) {
        lifetime.readLock().lock();
        try {
            if (closed) return;
            foreground = value;
            if (mixer != 0) active(mixer, value);
        } finally { lifetime.readLock().unlock(); }
    }

    /** Platform transitions run on the asset worker, not the UI or VM threads. */
    void syncTransport() {
        lifetime.readLock().lock();
        try {
            if (mixer != 0) synchronized (transport) {
                discardTerminal();
                if (output != 0) outputActive(output, foreground);
            }
        } finally { lifetime.readLock().unlock(); }
    }

    boolean outputLive() {
        // The registry token remains safe after the stream has been closed.
        // Game/UI observers do not wait for output construction or route transitions.
        long token = currentToken;
        int state = token == 0 ? MISSING : tokenState(token);
        return state != MISSING && state != TERMINAL;
    }

    private void discardTerminal() {
        if (output != 0 && outputState(output) == TERMINAL) {
            currentToken = 0;
            closeOutput(output);
            output = 0;
        }
    }

    void close() {
        lifetime.writeLock().lock();
        try {
            closed = true;
            foreground = false;
            if (mixer == 0) return;
            active(mixer, false);
            synchronized (transport) {
                currentToken = 0;
                if (output != 0) closeOutput(output);
                output = 0;
            }
            clear(mixer);
            destroy(mixer);
            mixer = 0;
        } finally { lifetime.writeLock().unlock(); }
    }

    int cachedBytes() {
        lifetime.readLock().lock();
        try { return mixer != 0 ? (int)stats(mixer)[6] : 0; }
        finally { lifetime.readLock().unlock(); }
    }

    JSONObject snapshot() throws JSONException {
        lifetime.readLock().lock();
        try {
            long[] values = mixer != 0 ? stats(mixer) : new long[7];
            return new JSONObject().put("frames", values[0]).put("audibleFrames", values[1])
                .put("leftPeak", values[2]).put("rightPeak", values[3]).put("voices", values[4])
                .put("readyVoices", values[5]).put("cachedBytes", values[6]).put("outputLive", outputLive());
        } finally { lifetime.readLock().unlock(); }
    }

    private static native long create();
    private static native void destroy(long mixer);
    private static native long openOutput(long mixer);
    private static native int outputState(long output);
    private static native long outputToken(long output);
    private static native int tokenState(long token);
    private static native void outputActive(long output, boolean active);
    private static native void closeOutput(long output);
    private static native int reserve(long mixer, int first, int count, boolean loop, float gain, float pan);
    private static native int cached(long mixer, int id, byte[] path);
    private static native boolean load(long mixer, int id, byte[] path, byte[] asset);
    private static native boolean start(long mixer, int id);
    private static native boolean alive(long mixer, int id);
    private static native boolean stop(long mixer, int id);
    private static native boolean gain(long mixer, int id, float value);
    private static native boolean master(long mixer, float value);
    private static native int voiceVersionNative();
    private static native int voice(long mixer, int first, int count, double start, boolean loop, float gain, float pan, double speed);
    private static native boolean begin(long mixer);
    private static native boolean fade(long mixer, int id, float value, float seconds);
    private static native boolean speed(long mixer, int id, double value);
    private static native boolean pan(long mixer, int id, float value);
    private static native double position(long mixer, int id);
    private static native boolean store(long mixer, byte[] name, ByteBuffer wav);
    private static native boolean forget(long mixer, byte[] name);
    private static native int limiterVersionNative();
    private static native boolean configureLimiterNative(long mixer,boolean enabled,float threshold,float knee,float ratio,float attack,float release);
    private static native void active(long mixer, boolean value);
    private static native void clear(long mixer);
    private static native long[] stats(long mixer);
}
