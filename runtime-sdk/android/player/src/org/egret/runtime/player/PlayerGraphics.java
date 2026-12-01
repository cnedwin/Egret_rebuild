// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.opengl.EGL14;
import android.opengl.EGLContext;
import android.opengl.GLSurfaceView;
import android.util.Base64;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import javax.microedition.khronos.egl.EGL10;
import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.egl.EGLDisplay;
import javax.microedition.khronos.opengles.GL10;

final class PlayerGraphics implements GLSurfaceView.Renderer, GLSurfaceView.EGLContextFactory {
    static final int MAX_QUADS = 4096, QUAD_BYTES = 64, ATLAS_BYTES = 24;
    static final int MAX_FRAME_BYTES = 24 + MAX_QUADS * (QUAD_BYTES + ATLAS_BYTES);
    private static final int MAX_PAGE_BYTES = 64 << 20, MAX_RESIDENT_BYTES = 256 << 20;
    private final EgretPlayerView owner;
    private final AtomicReference<Frame> pending = new AtomicReference<>();
    private long handle;
    private EGLContext context;
    private ByteBuffer commands;
    private Map<Integer, Page> uploaded = Collections.emptyMap();
    // A published page can have both sRGB color and linear material mip chains.
    private final Page[] worldViews = new Page[256];
    private final Page[] dataViews = new Page[256];
    private final java.util.function.IntConsumer prepareWorldView = id -> prepareWorldView(id, false);
    private final java.util.function.IntConsumer prepareDataView = id -> prepareWorldView(id, true);
    private int width, height;
    // Publish one immutable physical size across the GL/UI boundary, not a
    // torn pair of dimensions. Zero means no measured live GL surface.
    // Object identity also changes when a same-size buffer is replaced or Android redraws
    // without a game packet. A logically equal frame cannot then retain that old buffer.
    static final class SurfaceStamp {
        final long dimensions;
        SurfaceStamp(long dimensions){this.dimensions=dimensions;}
    }
    private volatile SurfaceStamp surfaceStamp=new SurfaceStamp(0);
    SurfaceStamp surfaceStamp(){return surfaceStamp;}
    long surfaceDimensions() { return surfaceStamp.dimensions; }
    static int surfaceWidth(long packed) { return (int)(packed >>> 32); }
    static int surfaceHeight(long packed) { return (int)packed; }
    boolean viewportReady(ProjectViewport viewport) {
        long packed = surfaceDimensions();
        return ProjectViewport.ready(viewport, surfaceWidth(packed), surfaceHeight(packed));
    }
    private boolean worldInstanceStatsSupported;
    private int projectFrameVersion,projectClipVersion,projectTintVersion;
    private int worldComposableVersion;
    private boolean projectLayerSupported;
    private int projectLayerVersion,projectSrgbBlendVersion;
    private static final long[] RETIRED_INSTANCE_STATS = {0,0,0,0,0,0,0,0,-1,0,0,0,0,0,0,0,0};
    private final long[] worldInstanceTotals = new long[8];
    // Immutable JNI result, published atomically to the UI diagnostics reader.
    volatile long[] sampledWorldInstanceStats;
    volatile long[] sampledWorldResourceStats;
    private int resourceSamplingCountdown;
    // Last explicitly sampled vertex/index payload, excluding driver and texture allocations.
    volatile long sampledWorldGeometryBytes = -1;
    volatile int contexts, uploads, releases, abandoned, replacedPages, residentPages;

    PlayerGraphics(EgretPlayerView owner) { this.owner = owner; }

    // Must be called through GLSurfaceView.queueEvent with the current EGL owner.
    int prepareWorldPrograms(byte[] catalog){
        if(handle==0 || context==null || !context.equals(EGL14.eglGetCurrentContext()))return -1;
        ByteBuffer buffer=ByteBuffer.allocateDirect(catalog.length);buffer.put(catalog).flip();
        return PlayerGpu.prepareWorldPrograms(handle,buffer);
    }

