// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.LocaleList;
import com.caoccao.javet.annotations.V8Function;
import com.caoccao.javet.enums.JSRuntimeType;
import com.caoccao.javet.enums.JavetPromiseRejectEvent;
import com.caoccao.javet.exceptions.BaseJavetScriptingException;
import com.caoccao.javet.exceptions.JavetException;
import com.caoccao.javet.exceptions.JavetScriptingError;
import com.caoccao.javet.interop.options.V8RuntimeOptions;
import com.caoccao.javet.values.reference.V8Script;
import org.json.JSONObject;
import com.caoccao.javet.interop.V8Host;
import com.caoccao.javet.interop.V8Runtime;
import com.caoccao.javet.values.V8Value;
import com.caoccao.javet.values.primitive.V8ValueBoolean;
import com.caoccao.javet.values.reference.V8ValueArrayBuffer;
import com.caoccao.javet.values.reference.V8ValueDataView;
import com.caoccao.javet.values.reference.V8ValueObject;
import com.caoccao.javet.values.reference.V8ValuePromise;
import com.caoccao.javet.values.reference.V8ValueTypedArray;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** One worker owns the isolate, its persistent handles and all timer callbacks. */
public final class JavetProjectScripts extends ScriptSession {
    private static final ProjectV8ScriptMode SCRIPT_MODE = new ProjectV8ScriptMode();
    private interface Job { void run() throws Exception; }
    private final HandlerThread thread = new HandlerThread("Egret project V8");
    private final Handler worker;
    private final PlayerFramePacket.Pool packets = new PlayerFramePacket.Pool();
    private final Map<Integer, Runnable> timers = new HashMap<>();
    private final Services services = new Services();
    private final Object interruptLock = new Object();
    private V8Runtime runtime;
    private V8ValueObject servicesObject, tasks, game;
    private ProjectScriptPlan scripts;
    private ProjectCodeCache cache;
    private int candidates, recordsRead, recordsWritten, compileFallbacks;
    private long compileNanos, cacheNanos;
    private final Set<String> requestedGroups = new HashSet<>();
    private final List<V8ValuePromise> rejections = new ArrayList<>();
    private boolean retired;
    private volatile boolean deadlineExpired;

    JavetProjectScripts(EgretPlayerView owner, Activity activity, ProjectAssets project, String profile) {
        super(owner, project);
        Context context = activity.getApplicationContext();
        thread.start();
        worker = new Handler(thread.getLooper());
        worker.post(() -> run(() -> open(context, profile)));
    }

