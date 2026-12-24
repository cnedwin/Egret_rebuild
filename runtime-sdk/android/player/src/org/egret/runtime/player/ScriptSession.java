// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.io.IOException;
import java.nio.ByteBuffer;

/** UI-thread session control. Frame snapshots own their bytes across JS and GL threads. */
abstract class ScriptSession {
    final EgretPlayerView owner;
    final ProjectAssets project;
    final PlayerRaster raster;
    final ProjectAssetReads assetReads;
    final PlayerGraphics.Pages pages = new PlayerGraphics.Pages();
    final PlayerShaders shaders;

    private final WorldProjectPacket.Batches geometry = new WorldProjectPacket.Batches();
    volatile long geometryBatchPackets, geometryBatchBridgeBytes, streamedDraws, streamedDrawBridgeBytes;
    volatile int largestGeometryBatchBytes, largestStreamedDrawBytes;

    synchronized void discardGeometryBatches() { geometry.clear(); }

    ScriptSession(EgretPlayerView owner, ProjectAssets project) {
        this.owner = owner;
        this.project = project;
        this.raster = new PlayerRaster(project);
        shaders = new PlayerShaders(owner::buildShaders);
        assetReads = new ProjectAssetReads(project::openDeclared, owner.ui::post, (id, status) -> {
            if (!owner.ending) invoke("EgretPlayerProject.textResult(" + id + ",'" + status + "')");
        });
    }

    abstract void invoke(String expression);
    abstract void frame(int epoch, double elapsedMs, long previousFrame, long retryId);
    abstract void pauseVm();
    abstract void resumeVm();
    abstract boolean requestClose();
    abstract void destroy();

    void timeoutClose() { owner.finishClose(null, "Project close did not complete within 10 seconds"); }

    final void commands(int epoch, byte[] bytes, long generationNs, long transferNs) {
        packetCommands(epoch, new PlayerFramePacket(bytes), generationNs, transferNs);
    }

    final synchronized void packetCommands(int epoch, PlayerFramePacket packet, long generationNs, long transferNs) {
        if (owner.ending || epoch != owner.epoch) return;
        if (packet.length < 24 || packet.length > WorldProjectPacket.TEXTURED_LIMIT) {
            owner.reportFailure("Invalid command length on Android bridge");
            return;
        }
        ByteBuffer header = packet.view();
        byte[][] batches;
        try {
            if (WorldProjectPacket.isBatch(header.getInt(0))) {
                geometry.add(epoch, header, packet.archive());
                geometryBatchPackets++;
                geometryBatchBridgeBytes += packet.length;
                largestGeometryBatchBytes = Math.max(largestGeometryBatchBytes, packet.length);
                return;
            }
            batches = geometry.finish(epoch, header);
        } catch (IllegalArgumentException error) {
            geometry.clear();
            owner.reportFailure(error.getMessage());
            return;
        }
        int stage = WorldProjectPacket.stageOffset(header);
        if (packet.length > WorldProjectPacket.byteLimit(header.getInt(0)) || stage < 0 || !ProjectViewport.validStage(project.dynamicViewport, project.width, project.height,
                header.getInt(stage + 8), header.getInt(stage + 12))) {
            owner.reportFailure("Frame dimensions differ from the project stage");
            return;
        }
        if (WorldProjectPacket.isStreamed(header.getInt(0))) {
            streamedDraws++;
            streamedDrawBridgeBytes += packet.length;
            largestStreamedDrawBytes = Math.max(largestStreamedDrawBytes, packet.length);
        }
        PlayerGraphics.Frame frame = new PlayerGraphics.Frame(epoch, packet, pages.snapshot(), batches, owner.requestedFrameViewport());
        owner.ui.post(() -> owner.enqueue(frame, generationNs, transferNs));
    }

    // Both VMs call on their script/bridge worker. A missing key is distinct
    // from a refused read; no exception or private storage path crosses into the game.
    final String readSave(String key) {
        if (owner.ending) return "{\"error\":\"closed\"}";
        try {
            String value = owner.saves.getItem(key);
            return value == null ? "{\"value\":null}" : "{\"value\":" + org.json.JSONObject.quote(value) + "}";
        } catch (IOException | RuntimeException failure) {
            return "{\"error\":\"read-failed\"}";
        }
    }

    final boolean writeSave(String key, String value) {
        if (owner.ending) return false;
        try { owner.saves.setItem(key, value); return true; }
        catch (IOException | RuntimeException failure) { return false; }
    }

    final boolean removeSave(String key) {
        if (owner.ending) return false;
        try { owner.saves.removeItem(key); return true; }
        catch (IOException | RuntimeException failure) { return false; }
    }

    final void requestEdit(String initialText) {
        int epoch = owner.epoch;
        owner.ui.post(() -> { if (epoch == owner.epoch) owner.editor(initialText); });
    }

    final void requestSound(String path) {
        if (owner.ending) return;
        int epoch = owner.epoch;
        try {
            byte[] bytes = project.read(path, 8 << 20);
            owner.ui.post(() -> { if (epoch == owner.epoch && owner.isPlaying()) owner.sound(bytes); });
        } catch (Exception e) { owner.reportFailure("Cannot open project sound: " + e); }
    }
}
