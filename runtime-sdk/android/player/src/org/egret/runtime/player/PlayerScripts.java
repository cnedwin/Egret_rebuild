// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.os.LocaleList;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

final class PlayerScripts extends ScriptSession {
    /** What went wrong, then the calls that led to it. */
    private static final String ERROR_TEXT = "String(e&&e.stack||e)";
    private WebView web;
    private boolean starting;

    PlayerScripts(EgretPlayerView owner, Activity activity, ProjectAssets project) {
        super(owner, project);
        if (activity.getApplicationInfo() != null
                && (activity.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        web = new WebView(activity);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        web.addJavascriptInterface(new Bridge(), "EgretNativePlayer");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                return project.response(request.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) { return true; }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError error) {
                if (r.isForMainFrame()) owner.reportFailure("Cannot open project: " + error.getDescription());
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                destroy();
                owner.scriptProcessLost();
                return true;
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (!project.entry.equals(url) || starting || owner.ending) return;
                starting = true;
                evaluate("window.__egretStartup=Promise.resolve().then(()=>{"
                    + "const p=window.EgretPlayerProject;"
                    + "for(const k of ['start','frame','input','pause','resume','close'])"
                    + "if(!p||typeof p[k]!=='function')throw Error('Missing project method '+k);"
                    + "return p.start()});"
                    + "__egretStartup.then(()=>EgretNativePlayer.started(),e=>EgretNativePlayer.failure(" + ERROR_TEXT + "))");
            }
        });
        // WebView runs trusted bundled scripts and never becomes the visible game surface.
        web.loadUrl(project.entry);
    }

    private void evaluate(String expression) {
        if (web != null) web.evaluateJavascript(expression, null);
    }

    void invoke(String expression) {
        evaluate("try{" + expression + "}catch(e){EgretNativePlayer.failure(" + ERROR_TEXT + ")}");
    }

    void frame(int epoch, double elapsedMs, long previousFrame, long retryId) {
        boolean timed = owner.timing.isEnabled();
        String call = retryId < 0 ? "frame(" + elapsedMs + "," + epoch + "," + previousFrame + ")"
            : "recoverWorldFrame(" + epoch + "," + retryId + ")";
        invoke((timed ? "const begin=performance.now();" : "") + "const v=EgretPlayerProject." + call + ";"
            + (retryId<0?"if(v===null&&EgretPlayerProject.takeDeferredLayerFrame?.()===true){EgretNativePlayer.deferLayerFrame("+epoch+");}else{":"{")
            + (timed ? "const generation=performance.now()-begin;" : "const generation=-1;")
            + "function send(v){let bytes;if(v instanceof ArrayBuffer)bytes=new Int8Array(v);"
            + "else if(ArrayBuffer.isView(v))bytes=new Int8Array(v.buffer,v.byteOffset,v.byteLength);"
            + "else throw Error('Expected a binary command buffer');"
            + "if(bytes.byteLength<24||bytes.byteLength>" + WorldProjectPacket.TEXTURED_LIMIT
            + ")throw Error('Invalid command length');"
            // Android WebView marshals typed arrays element by element. A native-order word
            // view carries the same bits with one quarter as many array elements.
            + "if((bytes.byteOffset%4)===0&&(bytes.byteLength%4)===0){"
            + "const words=new Int32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);"
            + "EgretNativePlayer.commandWords(" + epoch + ",words,generation)"
            + "}else{EgretNativePlayer.commands(" + epoch + ",bytes,generation)}}"
            + "const hdr=ArrayBuffer.isView(v)?new DataView(v.buffer,v.byteOffset,v.byteLength):new DataView(v);"
            + "if(hdr.getUint32(0,true)===" + WorldProjectPacket.STREAM_MAGIC + "||hdr.getUint32(0,true)===" + WorldProjectPacket.EFFECT_STREAM_MAGIC + "||hdr.getUint32(0,true)===" + WorldProjectPacket.INSTANCE_STREAM_MAGIC + "||hdr.getUint32(0,true)===" + WorldProjectPacket.MIXED_STREAM_MAGIC + "||hdr.getUint32(0,true)===" + WorldProjectPacket.COMPOSABLE_STREAM_MAGIC + "){"
            + "const count=hdr.getUint32(168,true),id=hdr.getUint32(4,true);"
            + "if(count>((hdr.getUint32(0,true)==="+WorldProjectPacket.COMPOSABLE_STREAM_MAGIC+"&&(hdr.getUint32(160,true)&4))?"+WorldProjectPacket.MAX_SEGMENT_BATCHES+":"+WorldProjectPacket.MAX_BATCHES+"))throw Error('Invalid batch count');"
            + "for(let i=0;i<count;i++)send(EgretPlayerProject.worldGeometryBatch(" + epoch + ",id,i));}send(v)}");
    }

    // Typed arrays use the device byte order. Rebuild the exact byte slice before the
    // ordinary command handler validates the stage and captures its texture pages.
    static byte[] unpackCommandWords(int[] words) {
        if (words == null || words.length < 24 / Integer.BYTES
                || words.length > WorldProjectPacket.byteLimit(ByteOrder.nativeOrder() == ByteOrder.LITTLE_ENDIAN ? words[0] : Integer.reverseBytes(words[0])) / Integer.BYTES) return null;
        byte[] frame = new byte[words.length * Integer.BYTES];
        ByteBuffer.wrap(frame).order(ByteOrder.nativeOrder()).asIntBuffer().put(words);
        return frame;
    }

    void resumeVm() { if (web != null) web.onResume(); }
    void pauseVm() { if (web != null) web.onPause(); }

    boolean requestClose() {
        if (web == null || !starting) return false;
        web.onResume();
        evaluate("Promise.resolve().then(()=>EgretPlayerProject.close())"
            + ".then(r=>EgretNativePlayer.finished(JSON.stringify(r==null?null:r)),"
            + "e=>EgretNativePlayer.closeFailure(" + ERROR_TEXT + "))");
        return true;
    }

    void destroy() {
        assetReads.close();
        raster.close();
        pages.close();
        if (web != null) {
            web.removeJavascriptInterface("EgretNativePlayer");
            web.stopLoading();
            web.destroy();
            web = null;
        }
    }

    // WebView calls these methods on its dedicated Java bridge thread. No method
    // waits for the UI thread, which can be blocked waiting for the JavaScript call.
    final class Bridge {
        @JavascriptInterface public void page(int id, int width, int height, String rgba) {
            try { pages.publish(id, width, height, rgba); }
            catch (RuntimeException e) { owner.reportFailure("Cannot publish project page: " + e); }
        }
        @JavascriptInterface public int worldCompressedEtc2Version(){return PlayerGpu.worldCompressedEtc2Version();}
        @JavascriptInterface public int worldTextureResidencyVersion(){return PlayerGpu.worldCompressedEtc2Version()==1?1:0;}
        @JavascriptInterface public boolean pageEtc2Level(int id,int first){return pages.selectEtc2Level(id,first);}
        @JavascriptInterface public boolean pageEtc2(int id,String packet){
            if(PlayerGpu.worldCompressedEtc2Version()<1)return false;
            try{return pages.publishEtc2(id,packet);}catch(RuntimeException refused){return false;}
        }
        @JavascriptInterface public int projectFrameVersion() { return PlayerGpu.projectFrameVersion(); }
    @JavascriptInterface public int projectMaskVersion() { return PlayerGpu.projectMaskVersion(); }
        @JavascriptInterface public int projectClipVersion() { return PlayerGpu.projectClipVersion(); }
        @JavascriptInterface public int projectTintVersion() { return PlayerGpu.projectTintVersion(); }
        @JavascriptInterface public int projectShaderVersion() { return PlayerGpu.projectShaderVersion(); }
        @JavascriptInterface public String shader2dLanguage() { return "glsl"; }
        @JavascriptInterface public boolean shader2d(int number, String description) { return shaders.register(number, description); }
        @JavascriptInterface public int shader2dState(int number, int blend) { return shaders.state(number, blend); }
        @JavascriptInterface public String shader2dLog(int number) { return shaders.log(number); }
        @JavascriptInterface public void releaseShader2d(int number) { shaders.release(number); }
        @JavascriptInterface public int projectSrgbBlendVersion(){return PlayerGpu.projectSrgbBlendVersion();}
        @JavascriptInterface public int projectLayerVersion(){return PlayerGpu.projectLayerVersion();}
        @JavascriptInterface public int projectLayerTransport(){return 1;}
        @JavascriptInterface public boolean hostStartLayer(int id,String action,String encoded){
            if(encoded==null||encoded.length()>((WorldProjectPacket.LAYER_WIRE_LIMIT+2)/3)*4)return false;
            try{return owner.startLayer(id,action,android.util.Base64.decode(encoded,android.util.Base64.NO_WRAP),pages.snapshot());}
            catch(IllegalArgumentException invalid){return false;}
        }
        @JavascriptInterface public void deferLayerFrame(int token){owner.ui.post(()->owner.deferredLayerFrame(token));}
        @JavascriptInterface public void layerRecoveryReady(int token,boolean success){owner.ui.post(()->owner.layerRecoveryReady(token,success));}
        @JavascriptInterface public int portableWorldVersion() { return PlayerGpu.portableWorldVersion(); }
        @JavascriptInterface public int worldInstancingVersion() { return PlayerGpu.worldInstancingVersion(); }
        @JavascriptInterface public int worldMixedMaterialsVersion() { return PlayerGpu.worldMixedMaterialsVersion(); }
        @JavascriptInterface public int worldAdaptiveSamplerVersion(){return PlayerGpu.worldAdaptiveSamplerVersion();}
        @JavascriptInterface public int worldFrameStatusV1(){return owner.worldFrameStatusV1();}
        @JavascriptInterface public int worldSegmentedGeometryVersion(){return PlayerGpu.worldSegmentedGeometryVersion();}
        @JavascriptInterface public int worldComposableVersion() { return PlayerGpu.worldComposableVersion(); }
        @JavascriptInterface public int worldComposableGlslHooksVersion(){return PlayerGpu.worldComposableGlslHooksVersion();}
        @JavascriptInterface public int projectViewportVersion() { return owner.projectViewportVersion(); }
        @JavascriptInterface public String projectViewport() { return owner.projectViewport(); }
        @JavascriptInterface public int worldProgramPrewarmVersion(){return PlayerGpu.worldProgramPrewarmVersion();}
        @JavascriptInterface public int worldSceneScaleVersion(){return PlayerGpu.worldSceneScaleVersion();}
        @JavascriptInterface public void releasePage(int id) { pages.release(id); }
        @JavascriptInterface public boolean hostStart(int id, String action, String json) { return owner.hostServices.start(id, action, json); }
        @JavascriptInterface public int windowControlsVersion(){return owner.windowControlsVersion();}
        @JavascriptInterface public int textEditorPasswordVersion(){return 1;}
        @JavascriptInterface public int textEditorValueVersion(){return 1;}
        @JavascriptInterface public String senses() { return owner.senses.names; }
        @JavascriptInterface public String languages() { return LocaleList.getDefault().toLanguageTags(); }
        @JavascriptInterface public void hostCancel(int id) { owner.hostServices.cancel(id); }
        @JavascriptInterface public String hostTake(int id) { return owner.hostServices.take(id); }
        @JavascriptInterface public String saveRead(String key) { return readSave(key); }
        @JavascriptInterface public boolean saveWrite(String key, String value) { return writeSave(key, value); }
        @JavascriptInterface public boolean saveRemove(String key) { return removeSave(key); }
        @JavascriptInterface public int canvasRasterVersion() { return raster.canvasVersion(); }
        @JavascriptInterface public String raster(String json) { return raster.request(json); }
        @JavascriptInterface public String decodeImage(String encoded) { return raster.decodeImage(encoded); }
        @JavascriptInterface public boolean readText(int id, String path) { return assetReads.start(id, path, ProjectAssetReads.Format.UTF8); }
        @JavascriptInterface public boolean readBytes(int id, String path) { return assetReads.start(id, path, ProjectAssetReads.Format.BYTES); }
        @JavascriptInterface public boolean openChunks(int id, String path) { return assetReads.start(id, path, ProjectAssetReads.Format.CHUNKS); }
    @JavascriptInterface public boolean openRangeChunks(int id,String path,int start,int length){return assetReads.startRange(id,path,start,length);}
        @JavascriptInterface public boolean nextChunk(int id) { return assetReads.nextChunk(id); }
        @JavascriptInterface public void cancelReadText(int id) { assetReads.cancel(id); }
        @JavascriptInterface public String takeTextResult(int id) { return assetReads.take(id); }
        @JavascriptInterface public void commandWords(int epoch, int[] words, double generationMs) {
            if (owner.ending || epoch != owner.epoch) return;
            commands(epoch, unpackCommandWords(words), generationMs);
        }
        @JavascriptInterface public void commands(int epoch, byte[] frame, double generationMs) {
            long ns = generationMs >= 0 && Double.isFinite(generationMs) ? Math.round(generationMs * 1_000_000.0) : -1;
            PlayerScripts.this.commands(epoch, frame, ns, -1);
        }
        @JavascriptInterface public void state(String json) {
            owner.ui.post(() -> owner.projectState(json));
        }
        @JavascriptInterface public void edit(String initialText) { requestEdit(initialText); }
        @JavascriptInterface public void playSound(String path) { requestSound(path); }
        @JavascriptInterface public int audioPlay(String path, double first, double count, boolean loop, double gain, double pan) {
            return owner.ending ? 0 : owner.portableAudio.play(project, path, first, count, loop, gain, pan);
        }
        @JavascriptInterface public boolean audioGain(double id, double gain) { return owner.portableAudio.gain(id, gain); }
        @JavascriptInterface public int audioGamePauseVersion() { return 1; }
        @JavascriptInterface public boolean audioGamePause(boolean paused) { return !owner.ending && owner.portableAudio.setGamePaused(paused); }
        @JavascriptInterface public boolean audioStop(double id) { return owner.portableAudio.stop(id); }
        @JavascriptInterface public boolean audioAlive(double id) { return owner.portableAudio.alive(id); }
        @JavascriptInterface public boolean audioMaster(double gain) { return owner.portableAudio.master(gain); }
        @JavascriptInterface public int audioLimiterVersion(){return owner.portableAudio.limiterVersion();}
        @JavascriptInterface public boolean audioLimiter(boolean enabled,double threshold,double knee,double ratio,double attack,double release){return owner.portableAudio.configureLimiter(enabled,threshold,knee,ratio,attack,release);}
        @JavascriptInterface public void started() { owner.ui.post(owner::started); }
        @JavascriptInterface public void failure(String reason) { owner.reportFailure(reason); }
        @JavascriptInterface public void finished(String json) { owner.ui.post(() -> owner.finishClose(json, null)); }
        @JavascriptInterface public void closeFailure(String reason) { owner.ui.post(() -> owner.finishClose(null, reason)); }
    }
}