    private void open(Context context, String profile) throws Exception {
        if (owner.ending) return;
        boolean full = "standard".equals(profile);
        if (!full && !"trimmed".equals(profile)) throw new IOException("Unknown embedded V8 profile");
        scripts = new ProjectScriptPlan(project.v8Scripts);
        JSRuntimeType type = full ? JSRuntimeType.V8I18n : JSRuntimeType.V8;
        synchronized (interruptLock) {
            if (deadlineExpired) return;
        }
        V8Runtime opened = SCRIPT_MODE.open(project.strictScripts, V8RuntimeOptions.V8_FLAGS, () -> {
            if (full) ProjectV8Assets.installIcu(context);
            return V8Host.getInstance(type).createV8Runtime();
        });
        V8Host host = V8Host.getInstance(type);
        synchronized (interruptLock) { runtime = opened; }
        if (owner.ending) return;
        // An embedding application may already have initialized Javet. Check the effective
        // compiler behavior before executing any project or reusing its cached bytecode.
        if (runtime.getExecutor("(function(){return this===undefined;})()").executeBoolean() != project.strictScripts)
            throw new IOException("Effective V8 compiler mode differs from the project");
        // Leave ICU tables cold until a game actually needs locale formatting.
        boolean intl = runtime.getExecutor("typeof Intl !== 'undefined'").executeBoolean();
        if (intl != full)
            throw new IOException("Unexpected Intl capability for " + profile);
        if (project.requiresWasm && !runtime.getExecutor(
                "typeof WebAssembly === 'object' && WebAssembly.validate(Uint8Array.of(0,97,115,109,1,0,0,0))")
                .executeBoolean()) throw new IOException("WebAssembly unavailable in the selected V8 build");
        String version = runtime.getVersion();
        if (project.codeCache) {
            String environment = "Javet-" + host.getJavetVersion() + "|" + version + "|" + profile + "|" + BundledScripts.VM_BUILD
                + "|" + android.os.Build.SUPPORTED_ABIS[0]
                + "|" + V8RuntimeOptions.V8_FLAGS.toString() + "|scriptMode=" + (project.strictScripts ? "strict" : "classic");
            cache = new ProjectCodeCache(context.getCodeCacheDir(), environment);
        }
        owner.ui.post(() -> owner.vmDetails(version, intl));
        servicesObject = runtime.createV8ValueObject();
        servicesObject.bind(services);
        runtime.getGlobalObject().set("EgretNativePlayer", servicesObject);
        runtime.getExecutor(ProjectV8Assets.read(context, "bootstrap.js", 65536))
            .setResourceName("egret-project-bootstrap.js").executeVoid();
        if (owner.log.debug) {
            runtime.getExecutor("Error.stackTraceLimit=50;EgretRuntimeErrors.openConsole()").executeVoid();
            watchRejections();
        }
        tasks = runtime.getGlobalObject().get("EgretRuntimeTasks");
        execute(scripts.startup());
        if (owner.ending) return;
        runtime.getExecutor("for (const k of ['start','frame','input','pause','resume','close']) "
            + "if (typeof globalThis.EgretPlayerProject?.[k] !== 'function') throw Error('Missing project method '+k)")
            .executeVoid();
        game = runtime.getExecutor("EgretRuntimeErrors.watch(EgretPlayerProject,"
            + "['frame','recoverWorldFrame','takeDeferredLayerFrame','worldGeometryBatch'])").execute();
        if (!owner.ending) runtime.getExecutor("Promise.resolve().then(()=>EgretPlayerProject.start())"
            + ".then(()=>EgretNativePlayer.started(),e=>EgretNativePlayer.failure(EgretRuntimeErrors.text(e)))").executeVoid();
    }

    private void execute(List<String> files) throws Exception {
        try {
            scripts.execute(files, project::openPackaged, this::executeOne, () -> owner.ending);
        } finally {
            if (cache != null) {
                JSONObject report = new JSONObject().put("candidates", candidates).put("recordsRead", recordsRead)
                    .put("recordsWritten", recordsWritten).put("compileFallbacks", compileFallbacks)
                    .put("compileUs", compileNanos / 1000).put("cacheUs", cacheNanos / 1000);
                owner.ui.post(() -> owner.vmCache(report));
            }
        }
    }

    private void executeOne(String name, String source, byte[] bytes) throws Exception {
        if (cache == null) {
            if (!owner.ending) runtime.getExecutor(source).setResourceName(name).executeVoid();
            return;
        }
        long io = System.nanoTime();
        String key = cache.key(name, bytes);
        if (key == null) {
            if (!owner.ending) runtime.getExecutor(source).setResourceName(name).executeVoid();
            return;
        }
        candidates++;
        byte[] stored = cache.read(key);
        if (stored != null) recordsRead++;
        cacheNanos += System.nanoTime() - io;
        if (owner.ending) return;
        long start = System.nanoTime();
        V8Script compiled;
        try {
            compiled = runtime.getExecutor(source, stored).setResourceName(name).compileV8Script();
        } catch (JavetException error) {
            if (stored == null) throw error;
            // Retry compilation only. Never retry execution after a script changed its realm.
            compileFallbacks++;
            stored = null;
            compiled = runtime.getExecutor(source).setResourceName(name).compileV8Script();
        }
        compileNanos += System.nanoTime() - start;
        try (V8Script script = compiled) {
            if (owner.ending) return;
            script.executeVoid();
            if (stored == null && !owner.ending) {
                long write = System.nanoTime();
                try {
                    if (cache.write(key, script.getCachedData())) recordsWritten++;
                } catch (JavetException unavailable) {
                    // A cache serialization failure cannot change the result of executed code.
                }
                cacheNanos += System.nanoTime() - write;
            }
        }
    }

