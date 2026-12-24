// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.os.Handler;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.json.JSONException;
import org.json.JSONObject;

/** Owns the portable game's declared audio. Reads run off both the UI and game threads. */
final class ProjectPortableAudio {
    private static final int MAX_VOICES = 32;
    private static final int MAX_ASSET_BYTES = 16 << 20;
    private static final int MAX_VOICE_BYTES = 32 << 20;
    private static final int MAX_CACHE_BYTES = 24 << 20;
    private static final int MAX_CACHE_ENTRIES = 24;
    private static final double MAX_START = 86400;
    private static final long OUTPUT_RETRY_NS = 500_000_000L;
    private static final AudioAttributes ATTRIBUTES = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_GAME).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();

    private final Handler ui;
    private final PlayerPcmAudio pcm = new PlayerPcmAudio();
    private final ThreadPoolExecutor reader = new ThreadPoolExecutor(0, 1, 15, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(MAX_VOICES + 2), task -> new Thread(task, "Egret portable audio"));
    private final Map<Integer, Voice> voices = new HashMap<>();
    private final Map<String, byte[]> cache = new LinkedHashMap<>(8, .75f, true);
    private int next, sourceBytes, cacheBytes, starts, releases, refused;
    private boolean foreground, gamePaused, closed, volumeQueued, transportQueued, mediaTransportQueued;
    private long transportRevision;
    private double master = 1;
    private boolean dynamicsRequired;
    private boolean outputQueued;
    private int outputFailures;
    private long outputRetry;

    private static final class Voice {
        final int id;
        final boolean loop;
        double pan;
        final ProjectAssets project;
        final String path;
        final int first, count;
        double gain;
        byte[] source;
        int bytes;
        int pcmId;
        MediaPlayer player;
        boolean prepared, started, stopped, preparing, deferred;
        /** One made by voice(): it begins at a place, at a speed. */
        boolean placed;
        double start, rate = 1, tuned = 1;
        /** Of a MediaPlayer: its length, and the second that it was heard at when the clock was last set. */
        double length, mark;
        long since;
        boolean running, measuring;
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
        void mark(double at, boolean isRunning) {
            mark = at;
            since = System.nanoTime();
            running = isRunning;
        }
        double place() {
            double at = mark + (running ? (System.nanoTime() - since) / 1e9 * rate : 0);
            if (!(length > 0)) return at;
            return loop ? at % length : Math.min(at, length);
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

    int voiceVersion() { return pcm.voiceVersion(); }

    /**
     * Makes a voice that begins at a place in its sound, at a speed. PCM is mixed, and is heard after begin() on the same
     * frame as the other voices made since the last; loops wait for one another's files. A compressed file has a
     * MediaPlayer, which begins when it is ready.
     */
    synchronized int voice(ProjectAssets project, String path, double first, double count, double start, boolean loop,
            double gain, double pan, double rate) {
        prunePcm();
        if (!transportActive() || voices.size() >= MAX_VOICES || next == Integer.MAX_VALUE || !whole(first) || !whole(count)
                || !volume(gain) || !(pan >= -1 && pan <= 1) || !(start >= 0 && start <= MAX_START) || !speed(rate)) return 0;
        // No path of a package has a colon, and every sound that the game made has one.
        boolean made = path.indexOf(':') >= 0;
        try {
            if (!made && !project.declares(path)) return 0;
        } catch (IllegalArgumentException invalid) { return 0; }
        Voice voice = new Voice(++next, project, path, (int)first, (int)count, loop, gain, pan);
        voice.placed = true;
        voice.start = voice.mark = start;
        voice.rate = rate;
        if (made || mixable(path)) {
            voice.pcmId = pcm.voice(voice.first, voice.count, start, loop, gain, pan, rate);
            int held = voice.pcmId == 0 ? 2 : pcm.attach(voice.pcmId, path);
            // It begins where its sound is over, or there is no such sound.
            if (voice.pcmId != 0 ? held == 2 || (made && held == 0) : made) {
                if (voice.pcmId != 0) pcm.stop(voice.pcmId);
                return 0;
            }
            if (held == 1) {
                voices.put(voice.id, voice);
                starts++;
                needOutput();
                return voice.id;
            }
        }
        voices.put(voice.id, voice);
        try {
            reader.execute(() -> supply(voice));
            return voice.id;
        } catch (RejectedExecutionException unavailable) {
            if (voice.pcmId != 0) pcm.stop(voice.pcmId);
            voices.remove(voice.id);
            return 0;
        }
    }

    /** Whether the mixer plays a file. Without an output a MediaPlayer does. */
    private boolean mixable(String path) {
        return outputFailures < 3 && path.toLowerCase(Locale.ROOT).endsWith(".wav")
            && path.getBytes(StandardCharsets.UTF_8).length <= 128;
    }

    /** On the asset worker: gives a voice the sound of its file. */
    private void supply(Voice voice) {
        try {
            byte[] bytes;
            int mixed;
            synchronized (this) {
                if (!current(voice)) return;
                bytes = cache.get(voice.path);
                mixed = voice.pcmId;
            }
            if (mixed != 0) {
                boolean attached = pcm.attach(mixed, voice.path) == 1;
                if (!attached) {
                    bytes = voice.project.readDeclared(voice.path, MAX_ASSET_BYTES);
                    attached = ProjectAudioClip.mixes(bytes) && pcm.load(mixed, voice.path, bytes);
                }
                synchronized (this) {
                    trimCache(MAX_CACHE_BYTES - pcm.cachedBytes());
                    if (!current(voice)) return;
                    if (attached) { starts++; needOutput(); return; }
                    // A MediaPlayer plays what the mixer does not read.
                    pcm.stop(mixed);
                    voice.pcmId = 0;
                }
            }
            if (bytes == null) bytes = voice.project.readDeclared(voice.path, MAX_ASSET_BYTES);
            openLater(voice, bytes);
        } catch (IOException | RuntimeException invalid) {
            synchronized (this) { if (current(voice)) refuse(voice); }
        }
    }

    /** Lets the voices that were made since the last time be heard, together. */
    synchronized boolean begin() { pcm.begin(); return !closed; }

    /** Moves the level of a voice, or of all that is heard for 0, in a line. A MediaPlayer smooths its own steps. */
    synchronized boolean level(double id, double value, double seconds) {
        if (closed || !volume(value) || !(seconds >= 0 && seconds <= 60)) return false;
        if (id == 0) {
            master = value;
            queueVolume();
            return pcm.fade(0, value, seconds);
        }
        Voice voice = voice(id);
        if (voice == null || (voice.pcmId != 0 && !pcm.fade(voice.pcmId, value, seconds))) return false;
        voice.gain = value;
        if (voice.pcmId == 0) queueVolume();
        return true;
    }

    synchronized boolean rate(double id, double value) {
        Voice voice = voice(id);
        if (voice == null || !speed(value)) return false;
        if (voice.pcmId != 0) return pcm.speed(voice.pcmId, value);
        if (voice.running) voice.mark(voice.place(), true);
        voice.rate = value;
        return ui.post(() -> retune(voice));
    }

    synchronized boolean pan(double id, double value) {
        Voice voice = voice(id);
        if (voice == null || !(value >= -1 && value <= 1)) return false;
        voice.pan = value;
        if (voice.pcmId != 0) return pcm.pan(voice.pcmId, value);
        queueVolume();
        return true;
    }

    /** Seconds into its sound that a voice is heard at, or less than 0 for one that is over. */
    synchronized double position(double id) {
        Voice voice = voice(id);
        if (voice == null) return -1;
        return voice.pcmId != 0 ? pcm.position(voice.pcmId) : voice.place();
    }

    synchronized boolean store(String name, ByteBuffer wav) {
        return !closed && name.indexOf(':') > 0 && name.length() <= 64 && wav.isDirect() && pcm.store(name, wav);
    }
    synchronized boolean forget(String name) { return !closed && pcm.forget(name); }

    /** The mixer has an output while voices wait for one. One that was lost, as with its headphones, is replaced. */
    private void needOutput() {
        if (outputQueued || outputFailures >= 3 || !transportActive() || pcm.outputLive()
                || (outputFailures > 0 && System.nanoTime() - outputRetry < OUTPUT_RETRY_NS)) return;
        outputQueued = true;
        try { reader.execute(this::openOutput); }
        catch (RejectedExecutionException busy) { outputQueued = false; }
    }

    private void openOutput() {
        boolean open = pcm.openOutput();
        synchronized (this) {
            outputQueued = false;
            if (open) { outputFailures = 0; return; }
            if (!transportActive()) return;
            outputRetry = System.nanoTime();
            if (++outputFailures < 3) return;
            for (Voice voice : new ArrayList<>(voices.values())) if (voice.placed && voice.pcmId != 0) refuse(voice);
        }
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
            openLater(voice, bytes);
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

    /** Gives a voice a MediaPlayer on the UI thread. */
    private void openLater(Voice voice, byte[] bytes) {
        byte[] sound = ProjectAudioClip.frames(bytes, voice.first, voice.count);
        synchronized (this) {
            if (!current(voice)) return;
            if (!cache.containsKey(voice.path)) remember(voice.path, bytes);
            if (sound.length > MAX_VOICE_BYTES - sourceBytes) { refuse(voice); return; }
            voice.source = sound;
            voice.bytes = sound.length;
            sourceBytes += voice.bytes;
            if (!ui.post(() -> open(voice))) refuse(voice);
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
        boolean mixed = false;
        for (Voice voice : new ArrayList<>(voices.values())) {
            if (voice.pcmId == 0) continue;
            if (!(voice.placed ? pcm.holds(voice.pcmId) : pcm.alive(voice.pcmId))) release(voice);
            else mixed |= voice.placed;
        }
        if (mixed) needOutput();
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
            long start = Math.round(voice.start * 1000);
            int length = voice.placed ? voice.player.getDuration() : 0;
            if (length > 0) {
                voice.length = length / 1000.0;
                // A loop goes on from its place in the round. What is over is not heard.
                if (start >= length && !voice.loop) { release(voice); return; }
                start %= length;
            }
            voice.mark(start / 1000.0, false);
            if (start == 0) { ready(voice); return; }
            voice.player.setOnSeekCompleteListener(there -> ready(voice));
            voice.player.seekTo(start, MediaPlayer.SEEK_CLOSEST);
        } catch (RuntimeException unavailable) { refuse(voice); }
    }

    private synchronized void ready(Voice voice) {
        if (!current(voice) || voice.prepared) return;
        try {
            voice.player.setOnSeekCompleteListener(null);
            voice.prepared = true;
            updateVolume(voice);
            if (transportActive()) start(voice);
        } catch (RuntimeException unavailable) { refuse(voice); }
    }

    private void start(Voice voice) {
        voice.player.start();
        if (voice.rate != voice.tuned) tune(voice);
        voice.mark(voice.place(), true);
        // It is heard a moment after it is told to start: the clock is set by the player once it is.
        if (voice.placed) measureLater(voice, 400);
        if (voice.started) return;
        voice.started = true;
        starts++;
    }

    private void measureLater(Voice voice, long wait) {
        if (!voice.measuring) voice.measuring = ui.postDelayed(() -> measure(voice), wait);
    }

    private void tune(Voice voice) {
        voice.player.setPlaybackParams(new PlaybackParams().allowDefaults()
            .setSpeed((float)voice.rate).setPitch((float)voice.rate));
        voice.tuned = voice.rate;
    }

    private synchronized void retune(Voice voice) {
        // To set a speed starts a player, so one that is held has it when it goes on.
        if (!current(voice) || !voice.running) return;
        try { tune(voice); }
        catch (RuntimeException unavailable) { refuse(voice); }
    }

    private synchronized void measure(Voice voice) {
        voice.measuring = false;
        if (!current(voice) || !voice.running) return;
        try { voice.mark(voice.player.getCurrentPosition() / 1000.0, true); }
        catch (RuntimeException unavailable) { refuse(voice); return; }
        // A player is silent for a moment each time that it goes round, which the clock does not know of.
        if (voice.loop) measureLater(voice, 1000);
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
        if (active) outputFailures = 0;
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
                } else if (voice.player.isPlaying()) {
                    voice.mark(voice.player.getCurrentPosition() / 1000.0, false);
                    voice.player.pause();
                }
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
        player.setOnSeekCompleteListener(null);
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
    private static boolean speed(double value) { return value >= .25 && value <= 4; }

    synchronized JSONObject snapshot() throws JSONException {
        prunePcm();
        return new JSONObject().put("activeVoices", voices.size()).put("starts", starts).put("releases", releases)
            .put("refused", refused).put("sourceBytes", sourceBytes).put("cachedBytes", cacheBytes + pcm.cachedBytes())
            .put("mediaCachedBytes", cacheBytes).put("pcm", pcm.snapshot());
    }
}
