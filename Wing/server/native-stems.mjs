// SPDX-License-Identifier: Apache-2.0
// A bounded subset of Web Audio for packaged tracks split into stems. One
// observed host tick starts every stem due at that time, even muted ones.
// The voice cap and actual transport stay with the RSDK mixer.
export function nativeStems(host, mixer, decode, clock = () => performance.now() / 1000) {
  const lines = new Map();
  const buffers = new WeakSet();
  const queued = new Set();
  let closed = false;
  let quiet = false;
  let untick;
  function live() {
    host.signal.throwIfAborted();
    if (closed) throw new Error('Wing audio inputs closed');
  }
  function level(value) {
    if (!Number.isFinite(value) || value < 0 || value > 1) throw RangeError('Invalid Wing input volume');
    return value;
  }
  function stop(source) {
    queued.delete(source);
    source.line?.sources.delete(source);
    source.voice?.stop();
    source.voice = undefined;
    source.stopped = true;
    if (!queued.size && untick) {
      untick();
      untick = undefined;
    }
  }
  function tick() {
    const now = clock();
    for (const source of queued) {
      if (now < source.at) continue;
      queued.delete(source);
      const { line } = source;
      const voice = mixer.play(source.clip, {
        bus: line.bus,
        volume: quiet ? 0 : line.volume,
        loop: source.loop,
        ...(host.audio.voices && { rate: source.rate }),
        whileSilent: 'start'
      });
      source.voice = voice;
      void voice.ended.then(() => {
        if (source.voice === voice) stop(source);
      });
    }
    if (!queued.size && untick) {
      untick();
      untick = undefined;
    }
  }
  function createInput(bus, { volume = 1 } = {}) {
    live();
    mixer.bus(bus);
    if (lines.size >= 24) throw RangeError('Too many Wing audio inputs');
    const input = Object.freeze({});
    const line = { bus, volume: level(volume), sources: new Set() };
    lines.set(input, line);
    return {
      input,
      setVolume(value, { timeConstant = 0 } = {}) {
        live();
        if (!lines.has(input)) throw Error('Wing input disposed');
        if (!Number.isFinite(timeConstant) || timeConstant < 0 || timeConstant > 60)
          throw RangeError('Invalid Wing audio fade');
        line.volume = level(value);
        if (!quiet) for (const source of line.sources) source.voice?.setVolume(value, { fade: timeConstant });
      },
      dispose() {
        for (const source of line.sources) stop(source);
        lines.delete(input);
      }
    };
  }
  function createBufferSource() {
    live();
    const source = { rate: 1 };
    return {
      buffer: null,
      loop: false,
      playbackRate: {
        get value() {
          return source.rate;
        },
        set value(rate) {
          source.rate = rate;
          if (host.audio.voices) source.voice?.setRate(rate);
        }
      },
      connect(input) {
        live();
        if (source.clip || source.stopped || !lines.has(input)) throw Error('Invalid Wing input');
        source.input = input;
        return input;
      },
      start(at = 0) {
        live();
        const line = lines.get(source.input);
        if (!line || source.clip || source.stopped || !buffers.has(this.buffer) || this.buffer.state !== 'ready')
          throw Error('Expected one decoded Wing clip and a live input');
        if (!Number.isFinite(at) || at < 0 || queued.size >= 24) throw RangeError('Invalid Wing start');
        // Permit rounding an authored loop duration to the nearest PCM sample.
        const { rate } = source;
        if (!(rate >= 0.25 && rate <= 4)) throw RangeError('Invalid Wing playback rate');
        if (!host.audio.voices && Math.abs(rate - 1) * this.buffer.duration * this.buffer.sampleRate > 0.500001)
          throw RangeError('This player keeps the original sample rate');
        Object.assign(source, { line, at, clip: this.buffer, loop: Boolean(this.loop) });
        line.sources.add(source);
        queued.add(source);
        untick ??= host.audio.onTick(tick);
      },
      stop() {
        stop(source);
      },
      disconnect() {
        stop(source);
      }
    };
  }
  return {
    context: {
      get state() {
        return mixer.state;
      },
      get currentTime() {
        return clock();
      },
      async decodeAudioData(bytes) {
        live();
        const sound = await decode(bytes);
        live();
        buffers.add(sound);
        return sound;
      },
      createBufferSource
    },
    createInput,
    mute(value) {
      quiet = value;
      for (const line of lines.values())
        for (const source of line.sources) source.voice?.setVolume(value ? 0 : line.volume);
    },
    dispose() {
      closed = true;
      for (const line of lines.values()) for (const source of line.sources) stop(source);
      lines.clear();
    }
  };
}