    // Promise continuations run on this worker. Timers re-enter through its
    // ordinary queue, so a pending asynchronous factory can receive close().
    private void run(Job job) {
        if (retired || deadlineExpired) return;
        try {
            job.run();
            if (runtime != null) runtime.await();
        } catch (Exception | LinkageError e) {
            if (owner.ending) finish(null, describe(e));
            else owner.reportFailure(describe(e));
        }
        if (owner.log.debug) tellRejections();
    }

    /**
     * What went wrong, then the calls that led to it. A script error also has the line of its source, which stays out:
     * the call that hands an input to the game holds what the player typed.
     */
    private String describe(Throwable failure) {
        JavetScriptingError script = failure instanceof BaseJavetScriptingException
            ? ((BaseJavetScriptingException) failure).getScriptingError() : null;
        if (script == null) return android.util.Log.getStackTraceString(failure);
        try {
            String text = game == null || runtime == null ? null : runtime.getExecutor("EgretRuntimeErrors.take()").executeString();
            if (text != null) return text;
        } catch (JavetException unavailable) { /* The error itself tells the most of it. */ }
        String said = script.getDetailedMessage(), stack = script.getStack();
        int calls = stack == null ? -1 : stack.indexOf("\n    at ");
        return (said == null ? failure.toString() : said) + (calls >= 0 ? stack.substring(calls)
            : "\n    at " + script.getResourceName() + ":" + script.getLineNumber() + ":" + (script.getStartColumn() + 1));
    }

    /** A page tells of a rejection that nobody handles in its console. The log of a debug build does. */
    private void watchRejections() {
        runtime.setPromiseRejectCallback((event, promise, reason) -> {
            if (event != JavetPromiseRejectEvent.PromiseRejectWithNoHandler || rejections.size() >= 16) return;
            try { rejections.add(promise.toClone()); }
            catch (JavetException unavailable) { /* The game goes on without the note. */ }
        });
    }

    // The code that rejected a promise may still handle it before it lets go of the thread.
    private void tellRejections() {
        if (rejections.isEmpty()) return;
        for (V8ValuePromise promise : rejections) {
            try (V8ValuePromise held = promise) {
                if (runtime == null || held.hasHandler()) continue;
                try (V8Value reason = held.getResult(); V8ValueObject errors = runtime.getGlobalObject().get("EgretRuntimeErrors")) {
                    owner.log.write(android.util.Log.ERROR, "Nobody handled the rejection of a promise: " + errors.invokeString("text", reason));
                }
            } catch (JavetException unavailable) { /* The next one may still have something to tell. */ }
        }
        rejections.clear();
    }

    @Override void invoke(String expression) {
        String watched = "try{" + expression + "}catch(e){EgretNativePlayer.failure(EgretRuntimeErrors.text(e))}";
        worker.post(() -> run(() -> { if (game != null && !owner.ending) runtime.getExecutor(watched).executeVoid(); }));
    }

    @Override void frame(int epoch, double elapsedMs, long previousFrame, long retryId) {
        worker.post(() -> run(() -> {
            if (owner.ending || owner.epoch != epoch || game == null) return;
            boolean timed = owner.timing.isEnabled();
            long start = timed ? System.nanoTime() : 0;
            try (V8Value frame = retryId < 0 ? game.invoke("frame", elapsedMs, epoch, (double) previousFrame)
                    : game.invoke("recoverWorldFrame", epoch, (double) retryId)) {
                if(retryId<0&&frame.isNull()){
                    try(V8Value deferred=game.invoke("takeDeferredLayerFrame")){
                        if(!(deferred instanceof V8ValueBoolean)||!((V8ValueBoolean)deferred).getValue())throw new IOException("Unexpected deferred native frame");
                    }
                    owner.ui.post(()->owner.deferredLayerFrame(epoch));return;
                }
                long produced = timed ? System.nanoTime() : 0;
                PlayerFramePacket packet = copyFrame(frame);
                ByteBuffer header = packet.view();
                int batchCount = WorldProjectPacket.batchCount(header);
                for (int i = 0; i < batchCount; i++) {
                    try (V8Value batch = game.invoke("worldGeometryBatch", epoch, (double)Integer.toUnsignedLong(header.getInt(4)), i)) {
                        packetCommands(epoch, copyFrame(batch), -1, -1);
                    }
                }
                long copied = timed ? System.nanoTime() : 0;
                packetCommands(epoch, packet, timed ? produced - start : -1, timed ? copied - produced : -1);
            }
        }));
    }