    // Called on the actual GL owner before the layer bake or ordinary frame.
    int layerReady(){return projectLayerSupported&&handle!=0&&context!=null&&context.equals(EGL14.eglGetCurrentContext())?0:-1;}
    int layerCommand(boolean bake,byte[] packet,Map<Integer,Page> pages){
        if(!projectLayerSupported||handle==0||context==null||!context.equals(EGL14.eglGetCurrentContext()))return -1;
        try{
            if(bake)syncPages(pages);
            ByteBuffer bytes=ByteBuffer.allocateDirect(packet.length);bytes.put(packet).flip();
            return PlayerGpu.layerCommand(handle,bytes,bake);
        }catch(RuntimeException|LinkageError refused){return -1;}
    }
    private void syncPages(Map<Integer,Page> pages){
        if(uploaded==pages)return;
        Map<Integer,Page> live=new HashMap<>(uploaded);
        boolean complete=false;
        try{
            for(int id:uploaded.keySet())if(!pages.containsKey(id)){
                check(PlayerGpu.release(handle,id),"release",id);live.remove(id);
                worldViews[id]=dataViews[id]=null;releases++;residentPages--;
            }
            for(Map.Entry<Integer,Page> entry:pages.entrySet()){
                int id=entry.getKey();Page page=entry.getValue();
                if(page==live.get(id))continue;
                check(page.etc2Roles==0?PlayerGpu.upload(handle,id,page.width,page.height,page.data):PlayerGpu.uploadEtc2(handle,id,page.data),"upload",id);
                worldViews[id]=dataViews[id]=null;
                if(live.put(id,page)!=null)replacedPages++;else residentPages++;
                uploads++;
            }
            complete=true;
        }finally{
            // A layer source upload can be refused without taking down the
            // game. Keep accepted page operations coherent for the next retry.
            uploaded=complete?pages:Collections.unmodifiableMap(live);
        }
    }
    // Snapshots share immutable pages. A frame always retains the page versions present
    // when its bytes crossed the bridge, even if a later input edits a texture.
    static final class Pages {
        private Map<Integer, Page> current = Collections.emptyMap();
        private int size;
        private boolean retired;
        private volatile long legacyRgbaPublications,legacyRgbaBytes,legacyRgbaNanos,
            binaryRgbaPublications,binaryRgbaBytes,binaryRgbaNanos;

        synchronized void publish(int id, int width, int height, String encoded) {
            if (retired) return;
            long length = (long) width * height * 4;
            if (id < 1 || id > 255 || width < 1 || width > 16384 || height < 1 || height > 16384
                || length > MAX_PAGE_BYTES || encoded == null || encoded.length() != 4 * ((length + 2) / 3))
                throw new IllegalArgumentException("Invalid RGBA page " + id);
            Page old = current.get(id);
            long nextSize = size + length - (old == null ? 0 : old.chargedBytes);
            if (nextSize > MAX_RESIDENT_BYTES) throw new IllegalArgumentException("Page memory budget exceeded");
            long start=System.nanoTime();
            byte[] bytes = Base64.decode(encoded, Base64.NO_WRAP);
            if (bytes.length != length) throw new IllegalArgumentException("RGBA length mismatch");
            Map<Integer, Page> copy = new HashMap<>(current);
            copy.put(id, new Page(width, height, bytes));
            current = Collections.unmodifiableMap(copy);
            size = (int) nextSize;
            legacyRgbaPublications++;legacyRgbaBytes+=length;legacyRgbaNanos+=System.nanoTime()-start;
        }

