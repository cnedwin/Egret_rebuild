// SPDX-License-Identifier: Apache-2.0
// tools/migrate-ktx2.mjs: which pictures of a game move to KTX2, which addresses change, where the ktx2 option goes
// and what is left to be done by hand. The encoder and the engine copy refresh are replaced by test functions in the
// first cases; tests/content covers the encoder itself. The last case runs the content build's encoder and reads what
// it wrote through the public KTX2 entry with the reviewed Basis Universal transcoder, which the test loads itself.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { copyImageData2DPixels, isCompressedImageData2D, isImageData2D } from '@egret/engine';
import { createBasisTranscoder2D, decodeKtx2Image2D, inspectKtx2Image2D } from '@egret/engine/web/ktx2';
import { describeMigration, migrateKtx2 } from '../../tools/migrate-ktx2.mjs';

const temporary = () => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'egret-ktx2-migrate-'));

function png(width, height) {
  const picture = new PNG({ width, height });
  for (let i = 0; i < picture.data.length; i += 4) picture.data.set([200, 100, 50, i % 8 === 0 ? 128 : 255], i);
  return PNG.sync.write(picture);
}

function write(game, file, content) {
  const full = path.join(game, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

/** A game with an engine copy record, pictures and code that names them in the ways the tool tells apart. */
function makeGame() {
  const game = temporary();
  write(
    game,
    'vendor/egret-copy.json',
    JSON.stringify({
      source: { commit: 'unknown' },
      arguments: { entries: ['@egret/engine', '@egret/engine/play'], agentKit: false }
    })
  );
  for (const name of ['hero', 'tiles', 'title', 'sheet', 'page', 'logo', 'world', 'dusk', 'odd'])
    write(game, `assets/${name}.png`, png(name === 'odd' ? 10 : 16, name === 'odd' ? 6 : 8));
  write(game, 'assets/spine/puppet.png', png(8, 8));
  write(game, 'assets/spine/puppet.atlas', 'puppet.png\nsize: 8,8\n');
  write(
    game,
    'src/main.mjs',
    [
      "import { play } from '@egret/engine/play';",
      "import { loadTexture3D } from '@egret/engine/webgl2/world3d';",
      "const texture = file => game.browser.loadTexture(new URL('../assets/' + file, import.meta.url).href);",
      "const markUrl = new URL('../assets/title.png', import.meta.url).href;",
      'const sound = { play() {} };',
      'await play({',
      '  width: 320,',
      '  setup(game) {',
      "    game.image(new URL('../assets/hero.png', import.meta.url).href);",
      "    texture('tiles.png');",
      '    game.image(markUrl);',
      "    const names = ['sheet.png'];",
      '    for (const name of [1, 2]) game.image(`../assets/dusk-${name}.png`);',
      "    loadTexture3D(new URL('../assets/world.png', import.meta.url).href);",
      "    game.image(new URL('../assets/odd.png', import.meta.url).href);",
      '  }',
      '});',
      ''
    ].join('\n')
  );
  write(game, 'index.html', '<link rel="icon" href="assets/logo.png"><img src="assets/page.png">\n');
  write(
    game,
    'src/extra.mjs',
    "import { play } from '@egret/engine/play';\nconst options = {};\nawait play(options);\ngame.image('assets/page.png');\n"
  );
  return game;
}

const encoder =
  calls =>
  async ({ width, height, pixels }) => {
    calls.push({ width, height, pixels: pixels.length });
    return {
      bytes: new Uint8Array([1, 2, 3, width, height]),
      hasAlpha: true,
      psnr: 41,
      alphaPsnr: 47,
      worstBlockPsnr: 33
    };
  };

test('MK01 a dry run decides every picture, names what is left by hand and writes nothing', async () => {
  const game = makeGame();
  try {
    const before = fs.readFileSync(path.join(game, 'src/main.mjs'), 'utf8');
    const calls = [];
    const report = await migrateKtx2(game, { encode: encoder(calls), vendor: () => assert.fail('no refresh') });
    const status = Object.fromEntries(report.pictures.map(picture => [picture.path, picture.status]));
    assert.deepEqual(status, {
      'assets/dusk.png': 'keep',
      'assets/hero.png': 'move',
      'assets/logo.png': 'keep',
      'assets/odd.png': 'move',
      'assets/page.png': 'move',
      'assets/sheet.png': 'manual',
      'assets/spine/puppet.png': 'keep',
      'assets/tiles.png': 'move',
      'assets/title.png': 'move',
      'assets/world.png': 'keep'
    });
    const reasons = Object.fromEntries(
      report.pictures
        .filter(picture => picture.reasons.length)
        .map(picture => [picture.path, picture.reasons[0].reason])
    );
    assert.equal(reasons['assets/spine/puppet.png'], 'atlas');
    assert.equal(reasons['assets/world.png'], 'world3d');
    assert.equal(reasons['assets/logo.png'], 'page', 'a page alone does not move a picture');
    assert.equal(reasons['assets/dusk.png'], 'unused', 'dusk-${name}.png names no dusk.png');
    // A picture whose sides are not multiples of 4 moves: the encoder pads its blocks and the loader shows its size.
    assert.ok(calls.some(call => call.width === 10 && call.height === 6));
    assert.deepEqual(
      report.startup.map(call => [call.file, call.line, call.kind, call.status]),
      [
        ['src/extra.mjs', 3, 'play', 'manual'],
        ['src/main.mjs', 6, 'play', 'add']
      ]
    );
    assert.equal(report.engine.adds[0], '@egret/engine/web/ktx2');
    assert.equal(fs.readFileSync(path.join(game, 'src/main.mjs'), 'utf8'), before);
    assert.equal(fs.existsSync(path.join(game, 'assets/hero.ktx2')), false);
    const text = describeMigration(report).join('\n');
    assert.match(text, /src\/main\.mjs:12 address not given straight to loadTexture or image/);
    assert.match(text, /src\/extra\.mjs:3 play\(\) - add the ktx2 option by hand/);
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

test('MK02 --write writes each KTX2 beside its PNG, changes the loading addresses and gives play the ktx2 option', async () => {
  const game = makeGame();
  try {
    const refreshed = [];
    const report = await migrateKtx2(game, {
      write: true,
      encode: encoder([]),
      vendor: (folder, entries, agentKit) => refreshed.push({ folder, entries, agentKit })
    });
    for (const name of ['hero', 'tiles', 'title', 'odd', 'page']) {
      assert.ok(fs.existsSync(path.join(game, `assets/${name}.ktx2`)), name);
      assert.ok(fs.existsSync(path.join(game, `assets/${name}.png`)), `${name} keeps its PNG`);
    }
    assert.equal(fs.existsSync(path.join(game, 'assets/sheet.ktx2')), false, 'a picture left by hand is not written');
    const main = fs.readFileSync(path.join(game, 'src/main.mjs'), 'utf8');
    assert.match(main, /game\.image\(new URL\('\.\.\/assets\/hero\.ktx2', import\.meta\.url\)\.href\)/);
    assert.match(main, /texture\('tiles\.ktx2'\)/);
    assert.match(main, /new URL\('\.\.\/assets\/title\.ktx2', import\.meta\.url\)/);
    assert.match(main, /const names = \['sheet\.png'\]/);
    assert.match(main, /loadTexture3D\(new URL\('\.\.\/assets\/world\.png'/);
    assert.match(
      main,
      /await play\(\{\n {2}ktx2: \{ transcoderUrl: new URL\('\.\.\/vendor\/basis\/basis_transcoder\.js', import\.meta\.url\)\.href, wasmUrl: new URL\('\.\.\/vendor\/basis\/basis_transcoder\.wasm', import\.meta\.url\)\.href \},\n {2}width: 320,/
    );
    assert.match(main, /const sound = \{ play\(\) \{\} \};/);
    const extra = fs.readFileSync(path.join(game, 'src/extra.mjs'), 'utf8');
    assert.match(extra, /game\.image\('assets\/page\.ktx2'\)/);
    assert.match(extra, /await play\(options\)/);
    assert.match(fs.readFileSync(path.join(game, 'index.html'), 'utf8'), /assets\/page\.png/);
    assert.deepEqual(refreshed, [
      { folder: game, entries: ['@egret/engine', '@egret/engine/play', '@egret/engine/web/ktx2'], agentKit: false }
    ]);
    assert.equal(report.engine.refreshed, true);
    assert.deepEqual(
      report.startup.map(call => call.status),
      ['manual', 'added']
    );
    // A second run finds the option and the moved addresses in place.
    const again = await migrateKtx2(game, { encode: encoder([]), vendor: () => {} });
    assert.deepEqual(
      again.startup.map(call => call.status),
      ['manual', 'present']
    );
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

test('MK03 the tool deletes no PNG: it marks a moved PNG that no page names, and a quality limit keeps a picture as PNG', async () => {
  const game = makeGame();
  try {
    const encode = async input => ({ ...(await encoder([])(input)), psnr: input.width === 10 ? 20 : 41 });
    const report = await migrateKtx2(game, { write: true, encode, vendor: () => {} });
    const named = file => report.pictures.find(picture => picture.path === file);
    assert.equal(fs.existsSync(path.join(game, 'assets/hero.png')), true, 'the tool deletes nothing of the game');
    assert.equal(named('assets/hero.png').pngLeftover, true);
    assert.match(describeMigration(report).join('\n'), /assets\/hero\.png .*\[check dynamic PNG references\]/);
    assert.equal(fs.existsSync(path.join(game, 'assets/page.png')), true);
    assert.equal(named('assets/page.png').pngLeftover, false, 'the page still shows it');
    const odd = report.pictures.find(picture => picture.path === 'assets/odd.png');
    assert.equal(odd.status, 'keep');
    assert.equal(odd.reasons[0].reason, 'quality');
    assert.equal(fs.existsSync(path.join(game, 'assets/odd.png')), true);
    assert.match(fs.readFileSync(path.join(game, 'src/main.mjs'), 'utf8'), /assets\/odd\.png/);
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

test('MK03a an existing, different KTX2 stops the whole write before any picture or address changes', async () => {
  const game = makeGame();
  try {
    const source = path.join(game, 'src/main.mjs');
    const before = fs.readFileSync(source);
    const target = path.join(game, 'assets/title.ktx2');
    const options = { write: true, encode: encoder([]), vendor: () => assert.fail('no refresh') };
    fs.writeFileSync(target, 'original');
    await assert.rejects(migrateKtx2(game, options), /title\.ktx2/);
    assert.equal(fs.readFileSync(target, 'utf8'), 'original');
    assert.deepEqual(fs.readFileSync(source), before);
    assert.equal(fs.existsSync(path.join(game, 'assets/hero.ktx2')), false);
    // A previous run may already have written identical bytes before the source was updated.
    fs.writeFileSync(target, new Uint8Array([1, 2, 3, 16, 8]));
    await migrateKtx2(game, { ...options, vendor: () => {} });
    assert.match(fs.readFileSync(source, 'utf8'), /assets\/title\.ktx2/);
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

test('MK03b a refused vendor refresh leaves PNG loading intact and the same migration can be retried', async () => {
  const game = makeGame();
  try {
    const source = path.join(game, 'src/main.mjs');
    const before = fs.readFileSync(source);
    const options = { write: true, encode: encoder([]) };
    const vendor = async () => {
      throw new Error('vendor ownership refusal');
    };
    await assert.rejects(migrateKtx2(game, { ...options, vendor }), /vendor ownership refusal/);
    assert.deepEqual(fs.readFileSync(source), before);
    assert.equal(fs.existsSync(path.join(game, 'assets/hero.ktx2')), false);
    const report = await migrateKtx2(game, { ...options, vendor: () => {} });
    assert.equal(report.engine.refreshed, true);
    assert.equal(report.totals.memoryAfter, 4 * 16 * 8 + 12 * 8);
    assert.match(fs.readFileSync(source, 'utf8'), /assets\/hero\.ktx2/);
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

test('MK04 a folder without an engine copy is read and told how to add the entry; --convert-manual writes its files', async () => {
  const game = temporary();
  try {
    write(game, 'art/a.png', png(8, 8));
    write(game, 'src/app.mjs', "const all = ['a.png'];\n");
    const report = await migrateKtx2(game, { write: true, convertManual: true, encode: encoder([]) });
    assert.equal(report.engine, undefined);
    assert.equal(report.notes[0].kind, 'no-engine-copy');
    assert.equal(report.pictures[0].status, 'manual');
    assert.ok(fs.existsSync(path.join(game, 'art/a.ktx2')));
    assert.equal(fs.readFileSync(path.join(game, 'src/app.mjs'), 'utf8'), "const all = ['a.png'];\n");
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

/** The reviewed Basis Universal transcoder, loaded and initialized as a page loads it, outside the code under test. */
async function officialTranscoder() {
  const file = fileURLToPath(new URL('../../third-party/basis-universal-2.50/basis_transcoder.js', import.meta.url)),
    body = vm.compileFunction(
      fs.readFileSync(file, 'utf8'),
      ['exports', 'require', 'module', '__filename', '__dirname'],
      {
        filename: file
      }
    ),
    module = { exports: {} };
  body(module.exports, createRequire(file), module, file, path.dirname(file));
  const basis = await module.exports({
    wasmBinary: fs.readFileSync(file.replace(/\.js$/, '.wasm')),
    print() {},
    printErr() {}
  });
  basis.initializeBasis();
  return basis;
}

test('MK05 the files --write makes with the content build encoder are 2D pages the engine decodes at their own size', async () => {
  const game = makeGame();
  const transcoder = createBasisTranscoder2D(await officialTranscoder());
  try {
    const report = await migrateKtx2(game, { write: true, vendor: () => {} });
    const moved = report.pictures.filter(picture => picture.status === 'move').map(picture => picture.path);
    assert.deepEqual(moved.sort(), [
      'assets/hero.png',
      'assets/odd.png',
      'assets/page.png',
      'assets/tiles.png',
      'assets/title.png'
    ]);
    for (const picture of moved) {
      const bytes = new Uint8Array(fs.readFileSync(path.join(game, picture.replace(/\.png$/, '.ktx2'))));
      const size = picture === 'assets/odd.png' ? [10, 6] : [16, 8];
      assert.deepEqual(inspectKtx2Image2D(bytes), { width: size[0], height: size[1], hasAlpha: true }, picture);
      // The blocks cover the picture rounded up to whole blocks, and the picture keeps its own size.
      const blocks = await decodeKtx2Image2D(bytes, { transcoder, formats: ['astc-4x4'] });
      assert.ok(isCompressedImageData2D(blocks.image), picture);
      assert.deepEqual(
        [blocks.width, blocks.height, blocks.image.width, blocks.image.height, blocks.image.format],
        [...size, Math.ceil(size[0] / 4) * 4, Math.ceil(size[1] / 4) * 4, 'astc-4x4'],
        picture
      );
      // Without a block format the picture comes back as straight RGBA close to the PNG it was made from.
      const rgba = await decodeKtx2Image2D(bytes, { transcoder, formats: [] });
      assert.ok(isImageData2D(rgba.image), picture);
      assert.deepEqual([rgba.image.width, rgba.image.height], size, picture);
      const source = PNG.sync.read(fs.readFileSync(path.join(game, picture))).data,
        decoded = copyImageData2DPixels(rgba.image);
      let worst = 0;
      for (let at = 0; at < source.length; at++) worst = Math.max(worst, Math.abs(source[at] - decoded[at]));
      assert.ok(worst <= 8, picture + ' differs by ' + worst);
    }
  } finally {
    transcoder.close();
    fs.rmSync(game, { recursive: true, force: true });
  }
});