    private PlayerFramePacket copyFrame(V8Value frame) throws Exception {
        if (frame instanceof V8ValueTypedArray) {
            V8ValueTypedArray view = (V8ValueTypedArray) frame;
            int offset = view.getByteOffset(), length = view.getByteLength();
            // Read script-visible properties before borrowing V8 memory.
            try (V8ValueArrayBuffer buffer = view.getBuffer()) {
                return packets.copy(buffer.getByteBuffer(), offset, length);
            }
        }
        if (frame instanceof V8ValueDataView) {
            V8ValueDataView view = (V8ValueDataView) frame;
            int offset = view.getByteOffset(), length = view.getByteLength();
            // Read script-visible properties before borrowing V8 memory.
            try (V8ValueArrayBuffer buffer = view.getBuffer()) {
                return packets.copy(buffer.getByteBuffer(), offset, length);
            }
        }
        if (frame instanceof V8ValueArrayBuffer) {
            V8ValueArrayBuffer buffer = (V8ValueArrayBuffer) frame;
            ByteBuffer source = buffer.getByteBuffer();
            return packets.copy(source, 0, source.capacity());
        }
        throw new IOException("frame() must return a binary command buffer");
    }

    // EgretPlayerView owns foreground time, frame scheduling and the game's pause/resume calls.
    @Override void pauseVm() {}
    @Override void resumeVm() {}

    @Override boolean requestClose() {
        worker.post(() -> run(() -> {
            if (tasks != null) tasks.invokeVoid("closeScripts");
            if (game == null) { finish(null, null); return; }
            runtime.getExecutor("Promise.resolve().then(()=>EgretPlayerProject.close())"
                + ".then(r=>EgretNativePlayer.finished(JSON.stringify(r??null)))"
                + ".catch(e=>EgretNativePlayer.closeFailure(EgretRuntimeErrors.text(e)))").executeVoid();
        }));
        return true;
    }

    @Override void timeoutClose() {
        // This is V8's thread-safe termination entry; all reference disposal stays on the worker.
        deadlineExpired = true;
        synchronized (interruptLock) { if (runtime != null) runtime.terminateExecution(); }
        worker.postAtFrontOfQueue(() -> finish(null, "Project close did not complete within 10 seconds"));
    }

    private void finish(String receipt, String cause) {
        if (retired) return;
        retired = true;
        worker.removeCallbacksAndMessages(null);
        timers.clear();
        String error = deadlineExpired ? "Project close did not complete within 10 seconds" : cause;
        // The close callback was posted out of the JS stack before its handles are destroyed.
        try {
            try {
                if (game != null) game.close();
            } finally {
                try {
                    if (tasks != null) tasks.close();
                } finally {
                    if (servicesObject != null) {
                        try { servicesObject.unbind(services); } finally { servicesObject.close(); }
                    }
                }
            }
        } catch (Exception | LinkageError e) { error = withFailure(error, e); }
        V8Runtime toClose;
        synchronized (interruptLock) { toClose = runtime; runtime = null; }
        try { if (toClose != null) toClose.close(); }
        catch (Exception | LinkageError e) { error = withFailure(error, e); }
        assetReads.close();
        raster.close();
        pages.close();
        String finalError = error;
        thread.quitSafely();
        owner.ui.post(() -> owner.finishClose(receipt, finalError));
    }

