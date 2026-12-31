// SPDX-License-Identifier: Apache-2.0
// A scene for verify.mjs that asks the desktop host's WebGPU and its page for what a World3D game asks, right and
// wrong, and says `check: <name>` for each answer that is right. Then it runs a World3D app of its own, with a model
// and a picture from the packed files, and says what input it hears.
import {createBoxGeometry3D, createDirectionalLight3D, createStandardMaterial3D, createPerspectiveCamera3D, Mesh3D, Scene3D} from '@egret/engine/world3d';
import {createWorld3DApp, loadGltfFromUrl3D, loadTexture3D, prepareFirstFrame3D} from '@egret/engine/webgpu/world3d';

const same = (value, expected, what) => {
  const [one, two] = [value, expected].map(item => JSON.stringify(item));
  if (one !== two) throw Error(`${what}: ${one}, not ${two}`);
};
const near = (value, expected, slack, what) => {
  if (value.length !== expected.length || value.some((item, at) => Math.abs(item - expected[at]) > slack)) throw Error(`${what}: ${[...value]}, not ${expected}`);
};
/** The name and the text of what a call throws or a promise is refused with. */
async function refusal(work, what) {
  try { await work(); } catch (error) { return `${error.name}: ${error.message}`; }
  throw Error(`${what} was not refused`);
}
async function refused(work, pattern, what) {
  const text = await refusal(work, what);
  if (!pattern.test(text)) throw Error(`${what} was refused with "${text}"`);
}

const SHADER = `
@group(0) @binding(0) var<uniform> tint: vec4f;
@group(0) @binding(1) var picture: texture_2d<f32>;
@group(0) @binding(2) var smooth_: sampler;
struct Out { @builtin(position) at: vec4f, @location(0) uv: vec2f }
@vertex fn vertex(@location(0) at: vec2f, @location(1) shift: vec2f) -> Out {
  return Out(vec4f(at + shift, 0.5, 1), at * vec2f(0.5, -0.5) + 0.5);
}
@fragment fn fragment(in: Out) -> @location(0) vec4f { return textureSample(picture, smooth_, in.uv) * tint; }`;