        synchronized boolean publishBinary(int id,int width,int height,ByteBuffer source){
            if(retired)return false;
            long length=(long)width*height*4;
            if(id<1||id>255||width<1||width>16384||height<1||height>16384||
                length>MAX_PAGE_BYTES||source==null||!source.isDirect()||source.remaining()!=length)
                throw new IllegalArgumentException("Invalid binary RGBA page "+id);
            Page old=current.get(id);
            long nextSize=size+length-(old==null?0:old.chargedBytes);
            if(nextSize>MAX_RESIDENT_BYTES)throw new IllegalArgumentException("Page memory budget exceeded");
            long start=System.nanoTime();
            // Copy directly into detached native staging storage. Queued frame
            // snapshots still own their previous immutable Page version, and
            // the synchronous callback never retains the borrowed V8 buffer.
            Page replacement=new Page(width,height,source);
            Map<Integer,Page> copy=new HashMap<>(current);copy.put(id,replacement);
            current=Collections.unmodifiableMap(copy);size=(int)nextSize;
            binaryRgbaPublications++;binaryRgbaBytes+=length;binaryRgbaNanos+=System.nanoTime()-start;
            return true;
        }

        String publicationDiagnostics(){
            return "{\"legacyRgbaPublications\":"+legacyRgbaPublications+",\"legacyRgbaBytes\":"+legacyRgbaBytes+
                ",\"legacyRgbaNanos\":"+legacyRgbaNanos+",\"binaryRgbaPublications\":"+binaryRgbaPublications+
                ",\"binaryRgbaBytes\":"+binaryRgbaBytes+",\"binaryRgbaNanos\":"+binaryRgbaNanos+"}";
        }

        synchronized boolean publishEtc2(int id,String encoded) {
            if(retired)return false;
            if(id<1||id>255||encoded==null||encoded.length()>4*((Etc2PagePacket.MAX_BYTES+2)/3))throw new IllegalArgumentException("Invalid ETC2 page slot or size");
            byte[] raw=Base64.decode(encoded,Base64.NO_WRAP);Etc2PagePacket info=Etc2PagePacket.parse(raw);
            Page old=current.get(id);long nextSize=size+(long)info.width*info.height*4-(old==null?0:old.chargedBytes);
            if(nextSize>MAX_RESIDENT_BYTES)throw new IllegalArgumentException("Page memory budget exceeded");
            Map<Integer,Page> copy=new HashMap<>(current);copy.put(id,new Page(info.width,info.height,raw,info.roles));
            current=Collections.unmodifiableMap(copy);size=(int)nextSize;return true;
        }
        synchronized void release(int id) {
            Page old = current.get(id);
            if (old == null) return;
            Map<Integer, Page> copy = new HashMap<>(current);
            copy.remove(id);
            size -= old.chargedBytes;
            current = Collections.unmodifiableMap(copy);
        }

        synchronized Map<Integer, Page> snapshot() { return current; }
        synchronized void close() { retired = true; current = Collections.emptyMap(); size = 0; }
    }

    static final class Page {
        final int width, height,etc2Roles,chargedBytes;
        final ByteBuffer data;
        Page(int width,int height,byte[] bytes){this(width,height,bytes,0);}
        Page(int width,int height,byte[] bytes,int etc2Roles) {
            this.width = width;
            this.height = height;
            this.etc2Roles=etc2Roles;chargedBytes=width*height*4;
            data = ByteBuffer.allocateDirect(bytes.length);
            data.put(bytes).flip();
        }
        Page(int width,int height,ByteBuffer source){
            this.width=width;this.height=height;etc2Roles=0;chargedBytes=width*height*4;
            data=ByteBuffer.allocateDirect(source.remaining());data.put(source.duplicate()).flip();
        }
    }

