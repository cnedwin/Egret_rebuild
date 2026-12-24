// SPDX-License-Identifier: Apache-2.0
// Opt-in check of the 2D shader language with real compilers. It is no part of the test run:
//   node tests/fixtures/shader2d-browser.mjs --playwright <playwright-core> --output <new directory>
// Headless Edge draws every shader of the corpus three times: the author's own text as the browser compiles it, the
// printed GLSL ES 3.00 with WebGL2 and the printed WGSL with WebGPU, 64 x 64 pixels into 32-bit float targets. The
// largest difference of each pair is recorded, in units of the value and in steps of an 8-bit colour. The printed
// texts are kept in the output directory for `xcrun metal` and Naga, and pixels.json holds the inputs and the WebGPU
// results for a run on Metal itself. `--random <count>` (100) and `--from <number>` (0) choose the random programs,
// whose pixels are also compared with what the same program gives in JavaScript.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { shaderCorpus2D } from './shader2d-corpus.mjs';
import { shaderEffects2D } from './shader2d-effects.mjs';
import { shaderFilters2D } from './shader2d-filters.mjs';
import { randomShader2D } from './shader2d-random.mjs';
import { filterStyles2D, shaderStyles2D } from './shader2d-styles.mjs';
import { glslTemplate, glslVertexTemplate, mslTemplate, nativeTemplate, wgslTemplate } from './shader2d-templates.mjs';

const dist = new URL('../../packages/engine/dist/rendering/shader2d/', import.meta.url);
const load = name => import(new URL(name, dist));
const { describeShader2D, defaultShaderRow2D } = await load('shaderDescription2D.js');
const { checkShader2D, checkLegacyShader2D } = await load('shaderCompiler2D.js');
const { printShaderGlsl2D } = await load('shaderGlsl2D.js');
const { printShaderWgsl2D } = await load('shaderWgsl2D.js');
const { printShaderMsl2D } = await load('shaderMsl2D.js');

const option = name => process.argv[process.argv.indexOf(`--${name}`) + 1];
const output = path.resolve(option('output'));
fs.mkdirSync(output);

const jobs = [];
function add(name, checked, row, native, alpha) {
  const stage = checked.fragment ? 'fragment' : 'vertex';
  const module = checked[stage];
  if (!module) throw new Error(`${name}: ${JSON.stringify(checked.findings)}`);
  const print = printer => printer(module, checked.layout);
  const texts = {
    glsl: glslTemplate(print(printShaderGlsl2D), stage),
    wgsl: wgslTemplate(print(printShaderWgsl2D), stage),
    msl: mslTemplate(print(printShaderMsl2D), stage)
  };
  for (const [kind, extension] of [
    ['glsl', 'frag'],
    ['wgsl', 'wgsl'],
    ['msl', 'metal']
  ])
    fs.writeFileSync(path.join(output, `${name}.${extension}`), texts[kind]);
  jobs.push({ name, ...texts, native, alpha, row: [...row] });
}
const number = (name, otherwise) => (process.argv.includes(`--${name}`) ? Number(option(name)) : otherwise);
const first = number('from', 0);
const random = Array.from({ length: number('random', 100) }, (_, i) => randomShader2D(first + i));
const programs = random.map(({ name, fragment }) => ({ name, fragment }));
for (const { native = true, ...input } of [...shaderEffects2D, ...shaderCorpus2D, ...shaderStyles2D, ...programs]) {
  const shader = describeShader2D(input);
  const checked = checkShader2D(shader);
  const values = Object.fromEntries(
    [...shader.uniforms].map(([name, { type, value }]) => [
      name,
      type === 'color' ? [16, 8, 0].map(shift => ((value >> shift) & 255) / 255) : [value].flat()
    ])
  );
  add(input.name, checked, defaultShaderRow2D(shader, checked.layout), native && { text: nativeTemplate(input), values }, 'straight');
}
const { writeShaderParameter2D } = await load('shaderParameters2D.js');
for (const { native = true, ...filter } of [...shaderFilters2D, ...filterStyles2D])
  for (const drawing of ['direct', 'offscreen']) {
    const checked = checkLegacyShader2D({ ...filter, drawing });
    const row = new Float32Array(checked.layout.slots * 4);
    for (const [name, value] of Object.entries(filter.uniforms))
      writeShaderParameter2D(checked.layout.places.get(name), value, row, 0);
    const values = Object.fromEntries(
      Object.entries(filter.uniforms).map(([name, value]) => [name, typeof value === 'object' ? Object.values(value) : [value]])
    );
    add(`${filter.name}-${drawing}`, checked, row, native && { ...filter, values, drawing }, 'premultiplied');
  }

