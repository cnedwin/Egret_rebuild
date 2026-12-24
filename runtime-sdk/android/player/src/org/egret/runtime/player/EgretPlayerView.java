// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ComponentCallbacks2;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.opengl.GLSurfaceView;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Choreographer;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import java.io.IOException;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * Embeds a trusted bundled Egret project in any Activity. Construct, attach and
 * call lifecycle methods on the main thread. The project directory is relative
 * to Android assets. Forward Activity resume, pause and destroy (close) events.
 */
public final class EgretPlayerView extends FrameLayout implements AutoCloseable {
    /** Explicitly supplied by the standalone Activity, never assumed for embedded games. */
    public interface StandaloneWindowOwner { void requestGameReopen(); }
    public interface Listener {
        /** Called once, after the first successful native draw submission. */
        default void onReady() {}
        /**
         * Session or teardown failure, reported on the main thread. The message is one line for a developer. A debuggable
         * app has the whole error in its log, under the tag Egret; in another app no path of a file is in the message.
         */
        default void onError(String message) {}
        /** JSON supplied by the game's EgretNativePlayer.state call. */
        default void onState(String json) {}
        /** Terminal notification after native, script and audio cleanup. */
        default void onClosed() {}
    }

    final Handler ui = new Handler(Looper.getMainLooper());
    final ProjectLog log;
    private final Listener listener;
    final ProjectHostServices hostServices;
    private final Activity activity;
    private ProjectAssets project;
    private PlayerFramePacer framePacer;
    // The script bridge may run off the UI thread. Publish one coherent value.
    private volatile int worldFrameStatus;
    private PlayerAdaptiveDisplay displayPolicy;
    private PlayerGraphics.Frame pendingPresentation,lastPresentation;
    private PlayerGraphics.SurfaceStamp pendingPresentationStamp,lastPresentationStamp;
    private long issuedFrameStartNs,retainedFrameSkips;
    ProjectSaveStorage saves;
    private boolean drainingSaves;
    private Runnable closeAfterSaves;
    private GLSurfaceView surface;
    private PlayerGraphics graphics;
    private volatile ScriptSession scripts;
    private ProjectBenchmark benchmark;
    final PlayerTiming timing = new PlayerTiming();
    private String vmVersion, lastError;
    private Boolean vmIntl;
    private JSONObject codeCacheStats;
    private PlayerInput controls;
    private final ProjectMusic music = new ProjectMusic();
    private final ProjectBack back;
    ProjectSenses senses;
    private final PlayerAudio audio = new PlayerAudio(this);
    final ProjectPortableAudio portableAudio = new ProjectPortableAudio(ui);
    private final Choreographer.FrameCallback tick = this::tick;
    private final Runnable startupTimeout = () -> fail("Project did not submit its first native frame within 30 seconds");
    private final Runnable closeTimeout = () -> { if (scripts != null) scripts.timeoutClose(); };
    private boolean wanted, foreground, gpuReady, scriptReady, ready, scheduled, busy, closed, surfacePaused;
    private boolean renderThreadStarted,layerSession;
    private int layerReadyEpoch=-1,layerRecoveryRequested=-1;
    private int contextAtLastReady, lastFrameId;
    private long acknowledgedFrame = -1;
    private volatile ProjectViewport viewport;
    // Bound at dispatch and read by either script host when it publishes bytes.
    private volatile ProjectViewport requestedViewport;
    private ProjectViewport lastViewport; // UI-thread revision authority
    private long viewportRetiredFrames;
    // How much of pictures stays on the card between frames, by the memory of the phone.
    final int textureBudget;
    private JSONObject lastViewportRetirement;
    private PlayerGraphics.Frame rejectedWorldFrame;
    private long foregroundStartNs, elapsedNs, frames;
    private Object projectClose = JSONObject.NULL;
    volatile int epoch;
    volatile boolean ending;
    private int refusedPages;
    // Hears of the memory of the phone for as long as the player is open, whatever its Activity passes on.
    private final ComponentCallbacks2 memory = new ComponentCallbacks2() {
        @Override public void onTrimMemory(int level) { memoryPressure(PlayerMemory.pressure(level)); }
        @SuppressWarnings("deprecation")
        @Override public void onLowMemory() { memoryPressure("critical"); }
        @Override public void onConfigurationChanged(android.content.res.Configuration unused) {}
    };

    public EgretPlayerView(Activity activity, String projectAssetDir, Listener listener) {
        this(activity, projectAssetDir, listener, java.util.Collections.emptyMap(), null, null);
    }

    /** Open a project with explicit Activity-owned operations, such as a channel SDK. */
    public EgretPlayerView(Activity activity, String projectAssetDir, Listener listener,
                          java.util.Map<String, ProjectHostServices.Handler> actions) {
        this(activity, projectAssetDir, listener, actions, null, null);
    }