    static final class Frame {
        final int epoch;
        final byte[] bytes;
        final Map<Integer, Page> pages;
        final byte[][] geometryBatches;
        final ProjectViewport viewport;
        Frame(int epoch, byte[] bytes, Map<Integer, Page> pages) {
            this(epoch, bytes, pages, WorldProjectPacket.Batches.EMPTY);
        }
        Frame(int epoch, byte[] bytes, Map<Integer, Page> pages, byte[][] geometryBatches) {
            this(epoch, bytes, pages, geometryBatches, null);
        }
        Frame(int epoch, byte[] bytes, Map<Integer, Page> pages, byte[][] geometryBatches, ProjectViewport viewport) {
            this.geometryBatches = geometryBatches;
            this.viewport = viewport;
            this.epoch = epoch;
            this.bytes = bytes;
            this.pages = pages;
        }
        int id() {
            if(bytes[0]=='L'&&bytes[1]=='F'&&bytes[2]=='R'&&bytes[3]=='1')return WorldProjectPacket.frameId(bytes);
            return (bytes[4]&255)|(bytes[5]&255)<<8|(bytes[6]&255)<<16|bytes[7]<<24;
        }
    }

    void enqueue(Frame frame) { pending.set(frame); }

    @Override public javax.microedition.khronos.egl.EGLContext createContext(EGL10 egl, EGLDisplay display, EGLConfig config) {
        return egl.eglCreateContext(display, config, EGL10.EGL_NO_CONTEXT, new int[]{0x3098, 3, EGL10.EGL_NONE});
    }

    @Override public void destroyContext(EGL10 egl, EGLDisplay display, javax.microedition.khronos.egl.EGLContext old) {
        // Surface detach or spontaneous loss can precede the Activity's onPause.
        // Retire the Rust allocation on the owner thread even with no EGL context current.
        closeCurrent();
        egl.eglDestroyContext(display, old);
    }

    @Override public void onSurfaceCreated(GL10 unused, EGLConfig config) {
        surfaceStamp = new SurfaceStamp(0);
        if (handle != 0) abandon();
        if (owner.ending) return;
        try {
            context = EGL14.eglGetCurrentContext();
            handle = PlayerGpu.create();
            if (handle == 0) throw new IllegalStateException("Cannot create GLES 3 renderer");
            worldInstanceStatsSupported = PlayerGpu.worldInstancingVersion() >= 1;
            worldComposableVersion = PlayerGpu.worldComposableVersion();
            projectFrameVersion=PlayerGpu.projectFrameVersion();projectClipVersion=PlayerGpu.projectClipVersion();projectTintVersion=PlayerGpu.projectTintVersion();
            projectSrgbBlendVersion=PlayerGpu.projectSrgbBlendVersion();
            projectLayerVersion=PlayerGpu.projectLayerVersion();projectLayerSupported=projectLayerVersion>=1;
            Arrays.fill(worldInstanceTotals, 0);
            resourceSamplingCountdown=0;
            sampledWorldResourceStats=null;
            contexts++;
        } catch (RuntimeException | LinkageError e) { owner.reportFailure(e.toString()); }
    }

    @Override public void onSurfaceChanged(GL10 unused, int width, int height) {
        this.width = width;
        this.height = height;
        surfaceStamp = new SurfaceStamp(handle == 0 ? 0 : ((long)width << 32) | (height & 0xffffffffL));
        int epoch = owner.epoch;
        if (handle != 0) owner.ui.post(() -> owner.surfaceReady(epoch));
    }

