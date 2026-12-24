// SPDX-License-Identifier: Apache-2.0
// A migrated filter belongs to one game and borrows the display tree's existing effect group.
const identity = Object.freeze([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]);
const degreesToRadians = Math.PI / 180;
function problem(code, message) {
  return Object.assign(new Error(message), { code });
}
function copyMatrix(source) {
  const m = Array.from(source ?? identity);
  if (m.length !== 20 || !m.every(x => Number.isFinite(x) && Math.abs(x) <= 65536))
    throw new RangeError('Expected a 4 by 5 colour matrix with finite coefficients.');
  return Object.freeze(m);
}
function checkColor(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffff)
    throw new RangeError('Expected a 24-bit RGB filter colour.');
  return value;
}
function checkUnit(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)
    throw new RangeError('Expected a filter alpha between zero and one.');
  return value;
}
function checkStrength(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 255)
    throw new RangeError('Expected a filter strength between 0 and 255.');
  return value;
}

/**
 * The shaders of the engine for the classic `egret.CustomFilter`, or nothing in an engine without them. The displays of a
 * converted game have a `filters` of their own, so the one of the engine is reached beneath it.
 */
export function engineShaders(sdk) {
  if (typeof sdk.CustomFilter !== 'function') return undefined;
  let at = sdk.Sprite?.prototype,
    own;
  while (at && !(own = Object.getOwnPropertyDescriptor(at, 'filters'))) at = Object.getPrototypeOf(at);
  if (!own?.set) return undefined;
  return { CustomFilter: sdk.CustomFilter, put: (node, filters) => own.set.call(node, filters) };
}

