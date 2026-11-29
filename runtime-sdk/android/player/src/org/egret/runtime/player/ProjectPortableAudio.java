// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Handler;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.json.JSONException;
import org.json.JSONObject;

/** Owns the portable game's declared audio. Reads run off both the UI and game threads. */
final class ProjectPortableAudio {
    private static final int MAX_VOICES = 24;
    private static final int MAX_ASSET_BYTES = 16 << 20;
    private static final int MAX_VOICE_BYTES = 32 << 20;
    private static final int MAX_CACHE_BYTES = 24 << 20;
    private static final int MAX_CACHE_ENTRIES = 24;
    private static final AudioAttributes ATTRIBUTES = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_GAME).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();

    private final Handler ui;
    private final ThreadPoolExecutor reader = new ThreadPoolExecutor(0, 1, 15, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(MAX_VOICES), task -> new Thread(task, "Egret portable audio"));
    private final Map<Integer, Voice> voices = new HashMap<>();
    private final Map<String, byte[]> cache = new LinkedHashMap<>(8, .75f, true);
    private int next, sourceBytes, cacheBytes, starts, releases, refused;
    private boolean foreground, closed, volumeQueued;
    private double master = 1;

    private static final class Voice {
        final int id;
        final boolean loop;
        final double pan;
        double gain;
        byte[] source;
        int bytes;
        MediaPlayer player;
        boolean prepared, started, stopped;
        Voice(int id, boolean loop, double gain, double pan) {
            this.id = id;
            this.loop = loop;
            this.gain = gain;
            this.pan = pan;
        }
    }

    ProjectPortableAudio(Handler ui) { this.ui = ui; }

    synchronized int play(ProjectAssets project, String path, double first, double count, boolean loop, double gain, double pan) {
        if (!foreground || closed || voices.size() >= MAX_VOICES || next == Integer.MAX_VALUE
                || !whole(first) || !whole(count) || !volume(gain) || !(pan >= -1 && pan <= 1)) return 0;
        try {
            if (!project.declares(path)) return 0;
        } catch (IllegalArgumentException invalid) { return 0; }
        Voice voice = new Voice(++next, loop, gain, pan);
        voices.put(voice.id, voice);
        try {
            reader.execute(() -> prepare(voice, project, path, (int)first, (int)count));
            return voice.id;
        } catch (RejectedExecutionException unavailable) {
            voices.remove(voice.id);
            return 0;
        }
    }

    private void prepare(Voice voice, ProjectAssets project, String path, int first, int count) {
        try {
            byte[] bytes;
            synchronized (this) {
                if (!current(voice)) return;
                bytes = cache.get(path);
            }
            if (bytes == null) {
                bytes = project.readDeclared(path, MAX_ASSET_BYTES);
                synchronized (this) {
                    if (!current(voice)) return;
                    remember(path, bytes);
                }
            }
            byte[] sound = ProjectAudioClip.frames(bytes, first, count);
            synchronized (this) {
                if (!current(voice)) return;
                if (sound.length > MAX_VOICE_BYTES - sourceBytes) { refuse(voice); return; }
                voice.source = sound;
                voice.bytes = sound.length;
                sourceBytes += voice.bytes;
                if (!ui.post(() -> open(voice))) refuse(voice);
            }
        } catch (IOException | RuntimeException invalid) {
            synchronized (this) { if (current(voice)) refuse(voice); }
        }
    }

    private void remember(String path, byte[] bytes) {
        while (cache.size() >= MAX_CACHE_ENTRIES || bytes.length > MAX_CACHE_BYTES - cacheBytes) {
            java.util.Iterator<byte[]> oldest = cache.values().iterator();
            cacheBytes -= oldest.next().length;
            oldest.remove();
        }
        cache.put(path, bytes);
        cacheBytes += bytes.length;
    }

    private synchronized void open(Voice voice) {
        if (!current(voice)) return;
        try {
            MediaPlayer player = new MediaPlayer();
            voice.player = player;
            player.setAudioAttributes(ATTRIBUTES);
            player.setDataSource(PlayerAudio.memorySource(voice.source));
            voice.source = null;
            player.setOnPreparedListener(ready -> prepared(voice));
            player.setOnCompletionListener(done -> complete(voice, false));
            player.setOnErrorListener((failed, what, extra) -> { complete(voice, true); return true; });
            player.prepareAsync();
        } catch (RuntimeException invalid) { refuse(voice); }
    }

    private synchronized void prepared(Voice voice) {
        if (!current(voice)) return;
        try {
            voice.player.setLooping(voice.loop);
            voice.prepared = true;
            updateVolume(voice);
            if (foreground) start(voice);
        } catch (RuntimeException unavailable) { refuse(voice); }
    }

    private void start(Voice voice) {
        voice.player.start();
        if (!voice.started) { voice.started = true; starts++; }
    }

    private synchronized void complete(Voice voice, boolean failed) {
        if (current(voice)) {
            if (failed) refuse(voice);
            else release(voice);
        }
    }

    synchronized boolean gain(double id, double value) {
        Voice voice = voice(id);
        if (voice == null || !volume(value)) return false;
        if (voice.gain != value) { voice.gain = value; queueVolume(); }
        return true;
    }

    synchronized boolean master(double value) {
        if (closed || !volume(value)) return false;
        if (master != value) { master = value; queueVolume(); }
        return true;
    }

    private void queueVolume() {
        if (!volumeQueued) volumeQueued = ui.post(this::syncVolume);
    }

    private synchronized void syncVolume() {
        volumeQueued = false;
        for (Voice voice : new ArrayList<>(voices.values())) {
            if (!voice.prepared || !current(voice)) continue;
            try { updateVolume(voice); }
            catch (RuntimeException unavailable) { refuse(voice); }
        }
    }

    private void updateVolume(Voice voice) {
        double gain = master * voice.gain;
        voice.player.setVolume((float)(gain * (1 - Math.max(0, voice.pan))), (float)(gain * (1 + Math.min(0, voice.pan))));
    }

    synchronized boolean alive(double id) { return voice(id) != null; }

    synchronized boolean stop(double id) {
        Voice voice = voice(id);
        if (voice == null) return false;
        voice.stopped = true;
        if (voice.player == null) release(voice);
        else ui.post(() -> releaseOnUi(voice));
        return true;
    }

    private synchronized void releaseOnUi(Voice voice) { release(voice); }

    synchronized void setForeground(boolean active) {
        if (closed || foreground == active) return;
        foreground = active;
        for (Voice voice : new ArrayList<>(voices.values())) {
            if (!voice.prepared || !current(voice)) continue;
            try {
                if (active) start(voice);
                else if (voice.player.isPlaying()) voice.player.pause();
            } catch (RuntimeException unavailable) { refuse(voice); }
        }
    }

    synchronized void close() {
        if (closed) return;
        closed = true;
        foreground = false;
        reader.shutdownNow();
        for (Voice voice : new ArrayList<>(voices.values())) release(voice);
        cache.clear();
        cacheBytes = 0;
    }

    /** Under the session lock; decoder objects are touched only from the UI thread. */
    private void release(Voice voice) {
        if (!voices.remove(voice.id, voice)) return;
        voice.source = null;
        sourceBytes -= voice.bytes;
        if (voice.player == null) return;
        MediaPlayer player = voice.player;
        voice.player = null;
        player.setOnPreparedListener(null);
        player.setOnCompletionListener(null);
        player.setOnErrorListener(null);
        player.release();
        releases++;
    }

    private void refuse(Voice voice) { refused++; release(voice); }
    private boolean current(Voice voice) { return !closed && !voice.stopped && voices.get(voice.id) == voice; }
    private Voice voice(double id) {
        Voice voice = whole(id) ? voices.get((int)id) : null;
        return voice != null && current(voice) ? voice : null;
    }
    private static boolean whole(double value) { return value >= 0 && value <= Integer.MAX_VALUE && value == Math.floor(value); }
    private static boolean volume(double value) { return value >= 0 && value <= 1; }

    synchronized JSONObject snapshot() throws JSONException {
        return new JSONObject().put("activeVoices", voices.size()).put("starts", starts).put("releases", releases)
            .put("refused", refused).put("sourceBytes", sourceBytes).put("cachedBytes", cacheBytes);
    }
}