    /** Run a fixed workload in a debuggable application. Files stay in the app's private storage. */
    public static EgretPlayerView forDebugBenchmark(Activity activity, String projectAssetDir,
                                                   Listener listener, String mode, String expectedCaptureSha256) {
        if ((activity.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0)
            throw new IllegalStateException("Project benchmarks require a debuggable app");
        if (mode == null) throw new IllegalArgumentException("Missing project benchmark mode");
        return new EgretPlayerView(activity, projectAssetDir, listener, java.util.Collections.emptyMap(), mode, expectedCaptureSha256);
    }

    private EgretPlayerView(Activity activity, String projectAssetDir, Listener listener,
                           java.util.Map<String, ProjectHostServices.Handler> actions, String mode, String expectedDigest) {
        super(activity);
        mainThread();
        this.activity=activity;
        ApplicationInfo app = activity.getApplicationInfo();
        log = new ProjectLog(app != null && (app.flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        this.listener = listener != null ? listener : new Listener() {};
        ActivityManager.MemoryInfo phone = new ActivityManager.MemoryInfo();
        ActivityManager manager = (ActivityManager)activity.getSystemService(android.content.Context.ACTIVITY_SERVICE);
        if (manager != null) manager.getMemoryInfo(phone);
        textureBudget = PlayerMemory.textureBudget(phone.totalMem);
        back = new ProjectBack(activity);
        java.util.Map<String, ProjectHostServices.Handler> registered = new java.util.HashMap<>(actions);
        if (registered.keySet().stream().anyMatch(name -> name.startsWith("egret."))) {
            throw new IllegalArgumentException("The egret. namespace belongs to the player");
        }
        registered.put("egret.waitForBack", (json, reply) -> back.waitForBack(reply));
        registered.put("egret.editText", (json, reply) -> controls.openEditor(json, reply));
        registered.put("egret.setEditorText", (json, reply) -> controls.writeEditor(json, reply));
        registered.put("egret.music.describe", (json, reply) -> music.describe(project, json, reply));
        registered.put("egret.music.once", (json, reply) -> music.once(project, json, reply));
        registered.put("egret.music.volume", music::volume);
        registered.put("egret.music.position", music::position);
        registered.put("egret.music.play", (json, reply) -> music.play(project, json, reply));
        registered.put("egret.music.stop", (json, reply) -> { music.stop(); reply.resolve("true"); return null; });
        registered.put("egret.prepareWorldPrograms", this::prepareWorldPrograms);
        registered.put("egret.windowControl",this::windowControl);
        registered.put("egret.vibrate", (json, reply) -> senses.vibrate(json, reply));
        registered.put("egret.motion", (json, reply) -> senses.motion(json, reply));
        registered.put("egret.location", (json, reply) -> senses.location(json, reply));
        registered.put("egret.keepAwake", (json, reply) -> senses.keepAwake(json, reply));
        hostServices = new ProjectHostServices(registered, task -> ui.post(task), (id, ok) -> {
            if (!ending && scripts != null) scripts.invoke("EgretPlayerProject.hostResult(" + id + "," + ok + ")");
        }, error -> ui.post(() -> notifyError("Channel cleanup failed: " + error.getClass().getSimpleName())));
        setBackgroundColor(Color.BLACK);
        try {
            project = new ProjectAssets(activity, projectAssetDir);
            senses = new ProjectSenses(activity, project.senses);
            framePacer = new PlayerFramePacer(project.nativeFrameRate, project.adaptiveFrames);
            graphics = new PlayerGraphics(this);
            surface = new GLSurfaceView(activity);
            surface.setEGLContextClientVersion(3);
            surface.setEGLConfigChooser(8, 8, 8, 8, 0, 0);
            surface.setEGLContextFactory(graphics);
            surface.setPreserveEGLContextOnPause(false);
            surface.setContentDescription("Egret game");
            if(mode==null)displayPolicy=new PlayerAdaptiveDisplay(activity,surface,framePacer);
            controls = new PlayerInput(this, activity, surface, project);
            if (mode != null && project.dynamicViewport) throw new IllegalArgumentException("A fixed capture benchmark cannot use dynamicViewport");
            if (mode != null) benchmark = new ProjectBenchmark(mode, expectedDigest, activity.getFilesDir(), project.width, project.height);
            if (benchmark != null && benchmark.replays()) {
                scripts = benchmark.replaySession(this, project);
            } else {
                saves = new ProjectSaveStorage(activity.getFilesDir(), project.root);
                scripts = BundledScripts.open(this, activity, project);
            }
            activity.getApplicationContext().registerComponentCallbacks(memory);
        } catch (Exception | LinkageError e) { reportFailure("Cannot open Egret project: " + e); }
    }

    private static void mainThread() {
        if (Looper.myLooper() != Looper.getMainLooper()) throw new IllegalStateException("EgretPlayerView requires the main thread");
    }

    @Override protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
        super.onMeasure(widthMeasureSpec, heightMeasureSpec);
        if (surface == null || surface.getParent() != this) return;
        int availableWidth = getMeasuredWidth() - getPaddingLeft() - getPaddingRight();
        int availableHeight = getMeasuredHeight() - getPaddingTop() - getPaddingBottom();
        double scale = Math.min(availableWidth / (double) project.width, availableHeight / (double) project.height);
        // The opt-in responsive profile fills the measured game area. Legacy
        // fixed games keep their original letterboxed manifest aspect.
        int w = Math.max(1, project.dynamicViewport ? availableWidth : (int)Math.round(project.width * scale));
        int h = Math.max(1, project.dynamicViewport ? availableHeight : (int)Math.round(project.height * scale));
        surface.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY));
    }

