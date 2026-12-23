// SPDX-License-Identifier: Apache-2.0
// PNGs of every kind as pictures of a game, in a real browser, on WebGL2 and on WebGPU: palettes, greys, 1 to 16 bits a
// channel, one transparent colour, interlaced rows, colour profiles, other chunks and animation. Each is set beside the
// same file loaded and drawn the way an Egret 5 game does it, an <img> given to WebGL with its alpha multiplied in: the
// bytes of the two textures, and the two pictures on the screen. A damaged file has to be refused with its code.
// Usage: node examples/play/verify-png-kinds.mjs <absolute Playwright index.mjs> <new absolute output directory>
//   <absolute Chromium or Edge executable>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { createExampleServer } from '../../tools/serve-example.mjs';

const [playwrightFile, output, executablePath] = process.argv.slice(2);
assert.ok(
  [playwrightFile, output, executablePath].every(value => value && path.isAbsolute(value)),
  'Usage: node examples/play/verify-png-kinds.mjs <absolute Playwright index.mjs> <new absolute output directory> <absolute browser executable>'
);
const { chromium } = await import(pathToFileURL(playwrightFile).href);

// The PNGs are made here, 32 x 32: a colour for each column, and alpha falling from the top to the bottom.
const SIZE = 32;
const signature = Buffer.from('89504e470d0a1a0a', 'hex');
const numbers = (...values) => {
  const data = Buffer.alloc(4 * values.length);
  values.forEach((value, index) => data.writeUInt32BE(value, 4 * index));
  return data;
};
const chunk = (type, data = Buffer.alloc(0)) => {
  const bytes = Buffer.concat([numbers(data.length), Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
};
const header = (color, depth, interlace = 0) =>
  chunk('IHDR', Buffer.concat([numbers(SIZE, SIZE), Buffer.of(depth, color, 0, 0, interlace)]));
const colour = column => {
  const part = shift => Math.min(1, Math.max(0, Math.abs(((shift + (column * 6) / SIZE) % 6) - 3) - 1));
  return [part(0), part(4), part(2)].map(value => Math.round(255 * value));
};
const alpha = row => (row < 8 ? 255 : 255 - (row - 7) * 10);
// The rows of the picture, or of the seven pictures an interlaced one is stored as.
function rows(depth, interlace, samples) {
  const passes = interlace
    ? [
        [0, 0, 8, 8],
        [4, 0, 8, 8],
        [0, 4, 4, 8],
        [2, 0, 4, 4],
        [0, 2, 2, 4],
        [1, 0, 2, 2],
        [0, 1, 1, 2]
      ]
    : [[0, 0, 1, 1]];
  const lines = [];
  for (const [left, top, across, down] of passes)
    for (let y = top; y < SIZE; y += down) {
      let bits = '';
      for (let x = left; x < SIZE; x += across)
        for (const sample of samples(x, y)) bits += sample.toString(2).padStart(depth, '0');
      lines.push(0, ...bits.match(/.{1,8}/gu).map(byte => parseInt(byte.padEnd(8, '0'), 2)));
    }
  return chunk('IDAT', deflateSync(Buffer.from(lines)));
}
const png = (color, depth, samples, { before = [], after = [], interlace = 0 } = {}) =>
  Buffer.concat([
    signature,
    header(color, depth, interlace),
    ...before,
    rows(depth, interlace, samples),
    ...after,
    chunk('IEND')
  ]);
const plain = (options, wide = 1) =>
  png(6, 8 * wide, (x, y) => [...colour(x), alpha(y)].map(value => (wide === 2 ? value * 257 : value)), options);
const grey = (depth, options) => png(0, depth, x => [Math.round((x / (SIZE - 1)) * (2 ** depth - 1))], options);
// A palette of eight colours at each of its alphas, or of as many colours as it has room for.
const paletted = (depth, options = {}) => {
  const entries = 1 << depth,
    colours = Math.min(8, entries),
    alphas = entries / colours,
    list = Array.from({ length: entries }, (_, index) => index);
  const palette = Buffer.from(list.flatMap(index => colour(((index % colours) * SIZE) / colours)));
  const clear = Buffer.from(list.map(index => 255 - Math.round((Math.floor(index / colours) * 240) / alphas)));
  return png(3, depth, (x, y) => [Math.floor((y * alphas) / SIZE) * colours + Math.floor((x * colours) / SIZE)], {
    ...options,
    before: [...(options.before ?? []), chunk('PLTE', palette), chunk('tRNS', clear)]
  });
};
// A profile whose red is the green of sRGB, whose green is its blue and whose blue is its red.
const turned = (() => {
  const fixed = (...values) => numbers(...values.map(value => Math.round(value * 65536)));
  const tags = [
    ['rXYZ', Buffer.concat([Buffer.from('XYZ \0\0\0\0', 'latin1'), fixed(0.3851, 0.7169, 0.0971)])],
    ['gXYZ', Buffer.concat([Buffer.from('XYZ \0\0\0\0', 'latin1'), fixed(0.1431, 0.0606, 0.7139)])],
    ['bXYZ', Buffer.concat([Buffer.from('XYZ \0\0\0\0', 'latin1'), fixed(0.436, 0.2225, 0.0139)])],
    ...['rTRC', 'gTRC', 'bTRC'].map(name => [name, Buffer.from('curv\0\0\0\0\0\0\0\x01\x02\x33\0\0', 'latin1')])
  ];
  const head = Buffer.alloc(128);
  head.writeUInt32BE(0x02100000, 8);
  head.write('mntrRGB XYZ ', 12, 'latin1');
  head.write('acsp', 36, 'latin1');
  fixed(0.9642, 1, 0.8249).copy(head, 68);
  let at = 132 + 12 * tags.length;
  const table = [];
  for (const [name, data] of tags) {
    table.push(Buffer.from(name, 'latin1'), numbers(at, data.length));
    at += data.length;
  }
  head.writeUInt32BE(at, 0);
  const profile = Buffer.concat([head, numbers(tags.length), ...table, ...tags.map(([, data]) => data)]);
  return chunk('iCCP', Buffer.concat([Buffer.from('turned\0\0', 'latin1'), deflateSync(profile)]));
})();
// Two frames: red, which is also the picture of a reader that knows no animation, then green.
const animated = (() => {
  const frame = (...pixel) =>
    deflateSync(Buffer.concat(Array(SIZE).fill(Buffer.from([0, ...Array(SIZE).fill(pixel).flat()]))));
  const control = order =>
    chunk('fcTL', Buffer.concat([numbers(order, SIZE, SIZE, 0, 0), Buffer.of(0, 10, 0, 100, 0, 0)]));
  return Buffer.concat([
    signature,
    header(6, 8),
    chunk('acTL', numbers(2, 0)),
    control(0),
    chunk('IDAT', frame(255, 0, 0, 255)),
    control(1),
    chunk('fdAT', Buffer.concat([numbers(2), frame(0, 255, 0, 255)])),
    chunk('IEND')
  ]);
})();
const words = [
  chunk('tEXt', Buffer.from('Software\0Egret', 'latin1')),
  chunk('iTXt', Buffer.from('XML:com.adobe.xmp\0\0\0\0\0<x/>', 'latin1')),
  chunk('pHYs', Buffer.concat([numbers(2835, 2835), Buffer.of(1)])),
  chunk('bKGD', Buffer.alloc(6)),
  chunk('tIME', Buffer.of(7, 234, 12, 23, 1, 2, 3))
];
const credentials = chunk('caBX', Buffer.from('sample'));
const kinds = {
  plain: plain(),
  ...Object.fromEntries([8, 4, 2, 1].map(depth => ['palette-' + depth, paletted(depth)])),
  'palette-interlaced': paletted(8, { interlace: 1 }),
  ...Object.fromEntries([1, 2, 4, 8, 16].map(depth => ['grey-' + depth, grey(depth)])),
  'grey-one-clear': grey(8, { before: [chunk('tRNS', Buffer.of(0, 74))] }),
  'grey-alpha': png(4, 8, (x, y) => [x * 8, alpha(y)]),
  'rgb-one-clear': png(2, 8, colour, { before: [chunk('tRNS', Buffer.of(0, 255, 0, 0, 0, 0))] }),
  'sixteen-bits': plain({}, 2),
  interlaced: plain({ interlace: 1 }),
  words: plain({ before: words }),
  credentials: plain({ before: [credentials], after: [credentials] }),
  profile: plain({ before: [turned] }),
  'palette-profile': paletted(8, { before: [turned] }),
  gamma: plain({
    before: [
      chunk('gAMA', numbers(100000)),
      chunk('cHRM', numbers(31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000))
    ]
  }),
  animated
};
const palette = kinds['palette-8'];
const flipped = Buffer.from(palette);
flipped[flipped.length - 20] ^= 1;
const large = Buffer.concat([
  signature,
  chunk('IHDR', Buffer.concat([numbers(4097, 1), Buffer.of(8, 3, 0, 0, 0)])),
  palette.subarray(33)
]);
const damaged = {
  checksum: [flipped, 'WEB_PNG_STRUCTURE_INVALID'],
  'cut-off': [palette.subarray(0, palette.length >> 1), 'WEB_PNG_STRUCTURE_INVALID'],
  'no-end': [palette.subarray(0, -12), 'WEB_PNG_STRUCTURE_INVALID'],
  'too-wide': [large, 'WEB_PNG_INPUT_LIMIT'],
  // Its checksums are right, and its picture data is not what the header says.
  'no-data': [
    Buffer.concat([signature, header(0, 8), chunk('IDAT', Buffer.alloc(40, 255)), chunk('IEND')]),
    'WEB_PNG_DECODE_FAILED'
  ]
};
const files = { ...kinds, ...Object.fromEntries(Object.entries(damaged).map(([name, [bytes]]) => [name, bytes])) };

const imports = JSON.parse(
  fs
    .readFileSync(new URL('index.html', import.meta.url), 'utf8')
    .match(/<script type="importmap">([\s\S]*?)<\/script>/u)[1]
).imports;
const WIDTH = 400,
  HEIGHT = 160;
const html =
  '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">' +
  '<script type="importmap">' +
  JSON.stringify({ imports }) +
  '</script>' +
  `<body style="margin:0"><canvas id="game" style="display:block;width:${WIDTH}px;height:${HEIGHT}px"></canvas>` +
  `<canvas id="old" width="${WIDTH}" height="${HEIGHT}" style="display:block"></canvas></body>`;
fs.mkdirSync(output);
const report = { backends: [] };
const server = createExampleServer();
let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ executablePath, args: ['--no-proxy-server'] });
  report.browser = browser.version();
  for (const backend of ['webgl2', 'webgpu']) {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: 2 * HEIGHT }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    const result = { backend, errors, passed: false };
    report.backends.push(result);
    await page.route(origin + '/kinds', route =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
    );
    await page.route(origin + '/kinds/*', route =>
      route.fulfill({ contentType: 'image/png', body: files[new URL(route.request().url()).pathname.slice(7)] })
    );
    await page.goto(origin + '/kinds');
    const read = await page.evaluate(
      async ({ backend, names, bad, width, height, size }) => {
        const { play } = await import('@egret/engine/play');
        const { copyImageData2DPixels } = await import('@egret/engine');
        const game = await play({
          canvas: document.getElementById('game'),
          width,
          height,
          background: 0x5080a0,
          backend,
          pixelRatio: 1,
          audio: false
        });
        const gl = document.getElementById('old').getContext('webgl', { preserveDrawingBuffer: true });
        const shader = (type, source) => {
          const made = gl.createShader(type);
          gl.shaderSource(made, source);
          gl.compileShader(made);
          return made;
        };
        const program = gl.createProgram();
        gl.attachShader(
          program,
          shader(
            gl.VERTEX_SHADER,
            'attribute vec2 at;varying vec2 uv;void main(){uv=vec2(at.x+1.,1.-at.y)/2.;gl_Position=vec4(at,0.,1.);}'
          )
        );
        gl.attachShader(
          program,
          shader(
            gl.FRAGMENT_SHADER,
            'precision mediump float;uniform sampler2D page;varying vec2 uv;void main(){gl_FragColor=texture2D(page,uv);}'
          )
        );
        gl.linkProgram(program);
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(gl.getAttribLocation(program, 'at'));
        gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0);
        gl.clearColor(0x50 / 255, 0x80 / 255, 0xa0 / 255, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        // Draws the file as Egret 5 does, and gives the bytes of its texture.
        const old = async (url, x, y) => {
          const image = new Image();
          image.src = url;
          await image.decode();
          const texture = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.viewport(x, height - y - size, size, size);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
          const bytes = new Uint8Array(size * size * 4);
          gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          return bytes;
        };
        const pictures = {},
          refused = {};
        for (const [index, name] of names.entries()) {
          const x = (index % 10) * 40 + 4,
            y = Math.floor(index / 10) * 40 + 4,
            before = await old('/kinds/' + name, x, y),
            lease = await game.browser.loadTexture('/kinds/' + name),
            now = copyImageData2DPixels(lease.value.imageData);
          let gap = 0;
          for (let at = 0; at < before.length; at += 4)
            for (let channel = 0; channel < 4; channel++) {
              const value = now[at + channel],
                multiplied = channel === 3 ? value : Math.round((value * now[at + 3]) / 255);
              gap = Math.max(gap, Math.abs(multiplied - before[at + channel]));
            }
          pictures[name] = { x, y, gap, first: [...now.slice(0, 4)] };
          await game.image('/kinds/' + name, { x: x + size / 2, y: y + size / 2 });
        }
        for (const name of bad)
          refused[name] = await game.image('/kinds/' + name, {}).then(
            () => 'shown',
            error => error.cause?.code ?? error.code
          );
        for (let turn = 0; turn < 3; turn++) {
          await new Promise(requestAnimationFrame);
          await game.browser.host.whenIdle();
        }
        return { backend: game.browser.backend, pictures, refused };
      },
      { backend, names: Object.keys(kinds), bad: Object.keys(damaged), width: WIDTH, height: HEIGHT, size: SIZE }
    );
    const shot = await page.screenshot({ path: path.join(output, backend + '.png') }),
      screen = PNG.sync.read(shot).data;
    assert.equal(read.backend, backend);
    for (const picture of Object.values(read.pictures)) {
      picture.screenGap = 0;
      for (let y = picture.y; y < picture.y + SIZE; y++)
        for (let at = (y * WIDTH + picture.x) * 4; at < (y * WIDTH + picture.x + SIZE) * 4; at++)
          picture.screenGap = Math.max(picture.screenGap, Math.abs(screen[at] - screen[at + HEIGHT * WIDTH * 4]));
    }
    Object.assign(result, read);
    for (const [name, picture] of Object.entries(read.pictures)) {
      assert.ok(picture.gap <= 2, name + ': the texture is ' + picture.gap + ' from the one Egret 5 makes');
      assert.ok(picture.screenGap <= 3, name + ': the screen is ' + picture.screenGap + ' from Egret 5');
    }
    assert.deepEqual(read.pictures.plain.first, [255, 0, 0, 255]);
    assert.deepEqual(read.pictures.animated.first, [255, 0, 0, 255], 'the first frame of an animation');
    for (const name of ['profile', 'palette-profile']) {
      const [red, green] = read.pictures[name].first;
      assert.ok(green > 200 && red < 60, name + ': its red is green on the screen');
    }
    assert.deepEqual(read.refused, Object.fromEntries(Object.entries(damaged).map(([name, [, code]]) => [name, code])));
    assert.deepEqual(errors, []);
    result.passed = true;
    await page.close();
  }
} finally {
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
for (const { backend, pictures } of report.backends)
  console.log(
    backend + ':',
    Object.keys(pictures).length + ' kinds, textures within',
    Math.max(...Object.values(pictures).map(picture => picture.gap)),
    'and the screen within',
    Math.max(...Object.values(pictures).map(picture => picture.screenGap)),
    'of 255'
  );
