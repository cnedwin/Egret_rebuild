// SPDX-License-Identifier: Apache-2.0
import { classicClock } from './game-clock.mjs';

// Classic tweens advance together on the owning Egret 7 game clock. A single
// tick may cross several actions, including the boundary between two steps.
const unchanged = value => value;
const power = exponent => value => value ** exponent;
const reverse = curve => value => 1 - curve(1 - value);
const symmetric = curve => value => (value < 0.5 ? curve(value * 2) / 2 : 1 - curve(2 - value * 2) / 2);

const getPowIn = pow => power(pow);
const getPowOut = pow => t => 1 - (1 - t) ** pow;
const getPowInOut = pow => t => ((t *= 2) < 1 ? 0.5 * t ** pow : 1 - 0.5 * Math.abs((2 - t) ** pow));
const getEase = amount => {
  const clamped = Math.max(-1, Math.min(1, Number(amount) || 0));
  return t => {
    if (clamped === 0) return t;
    if (clamped < 0) return t * (t * -clamped + 1 + clamped);
    return t * ((2 - t) * clamped + (1 - clamped));
  };
};
const expoIn = t => (t === 0 ? 0 : 2 ** (10 * (t - 1)));
const expoOut = t => (t === 1 ? 1 : 1 - 2 ** (-10 * t));
const expoInOut = t => {
  if (t === 0 || t === 1) return t;
  return (t *= 2) < 1 ? 0.5 * 2 ** (10 * (t - 1)) : 0.5 * (2 - 2 ** (-10 * (t - 1)));
};

const curves = {
  quad: power(2),
  cubic: power(3),
  quart: power(4),
  quint: power(5),
  sine: value => 1 - Math.cos((value * Math.PI) / 2),
  circ: value => 1 - Math.sqrt(1 - value * value)
};
const getBackIn = amount => t => t * t * ((amount + 1) * t - amount);
const getBackOut = amount => t => --t * t * ((amount + 1) * t + amount) + 1;
const getBackInOut = amount => {
  const s = amount * 1.525;
  return t => ((t *= 2) < 1 ? 0.5 * (t * t * ((s + 1) * t - s)) : 0.5 * ((t -= 2) * t * ((s + 1) * t + s) + 2));
};
const bounceOut = t => {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) return 7.5625 * (t -= 1.5 / 2.75) * t + 0.75;
  if (t < 2.5 / 2.75) return 7.5625 * (t -= 2.25 / 2.75) * t + 0.9375;
  return 7.5625 * (t -= 2.625 / 2.75) * t + 0.984375;
};
const bounceIn = reverse(bounceOut);
const bounceInOut = t => (t < 0.5 ? bounceIn(t * 2) * 0.5 : bounceOut(t * 2 - 1) * 0.5 + 0.5);
const getElasticIn = (amplitude, period) => {
  const pi2 = Math.PI * 2;
  return t => {
    if (t === 0 || t === 1) return t;
    const s = (period / pi2) * Math.asin(1 / amplitude);
    return -(amplitude * 2 ** (10 * (t -= 1)) * Math.sin(((t - s) * pi2) / period));
  };
};
const getElasticOut = (amplitude, period) => {
  const pi2 = Math.PI * 2;
  return t => {
    if (t === 0 || t === 1) return t;
    const s = (period / pi2) * Math.asin(1 / amplitude);
    return amplitude * 2 ** (-10 * t) * Math.sin(((t - s) * pi2) / period) + 1;
  };
};
const getElasticInOut = (amplitude, period) => {
  const pi2 = Math.PI * 2;
  return t => {
    if (t === 0 || t === 1) return t;
    const s = (period / pi2) * Math.asin(1 / amplitude);
    if ((t *= 2) < 1) return -0.5 * (amplitude * 2 ** (10 * (t -= 1)) * Math.sin(((t - s) * pi2) / period));
    return amplitude * 2 ** (-10 * (t -= 1)) * Math.sin(((t - s) * pi2) / period) * 0.5 + 1;
  };
};
const ease = {
  none: unchanged,
  linear: unchanged,
  get: getEase,
  getPowIn,
  getPowOut,
  getPowInOut,
  expoIn,
  expoOut,
  expoInOut,
  getBackIn,
  getBackOut,
  getBackInOut,
  backIn: getBackIn(1.7),
  backOut: getBackOut(1.7),
  backInOut: getBackInOut(1.7),
  bounceIn,
  bounceOut,
  bounceInOut,
  getElasticIn,
  getElasticOut,
  getElasticInOut,
  elasticIn: getElasticIn(1, 0.3),
  elasticOut: getElasticOut(1, 0.3),
  elasticInOut: getElasticInOut(1, 0.3 * 1.5)
};
for (const [name, curve] of Object.entries(curves)) {
  ease[name + 'In'] = curve;
  ease[name + 'Out'] = reverse(curve);
  ease[name + 'InOut'] = symmetric(curve);
}
const Ease = Object.freeze(ease);

