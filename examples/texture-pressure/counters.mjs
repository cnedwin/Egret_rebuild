// SPDX-License-Identifier: Apache-2.0
// Counts what a page asks of WebGL2 or WebGPU, for engines that do not tell it themselves: draws, the bytes written to
// textures and buffers, and the bytes of the textures that are alive. Only the page's own canvas, context, adapter,
// device, encoder and texture objects are given counting methods, as properties of those objects; no prototype is
// touched. Every call goes on to the browser's own method with the same receiver and arguments.
//
// The bytes are what the calls describe: levels, blocks of compressed formats and all. What a driver adds for
// alignment, and the canvas itself, cannot be seen from a page and is not in them.

/** Bytes of a level: `per` bytes a texel, or 16 a block of 4×4 for the compressed formats the engine uses. */
const levelBytes = (format, width, height) =>
  format.block ? Math.ceil(width / 4) * Math.ceil(height / 4) * format.block : width * height * format.per;
function textureBytes(format, width, height, layers, levels, samples = 1) {
  let bytes = 0;
  for (let level = 0; level < levels; level++)
    bytes += levelBytes(format, Math.max(1, width >> level), Math.max(1, height >> level));
  return bytes * layers * samples;
}

const GL_FORMATS = new Map([
  [0x8229, { per: 1 }], // R8
  [0x822b, { per: 2 }], // RG8
  [0x8058, { per: 4 }], // RGBA8
  [0x1908, { per: 4 }], // RGBA
  [0x8c43, { per: 4 }], // SRGB8_ALPHA8
  [0x8059, { per: 4 }], // RGB10_A2
  [0x822e, { per: 4 }], // R32F
  [0x822d, { per: 2 }], // R16F
  [0x881a, { per: 8 }], // RGBA16F
  [0x8814, { per: 16 }], // RGBA32F
  [0x8d70, { per: 16 }], // RGBA32UI
  [0x81a5, { per: 2 }], // DEPTH_COMPONENT16
  [0x81a6, { per: 4 }], // DEPTH_COMPONENT24
  [0x88f0, { per: 4 }], // DEPTH24_STENCIL8
  [0x93b0, { block: 16 }], // ASTC 4x4
  [0x93d0, { block: 16 }], // ASTC 4x4 sRGB
  [0x8e8c, { block: 16 }], // BC7
  [0x8e8d, { block: 16 }], // BC7 sRGB
  [0x9278, { block: 16 }], // ETC2 RGBA8
  [0x9279, { block: 16 }] // ETC2 sRGB8 alpha8
]);
/** Bytes of one texel as a call hands it over, from its format and type. */
function glTexel(format, type) {
  if (type === 0x8368 || type === 0x84fa || type === 0x8c3b) return 4; // packed into 32 bits
  if (type === 0x8033 || type === 0x8034 || type === 0x8363) return 2; // packed into 16 bits
  const channels = { 0x1908: 4, 0x8d99: 4, 0x1907: 3, 0x8d98: 3, 0x8227: 2, 0x8228: 2 }[format] ?? 1;
  const size = { 0x1401: 1, 0x1400: 1, 0x1403: 2, 0x1402: 2, 0x140b: 2 }[type] ?? 4;
  return channels * size;
}
const gpuFormat = name => {
  if (/^(astc-4x4|bc7|bc3|etc2-rgba8)/.test(name)) return { block: 16 };
  if (/^(rgba16|rg32)/.test(name)) return { per: 8 };
  if (/^rgba32/.test(name)) return { per: 16 };
  if (/^(rgba8|bgra8|rgb10|r32|rg16|depth24|depth32)/.test(name)) return { per: 4 };
  if (/^(rg8|r16|depth16)/.test(name)) return { per: 2 };
  if (/^(r8|stencil8)/.test(name)) return { per: 1 };
  return undefined;
};

