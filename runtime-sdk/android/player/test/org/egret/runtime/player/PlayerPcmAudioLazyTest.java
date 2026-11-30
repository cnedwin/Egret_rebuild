// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** Run on the desktop JVM without libegret_player: PCM linkage must remain optional. */
public final class PlayerPcmAudioLazyTest {
    private static void check(boolean value, String reason) {
        if (!value) throw new AssertionError(reason);
    }

    private static byte[] wave() {
        return ByteBuffer.allocate(46).order(ByteOrder.LITTLE_ENDIAN)
            .putInt(0x46464952).putInt(38).putInt(0x45564157)
            .putInt(0x20746d66).putInt(16).putShort((short)1).putShort((short)1)
            .putInt(48000).putInt(96000).putShort((short)2).putShort((short)16)
            .putInt(0x61746164).putInt(2).putShort((short)1000).array();
    }

    public static void main(String[] args) {
        PlayerPcmAudio pcm = new PlayerPcmAudio();
        pcm.master(0.5);
        pcm.setForeground(true);
        pcm.syncTransport();
        check(pcm.cachedBytes() == 0 && !pcm.alive(1), "Silent session exposed native state");
        check(pcm.prepare("cue.wav", null, 0, 0, false, 1, 0) == PlayerPcmAudio.NEEDS_BYTES,
            "A cache miss must not load a native library");
        check(pcm.prepare("compressed.mp3", new byte[] {1}, 0, 0, false, 1, 0) == 0,
            "Compressed asset must not initialize PCM");
        check(pcm.prepare("cue.wav", null, 0, 0, false, 1, 0) == PlayerPcmAudio.NEEDS_BYTES,
            "Unsupported asset must leave the cache uninitialized");
        check(pcm.prepare("cue.wav", wave(), 0, 0, false, 1, 0) == 0,
            "Missing JNI must decline PCM for the MediaPlayer fallback");
        pcm.setForeground(false);
        pcm.syncTransport();
        pcm.setForeground(true);
        check(pcm.prepare("cue.wav", wave(), 0, 0, false, 1, 0) == 0,
            "Unavailable optional provider must remain declined");
        pcm.close();
        pcm.setForeground(true);
        check(pcm.prepare("cue.wav", wave(), 0, 0, false, 1, 0) == 0,
            "Closed provider must not reopen");
        check(pcm.cachedBytes() == 0 && !pcm.alive(1), "Closed optional provider exposed native state");

        PlayerPcmAudio silent = new PlayerPcmAudio();
        silent.close();
        silent.setForeground(true);
        check(silent.prepare("cue.wav", null, 0, 0, false, 1, 0) == 0,
            "A project closed before initialization must not admit a lookup");
        System.out.println("PlayerPcmAudioLazyTest passed");
    }
}
