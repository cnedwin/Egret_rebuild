// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;

/** Verifies the frame counts and interleaved samples of portable audio cue ranges. */
public final class ProjectAudioClipTest {
    private static final int RATE = 22050;

    private static void check(boolean value, String reason) {
        if (!value) throw new AssertionError(reason);
    }

    private static byte[] wave(int channels, boolean metadata, short... samples) {
        int dataSize = samples.length * Short.BYTES;
        ByteBuffer wave = ByteBuffer.allocate(44 + dataSize + (metadata ? 10 : 0)).order(ByteOrder.LITTLE_ENDIAN);
        wave.putInt(0x46464952).putInt(wave.capacity() - 8).putInt(0x45564157);
        wave.putInt(0x20746d66).putInt(16).putShort((short)1).putShort((short)channels);
        wave.putInt(RATE).putInt(RATE * channels * 2).putShort((short)(channels * 2)).putShort((short)16);
        if (metadata) wave.putInt(0x4b4e554a).putInt(1).put((byte)7).put((byte)0);
        wave.putInt(0x61746164).putInt(dataSize);
        for (short sample : samples) wave.putShort(sample);
        return wave.array();
    }

    private static void rejected(byte[] asset, int first, int count, String reason) {
        try {
            ProjectAudioClip.frames(asset, first, count);
            throw new AssertionError(reason);
        } catch (IllegalArgumentException expected) {}
    }

    public static void main(String[] args) {
        byte[] mono = wave(1, true, (short)13, (short)-18, (short)25, (short)-43);
        check(Arrays.equals(ProjectAudioClip.frames(mono, 1, 2), wave(1, false, (short)-18, (short)25)),
            "Mono range should keep the intended samples after a padded chunk");
        check(Arrays.equals(ProjectAudioClip.frames(mono, 2, 0), wave(1, false, (short)25, (short)-43)),
            "Zero count should play from the requested frame to the end");

        byte[] stereo = wave(2, false, (short)1, (short)-2, (short)3, (short)-4, (short)5, (short)-6);
        check(Arrays.equals(ProjectAudioClip.frames(stereo, 1, 1), wave(2, false, (short)3, (short)-4)),
            "Stereo range should keep both channels of each requested frame");

        byte[] compressed = {(byte)0xff, (byte)0xfb, (byte)0x90, 0x64};
        check(ProjectAudioClip.frames(compressed, 0, 0) == compressed,
            "Whole-asset playback should pass compressed input unchanged to the decoder");
        rejected(compressed, 1, 1, "Compressed data accepted an exact frame range");
        rejected(Arrays.copyOf(mono, mono.length - 1), 1, 1, "Truncated WAV data was accepted");
        rejected(stereo, 0, 4, "Oversized range was accepted");
        rejected(stereo, 3, 0, "Empty suffix was accepted");
        rejected(stereo, -1, 1, "Negative frame offset was accepted");

        check(ProjectAudioClip.mixes(mono) && ProjectAudioClip.mixes(stereo), "The mixer reads PCM of 16 bits");
        // The format, the channels and the bits of a sample, each as the mixer does not read it.
        for (int[] other : new int[][]{{20, 3}, {20, 0xfffe}, {22, 6}, {34, 24}, {34, 8}}) {
            byte[] file = stereo.clone();
            ByteBuffer.wrap(file).order(ByteOrder.LITTLE_ENDIAN).putShort(other[0], (short)other[1]);
            check(!ProjectAudioClip.mixes(file), "The mixer was given a file that it does not read");
        }
        byte[] late = new byte[mono.length + 10];
        System.arraycopy(mono, 0, late, 0, 12);
        ByteBuffer.wrap(late).order(ByteOrder.LITTLE_ENDIAN).putInt(12, 0x5453494c).putInt(16, 1);
        System.arraycopy(mono, 12, late, 22, mono.length - 12);
        check(ProjectAudioClip.mixes(late), "The format was not found after another chunk");
        check(!ProjectAudioClip.mixes(compressed) && !ProjectAudioClip.mixes(new byte[0])
            && !ProjectAudioClip.mixes(Arrays.copyOf(mono, 30)), "The mixer was given what is no whole WAV");
        System.out.println("ProjectAudioClipTest passed");
    }
}