function unsupported(message) {
  throw Object.assign(new Error(message), { code: 'LEGACY_TWEEN_UNSUPPORTED' });
}

function properties(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) unsupported('Expected a tween property object.');
  const entries = Object.entries(input);
  if (entries.some(([name]) => ['__proto__', 'prototype', 'constructor'].includes(name)))
    unsupported('Unsupported tween property name.');
  return entries;
}

function timeline(target, options, activate, deactivate, closed, notifyChange) {
  const entries = [],
    initial = new Map();
  let length = 0,
    position = 0,
    started = false,
    paused = true,
    sampled,
    startValues;

  function write(fields, receiver) {
    for (const [name, value] of fields) {
      if (paused || closed()) return;
      receiver[name] = value;
    }
  }
  function action(callback, fields) {
    entries.push({ kind: 'action', at: length, callback, fields });
  }
  function assignment(fields, receiver) {
    for (const [name] of fields) if (!initial.has(name)) initial.set(name, target[name] ?? null);
    action(() => write(fields, receiver), fields);
  }

  // A step holds every property in the chain, even one first set later.
  // Keep sparse assignments and materialize only the sampled step's starting values.
  function interpolateSegment(seg, snapshot) {
    if (seg.passive || !initial.size) return false;
    if (sampled !== seg || startValues.size !== initial.size) {
      sampled = seg;
      startValues = new Map(initial);
      for (const entry of snapshot) {
        if (entry === seg) break;
        if (entry.fields) for (const [name, value] of entry.fields) startValues.set(name, value);
      }
    }
    const ratio = seg.curve((position - seg.at) / (seg.until - seg.at), 0, 1, 1);
    for (const [name, a] of startValues) {
      if (paused || closed()) return false;
      const b = seg.ends?.has(name) ? seg.ends.get(name) : a;
      target[name] = ratio === 1 ? b : typeof a === 'number' && typeof b === 'number' ? a + (b - a) * ratio : a;
    }
    return true;
  }

  const handle = {
    get duration() {
      return length;
    },
    get position() {
      return position;
    },
    get paused() {
      return paused;
    },
    setPaused(value) {
      if (paused === Boolean(value)) return this;
      paused = Boolean(value);
      if (paused) deactivate(record);
      else activate(record);
      return this;
    },
    pause(tween) {
      const subject = tween || this;
      action(() => subject.setPaused?.(true));
      return this;
    },
    play(tween) {
      const subject = tween || this;
      action(() => subject.setPaused?.(false));
      return this;
    },
    to(values, duration = 0, curve) {
      if (curve !== undefined && curve !== null && typeof curve !== 'function')
        unsupported('Expected an easing function.');
      const fields = properties(values);
      const ms = Number(duration) || 0;
      if (!Number.isFinite(ms)) unsupported('Expected a finite tween duration.');
      if (ms > 0) {
        entries.push({
          kind: 'segment',
          at: length,
          until: length + ms,
          ends: new Map(fields),
          curve: curve || unchanged
        });
        length += ms;
      }
      assignment(fields, target);
      return this;
    },
    wait(duration, passive = false) {
      if (duration == null) return this;
      if (!Number.isFinite(duration)) unsupported('Expected a finite wait duration.');
      if (duration > 0) {
        entries.push({
          kind: 'segment',
          at: length,
          until: length + duration,
          curve: unchanged,
          passive: Boolean(passive)
        });
        length += duration;
      }
      return this;
    },
    call(callback, receiver, args = []) {
      if (typeof callback !== 'function' || !Array.isArray(args))
        unsupported('Expected a callback and argument array.');
      action(() => callback.apply(receiver || target, args));
      return this;
    },
    set(values, receiver = target) {
      assignment(properties(values), receiver || target);
      return this;
    }
  };

  const record = {
    target,
    handle,
    useTicks: options.useTicks === true,
    advance(step) {
      if (paused || closed() || !Number.isFinite(step) || step < 0) return;
      const previous = started ? position : -1;
      started = true;
      const next = position + step;
      const repeat = options.loop === true && length > 0;
      // Sample once per clock tick. An exact cycle boundary belongs to the ending step.
      position = repeat && next > length ? next % length || length : Math.min(length, next);
      if (position === previous) return;
      const snapshot = entries.slice();
      const current = snapshot.find(
        entry => entry.kind === 'segment' && entry.at <= position && position <= entry.until
      );
      let mutated = false;
      for (const entry of snapshot) {
        if (paused || closed()) return;
        if (entry === current) {
          if (interpolateSegment(entry, snapshot)) mutated = true;
        } else if (entry.kind === 'action') {
          const crossed = this.useTicks
            ? entry.at === position
            : position < previous
              ? entry.at > previous || entry.at <= position
              : entry.at > previous && entry.at <= position;
          if (crossed) {
            entry.callback();
            mutated = true;
          }
        }
      }
      if (closed() || paused) return;
      if (options.loop !== true && position >= length) handle.setPaused(true);
      if (mutated) notifyChange?.(handle);
    }
  };
  if (!options.paused) handle.setPaused(false);
  return handle;
}