    @Override public void onDrawFrame(GL10 unused) {
        Frame frame = pending.getAndSet(null);
        if (frame == null || frame.epoch != owner.epoch || owner.ending || handle == 0) {
            if(owner.adaptiveResourceSampling()&&!owner.ending&&handle!=0){
                // GLSurfaceView can swap after a lifecycle redraw with no queued packet.
                // Invalidate the retained image and ask for a genuine game submission.
                surfaceStamp=new SurfaceStamp(surfaceDimensions());
                int token=owner.epoch;
                owner.ui.post(()->owner.surfaceBufferInvalidated(token));
            }
            return;
        }
        final SurfaceStamp drawnStamp=surfaceStamp;
        // onSurfaceChanged and UI layout publication are independently queued.
        // Refuse an obsolete capture before any page, geometry, or target mutation.
        ProjectViewport measured = owner.measuredViewport();
        if (owner.usesDynamicViewport() && !ProjectViewport.accepts(frame.viewport, measured, width, height)) {
            int drawWidth = width, drawHeight = height;
            owner.ui.post(() -> owner.staleViewportFrame(frame, measured, drawWidth, drawHeight));
            return;
        }
        try {
            // An older native library must refuse a newer replay or live HUD
            // before changing the resident page or geometry generation.
            if(projectFrameVersion<8||projectClipVersion<1||projectTintVersion<1)WorldProjectPacket.requireProjectExtensions(ByteBuffer.wrap(frame.bytes).order(ByteOrder.LITTLE_ENDIAN),projectFrameVersion,projectClipVersion,projectTintVersion);
            if(!projectLayerSupported&&frame.bytes[0]=='L'&&frame.bytes[1]=='F'&&frame.bytes[2]=='R'&&frame.bytes[3]=='1')throw new IllegalArgumentException("Native retained layer profile unavailable");
            if(projectSrgbBlendVersion<1)WorldProjectPacket.requireSrgbBlend(ByteBuffer.wrap(frame.bytes).order(ByteOrder.LITTLE_ENDIAN),0);
            if(projectLayerVersion<2)WorldProjectPacket.requireLayeredHud(ByteBuffer.wrap(frame.bytes).order(ByteOrder.LITTLE_ENDIAN),projectLayerVersion);
            syncPages(frame.pages);
            // Stage bounded packets on this GL thread before the single visible draw.
            for (byte[] batch : frame.geometryBatches) {
                copyCommands(batch);
                check(PlayerGpu.draw(handle, commands, 0, batch.length, width, height), "stage World3D geometry", frame.id());
            }
            copyCommands(frame.bytes);
            WorldProjectPacket.requireAdvancedTransparency(commands,worldComposableVersion);
            WorldProjectPacket.visitTexturePages(commands, prepareWorldView, prepareDataView);
            int status = PlayerGpu.draw(handle, commands, 0, frame.bytes.length, width, height);
            if (status == PlayerGpu.MISSING_WORLD_BASE && WorldProjectPacket.incremental(commands)) {
                owner.ui.post(() -> owner.missingWorldBase(frame));
                return;
            }
            if (status != 0) {
                String operation = status == PlayerGpu.HOOK_COMPILE_FAILED
                    ? "compile trusted GLSL hook catalog (see renderer diagnostics)" : "draw";
                String viewportDetails = frame.viewport == null ? "" : " [viewport revision " + frame.viewport.revision
                    + ", captured " + frame.viewport.width + "x" + frame.viewport.height + ", GL " + width + "x" + height + "]";
                throw new IllegalStateException("GLES " + operation + " failed (" + frame.id() + ", status " + status + ")" + viewportDetails);
            }
            // In an opted-in game sample bounded metadata once per 120 accepted frames.
            // The timing path keeps its existing diagnostic cadence. Neither issues a GL query.
            if(owner.timing.isEnabled()||(owner.adaptiveResourceSampling()&&resourceSamplingCountdown--<=0)){
                long[] resources=PlayerGpu.worldResourceStats(handle);
                if(resources!=null&&resources.length==8){
                    long[] receipt=Arrays.copyOf(resources,9);
                    receipt[8]=Integer.toUnsignedLong(frame.id());
                    sampledWorldResourceStats=receipt;
                }
                resourceSamplingCountdown=119;
            }
            if (owner.timing.isEnabled()) {
                sampledWorldGeometryBytes = PlayerGpu.worldGeometryBytes(handle);
                if (worldInstanceStatsSupported) {
                    // The successful Rust parse already verified this sidecar length.
                    int wire = WorldProjectPacket.isInstanceStream(commands.getInt(0)) ? commands.getInt(172) : 0;
                    long[] sample = PlayerGpu.worldInstanceStats(handle, wire, Integer.toUnsignedLong(frame.id()));
                    if (sample != null && sample.length == 17) {
                        // Sum only explicitly sampled, successfully admitted frames. Saturate the
                        // bounded counters instead of wrapping a long-running diagnostic session.
                        for (int i = 0; i < 7; i++) {
                            worldInstanceTotals[i] = addNonnegative(worldInstanceTotals[i], sample[i + 1]);
                            sample[i + 9] = worldInstanceTotals[i];
                        }
                        worldInstanceTotals[7] = addNonnegative(worldInstanceTotals[7], 1);
                        sample[16] = worldInstanceTotals[7];
                        sampledWorldInstanceStats = sample;
                    }
                    else worldInstanceStatsSupported = false; // An older mismatched library does not block gameplay.
                }
            }
            owner.ui.post(() -> owner.drawn(frame.epoch, frame.id(), drawnStamp));
        } catch (RuntimeException | LinkageError e) { owner.reportFailure(e.toString()); }
    }

