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
    private final PlayerPcmAudio pcm = new PlayerPcmAudio();
    private final ThreadPoolExecutor reader = new ThreadPoolExecutor(0, 1, 15, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(MAX_VOICES + 1), task -> new Thread(task, "Egret portable audio"));
    private final Map<Integer, Voice> voices = new HashMap<>();
    private final Map<String, byte[]> cache = new LinkedHashMap<>(8, .75f, true);
    private int next, sourceBytes, cacheBytes, starts, releases, refused;
    private boolean foreground, gamePaused, closed, volumeQueued, transportQueued, mediaTransportQueued;
    private long transportRevision;
    private double master = 1;
    private boolean dynamicsRequired;

    private static final class Voice {
        final int id;
        final boolean loop;
        final double pan;
        final ProjectAssets project;
        final String path;
        final int first, count;
        double gain;
        byte[] source;
        int bytes;
        int pcmId;
        MediaPlayer player;
        boolean prepared, started, stopped, preparing, deferred;
        Voice(int id, ProjectAssets project, String path, int first, int count, boolean loop, double gain, double pan) {
            this.id = id;
            this.project = project;
            this.path = path;
            this.first = first;
            this.count = count;
            this.loop = loop;
            this.gain = gain;
            this.pan = pan;
        }
    }

    ProjectPortableAudio(Handler ui) { this.ui = ui; }

    synchronized int play(ProjectAssets project, String path, double first, double count, boolean loop, double gain, double pan) {
        prunePcm();
        if (!transportActive() || closed || voices.size() >= MAX_VOICES || next == Integer.MAX_VALUE
                || !whole(first) || !whole(count) || !volume(gain) || !(pan >= -1 && pan <= 1)) return 0;
        try {
            if (!project.declares(path)) return 0;
        } catch (IllegalArgumentException invalid) { return 0; }
        Voice voice = new Voice(++next, project, path, (int)first, (int)count, loop, gain, pan);
        voices.put(voice.id, voice);
        if (queuePreparation(voice)) return voice.id;
        voices.remove(voice.id);
        return 0;
    }

    /** Keep one bounded pending request per voice across a transport pause. */
    private boolean queuePreparation(Voice voice) {
        try {
            voice.preparing = true;
            voice.deferred = false;
            reader.execute(() -> prepare(voice, voice.project, voice.path, voice.first, voice.count));
            return true;
        } catch (RejectedExecutionException unavailable) {
            voice.preparing = false;
            return false;
        }
    }

    private boolean defer(Voice voice) {
        if (!current(voice)) return true;
        if (transportActive()) return false;
        voice.deferred = true;
        return true;
    }
    private boolean deferInterrupted(Voice voice, long revision) {
        if (defer(voice)) return true;
        if (revision == transportRevision) return false;
        // A pause/resume may finish inside a native prepare call. Retry only
        // a failed attempt whose transport generation actually changed.
        voice.deferred = true;
        return true;
    }

    private void prepare(Voice voice, ProjectAssets project, String path, int first, int count) {
        try {
            byte[] bytes;
            double gain;
            long revision;
            synchronized (this) {
                if (defer(voice)) return;
                bytes = cache.get(path);
                gain = voice.gain;
                revision = transportRevision;
            }
            // The native mixer caches decoded PCM once per declared path. A cache lookup
            // avoids rereading or duplicating a cue bank for each overlapping voice.
            if (admitPcm(voice, pcm.prepare(path, null, first, count, voice.loop, gain, voice.pan))) return;
            synchronized (this) { if (deferInterrupted(voice, revision)) return; }
            if (bytes == null) bytes = project.readDeclared(path, MAX_ASSET_BYTES);
            synchronized (this) { if (defer(voice)) return;revision=transportRevision; }
            if (PlayerPcmAudio.wave(bytes)
                    && admitPcm(voice, pcm.prepare(path, bytes, first, count, voice.loop, gain, voice.pan))) return;
            synchronized(this){if(deferInterrupted(voice, revision))return;if(dynamicsRequired){if(current(voice))refuse(voice);return;}}
            // AAudio or the shared PCM format may be unavailable. Keep the existing
            // MediaPlayer path for whole compressed clips and unsupported WAV formats.
            byte[] sound = ProjectAudioClip.frames(bytes, first, count);
            synchronized (this) {
                if (!current(voice)) return;
                if (!cache.containsKey(path)) remember(path, bytes);
                if (sound.length > MAX_VOICE_BYTES - sourceBytes) { refuse(voice); return; }
                voice.source = sound;
                voice.bytes = sound.length;
                sourceBytes += voice.bytes;
                if (!ui.post(() -> open(voice))) refuse(voice);
            }
        } catch (IOException | RuntimeException invalid) {
            synchronized (this) { if (current(voice)) refuse(voice); }
        } finally {
            synchronized (this) {
                voice.preparing = false;
                // Resume may have raced the reader before it noticed the pause.
                if (current(voice) && voice.deferred && transportActive() && !queuePreparation(voice)) refuse(voice);
            }
        }
    }

    private synchronized boolean admitPcm(Voice voice, int id) {
        // A canceled or failed staged voice may still have populated the native cache.
        trimCache(MAX_CACHE_BYTES - pcm.cachedBytes());
        if (!current(voice)) {
            if (id > 0) pcm.stop(id);
            return true;
        }
        if (id <= 0) return false;
        if (!pcm.commit(id, voice.gain)) { pcm.stop(id); return false; }
        voice.pcmId = id;
        voice.prepared = true;
        voice.started = true;
        starts++;
        return true;
    }

    /** Completed/terminal native voices retire before admission or observation. */
    private void prunePcm() {
        for (Voice voice : new ArrayList<>(voices.values())) {
            if (voice.pcmId != 0 && !pcm.alive(voice.pcmId)) release(voice);
        }
    }
    private void remember(String path, byte[] bytes) {
        int available = MAX_CACHE_BYTES - pcm.cachedBytes();
        if (bytes.length > available) return;
        trimCache(available - bytes.length);
        if (cache.size() >= MAX_CACHE_ENTRIES) evictOldest();
        cache.put(path, bytes);
        cacheBytes += bytes.length;
    }

    private void trimCache(int available) {
        while (cacheBytes > available && !cache.isEmpty()) evictOldest();
    }

    private void evictOldest() {
        java.util.Iterator<byte[]> oldest = cache.values().iterator();
        cacheBytes -= oldest.next().length;
        oldest.remove();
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
            if (transportActive()) start(voice);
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
        prunePcm();
        Voice voice = voice(id);
        if (voice == null || !volume(value)) return false;
        if (voice.gain != value) {
            if (voice.pcmId != 0 && !pcm.gain(voice.pcmId, value)) return false;
            voice.gain = value;
            if (voice.pcmId == 0) queueVolume();
        }
        return true;
    }

    synchronized boolean master(double value) {
        if (closed || !volume(value)) return false;
        if (master != value) { master = value; pcm.master(master); queueVolume(); }
        return true;
    }
    int limiterVersion(){return pcm.limiterVersion();}
    synchronized boolean configureLimiter(boolean enabled,double threshold,double knee,double ratio,double attack,double release){
        prunePcm();if(closed||!voices.isEmpty()||!pcm.configureLimiter(enabled,threshold,knee,ratio,attack,release))return false;
        dynamicsRequired=enabled;return true;
    }

    private void queueVolume() {
        if (!volumeQueued) volumeQueued = ui.post(this::syncVolume);
    }

    private synchronized void syncVolume() {
        volumeQueued = false;
        prunePcm();
        for (Voice voice : new ArrayList<>(voices.values())) {
            if (!voice.prepared || !current(voice)) continue;
            try { updateVolume(voice); }
            catch (RuntimeException unavailable) { refuse(voice); }
        }
    }

    private void updateVolume(Voice voice) {
        if (voice.pcmId != 0) return;
        double gain = master * voice.gain;
        voice.player.setVolume((float)(gain * (1 - Math.max(0, voice.pan))), (float)(gain * (1 + Math.min(0, voice.pan))));
    }

    synchronized boolean alive(double id) { prunePcm(); return voice(id) != null; }

    synchronized boolean stop(double id) {
        prunePcm();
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
        boolean before = transportActive();
        foreground = active;
        if (before != transportActive()) queueTransport(true);
    }

    /** The script-worker request never changes the Activity lifecycle. Both
        reasons must permit playback; existing voices retain their cursors. */
    synchronized boolean setGamePaused(boolean paused) {
        if (closed) return false;
        if (gamePaused == paused) return true;
        boolean before = transportActive();
        gamePaused = paused;
        if (before != transportActive() && !queueTransport(false)) {
            gamePaused = !paused;
            queueTransport(false);
            return false;
        }
        return true;
    }

    private boolean transportActive() { return foreground && !gamePaused && !closed; }

    private boolean queueTransport(boolean uiOwner) {
        transportRevision++;
        pcm.setForeground(transportActive());
        if (!transportQueued) {
            transportQueued = true;
            try { reader.execute(this::syncPcmTransport); }
            catch (RejectedExecutionException closing) { transportQueued = false; }
        }
        if (uiOwner) {
            syncMediaTransport();
        } else if (!mediaTransportQueued) {
            mediaTransportQueued = true;
            if (!ui.post(this::syncMediaTransport)) {
                mediaTransportQueued = false;
                return false;
            }
        }
        if (transportActive()) {
            for (Voice voice : new ArrayList<>(voices.values()))
                if (current(voice) && voice.deferred && !voice.preparing && !queuePreparation(voice)) refuse(voice);
        }
        return true;
    }

    /** MediaPlayer operations stay on their existing UI owner, even when a
        game requested suspension from the embedded V8 worker. */
    private synchronized void syncMediaTransport() {
        mediaTransportQueued = false;
        if (closed) return;
        boolean active = transportActive();
        prunePcm();
        for (Voice voice : new ArrayList<>(voices.values())) {
            if (!voice.prepared || !current(voice) || voice.pcmId != 0) continue;
            try {
                if (active) {
                    if (!voice.player.isPlaying()) start(voice);
                } else if (voice.player.isPlaying()) voice.player.pause();
            } catch (RuntimeException unavailable) { refuse(voice); }
        }
    }

    private void syncPcmTransport() {
        synchronized (this) { transportQueued = false; }
        pcm.syncTransport();
    }

    synchronized void close() {
        if (closed) return;
        closed = true;
        foreground = false;
        gamePaused = false;
        reader.shutdownNow();
        pcm.setForeground(false);
        for (Voice voice : new ArrayList<>(voices.values())) release(voice);
        pcm.close();
        cache.clear();
        cacheBytes = 0;
    }

    /** Under the session lock; decoder objects are touched only from the UI thread. */
    private void release(Voice voice) {
        if (!voices.remove(voice.id, voice)) return;
        voice.source = null;
        sourceBytes -= voice.bytes;
        if (voice.pcmId != 0) {
            pcm.stop(voice.pcmId);
            voice.pcmId = 0;
            releases++;
            return;
        }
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
        prunePcm();
        return new JSONObject().put("activeVoices", voices.size()).put("starts", starts).put("releases", releases)
            .put("refused", refused).put("sourceBytes", sourceBytes).put("cachedBytes", cacheBytes + pcm.cachedBytes())
            .put("mediaCachedBytes", cacheBytes).put("pcm", pcm.snapshot());
    }
}