/** `now` is the clock of the compile times: a page whose own clock is held gives the one the browser came with. */
export function createTally(now = performance.now.bind(performance)) {
  const empty = () => ({ draws: 0, writes: 0, writtenBytes: 0, bufferBytes: 0, submits: 0, programs: 0, blockedMs: 0 });
  let counts = empty(),
    touched = new Set(),
    total = empty();
  const live = new Map(),
    unknown = new Set();
  let pageBytes = 0,
    targetBytes = 0,
    peakBytes = 0,
    made = 0,
    ended = 0,
    remade = 0;
  // Programs (WebGL2) or pipelines (WebGPU) that were asked for and that the page has not seen finished.
  const compiling = new Set();
  let programsEnded = 0,
    waitedMs = 0,
    since = 0;
  const remove = texture => {
    const held = live.get(texture);
    if (held === undefined) return;
    live.delete(texture);
    if (held.target) targetBytes -= held.bytes;
    else pageBytes -= held.bytes;
  };
  return {
    add(key, amount = 1) {
      counts[key] += amount;
      total[key] += amount;
    },
    write(texture, bytes) {
      this.add('writes');
      this.add('writtenBytes', bytes);
      touched.add(texture);
    },
    hold(texture, bytes, target = false) {
      if (live.has(texture)) remade++;
      else made++;
      remove(texture);
      live.set(texture, { bytes, target });
      if (target) targetBytes += bytes;
      else pageBytes += bytes;
      peakBytes = Math.max(peakBytes, pageBytes + targetBytes);
    },
    target(texture) {
      const held = live.get(texture);
      if (held === undefined || held.target) return;
      held.target = true;
      pageBytes -= held.bytes;
      targetBytes += held.bytes;
    },
    end(texture) {
      if (live.has(texture)) ended++;
      remove(texture);
    },
    unknown: format => void unknown.add(String(format)),
    /** Runs one call that compiles or asks for the result, and adds the time the page stood still for it. */
    timed(run) {
      const from = now();
      try {
        return run();
      } finally {
        this.add('blockedMs', now() - from);
      }
    },
    compileBegins(program) {
      this.add('programs');
      if (compiling.size === 0) since = now();
      compiling.add(program);
    },
    compileEnds(program) {
      if (compiling.delete(program) && compiling.size === 0) waitedMs += now() - since;
    },
    programGone: () => void programsEnded++,
    /**
     * `made` programs or pipelines so far and how many of them live. `blockedMs` is the time inside the calls, and
     * `waitedMs` the time in which at least one was on its way, from the call that asked to the one that told the end.
     */
    programs: () => ({
      made: total.programs,
      live: total.programs - programsEnded,
      waiting: compiling.size,
      blockedMs: total.blockedMs,
      waitedMs
    }),
    /** The device is gone and everything on it. */
    clear() {
      programsEnded = total.programs;
      if (compiling.size > 0) waitedMs += now() - since;
      compiling.clear();
      live.clear();
      pageBytes = targetBytes = 0;
    },
    drawsSoFar: () => counts.draws,
    /** The counts since the last call. */
    take() {
      const taken = { ...counts, writtenTextures: touched.size };
      counts = empty();
      touched = new Set();
      return taken;
    },
    totals: () => ({ ...total }),
    textures: () => ({
      live: live.size,
      pageBytes,
      targetBytes,
      peakBytes,
      made,
      ended,
      remade,
      unknownFormats: [...unknown]
    }),
    restartPeak: () => void (peakBytes = pageBytes + targetBytes)
  };
}

/** Gives one object a method of its own that tells `before` or `after` of each call. */
function own(object, name, before, after) {
  const original = object[name];
  if (typeof original !== 'function') return;
  Object.defineProperty(object, name, {
    configurable: true,
    writable: true,
    value: (...args) => {
      before?.(args);
      const result = original.apply(object, args);
      return after === undefined ? result : (after(result, args) ?? result);
    }
  });
}

/** Gives one object a method of its own whose time is added to the tally as compile time. */
function clocked(object, name, tally, before, after) {
  const original = object[name];
  if (typeof original !== 'function') return;
  Object.defineProperty(object, name, {
    configurable: true,
    writable: true,
    value: (...args) => {
      before?.(args);
      const result = tally.timed(() => original.apply(object, args));
      after?.(result, args);
      return result;
    }
  });
}