/** @param shaders what `engineShaders` gives. */
export function createClassicFilters(signal, sharedEffects, HashObject, shaders) {
  const byNode = new Map();
  const states = new WeakMap();

  function refreshAttached(state, mutate) {
    const captured = [];
    for (const node of state.nodes) {
      const row = byNode.get(node);
      if (row && !signal.aborted && !node.isDisposed) captured.push([node, row, base(node, row)]);
    }
    const previous = { ...state };
    mutate(state);
    try {
      for (const [node, row, original] of captured) applyChain(node, row, row.filters, original);
    } catch (error) {
      Object.assign(state, previous);
      for (const [node, row, original] of captured) {
        try {
          applyChain(node, row, row.filters, original);
        } catch {
          /* Preserve atomic rollback across previously updated nodes. */
        }
      }
      throw error;
    }
  }

  class ColorMatrixFilter extends HashObject {
    constructor(matrix = null) {
      super();
      states.set(this, { kind: 'matrix', matrix: copyMatrix(matrix), nodes: new Set() });
    }
    get matrix() {
      return states.get(this).matrix.slice();
    }
    set matrix(source) {
      const next = copyMatrix(source);
      refreshAttached(states.get(this), state => {
        state.matrix = next;
      });
    }
  }

  class BlurFilter extends HashObject {
    constructor(blurX = 4, blurY = 4, quality = 1) {
      super();
      states.set(this, { kind: 'blur', blurX, blurY, quality, nodes: new Set() });
    }
    get blurX() {
      return states.get(this).blurX;
    }
    set blurX(value) {
      refreshAttached(states.get(this), s => (s.blurX = value));
    }
    get blurY() {
      return states.get(this).blurY;
    }
    set blurY(value) {
      refreshAttached(states.get(this), s => (s.blurY = value));
    }
    get quality() {
      return states.get(this).quality;
    }
    set quality(value) {
      states.get(this).quality = value;
    }
  }

  class GlowFilter extends HashObject {
    constructor(
      color = 0xff0000,
      alpha = 1,
      blurX = 6,
      blurY = 6,
      strength = 2,
      quality = 1,
      inner = false,
      knockout = false
    ) {
      super();
      states.set(this, {
        kind: 'glow',
        color: checkColor(color),
        alpha: checkUnit(alpha),
        blurX,
        blurY,
        strength: checkStrength(strength),
        quality,
        inner: Boolean(inner),
        knockout: Boolean(knockout),
        nodes: new Set()
      });
    }
    get color() {
      return states.get(this).color;
    }
    set color(value) {
      const c = checkColor(value);
      refreshAttached(states.get(this), s => (s.color = c));
    }
    get alpha() {
      return states.get(this).alpha;
    }
    set alpha(value) {
      const a = checkUnit(value);
      refreshAttached(states.get(this), s => (s.alpha = a));
    }
    get blurX() {
      return states.get(this).blurX;
    }
    set blurX(value) {
      refreshAttached(states.get(this), s => (s.blurX = value));
    }
    get blurY() {
      return states.get(this).blurY;
    }
    set blurY(value) {
      refreshAttached(states.get(this), s => (s.blurY = value));
    }
    get strength() {
      return states.get(this).strength;
    }
    set strength(value) {
      const st = checkStrength(value);
      refreshAttached(states.get(this), s => (s.strength = st));
    }
    get quality() {
      return states.get(this).quality;
    }
    set quality(value) {
      states.get(this).quality = value;
    }
    get inner() {
      return states.get(this).inner;
    }
    set inner(value) {
      refreshAttached(states.get(this), s => (s.inner = Boolean(value)));
    }
    get knockout() {
      return states.get(this).knockout;
    }
    set knockout(value) {
      refreshAttached(states.get(this), s => (s.knockout = Boolean(value)));
    }
  }

  class DropShadowFilter extends GlowFilter {
    constructor(
      distance = 4,
      angle = 45,
      color = 0,
      alpha = 1,
      blurX = 4,
      blurY = 4,
      strength = 1,
      quality = 1,
      inner = false,
      knockout = false,
      hideObject = false
    ) {
      super(color, alpha, blurX, blurY, strength, quality, inner, knockout);
      const state = states.get(this);
      state.kind = 'shadow';
      state.distance = distance;
      state.angle = angle;
      state.hideObject = Boolean(hideObject);
    }
    get distance() {
      return states.get(this).distance;
    }
    set distance(value) {
      refreshAttached(states.get(this), s => (s.distance = value));
    }
    get angle() {
      return states.get(this).angle;
    }
    set angle(value) {
      refreshAttached(states.get(this), s => (s.angle = value));
    }
    get hideObject() {
      return states.get(this).hideObject;
    }
    set hideObject(value) {
      refreshAttached(states.get(this), s => (s.hideObject = Boolean(value)));
    }
  }

  /** The sources go to the engine as they are. It reads `uniforms` in every frame, so changing a number is enough. */
  class CustomFilter extends HashObject {
    constructor(vertexSrc, fragmentSrc, uniforms = {}) {
      super();
      if (!shaders)
        throw problem(
          'LEGACY_SHADER_UNSUPPORTED',
          'There is no `CustomFilter` here. In a browser the shaders of a game need Egret 7.5.0 or later; the Android player of converted games does not run them.'
        );
      states.set(this, {
        kind: 'shader',
        uniforms,
        own: new shaders.CustomFilter(vertexSrc ?? '', fragmentSrc ?? '', uniforms),
        nodes: new Set()
      });
    }
    get type() {
      return 'custom';
    }
    get uniforms() {
      return states.get(this).uniforms;
    }
    get padding() {
      return states.get(this).own.padding;
    }
    set padding(value) {
      // The engine takes 256 at most, and Egret 5 took anything.
      states.get(this).own.padding = Math.min(Math.max(Number(value) || 0, 0), 256);
    }
    /** Egret 5 wanted to be told of new numbers where a game ran natively. */
    onPropertyChange() {}
  }

  function sameGlow(a, b) {
    return (
      Boolean(a) === Boolean(b) &&
      (!a ||
        (a.color === b.color &&
          a.alpha === b.alpha &&
          a.blur === b.blur &&
          a.strength === b.strength &&
          a.inner === b.inner &&
          a.knockout === b.knockout &&
          a.offsetX === b.offsetX &&
          a.offsetY === b.offsetY))
    );
  }

  function base(node, row) {
    const current = node.renderEffect;
    if (!current) return undefined;
    if (row && current === row.applied) return row.base;
    const fields = { ...current };
    if (fields.colorMatrix !== undefined && row?.ownedMatrix) {
      const previous = row.applied?.colorMatrix;
      if (!previous || !fields.colorMatrix.every((value, i) => value === previous[i]))
        throw problem('LEGACY_FILTER_CONFLICT', 'The display already owns a different colour matrix.');
      delete fields.colorMatrix;
    } else if (fields.colorMatrix !== undefined && !row?.ownedMatrix) {
      // External colorMatrix already present before attaching or replacing a matrix filter.
    }
    if (row?.ownedBlur) {
      if (fields.blurRadius !== row.applied?.blurRadius)
        throw problem('LEGACY_FILTER_CONFLICT', 'The display already owns a different blur radius.');
      delete fields.blurRadius;
    }
    if (row?.ownedGlow) {
      if (!sameGlow(fields.glow, row.applied?.glow))
        throw problem('LEGACY_FILTER_CONFLICT', 'The display already owns a different glow effect.');
      delete fields.glow;
    }
    return Object.keys(fields).some(key => key !== 'blurRadius' || fields.blurRadius !== 0) ? fields : undefined;
  }

  function buildEffect(filters, original) {
    let colorMatrix, blurRadius, glow;
    for (const filter of filters) {
      const state = states.get(filter);
      if (!state) throw problem('LEGACY_FILTER_UNSUPPORTED', 'Expected a migrated filter from the same game.');
      if (state.kind === 'matrix') {
        if (colorMatrix !== undefined)
          throw problem('LEGACY_FILTER_CHAIN_UNSUPPORTED', 'At most one ColorMatrixFilter may be active per node.');
        if (original?.colorMatrix !== undefined)
          throw problem('LEGACY_FILTER_CONFLICT', 'The display already owns a different colour matrix.');
        colorMatrix = state.matrix;
      } else if (state.kind === 'blur') {
        if (blurRadius !== undefined)
          throw problem('LEGACY_FILTER_CHAIN_UNSUPPORTED', 'At most one BlurFilter may be active per node.');
        if (
          !Number.isFinite(state.blurX) ||
          !Number.isFinite(state.blurY) ||
          state.blurX < 0 ||
          state.blurY < 0 ||
          state.blurX > 8 ||
          state.blurY > 8
        )
          throw problem(
            'LEGACY_FILTER_RADIUS_UNSUPPORTED',
            'The requested classic radii exceed the shared isotropic effect range.'
          );
        blurRadius = Math.round((state.blurX + state.blurY) / 2);
      } else {
        if (glow !== undefined)
          throw problem('LEGACY_FILTER_CHAIN_UNSUPPORTED', 'At most one GlowFilter or DropShadowFilter may be active.');
        if (
          !Number.isFinite(state.blurX) ||
          !Number.isFinite(state.blurY) ||
          state.blurX < 0 ||
          state.blurY < 0 ||
          state.blurX > 16 ||
          state.blurY > 16
        )
          throw problem(
            'LEGACY_FILTER_RADIUS_UNSUPPORTED',
            'The requested classic radii exceed the shared isotropic effect range.'
          );
        if (original?.glow !== undefined || original?.outline !== undefined)
          throw problem('LEGACY_FILTER_CONFLICT', 'The display already owns a glow or outline effect.');
        let offsetX = 0,
          offsetY = 0;
        if (state.kind === 'shadow') {
          if (!Number.isFinite(state.distance) || !Number.isFinite(state.angle))
            throw problem('LEGACY_FILTER_RADIUS_UNSUPPORTED', 'Expected finite drop-shadow distance and angle.');
          const rad = state.angle * degreesToRadians;
          offsetX = Math.round(state.distance * Math.cos(rad) * 1000) / 1000;
          offsetY = Math.round(state.distance * Math.sin(rad) * 1000) / 1000;
          if (Math.abs(offsetX) > 256 || Math.abs(offsetY) > 256)
            throw problem('LEGACY_FILTER_RADIUS_UNSUPPORTED', 'Drop-shadow offset exceeds 256 logical pixels.');
        }
        glow = Object.freeze({
          color: state.color,
          alpha: state.alpha,
          blur: Math.round(((state.blurX + state.blurY) / 2) * 1000) / 1000,
          strength: state.strength,
          inner: state.inner,
          knockout: state.kind === 'shadow' ? Boolean(state.knockout || state.hideObject) : state.knockout,
          offsetX,
          offsetY
        });
      }
    }
    return {
      effect: {
        ...original,
        ...(blurRadius !== undefined ? { blurRadius } : {}),
        ...(colorMatrix !== undefined ? { colorMatrix } : {}),
        ...(glow !== undefined ? { glow } : {})
      },
      ownedMatrix: colorMatrix !== undefined,
      ownedBlur: blurRadius !== undefined,
      ownedGlow: glow !== undefined
    };
  }

  function applyChain(node, row, filters, original) {
    const built = buildEffect(filters, original);
    row.base = original;
    row.ownedMatrix = built.ownedMatrix;
    row.ownedBlur = built.ownedBlur;
    row.ownedGlow = built.ownedGlow;
    node.renderEffect = built.effect;
    row.applied = node.renderEffect;
  }

  function release(node) {
    const row = byNode.get(node);
    if (row) {
      for (const f of row.filters) states.get(f)?.nodes.delete(node);
      if (row.shaders && !node.isDisposed) shaders.put(node, []);
      byNode.delete(node);
    }
  }

  signal.addEventListener(
    'abort',
    () => {
      for (const node of [...byNode.keys()]) release(node);
    },
    { once: true }
  );

  return {
    types: {
      ColorMatrixFilter,
      BlurFilter,
      GlowFilter,
      DropShadowFilter,
      CustomFilter,
      BitmapFilterQuality: Object.freeze({ LOW: 1, MEDIUM: 2, HIGH: 3 })
    },
    release,
    read(node) {
      const row = byNode.get(node);
      return row ? row.filters.slice() : null;
    },
    apply(node, filters) {
      const row = byNode.get(node);
      if (filters == null || (Array.isArray(filters) && filters.length === 0)) {
        if (row?.shaders) release(node);
        else if (row) {
          const current = node.renderEffect;
          const matrixReplaced =
            row.ownedMatrix &&
            current?.colorMatrix &&
            !current.colorMatrix.every((v, i) => v === row.applied?.colorMatrix?.[i]);
          if (!matrixReplaced) node.renderEffect = base(node, row);
          release(node);
        }
        return;
      }
      if (signal.aborted || node.isDisposed) throw problem('LEGACY_FILTER_CLOSED', 'The filter owner is closed.');
      if (!Array.isArray(filters) || filters.length > 3)
        throw problem('LEGACY_FILTER_CHAIN_UNSUPPORTED', 'Supply one to three compatible migrated filters.');
      if (!sharedEffects)
        throw problem(
          'LEGACY_ANDROID_FILTER_UNSUPPORTED',
          'The GLES3 project format does not encode subtree effect groups.'
        );
      const list = filters.slice(),
        custom = list.filter(one => states.get(one)?.kind === 'shader');
      if (custom.length) {
        if (custom.length < list.length)
          throw problem(
            'LEGACY_FILTER_CHAIN_UNSUPPORTED',
            'A CustomFilter and other filters may not share one array. Put the first of them on the object and the rest on a container around it.'
          );
        // What another filter left on the object goes away first.
        const before = base(node, row);
        if (row && !row.shaders) node.renderEffect = before;
        release(node);
        shaders.put(
          node,
          custom.map(one => states.get(one).own)
        );
        byNode.set(node, { filters: list, shaders: true });
        for (const one of custom) states.get(one).nodes.add(node);
        return;
      }
      if (row?.shaders) release(node);
      const original = base(node, row?.shaders ? undefined : row);
      const record = { filters: list, base: original, applied: row?.shaders ? undefined : row?.applied };
      applyChain(node, record, list, original);
      release(node);
      byNode.set(node, record);
      for (const f of list) states.get(f).nodes.add(node);
    }
  };
}