/** Runs in the page. */
async function draw({ jobs, vertex, size }) {
  const count = size * size * 4;
  // A round picture with a soft edge that is empty at the border, tiling noise and a map of bumps.
  const picture = make => {
    const data = new Uint8Array(count);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) data.set(make(x, y).map(v => Math.round(Math.min(1, Math.max(0, v)) * 255)), (y * size + x) * 4);
    return data;
  };
  const wave = (x, y, a, b, c) => Math.sin(((a * x + b * y) / size) * 2 * Math.PI + c);
  const body = picture((x, y) => {
    const r = Math.hypot(x - size / 2, y - size / 2) / (size / 2 - 2);
    const alpha = Math.min(1, Math.max(0, (1 - r) * 6));
    return alpha === 0 ? [0, 0, 0, 0] : [0.3 + 0.6 * (x / size), 0.8 - 0.5 * (y / size), 0.5 + 0.4 * wave(x, y, 3, 2, 0), alpha];
  });
  const multiplied = body.map((v, i) => (i % 4 === 3 ? v : Math.round((v * body[i - (i % 4) + 3]) / 255)));
  const noise = picture((x, y) => {
    const n = 0.5 + 0.2 * wave(x, y, 1, 2, 0.3) + 0.15 * wave(x, y, 5, -3, 1) + 0.1 * wave(x, y, 7, 9, 2);
    return [n, n, n, 1];
  });
  const bumps = picture((x, y) => {
    const v = [0.5 * wave(x, y, 4, 0, 0), 0.5 * wave(x, y, 0, 4, 0), 0.8];
    const l = Math.hypot(...v);
    return [...v.map(c => (c / l) * 0.5 + 0.5), 1];
  });
  const picturesOf = job =>
    [job.alpha === 'premultiplied' ? multiplied : body, job.name === 'normal-light' ? bumps : noise, noise, noise, noise];
  const time = 1.375;
  const block = job => {
    const data = new Float32Array(19 * 4);
    data.set(job.row, 0);
    data.set([time, 0, 1 / size, 1 / size, size, size, 0, 0, 0.8, 0.8, 0.8, 0.8], 64);
    return data;
  };

  // WebGL2
  const canvas = new OffscreenCanvas(size, size);
  const gl = canvas.getContext('webgl2');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('no float targets');
  const target = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, size, size);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
  gl.viewport(0, 0, size, size);
  const buffer = gl.createBuffer();
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, buffer);
  const program = (vertexText, fragmentText) => {
    const made = gl.createProgram();
    for (const [type, text] of [
      [gl.VERTEX_SHADER, vertexText],
      [gl.FRAGMENT_SHADER, fragmentText]
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return gl.getShaderInfoLog(shader);
      gl.attachShader(made, shader);
    }
    gl.linkProgram(made);
    return gl.getProgramParameter(made, gl.LINK_STATUS) ? made : gl.getProgramInfoLog(made);
  };
  const upload = (unit, data, flip, repeat) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    let rows = data;
    if (flip) {
      rows = new Uint8Array(count);
      for (let y = 0; y < size; y++) rows.set(data.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, rows);
    for (const [key, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE]
    ])
      gl.texParameteri(gl.TEXTURE_2D, key, value);
    return texture;
  };
  const read = () => {
    const raw = new Float32Array(count);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, raw);
    const out = new Float32Array(count);
    for (let y = 0; y < size; y++) out.set(raw.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    return out;
  };
  const drawGl = (job, made, legacy) => {
    gl.useProgram(made);
    const flip = legacy && job.native.drawing === 'offscreen';
    const textures = picturesOf(job).map((data, i) => upload(i, data, flip, i > 0));
    gl.bufferData(gl.UNIFORM_BUFFER, block(job), gl.DYNAMIC_DRAW);
    const index = gl.getUniformBlockIndex(made, 'S2DBlock');
    if (index !== gl.INVALID_INDEX) gl.uniformBlockBinding(made, index, 0);
    for (let i = 0; i < 5; i++) gl.uniform1i(gl.getUniformLocation(made, `S2D_${i}`), i);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (job.native)
      for (const [name, value] of Object.entries(job.native.values)) {
        const place = gl.getUniformLocation(made, name);
        if (place) gl[`uniform${value.length}fv`](place, value);
      }
    if (!legacy) gl.drawArrays(gl.TRIANGLES, 0, 3);
    else {
      // The quad as Egret 5 gives it to a filter: pixel corners, coordinates and a premultiplied tint.
      const rows = [];
      for (const [x, y] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1]
      ])
        rows.push(x * size, y * size, x, flip ? 1 - y : y, 0.8, 0.8, 0.8, 0.8);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(rows), gl.STATIC_DRAW);
      for (const [name, length, offset] of [
        ['aVertexPosition', 2, 0],
        ['aTextureCoord', 2, 8],
        ['aColor', 4, 16]
      ]) {
        const at = gl.getAttribLocation(made, name);
        if (at < 0) continue;
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, length, gl.FLOAT, false, 32, offset);
      }
      gl.uniform2f(gl.getUniformLocation(made, 'projectionVector'), size / 2, -size / 2);
      gl.uniform2f(gl.getUniformLocation(made, 'uTextureSize'), size, size);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      for (let i = 0; i < 8; i++) gl.disableVertexAttribArray(i);
    }
    const out = read();
    for (const texture of textures) gl.deleteTexture(texture);
    return out;
  };

  // WebGPU
  const adapter = await navigator.gpu.requestAdapter();
  const device = await adapter.requestDevice();
  const layout = device.createBindGroupLayout({
    entries: Array.from({ length: 11 }, (_, binding) => ({
      binding,
      visibility: GPUShaderStage.FRAGMENT,
      ...(binding === 0 ? { buffer: {} } : binding % 2 ? { texture: {} } : { sampler: {} })
    }))
  });
  const samplers = ['clamp-to-edge', 'repeat'].map(mode =>
    device.createSampler({ addressModeU: mode, addressModeV: mode, minFilter: 'linear', magFilter: 'linear' })
  );
  const drawGpu = async job => {
    const module = device.createShaderModule({ code: job.wgsl });
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter(message => message.type === 'error');
    if (errors.length) return errors.map(one => `${one.lineNum}:${one.linePos} ${one.message}`).join('\n');
    const pipeline = await device
      .createRenderPipelineAsync({
        layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba32float' }] }
      })
      .catch(error => String(error));
    if (typeof pipeline === 'string') return pipeline;
    const uniform = device.createBuffer({ size: 19 * 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(uniform, 0, block(job));
    const entries = [{ binding: 0, resource: { buffer: uniform } }];
    picturesOf(job).forEach((data, i) => {
      const texture = device.createTexture({ size: [size, size], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      device.queue.writeTexture({ texture }, data, { bytesPerRow: size * 4 }, [size, size]);
      entries.push({ binding: 1 + i * 2, resource: texture.createView() }, { binding: 2 + i * 2, resource: samplers[i > 0 ? 1 : 0] });
    });
    const target = device.createTexture({ size: [size, size], format: 'rgba32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    const result = device.createBuffer({ size: count * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, device.createBindGroup({ layout, entries }));
    pass.draw(3);
    pass.end();
    encoder.copyTextureToBuffer({ texture: target }, { buffer: result, bytesPerRow: size * 16 }, [size, size]);
    device.queue.submit([encoder.finish()]);
    await result.mapAsync(GPUMapMode.READ);
    return new Float32Array(result.getMappedRange().slice(0));
  };

  const compare = (a, b) => {
    let value = 0,
      bytes = 0,
      over = 0,
      odd = 0;
    for (let i = 0; i < count; i++) {
      if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) {
        if (!Object.is(a[i], b[i])) odd++;
        continue;
      }
      value = Math.max(value, Math.abs(a[i] - b[i]) / Math.max(1, Math.abs(a[i])));
      const to = v => Math.round(Math.min(1, Math.max(0, v)) * 255);
      const step = Math.abs(to(a[i]) - to(b[i]));
      bytes = Math.max(bytes, step);
      if (step > 0) over++;
    }
    return { value, bytes, over, odd };
  };
  const results = [];
  for (const job of jobs) {
    const legacy = job.native && job.native.vertex !== undefined;
    const own = !job.native ? undefined : legacy ? program(job.native.vertex, job.native.fragment) : program(vertex, job.native.text);
    const printed = program(vertex, job.glsl);
    const gpu = await drawGpu(job);
    if (typeof own === 'string' || typeof printed === 'string' || typeof gpu === 'string') {
      results.push({ name: job.name, failure: { native: own, glsl: printed, wgsl: gpu } });
      continue;
    }
    const b = drawGl(job, printed, false),
      a = own ? drawGl(job, own, legacy) : b;
    let plain = 0;
    for (let i = 0; i < count; i++) if (Math.abs(b[i]) > 0.001) plain++;
    results.push({ name: job.name, drawn: plain, native: compare(a, b), wgsl: compare(b, gpu), pixels: Array.from(gpu) });
  }
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const inputs = { body, multiplied, noise, bumps };
  for (const name of Object.keys(inputs)) inputs[name] = Array.from(inputs[name]);
  return { inputs, blocks: jobs.map(job => [job.name, job.alpha, Array.from(block(job))]), renderer: gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER), glError: gl.getError(), results };
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 's2d-'));
const server = http.createServer((_, response) => response.end('<!doctype html><title>2D shader language</title>'));
await new Promise(ready => server.listen(0, '127.0.0.1', ready));
const { chromium } = createRequire(import.meta.url)(path.resolve(option('playwright')));
const context = await chromium.launchPersistentContext(profile, {
  channel: 'msedge',
  headless: true,
  args: ['--use-mock-keychain', '--enable-unsafe-webgpu']
});
try {
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const report = await page.evaluate(draw, { jobs, vertex: glslVertexTemplate, size: 64 });
  report.browser = context.browser()?.version() ?? '';
  const pixels = {};
  for (const one of report.results) {
    pixels[one.name] = one.pixels;
    delete one.pixels;
  }
  fs.writeFileSync(
    path.join(output, 'pixels.json'),
    JSON.stringify({ pixels, inputs: report.inputs, blocks: report.blocks })
  );
  // One pixel in nine, against the JavaScript of the same program. A GPU may round a value over an edge at a few of them.
  for (const { name, run } of random) {
    if (!pixels[name]) continue;
    let missed = 0,
      looked = 0;
    for (let y = 1; y < 64; y += 3)
      for (let x = 1; x < 64; x += 3, looked++) {
        const at = (y * 64 + x) * 4;
        const color = report.inputs.body.slice(at, at + 4).map(value => Math.fround(value / 255));
        const value = run([(x + 0.5) / 64, (y + 0.5) / 64], color);
        // 0 and 4 are neighbours in the last remainder a program takes.
        const far = value.some((v, i) => {
          const step = Math.abs(v - pixels[name][at + i]);
          return !(Math.min(step, Math.abs(4 - step)) < 0.01);
        });
        if (far) missed++;
      }
    report.results.find(one => one.name === name).script = { missed, looked };
  }
  delete report.inputs;
  delete report.blocks;
  fs.writeFileSync(path.join(output, 'report.json'), `${JSON.stringify(report, null, 1)}\n`);
  console.log(report.renderer, `GL error ${report.glError}`);
  for (const one of report.results)
    if (one.failure) console.log(`FAIL ${one.name}`, JSON.stringify(one.failure).slice(0, 700));
    else if (one.script && one.script.missed > one.script.looked * 0.03)
      console.log(`FAIL ${one.name} differs from its JavaScript at ${one.script.missed} of ${one.script.looked} pixels`);
    else if (!one.script || one.native.bytes + one.wgsl.bytes > 0)
      console.log(
        `${one.name.padEnd(24)} drawn ${String(one.drawn).padStart(5)}  native/GLSL ${one.native.value.toExponential(1)} ${one.native.bytes} (${one.native.over}) odd ${one.native.odd}  GLSL/WGSL ${one.wgsl.value.toExponential(1)} ${one.wgsl.bytes} (${one.wgsl.over}) odd ${one.wgsl.odd}`
      );
  const checked = report.results.filter(one => one.script);
  const wrong = checked.filter(one => one.script.missed > one.script.looked * 0.03);
  console.log(`${checked.length} random programs, ${wrong.length} differ from their JavaScript`);
  if (wrong.length > 0 || report.results.some(one => one.failure)) process.exitCode = 1;
} finally {
  await context.close();
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