/** Counts on one WebGL2 context. */
export function countContext(gl, tally = createTally()) {
  const bound = new Map(),
    slots = new Map([
      [0x0de1, 0x0de1],
      [0x806f, 0x806f],
      [0x8c1a, 0x8c1a],
      [0x8513, 0x8513]
    ]);
  let unit = 0x84c0;
  const slot = target => unit + ':' + (slots.get(target) ?? (target >= 0x8515 && target <= 0x851a ? 0x8513 : target)),
    at = target => bound.get(slot(target));
  const formatOf = value => {
    const format = GL_FORMATS.get(value);
    if (format === undefined) tally.unknown('0x' + value.toString(16));
    return format ?? { per: 4 };
  };
  let offscreen = false;
  if (tally.canvasDraw)
    own(gl, 'bindFramebuffer', ([target, value]) => {
      if (target === 0x8d40 || target === 0x8ca9) offscreen = value !== null;
    });
  for (const name of [
    'drawArrays',
    'drawElements',
    'drawArraysInstanced',
    'drawElementsInstanced',
    'drawRangeElements'
  ])
    own(gl, name, () => {
      tally.add('draws');
      if (!offscreen) tally.canvasDraw?.();
    });
  own(gl, 'activeTexture', ([value]) => void (unit = value));
  own(gl, 'bindTexture', ([target, texture]) => void bound.set(slot(target), texture));
  const LINK_STATUS = 0x8b82,
    COMPLETION_STATUS = 0x91b1;
  clocked(gl, 'compileShader', tally);
  clocked(gl, 'linkProgram', tally, ([program]) => tally.compileBegins(program));
  clocked(gl, 'getShaderParameter', tally);
  clocked(gl, 'getProgramParameter', tally, undefined, (answer, [program, name]) => {
    if (name === LINK_STATUS || (name === COMPLETION_STATUS && answer === true)) tally.compileEnds(program);
    if (name === COMPLETION_STATUS && answer === false) tally.linkTimer?.(8);
    if (name === LINK_STATUS && answer === true) tally.linkTimer?.(0);
  });
  own(gl, 'deleteProgram', ([program]) => {
    if (program) tally.programGone();
  });
  own(gl, 'texStorage2D', ([target, levels, format, width, height]) =>
    tally.hold(at(target), textureBytes(formatOf(format), width, height, target === 0x8513 ? 6 : 1, levels))
  );
  own(gl, 'texStorage3D', ([target, levels, format, width, height, depth]) =>
    tally.hold(at(target), textureBytes(formatOf(format), width, height, depth, levels))
  );
  own(gl, 'texImage2D', args => {
    if (args.length < 9) return tally.unknown('texImage2D of a page element');
    const [target, level, format, width, height, , given, type, source] = args;
    if (level === 0) tally.hold(at(target), textureBytes(formatOf(format), width, height, 1, 1));
    if (source !== null && source !== undefined) tally.write(at(target), width * height * glTexel(given, type));
  });
  own(gl, 'texSubImage2D', args => {
    if (args.length < 9) return tally.unknown('texSubImage2D of a page element');
    const [target, , , , width, height, format, type] = args;
    tally.write(at(target), width * height * glTexel(format, type));
  });
  own(gl, 'texSubImage3D', ([target, , , , , width, height, depth, format, type]) =>
    tally.write(at(target), width * height * depth * glTexel(format, type))
  );
  own(gl, 'compressedTexSubImage2D', ([target, , , , width, height]) =>
    tally.write(at(target), Math.ceil(width / 4) * Math.ceil(height / 4) * 16)
  );
  own(gl, 'compressedTexImage2D', ([target, level, format, width, height]) => {
    if (level === 0) tally.hold(at(target), textureBytes(formatOf(format), width, height, 1, 1));
    tally.write(at(target), Math.ceil(width / 4) * Math.ceil(height / 4) * 16);
  });
  own(gl, 'framebufferTexture2D', args => tally.target(args[3]));
  own(gl, 'deleteTexture', ([texture]) => tally.end(texture));
  const bufferBytes = (source, offset = 0, length = 0) =>
    typeof source === 'number' || source === null || source === undefined
      ? 0
      : length > 0
        ? length * (source.BYTES_PER_ELEMENT ?? 1)
        : source.byteLength - offset * (source.BYTES_PER_ELEMENT ?? 1);
  own(gl, 'bufferData', ([, source, , offset, length]) =>
    tally.add('bufferBytes', bufferBytes(source, offset, length))
  );
  own(gl, 'bufferSubData', ([, , source, offset, length]) =>
    tally.add('bufferBytes', bufferBytes(source, offset, length))
  );
  return tally;
}

/**
 * Makes every program of a context new to the driver, which otherwise keeps those of earlier runs on the disk: a player
 * who opens the game for the first time has none. Vary the source without changing a colour, even at a rounding boundary.
 * Fragment centres are inside the viewport, so their window x coordinate is never negative.
 */
