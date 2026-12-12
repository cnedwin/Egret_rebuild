// SPDX-License-Identifier: Apache-2.0
/** Classic BGM ('music') and concurrent SFX ('effect') channels on Web and Android hosts. */
const MUSIC = 'music';
const EFFECT = 'effect';
const MAX_CONCURRENT_EFFECTS = 32;

export function classicSoundResource(output, EventDispatcher, scope, report, initialType = MUSIC) {
  let live,
    disposed = false,
    soundType = initialType === EFFECT ? EFFECT : MUSIC;
  const activeEffects = new Set();

  class SoundChannel extends EventDispatcher {
    #voice;
    #stopped = false;
    #volume = 1;
    #remaining;
    #mode;
    constructor(offset, loops, mode) {
      super();
      this.#mode = mode;
      this.#remaining = loops <= 0 ? Infinity : loops;
      this.#start(offset, false);
    }
    #isActive() {
      return this.#mode === EFFECT ? activeEffects.has(this) : live === this;
    }
    #retireSelf() {
      if (this.#mode === EFFECT) activeEffects.delete(this);
      else if (live === this) live = undefined;
    }
    #start(offset, applyVolume) {
      const currentVoice = output.start(offset, this.#mode);
      this.#voice = currentVoice;
      if (applyVolume && this.#volume !== 1) currentVoice.setVolume(this.#volume);
      void currentVoice.ended.then(
        reason => {
          if (this.#voice !== currentVoice) return;
          if (reason !== 'finished') {
            this.#stopped = true;
            this.#retireSelf();
            return;
          }
          if (this.#stopped || !this.#isActive() || disposed || scope.signal.aborted) return;
          this.#remaining -= 1;
          if (this.#remaining > 0) {
            try {
              this.#start(0, true);
            } catch (error) {
              this.#stopped = true;
              this.#retireSelf();
              report(error);
            }
            return;
          }
          this.#retireSelf();
          this.dispatchEventWith('soundComplete');
        },
        error => {
          if (this.#voice === currentVoice && this.#isActive() && !disposed && !scope.signal.aborted) {
            this.#retireSelf();
            report(error);
          }
        }
      );
    }
    get position() {
      return this.#stopped ? 0 : this.#voice.position;
    }
    get volume() {
      return this.#volume;
    }
    set volume(value) {
      if (!Number.isFinite(value) || value < 0 || value > 1)
        throw new RangeError('Expected a volume between zero and one.');
      if (this.#isActive()) this.#voice.setVolume(value);
      this.#volume = value;
    }
    stop() {
      this.#stopped = true;
      if (!this.#isActive()) return;
      this.#retireSelf();
      this.#voice.stop();
    }
  }
  return Object.freeze({
    get length() {
      return output.seconds;
    },
    get type() {
      return soundType;
    },
    set type(value) {
      if (value !== MUSIC && value !== EFFECT) throw new TypeError('Unknown sound type: ' + String(value));
      soundType = value;
    },
    play(offset = 0, loops = 0) {
      if (disposed || scope.signal.aborted) throw new Error('The sound resource has been released.');
      if (!Number.isInteger(loops) || !Number.isFinite(offset) || offset < 0 || offset >= output.seconds)
        throw new RangeError('Expected an integer loop count and a start position inside the soundtrack.');
      if (soundType === EFFECT) {
        if (activeEffects.size >= MAX_CONCURRENT_EFFECTS) {
          const oldest = activeEffects.values().next().value;
          oldest?.stop();
        }
        const ch = new SoundChannel(offset, loops, EFFECT);
        if (!ch.position && ch.position !== 0) {
          /* keep channel */
        }
        activeEffects.add(ch);
        return ch;
      }
      live?.stop();
      live = new SoundChannel(offset, loops, MUSIC);
      return live;
    },
    close() {
      if (disposed) return;
      disposed = true;
      live?.stop();
      for (const ch of [...activeEffects]) ch.stop();
      activeEffects.clear();
      output.close();
    }
  });
}

/** Constructible egret.Sound class supporting load(url) + concurrent EFFECT / single MUSIC channels. */
export function createClassicSoundClass(EventDispatcher, LegacyEvent, IOErrorEvent, loadSound, scope, observe, report) {
  class Sound extends EventDispatcher {
    static MUSIC = MUSIC;
    static EFFECT = EFFECT;
    #resource;
    #type = EFFECT;
    #closed = false;
    #loading = 0;

    get type() {
      return this.#resource ? this.#resource.type : this.#type;
    }
    set type(value) {
      if (value !== MUSIC && value !== EFFECT) throw new TypeError('Unknown sound type: ' + String(value));
      this.#type = value;
      if (this.#resource) this.#resource.type = value;
    }
    get length() {
      return this.#resource ? this.#resource.length : 0;
    }
    load(url) {
      if (this.#closed || scope.signal.aborted) throw new Error('The sound resource has been released.');
      if (!loadSound || typeof url !== 'string' || !url) throw new TypeError('Expected a sound URL and host loader.');
      const ticket = ++this.#loading;
      this.#resource?.close();
      this.#resource = undefined;
      observe(
        Promise.resolve()
          .then(() => loadSound(url))
          .then(
            output => {
              if (this.#closed || scope.signal.aborted || ticket !== this.#loading) {
                output.close();
                return;
              }
              this.#resource = classicSoundResource(output, EventDispatcher, scope, report, this.#type);
              this.dispatchEvent(new LegacyEvent('complete'));
            },
            () => {
              if (!this.#closed && !scope.signal.aborted && ticket === this.#loading) {
                if (IOErrorEvent) IOErrorEvent.dispatchIOErrorEvent(this);
                else this.dispatchEventWith('ioError');
              }
            }
          )
      );
    }
    play(startTime = 0, loops = 0) {
      if (!this.#resource) throw new Error('Load the sound before calling play().');
      return this.#resource.play(startTime, loops);
    }
    close() {
      if (this.#closed) return;
      this.#closed = true;
      this.#loading++;
      this.#resource?.close();
      this.#resource = undefined;
    }
  }
  return Sound;
}

function isAutoplayBlocked(error) {
  if (!error) return false;
  if (error.name === 'NotAllowedError') return true;
  const msg = typeof error.message === 'string' ? error.message : '';
  return /NotAllowedError|user didn't interact|play\(\) failed because the user/i.test(msg);
}

/** A browser media element preserves streaming, native positions, user activation, and concurrent SFX cloning. */
export function browserClassicMusic(view, signal) {
  let currentMusic;
  const pendingAutoplay = new Set();
  let unlockInstalled = false;
  const unlockTarget = view?.document ?? view;
  const unlockEvents = ['pointerdown', 'touchstart', 'mousedown', 'keydown'];

  function removeUnlockListeners() {
    if (!unlockInstalled || !unlockTarget?.removeEventListener) return;
    unlockInstalled = false;
    for (const ev of unlockEvents) unlockTarget.removeEventListener(ev, onFirstUserGesture, true);
  }
  function onFirstUserGesture() {
    const items = [...pendingAutoplay];
    pendingAutoplay.clear();
    removeUnlockListeners();
    for (const resume of items) resume();
  }
  function enqueueAutoplayResume(resume) {
    pendingAutoplay.add(resume);
    if (!unlockInstalled && unlockTarget?.addEventListener && !signal.aborted) {
      unlockInstalled = true;
      for (const ev of unlockEvents) unlockTarget.addEventListener(ev, onFirstUserGesture, true);
    }
    return () => {
      pendingAutoplay.delete(resume);
      if (pendingAutoplay.size === 0) removeUnlockListeners();
    };
  }
  signal.addEventListener(
    'abort',
    () => {
      pendingAutoplay.clear();
      removeUnlockListeners();
    },
    { once: true }
  );

  return async url => {
    if (signal.aborted) throw signal.reason;
    const baseAudio = new view.Audio();
    function releaseElement(el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    try {
      await new Promise((resolve, reject) => {
        function settle(callback, value) {
          baseAudio.removeEventListener('loadedmetadata', ready);
          baseAudio.removeEventListener('error', failed);
          signal.removeEventListener('abort', cancelled);
          callback(value);
        }
        const ready = () => settle(resolve);
        const failed = () => settle(reject, new Error('The browser could not open the declared soundtrack.'));
        const cancelled = () => settle(reject, signal.reason);
        baseAudio.addEventListener('loadedmetadata', ready);
        baseAudio.addEventListener('error', failed);
        signal.addEventListener('abort', cancelled, { once: true });
        baseAudio.preload = 'metadata';
        baseAudio.src = url;
        baseAudio.load();
      });
      if (!Number.isFinite(baseAudio.duration) || baseAudio.duration <= 0)
        throw new Error('The soundtrack has no finite duration.');
    } catch (error) {
      releaseElement(baseAudio);
      throw error;
    }
    const seconds = baseAudio.duration;
    let ownMusic;
    const effectVoices = new Set();
    return {
      seconds,
      start(offset, mode = MUSIC) {
        const isEffect = mode === EFFECT;
        if (!isEffect) currentMusic?.stop();
        const audio = isEffect ? new view.Audio(url) : baseAudio;
        const { promise, resolve, reject } = Promise.withResolvers();
        let active = true,
          finalPosition = 0,
          cancelAutoplayRetry;
        function finish(reason, error) {
          if (!active) return;
          cancelAutoplayRetry?.();
          cancelAutoplayRetry = undefined;
          finalPosition = reason === 'finished' ? audio.currentTime : 0;
          active = false;
          audio.removeEventListener('ended', ended);
          audio.removeEventListener('error', failed);
          if (isEffect) {
            effectVoices.delete(voice);
            releaseElement(audio);
          } else {
            if (currentMusic === voice) currentMusic = undefined;
            if (ownMusic === voice) ownMusic = undefined;
          }
          if (error) reject(error);
          else resolve(reason);
        }
        const ended = () => {
          if (audio.ended) finish('finished');
        };
        const failed = () => finish(undefined, new Error('The browser soundtrack failed during playback.'));
        const voice = {
          ended: promise,
          get position() {
            return active ? audio.currentTime : finalPosition;
          },
          setVolume(value) {
            if (active) audio.volume = value;
          },
          stop() {
            if (active) {
              audio.pause();
              finish('stopped');
            }
          }
        };
        if (isEffect) effectVoices.add(voice);
        else currentMusic = ownMusic = voice;
        audio.addEventListener('ended', ended);
        audio.addEventListener('error', failed);
        const tryPlay = () => {
          try {
            const played = audio.play();
            if (played && typeof played.catch === 'function') {
              played.catch(error => {
                if (!active) return;
                if (isAutoplayBlocked(error)) {
                  cancelAutoplayRetry ??= enqueueAutoplayResume(() => {
                    cancelAutoplayRetry = undefined;
                    if (active && !signal.aborted) tryPlay();
                  });
                  return;
                }
                finish(undefined, error);
              });
            }
          } catch (error) {
            if (isAutoplayBlocked(error)) {
              cancelAutoplayRetry ??= enqueueAutoplayResume(() => {
                cancelAutoplayRetry = undefined;
                if (active && !signal.aborted) tryPlay();
              });
            } else {
              finish(undefined, error);
            }
          }
        };
        try {
          audio.currentTime = offset;
          audio.volume = 1;
          tryPlay();
        } catch (error) {
          finish(undefined, error);
        }
        return voice;
      },
      close() {
        ownMusic?.stop();
        for (const v of [...effectVoices]) v.stop();
        effectVoices.clear();
        releaseElement(baseAudio);
      }
    };
  };
}

/** Android sends an actual MediaPlayer completion. Position projects its last confirmed sample between reads. */
export function androidClassicMusic(host, scope, report) {
  let current,
    next = 0,
    paused = false;
  const effects = new Set();
  const now = () => globalThis.performance?.now?.() ?? Date.now();
  return {
    visibility(hidden) {
      current?.visibility(hidden);
      for (const v of effects) v.visibility(hidden);
      paused = hidden;
    },
    async load(path) {
      const { seconds } = await host.call('egret.music.describe', { path }, scope.signal);
      if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('The packaged soundtrack has no finite duration.');
      let own;
      const ownEffects = new Set();
      return {
        seconds,
        start(offset, mode = MUSIC) {
          const isEffect = mode === EFFECT;
          if (!isEffect) current?.stop();
          const id = ++next,
            ctl = new AbortController();
          let active = true,
            confirmed = false,
            position = offset,
            stamp = now(),
            ticket = 0;
          function at() {
            return Math.min(
              seconds,
              position + (active && confirmed && !paused ? Math.max(0, now() - stamp) / 1000 : 0)
            );
          }
          function sample() {
            const order = ++ticket;
            host.call('egret.music.position', { id }, ctl.signal).then(
              value => {
                if (active && order === ticket && Number.isFinite(value)) {
                  position = value;
                  stamp = now();
                  confirmed = true;
                }
              },
              error => {
                if (active && !scope.signal.aborted) report(error);
              }
            );
          }
          function retired() {
            if (!active) return;
            position = at();
            active = false;
            if (isEffect) {
              effects.delete(voice);
              ownEffects.delete(voice);
            } else {
              if (own === voice) own = undefined;
              if (current === voice) current = undefined;
            }
          }
          const pending = host.call('egret.music.once', { path, id, offset, volume: 1 }, ctl.signal);
          const voice = {
            ended: pending.then(
              result => {
                if (result === 'finished') {
                  position = seconds;
                  confirmed = false;
                }
                retired();
                return result;
              },
              error => {
                const stopped = !active;
                retired();
                if (!stopped) throw error;
                return 'stopped';
              }
            ),
            get position() {
              return at();
            },
            setVolume(volume) {
              if (active)
                host.call('egret.music.volume', { id, volume }, ctl.signal).catch(error => {
                  if (active && !scope.signal.aborted) report(error);
                });
            },
            visibility(hidden) {
              position = at();
              stamp = now();
              ticket++;
              if (!hidden && active) sample();
            },
            stop() {
              if (active) {
                retired();
                ctl.abort();
              }
            }
          };
          if (isEffect) {
            effects.add(voice);
            ownEffects.add(voice);
          } else current = own = voice;
          sample();
          return voice;
        },
        close() {
          own?.stop();
          for (const v of [...ownEffects]) v.stop();
          ownEffects.clear();
        }
      };
    }
  };
}
