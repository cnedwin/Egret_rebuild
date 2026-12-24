// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** Frame offsets for PCM16 WAV cue banks. Whole assets go to the decoder as supplied. */
final class ProjectAudioClip {
    private static final int RIFF = 0x46464952;
    private static final int WAVE = 0x45564157;
    private static final int FORMAT = 0x20746d66;
    private static final int DATA = 0x61746164;

    private ProjectAudioClip() {}

    /** Whether the mixer reads a file: a WAV of 16-bit PCM in mono or stereo, and not one of 24 bits or of floats. */
    static boolean mixes(byte[] bytes) {
        ByteBuffer wave = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        for (long at = 12; at + 24 <= bytes.length;) {
            int chunk = (int)at;
            if (wave.getInt(chunk) == FORMAT) {
                int channels = wave.getShort(chunk + 10);
                return wave.getShort(chunk + 8) == 1 && (channels == 1 || channels == 2) && wave.getShort(chunk + 22) == 16;
            }
            long length = unsigned(wave, chunk + 4);
            at += 8 + length + (length & 1);
        }
        return false;
    }

    static byte[] frames(byte[] bytes, int first, int count) {
        if (bytes.length == 0 || first < 0 || count < 0) throw new IllegalArgumentException("Invalid audio range");
        if (first == 0 && count == 0) return bytes;
        ByteBuffer wave = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        if (bytes.length < 12 || wave.getInt(0) != RIFF || wave.getInt(8) != WAVE)
            throw new IllegalArgumentException("Exact audio ranges need a PCM16 WAV asset");
        long end = 8 + unsigned(wave, 4);
        if (end < 12 || end > bytes.length) throw new IllegalArgumentException("Invalid WAV length");
        int format = -1, data = -1, samples = 0;
        for (int offset = 12; offset < end;) {
            if (end - offset < 8) throw new IllegalArgumentException("Incomplete WAV chunk");
            int kind = wave.getInt(offset);
            long length = unsigned(wave, offset + 4);
            int start = offset + 8;
            long next = start + length + (length & 1);
            if (next > end) throw new IllegalArgumentException("Invalid WAV chunk length");
            if (kind == FORMAT) {
                if (format >= 0 || length < 16) throw new IllegalArgumentException("Invalid WAV format chunk");
                format = start;
            } else if (kind == DATA) {
                if (data >= 0) throw new IllegalArgumentException("Duplicate WAV samples");
                data = start;
                samples = (int)length;
            }
            offset = (int)next;
        }
        if (format < 0 || data < 0 || wave.getShort(format) != 1 || wave.getShort(format + 14) != 16)
            throw new IllegalArgumentException("Exact audio ranges need PCM16 samples");
        int channels = wave.getShort(format + 2);
        int rate = wave.getInt(format + 4);
        int block = channels * 2;
        if ((channels != 1 && channels != 2) || rate <= 0 || rate > Integer.MAX_VALUE / block
                || unsigned(wave, format + 8) != rate * block || wave.getShort(format + 12) != block
                || samples % block != 0)
            throw new IllegalArgumentException("Invalid PCM16 sample format");
        int remaining = samples / block - first;
        if (remaining <= 0 || (count != 0 && count > remaining)) throw new IllegalArgumentException("Audio range exceeds the asset");
        int size = (count == 0 ? remaining : count) * block;
        ByteBuffer result = ByteBuffer.allocate(44 + size).order(ByteOrder.LITTLE_ENDIAN);
        result.putInt(RIFF).putInt(36 + size).putInt(WAVE).putInt(FORMAT).putInt(16);
        result.putShort((short)1).putShort((short)channels).putInt(rate).putInt(rate * block);
        result.putShort((short)block).putShort((short)16).putInt(DATA).putInt(size);
        result.put(bytes, data + first * block, size);
        return result.array();
    }

    private static long unsigned(ByteBuffer buffer, int offset) {
        return Integer.toUnsignedLong(buffer.getInt(offset));
    }
}
