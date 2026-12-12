// SPDX-License-Identifier: Apache-2.0
// Runtime bridge for Egret 5 particle.GravityParticleSystem onto Egret 7 createParticleEmitter / Mesh2D.

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function pairRange(center, variance, minBound = -Infinity) {
  const c = num(center, 0);
  const v = Math.abs(num(variance, 0));
  const lo = Math.max(minBound, c - v);
  const hi = Math.max(lo, c + v);
  return [lo, hi];
}

function parseColorHex(cfg, prefix, fallback = 0xffffff) {
  const obj = cfg?.[prefix + 'Color'];
  if (obj && typeof obj === 'object') {
    const r = clamp(Math.round(num(obj.red, 1) * (num(obj.red, 1) <= 1 ? 255 : 1)), 0, 255);
    const g = clamp(Math.round(num(obj.green, 1) * (num(obj.green, 1) <= 1 ? 255 : 1)), 0, 255);
    const b = clamp(Math.round(num(obj.blue, 1) * (num(obj.blue, 1) <= 1 ? 255 : 1)), 0, 255);
    return (r << 16) | (g << 8) | b;
  }
  if (
    cfg?.[prefix + 'Red'] !== undefined ||
    cfg?.[prefix + 'Green'] !== undefined ||
    cfg?.[prefix + 'Blue'] !== undefined
  ) {
    const r = clamp(Math.round(num(cfg[prefix + 'Red'], 255)), 0, 255);
    const g = clamp(Math.round(num(cfg[prefix + 'Green'], 255)), 0, 255);
    const b = clamp(Math.round(num(cfg[prefix + 'Blue'], 255)), 0, 255);
    return (r << 16) | (g << 8) | b;
  }
  return fallback;
}

