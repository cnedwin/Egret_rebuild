// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.nio.ByteBuffer;

final class PlayerGpu {
    static { System.loadLibrary("egret_player"); }

    static final int MISSING_WORLD_BASE = 4, HOOK_COMPILE_FAILED=5;
    static native int projectFrameVersion();
    private static native int projectMaskVersionNative();
    static int projectMaskVersion() {
        try { return projectMaskVersionNative(); }
        catch (UnsatisfiedLinkError ignored) { return 0; }
    }
    private static native int projectClipVersionNative();
    static int projectClipVersion() {
        try { return projectClipVersionNative(); }
        catch (UnsatisfiedLinkError ignored) { return 0; }
    }
    private static native int projectTintVersionNative();
    static int projectTintVersion(){try{return projectTintVersionNative();}catch(UnsatisfiedLinkError ignored){return 0;}}
    private static native int projectShaderVersionNative();
    static int projectShaderVersion(){try{return projectShaderVersionNative();}catch(UnsatisfiedLinkError old){return 0;}}
    static native long createShaders();
    static native void destroyShaders(long shaders);
    static native boolean registerShader(long shaders,int number,byte[] description);
    static native int shaderState(long shaders,int number,int blend);
    static native byte[] shaderLog(long shaders,int number);
    static native void releaseShader(long shaders,int number);
    static native int buildShaders(long renderer,long shaders,boolean builds);
    private static native int projectSrgbBlendVersionNative();
    static int projectSrgbBlendVersion(){try{return projectSrgbBlendVersionNative();}catch(UnsatisfiedLinkError old){return 0;}}
    private static native int projectLayerVersionNative();
    static int projectLayerVersion(){try{return projectLayerVersionNative();}catch(UnsatisfiedLinkError old){return 0;}}
    static native int layerCommand(long handle,ByteBuffer packet,boolean bake);
    private static native int portableWorldVersionNative();
    // A mismatched old native library must not advertise a newer wire contract.
    static int portableWorldVersion() {
        try { return portableWorldVersionNative(); }
        catch (UnsatisfiedLinkError ignored) { return 0; }
    }
    private static native int worldInstancingVersionNative();
    static int worldInstancingVersion() {
        try { return worldInstancingVersionNative(); }
        catch (UnsatisfiedLinkError ignored) { return 0; }
    }
    private static native int worldMixedMaterialsVersionNative();
    static int worldMixedMaterialsVersion() {
        try { return worldMixedMaterialsVersionNative(); }
        catch (UnsatisfiedLinkError ignored) { return 0; }
    }
    private static native int worldAdaptiveSamplerVersionNative();
    static int worldAdaptiveSamplerVersion(){try{return worldAdaptiveSamplerVersionNative();}catch(UnsatisfiedLinkError ignored){return 0;}}
    private static native int worldSegmentedGeometryVersionNative();
    static int worldSegmentedGeometryVersion(){try{return worldSegmentedGeometryVersionNative();}catch(UnsatisfiedLinkError ignored){return 0;}}
    private static native int worldComposableVersionNative();
    static int worldComposableVersion() {
        try { return worldComposableVersionNative(); }
        catch (UnsatisfiedLinkError ignored) { return 0; }
    }
    private static native int worldSceneScaleVersionNative();
    static int worldSceneScaleVersion(){
        try{return worldSceneScaleVersionNative();}catch(UnsatisfiedLinkError unavailable){return 0;}
    }
    private static native int worldComposableGlslHooksVersionNative();
    static int worldComposableGlslHooksVersion(){
        try{return worldComposableGlslHooksVersionNative();}
        catch(UnsatisfiedLinkError ignored){return 0;}
    }
    private static native int worldCompressedEtc2VersionNative();
    static int worldCompressedEtc2Version(){try{return worldCompressedEtc2VersionNative();}catch(UnsatisfiedLinkError ignored){return 0;}}
    private static native int worldProgramPrewarmVersionNative();
    static int worldProgramPrewarmVersion(){
        try{return worldProgramPrewarmVersionNative();}
        catch(UnsatisfiedLinkError ignored){return 0;}
    }
    static native int prepareWorldPrograms(long handle,ByteBuffer catalog);
    static native long create();
    static native long worldGeometryBytes(long handle);
    private static native long[] worldResourceStatsNative(long handle);
    static long[] worldResourceStats(long handle) {
        try { return worldResourceStatsNative(handle); }
        catch (UnsatisfiedLinkError ignored) { return null; }
    }
    private static native long[] worldInstanceStatsNative(long handle, int wireBytes, long frameId);
    static long[] worldInstanceStats(long handle, int wireBytes, long frameId) {
        try { return worldInstanceStatsNative(handle, wireBytes, frameId); }
        catch (UnsatisfiedLinkError ignored) { return null; }
    }
    static native void destroy(long handle, boolean current);
    static native int upload(long handle, int page, int width, int height, ByteBuffer pixels);
    static native int uploadEtc2(long handle,int page,ByteBuffer packet);
    static native int prepareWorldPage(long handle, int page, ByteBuffer pixels, boolean linearData);
    static native int release(long handle, int page);
    static native int draw(long handle, ByteBuffer data, int offset, int length, int width, int height);

    private PlayerGpu() {}
}