export function renewPrograms(gl, mark) {
  const { createShader, shaderSource } = gl,
    fragments = new WeakSet();
  // Asking the context for the kind of a shader would hold the page until the driver has caught up.
  gl.createShader = kind => {
    const shader = createShader.call(gl, kind);
    if (shader !== null && kind === gl.FRAGMENT_SHADER) fragments.add(shader);
    return shader;
  };
  gl.shaderSource = (shader, source) => {
    const [, out] = /\bout\s+(?:(?:low|medium|high)p\s+)?vec4\s+(\w+)/.exec(source) ?? [],
      end = source.lastIndexOf('}');
    shaderSource.call(
      gl,
      shader,
      fragments.has(shader) && out !== undefined && end > 0
        ? source.slice(0, end) +
            `  ${out}.r += min(gl_FragCoord.x, 0.0) * ${(mark * 1e-6).toExponential(6)};\n` +
            source.slice(end)
        : source
    );
  };
}

/** Counts on the WebGL2 context that somebody will ask this canvas for, with the options they give. */
export function countCanvas(canvas, { mark } = {}) {
  const tally = createTally();
  let context;
  own(canvas, 'getContext', undefined, result => {
    if (result !== null && result !== context && typeof result?.texStorage2D === 'function') {
      context = result;
      canvas.addEventListener('webglcontextlost', () => tally.clear());
      if (mark !== undefined) renewPrograms(result, mark);
      countContext(result, tally);
    }
  });
  return {
    tally,
    device: () => (context === undefined ? undefined : { context }),
    describe() {
      const info = context?.getExtension('WEBGL_debug_renderer_info');
      return info ? String(context.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown';
    }
  };
}

const extent = size =>
  Array.isArray(size)
    ? { width: size[0], height: size[1] ?? 1, layers: size[2] ?? 1 }
    : { width: size.width, height: size.height ?? 1, layers: size.depthOrArrayLayers ?? 1 };

/** Counts on one WebGPU device. */
export function countDevice(device, tally = createTally()) {
  const RENDER_ATTACHMENT = 0x10;
  own(device, 'createTexture', undefined, (texture, [described]) => {
    const { width, height, layers } = extent(described.size),
      format = gpuFormat(described.format);
    if (format === undefined) tally.unknown(described.format);
    tally.hold(
      texture,
      textureBytes(
        format ?? { per: 4 },
        width,
        height,
        layers,
        described.mipLevelCount ?? 1,
        described.sampleCount ?? 1
      ),
      (described.usage & RENDER_ATTACHMENT) !== 0
    );
    own(texture, 'destroy', () => tally.end(texture));
  });
  clocked(device, 'createShaderModule', tally);
  const request = {};
  clocked(
    device,
    'createRenderPipeline',
    tally,
    () => tally.compileBegins(request),
    () => tally.compileEnds(request)
  );
  clocked(device, 'createRenderPipelineAsync', tally, undefined, answer => {
    tally.compileBegins(answer);
    const end = () => tally.compileEnds(answer);
    answer.then(end, end);
  });
  own(device, 'createCommandEncoder', undefined, encoder => {
    own(encoder, 'beginRenderPass', undefined, pass => {
      for (const name of ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect'])
        own(pass, name, () => tally.add('draws'));
    });
  });
  const { queue } = device;
  own(queue, 'submit', () => tally.add('submits'));
  own(queue, 'writeTexture', ([target, , , size]) => {
    const { width, height, layers } = extent(size);
    tally.write(target.texture, levelBytes(gpuFormat(target.texture.format) ?? { per: 4 }, width, height) * layers);
  });
  own(queue, 'writeBuffer', ([, , source, offset = 0, length]) => {
    const unit = source.BYTES_PER_ELEMENT ?? 1;
    tally.add('bufferBytes', length === undefined ? source.byteLength - offset * unit : length * unit);
  });
  device.lost.then(() => tally.clear());
  return tally;
}

/** Counts on every WebGPU device this page is given from now on. */
export function countGpu(gpu, tally = createTally()) {
  let current, name;
  own(gpu, 'requestAdapter', undefined, asked =>
    asked.then(adapter => {
      if (adapter === null) return adapter;
      const { info } = adapter;
      name = [info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' ') || 'unknown';
      if (info?.isFallbackAdapter === true || adapter.isFallbackAdapter === true) name += ' (software)';
      own(adapter, 'requestDevice', undefined, given =>
        given.then(device => {
          current = device;
          countDevice(device, tally);
          return device;
        })
      );
      return adapter;
    })
  );
  return { tally, device: () => (current === undefined ? undefined : { device: current }), describe: () => name };
}