function srgbToLinear(byte) {
  const s = clamp(byte, 0, 255) / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** Lightweight self-contained fallback emitter using sdk.Mesh2D + sdk.createTexturedGeometry2D when sdk.createParticleEmitter is absent. */
function createFallbackEmitter(sdk, options) {
  const maxParticles = options.maxParticles ?? 256;
  const rate = options.rate ?? 40;
  const lifetime = options.lifetime ?? [1, 1];
  const speed = options.speed ?? [80, 80];
  const angle = options.angle ?? [0, 360];
  const startScale = options.startScale ?? [1, 1];
  const endScale = options.endScale ?? [1, 1];
  const rotation0 = options.rotation ?? [0, 0];
  const spin = options.spin ?? [0, 0];
  const startAlpha = options.startAlpha ?? 1;
  const endAlpha = options.endAlpha ?? 0;
  const startColor = options.startColor ?? 0xffffff;
  const endColor = options.endColor ?? 0xffffff;
  const gravity = options.gravity ?? { x: 0, y: 0 };
  const radialRange = options.radialAcceleration ?? [0, 0];
  const tangentialRange = options.tangentialAcceleration ?? [0, 0];
  const width = options.size?.width ?? 16;
  const height = options.size?.height ?? 16;
  const shape = options.shape ?? { kind: 'point' };
  const lease = options.texture;
  const uvCoords = options.uvCoords ?? [0, 0, 1, 0, 1, 1, 0, 1];
  let duration = options.duration;

  const STRIDE = 14;
  const data = new Float64Array(maxParticles * STRIDE);
  let alive = 0,
    debt = 0,
    time = 0,
    running = Boolean(options.running),
    closed = false,
    x = 0,
    y = 0,
    rng = 0x12345678;

  const rand = () => {
    rng = (rng + 0x6d2b79f5) | 0;
    let t = Math.imul(rng ^ (rng >>> 15), 1 | rng);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = pair => (pair[0] === pair[1] ? pair[0] : pair[0] + (pair[1] - pair[0]) * rand());

  const display = new sdk.DisplayObjectContainer();
  if (options.blendMode) display.blendMode = options.blendMode;
  let mesh;

  function spawn(count) {
    for (let n = 0; n < count; n++) {
      if (alive >= maxParticles) break;
      let px = x,
        py = y;
      if (shape.kind === 'rectangle') {
        px += (rand() - 0.5) * shape.width;
        py += (rand() - 0.5) * shape.height;
      }
      const dir = (pick(angle) * Math.PI) / 180;
      const spd = pick(speed);
      const at = alive * STRIDE;
      data[at] = px;
      data[at + 1] = py;
      data[at + 2] = Math.cos(dir) * spd;
      data[at + 3] = Math.sin(dir) * spd;
      data[at + 4] = 0;
      data[at + 5] = Math.max(0.01, pick(lifetime));
      data[at + 6] = pick(startScale);
      data[at + 7] = pick(endScale);
      data[at + 8] = pick(rotation0);
      data[at + 9] = pick(spin);
      data[at + 10] = x;
      data[at + 11] = y;
      data[at + 12] = pick(radialRange);
      data[at + 13] = pick(tangentialRange);
      alive++;
    }
  }

  function draw() {
    if (alive === 0 || !lease) {
      if (mesh) mesh.visible = false;
      return;
    }
    const positions = new Float64Array(alive * 8),
      uvs = new Float64Array(alive * 8),
      lightColors = new Float64Array(alive * 16),
      indices = new Uint32Array(alive * 6);
    for (let i = 0; i < alive; i++) {
      const at = i * STRIDE;
      const t = Math.min(1, data[at + 4] / data[at + 5]);
      const scale = data[at + 6] + (data[at + 7] - data[at + 6]) * t;
      const alpha = startAlpha + (endAlpha - startAlpha) * t;
      const rot = ((data[at + 8] + data[at + 9] * data[at + 4]) * Math.PI) / 180;
      const hw = (width * scale) / 2,
        hh = (height * scale) / 2,
        cos = Math.cos(rot),
        sin = Math.sin(rot),
        px = data[at],
        py = data[at + 1];
      const corners = [
        [-hw, -hh],
        [hw, -hh],
        [hw, hh],
        [-hw, hh]
      ];
      for (let k = 0; k < 4; k++) {
        const [cx, cy] = corners[k];
        positions[i * 8 + k * 2] = px + cx * cos - cy * sin;
        positions[i * 8 + k * 2 + 1] = py + cx * sin + cy * cos;
      }
      uvs.set(uvCoords, i * 8);
      const r = srgbToLinear(Math.round(((startColor >> 16) & 255) * (1 - t) + ((endColor >> 16) & 255) * t));
      const g = srgbToLinear(Math.round(((startColor >> 8) & 255) * (1 - t) + ((endColor >> 8) & 255) * t));
      const b = srgbToLinear(Math.round((startColor & 255) * (1 - t) + (endColor & 255) * t));
      for (let k = 0; k < 4; k++) lightColors.set([r, g, b, alpha], i * 16 + k * 4);
      indices.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    }
    const geometry = sdk.createTexturedGeometry2D({ positions, uvs, lightColors, indices });
    if (!mesh) {
      mesh = new sdk.Mesh2D(lease, geometry);
      mesh.touchEnabled = false;
      display.addChild(mesh);
    } else {
      mesh.setContent(lease, geometry);
      mesh.visible = true;
    }
  }

  return {
    display,
    get x() {
      return x;
    },
    set x(v) {
      x = num(v, 0);
    },
    get y() {
      return y;
    },
    set y(v) {
      y = num(v, 0);
    },
    get running() {
      return running;
    },
    get alive() {
      return alive;
    },
    start(nextDuration) {
      if (closed) return;
      duration = nextDuration;
      time = 0;
      running = true;
    },
    stop() {
      running = false;
    },
    clear() {
      alive = 0;
      debt = 0;
      draw();
    },
    update(seconds) {
      if (closed || seconds <= 0) return;
      for (let i = 0; i < alive; ) {
        const at = i * STRIDE;
        data[at + 4] += seconds;
        if (data[at + 4] >= data[at + 5]) {
          alive--;
          data.copyWithin(at, alive * STRIDE, alive * STRIDE + STRIDE);
          continue;
        }
        let ax = gravity.x,
          ay = gravity.y;
        const radialAcc = data[at + 12],
          tangentialAcc = data[at + 13];
        if (radialAcc !== 0 || tangentialAcc !== 0) {
          let ux = data[at] - data[at + 10],
            uy = data[at + 1] - data[at + 11],
            len = Math.hypot(ux, uy);
          if (len === 0) {
            ux = data[at + 2];
            uy = data[at + 3];
            len = Math.hypot(ux, uy);
          }
          if (len > 0) {
            ux /= len;
            uy /= len;
            ax += radialAcc * ux - tangentialAcc * uy;
            ay += radialAcc * uy + tangentialAcc * ux;
          }
        }
        data[at + 2] += ax * seconds;
        data[at + 3] += ay * seconds;
        data[at] += data[at + 2] * seconds;
        data[at + 1] += data[at + 3] * seconds;
        i++;
      }
      if (running) {
        const span = duration === undefined ? seconds : Math.max(0, Math.min(seconds, duration - time));
        debt += rate * span;
        const count = Math.floor(debt + 1e-9);
        debt = Math.max(0, debt - count);
        spawn(count);
        if (duration !== undefined && time + seconds >= duration) running = false;
      }
      time += seconds;
      draw();
    },
    dispose() {
      if (closed) return;
      closed = true;
      running = false;
      alive = 0;
      mesh?.dispose();
      display.dispose();
    }
  };
}

export function createLegacyParticles({ sdk, game, Container, resolveLease, resolveParticleTexture, observe }) {
  const activeSystems = new Set();
  let sharedClockSub;

  function ensureSharedClock() {
    if (sharedClockSub || activeSystems.size === 0 || game.scope?.signal?.aborted) return;
    sharedClockSub = game.engine.clock.onTick(game.scope, tick => {
      for (const sys of [...activeSystems]) {
        if (sys.isDisposed) {
          activeSystems.delete(sys);
          continue;
        }
        sys._advanceParticleTick(tick.deltaSeconds);
      }
      if (activeSystems.size === 0 && sharedClockSub) {
        sharedClockSub.dispose();
        sharedClockSub = undefined;
      }
    });
  }
  game.scope?.signal?.addEventListener?.(
    'abort',
    () => {
      activeSystems.clear();
      sharedClockSub?.dispose();
      sharedClockSub = undefined;
    },
    { once: true }
  );

  function computeSubframeUvCoords(frame, pageW, pageH) {
    if (!frame || !(pageW > 0 && pageH > 0)) return undefined;
    const rotated = frame.rotated === true;
    const w = frame.width;
    const h = frame.height;
    if (!rotated) {
      const u0 = frame.x / pageW;
      const v0 = frame.y / pageH;
      const u1 = (frame.x + w) / pageW;
      const v1 = (frame.y + h) / pageH;
      return [u0, v0, u1, v0, u1, v1, u0, v1];
    }
    // quarterTurn === 1: top-left (s=0,t=0)->(x=h,y=0), top-right (s=w,t=0)->(x=h,y=w),
    // bottom-right (s=w,t=h)->(x=0,y=w), bottom-left (s=0,t=h)->(x=0,y=0)
    const xL = frame.x / pageW;
    const xR = (frame.x + h) / pageW;
    const yT = frame.y / pageH;
    const yB = (frame.y + w) / pageH;
    return [xR, yT, xR, yB, xL, yB, xL, yT];
  }

  class ParticleSystem extends Container {
    #emitter;
    #config;
    #texture;
    #emitterX = 0;
    #emitterY = 0;
    #emissionRate;
    #maxParticles;
    #lastDurationSec;
    #pendingSerial = 0;
    #desiredRunning = false;

    constructor(texture, emissionTime = 100) {
      super();
      this.touchChildren = false;
      this.#texture = texture;
      this.#emissionRate = Math.max(1, 1000 / Math.max(1, num(emissionTime, 100)));
    }

    _initConfig(texture, config) {
      this.#texture = texture;
      this.#config = config && typeof config === 'object' ? config : {};
      const c = this.#config;
      this.#emitterX = num(c.emitter?.x, 0);
      this.#emitterY = num(c.emitter?.y, 0);
      this.#maxParticles = clamp(Math.round(num(c.maxParticles, 200)), 1, 16384);
      const meanLifeSec = Math.max(0.05, num(c.lifespan, 1000) / 1000);
      this.#emissionRate = this.#maxParticles / meanLifeSec;
      this.#rebuildEmitter(false, undefined);
    }

    #resolveTextureForEmitter() {
      if (typeof resolveParticleTexture === 'function') {
        return resolveParticleTexture(this.#texture);
      }
      return { lease: resolveLease?.(this.#texture), pending: null, entry: undefined };
    }

    #rebuildEmitter(running, durationSec, explicitLease = undefined, uvCoords = undefined) {
      this.#emitter?.dispose();
      this.#emitter = undefined;
      this.#lastDurationSec = durationSec;
      this.#desiredRunning = running;
      let lease = explicitLease;
      let useFallbackUv = uvCoords;
      if (!lease) {
        const resolved = this.#resolveTextureForEmitter();
        lease = resolved?.lease;
        if (!lease && resolved?.pending) {
          const serial = ++this.#pendingSerial;
          const runTask = resolved.pending.then(readyLease => {
            if (!readyLease || this.isDisposed || serial !== this.#pendingSerial) return;
            const keepRunning = this.#desiredRunning;
            const keepDuration = this.#lastDurationSec;
            this.#rebuildEmitter(keepRunning, keepDuration, readyLease, undefined);
            if (keepRunning) {
              activeSystems.add(this);
              ensureSharedClock();
            }
          });
          if (typeof observe === 'function') observe(runTask);
          else void runTask.catch(() => {});
          if (resolved.entry?.sheet && resolved.entry.page?.value && resolved.entry.frame) {
            lease = resolved.entry.page;
            useFallbackUv = computeSubframeUvCoords(
              resolved.entry.frame,
              resolved.entry.page.value.width,
              resolved.entry.page.value.height
            );
          }
        } else if (!lease && resolved?.entry?.sheet && resolved.entry.page?.value && resolved.entry.frame) {
          lease = resolved.entry.page;
          useFallbackUv = computeSubframeUvCoords(
            resolved.entry.frame,
            resolved.entry.page.value.width,
            resolved.entry.page.value.height
          );
        }
      }
      if (!lease || lease.tiles) return;
      const c = this.#config ?? {};
      const texW = Math.max(1, this.#texture?.textureWidth ?? lease.value?.width ?? 16);
      const texH = Math.max(1, this.#texture?.textureHeight ?? lease.value?.height ?? 16);
      const lifeLo = Math.max(0.01, (num(c.lifespan, 1000) - Math.abs(num(c.lifespanVariance, 0))) / 1000);
      const lifeHi = Math.max(lifeLo, (num(c.lifespan, 1000) + Math.abs(num(c.lifespanVariance, 0))) / 1000);
      const startSize = pairRange(num(c.startSize, texW), num(c.startSizeVariance, 0), 0);
      const rawEnd = num(c.endSize, startSize[0]);
      const endSize = rawEnd < 0 ? startSize : pairRange(rawEnd, num(c.endSizeVariance, 0), 0);
      const varX = Math.abs(num(c.emitterVariance?.x, 0)) * 2;
      const varY = Math.abs(num(c.emitterVariance?.y, 0)) * 2;
      const dst = c.blendFactorDestination;
      const additive = dst === 'one' || dst === 1 || dst === 772;
      const radialAcceleration = pairRange(num(c.radialAcceleration, 0), num(c.radialAccelerationVariance, 0));
      const tangentialAcceleration = pairRange(
        num(c.tangentialAcceleration, 0),
        num(c.tangentialAccelerationVariance, 0)
      );
      const opts = {
        texture: lease,
        maxParticles: this.#maxParticles ?? 200,
        rate: Math.max(0, this.#emissionRate ?? 30),
        lifetime: [lifeLo, lifeHi],
        speed: pairRange(num(c.speed, 0), num(c.speedVariance, 0)),
        angle: pairRange(num(c.emitAngle ?? c.englobing, 0), num(c.emitAngleVariance, 0)),
        gravity: { x: num(c.gravity?.x, 0), y: num(c.gravity?.y, 0) },
        radialAcceleration,
        tangentialAcceleration,
        size: { width: texW, height: texH },
        startScale: [startSize[0] / texW, startSize[1] / texW],
        endScale: [endSize[0] / texW, endSize[1] / texW],
        rotation: pairRange(num(c.startRotation, 0), num(c.startRotationVariance, 0)),
        spin: pairRange(num(c.endRotation, 0) / lifeHi, num(c.endRotationVariance, 0) / lifeHi),
        startAlpha: clamp(num(c.startAlpha, 1), 0, 1),
        endAlpha: clamp(num(c.endAlpha, 0), 0, 1),
        startColor: parseColorHex(c, 'start', 0xffffff),
        endColor: parseColorHex(c, 'end', 0xffffff),
        shape: varX > 0 || varY > 0 ? { kind: 'rectangle', width: varX, height: varY } : { kind: 'point' },
        blendMode: additive ? 'add' : 'normal',
        running,
        ...(durationSec !== undefined && durationSec > 0 ? { duration: durationSec } : {}),
        ...(useFallbackUv ? { uvCoords: useFallbackUv } : {})
      };
      this.#emitter =
        !useFallbackUv && typeof sdk.createParticleEmitter === 'function'
          ? sdk.createParticleEmitter(opts)
          : createFallbackEmitter(sdk, opts);
      this.#emitter.x = this.#emitterX;
      this.#emitter.y = this.#emitterY;
      this.#emitter.display.touchEnabled = false;
      super.addChild(this.#emitter.display);
    }

    get emitterX() {
      return this.#emitterX;
    }
    set emitterX(v) {
      this.#emitterX = num(v, 0);
      if (this.#emitter) this.#emitter.x = this.#emitterX;
    }
    get emitterY() {
      return this.#emitterY;
    }
    set emitterY(v) {
      this.#emitterY = num(v, 0);
      if (this.#emitter) this.#emitter.y = this.#emitterY;
    }
    get maxParticles() {
      return this.#maxParticles ?? 200;
    }
    set maxParticles(v) {
      this.#maxParticles = clamp(Math.round(num(v, 200)), 1, 16384);
    }
    get numParticles() {
      return this.#emitter?.alive ?? 0;
    }
    get isPlaying() {
      return Boolean(this.#emitter ? this.#emitter.running : this.#desiredRunning);
    }

    changeTexture(texture) {
      const wasRunning = this.isPlaying;
      this.#pendingSerial++;
      this.#texture = texture;
      this.#rebuildEmitter(wasRunning, this.#lastDurationSec);
    }

    _advanceParticleTick(deltaSeconds) {
      if (this.isDisposed) {
        activeSystems.delete(this);
        return;
      }
      if (!this.#emitter) return;
      if (!this.stage) return;
      const wasRunning = this.#emitter.running;
      this.#emitter.update(deltaSeconds);
      if (!this.#emitter.running) {
        this.#desiredRunning = false;
      }
      if (!this.#emitter.running && this.#emitter.alive === 0) {
        activeSystems.delete(this);
        if (wasRunning) {
          this.dispatchEventWith('complete');
        }
      }
    }

    start(duration = -1) {
      if (this.isDisposed) return;
      this.#desiredRunning = true;
      const cfgDur = num(this.#config?.duration, -1);
      const effectiveMs = duration >= 0 ? duration : cfgDur;
      const durationSec = effectiveMs > 0 ? effectiveMs / 1000 : undefined;
      if (!this.#emitter || durationSec !== undefined || this.#lastDurationSec !== undefined) {
        this.#rebuildEmitter(true, durationSec);
      } else {
        this.#emitter.start();
      }
      activeSystems.add(this);
      ensureSharedClock();
    }

    stop(clear = false) {
      this.#desiredRunning = false;
      this.#emitter?.stop();
      if (clear) this.#emitter?.clear();
      if (clear || !this.#emitter || this.#emitter.alive === 0) {
        activeSystems.delete(this);
        if (activeSystems.size === 0 && sharedClockSub) {
          sharedClockSub.dispose();
          sharedClockSub = undefined;
        }
      }
    }

    dispose() {
      this.#pendingSerial++;
      this.#desiredRunning = false;
      activeSystems.delete(this);
      if (activeSystems.size === 0 && sharedClockSub) {
        sharedClockSub.dispose();
        sharedClockSub = undefined;
      }
      this.#emitter?.dispose();
      this.#emitter = undefined;
      super.dispose();
    }
  }

  class GravityParticleSystem extends ParticleSystem {
    constructor(texture, config) {
      super(texture, 100);
      this._initConfig(texture, config);
    }
  }

  return Object.freeze({ ParticleSystem, GravityParticleSystem });
}
