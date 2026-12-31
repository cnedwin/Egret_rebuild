// SPDX-License-Identifier: Apache-2.0
// The classes of WebGPU for a scene of the desktop host, as far as Egret's
// renderers use them. This side checks what a script gives, turns it into
// numbers and flat arrays, and keeps each native object as a number. What is
// not here throws a NotSupportedError that names it. See mod.rs.
(() => {
  'use strict';
  const native = globalThis.EgretWebGPUHost;
  const {tables} = native;
  const KEY = Symbol('egret-webgpu');
  const fail = (message, name = 'OperationError') => { throw new DOMException(message, name); };
  const missing = what => fail(`${what} is not available in this host`, 'NotSupportedError');

  // ---- Reading descriptors ---------------------------------------------------

  const places = Object.fromEntries(Object.entries(tables).map(([name, list]) => [name, new Map(list.map((entry, at) => [entry, at]))]));
  /** The place of a name in one of the host's tables. */
  function named(table, value, what) {
    const at = places[table].get(value);
    if (at === undefined) throw TypeError(`${what}: '${value}' is not one of ${tables[table].join(', ')}`);
    return at;
  }
  const maybe = (table, value, what) => value === undefined ? -1 : named(table, value, what);
  function whole(value, what, most = 0xffffffff) {
    const number = Math.trunc(Number(value));
    if (!(number >= 0 && number <= most)) throw TypeError(`${what}: ${String(value)} is not a whole number from 0 to ${most}`);
    return number;
  }
  const size64 = (value, what) => whole(value, what, Number.MAX_SAFE_INTEGER);
  function real(value, what) {
    const number = Number(value);
    if (!Number.isFinite(number)) throw TypeError(`${what}: ${String(value)} is not a finite number`);
    return number;
  }
  function record(value, what) {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) throw TypeError(`${what} must be an object`);
    return value;
  }
  function list(value, what) {
    if (value === null || value === undefined || typeof value[Symbol.iterator] !== 'function') throw TypeError(`${what} must be a list`);
    return [...value];
  }
  const text = value => value === undefined ? '' : String(value);
  /** Refuses the members of a descriptor that would otherwise be ignored in silence. */
  function without(value, names, what) {
    for (const name of names) if (value[name] !== undefined && value[name] !== null) missing(`${what}.${name}`);
  }
  function extent(value, what) {
    if (typeof value?.[Symbol.iterator] === 'function') {
      const [width, height = 1, layers = 1] = value;
      return [whole(width, what), whole(height, what), whole(layers, what)];
    }
    const {width, height = 1, depthOrArrayLayers = 1} = record(value, what);
    return [whole(width, `${what}.width`), whole(height, `${what}.height`), whole(depthOrArrayLayers, `${what}.depthOrArrayLayers`)];
  }
  function corner(value, what) {
    if (value === undefined) return [0, 0, 0];
    if (typeof value?.[Symbol.iterator] === 'function') {
      const [x = 0, y = 0, z = 0] = value;
      return [whole(x, what), whole(y, what), whole(z, what)];
    }
    const {x = 0, y = 0, z = 0} = record(value, what);
    return [whole(x, what), whole(y, what), whole(z, what)];
  }

  // ---- Native objects ----------------------------------------------------------

  const BUFFER = 0, TEXTURE = 1, VIEW = 2, SAMPLER = 3, GROUP_LAYOUT = 4, PIPELINE_LAYOUT = 5, GROUP = 6, MODULE = 7, PIPELINE = 8,
    QUERY_SET = 9, ENCODER = 10, COMMANDS = 11, PASS = 12, ADAPTER = 13;
  // The collector never plays a pass or reports a command error. Recorded
  // words may still name these numbers until the next ordered boundary.
  const collected = [];
  const registry = new FinalizationRegistry(held => { collected.push(held); });
  function drainCollected(failure = null) {
    for (const held of collected) {
      try { native.release(held % 16, Math.floor(held / 16)); }
      catch (error) { failure ??= {error}; }
    }
    collected.length = 0;
    if (failure) throw failure.error;
  }
  const keep = (object, kind, id) => registry.register(object, id * 16 + kind, object);
  function illegal(key) {
    if (key !== KEY) throw TypeError('Illegal constructor');
  }
  const refused = name => { throw TypeError(`Expected a ${name}`); };

  // What waits for the GPU or for a thread. A lost device settles its own.
  let sequence = 0;
  const waiting = new Map();
  function wait(start, {device, value = answer => answer, refuse = message => new DOMException(message, 'OperationError'), lost} = {}) {
    return new Promise((resolve, reject) => {
      const ticket = sequence = sequence % 0x7fffffff + 1;
      waiting.set(ticket, {device, lost, settle: (done, answer) => {
        if (!done) return reject(refuse(answer));
        try { resolve(value(answer)); } catch (error) { reject(error); }
      }});
      try { start(ticket); } catch (error) {
        waiting.delete(ticket);
        reject(error);
      }
    });
  }
  native.wait = wait;

  // ---- The words of render passes -------------------------------------------------

  const words = new Uint32Array(native.stream()), floats = new Float32Array(words.buffer);
  const REST = 0xffffffff;
  /** The pass that the words are for: an object with its native number. */
  let streamed = null, used = 0;
  const ENDED = {id: -1};
  function flush() {
    if (used === 0) return;
    const count = used, pass = streamed;
    used = 0;
    if (later === null) return native.replay(pass.id, count);
    const kept = words.slice(0, count);
    later.push(() => {
      words.set(kept);
      native.replay(pass.id, count);
    });
  }
  function turnTo(pass) {
    flush();
    if (pass === ENDED) fail('The render pass has ended', 'InvalidStateError');
    streamed = pass;
  }
  // A pipeline that is wanted at once is built on a thread. A first draw with
  // it would wait there, before the next pass has asked for its own, so what
  // encoders are told from then on is kept, and done when one is finished.
  // Then all pipelines of a frame build side by side.
  let later = null;
  function inOrder(work) {
    if (later === null) work();
    else later.push(work);
  }
  function catchUp() {
    let failure = null;
    try { flush(); } catch (error) { failure = {error}; }
    if (later !== null) {
      const kept = later;
      later = null;
      for (const work of kept) {
        try { work(); } catch (error) { failure ??= {error}; }
      }
    }
    if (collected.length || failure) drainCollected(failure);
  }
  /** Where the next `count` words of a pass go. */
  function room(pass, count) {
    if (pass !== streamed || used + count > words.length) turnTo(pass);
    const at = used;
    used = at + count;
    return at;
  }

  // ---- Errors ------------------------------------------------------------------------

  class GPUError {
    #message;
    constructor(message) { this.#message = String(message); }
    get message() { return this.#message; }
  }
  class GPUValidationError extends GPUError {}
  class GPUOutOfMemoryError extends GPUError {}
  class GPUInternalError extends GPUError {}
  const errorOf = (kind, message) => kind === 'out-of-memory' ? new GPUOutOfMemoryError(message)
    : kind === 'internal' ? new GPUInternalError(message) : new GPUValidationError(message);
  class GPUPipelineError extends DOMException {
    #reason;
    constructor(message = '', options) {
      super(message, 'GPUPipelineError');
      this.#reason = record(options, 'options').reason;
    }
    get reason() { return this.#reason; }
  }
  class GPUUncapturedErrorEvent extends Event {
    #error;
    constructor(type, init) {
      super(type, init);
      this.#error = init.error;
    }
    get error() { return this.#error; }
  }
  class GPUDeviceLostInfo {
    constructor(key, reason, message) {
      illegal(key);
      this.reason = reason;
      this.message = message;
      Object.freeze(this);
    }
  }

  // ---- Buffers ----------------------------------------------------------------------------

  let bufferId;
  class GPUBuffer {
    #id;
    #device;
    #state = 'unmapped';
    #range = null;
    #copies = [];
    #abort = null;
    constructor(key, device, id, size, usage, label) {
      illegal(key);
      this.#device = device;
      this.#id = id;
      this.size = size;
      this.usage = usage;
      this.label = label;
      keep(this, BUFFER, id);
    }
    static {
      bufferId = value => typeof value === 'object' && value !== null && #id in value ? value.#id : refused('GPUBuffer');
    }
    get mapState() { return this.#state; }
    mapAsync(mode, offset = 0, size = undefined) {
      try {
        if (mode !== 1) missing('GPUBuffer.mapAsync for writing');
        if (this.#state !== 'unmapped') fail('The buffer is mapped already');
        const from = size64(offset, 'offset'), count = size === undefined ? Math.max(0, this.size - from) : size64(size, 'size');
        if (from % 8 || count % 4 || from + count > this.size) fail(`${count} bytes from ${from} of a buffer of ${this.size} cannot be mapped`);
        this.#state = 'pending';
        const settled = wait(ticket => native.mapBuffer(this.#id, from, count, ticket),
          {device: this.#device, lost: 'The device was lost before the buffer was mapped'});
        const aborted = new Promise((_, reject) => { this.#abort = reject; });
        const abort = this.#abort;
        return Promise.race([settled, aborted]).then(() => {
          if (this.#abort !== abort) fail('The buffer was unmapped', 'AbortError');
          this.#state = 'mapped';
          this.#range = [from, count];
        }, error => {
          if (this.#abort === abort) this.#state = 'unmapped';
          throw error;
        });
      } catch (error) { return Promise.reject(error); }
    }
    /** A copy of the bytes, which goes with `unmap()` as the memory of a page does. */
    getMappedRange(offset = 0, size = undefined) {
      if (this.#state !== 'mapped') fail('The buffer is not mapped');
      const from = size64(offset, 'offset'), count = size === undefined ? Math.max(0, this.size - from) : size64(size, 'size');
      const [start, length] = this.#range;
      if (from % 8 || count % 4 || from < start || from + count > start + length) fail('The range is not within what is mapped');
      const bytes = native.mappedRange(this.#id, from, count);
      this.#copies.push(bytes);
      return bytes;
    }
    unmap() {
      if (this.#state === 'unmapped') return;
      const abort = this.#abort;
      this.#abort = null;
      for (const bytes of this.#copies) if (!bytes.detached) bytes.transfer();
      this.#copies.length = 0;
      this.#range = null;
      const pending = this.#state === 'pending';
      this.#state = 'unmapped';
      native.unmapBuffer(this.#id);
      if (pending) abort(new DOMException('The buffer was unmapped', 'AbortError'));
    }
    destroy() {
      this.unmap();
      catchUp();
      native.destroyBuffer(this.#id);
    }
  }

  // ---- Textures ------------------------------------------------------------------------------

  let textureId, viewId, expireTexture, expireView;
  class GPUTextureView {
    #id;
    constructor(key, id, label) {
      illegal(key);
      this.#id = id;
      this.label = label;
      keep(this, VIEW, id);
    }
    static {
      viewId = value => {
        if (!(typeof value === 'object' && value !== null && #id in value)) refused('GPUTextureView');
        if (value.#id < 0) fail('The texture view is of a canvas and of an earlier frame', 'InvalidStateError');
        return value.#id;
      };
      expireView = view => {
        registry.unregister(view);
        native.release(VIEW, view.#id);
        view.#id = -1;
      };
    }
  }

  class GPUTexture {
    #id;
    #views = null;
    constructor(key, id, spec, label, canvas = false) {
      illegal(key);
      this.#id = id;
      [this.width, this.height, this.depthOrArrayLayers, this.mipLevelCount, this.sampleCount] = spec;
      this.dimension = tables.dimensions[spec[5]];
      this.format = tables.formats[spec[6]];
      this.usage = spec[7];
      this.label = label;
      if (canvas) this.#views = [];
      keep(this, TEXTURE, id);
    }
    static {
      textureId = value => {
        if (!(typeof value === 'object' && value !== null && #id in value)) refused('GPUTexture');
        if (value.#id < 0) fail('The texture is of a canvas and of an earlier frame', 'InvalidStateError');
        return value.#id;
      };
      // The host uses the picture of a canvas again in the next frame, so the
      // objects of this one stop to name it.
      expireTexture = texture => {
        catchUp();
        texture.#views.forEach(expireView);
        registry.unregister(texture);
        native.release(TEXTURE, texture.#id);
        texture.#id = -1;
      };
    }
    createView(descriptor = {}) {
      const {format, dimension, aspect = 'all', baseMipLevel = 0, mipLevelCount, baseArrayLayer = 0, arrayLayerCount, label} = descriptor;
      without(descriptor, ['swizzle'], 'GPUTextureViewDescriptor');
      const id = native.view(textureId(this), [maybe('formats', format, 'format'), maybe('viewDimensions', dimension, 'dimension'),
        named('aspects', aspect, 'aspect'), whole(baseMipLevel, 'baseMipLevel'),
        mipLevelCount === undefined ? -1 : whole(mipLevelCount, 'mipLevelCount'), whole(baseArrayLayer, 'baseArrayLayer'),
        arrayLayerCount === undefined ? -1 : whole(arrayLayerCount, 'arrayLayerCount')], text(label));
      const view = new GPUTextureView(KEY, id, text(label));
      this.#views?.push(view);
      return view;
    }
    destroy() {
      if (this.#id < 0) return;
      catchUp();
      native.destroyTexture(this.#id);
    }
  }

  /** The six numbers of a texture with a place in it. */
  function placed(value, what) {
    const {texture, mipLevel = 0, origin, aspect = 'all'} = record(value, what);
    return [textureId(texture), whole(mipLevel, 'mipLevel'), ...corner(origin, 'origin'), named('aspects', aspect, 'aspect')];
  }
  const rows = value => value === undefined ? -1 : whole(value, 'bytesPerRow or rowsPerImage');

  // ---- Objects that only have a number --------------------------------------------------------

  /** A class whose objects carry a number and a label, and the function that reads the number. */
  function numbered(name, kind) {
    let read;
    const made = {[name]: class {
      #id;
      constructor(key, id, label) {
        illegal(key);
        this.#id = id;
        this.label = label;
        keep(this, kind, id);
      }
      static { read = value => typeof value === 'object' && value !== null && #id in value ? value.#id : refused(name); }
    }}[name];
    return [made, read];
  }
  const [GPUSampler, samplerId] = numbered('GPUSampler', SAMPLER);
  const [GPUBindGroupLayout, groupLayoutId] = numbered('GPUBindGroupLayout', GROUP_LAYOUT);
  const [GPUPipelineLayout, pipelineLayoutId] = numbered('GPUPipelineLayout', PIPELINE_LAYOUT);
  const [GPUShaderModule, moduleId] = numbered('GPUShaderModule', MODULE);
  Object.defineProperty(GPUShaderModule.prototype, 'getCompilationInfo', {configurable: true, writable: true, async value() {
    const given = native.moduleMessages(moduleId(this)), messages = [];
    for (let at = 0; at < given.length; at += 6) {
      const [type, lineNum, linePos, offset, length, message] = given.slice(at, at + 6);
      messages.push(Object.freeze({type, message, lineNum: Number(lineNum), linePos: Number(linePos), offset: Number(offset), length: Number(length)}));
    }
    return {messages: Object.freeze(messages)};
  }});

  // The two that a pass names with each draw have classes of their own, which
  // V8 compiles better.
  let groupId, pipelineId, querySetId;
  class GPUBindGroup {
    #id;
    constructor(key, id, label) {
      illegal(key);
      this.#id = id;
      this.label = label;
      keep(this, GROUP, id);
    }
    static { groupId = value => #id in value ? value.#id : refused('GPUBindGroup'); }
  }
  class GPURenderPipeline {
    #id;
    constructor(key, id, label) {
      illegal(key);
      this.#id = id;
      this.label = label;
      keep(this, PIPELINE, id);
    }
    static { pipelineId = value => #id in value ? value.#id : refused('GPURenderPipeline'); }
    getBindGroupLayout(index) {
      return new GPUBindGroupLayout(KEY, native.pipelineGroupLayout(this.#id, whole(index, 'index', 3)), '');
    }
  }
  class GPUQuerySet {
    #id;
    constructor(key, id, count, label) {
      illegal(key);
      this.#id = id;
      this.type = 'timestamp';
      this.count = count;
      this.label = label;
      keep(this, QUERY_SET, id);
    }
    static {
      querySetId = value => {
        if (!(typeof value === 'object' && value !== null && #id in value)) refused('GPUQuerySet');
        if (value.#id < 0) fail('The query set was destroyed', 'InvalidStateError');
        return value.#id;
      };
    }
    destroy() {
      if (this.#id < 0) return;
      catchUp();
      registry.unregister(this);
      native.destroyQuerySet(this.#id);
      this.#id = -1;
    }
  }

  // ---- Passes ------------------------------------------------------------------------------------

  let endOfPass;
  class GPURenderPassEncoder {
    #pass;
    #encoder;
    constructor(key, encoder, pass, label) {
      illegal(key);
      this.#encoder = encoder;
      this.#pass = pass;
      this.label = label;
      if (pass.id >= 0) keep(this, PASS, pass.id);
    }
    setPipeline(pipeline) {
      const id = pipelineId(pipeline), at = room(this.#pass, 2);
      words[at] = 1;
      words[at + 1] = id;
    }
    setBindGroup(index, group, offsets, start, length) {
      const id = group === null || group === undefined ? REST : groupId(group);
      const from = start === undefined ? 0 : start >>> 0;
      const count = offsets === undefined ? 0 : length === undefined ? offsets.length - from : length >>> 0;
      if (!(index >= 0 && index < 256 && count >= 0 && count < 256)) throw RangeError('No such bind group, or too many offsets');
      const at = room(this.#pass, 2 + count);
      words[at] = 2 | index << 8 | count << 16;
      words[at + 1] = id;
      for (let place = 0; place < count; place++) words[at + 2 + place] = offsets[from + place];
    }
    setVertexBuffer(slot, buffer, offset = 0, size = undefined) {
      if (buffer === null || buffer === undefined) missing('GPURenderPassEncoder.setVertexBuffer without a buffer');
      this.#setBuffer(3, whole(slot, 'slot', 255), buffer, offset, size);
    }
    setIndexBuffer(buffer, format, offset = 0, size = undefined) {
      this.#setBuffer(4, named('indexFormats', format, 'index format'), buffer, offset, size);
    }
    #setBuffer(kind, slot, buffer, offset, size) {
      const id = bufferId(buffer);
      if (offset !== 0 || size !== undefined) {
        whole(offset, 'offset');
        if (offset + (size === undefined ? 0 : whole(size, 'size', REST - 1)) > buffer.size) throw RangeError('The range is not within the buffer');
      }
      const at = room(this.#pass, 4);
      words[at] = kind | slot << 8;
      words[at + 1] = id;
      words[at + 2] = offset;
      words[at + 3] = size === undefined ? REST : size;
    }
    draw(vertexCount, instanceCount = 1, firstVertex = 0, firstInstance = 0) {
      const at = room(this.#pass, 5);
      words[at] = 5;
      words[at + 1] = vertexCount;
      words[at + 2] = instanceCount;
      words[at + 3] = firstVertex;
      words[at + 4] = firstInstance;
    }
    drawIndexed(indexCount, instanceCount = 1, firstIndex = 0, baseVertex = 0, firstInstance = 0) {
      const at = room(this.#pass, 6);
      words[at] = 6;
      words[at + 1] = indexCount;
      words[at + 2] = instanceCount;
      words[at + 3] = firstIndex;
      words[at + 4] = baseVertex;
      words[at + 5] = firstInstance;
    }
    setViewport(x, y, width, height, minDepth, maxDepth) {
      const values = [x, y, width, height, minDepth, maxDepth].map(value => real(value, 'viewport'));
      const at = room(this.#pass, 7);
      words[at] = 7;
      floats.set(values, at + 1);
    }
    setScissorRect(x, y, width, height) {
      const values = [x, y, width, height].map(value => whole(value, 'scissor rectangle'));
      const at = room(this.#pass, 5);
      words[at] = 8;
      words.set(values, at + 1);
    }
    end() {
      const pass = this.#pass;
      if (pass === ENDED) fail('The render pass has ended', 'InvalidStateError');
      if (streamed === pass) {
        flush();
        streamed = null;
      }
      registry.unregister(this);
      inOrder(() => native.endPass(pass.id));
      this.#pass = ENDED;
      endOfPass(this.#encoder);
    }
  }

  let commandsOf;
  class GPUCommandBuffer {
    #id;
    constructor(key, id, label) {
      illegal(key);
      this.#id = id;
      this.label = label;
      keep(this, COMMANDS, id);
    }
    static {
      // A command buffer runs once, and the queue takes it.
      commandsOf = value => {
        if (!(typeof value === 'object' && value !== null && #id in value)) refused('GPUCommandBuffer');
        const id = value.#id;
        if (id < 0) fail('The command buffer was submitted already');
        registry.unregister(value);
        value.#id = -1;
        return id;
      };
    }
  }

  class GPUCommandEncoder {
    #id;
    #passes = 0;
    constructor(key, id, label) {
      illegal(key);
      this.#id = id;
      this.label = label;
      keep(this, ENCODER, id);
    }
    static { endOfPass = encoder => { encoder.#passes--; }; }
    /** The number of an encoder that can take another command. */
    #ready() {
      if (this.#id < 0) fail('The command encoder was finished', 'InvalidStateError');
      if (this.#passes > 0) fail('A render pass of the command encoder is open', 'InvalidStateError');
      return this.#id;
    }
    beginRenderPass(descriptor) {
      const id = this.#ready();
      const {colorAttachments, depthStencilAttachment: depth, timestampWrites, label} = record(descriptor, 'GPURenderPassDescriptor');
      without(descriptor, ['occlusionQuerySet'], 'GPURenderPassDescriptor');
      const colors = [], depths = [], times = [];
      for (const color of colorAttachments) {
        if (color === null || color === undefined) {
          colors.push(-1, -1, 0, 0, 0, 0, 0, 0);
          continue;
        }
        const {view, resolveTarget, loadOp, storeOp, clearValue} = color;
        without(color, ['depthSlice'], 'GPURenderPassColorAttachment');
        colors.push(attached(view), resolveTarget === undefined || resolveTarget === null ? -1 : attached(resolveTarget),
          operation(loadOp, 'clear', 'load', 'loadOp'), operation(storeOp, 'store', 'discard', 'storeOp'));
        if (clearValue === undefined) colors.push(0, 0, 0, 0);
        else if (typeof clearValue[Symbol.iterator] === 'function') for (const part of clearValue) colors.push(real(part, 'clearValue'));
        else colors.push(real(clearValue.r, 'r'), real(clearValue.g, 'g'), real(clearValue.b, 'b'), real(clearValue.a, 'a'));
        if (colors.length % 8) throw TypeError('clearValue has four numbers');
      }
      if (depth) {
        without(depth, ['stencilLoadOp', 'stencilStoreOp', 'stencilClearValue', 'stencilReadOnly'], 'GPURenderPassDepthStencilAttachment');
        const reads = depth.depthReadOnly === true;
        const clear = reads ? 0 : operation(depth.depthLoadOp, 'clear', 'load', 'depthLoadOp');
        if (clear && depth.depthClearValue === undefined) throw TypeError("depthLoadOp 'clear' needs a depthClearValue");
        depths.push(attached(depth.view), clear, reads ? 1 : operation(depth.depthStoreOp, 'store', 'discard', 'depthStoreOp'),
          Number(reads), clear ? real(depth.depthClearValue, 'depthClearValue') : 0);
      }
      if (timestampWrites) {
        const {querySet, beginningOfPassWriteIndex: begin, endOfPassWriteIndex: end} = timestampWrites;
        times.push(querySetId(querySet), begin === undefined ? -1 : whole(begin, 'beginningOfPassWriteIndex'),
          end === undefined ? -1 : whole(end, 'endOfPassWriteIndex'));
      }
      const pass = {id: -1};
      inOrder(() => { pass.id = native.beginPass(id, colors, depths, times, text(label)); });
      this.#passes++;
      return new GPURenderPassEncoder(KEY, this, pass, text(label));
    }
    copyTextureToTexture(source, destination, copySize) {
      const id = this.#ready(), spec = [...placed(source, 'source'), ...placed(destination, 'destination'), ...extent(copySize, 'copySize')];
      inOrder(() => native.copyTexture(id, spec));
    }
    copyTextureToBuffer(source, destination, copySize) {
      const {buffer, offset = 0, bytesPerRow, rowsPerImage} = record(destination, 'destination');
      const id = this.#ready(), spec = [...placed(source, 'source'), bufferId(buffer), size64(offset, 'offset'), rows(bytesPerRow),
        rows(rowsPerImage), ...extent(copySize, 'copySize')];
      inOrder(() => native.copyTextureToBuffer(id, spec));
    }
    copyBufferToBuffer(source, sourceOffset, destination, destinationOffset, size) {
      if (typeof sourceOffset === 'object') return this.copyBufferToBuffer(source, 0, sourceOffset, 0, destination ?? source.size);
      const id = this.#ready(), spec = [bufferId(source), size64(sourceOffset, 'sourceOffset'), bufferId(destination),
        size64(destinationOffset, 'destinationOffset'), size === undefined ? source.size - sourceOffset : size64(size, 'size')];
      inOrder(() => native.copyBuffer(id, spec));
    }
    resolveQuerySet(querySet, firstQuery, queryCount, destination, destinationOffset) {
      const id = this.#ready(), spec = [querySetId(querySet), whole(firstQuery, 'firstQuery'), whole(queryCount, 'queryCount'),
        bufferId(destination), size64(destinationOffset, 'destinationOffset')];
      inOrder(() => native.resolveQueries(id, spec));
    }
    finish(descriptor = {}) {
      const id = this.#ready();
      registry.unregister(this);
      this.#id = -1;
      // The encoder number was consumed even if replay fails before finish.
      try { catchUp(); } catch (error) {
        native.release(ENCODER, id);
        throw error;
      }
      return new GPUCommandBuffer(KEY, native.finish(id), text(descriptor.label));
    }
  }
  /** The view of an attachment, or the plain view of a texture that is given as one. */
  const attached = value => viewId(value instanceof GPUTexture ? value.createView() : value);
  function operation(value, one, zero, what) {
    if (value === one) return 1;
    if (value === zero) return 0;
    throw TypeError(`${what}: '${value}' is neither '${one}' nor '${zero}'`);
  }

  // ---- Queue ----------------------------------------------------------------------------------------

  class GPUQueue {
    #device;
    constructor(key, device) {
      illegal(key);
      this.#device = device;
      this.label = '';
    }
    submit(commandBuffers) {
      const ids = [];
      try {
        for (const commands of commandBuffers) ids.push(commandsOf(commands));
        catchUp();
      } catch (error) {
        for (const id of ids) native.release(COMMANDS, id);
        throw error;
      }
      native.submit(this.#device, ids);
    }
    onSubmittedWorkDone() {
      return wait(ticket => native.workDone(this.#device, ticket), {device: this.#device});
    }
    writeBuffer(buffer, bufferOffset, data, dataOffset = 0, size = undefined) {
      const unit = data?.BYTES_PER_ELEMENT ?? 1, length = data?.byteLength;
      if (typeof length !== 'number') throw TypeError('The data is neither an ArrayBuffer nor a view of one');
      const from = dataOffset * unit, count = size === undefined ? length - from : size * unit;
      if (!(from >= 0 && count >= 0 && from + count <= length)) fail(`${count} bytes from ${from} are not within data of ${length}`);
      if (count % 4 !== 0) fail(`${count} bytes are not a multiple of 4`);
      native.writeBuffer(this.#device, bufferId(buffer), size64(bufferOffset, 'bufferOffset'), data, from, count);
    }
    writeTexture(destination, data, dataLayout, size) {
      const {offset = 0, bytesPerRow, rowsPerImage} = record(dataLayout, 'dataLayout');
      native.writeTexture(this.#device, placed(destination, 'destination'), data,
        [size64(offset, 'offset'), rows(bytesPerRow), rows(rowsPerImage), ...extent(size, 'size')]);
    }
    copyExternalImageToTexture(source, destination, copySize) {
      const {source: image, origin, flipY = false} = record(source, 'source');
      const pixels = native.pixelsOf(image);
      if (!pixels) missing(`GPUQueue.copyExternalImageToTexture from ${image?.constructor?.name ?? String(image)}`);
      if (destination.premultipliedAlpha) missing('GPUQueue.copyExternalImageToTexture with premultipliedAlpha');
      if (destination.colorSpace !== undefined && destination.colorSpace !== 'srgb') missing(`The colour space '${destination.colorSpace}'`);
      const [x, y] = corner(origin, 'origin'), [across, down, layers] = extent(copySize, 'copySize');
      if (layers > 1 || x + across > image.width || y + down > image.height) fail('The copy is not within the picture');
      if (across && down) native.writePicture(this.#device, placed(destination, 'destination'), pixels, [image.width, x, y, Number(Boolean(flipY)), across, down]);
    }
  }

  // ---- Devices ------------------------------------------------------------------------------------------

  /** The numbers of a render pipeline, in the order that resources.rs reads them. */
  function pipelineSpec(descriptor) {
    const {layout, vertex, primitive = {}, depthStencil, multisample = {}, fragment, label} = record(descriptor, 'GPURenderPipelineDescriptor');
    if (layout === undefined) throw TypeError("A pipeline needs a layout or 'auto'");
    without(record(vertex, 'vertex'), ['constants'], 'GPUVertexState');
    const buffers = [];
    for (const buffer of vertex.buffers ?? []) {
      if (buffer === null || buffer === undefined) {
        buffers.push(-1);
        continue;
      }
      const attributes = list(buffer.attributes, 'attributes');
      buffers.push(size64(buffer.arrayStride, 'arrayStride'), named('stepModes', buffer.stepMode ?? 'vertex', 'stepMode'), attributes.length);
      for (const {format, offset, shaderLocation} of attributes)
        buffers.push(named('vertexFormats', format, 'vertex format'), size64(offset, 'offset'), whole(shaderLocation, 'shaderLocation'));
    }
    const {topology = 'triangle-list', stripIndexFormat, frontFace = 'ccw', cullMode = 'none', unclippedDepth = false} = primitive;
    const depth = [];
    if (depthStencil) {
      const {format, depthWriteEnabled, depthCompare, depthBias = 0, depthBiasSlopeScale = 0, depthBiasClamp = 0} = depthStencil;
      without(depthStencil, ['stencilFront', 'stencilBack', 'stencilReadMask', 'stencilWriteMask'], 'GPUDepthStencilState');
      depth.push(named('formats', format, 'depth format'), depthWriteEnabled === undefined ? -1 : Number(Boolean(depthWriteEnabled)),
        maybe('compares', depthCompare, 'depthCompare'), Math.trunc(real(depthBias, 'depthBias')), real(depthBiasSlopeScale, 'depthBiasSlopeScale'),
        real(depthBiasClamp, 'depthBiasClamp'));
    }
    const targets = [];
    if (fragment) {
      without(fragment, ['constants'], 'GPUFragmentState');
      for (const target of fragment.targets) {
        if (target === null || target === undefined) {
          targets.push(-1, 0, -1, 0, 0, 0, 0, 0);
          continue;
        }
        const {format, blend, writeMask = 15} = target;
        targets.push(named('formats', format, 'target format'), whole(writeMask, 'writeMask', 15));
        for (const part of blend ? [blend.color, blend.alpha] : [null, null]) {
          const {operation: how = 'add', srcFactor = 'one', dstFactor = 'zero'} = part ?? {};
          targets.push(part === null ? -1 : named('blendOperations', how, 'blend operation'), named('blendFactors', srcFactor, 'srcFactor'),
            named('blendFactors', dstFactor, 'dstFactor'));
        }
      }
    }
    return [layout === 'auto' ? -1 : pipelineLayoutId(layout), moduleId(vertex.module), text(vertex.entryPoint), buffers,
      [named('topologies', topology, 'topology'), maybe('indexFormats', stripIndexFormat, 'stripIndexFormat'),
        named('frontFaces', frontFace, 'frontFace'), named('cullModes', cullMode, 'cullMode'), Number(Boolean(unclippedDepth))],
      depth, [whole(multisample.count ?? 1, 'count'), whole(multisample.mask ?? 0xffffffff, 'mask'), Number(Boolean(multisample.alphaToCoverageEnabled))],
      fragment ? moduleId(fragment.module) : -1, text(fragment?.entryPoint), targets, text(label)];
  }

  /** What a binding is, as four numbers: a buffer, a sampler or a texture. */
  function bindingLayout(entry) {
    const {binding, visibility, buffer, sampler, texture} = record(entry, 'GPUBindGroupLayoutEntry');
    without(entry, ['storageTexture', 'externalTexture', 'bindingArraySize'], 'GPUBindGroupLayoutEntry');
    if ([buffer, sampler, texture].filter(Boolean).length !== 1) throw TypeError('A binding is one of a buffer, a sampler and a texture');
    const head = [whole(binding, 'binding'), whole(visibility, 'visibility')];
    if (buffer) return [...head, 0, named('bufferTypes', buffer.type ?? 'uniform', 'buffer type'), Number(Boolean(buffer.hasDynamicOffset)),
      size64(buffer.minBindingSize ?? 0, 'minBindingSize')];
    if (sampler) return [...head, 1, named('samplerTypes', sampler.type ?? 'filtering', 'sampler type'), 0, 0];
    return [...head, 2, named('sampleTypes', texture.sampleType ?? 'float', 'sample type'),
      named('viewDimensions', texture.viewDimension ?? '2d', 'view dimension'), Number(Boolean(texture.multisampled))];
  }

  function boundResource({binding, resource}) {
    const head = whole(binding, 'binding');
    if (resource instanceof GPUBuffer) return [head, 0, bufferId(resource), 0, -1];
    if (resource instanceof GPUSampler) return [head, 1, samplerId(resource), 0, 0];
    if (resource instanceof GPUTextureView || resource instanceof GPUTexture) return [head, 2, attached(resource), 0, 0];
    const {buffer, offset = 0, size} = record(resource, 'resource');
    return [head, 0, bufferId(buffer), size64(offset, 'offset'), size === undefined ? -1 : size64(size, 'size')];
  }

  class GPUSupportedFeatures extends Set {
    add(name) { return tables.features.includes(name) && !Object.isFrozen(this) ? super.add(name) : this; }
  }
  const featuresOf = names => Object.freeze(new GPUSupportedFeatures(names));
  class GPUSupportedLimits {
    constructor(key, pairs) {
      illegal(key);
      for (let at = 0; at < pairs.length; at += 2) this[pairs[at]] = Number(pairs[at + 1]);
      Object.freeze(this);
    }
  }
  class GPUAdapterInfo {
    constructor(key, [vendor, name, backend, software]) {
      illegal(key);
      this.vendor = vendor;
      this.architecture = '';
      this.device = name;
      this.description = `${name} (${backend})`;
      this.isFallbackAdapter = software === 'true';
      Object.freeze(this);
    }
  }

  const devices = new Map();
  let deviceOf, lose;
  class GPUDevice extends EventTarget {
    #id;
    #lose;
    onuncapturederror = null;
    constructor(key, id, info, label) {
      illegal(key);
      super();
      this.#id = id;
      this.label = label;
      this.adapterInfo = info;
      this.features = featuresOf(native.deviceFeatures(id));
      this.limits = new GPUSupportedLimits(KEY, native.deviceLimits(id));
      this.queue = new GPUQueue(KEY, id);
      this.lost = new Promise(resolve => { this.#lose = resolve; });
    }
    static {
      deviceOf = value => typeof value === 'object' && value !== null && #id in value ? value.#id : refused('GPUDevice');
      // What still waits for a device that is gone would wait for ever.
      lose = (device, reason, message) => {
        for (const [ticket, waiter] of waiting) {
          if (waiter.device !== device.#id) continue;
          waiting.delete(ticket);
          waiter.settle(waiter.lost === undefined, waiter.lost);
        }
        device.#lose(new GPUDeviceLostInfo(KEY, reason, message));
      };
    }
    destroy() {
      catchUp();
      native.destroyDevice(this.#id);
    }
    pushErrorScope(filter) {
      catchUp();
      native.pushScope(this.#id, named('errorFilters', filter, 'error filter'));
    }
    popErrorScope() {
      catchUp();
      const caught = native.popScope(this.#id);
      if (caught === undefined) return Promise.reject(new DOMException('No error scope is open', 'OperationError'));
      return Promise.resolve(caught && errorOf(caught[0], caught[1]));
    }
    createBuffer(descriptor) {
      const {size, usage, label} = record(descriptor, 'GPUBufferDescriptor');
      without({mappedAtCreation: descriptor.mappedAtCreation || undefined}, ['mappedAtCreation'], 'GPUBufferDescriptor');
      const bytes = size64(size, 'size'), bits = whole(usage, 'usage');
      return new GPUBuffer(KEY, this.#id, native.buffer(this.#id, bytes, bits, text(label)), bytes, bits, text(label));
    }
    createTexture(descriptor) {
      const {size, mipLevelCount = 1, sampleCount = 1, dimension = '2d', format, usage, viewFormats = [], label} =
        record(descriptor, 'GPUTextureDescriptor');
      const spec = [...extent(size, 'size'), whole(mipLevelCount, 'mipLevelCount'), whole(sampleCount, 'sampleCount'),
        named('dimensions', dimension, 'dimension'), named('formats', format, 'format'), whole(usage, 'usage'),
        ...list(viewFormats, 'viewFormats').map(value => named('formats', value, 'view format'))];
      return new GPUTexture(KEY, native.texture(this.#id, spec, text(label)), spec, text(label));
    }
    createSampler(descriptor = {}) {
      const {addressModeU: u = 'clamp-to-edge', addressModeV: v = 'clamp-to-edge', addressModeW: w = 'clamp-to-edge', magFilter = 'nearest',
        minFilter = 'nearest', mipmapFilter = 'nearest', lodMinClamp = 0, lodMaxClamp = 32, compare, maxAnisotropy = 1, label} = descriptor;
      const address = value => named('addressModes', value, 'address mode'), filter = value => named('filters', value, 'filter');
      return new GPUSampler(KEY, native.sampler(this.#id, [address(u), address(v), address(w), filter(magFilter), filter(minFilter),
        filter(mipmapFilter), maybe('compares', compare, 'compare'), Math.min(16, whole(maxAnisotropy, 'maxAnisotropy')),
        real(lodMinClamp, 'lodMinClamp'), real(lodMaxClamp, 'lodMaxClamp')], text(label)), text(label));
    }
    createBindGroupLayout(descriptor) {
      const {entries, label} = record(descriptor, 'GPUBindGroupLayoutDescriptor');
      return new GPUBindGroupLayout(KEY, native.groupLayout(this.#id, list(entries, 'entries').flatMap(bindingLayout), text(label)), text(label));
    }
    createPipelineLayout(descriptor) {
      const {bindGroupLayouts, label} = record(descriptor, 'GPUPipelineLayoutDescriptor');
      const ids = list(bindGroupLayouts, 'bindGroupLayouts').map(layout => layout ? groupLayoutId(layout) : -1);
      return new GPUPipelineLayout(KEY, native.pipelineLayout(this.#id, ids, text(label)), text(label));
    }
    createBindGroup(descriptor) {
      const {layout, entries, label} = record(descriptor, 'GPUBindGroupDescriptor');
      const resources = list(entries, 'entries').flatMap(boundResource);
      return new GPUBindGroup(KEY, native.group(this.#id, groupLayoutId(layout), resources, text(label)), text(label));
    }
    createShaderModule(descriptor) {
      const {code, label} = record(descriptor, 'GPUShaderModuleDescriptor');
      return new GPUShaderModule(KEY, native.module(this.#id, String(code), text(label)), text(label));
    }
    createRenderPipeline(descriptor) {
      const id = native.pipeline(this.#id, pipelineSpec(descriptor), -1);
      flush();
      later ??= [];
      return new GPURenderPipeline(KEY, id, text(descriptor.label));
    }
    createRenderPipelineAsync(descriptor) {
      return wait(ticket => native.pipeline(this.#id, pipelineSpec(descriptor), ticket), {
        value: id => new GPURenderPipeline(KEY, id, text(descriptor.label)),
        refuse: message => {
          const cut = message.indexOf('\n');
          return new GPUPipelineError(message.slice(cut + 1), {reason: message.slice(0, cut) === 'validation' ? 'validation' : 'internal'});
        }
      });
    }
    createCommandEncoder(descriptor = {}) {
      return new GPUCommandEncoder(KEY, native.encoder(this.#id, text(descriptor.label)), text(descriptor.label));
    }
    createQuerySet(descriptor) {
      const {type, count, label} = record(descriptor, 'GPUQuerySetDescriptor');
      if (type !== 'timestamp') missing(`A query set of type '${type}'`);
      if (!this.features.has('timestamp-query')) throw TypeError("The device was opened without 'timestamp-query'");
      return new GPUQuerySet(KEY, native.querySet(this.#id, whole(count, 'count', 4096), text(label)), count, text(label));
    }
  }

  let adapterId;
  class GPUAdapter {
    #id;
    constructor(key, id) {
      illegal(key);
      this.#id = id;
      this.features = featuresOf(native.adapterFeatures(id));
      this.limits = new GPUSupportedLimits(KEY, native.adapterLimits(id));
      this.info = new GPUAdapterInfo(KEY, native.adapterInfo(id));
      keep(this, ADAPTER, id);
    }
    static { adapterId = adapter => adapter.#id; }
    async requestDevice(descriptor = {}) {
      const {requiredFeatures = [], requiredLimits = {}, label} = descriptor;
      const features = list(requiredFeatures, 'requiredFeatures').map(name => {
        if (!this.features.has(name)) throw TypeError(`The adapter does not have the feature '${name}'`);
        return named('features', name, 'feature');
      });
      const limits = Object.entries(requiredLimits).filter(([, value]) => value !== undefined);
      let id;
      try {
        id = native.device(adapterId(this), features, limits.map(([name]) => name), limits.map(([name, value]) => size64(value, name)), text(label));
      } catch (error) {
        // The host has its own spelling of a limit: max_texture_dimension_2d.
        fail(error.message.replace(/\bm(?:ax|in)(?:_[a-z0-9]+)+/g, name => name.replace(/_([a-z0-9]+)/g, (_, part) => part === '2d' ? '2D' : part[0].toUpperCase() + part.slice(1))));
      }
      const device = new GPUDevice(KEY, id, this.info, text(label));
      devices.set(id, device);
      return device;
    }
  }

  class GPU {
    wgslLanguageFeatures = Object.freeze(new Set());
    constructor(key) { illegal(key); }
    /** The host picked the adapter, so `powerPreference` is not asked for: see its option --power. */
    async requestAdapter(options = {}) {
      if (options?.featureLevel !== undefined && !['core', 'compatibility'].includes(options.featureLevel)) return null;
      const id = native.adapter();
      return id === null ? null : new GPUAdapter(KEY, id);
    }
    getPreferredCanvasFormat() { return 'bgra8unorm'; }
  }

  // ---- Canvases ------------------------------------------------------------------------------------------------

  const contexts = [];
  // Slot zero belongs to the world. A single transparent Play layer can borrow its device.
  // Reuse the native slot, never the JS context: a released layer must stay inert.
  let overlaySlot, overlay, releaseOverlay;
  class GPUCanvasContext {
    #id;
    #borrowed;
    #closed = false;
    static {
      releaseOverlay = context => {
        context.unconfigure();
        context.#closed = true;
        context.#borrowed = undefined;
      };
    }
    #configuration = null;
    #texture = null;
    constructor(key, canvas, borrowed) {
      illegal(key);
      this.#id = borrowed ? (overlaySlot ??= native.canvas()) : native.canvas();
      this.#borrowed = borrowed;
      this.canvas = canvas;
      contexts.push(this);
    }
    configure(configuration) {
      const {device, format, usage = 16, viewFormats = [], colorSpace = 'srgb', toneMapping, alphaMode = 'opaque'} =
        record(configuration, 'GPUCanvasConfiguration');
      if (!['bgra8unorm', 'rgba8unorm', 'rgba16float'].includes(format)) throw TypeError(`A canvas cannot have the format '${format}'`);
      if (!['opaque', 'premultiplied'].includes(alphaMode)) throw TypeError(`alphaMode: '${alphaMode}'`);
      if (colorSpace !== 'srgb') missing(`A canvas of the colour space '${colorSpace}'`);
      if (toneMapping?.mode !== undefined && toneMapping.mode !== 'standard') missing(`A canvas with the tone mapping '${toneMapping.mode}'`);
      if (this.#closed) fail('This overlay is closed', 'InvalidStateError');
      if (this.#borrowed && (device !== this.#borrowed || contexts[0]?.getConfiguration()?.device !== device ||
          alphaMode !== 'premultiplied')) fail('An overlay needs the current canvas device and premultiplied alpha', 'InvalidStateError');
      const formats = list(viewFormats, 'viewFormats');
      this.expire();
      native.configureCanvas(this.#id, deviceOf(device), named('formats', format, 'format'), whole(usage, 'usage'),
        formats.map(value => named('formats', value, 'view format')));
      this.#configuration = {device, format, usage, viewFormats: formats, colorSpace, toneMapping: {mode: 'standard'}, alphaMode};
    }
    unconfigure() {
      if (this.#closed) return;
      this.expire();
      this.#configuration = null;
      native.unconfigureCanvas(this.#id);
    }
    getConfiguration() { return this.#configuration && {...this.#configuration, viewFormats: [...this.#configuration.viewFormats]}; }
    getCurrentTexture() {
      if (this.#texture) return this.#texture;
      if (!this.#configuration) fail('The canvas context is not configured', 'InvalidStateError');
      const {width, height} = this.canvas, {format, usage} = this.#configuration;
      if (!width || !height) fail('The canvas has no size', 'InvalidStateError');
      const id = native.canvasTexture(this.#id, width, height);
      this.#texture = new GPUTexture(KEY, id, [width, height, 1, 1, 1, 1, places.formats.get(format), usage], 'canvas', true);
      return this.#texture;
    }
    /** @internal The frame was shown, or the canvas has another size. */
    expire() {
      if (this.#texture) expireTexture(this.#texture);
      this.#texture = null;
    }
  }
  native.contextFor = canvas => new GPUCanvasContext(KEY, canvas);
  native.canvasDevice = canvas => contexts[0]?.canvas === canvas ? contexts[0].getConfiguration()?.device : undefined;
  native.overlayContextFor = (canvas, device) => {
    if (overlay || !device || contexts[0]?.getConfiguration()?.device !== device)
      fail('An overlay needs a configured main canvas', 'InvalidStateError');
    return overlay = new GPUCanvasContext(KEY, canvas, device);
  };
  native.releaseOverlayContext = canvas => {
    if (overlay && overlay.canvas === canvas) {
      releaseOverlay(overlay);
      contexts.pop();
      overlay = undefined;
    }
  };
  native.endFrame = () => {
    catchUp();
    for (const context of contexts) context.expire();
  };

  // ---- What the host tells ------------------------------------------------------------------------------------------

  native.isWaiting = () => waiting.size > 0;
  /** Settles what threads and the GPU have finished. Tells whether there was anything. */
  native.settle = () => {
    // A paused page can pump events for a long time without drawing.
    if (collected.length && !used && !later?.length) drainCollected();
    const events = native.events();
    if (events === undefined) return false;
    for (let at = 0; at < events.length; at += 4) {
      const [kind, number, outcome, value] = [events[at], events[at + 1], events[at + 2], events[at + 3]];
      if (kind === 0) {
        const waiter = waiting.get(number);
        waiting.delete(number);
        waiter?.settle(outcome, value);
        continue;
      }
      if (kind === 3) {
        native.workerEvent(number, outcome, value);
        continue;
      }
      const device = devices.get(number);
      if (kind === 2) {
        devices.delete(number);
        if (device) lose(device, outcome, value);
        continue;
      }
      const event = new GPUUncapturedErrorEvent('uncapturederror', {error: errorOf(outcome, value), cancelable: true});
      if (!device || device.dispatchEvent(event)) console.error(`Uncaptured WebGPU ${outcome} error: ${value}`);
    }
    return true;
  };

  // ---- Names ------------------------------------------------------------------------------------------------------------

  /** Methods of WebGPU that this host does not have: calling one says so. */
  function absent(type, names) {
    for (const name of names) Object.defineProperty(type.prototype, name, {configurable: true, writable: true, value() { missing(`${type.name}.${name}`); }});
  }
  absent(GPUDevice, ['createComputePipeline', 'createComputePipelineAsync', 'createRenderBundleEncoder', 'importExternalTexture']);
  absent(GPUCommandEncoder, ['beginComputePass', 'copyBufferToTexture', 'clearBuffer', 'pushDebugGroup', 'popDebugGroup', 'insertDebugMarker']);
  absent(GPURenderPassEncoder, ['setBlendConstant', 'setStencilReference', 'beginOcclusionQuery', 'endOcclusionQuery', 'executeBundles',
    'drawIndirect', 'drawIndexedIndirect', 'pushDebugGroup', 'popDebugGroup', 'insertDebugMarker']);

  const classes = {GPU, GPUAdapter, GPUAdapterInfo, GPUBindGroup, GPUBindGroupLayout, GPUBuffer, GPUCanvasContext, GPUCommandBuffer, GPUCommandEncoder,
    GPUDevice, GPUDeviceLostInfo, GPUError, GPUInternalError, GPUOutOfMemoryError, GPUPipelineError, GPUPipelineLayout, GPUQuerySet, GPUQueue,
    GPURenderPassEncoder, GPURenderPipeline, GPUSampler, GPUShaderModule, GPUSupportedFeatures, GPUSupportedLimits, GPUTexture, GPUTextureView,
    GPUUncapturedErrorEvent, GPUValidationError};
  const flags = {
    GPUBufferUsage: {MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, INDEX: 16, VERTEX: 32, UNIFORM: 64, STORAGE: 128, INDIRECT: 256, QUERY_RESOLVE: 512},
    GPUTextureUsage: {COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16},
    GPUShaderStage: {VERTEX: 1, FRAGMENT: 2, COMPUTE: 4}, GPUMapMode: {READ: 1, WRITE: 2},
    GPUColorWrite: {RED: 1, GREEN: 2, BLUE: 4, ALPHA: 8, ALL: 15}
  };
  for (const [name, value] of [...Object.entries(classes), ...Object.entries(flags).map(([name, value]) => [name, Object.freeze(value)])])
    Object.defineProperty(globalThis, name, {value, writable: true, configurable: true});
  Object.defineProperty(navigator, 'gpu', {value: new GPU(KEY), enumerable: true});
  delete globalThis.EgretWebGPUHost;
})();
