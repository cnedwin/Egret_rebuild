// SPDX-License-Identifier: Apache-2.0
/**
 * Runs inside the page of a classic game. It watches how the engine draws with every `CustomFilter`: the sources, the
 * uniforms as the graphics card gets them, whether an object is drawn straight or as a picture first, and what it is.
 * The engine is only listened to: every call goes through unchanged.
 */

/** Before the first script. The engine asks for its context once all of its classes are there, and before it draws. */
export function watchShaders() {
  const { getContext } = HTMLCanvasElement.prototype,
    kept = (window.__studyShaders = { filters: new Map(), limit: 600 });
  let isWatched = false;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    if (/webgl/.test(kind)) watch();
    return getContext.call(this, kind, ...rest);
  };
  const now = () => window.__compare?.now ?? performance.now();
  const noteOf = filter => {
    if (!kept.filters.has(filter))
      kept.filters.set(filter, {
        ...{ vertex: filter.$vertexSrc, fragment: filter.$fragmentSrc, samples: [], ways: {}, wearers: new Map() }
      });
    return kept.filters.get(filter);
  };
  const isCustom = filter => filter?.type === 'custom' && typeof filter.$fragmentSrc === 'string';
  /** Numbers and truths, lists of them and `{ x, y }`: all that a uniform can be. */
  const copyOf = given => {
    const told = {};
    for (const name of Object.keys(given ?? {})) {
      const value = given[name];
      if (typeof value === 'number' || typeof value === 'boolean') told[name] = value;
      else if (ArrayBuffer.isView(value) || Array.isArray(value)) told[name] = Array.from(value).slice(0, 64);
      else if (value && typeof value === 'object')
        told[name] = Object.fromEntries(
          ['x', 'y', 'z', 'w'].filter(one => typeof value[one] === 'number').map(one => [one, value[one]])
        );
    }
    return told;
  };
  function watch() {
    const web = window.egret?.web,
      renderer = web?.WebGLRenderer?.prototype,
      context = web?.WebGLRenderContext?.prototype;
    if (isWatched || !renderer?.drawWithFilter || !context?.syncUniforms) return;
    isWatched = true;
    const drawing = [],
      { drawWithFilter } = renderer,
      { drawTargetWidthFilters, syncUniforms } = context;
    renderer.drawWithFilter = function (object, ...rest) {
      const filters = [...(object.$filters ?? object.filters ?? [])],
        custom = filters.filter(isCustom),
        one = { way: 'direct' };
      drawing.push(one);
      let calls;
      try {
        calls = drawWithFilter.call(this, object, ...rest);
      } finally {
        drawing.pop();
      }
      if (calls)
        for (const filter of custom) {
          const note = noteOf(filter);
          note.ways[one.way] = (note.ways[one.way] ?? 0) + 1;
          if (note.wearers.size < 32 || note.wearers.has(object))
            note.wearers.set(object, { way: one.way, among: filters.length, at: now() });
        }
      return calls;
    };
    context.drawTargetWidthFilters = function (...given) {
      const one = drawing.at(-1);
      if (one) one.way = 'offscreen';
      return drawTargetWidthFilters.apply(this, given);
    };
    // Uniforms are read when the card is told to draw, which may be after the code changed them once more.
    context.syncUniforms = function (program, filter, width, height) {
      if (isCustom(filter)) {
        const note = noteOf(filter),
          { samples } = note,
          values = copyOf(filter.uniforms ?? filter.$uniforms),
          text = JSON.stringify(values),
          last = samples.at(-1),
          at = now();
        note.texture = [width, height];
        note.padding = filter.padding ?? 0;
        if (samples.length < kept.limit && (last?.at !== at || last.text !== text)) samples.push({ at, values, text });
      }
      return syncUniforms.call(this, program, filter, width, height);
    };
  }
}