const allowedTweenOptions = new Set([
  'paused',
  'override',
  'loop',
  'onChange',
  'onChangeObj',
  'ignoreGlobalPause',
  'useTicks'
]);

/** Resolve only registered own names; dispose cuts every timeline at its current value. */
export function createLegacyGameServices(game, resolveKnown, now = Date.now, events) {
  const epoch = now(),
    registered = new Map(),
    active = new Set(),
    suspendedByTarget = new WeakMap(),
    implementations = new Map();
  const scope = game.scope;
  let timer;
  function deactivate(record) {
    active.delete(record);
    if (!active.size) {
      timer?.dispose();
      timer = undefined;
    }
  }
  function activate(record) {
    if (scope.signal.aborted) return;
    active.add(record);
    timer ??= game.engine.clock.onTick(scope, tick => {
      // Egret 5 gives the most recently started tween the first update on this target.
      for (const item of [...active].reverse()) item.advance(item.useTicks ? 1 : tick.deltaSeconds * 1000);
    });
  }
  function removeTweens(target) {
    suspendedByTarget.delete(target);
    for (const item of [...active]) if (item.target === target) item.handle.setPaused(true);
  }
  function pauseTweens(target) {
    if (!target || (typeof target !== 'object' && typeof target !== 'function')) return;
    let bucket = suspendedByTarget.get(target);
    for (const item of [...active]) {
      if (item.target === target) {
        if (!bucket) suspendedByTarget.set(target, (bucket = new Set()));
        bucket.add(item.handle);
        item.handle.setPaused(true);
      }
    }
  }
  function resumeTweens(target) {
    if (!target || (typeof target !== 'object' && typeof target !== 'function')) return;
    const bucket = suspendedByTarget.get(target);
    if (!bucket) return;
    suspendedByTarget.delete(target);
    for (const handle of bucket) handle.setPaused(false);
  }
  function hasActiveTweens(target) {
    if (target === undefined) return active.size > 0;
    for (const item of active) if (item.target === target) return true;
    return false;
  }
  scope.signal.addEventListener(
    'abort',
    () => {
      for (const item of [...active]) item.handle.setPaused(true);
      registered.clear();
      implementations.clear();
    },
    { once: true }
  );
  function safeName(name) {
    return (
      typeof name === 'string' &&
      // Keep reflection names usable on both stock and no-ICU V8, including CJK class names.
      name
        .split('.')
        .every(part => /^[$A-Z_a-z\u3400-\u4dbf\u4e00-\u9fff][$\w\u3400-\u4dbf\u4e00-\u9fff]*$/.test(part)) &&
      !name.split('.').some(part => ['__proto__', 'prototype', 'constructor'].includes(part))
    );
  }
  function prototypeOf(value) {
    if (typeof value === 'function') return value.prototype;
    return value !== null && typeof value === 'object' ? Object.getPrototypeOf(value) : undefined;
  }
  function className(value) {
    const proto = prototypeOf(value);
    return proto
      ? (Object.getOwnPropertyDescriptor(proto, '__class__')?.value ?? proto.constructor?.name ?? '')
      : typeof value;
  }
  return {
    ...classicClock(game, events, now),
    getQualifiedClassName: className,
    getQualifiedSuperclassName(value) {
      const proto = prototypeOf(value);
      const parent = proto && Object.getPrototypeOf(proto);
      return parent?.constructor ? className(parent.constructor) : null;
    },
    is(value, name) {
      if (value && typeof value === 'object' && (name === 'egret.HashObject' || name === 'egret.IHashObject')) {
        const type = resolveKnown('egret.HashObject');
        if (typeof type === 'function' && value instanceof type) return true;
      }
      return (
        value !== null &&
        typeof value === 'object' &&
        Array.isArray(Object.getPrototypeOf(value)?.__types__) &&
        Object.getPrototypeOf(value).__types__.includes(name)
      );
    },
    registerImplementation(name, value) {
      if (scope.signal.aborted)
        throw Object.assign(new Error('Legacy binding is closed.'), { code: 'LEGACY_BINDINGS_CLOSED' });
      if (!safeName(name)) throw new TypeError('Expected a qualified interface name.');
      implementations.set(name, value);
    },
    getImplementation: name => implementations.get(name),
    getTimer: () => Math.floor(now() - epoch),
    getDefinitionByName(name) {
      if (scope.signal.aborted) return null;
      if (!safeName(name)) return null;
      if (registered.has(name)) return registered.get(name);
      return resolveKnown(name) ?? null;
    },
    registerClass(type, name, interfaces = []) {
      if (scope.signal.aborted)
        throw Object.assign(new Error('Legacy binding is closed.'), { code: 'LEGACY_BINDINGS_CLOSED' });
      if (typeof type !== 'function' || !safeName(name) || !Array.isArray(interfaces) || !interfaces.every(safeName))
        throw new TypeError('Expected a named legacy class and interface names.');
      Object.defineProperties(type.prototype, {
        __class__: { value: name, writable: true },
        __types__: { value: [...new Set([name, ...interfaces, ...(type.prototype.__types__ ?? [])])], writable: true }
      });
      registered.set(name, type);
    },
    Tween: Object.freeze({
      get(target, settings, pluginData, override) {
        if (scope.signal.aborted)
          throw Object.assign(new Error('Legacy binding is closed.'), { code: 'LEGACY_BINDINGS_CLOSED' });
        if (!target || !['object', 'function'].includes(typeof target)) unsupported('Expected a tween target.');
        const options = settings ?? {};
        if (
          pluginData != null ||
          Object.keys(options).some(key => !allowedTweenOptions.has(key)) ||
          (options.onChange !== undefined && typeof options.onChange !== 'function')
        )
          unsupported('Unsupported tween options.');
        if (override || options.override) removeTweens(target);
        const notifyChange = options.onChange
          ? () => {
              const event = events?.Event ? new events.Event('change') : { type: 'change' };
              options.onChange.call(options.onChangeObj ?? target, event);
            }
          : undefined;
        return timeline(target, options, activate, deactivate, () => scope.signal.aborted, notifyChange);
      },
      removeTweens,
      pauseTweens,
      resumeTweens,
      hasActiveTweens,
      removeAllTweens() {
        for (const item of [...active]) item.handle.setPaused(true);
      }
    }),
    Ease
  };
}