    @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
        super.onLayout(changed, left, top, right, bottom);
        publishViewport();
    }

    @Override public android.view.WindowInsets onApplyWindowInsets(android.view.WindowInsets insets) {
        android.view.WindowInsets result = super.onApplyWindowInsets(insets);
        if (project != null && project.dynamicViewport) post(this::publishViewport);
        return result;
    }

    private void publishViewport() {
        if (ending || project == null || !project.dynamicViewport || surface == null || surface.getParent() != this) return;
        final android.view.WindowInsets root = surface.getRootWindowInsets();
        if (root == null || surface.getWidth() < 2 || surface.getHeight() < 2 ||
            surface.getWidth() > 16384 || surface.getHeight() > 16384) {
            viewport = null;
            return; // Wait for measured physical layout, not an old projection.
        }
        int left, top, right, bottom;
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets safe = root.getInsets(android.view.WindowInsets.Type.systemBars() |
                android.view.WindowInsets.Type.displayCutout());
            left = safe.left; top = safe.top; right = safe.right; bottom = safe.bottom;
        } else {
            left = root.getSystemWindowInsetLeft(); top = root.getSystemWindowInsetTop();
            right = root.getSystemWindowInsetRight(); bottom = root.getSystemWindowInsetBottom();
            android.view.DisplayCutout cutout = root.getDisplayCutout();
            if (cutout != null) {
                left = Math.max(left, cutout.getSafeInsetLeft()); top = Math.max(top, cutout.getSafeInsetTop());
                right = Math.max(right, cutout.getSafeInsetRight()); bottom = Math.max(bottom, cutout.getSafeInsetBottom());
            }
        }
        int[] location = new int[2];
        surface.getLocationInWindow(location);
        View window = surface.getRootView();
        float density = surface.getResources().getDisplayMetrics().density;
        if (window.getWidth() < 1 || window.getHeight() < 1 || !Float.isFinite(density) || density <= 0 || density > 16) {
            viewport = null;
            return;
        }
        lastViewport = ProjectViewport.measure(lastViewport, surface.getWidth(), surface.getHeight(),
            density, location[0], location[1],
            window.getWidth(), window.getHeight(), left, top, right, bottom);
        viewport = lastViewport;
        schedule();
    }

    boolean usesDynamicViewport() { return project != null && project.dynamicViewport; }
    ProjectViewport measuredViewport() { return viewport; }
    ProjectViewport requestedFrameViewport() { return requestedViewport; }
    /** From the thread of the scripts, for each frame in which one of them waits for a custom shader. */
    void buildShaders() {
        ui.post(() -> {
            if (scripts == null || surface == null || ending) return;
            PlayerShaders shaders = scripts.shaders;
            surface.queueEvent(() -> graphics.buildShaders(shaders));
        });
    }
    /** What the frames of this game name programs of. */
    PlayerShaders shaders() { ScriptSession current = scripts; return current == null ? null : current.shaders; }
    private boolean viewportReady() { return !usesDynamicViewport() || (graphics.contexts==contextAtLastReady && graphics.viewportReady(viewport)); }

    int projectViewportVersion() { return usesDynamicViewport() ? 1 : 0; }
    String projectViewport() {
        ProjectViewport measured = viewport;
        return projectViewportVersion() == 1 && measured != null ? measured.json : "null";
    }
    /** Forward Activity.onBackPressed() here on legacy hosts, then delegate to Android if false. */
    public boolean consumeSystemBack() {
        mainThread();
        return !ending && back.consume();
    }

    /** Start or resume delivery of foreground time, input and frames. */
    public void onResume() {
        mainThread();
        wanted = true;
        if (isAttachedToWindow()) activate();
    }

    /** Quiesce frame delivery, release the EGL context and stop active sound effects. */
    public void onPause() {
        mainThread();
        wanted = false;
        deactivate();
    }

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (wanted) activate();
    }

    @Override protected void onDetachedFromWindow() {
        deactivate();
        super.onDetachedFromWindow();
    }

    private void activate() {
        if (ending || foreground || scripts == null) return;
        // Starting the GL thread requires both a foreground host and a window.
        // A view closed before attachment never creates a thread that cannot detach.
        if (!renderThreadStarted) {
            surface.setRenderer(graphics);
            surface.setRenderMode(GLSurfaceView.RENDERMODE_WHEN_DIRTY);
            renderThreadStarted = true;
            addView(surface, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT, Gravity.CENTER));
        }
        foreground = true;
        framePacer.reset();
        if(displayPolicy!=null){
            displayPolicy.start();
            worldFrameStatus=framePacer.worldFrameStatus();
        }
        foregroundStartNs = SystemClock.elapsedRealtimeNanos();
        if (surfacePaused) {
            surface.onResume();
            surfacePaused = false;
        }
        back.setForeground(true);
        senses.setForeground(true);
        music.setForeground(true);
        portableAudio.setForeground(true);
        scripts.resumeVm();
        if (scriptReady) scripts.invoke("EgretPlayerProject.resume()");
        if (!ready) ui.postDelayed(startupTimeout, 30000);
        schedule();
    }

    private void deactivate() {
        if (!foreground) return;
        back.setForeground(false);
        senses.setForeground(false);
        music.setForeground(false);
        portableAudio.setForeground(false);
        controls.stop();
        audio.stop();
        elapsedNs += SystemClock.elapsedRealtimeNanos() - foregroundStartNs;
        foreground = false;
        if(displayPolicy!=null)displayPolicy.stop();
        cancelFrame();
        if (scripts != null) {
            if (scriptReady) scripts.invoke("EgretPlayerProject.pause()");
            scripts.pauseVm();
        }
        stopSurface();
    }

    private void cancelFrame() {
        timing.discontinuity();
        invalidatePresentation();
        if(framePacer!=null)framePacer.discard();
        epoch++;layerReadyEpoch=layerRecoveryRequested=-1;
        if (scripts != null) scripts.discardGeometryBatches();
        acknowledgedFrame = -1;
        rejectedWorldFrame = null;
        Choreographer.getInstance().removeFrameCallback(tick);
        scheduled = false;
        busy = false;
        requestedViewport = null;
        ui.removeCallbacks(startupTimeout);
    }

    private void stopSurface() {
        gpuReady = false;
        if (!renderThreadStarted || surfacePaused) return;
        // queueEvent executes on the owner GL thread. onPause waits for Android
        // to retire its EGL context, so a new foreground cannot reuse stale names.
        surface.queueEvent(graphics::closeCurrent);
        surface.onPause();
        surfacePaused = true;
    }

    boolean isPlaying() { return foreground && scriptReady && !ending; }
    // Thermal pacing is automatic. Retention, resource sampling and
    // surface refresh hints still require the adaptive project option.
    private boolean adaptiveFrames(){return displayPolicy!=null&&framePacer.isAdaptive();}
    boolean adaptiveResourceSampling(){return adaptiveFrames();}
    int worldFrameStatusV1(){return ending||benchmark!=null?0:worldFrameStatus;}

    /** Queue trusted catalog preparation on the same GL owner as subsequent draws. */
    private Runnable prepareWorldPrograms(String json, ProjectHostServices.Reply reply){
        final byte[] catalog;
        try{
            if(PlayerGpu.worldProgramPrewarmVersion()<1)throw new IllegalArgumentException("Unavailable native program preparation");
            Object encoded=new JSONObject(json).get("catalog");
            if(!(encoded instanceof String)||((String)encoded).length()>65500)throw new IllegalArgumentException("Invalid native program catalog");
            catalog=android.util.Base64.decode((String)encoded,android.util.Base64.NO_WRAP);
            if(catalog.length>49120)throw new IllegalArgumentException("Native program catalog exceeds host request limit");
        }catch(JSONException|IllegalArgumentException failure){reply.reject("Invalid native program preparation: "+failure.getMessage());return null;}
        java.util.concurrent.atomic.AtomicBoolean canceled=new java.util.concurrent.atomic.AtomicBoolean();
        long deadline=SystemClock.elapsedRealtime()+30000;
        final int requestedEpoch=epoch;
        Runnable schedulePrepare=new Runnable(){@Override public void run(){
            if(canceled.get())return;
            if(ending||surface==null||requestedEpoch!=epoch){reply.reject("Native program preparation retired");return;}
            // Script opening can precede Activity attachment; await the real EGL owner.
            if(!foreground||!gpuReady){
                if(SystemClock.elapsedRealtime()>=deadline){reply.reject("Native program preparation timed out");return;}
                ui.postDelayed(this,16);return;
            }
            final int token=epoch;
            surface.queueEvent(()->{
                if(canceled.get())return;
                int result=token==epoch?graphics.prepareWorldPrograms(catalog):-1;
                ui.post(()->{
                    if(canceled.get())return;
                    if(result<=0||token!=epoch||ending||!foreground)reply.reject("Native program preparation failed or context retired");
                    else reply.resolve("{\"preparedPrograms\":"+result+"}");
                });
            });
        }};
        schedulePrepare.run();
        return ()->{canceled.set(true);ui.removeCallbacks(schedulePrepare);};
    }

    // Binary layer requests share the session mailbox IDs, but never turn a
    // potentially large genuine frame into generic host JSON. The immutable
    // page snapshot crosses to the same GL owner ahead of its bake.
    boolean startLayer(int id,String action,byte[] packet,java.util.Map<Integer,PlayerGraphics.Page> pages){
        if(PlayerGpu.projectLayerVersion()<1||!("egret.layerBake".equals(action)||"egret.layerRelease".equals(action)||"egret.layerReady".equals(action)))return false;
        boolean bake="egret.layerBake".equals(action),ready="egret.layerReady".equals(action);
        if(packet==null||packet.length<(bake?48:16)||packet.length>WorldProjectPacket.LAYER_WIRE_LIMIT||(!bake&&packet.length!=16))return false;
        if(ready&&(packet[0]!=76||packet[1]!=82||packet[2]!=68||packet[3]!=49||packet[4]!=16))return false;
        final int requested=epoch;return hostServices.startLayer(id,packet,(bytes,reply)->beginLayer(requested,bake,ready,bytes,pages,reply));
    }
    private Runnable beginLayer(int requested,boolean bake,boolean ready,byte[] packet,java.util.Map<Integer,PlayerGraphics.Page> pages,ProjectHostServices.Reply reply){
        if(!layerSession){layerSession=true;layerReadyEpoch=epoch;}
        java.util.concurrent.atomic.AtomicBoolean canceled=new java.util.concurrent.atomic.AtomicBoolean();
        long deadline=SystemClock.elapsedRealtime()+30000;
        Runnable scheduleLayer=new Runnable(){@Override public void run(){
            if(canceled.get())return;
            if(ending||surface==null||requested!=epoch){reply.reject("Native retained layer context retired");return;}
            if(!foreground||!gpuReady){
                if(SystemClock.elapsedRealtime()>=deadline){reply.reject("Native retained layer owner unavailable");return;}
                ui.postDelayed(this,16);return;
            }
            // Do not optimistically publish or cancel an operation once its
            // native owner has received it. Closing retires the entire epoch.
            surface.queueEvent(()->{
                if(canceled.get())return;
                int result=requested==epoch?(ready?graphics.layerReady():graphics.layerCommand(bake,packet,pages)):-1;
                ui.post(()->{
                    if(canceled.get())return;
                    if(result!=0||requested!=epoch||ending||!foreground)reply.reject("Native retained layer operation refused or retired");
                    else reply.resolve("{\"epoch\":"+requested+"}");
                });
            });
        }};
        scheduleLayer.run();return ()->{canceled.set(true);ui.removeCallbacks(scheduleLayer);};
    }
    private void prepareLayerPresentation(){
        if(!layerSession||!scriptReady||!gpuReady||!foreground||ending||layerReadyEpoch==epoch||layerRecoveryRequested==epoch)return;
        final int requested=epoch;layerRecoveryRequested=requested;
        scripts.invoke("Promise.resolve(EgretPlayerProject.restoreLayers("+requested+"))"
            +".then(()=>EgretNativePlayer.layerRecoveryReady("+requested+",true),"
            +"()=>EgretNativePlayer.layerRecoveryReady("+requested+",false))");
    }
    void layerRecoveryReady(int token,boolean success){
        if(ending||token!=epoch||layerRecoveryRequested!=token)return;
        layerRecoveryRequested=-1;
        if(!success){reportFailure("Native retained layer recovery failed");return;}
        layerReadyEpoch=token;schedule();
    }
    int windowControlsVersion(){
        return project!=null&&project.nativeWindowControls&&activity instanceof StandaloneWindowOwner&&android.os.Build.VERSION.SDK_INT>=30?1:0;
    }

    /** Window bars and full reopen belong to an opted-in standalone Activity. */
    @android.annotation.TargetApi(30)
    private Runnable windowControl(String json,ProjectHostServices.Reply reply){
        if(windowControlsVersion()!=1||ending){reply.reject("Native standalone window controls unavailable");return null;}
        final String action;
        try{Object value=new JSONObject(json).get("action");if(!(value instanceof String))throw new JSONException("Expected action");action=(String)value;}
        catch(JSONException failure){reply.reject("Invalid window action");return null;}
        if("reload".equals(action)){
            // The Activity recreates only after the current scene/save and renderer close.
            // First the actual VM must consume the acceptance, or teardown could retire it.
            reply.resolveWhenTaken("{\"accepted\":true}",()->{if(!ending)((StandaloneWindowOwner)activity).requestGameReopen();});return null;
        }
        if("focus".equals(action)){
            surface.setFocusableInTouchMode(true);boolean focused=surface.requestFocus();
            reply.resolve("{\"focused\":"+(focused&&surface.hasFocus())+"}");return null;
        }
        if(!"status".equals(action)&&!"toggle".equals(action)){reply.reject("Unknown native window action");return null;}
        final android.view.View decor=activity.getWindow().getDecorView();
        final int bars=android.view.WindowInsets.Type.statusBars()|android.view.WindowInsets.Type.navigationBars();
        final long deadline=SystemClock.elapsedRealtime()+2500;
        java.util.concurrent.atomic.AtomicBoolean canceled=new java.util.concurrent.atomic.AtomicBoolean();
        Runnable observe=new Runnable(){Boolean desired=null;@Override public void run(){
            if(canceled.get())return;
            if(ending||activity.isFinishing()||activity.isDestroyed()){reply.reject("Native window retired");return;}
            android.view.WindowInsets current=decor.getRootWindowInsets();
            if(current==null){if(SystemClock.elapsedRealtime()>=deadline)reply.reject("Window insets unavailable");else ui.postDelayed(this,16);return;}
            boolean full=!current.isVisible(android.view.WindowInsets.Type.statusBars())&&!current.isVisible(android.view.WindowInsets.Type.navigationBars());
            if("toggle".equals(action)&&desired==null){
                android.view.WindowInsetsController controller=decor.getWindowInsetsController();
                if(controller==null){reply.reject("Window insets controller unavailable");return;}
                desired=!full;
                if(desired){controller.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);controller.hide(bars);}
                else controller.show(bars);
                ui.postDelayed(this,16);return;
            }
            if(desired==null||desired==full||SystemClock.elapsedRealtime()>=deadline){
                reply.resolve("{\"fullscreen\":"+full+",\"matched\":"+(desired==null||desired==full)+"}");
            }else ui.postDelayed(this,16);
        }};
        observe.run();return ()->{canceled.set(true);ui.removeCallbacks(observe);};
    }

    @Override public void onWindowFocusChanged(boolean focused){
        super.onWindowFocusChanged(focused);
        if(!focused&&controls!=null)controls.cancelKeys();
    }

    void started() {
        if (ending || scriptReady) return;
        scriptReady = true;
        scripts.invoke(foreground ? "EgretPlayerProject.resume()" : "EgretPlayerProject.pause()");
        prepareLayerPresentation();schedule();
    }

    void surfaceReady(int token) {
        if (ending || token != epoch || surfacePaused) return;
        // Even a same-context replacement may have discarded the prior window buffer.
        invalidatePresentation();
        if(displayPolicy!=null)displayPolicy.surfaceReady();
        if (contextAtLastReady != graphics.contexts) {
            framePacer.reset();
            // Invalidate an outstanding JS or native callback when a context is
            // replaced outside Activity lifecycle (e.g. the window loses EGL).
            if (contextAtLastReady != 0) {
                epoch++;layerReadyEpoch=layerRecoveryRequested=-1;
                if (scripts != null) scripts.discardGeometryBatches();
                acknowledgedFrame = -1;
                rejectedWorldFrame = null;
                busy = false;
                requestedViewport = null;
                // What only the old context had comes from the game again, before the next frame is asked for.
                if (scripts != null && scriptReady && scripts.pages.hasReleasedPixels()) scripts.invoke("EgretPlayerProject.restorePages()");
                if (benchmark != null) {
                    try { benchmark.newContext(); }
                    catch (IOException error) { fail(error.getMessage()); return; }
                }
            }
            contextAtLastReady = graphics.contexts;
        }
        gpuReady = true;
        prepareLayerPresentation();schedule();
    }

    private void schedule() {
        if (!isPlaying() || !gpuReady || (layerSession&&layerReadyEpoch!=epoch) || busy || scheduled || (benchmark != null && !benchmark.active())
                || !viewportReady()) return;
        scheduled = true;
        Choreographer.getInstance().postFrameCallback(tick);
    }

    private void tick(long vsyncNs) {
        scheduled = false;
        if (!isPlaying() || !gpuReady || (layerSession&&layerReadyEpoch!=epoch) || busy || !viewportReady()) return;
        // Benchmark playback keeps its original deterministic cadence.
        if(displayPolicy!=null){
            displayPolicy.update();
            if(!framePacer.admit(vsyncNs)){schedule();return;}
            worldFrameStatus=framePacer.worldFrameStatus();
        }
        requestedViewport = usesDynamicViewport() ? viewport : null;
        busy = true;
        if (benchmark != null && benchmark.redrawTerminal(this)) return;
        double elapsedMs = benchmark != null ? benchmark.elapsedMs() :
            (elapsedNs + SystemClock.elapsedRealtimeNanos() - foregroundStartNs) / 1000000.0;
        issuedFrameStartNs = adaptiveFrames()?SystemClock.elapsedRealtimeNanos():0;
        timing.begin();
        long base = benchmark != null && benchmark.needsFullFrame() ? -1 : acknowledgedFrame;
        scripts.frame(epoch, elapsedMs, base, -1);
    }

    void enqueue(PlayerGraphics.Frame frame, long generationNs, long transferNs) {
        if (!isPlaying() || !gpuReady || !busy || frame.epoch != epoch) return;
        if (rejectedWorldFrame != null) {
            java.nio.ByteBuffer header = frame.packet.view();
            java.nio.ByteBuffer rejected = rejectedWorldFrame.packet.view();
            if (!WorldProjectPacket.recovers(rejected, header)) {
                fail("World3D retry must supply the same complete frame");
                return;
            }
            // Preserve the texture snapshot paired with the rejected draw, even if input changed a page meanwhile.
            frame = new PlayerGraphics.Frame(epoch, frame.packet, rejectedWorldFrame.pages, frame.geometryBatches, rejectedWorldFrame.viewport);
            rejectedWorldFrame = null;
        }
        if (usesDynamicViewport()) {
            long surfaceSize = graphics.surfaceDimensions();
            if (!ProjectViewport.accepts(frame.viewport, viewport, PlayerGraphics.surfaceWidth(surfaceSize), PlayerGraphics.surfaceHeight(surfaceSize))) {
                staleViewportFrame(frame, viewport, PlayerGraphics.surfaceWidth(surfaceSize), PlayerGraphics.surfaceHeight(surfaceSize));
                return;
            }
        }
        if (benchmark != null) {
            try { benchmark.enqueued(frame); }
            catch (IOException error) { fail(error.getMessage()); return; }
        }
        if(adaptiveFrames() && !layerSession){
            PlayerGraphics.SurfaceStamp stamp=graphics.surfaceStamp();
            if(canKeepPresentation(frame,stamp)){
                // Capture and audio ticks already ran. Confirm the logical capture,
                // but only a real native draw ever advances the GPU delta base.
                if(project.dynamicViewport)
                    scripts.invoke("EgretPlayerProject.confirmFrame("+Integer.toUnsignedLong(frame.id())+","+frame.epoch+")");
                frame.packet.retire();
                retainedFrameSkips++;
                requestedViewport=null;busy=false;
                framePacer.unchanged();displayPolicy.update();
                schedule();return;
            }
            pendingPresentation=frame;pendingPresentationStamp=stamp;
        }
        timing.script(generationNs, transferNs);
        timing.enqueued();
        graphics.enqueue(frame);
        surface.requestRender();
    }

    private boolean canKeepPresentation(PlayerGraphics.Frame frame,PlayerGraphics.SurfaceStamp stamp){
        PlayerGraphics.Frame prior=lastPresentation;
        return ready&&graphics.contexts==contextAtLastReady&&stamp.dimensions!=0&&prior!=null&&
            PlayerStaticFrame.matchesOwnership(lastPresentationStamp,stamp,prior.viewport,frame.viewport,prior.pages,frame.pages,
                prior.epoch,frame.epoch,frame.geometryBatches.length)&&PlayerStaticFrame.sameOpaqueViews(prior.packet.view(), frame.packet.view());
    }
    private void invalidatePresentation(){
        pendingPresentation=lastPresentation=null;pendingPresentationStamp=lastPresentationStamp=null;
    }

    void surfaceBufferInvalidated(int token){
        if(token!=epoch||ending)return;
        invalidatePresentation();
        schedule();
    }

    /** Retire only an unsubmitted capture; retain the confirmed native owner/epoch. */
    void staleViewportFrame(PlayerGraphics.Frame frame, ProjectViewport measured, int width, int height) {
        if (frame.epoch != epoch || !isPlaying() || !busy) return;
        if (!usesDynamicViewport() || frame.viewport == null || frame.viewport != requestedViewport) {
            fail("Invalid capture ownership during viewport retirement");
            return;
        }
        try {
            lastViewportRetirement = new JSONObject().put("frameId", Integer.toUnsignedLong(frame.id()))
                .put("epoch", frame.epoch).put("capturedRevision", frame.viewport.revision)
                .put("capturedWidth", frame.viewport.width).put("capturedHeight", frame.viewport.height)
                .put("measuredRevision", measured == null ? 0 : measured.revision)
                .put("measuredWidth", measured == null ? 0 : measured.width)
                .put("measuredHeight", measured == null ? 0 : measured.height)
                .put("surfaceWidth", width).put("surfaceHeight", height);
        } catch (JSONException error) { fail(error.toString()); return; }
        viewportRetiredFrames++;
        invalidatePresentation();framePacer.discard();
        rejectedWorldFrame = null;
        requestedViewport = null;
        busy = false;
        timing.discontinuity();
        // Both script hosts serialize this exact retirement before the next
        // frame request. Never acknowledge a draw that did not reach the GL owner.
        scripts.invoke("if(!EgretPlayerProject.retireViewportFrame(" + Integer.toUnsignedLong(frame.id()) + "," + frame.epoch
            + "))throw Error('Android stale viewport capture was not retired')");
        schedule(); // Wait until UI measurement and GL dimensions agree again.
    }

    /** The card had no memory for a page of this frame. The game gives way, and the next frame does with less. */
    void pageRefused(PlayerGraphics.Frame frame, int page) {
        if (frame.epoch != epoch || !isPlaying() || !busy) return;
        if (++refusedPages > 16) { fail("The graphics card has no memory for the pictures of one frame"); return; }
        invalidatePresentation();framePacer.discard();
        rejectedWorldFrame = null;
        requestedViewport = null;
        busy = false;
        timing.discontinuity();
        scripts.invoke("EgretPlayerProject.pageRefused(" + page + "," + Integer.toUnsignedLong(frame.id()) + "," + frame.epoch + ")");
        schedule();
    }

    private void memoryPressure(String level) {
        if (!ending && scripts != null && scriptReady)
            scripts.invoke("EgretPlayerProject.memoryPressure && EgretPlayerProject.memoryPressure('" + level + "')");
    }
    /** A recording has the pixels of all pages, so the player keeps them then. */
    boolean keepsPagePixels() { return benchmark != null; }

    void missingWorldBase(PlayerGraphics.Frame rejected) {
        if (rejected.epoch != epoch || !isPlaying() || !busy) return;
        if (acknowledgedFrame < 0) { fail("World3D recovery requires a complete frame"); return; }
        acknowledgedFrame = -1;
        invalidatePresentation();framePacer.discard();
        rejectedWorldFrame = rejected;
        // Reissue this logical frame without advancing simulation or sampling the scene twice.
        scripts.frame(epoch, 0, -1, Integer.toUnsignedLong(rejected.id()));
    }

    void deferredLayerFrame(int token){
        if(token!=epoch||!isPlaying()||!busy||!layerSession)return;
        framePacer.discard();
        busy=false;
        requestedViewport=null;
        schedule();
    }

    void drawn(PlayerGraphics.Frame submitted, PlayerGraphics.SurfaceStamp drawnStamp) {
        int token = submitted.epoch;
        if (token != epoch || !isPlaying() || !busy) return;
        int frameId = submitted.id();
        busy = false;
        requestedViewport = null;
        PlayerGraphics.Frame previous = lastPresentation;
        if(adaptiveFrames()){
            PlayerGraphics.Frame rendered=pendingPresentation;
            if(rendered==submitted&&pendingPresentationStamp==drawnStamp&&drawnStamp==graphics.surfaceStamp()&&
                !layerSession&&PlayerStaticFrame.opaqueView(rendered.packet.view())){
                lastPresentation=rendered;lastPresentationStamp=drawnStamp;
            }else {lastPresentation=null;lastPresentationStamp=null;}
            pendingPresentation=null;pendingPresentationStamp=null;
            if(issuedFrameStartNs!=0)framePacer.complete(SystemClock.elapsedRealtimeNanos()-issuedFrameStartNs);
            displayPolicy.update();
        }
        // GL finished its borrow before posting this acknowledgement. Only a
        // retained presentation can still compare these bytes on the UI thread.
        if (previous != null && previous != lastPresentation) previous.packet.retire();
        if (submitted != lastPresentation) submitted.packet.retire();
        timing.submitted();
        if (benchmark != null) {
            try { benchmark.drawn(this); }
            catch (IOException | RuntimeException error) { fail(error.toString()); return; }
        }
        // At most one frame is in flight. Only a successful draw in this epoch can be a delta base.
        acknowledgedFrame = Integer.toUnsignedLong(frameId);
        if ((project.dynamicViewport||layerSession) && scripts != null)
            scripts.invoke("EgretPlayerProject.confirmFrame(" + acknowledgedFrame + "," + token + ")");
        lastFrameId = frameId;
        refusedPages = 0;
        frames++;
        if (!ready) {
            timing.firstDraw();
            ready = true;
            ui.removeCallbacks(startupTimeout);
            listener.onReady();
        }
        schedule();
    }

    void input(JSONObject event) { if (benchmark == null && isPlaying()) scripts.invoke("EgretPlayerProject.input(" + event + ")"); }
    void editor(String initial) { if (isPlaying()) controls.edit(initial == null ? "" : initial); }
    void sound(byte[] bytes) { audio.play(bytes); }
    void projectState(String json) { if (!closed) listener.onState(json); }
    void reportFailure(String reason) { ui.post(() -> fail(reason)); }

    private void fail(String reason) {
        if (ending) return;
        try { notifyError(reason); } finally { close(); }
    }

    private void notifyError(String message) {
        lastError = log.failure(message);
        listener.onError(lastError);
    }

    void scriptProcessLost() {
        if (closed) return;
        if (ending) finishClose(null, "Script process exited during project teardown");
        else fail("Android WebView script process exited");
    }

    /** Dispose once. onClosed reports completion of the asynchronous project close. */
    @Override public void close() {
        mainThread();
        if (ending) return;
        ending = true;
        if(displayPolicy!=null)displayPolicy.stop();
        invalidatePresentation();
        back.clear();
        hostServices.close();
        if (senses != null) senses.close();
        music.stop();
        portableAudio.close();
        wanted = false;
        if (saves == null) { closeScripts(); return; }
        // Retire admission immediately. A save that already entered may finish
        // its atomic commit without the UI thread waiting on a filesystem lock.
        drainingSaves = true;
        saves.closeWhenIdle(() -> {
            if (Looper.myLooper() == Looper.getMainLooper()) closeScripts();
            else ui.post(this::closeScripts);
        });
    }

    private void closeScripts() {
        drainingSaves = false;
        if (foreground) deactivate();
        else { cancelFrame(); stopSurface(); audio.stop(); }
        if (closeAfterSaves != null) {
            Runnable done = closeAfterSaves;
            closeAfterSaves = null;
            done.run();
            return;
        }
        if (scripts != null && scripts.requestClose()) ui.postDelayed(closeTimeout, 10000);
        else finishClose(null, null);
    }

    void finishClose(String receipt, String error) {
        if (!ending || closed) return;
        if (drainingSaves) {
            // A VM can exit while a bridge call is finishing independently.
            final String pendingError = error;
            if (closeAfterSaves == null) closeAfterSaves = () -> finishClose(receipt, pendingError);
            return;
        }
        ui.removeCallbacks(closeTimeout);
        if (benchmark != null) {
            final String sessionError = error;
            if (benchmark.releaseOrWait(() -> finishClose(receipt, sessionError))) return;
        }
        closed = true;
        activity.getApplicationContext().unregisterComponentCallbacks(memory);
        if (scripts != null) { scripts.destroy(); scripts.shaders.close(); scripts = null; }
        if (surface != null) removeView(surface);
        if (receipt != null) {
            try { projectClose = new JSONTokener(receipt).nextValue(); }
            catch (JSONException e) { error = "Invalid project close receipt: " + e; }
        }
        try { if (error != null) notifyError(error); }
        finally { listener.onClosed(); }
    }

    /** Enable bounded frame timing for an explicit measurement run. */
    public void setTimingEnabled(boolean enabled) {
        mainThread();
        timing.setEnabled(enabled && (benchmark == null || !benchmark.captures()));
    }

    void vmCache(JSONObject report) { codeCacheStats = report; }
    void vmDetails(String version, boolean intl) { vmVersion = version; vmIntl = intl; }

    /** A new snapshot of observed session counters. A draw records CPU submission. */
    public JSONObject getDiagnostics() {
        mainThread();
        try {
            long[] instance = graphics == null ? null : graphics.sampledWorldInstanceStats;
            JSONObject instanceMetrics = new JSONObject()
                .put("residentGpuBytes", instance == null ? -1 : instance[0])
                .put("uploadedBytes", instance == null ? -1 : instance[1])
                .put("copiedGpuBytes", instance == null ? -1 : instance[2])
                .put("instancedDrawCalls", instance == null ? -1 : instance[3])
                .put("worldDrawCalls", instance == null ? -1 : instance[4])
                .put("worldTriangles", instance == null ? -1 : instance[5])
                .put("instancedTriangles", instance == null ? -1 : instance[6])
                .put("instanceSectionWireBytes", instance == null ? -1 : instance[7])
                .put("sampledFrameId", instance == null ? -1 : instance[8])
                .put("generationSampledUploadedBytes", instance == null ? -1 : instance[9])
                .put("generationSampledCopiedGpuBytes", instance == null ? -1 : instance[10])
                .put("generationSampledInstancedDrawCalls", instance == null ? -1 : instance[11])
                .put("generationSampledWorldDrawCalls", instance == null ? -1 : instance[12])
                .put("generationSampledWorldTriangles", instance == null ? -1 : instance[13])
                .put("generationSampledInstancedTriangles", instance == null ? -1 : instance[14])
                .put("generationSampledInstanceSectionWireBytes", instance == null ? -1 : instance[15])
                .put("generationSampledFrames", instance == null ? -1 : instance[16]);
            long[] resources=graphics==null?null:graphics.sampledWorldResourceStats;
            JSONObject resourceMetrics=new JSONObject();
            String[] keys={"committedGeometryBytes","retainedCpuGeometryBytes","liveAssemblyCpuBytes","logicalTexturePayloadBytes","worldWidth","worldHeight","hudWidth","hudHeight"};
            for(int i=0;i<keys.length;i++)resourceMetrics.put(keys[i],resources==null?-1:resources[i]);
            long surfaceSize=graphics==null?0:graphics.surfaceDimensions();
            return new JSONObject().put("ready", ready).put("foreground", foreground).put("closed", closed)
                .put("benchmark", benchmark == null ? null : benchmark.diagnostics())
                .put("lastError", lastError).put("nativeFrameRate", project==null?0:project.nativeFrameRate).put("scriptHost", benchmark != null && benchmark.replays() ? "native-replay" : BundledScripts.PROFILE).put("vmVersion", vmVersion).put("intl", vmIntl).put("codeCache", codeCacheStats)
                .put("music", music.snapshot()).put("portableAudio", portableAudio.snapshot()).put("timing", timing.snapshot()).put("frames", frames).put("lastFrameId", lastFrameId).put("contexts", graphics == null ? 0 : graphics.contexts)
                .put("androidAdaptiveFrames", project!=null&&project.adaptiveFrames)
                .put("effectiveFrameRate",framePacer==null?0:framePacer.targetRate())
                .put("framePacerSwitches",framePacer==null?0:framePacer.switches())
                .put("thermalStatus",framePacer==null?-1:framePacer.thermalStatus())
                .put("effectiveThermalClass",framePacer==null?0:framePacer.effectiveThermalClass())
                .put("surfaceFrameRateHint",displayPolicy==null?-1:displayPolicy.hint())
                .put("surfaceFrameRateHintAccepted",displayPolicy!=null&&displayPolicy.hintAccepted())
                .put("retainedFrameSkips",retainedFrameSkips)
                .put("viewportRevision", viewport == null ? 0 : viewport.revision)
                .put("viewportPixelWidth",viewport==null?0:viewport.width).put("viewportPixelHeight",viewport==null?0:viewport.height)
                .put("surfaceWidth",PlayerGraphics.surfaceWidth(surfaceSize)).put("surfaceHeight",PlayerGraphics.surfaceHeight(surfaceSize))
                .put("canvasTransport",scripts==null?JSONObject.NULL:new JSONObject(scripts.raster.canvasDiagnostics()))
                .put("pageTransport",scripts==null?JSONObject.NULL:new JSONObject(scripts.pages.publicationDiagnostics()))
                .put("worldResourceStats",resourceMetrics)
                .put("worldResourceSampleFrameId",resources==null?-1:resources[8])
                .put("viewportRetiredFrames", viewportRetiredFrames).put("lastViewportRetirement", lastViewportRetirement)
                .put("uploads", graphics == null ? 0 : graphics.uploads).put("releases", graphics == null ? 0 : graphics.releases)
                .put("replacedPages", graphics == null ? 0 : graphics.replacedPages)
                .put("residentPages", graphics == null ? 0 : graphics.residentPages)
                .put("geometryBatchPackets", scripts == null ? 0 : scripts.geometryBatchPackets)
                .put("geometryBatchBridgeBytes", scripts == null ? 0 : scripts.geometryBatchBridgeBytes)
                .put("largestGeometryBatchBytes", scripts == null ? 0 : scripts.largestGeometryBatchBytes)
                .put("streamedDraws", scripts == null ? 0 : scripts.streamedDraws)
                .put("streamedDrawBridgeBytes", scripts == null ? 0 : scripts.streamedDrawBridgeBytes)
                .put("largestStreamedDrawBytes", scripts == null ? 0 : scripts.largestStreamedDrawBytes)
                .put("sampledWorldGeometryBytes", graphics == null ? 0 : graphics.sampledWorldGeometryBytes)
                .put("worldInstancing", instanceMetrics)
                .put("abandoned", graphics == null ? 0 : graphics.abandoned).put("audioStarts", audio.starts)
                .put("audioReleases", audio.releases).put("activeSounds", audio.active())
                .put("inputEvents", controls == null ? 0 : controls.events).put("editorOpens", controls == null ? 0 : controls.edits)
                .put("projectClose", projectClose);
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }
}