/** What was seen so far, with what is known of the objects. `more` lets so many samples more be kept. */
export function tellShaders(more = 0) {
  const kept = window.__studyShaders;
  if (!kept) return [];
  kept.limit += more;
  const { egret } = window;
  const nameOf = object => {
    for (let at = object.parent; at; at = at.parent)
      for (const [name, value] of Object.entries(at)) if (value === object && !/^[$_]/.test(name)) return name;
    return object.name || undefined;
  };
  const describe = (object, { way, among }) => {
    const texture = object.texture ?? (object.source instanceof egret.Texture ? object.source : undefined),
      size = texture && [texture.$bitmapWidth ?? texture._bitmapWidth, texture.$bitmapHeight ?? texture._bitmapHeight],
      corner = texture && [texture.$bitmapX ?? texture._bitmapX ?? 0, texture.$bitmapY ?? texture._bitmapY ?? 0],
      sheet = texture && [texture.$sourceWidth ?? texture._sourceWidth, texture.$sourceHeight ?? texture._sourceHeight];
    let alpha = 1,
      isCached = false;
    // The stage itself has neither, and a debug build of Egret 5 warns when it is asked.
    for (let at = object; at && at !== object.stage; at = at.parent) {
      alpha *= at.alpha ?? 1;
      if (at !== object && at.cacheAsBitmap) isCached = true;
    }
    const { width, height } = object.$getOriginalBounds?.() ?? object.getBounds?.() ?? object,
      tint = object.tint ?? 0xffffff;
    return {
      ...{ class: egret.getQualifiedClassName(object), name: nameOf(object), way, among },
      size: [width, height].map(value => Math.round(value * 100) / 100),
      kids: object.numChildren ?? object.$children?.length ?? 0,
      ...(size?.[0] &&
        sheet?.[0] &&
        (size[0] < sheet[0] || size[1] < sheet[1]) && { sheet, piece: [...corner, ...size] }),
      // Nine pieces of the size of the picture show it as it is.
      ...(object.scale9Grid &&
        texture &&
        (Math.abs(width - texture.textureWidth) > 1 || Math.abs(height - texture.textureHeight) > 1) && {
          slices: true
        }),
      ...(alpha < 1 && { alpha: Math.round(alpha * 1000) / 1000 }),
      ...(tint !== 0xffffff && { tint }),
      ...(object.mask && { masked: true }),
      ...(object.scrollRect && { cut: true }),
      ...(object.blendMode && object.blendMode !== 'normal' && { blend: object.blendMode }),
      ...(isCached && { cached: true })
    };
  };
  return [...kept.filters.values()].map(({ wearers, samples, ...note }) => ({
    ...note,
    samples: samples.map(({ at, values }) => ({ at, values })),
    worn: [...wearers].slice(0, 8).map(([object, how]) => describe(object, how))
  }));
}

/** Lets frames go by, some as long as those of a screen and some four times as long, and tells what moved in them. */
export async function watchPace() {
  const kept = window.__studyShaders;
  kept.limit = Infinity;
  for (const note of kept.filters.values()) note.samples.length = 0;
  await window.__compare.step(40);
  await window.__compare.step(24, 4000 / 60);
  return [...kept.filters.values()].map(({ samples }) => ({
    samples: samples.map(({ at, values }) => ({ at, values }))
  }));
}

/**
 * The picture of what each filter is given: its object without it, as the engine of the game draws it. Those that have
 * one are left out. The object is put back as it was.
 */
export function pictureShaders() {
  const kept = window.__studyShaders,
    { egret } = window;
  if (!kept || !egret?.RenderTexture) return [];
  const pictures = [];
  [...kept.filters.values()].forEach((note, index) => {
    if (note.pictured) return;
    // The last one that wore it is the likeliest to be whole.
    for (const object of [...note.wearers.keys()].reverse()) {
      if (!object.stage) continue;
      const filters = object.filters,
        { width, height } = object.$getOriginalBounds?.() ?? object;
      if (!filters || !(width > 0 && height > 0) || width * height > 1 << 22) continue;
      const texture = new egret.RenderTexture();
      let png;
      try {
        object.filters = null;
        if (texture.drawToTexture(object)) png = texture.toDataURL('image/png');
      } catch {
        // An object may hold pictures of another server, which no page gets to read.
      } finally {
        object.filters = filters;
        texture.dispose();
      }
      if (!/^data:image\/png;base64,./.test(png ?? '')) continue;
      note.pictured = true;
      pictures.push({ index, png: png.slice(png.indexOf(',') + 1) });
      break;
    }
  });
  return pictures;
}