    private static String withFailure(String cause, Throwable failure) {
        return cause == null ? failure.toString() : cause + "; " + failure;
    }

    @Override void destroy() {
        // finishClose() reaches here only after the worker has released the isolate.
    }

    public final class Services {
        // Post rather than entering V8 recursively from a native callback.
        @V8Function public boolean requestScriptGroup(String name) {
            List<String> files = scripts.group(name);
            if (owner.ending || files == null || !requestedGroups.add(name)) return false;
            return worker.post(() -> run(() -> {
                if (owner.ending) return;
                String error = null;
                try { execute(files); }
                catch (Exception failure) { error = owner.log.told(describe(failure)); }
                if (!owner.ending) tasks.invokeVoid("scriptGroupResult", name, error);
            }));
        }
        @V8Function public double now() { return System.nanoTime() / 1_000_000.0; }
        @V8Function public void schedule(int id, int delay) {
            Runnable timer = () -> run(() -> {
                timers.remove(id);
                if (tasks != null) tasks.invokeVoid("fire", id);
            });
            timers.put(id, timer);
            worker.postDelayed(timer, Math.max(0, delay));
        }
        @V8Function public void cancel(int id) {
            Runnable timer = timers.remove(id);
            if (timer != null) worker.removeCallbacks(timer);
        }
        @V8Function public void page(int id, int width, int height, String rgba) { pages.publish(id, width, height, rgba); }
        @V8Function public int pageBinaryVersion(){return 1;}
        @V8Function public boolean pageBinary(int id,int width,int height,V8ValueArrayBuffer rgba){
            if(rgba==null)return false;
            ByteBuffer source=rgba.getByteBuffer().duplicate();source.clear();
            try{return pages.publishBinary(id,width,height,source);}
            catch(IllegalArgumentException|OutOfMemoryError refused){return false;}
        }
        /** A page of which the game has the pixels for as long as it is there. Only the card keeps them besides. */
        @V8Function public boolean pageOnce(int id,int width,int height,V8ValueArrayBuffer rgba){
            if(rgba==null)return false;
            ByteBuffer source=rgba.getByteBuffer().duplicate();source.clear();
            try{return pages.publishBinary(id,width,height,source,!owner.keepsPagePixels());}
            catch(IllegalArgumentException|OutOfMemoryError refused){return false;}
        }
        @V8Function public int textureBudget(){return owner.textureBudget;}
        @V8Function public int textureLimit(){return PlayerMemory.TEXTURE_LIMIT;}
        @V8Function public int projectFrameVersion() { return PlayerGpu.projectFrameVersion(); }
    @V8Function public int projectMaskVersion() { return PlayerGpu.projectMaskVersion(); }
        @V8Function public int projectClipVersion() { return PlayerGpu.projectClipVersion(); }
        @V8Function public int projectTintVersion() { return PlayerGpu.projectTintVersion(); }
        @V8Function public int projectShaderVersion() { return PlayerGpu.projectShaderVersion(); }
        @V8Function public String shader2dLanguage() { return "glsl"; }
        @V8Function public boolean shader2d(int number, String description) { return shaders.register(number, description); }
        @V8Function public int shader2dState(int number, int blend) { return shaders.state(number, blend); }
        @V8Function public String shader2dLog(int number) { return shaders.log(number); }
        @V8Function public void releaseShader2d(int number) { shaders.release(number); }
        @V8Function public int projectSrgbBlendVersion(){return PlayerGpu.projectSrgbBlendVersion();}
        @V8Function public int projectLayerVersion(){return PlayerGpu.projectLayerVersion();}
        @V8Function public int projectLayerTransport(){return 2;}
        @V8Function public boolean hostStartLayer(int id,String action,V8ValueArrayBuffer packet){
            if(packet==null)return false;
            ByteBuffer source=packet.getByteBuffer().duplicate();source.clear();
            if(source.remaining()<16||source.remaining()>WorldProjectPacket.LAYER_WIRE_LIMIT)return false;
            byte[] owned=new byte[source.remaining()];source.get(owned);
            return owner.startLayer(id,action,owned,pages.snapshot());
        }
        @V8Function public void layerRecoveryReady(int token,boolean success){owner.ui.post(()->owner.layerRecoveryReady(token,success));}
        @V8Function public int portableWorldVersion() { return PlayerGpu.portableWorldVersion(); }
        @V8Function public int worldInstancingVersion() { return PlayerGpu.worldInstancingVersion(); }
        @V8Function public int worldMixedMaterialsVersion() { return PlayerGpu.worldMixedMaterialsVersion(); }
        @V8Function public int worldCompressedEtc2Version(){return PlayerGpu.worldCompressedEtc2Version();}
        @V8Function public int worldTextureResidencyVersion(){return PlayerGpu.worldCompressedEtc2Version()==1?1:0;}
        @V8Function public boolean pageEtc2Level(int id,int first){return pages.selectEtc2Level(id,first);}
        @V8Function public boolean pageEtc2(int id,String packet){
            if(PlayerGpu.worldCompressedEtc2Version()<1)return false;
            try{return pages.publishEtc2(id,packet);}catch(RuntimeException refused){return false;}
        }
        @V8Function public int worldAdaptiveSamplerVersion(){return PlayerGpu.worldAdaptiveSamplerVersion();}
        @V8Function public int worldFrameStatusV1(){return owner.worldFrameStatusV1();}
        @V8Function public int worldSegmentedGeometryVersion(){return PlayerGpu.worldSegmentedGeometryVersion();}
        @V8Function public int worldComposableVersion() { return PlayerGpu.worldComposableVersion(); }
        @V8Function public int worldSceneScaleVersion(){return PlayerGpu.worldSceneScaleVersion();}
        @V8Function public int worldComposableGlslHooksVersion(){return PlayerGpu.worldComposableGlslHooksVersion();}
        @V8Function public int projectViewportVersion() { return owner.projectViewportVersion(); }
        @V8Function public String projectViewport() { return owner.projectViewport(); }
        @V8Function public int worldProgramPrewarmVersion(){return PlayerGpu.worldProgramPrewarmVersion();}
        @V8Function public void releasePage(int id) { pages.release(id); }
        @V8Function public boolean hostStart(int id, String action, String json) { return owner.hostServices.start(id, action, json); }
        @V8Function public int windowControlsVersion(){return owner.windowControlsVersion();}
        @V8Function public int textEditorPasswordVersion(){return 1;}
        @V8Function public int textEditorValueVersion(){return 1;}
        @V8Function public String senses() { return owner.senses.names; }
        @V8Function public String languages() { return LocaleList.getDefault().toLanguageTags(); }
        @V8Function public void hostCancel(int id) { owner.hostServices.cancel(id); }
        @V8Function public String hostTake(int id) { return owner.hostServices.take(id); }
        @V8Function public String saveRead(String key) { return readSave(key); }
        @V8Function public boolean saveWrite(String key, String value) { return writeSave(key, value); }
        @V8Function public boolean saveRemove(String key) { return removeSave(key); }
        @V8Function public int canvasRasterVersion() { return raster.canvasVersion(); }
        @V8Function public int canvasReadBinaryVersion(){return raster.canvasVersion();}
        @V8Function public boolean canvasReadBinary(int id,int x,int y,int width,int height,V8ValueArrayBuffer destination){
            if(destination==null)return false;
            ByteBuffer target=destination.getByteBuffer().duplicate();target.clear();
            return raster.readCanvasBinary(id,x,y,width,height,target);
        }
        @V8Function public String raster(String json) { return raster.request(json); }
        @V8Function public String decodeImage(String encoded) { return raster.decodeImage(encoded); }
        @V8Function public String decodeImageBinary(V8ValueArrayBuffer encoded) {
            if (encoded == null) return "{\"error\":\"Missing image bytes\"}";
            ByteBuffer source = encoded.getByteBuffer().duplicate(); source.clear();
            return raster.decodeBinary(source);
        }
        @V8Function public boolean takeDecodedImage(V8ValueArrayBuffer destination) {
            if (destination == null) return false;
            ByteBuffer target = destination.getByteBuffer().duplicate(); target.clear();
            return raster.takeDecoded(target);
        }
        @V8Function public boolean readText(int id, String path) { return assetReads.start(id, path, ProjectAssetReads.Format.UTF8); }
        @V8Function public boolean readBytes(int id, String path) { return assetReads.start(id, path, ProjectAssetReads.Format.BYTES); }
        @V8Function public boolean openChunks(int id, String path) { return assetReads.start(id, path, ProjectAssetReads.Format.CHUNKS); }
    @V8Function public boolean openRangeChunks(int id,String path,int start,int length){return assetReads.startRange(id,path,start,length);}
        @V8Function public boolean nextChunk(int id) { return assetReads.nextChunk(id); }
        @V8Function public void cancelReadText(int id) { assetReads.cancel(id); }
        @V8Function public String takeTextResult(int id) { return assetReads.take(id); }
        @V8Function public void edit(String initial) { requestEdit(initial); }
        @V8Function public void playSound(String path) { requestSound(path); }
        @V8Function public int audioPlay(String path, double first, double count, boolean loop, double gain, double pan) {
            return owner.ending ? 0 : owner.portableAudio.play(project, path, first, count, loop, gain, pan);
        }
        @V8Function public boolean audioGain(double id, double gain) { return owner.portableAudio.gain(id, gain); }
        @V8Function public int audioGamePauseVersion() { return 1; }
        @V8Function public boolean audioGamePause(boolean paused) { return !owner.ending && owner.portableAudio.setGamePaused(paused); }
        @V8Function public boolean audioStop(double id) { return owner.portableAudio.stop(id); }
        @V8Function public boolean audioAlive(double id) { return owner.portableAudio.alive(id); }
        @V8Function public boolean audioMaster(double gain) { return owner.portableAudio.master(gain); }
        @V8Function public int audioVoiceVersion() { return owner.portableAudio.voiceVersion(); }
        @V8Function public int audioVoice(String path, double first, double count, double start, boolean loop, double gain,
                double pan, double rate) {
            return owner.ending ? 0 : owner.portableAudio.voice(project, path, first, count, start, loop, gain, pan, rate);
        }
        @V8Function public boolean audioVoiceBegin() { return owner.portableAudio.begin(); }
        @V8Function public boolean audioVoiceGain(double id, double value, double seconds) { return owner.portableAudio.level(id, value, seconds); }
        @V8Function public boolean audioVoiceRate(double id, double value) { return owner.portableAudio.rate(id, value); }
        @V8Function public boolean audioVoicePan(double id, double value) { return owner.portableAudio.pan(id, value); }
        @V8Function public double audioVoicePosition(double id) { return owner.portableAudio.position(id); }
        @V8Function public boolean audioStore(String name, V8ValueArrayBuffer wav) {
            return name != null && wav != null && !owner.ending && owner.portableAudio.store(name, wav.getByteBuffer());
        }
        @V8Function public boolean audioForget(String name) { return name != null && owner.portableAudio.forget(name); }
        @V8Function public int audioLimiterVersion(){return owner.portableAudio.limiterVersion();}
        @V8Function public boolean audioLimiter(boolean enabled,double threshold,double knee,double ratio,double attack,double release){return owner.portableAudio.configureLimiter(enabled,threshold,knee,ratio,attack,release);}
        @V8Function public void state(String json) { owner.ui.post(() -> owner.projectState(json)); }
        @V8Function public void started() { owner.ui.post(owner::started); }
        @V8Function public void failure(String message) { owner.reportFailure(message); }
        @V8Function public void log(String level, String text) { owner.log.said(level, text); }
        @V8Function public void finished(String receipt) { worker.post(() -> { if (owner.ending) finish(receipt, null); }); }
        @V8Function public void closeFailure(String reason) { worker.post(() -> { if (owner.ending) finish(null, reason); }); }
    }
}