/** The checks by name. Each gets a device of its own page of errors. */
const checks = {
  async adapter() {
    const adapter = await navigator.gpu.requestAdapter({powerPreference: 'high-performance'});
    if (!adapter.features.has('rg11b10ufloat-renderable') && adapter.features.size === 0) throw Error('The adapter has no features');
    if (!(adapter.limits.maxTextureDimension2D >= 8192)) throw Error(`maxTextureDimension2D is ${adapter.limits.maxTextureDimension2D}`);
    await refused(() => adapter.requestDevice({requiredLimits: {maxTextureDimension2D: 1 << 30}}), /OperationError.*maxTextureDimension2D/, 'a limit above that of the adapter');
    await refused(() => adapter.requestDevice({requiredFeatures: ['no-such-feature']}), /TypeError.*no-such-feature/, 'an unknown feature');
  },
  async buffers(device) {
    const bytes = Uint8Array.from({length: 64}, (_, at) => at * 3);
    const one = device.createBuffer({size: 64, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC});
    const two = device.createBuffer({size: 64, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
    device.queue.writeBuffer(one, 0, bytes);
    device.queue.writeBuffer(one, 8, new Float32Array([1, 2, 3, 4]), 1, 2);
    new Uint8Array(bytes.buffer).set(new Uint8Array(new Float32Array([2, 3]).buffer), 8);
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(one, 0, two, 0, 64);
    device.queue.submit([encoder.finish()]);
    await refused(() => two.getMappedRange(), /OperationError/, 'the range of a buffer that is not mapped');
    await two.mapAsync(GPUMapMode.READ);
    same(two.mapState, 'mapped', 'the state of a mapped buffer');
    const range = two.getMappedRange();
    same([...new Uint8Array(range)], [...bytes], 'the bytes of a buffer');
    two.unmap();
    same(range.byteLength, 0, 'the length of a range after unmap()');
    await refused(() => device.queue.submit([encoder.finish()]), /./, 'a second finish()');
    one.destroy();
    two.destroy();
  },
  async scopes(device) {
    device.pushErrorScope('validation');
    device.pushErrorScope('out-of-memory');
    device.createTexture({size: [1 << 20, 4], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING});
    same(await device.popErrorScope(), null, 'the inner scope');
    const error = await device.popErrorScope();
    if (!(error instanceof GPUValidationError) || !/dimension|1048576/i.test(error.message)) throw Error(`The outer scope has ${error?.message}`);
    await refused(() => device.popErrorScope(), /OperationError/, 'a scope that is not open');
    const heard = new Promise(resolve => device.addEventListener('uncapturederror', event => {
      event.preventDefault();
      resolve(event.error);
    }, {once: true}));
    device.createTexture({size: [1 << 20, 4], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING});
    if (!((await heard) instanceof GPUValidationError)) throw Error('An error outside a scope is not a GPUValidationError');
    // A run that ends with scopes open still ends well.
    left = await open();
    left.pushErrorScope('validation');
    left.pushErrorScope('internal');
  },
  async shaders(device) {
    device.pushErrorScope('validation');
    const module = device.createShaderModule({code: '@fragment fn main() -> @location(0) vec4f {\n  return nothing;\n}', label: 'wrong'});
    const error = await device.popErrorScope();
    if (!(error instanceof GPUValidationError) || !/nothing/.test(error.message)) throw Error(`A wrong shader says ${error?.message}`);
    const [message] = (await module.getCompilationInfo()).messages;
    same([message.type, message.lineNum], ['error', 2], 'the place of a shader error');
    const pipeline = {layout: 'auto', vertex: {module, entryPoint: 'main'}};
    const text = await refusal(() => device.createRenderPipelineAsync(pipeline), 'a pipeline of a wrong shader');
    if (!text.startsWith('GPUPipelineError')) throw Error(`A pipeline of a wrong shader is refused with ${text}`);
    // The other kind of call gives a pipeline that is wrong, and tells the scope it was made in.
    const good = device.createShaderModule({code: SHADER}), wrong = {layout: 'auto', vertex: {module: good, entryPoint: 'none'},
      depthStencil: {format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less'}};
    device.pushErrorScope('validation');
    device.createRenderPipeline(wrong);
    const caught = await device.popErrorScope();
    if (!/none/.test(caught?.message)) throw Error(`A pipeline without its entry point says ${caught?.message}`);
    const heard = new Promise(resolve => device.addEventListener('uncapturederror', event => {
      event.preventDefault();
      resolve(event.error.message);
    }, {once: true}));
    device.createRenderPipeline(wrong);
    if (!/none/.test(await heard)) throw Error(`A pipeline without its entry point says ${await heard}`);
  },
  async drawing(device) {
    const module = device.createShaderModule({code: SHADER});
    const vertex = {module, buffers: [
      {arrayStride: 8, attributes: [{shaderLocation: 0, offset: 0, format: 'float32x2'}]},
      {arrayStride: 8, stepMode: 'instance', attributes: [{shaderLocation: 1, offset: 0, format: 'float32x2'}]}]};
    const pipeline = await device.createRenderPipelineAsync({layout: 'auto', vertex, primitive: {topology: 'triangle-list'},
      fragment: {module, targets: [{format: 'rgba8unorm'}]}});
    const buffer = (data, usage) => {
      const made = device.createBuffer({size: data.byteLength, usage: usage | GPUBufferUsage.COPY_DST});
      device.queue.writeBuffer(made, 0, data);
      return made;
    };
    const corners = buffer(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), GPUBufferUsage.VERTEX);
    const shifts = buffer(new Float32Array([9, 9, 0, 0]), GPUBufferUsage.VERTEX);
    const indices = buffer(new Uint16Array([0, 1, 2, 0, 2, 3]), GPUBufferUsage.INDEX);
    const tint = buffer(new Float32Array([1, 0.5, 1, 1]), GPUBufferUsage.UNIFORM);
    const picture = device.createTexture({size: [2, 2], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST});
    device.queue.writeTexture({texture: picture}, new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]), {bytesPerRow: 8}, [2, 2]);
    const group = device.createBindGroup({layout: pipeline.getBindGroupLayout(0), entries: [{binding: 0, resource: {buffer: tint}},
      {binding: 1, resource: picture.createView()}, {binding: 2, resource: device.createSampler()}]});
    const target = device.createTexture({size: [4, 4], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC});
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({colorAttachments: [{view: target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1]}]});
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.setVertexBuffer(0, corners);
    pass.setVertexBuffer(1, shifts);
    pass.setIndexBuffer(indices, 'uint16');
    // The left half only, and only the second instance.
    pass.setScissorRect(0, 0, 2, 4);
    pass.drawIndexed(6, 1, 0, 0, 1);
    pass.end();
    device.queue.submit([encoder.finish()]);
    const pixel = await reader(device, target);
    near(pixel(0, 0), [255, 0, 0, 255], 1, 'the top left pixel');
    near(pixel(1, 3), [0, 0, 255, 255], 1, 'the bottom left pixel');
    near(pixel(3, 0), [0, 0, 0, 255], 0, 'a pixel outside of the scissors');
  },
  async pictures(device) {
    const response = await fetch('pictures/corners.png');
    same([response.ok, response.headers.get('content-type')], [true, 'image/png'], 'the answer to a fetch');
    const blob = await response.blob(), upload = async options => {
      const bitmap = await createImageBitmap(blob, options);
      same([bitmap.width, bitmap.height], [8, 4], 'the size of a picture');
      const texture = device.createTexture({size: [8, 4], format: 'rgba8unorm', usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT});
      device.queue.copyExternalImageToTexture({source: bitmap}, {texture}, [8, 4]);
      bitmap.close();
      return reader(device, texture);
    };
    same((await upload())(0, 0), [255, 0, 0, 255], 'the first pixel of a picture');
    same((await upload({imageOrientation: 'flipY'}))(0, 0), [0, 0, 255, 128], 'the first pixel of a picture upside down');
    const missing = await fetch('pictures/none.png');
    same([missing.ok, missing.status], [false, 404], 'the answer for a file that is not packed');
    await refused(() => fetch('https://example.invalid/a.png'), /TypeError.*packs/, 'a file from elsewhere');
    await refused(() => createImageBitmap(new Blob([new Uint8Array(8)])), /InvalidStateError/, 'a picture of no known kind');
    const wide = await (await fetch('pictures/wide.png')).blob();
    await refused(() => createImageBitmap(wide), /InvalidStateError.*4096/, 'a picture that is too wide');
  },
  async canvas(device) {
    const context = document.querySelector('canvas').getContext('webgpu');
    context.configure({device, format: 'bgra8unorm'});
    const clear = () => {
      const encoder = device.createCommandEncoder();
      encoder.beginRenderPass({colorAttachments: [{view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store'}]}).end();
      device.queue.submit([encoder.finish()]);
    };
    clear();
    context.getCurrentTexture().destroy();
    // A page has a new texture in the next frame, whatever became of the last one.
    await new Promise(requestAnimationFrame);
    device.pushErrorScope('validation');
    clear();
    same((await device.popErrorScope())?.message, undefined, 'the frame after a destroyed texture');
    context.unconfigure();
  },
  async absent(device) {
    const encoder = device.createCommandEncoder(), wanted = {
      'GPUDevice.createComputePipeline': () => device.createComputePipeline({}), 'GPUDevice.createRenderBundleEncoder': () => device.createRenderBundleEncoder({}),
      'GPUDevice.importExternalTexture': () => device.importExternalTexture({}), 'GPUCommandEncoder.beginComputePass': () => encoder.beginComputePass(),
      'type .occlusion.': () => device.createQuerySet({type: 'occlusion', count: 1}),
      'mappedAtCreation': () => device.createBuffer({size: 4, usage: GPUBufferUsage.VERTEX, mappedAtCreation: true}),
      'getContext': () => { if (document.querySelector('canvas').getContext('2d') === null) throw new DOMException('getContext', 'NotSupportedError'); }
    };
    for (const [name, work] of Object.entries(wanted)) await refused(work, new RegExp(`^NotSupportedError.*${name}`), name);
  },
  async page() {
    const order = [];
    await new Promise(resolve => {
      setTimeout(() => { order.push('timer'); resolve(); }, 0);
      queueMicrotask(() => order.push('microtask'));
      Promise.resolve().then(() => order.push('promise'));
    });
    same(order, ['microtask', 'promise', 'timer'], 'the order of tasks');
    same(new URL('../b/c.png?x=1#y', 'https://host/a/d/e').href, 'https://host/a/b/c.png?x=1#y', 'an address');
    same(new TextDecoder().decode(new TextEncoder().encode('白鹭😀')), '白鹭😀', 'text to bytes and back');
    same(await new Blob(['a', new Uint8Array([98])]).text(), 'ab', 'the text of a Blob');
    same([innerWidth, innerHeight, new URLSearchParams(location.search).get('word')], [640, 360, '白鹭'], 'the size of the window and its address');
    const before = await new Promise(requestAnimationFrame), after = await new Promise(requestAnimationFrame);
    if (!(after > before)) throw Error(`Frames at ${before} and ${after}`);
  },
  async loss(device) {
    const buffer = device.createBuffer({size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST});
    const mapped = refusal(() => buffer.mapAsync(GPUMapMode.READ), 'mapping on a device that goes');
    device.destroy();
    same((await device.lost).reason, 'destroyed', 'the reason of a loss');
    await mapped;
    // On a lost device calls do nothing, as in a page: what they make is wrong, but only the loss is told.
    const late = device.createBuffer({size: 16, usage: GPUBufferUsage.COPY_DST});
    device.queue.writeBuffer(late, 0, new Uint8Array(16));
    device.queue.submit([]);
    device.pushErrorScope('validation');
    device.createSampler({maxAnisotropy: 0});
    same(await device.popErrorScope(), null, 'the scope of a lost device');
    const done = device.queue.onSubmittedWorkDone().then(() => 'done');
    same(await Promise.race([done, new Promise(resolve => setTimeout(() => resolve('waits'), 1000))]), 'done', 'the end of work on a lost device');
  }
};
const open = async () => (await navigator.gpu.requestAdapter()).requestDevice();
/** Holds on to a device for as long as the scene runs. */
let left;

/** Opens devices and has the GPU take each away, as a driver may do time and again in a long game. */
async function loseDevices(count) {
  for (let at = 0; at < count; at++) {
    const device = await open();
    const view = device.createTexture({size: [1024, 1024], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT}).createView();
    const encoder = device.createCommandEncoder();
    encoder.beginRenderPass({colorAttachments: [{view, loadOp: 'clear', storeOp: 'store'}]}).end();
    device.queue.submit([encoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    device.destroy();
    await device.lost;
  }
}

/** Copies a texture of four bytes a pixel and gives its pixels by place. */
async function reader(device, texture) {
  const buffer = device.createBuffer({size: 256 * texture.height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST});
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer({texture}, {buffer, bytesPerRow: 256}, [texture.width, texture.height]);
  device.queue.submit([encoder.finish()]);
  await buffer.mapAsync(GPUMapMode.READ);
  const bytes = new Uint8Array(buffer.getMappedRange().slice(0));
  buffer.unmap();
  return (x, y) => [...bytes.subarray(y * 256 + x * 4, y * 256 + x * 4 + 4)];
}

const RETIRE_SHADER = `
@group(0) @binding(0) var<uniform> color: vec4f;
@vertex fn vert(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  return vec4f(array<vec2f, 3>(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3))[index], 0, 1);
}
@fragment fn frag() -> @location(0) vec4f { return color; }`;

// This run deliberately retains *all* wrappers. No collection or timing
// heuristics can substitute for releasing the lost device's native slots.
async function retirement(canvas, count) {
  if (!Number.isInteger(count) || count < 1 || count > 8) throw Error('retire takes 1 to 8 devices');
  const format = navigator.gpu.getPreferredCanvasFormat();
  const adapter = await navigator.gpu.requestAdapter();
  const timestamps = adapter.features.has('timestamp-query');
  async function make() {
    const device = await adapter.requestDevice({requiredFeatures: timestamps ? ['timestamp-query'] : []});
    const buffer = device.createBuffer({size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.UNIFORM});
    const sampler = device.createSampler();
    const bindings = device.createBindGroupLayout({entries: [{binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: {}}]});
    const layout = device.createPipelineLayout({bindGroupLayouts: [bindings]});
    const group = device.createBindGroup({layout: bindings, entries: [{binding: 0, resource: {buffer}}]});
    const module = device.createShaderModule({code: RETIRE_SHADER});
    const spec = {layout, vertex: {module}, fragment: {module, targets: [{format}]}};
    const pipeline = await device.createRenderPipelineAsync(spec);
    const derived = pipeline.getBindGroupLayout(0);
    const queries = timestamps ? device.createQuerySet({type: 'timestamp', count: 2}) : null;
    return {device, buffer, sampler, bindings, layout, group, module, spec, pipeline, derived, queries};
  }
  const survivor = await make(), held = [];
  let published = 0;
  for (let i = 0; i < count; i++) {
    const old = await make();
    held.push(old);
    const {device, spec} = old;
    old.read = device.createBuffer({size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST});
    await old.read.mapAsync(GPUMapMode.READ);
    device.pushErrorScope('validation');
    old.sync = device.createRenderPipeline(spec);
    // The event pump cannot deliver completion until after this turn's destroy.
    const late = device.createRenderPipelineAsync(spec).then(pipeline => {
      old.late = pipeline;
      published++;
    }, error => {
      if (!(error instanceof GPUPipelineError)) throw error;
    });
    device.destroy();
    await device.lost;
    await late;
    old.read.unmap();
    old.read.destroy();
    if (i === 0) same(await device.popErrorScope(), null, 'a scope closed on loss');
  }
  const {device, buffer, pipeline, group} = survivor;
  const context = canvas.getContext('webgpu');
  context.configure({device, format});
  device.queue.writeBuffer(buffer, 0, new Float32Array([0, 1, 0, 1]));
  function draw() {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({colorAttachments: [{view: context.getCurrentTexture().createView(),
      loadOp: 'clear', storeOp: 'store', clearValue: [1, 0, 0, 1]}]});
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
  console.info('check: retire ' + count + ' timestamp=' + timestamps + ' published=' + published);
  return {survivor, held};
}

export async function start(canvas) {
  const retire = new URLSearchParams(location.search).get('retire');
  if (retire !== null) return retirement(canvas, Number(retire));
  for (const [name, check] of Object.entries(checks)) {
    const adapter = await navigator.gpu.requestAdapter(), device = await adapter.requestDevice();
    const events = [];
    device.addEventListener('uncapturederror', event => events.push(event));
    try {
      await check(device);
      // A check that means to cause an error prevents the default of its event.
      const stray = events.find(event => !event.defaultPrevented);
      if (stray) throw stray.error;
    } catch (error) {
      error.message = `check ${name}: ${error.message}`;
      throw error;
    }
    device.destroy();
    console.info(`check: ${name}`);
  }

  await loseDevices(Number(new URLSearchParams(location.search).get('lose') ?? 0));

  const app = await createWorld3DApp(canvas, {backend: 'webgpu', quality: 'high', dynamicResolution: false});
  same([app.backend, app.fellBack], ['webgpu', false], 'the backend of an app');
  const scene = new Scene3D(), camera = createPerspectiveCamera3D({fov: 45, near: 0.1, far: 50});
  scene.background = [0.02, 0.03, 0.05];
  camera.setPosition(0, 1.2, 5).lookAt(0, 0, 0);
  const sun = createDirectionalLight3D({intensity: 3, castShadow: true});
  sun.setPosition(3, 6, 4).lookAt(0, 0, 0);
  const model = await loadGltfFromUrl3D('models/box.glb');
  model.scene.setPosition(-1.1, 0, 0);
  const box = new Mesh3D(createBoxGeometry3D({}), createStandardMaterial3D({map: await loadTexture3D('pictures/corners.png', {generateMipmaps: true})}));
  box.setPosition(1.1, 0, 0);
  scene.addChild(sun);
  scene.addChild(model.scene);
  scene.addChild(box);
  if (new URLSearchParams(location.search).has('prepare')) {
    app.renderer.resizeToDisplaySize(1);
    const {width, height} = app.renderer.renderSize ?? canvas;
    camera.aspect = width / height;
    const before = app.renderer.info.frame;
    same(await prepareFirstFrame3D(app.renderer, scene, camera), true, 'static opening picture');
    same([app.renderer.info.frame - before, app.view === undefined], [1, true], 'one draw before show');
    console.info('check: prepared');
  }
  let turn = 0;
  app.show(scene, camera, {onUpdate(delta) {
    turn += delta;
    model.scene.setRotation(0.4, turn, 0);
    box.setRotation(0.4, -turn, 0);
    const [pad] = navigator.getGamepads();
    if (pad?.buttons[0].pressed) hear('pad 0');
  }});
  console.info('check: app');

  const heard = new Set();
  function hear(what) {
    if (heard.has(what)) return;
    heard.add(what);
    console.info(`heard: ${what}`);
  }
  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId);
    hear(`${event.pointerType} down ${event.offsetX} ${event.offsetY}`);
  });
  canvas.addEventListener('pointerup', event => hear(`${event.pointerType} up`));
  canvas.addEventListener('click', event => hear(`click ${event.offsetX} ${event.offsetY}`));
  canvas.addEventListener('wheel', event => hear(`wheel ${Math.sign(event.deltaY)}`));
  addEventListener('keydown', event => { hear(`key ${event.code} ${event.key}`); event.preventDefault(); });
  addEventListener('resize', () => hear(`resize ${innerWidth} ${innerHeight}`));
  return app;
}