    private static long addNonnegative(long previous, long value) {
        return value < 0 || previous > Long.MAX_VALUE - value ? Long.MAX_VALUE : previous + value;
    }

    private void copyCommands(byte[] bytes) {
        if (commands == null || commands.capacity() < bytes.length)
            commands = ByteBuffer.allocateDirect(bytes.length).order(ByteOrder.LITTLE_ENDIAN);
        commands.clear();
        commands.put(bytes).flip();
    }

    private void prepareWorldView(int id, boolean linearData) {
        Page[] views = linearData ? dataViews : worldViews;
        Page page = uploaded.get(id);
        if (page == null) throw new IllegalStateException("Missing World3D texture page " + id);
        if (views[id] == page) return;
        if(page.etc2Roles!=0){if((page.etc2Roles&(linearData?2:1))==0)throw new IllegalStateException("Missing ETC2 world texture role "+id);}
        else check(PlayerGpu.prepareWorldPage(handle, id, page.data, linearData), "prepare World3D texture", id);
        views[id] = page;
    }

    private static void check(int status, String operation, int id) {
        if (status != 0) throw new IllegalStateException("GLES " + operation + " failed (" + id + ", status " + status + ")");
    }

    private void abandon() {
        surfaceStamp = new SurfaceStamp(0);
        PlayerGpu.destroy(handle, false);
        handle = 0;
        abandoned++;
        sampledWorldResourceStats=null;resourceSamplingCountdown=0;
        residentPages = 0;
        sampledWorldGeometryBytes = 0;
        sampledWorldInstanceStats = RETIRED_INSTANCE_STATS;
        Arrays.fill(worldInstanceTotals, 0);
        worldInstanceStatsSupported = false;
        Arrays.fill(worldViews, null);
        Arrays.fill(dataViews, null);
        uploaded = Collections.emptyMap();
    }

    void closeCurrent() {
        surfaceStamp = new SurfaceStamp(0);
        pending.set(null);
        commands = null;
        sampledWorldResourceStats=null;resourceSamplingCountdown=0;
        sampledWorldGeometryBytes = 0;
        sampledWorldInstanceStats = RETIRED_INSTANCE_STATS;
        Arrays.fill(worldInstanceTotals, 0);
        worldInstanceStatsSupported = false;
        if (handle == 0) return;
        if (context == null || EGL14.EGL_NO_CONTEXT.equals(context) || !context.equals(EGL14.eglGetCurrentContext())) {
            abandon();
        } else {
            for (int id : uploaded.keySet()) if (PlayerGpu.release(handle, id) == 0) {
                releases++;
                residentPages--;
            }
            PlayerGpu.destroy(handle, true);
            // Native teardown also owns pages created before a failed batch was committed.
            residentPages = 0;
            handle = 0;
            uploaded = Collections.emptyMap();
        }
        Arrays.fill(worldViews, null);
        Arrays.fill(dataViews, null);
        context = null;
    }
}
