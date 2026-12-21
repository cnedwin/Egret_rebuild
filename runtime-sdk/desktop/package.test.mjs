// SPDX-License-Identifier: Apache-2.0
// What package.mjs puts in a player's folder and refuses, what notices.mjs
// lists, and the PNG, icon and Windows executable files packaging reads and
// writes, on synthetic hosts, scenes, pictures and packages.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {crc32, deflateSync} from 'node:zlib';
import {
  ICNS_ENTRIES, ICO_SIZES, icnsFile, icnsRuns, icoFile, readIcon, resizeIcon, SCENE_ICON, sceneIconBytes
} from './icons.mjs';
import {checkName, infoPlist, licenseText, moveFolder, noticesStatus, packageGame, platformOf} from './package.mjs';
import {linkedPackages, MIT_TEXT, offers, readV8Notices, renderNotices, V8_NOTICES, v8LibraryReport} from './notices.mjs';
import {
  iconGroupOf, icoPictures, peLayout, resourceSection, resourcesOf, setChecksum, setSubsystem, subsystemOf, withIcon
} from './pe.mjs';
import {decodePng, pngBytes, readPng} from './png.mjs';

const MAGIC = {
  windows: Buffer.from('MZ\x90\x00', 'latin1'),
  linux: Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
  macos: Buffer.from([0xcf, 0xfa, 0xed, 0xfe])
};

const align = (value, to) => Math.ceil(value / to) * to;

/**
 * A stand-in Windows executable: the headers of a program of the console
 * subsystem, one code section and, when given, a resource section holding
 * `resources`. `magic` 0x20b makes it 64-bit (PE32+), 0x10b 32-bit (PE32).
 */
function standInExe({resources = null, magic = 0x20b, signed = false} = {}) {
  const pe = 0x80, optionalSize = magic === 0x20b ? 240 : 224, headerSize = 0x400;
  const sections = [{name: '.text', data: Buffer.alloc(0x300, 0xcc), flags: 0x60000020}];
  if (resources) sections.push({name: '.rsrc', resources, flags: 0x40000040});
  let address = 0x1000, raw = headerSize;
  for (const section of sections) {
    section.address = address;
    if (section.resources) section.data = resourceSection(section.resources, address);
    section.raw = raw;
    section.rawSize = align(section.data.length, 0x200);
    address += align(section.data.length, 0x1000);
    raw += section.rawSize;
  }
  const bytes = Buffer.alloc(raw);
  bytes.write('MZ\x90\x00', 0, 'latin1');
  bytes.writeUInt32LE(pe, 0x3c);
  bytes.write('PE\0\0', pe, 'latin1');
  bytes.writeUInt16LE(magic === 0x20b ? 0x8664 : 0x14c, pe + 4);
  bytes.writeUInt16LE(sections.length, pe + 6);
  bytes.writeUInt16LE(optionalSize, pe + 20);
  const optional = pe + 24, directories = optional + (magic === 0x20b ? 112 : 96);
  bytes.writeUInt16LE(magic, optional);
  bytes.writeUInt32LE(0x1000, optional + 32);
  bytes.writeUInt32LE(0x200, optional + 36);
  bytes.writeUInt32LE(address, optional + 56);
  bytes.writeUInt32LE(headerSize, optional + 60);
  bytes.writeUInt16LE(3, optional + 68);
  bytes.writeUInt32LE(16, directories - 4);
  if (resources) {
    bytes.writeUInt32LE(sections[1].address, directories + 16);
    bytes.writeUInt32LE(sections[1].data.length, directories + 20);
  }
  if (signed) {
    bytes.writeUInt32LE(raw, directories + 32);
    bytes.writeUInt32LE(8, directories + 36);
  }
  sections.forEach((section, index) => {
    const at = optional + optionalSize + index * 40;
    bytes.write(section.name, at, 'latin1');
    bytes.writeUInt32LE(section.data.length, at + 8);
    bytes.writeUInt32LE(section.address, at + 12);
    bytes.writeUInt32LE(section.rawSize, at + 16);
    bytes.writeUInt32LE(section.raw, at + 20);
    bytes.writeUInt32LE(section.flags, at + 36);
    section.data.copy(bytes, section.raw);
  });
  return bytes;
}

/** A square RGBA picture: transparent corners round a coloured disc, with a red top half and a blue bottom half. */
function picture(edge) {
  const pixels = Buffer.alloc(edge * edge * 4);
  for (let y = 0; y < edge; y++)
    for (let x = 0; x < edge; x++) {
      const at = (y * edge + x) * 4, inside = (x - edge / 2 + 0.5) ** 2 + (y - edge / 2 + 0.5) ** 2 < (edge / 2) ** 2;
      pixels.set(y < edge / 2 ? [220, 40, 30] : [20, 60, 200], at);
      pixels[at + 3] = inside ? 255 : 0;
    }
  return {width: edge, height: edge, pixels};
}

function fixture(t, {platform = 'linux', id = 'com.example.kite', title = 'Kite 风筝', icon = null} = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'egret-package-test-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const scene = path.join(dir, 'scene');
  mkdirSync(path.join(scene, 'assets'), {recursive: true});
  writeFileSync(path.join(scene, 'scene.js'), 'globalThis.started = true;\n');
  writeFileSync(path.join(scene, 'assets', 'a.png'), Buffer.alloc(32, 1));
  if (icon) writeFileSync(path.join(scene, SCENE_ICON), icon);
  writeFileSync(path.join(scene, 'desktop-scene.json'),
    JSON.stringify({schemaVersion: 1, ...(id && {id}), ...(title && {title}), ...(icon && {icon: SCENE_ICON})}) + '\n');
  const host = path.join(dir, 'egret-desktop');
  writeFileSync(host, platform === 'windows' ? standInExe() : Buffer.concat([MAGIC[platform], Buffer.alloc(64)]));
  return {dir, scene, host};
}

test('an executable says which system it was built for by its first bytes', () => {
  assert.equal(platformOf(MAGIC.windows), 'windows');
  assert.equal(platformOf(MAGIC.linux), 'linux');
  assert.equal(platformOf(MAGIC.macos), 'macos');
  assert.equal(platformOf(Buffer.from([0xca, 0xfe, 0xba, 0xbe])), 'macos');
  assert.equal(platformOf(Buffer.from('#!/b')), null);
  assert.equal(platformOf(Buffer.from('MZ')), null);
});

test("a game's file name is one every system allows", () => {
  for (const name of ['Kitewake', '风筝 Kite', 'Kite-2_final']) assert.equal(checkName(name), name);
  for (const name of ['', 'a/b', 'a\\b', 'a:b', 'CON', 'nul.txt', ' Kite', 'Kite.', 'x'.repeat(65), 'a\nb'])
    assert.throws(() => checkName(name), /file name/, JSON.stringify(name));
});

test('a Linux or Windows package puts the host under the game name beside its scene and notices', t => {
  const {dir, scene, host} = fixture(t);
  const notices = path.join(dir, 'notices.txt');
  writeFileSync(notices, 'Third-party notices\n\nTarget: x\nStatus: complete\n');
  const out = path.join(dir, 'out', 'Kite');
  const record = packageGame({scene, host, out, name: 'Kite', notices, version: '1.2.3'});
  assert.equal(record.platform, 'linux');
  assert.equal(record.executable, 'Kite');
  assert.equal(record.id, 'com.example.kite');
  assert.equal(record.title, 'Kite 风筝');
  assert.deepEqual(record.notices, {file: 'licenses/egret-desktop-third-party.txt', complete: true, status: 'complete'});
  assert.equal(readFileSync(path.join(out, 'licenses', 'egret-desktop-third-party.txt'), 'utf8'),
    'Third-party notices\n\nTarget: x\nStatus: complete\n');
  assert.equal(record.scene.files, 3);
  // Windows keeps no execute bits; the host of a Linux package is executable elsewhere.
  if (process.platform !== 'win32') assert.equal(statSync(path.join(out, 'Kite')).mode & 0o111, 0o111);
  assert.equal(readFileSync(path.join(out, 'scene', 'scene.js'), 'utf8'), 'globalThis.started = true;\n');
  assert.deepEqual(JSON.parse(readFileSync(path.join(out, 'egret-package.json'), 'utf8')), record);
  // The destination is never reused, and nothing is left beside it.
  assert.throws(() => packageGame({scene, host, out, name: 'Kite'}), /already exists/);
  assert.deepEqual(readdirSync(path.dirname(out)), ['Kite']);

  const exe = fixture(t, {platform: 'windows'});
  const windows = packageGame({scene: exe.scene, host: exe.host, out: path.join(exe.dir, 'Kite'), name: 'Kite'});
  assert.equal(windows.executable, 'Kite.exe');
  assert.equal(windows.notices, null);
  assert.equal(windows.icon, null);
  // A player who starts the game sees no console beside it; the host itself is left as it was.
  const program = readFileSync(path.join(exe.dir, 'Kite', 'Kite.exe'));
  assert.equal(subsystemOf(program), 'windows');
  assert.equal(subsystemOf(readFileSync(exe.host)), 'console');
  assert.deepEqual(windows.executableFile, {bytes: program.length,
    sha256: createHash('sha256').update(program).digest('hex'), subsystem: 'windows'});
  // With nothing to say, a package has no licenses folder.
  assert.equal(existsSync(path.join(exe.dir, 'Kite', 'licenses')), false);
  // Asked to keep the console, a package without an icon ships the host as it is.
  const kept = packageGame({scene: exe.scene, host: exe.host, out: path.join(exe.dir, 'Console'), name: 'Kite',
    console: true});
  assert.equal(kept.executableFile.subsystem, 'console');
  assert.ok(readFileSync(path.join(exe.dir, 'Console', 'Kite.exe')).equals(readFileSync(exe.host)));
});

test('a macOS package is a bundle named by the scene identifier', t => {
  const {dir, scene, host} = fixture(t, {platform: 'macos', title: 'Kite & <Sky>'});
  const out = path.join(dir, 'Kite');
  const record = packageGame({scene, host, out, name: 'Kite', version: '2.0'});
  assert.equal(record.executable, 'Kite.app/Contents/MacOS/Kite');
  assert.ok(existsSync(path.join(out, 'Kite.app', 'Contents', 'Resources', 'scene', 'scene.js')));
  const plist = readFileSync(path.join(out, 'Kite.app', 'Contents', 'Info.plist'), 'utf8');
  assert.match(plist, /<key>CFBundleIdentifier<\/key>\n {2}<string>com\.example\.kite<\/string>/);
  assert.match(plist, /<string>Kite &amp; &lt;Sky&gt;<\/string>/);
  assert.match(plist, /<key>CFBundleShortVersionString<\/key>\n {2}<string>2\.0<\/string>/);
  const bare = fixture(t, {platform: 'macos', id: null});
  assert.throws(() => packageGame({scene: bare.scene, host: bare.host, out: path.join(bare.dir, 'Kite'), name: 'Kite'}),
    /--id/);
  assert.equal(infoPlist({name: 'K', title: 'K', bundleId: 'a.b', version: '1'}).split('<key>').length - 1, 12);
});

/**
 * A PNG of any kind, written here apart from png.mjs: `pixel(x, y)` gives a
 * pixel's samples, and the rows take the five filters in turn.
 */
function testPng({width, height, kind, depth, interlace = 0, palette = null, transparency = null, pixel}) {
  const samples = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[kind], step = Math.max(1, (samples * depth) >> 3);
  const passes = interlace
    ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]
    : [[0, 0, 1, 1]];
  const raw = [];
  let filter = 0;
  for (const [x0, y0, dx, dy] of passes) {
    const columns = Math.ceil((width - x0) / dx), rows = Math.ceil((height - y0) / dy);
    if (columns <= 0 || rows <= 0) continue;
    const rowBytes = Math.ceil((columns * samples * depth) / 8);
    let previous = Buffer.alloc(rowBytes);
    for (let row = 0; row < rows; row++) {
      const line = Buffer.alloc(rowBytes);
      let bit = 0;
      for (let column = 0; column < columns; column++)
        for (const value of pixel(x0 + column * dx, y0 + row * dy)) {
          if (depth === 16) line.writeUInt16BE(value, bit >> 3);
          else if (depth === 8) line[bit >> 3] = value;
          else line[bit >> 3] |= value << (8 - depth - (bit & 7));
          bit += depth;
        }
      const type = filter++ % 5, out = Buffer.alloc(rowBytes + 1);
      out[0] = type;
      for (let index = 0; index < rowBytes; index++) {
        const a = index >= step ? line[index - step] : 0, b = previous[index], c = index >= step ? previous[index - step] : 0;
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const predictor = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][type];
        out[index + 1] = (line[index] - predictor) & 255;
      }
      raw.push(out);
      previous = line;
    }
  }
  const chunk = (type, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length);
    head.write(type, 4, 'latin1');
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])) >>> 0);
    return Buffer.concat([head, body, tail]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([depth, kind, 0, 0, interlace], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    ...(palette ? [chunk('PLTE', Buffer.from(palette.flat()))] : []),
    ...(transparency ? [chunk('tRNS', transparency)] : []),
    chunk('IDAT', deflateSync(Buffer.concat(raw))), chunk('IEND', Buffer.alloc(0))]);
}

test('a PNG of any standard kind reads as 8-bit RGBA from the top left', () => {
  const check = (options, expected) => {
    const image = readPng(testPng(options));
    assert.equal(image.width, options.width);
    assert.equal(image.height, options.height);
    for (let y = 0; y < options.height; y++)
      for (let x = 0; x < options.width; x++)
        assert.deepEqual([...image.pixels.subarray((y * options.width + x) * 4, (y * options.width + x) * 4 + 4)],
          expected(x, y), `${JSON.stringify({kind: options.kind, depth: options.depth, interlace: options.interlace})} at ${x},${y}`);
  };
  // Grey at one and two bits a sample, the second interlaced over rows of odd lengths.
  check({width: 13, height: 11, kind: 0, depth: 1, pixel: (x, y) => [(x + y) % 2]},
    (x, y) => [...Array(3).fill((x + y) % 2 ? 255 : 0), 255]);
  check({width: 13, height: 11, kind: 0, depth: 2, interlace: 1, pixel: (x, y) => [(x * 3 + y) % 4]},
    (x, y) => [...Array(3).fill(((x * 3 + y) % 4) * 85), 255]);
  // Grey at 16 bits with one transparent value, and grey with alpha.
  check({width: 6, height: 5, kind: 0, depth: 16, transparency: Buffer.from([0x12, 0x34]),
    pixel: (x, y) => [x === y ? 0x1234 : x * 0x1111]}, (x, y) => x === y ? [0x12, 0x12, 0x12, 0] : [...Array(3).fill(x * 0x11), 255]);
  check({width: 7, height: 5, kind: 4, depth: 8, pixel: (x, y) => [x * 30, y * 50]}, (x, y) => [x * 30, x * 30, x * 30, y * 50]);
  // A palette at four bits with alpha for its first entries only.
  const palette = Array.from({length: 16}, (_, index) => [index * 16, 255 - index * 16, index * 7]);
  check({width: 9, height: 6, kind: 3, depth: 4, palette, transparency: Buffer.from([0, 128, 200]),
    pixel: (x, y) => [(x + y * 9) % 16]}, (x, y) => [...palette[(x + y * 9) % 16], [0, 128, 200][(x + y * 9) % 16] ?? 255]);
  // Colour at 16 bits with one transparent colour, and colour with alpha interlaced.
  check({width: 5, height: 4, kind: 2, depth: 16, transparency: Buffer.from([0, 0, 0x10, 0x10, 0, 0]),
    pixel: (x, y) => x === 1 && y === 2 ? [0, 0x1010, 0] : [x * 0x3300, y * 0x4400, 0xffff]},
  (x, y) => x === 1 && y === 2 ? [0, 0x10, 0, 0] : [x * 0x33, y * 0x44, 255, 255]);
  check({width: 17, height: 9, kind: 6, depth: 8, interlace: 1, pixel: (x, y) => [x * 15, y * 28, (x * y) % 256, 255 - x]},
    (x, y) => [x * 15, y * 28, (x * y) % 256, 255 - x]);
  // The 8-bit RGBA reader of screenshots reads such a file alike.
  const dir = mkdtempSync(path.join(os.tmpdir(), 'egret-png-test-'));
  try {
    const options = {width: 9, height: 7, kind: 6, depth: 8, pixel: (x, y) => [x * 20, y * 30, 90, 200]};
    writeFileSync(path.join(dir, 'a.png'), testPng(options));
    assert.ok(decodePng(path.join(dir, 'a.png')).pixels.equals(readPng(testPng(options)).pixels));
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
  // What pngBytes writes reads back.
  const back = readPng(pngBytes(3, 2, Buffer.from([...Array(24).keys()])));
  assert.deepEqual([back.width, back.height, [...back.pixels]], [3, 2, [...Array(24).keys()]]);
});

test('a PNG that is cut short, of no standard kind or too large is refused', () => {
  const good = testPng({width: 4, height: 4, kind: 6, depth: 8, pixel: () => [1, 2, 3, 4]});
  assert.throws(() => readPng(Buffer.from('not a png file')), /Not a PNG/);
  assert.throws(() => readPng(good.subarray(0, good.length - 20)), /ends/);
  assert.throws(() => readPng(testPng({width: 4, height: 4, kind: 2, depth: 4, pixel: () => [1, 2, 3]})), /kind/);
  assert.throws(() => readPng(good, {maxEdge: 3}), /each side may be 1 to 3/);
  assert.throws(() => readPng(testPng({width: 4, height: 4, kind: 3, depth: 8, pixel: () => [0]})), /without a palette/);
  assert.throws(() => readPng(testPng({width: 4, height: 4, kind: 3, depth: 8, palette: [[1, 2, 3]], pixel: () => [5]})),
    /beyond its palette/);
});

test("a game's icon is a square PNG at least 64 pixels wide, and each smaller size averages what it covers", () => {
  const png = edge => pngBytes(edge, edge, picture(edge).pixels);
  assert.equal(readIcon(png(64)).width, 64);
  assert.throws(() => readIcon(pngBytes(80, 64, Buffer.alloc(80 * 64 * 4))), /must be square, not 80 × 64/);
  assert.throws(() => readIcon(png(48), '--icon'), /--icon must be at least 64 pixels wide, not 48/);
  assert.throws(() => readIcon(Buffer.from('GIF89a')), /must be a PNG picture/);
  // Opaque red beside transparent green halves to red at half alpha: the green adds no colour.
  const checker = Buffer.alloc(4 * 4 * 4);
  for (let index = 0; index < 16; index++) checker.set(index % 2 ? [0, 255, 0, 0] : [255, 0, 0, 255], index * 4);
  assert.deepEqual([...resizeIcon({width: 4, height: 4, pixels: checker}, 2).pixels], [255, 0, 0, 128].concat(
    [255, 0, 0, 128], [255, 0, 0, 128], [255, 0, 0, 128]));
  // A solid colour stays that colour at a size that does not divide the picture, smaller or larger.
  const solid = Buffer.alloc(9 * 9 * 4);
  for (let index = 0; index < 81; index++) solid.set([10, 200, 30, 255], index * 4);
  for (const edge of [4, 9, 20])
    assert.ok(resizeIcon({width: 9, height: 9, pixels: solid}, edge).pixels.equals(
      Buffer.from(Array(edge * edge).fill([10, 200, 30, 255]).flat())), String(edge));
  // A scene keeps the icon as 8-bit RGBA no wider than 1024 pixels.
  assert.equal(readPng(sceneIconBytes(picture(1030))).width, 1024);
  assert.ok(readPng(sceneIconBytes(picture(100))).pixels.equals(picture(100).pixels));
});

test('an ICO file holds bitmaps below 256 pixels and a PNG at 256, each with its transparency', () => {
  const icon = picture(128), ico = icoFile(icon), pictures = icoPictures(ico);
  assert.deepEqual(pictures.map(item => item.head[0] || 256), ICO_SIZES);
  for (const [index, {head, data}] of pictures.entries()) {
    const edge = ICO_SIZES[index];
    assert.equal(head.readUInt16LE(6), 32);
    if (edge === 256) {
      const png = readPng(data);
      assert.deepEqual([png.width, png.height], [256, 256]);
      assert.ok(png.pixels.equals(resizeIcon(icon, 256).pixels));
      continue;
    }
    // A bitmap twice as tall as its picture, for the picture and its mask, its rows from the bottom up in BGRA.
    assert.deepEqual([data.readUInt32LE(0), data.readInt32LE(4), data.readInt32LE(8), data.readUInt16LE(14)],
      [40, edge, edge * 2, 32]);
    const expected = resizeIcon(icon, edge).pixels, stride = Math.ceil(edge / 32) * 4;
    assert.equal(data.length, 40 + edge * edge * 4 + stride * edge);
    for (let y = 0; y < edge; y++)
      for (let x = 0; x < edge; x++) {
        const from = ((edge - 1 - y) * edge + x) * 4, at = 40 + (y * edge + x) * 4;
        assert.deepEqual([data[at + 2], data[at + 1], data[at], data[at + 3]], [...expected.subarray(from, from + 4)]);
        const masked = (data[40 + edge * edge * 4 + y * stride + (x >> 3)] >> (7 - (x & 7))) & 1;
        assert.equal(masked, expected[from + 3] === 0 ? 1 : 0);
      }
  }
  assert.throws(() => icoPictures(Buffer.from([0, 0, 2, 0, 1, 0])), /Not an ICO/);
  assert.throws(() => icoPictures(ico.subarray(0, 40)), /outside the ICO file|does not fit/);
});

test('an ICNS file holds the sizes iconutil writes, the two smallest as ARGB channels compressed by runs', () => {
  const entries = bytes => {
    assert.equal(bytes.toString('latin1', 0, 4), 'icns');
    assert.equal(bytes.readUInt32BE(4), bytes.length);
    const found = [];
    for (let at = 8; at < bytes.length; at += bytes.readUInt32BE(at + 4))
      found.push([bytes.toString('latin1', at, at + 4), bytes.subarray(at + 8, at + bytes.readUInt32BE(at + 4))]);
    return found;
  };
  const runs = bytes => {
    const out = [];
    for (let at = 0; at < bytes.length;) {
      const control = bytes[at++];
      if (control < 128) for (let count = 0; count <= control; count++) out.push(bytes[at++]);
      else out.push(...Array(control - 125).fill(bytes[at++]));
    }
    return Buffer.from(out);
  };
  const icon = picture(512), types = entries(icnsFile(icon));
  assert.deepEqual(types.map(([type]) => type), ICNS_ENTRIES.filter(([, edge]) => edge <= 512).map(([type]) => type));
  for (const [type, data] of types) {
    const edge = ICNS_ENTRIES.find(([name]) => name === type)[1], expected = resizeIcon(icon, edge).pixels;
    if (type === 'ic04' || type === 'ic05') {
      assert.equal(data.toString('latin1', 0, 4), 'ARGB');
      // Each channel compressed apart, alpha first; four channels decode to the picture.
      const planes = runs(data.subarray(4));
      assert.equal(planes.length, edge * edge * 4);
      for (let index = 0; index < edge * edge; index++)
        assert.deepEqual([planes[edge * edge + index], planes[2 * edge * edge + index], planes[3 * edge * edge + index],
          planes[index]], [...expected.subarray(index * 4, index * 4 + 4)]);
    } else assert.ok(readPng(data).pixels.equals(expected), type);
  }
  // A picture smaller than 256 pixels is drawn up to 256; one of 1024 fills every entry.
  assert.deepEqual(entries(icnsFile(picture(64))).map(([type]) => type).at(-1), 'ic08');
  assert.equal(entries(icnsFile(picture(1024))).length, ICNS_ENTRIES.length);
  // Runs of three to 130 equal bytes and copies of one to 128 bytes, as iconutil writes them.
  assert.deepEqual([...icnsRuns(Buffer.alloc(300, 7))], [255, 7, 255, 7, 0x80 + 37, 7]);
  assert.deepEqual([...icnsRuns(Buffer.from([1, 2, 2, 3, 3, 3]))], [2, 1, 2, 2, 0x80, 3]);
  const mixed = Buffer.from(Array.from({length: 700}, (_, index) => (index % 50 < 20 ? 9 : (index * 37) % 256)));
  assert.ok(runs(icnsRuns(mixed)).equals(mixed));
});

test('a Windows executable takes the icon in a resource section of its own and keeps its other resources', () => {
  const version = Buffer.from('VS_VERSION_INFO stand-in');
  const host = standInExe({resources: [
    {type: 16, name: 1, language: 1033, codePage: 1200, data: version},
    {type: 'MUI', name: 1, language: 0, data: Buffer.from('mui')},
    {type: 14, name: 7, language: 0, data: Buffer.alloc(20, 1)},
    {type: 3, name: 1, language: 0, data: Buffer.alloc(40, 2)}
  ]});
  const before = peLayout(host), ico = icoFile(picture(64));
  const out = withIcon(host, ico);
  const after = peLayout(out);
  // Every byte of the sections stays where it was; one section follows them in the file and in memory.
  assert.ok(out.subarray(0x400, host.length).equals(host.subarray(0x400)));
  assert.equal(after.sections.length, before.sections.length + 1);
  const added = after.sections.at(-1);
  assert.equal(added.virtualAddress, before.imageSize);
  assert.equal(added.rawPointer, host.length);
  assert.equal(after.imageSize, align(added.virtualAddress + added.virtualSize, 0x1000));
  assert.equal(out.toString('latin1', after.table + 40 * before.sections.length, after.table + 40 * before.sections.length + 5), '.rsrc');
  assert.deepEqual([out.readUInt32LE(after.directories + 16), out.readUInt32LE(after.directories + 20)],
    [added.virtualAddress, added.virtualSize]);
  // The icon replaces the old icons; the other resources keep their bytes, languages and code pages.
  const resources = resourcesOf(out);
  assert.deepEqual(resources.map(({type, name, language}) => [type, name, language]), [
    ['MUI', 1, 0], ...ICO_SIZES.map((_, index) => [3, index + 1, 0]), [14, 1, 0], [16, 1, 1033]
  ]);
  assert.ok(resources.find(resource => resource.type === 16).data.equals(version));
  assert.equal(resources.find(resource => resource.type === 16).codePage, 1200);
  assert.deepEqual(iconGroupOf(out), ICO_SIZES);
  const pictures = icoPictures(ico);
  for (const [index, {data}] of pictures.entries()) assert.ok(resources[1 + index].data.equals(data));
  // The group repeats each picture's directory entry and names its resource.
  const group = resources.find(resource => resource.type === 14).data;
  for (const [index, {head}] of pictures.entries()) {
    assert.ok(group.subarray(6 + 14 * index, 18 + 14 * index).equals(head));
    assert.equal(group.readUInt16LE(18 + 14 * index), index + 1);
  }
  // An icon given again replaces the first and adds one more section.
  assert.deepEqual(iconGroupOf(withIcon(out, icoFile(picture(300)))), ICO_SIZES);
  // A 32-bit executable and one without resources take it alike.
  for (const bare of [standInExe(), standInExe({magic: 0x10b})]) {
    assert.equal(iconGroupOf(bare), null);
    const iconed = withIcon(bare, ico);
    assert.deepEqual(iconGroupOf(iconed), ICO_SIZES);
    setSubsystem(iconed, 'windows');
    assert.equal(subsystemOf(iconed), 'windows');
  }
  assert.throws(() => withIcon(standInExe({signed: true}), ico), /signed/);
  const full = standInExe();
  full[peLayout(full).table + 40] = 1;
  assert.throws(() => withIcon(full, ico), /no room/);
  assert.throws(() => peLayout(Buffer.concat([Buffer.from('MZ\x90\x00', 'latin1'), Buffer.alloc(64)])), /not a valid Windows/);
});

test('the checksum of an executable is the one the image tools of Windows write', () => {
  const bytes = withIcon(standInExe(), icoFile(picture(64)));
  setChecksum(bytes);
  const at = peLayout(bytes).optional + 64, written = bytes.readUInt32LE(at);
  // The sum of the file's 16-bit words without the checksum, its carries folded in, plus the file's length.
  bytes.writeUInt32LE(0, at);
  let sum = 0n;
  for (let index = 0; index < bytes.length; index += 2) sum += BigInt(bytes.readUInt16LE(index));
  while (sum > 0xffffn) sum = (sum & 0xffffn) + (sum >> 16n);
  assert.equal(written, Number(sum) + bytes.length);
  const odd = Buffer.concat([bytes, Buffer.from([7])]);
  setChecksum(odd);
  let oddSum = sum + 7n;
  while (oddSum > 0xffffn) oddSum = (oddSum & 0xffffn) + (oddSum >> 16n);
  assert.equal(odd.readUInt32LE(at), Number(oddSum) + odd.length);
});

test('a package gives the icon of its scene to the Windows executable or the macOS bundle', t => {
  const icon = pngBytes(96, 96, picture(96).pixels);
  const sha256 = createHash('sha256').update(icon).digest('hex');
  const windows = fixture(t, {platform: 'windows', icon});
  const record = packageGame({scene: windows.scene, host: windows.host, out: path.join(windows.dir, 'Kite'), name: 'Kite'});
  const program = readFileSync(path.join(windows.dir, 'Kite', 'Kite.exe'));
  assert.deepEqual(record.icon, {file: `scene/${SCENE_ICON}`, edge: 96, sha256, executable: ICO_SIZES});
  assert.deepEqual(iconGroupOf(program), ICO_SIZES);
  assert.equal(subsystemOf(program), 'windows');
  assert.equal(record.executableFile.sha256, createHash('sha256').update(program).digest('hex'));
  assert.equal(iconGroupOf(readFileSync(windows.host)), null);
  // The checksum is written last.
  const checked = Buffer.from(program);
  setChecksum(checked);
  assert.ok(checked.equals(program));

  const macos = fixture(t, {platform: 'macos', icon});
  const bundle = packageGame({scene: macos.scene, host: macos.host, out: path.join(macos.dir, 'Kite'), name: 'Kite'});
  assert.deepEqual(bundle.icon, {file: `scene/${SCENE_ICON}`, edge: 96, sha256, bundle: 'Contents/Resources/AppIcon.icns'});
  const contents = path.join(macos.dir, 'Kite', 'Kite.app', 'Contents');
  assert.equal(readFileSync(path.join(contents, 'Resources', 'AppIcon.icns')).toString('latin1', 0, 4), 'icns');
  assert.match(readFileSync(path.join(contents, 'Info.plist'), 'utf8'), /<key>CFBundleIconFile<\/key>\n {2}<string>AppIcon<\/string>/);
  assert.equal(infoPlist({name: 'K', title: 'K', bundleId: 'a.b', version: '1', icon: 'AppIcon'}).split('<key>').length - 1, 13);

  // A Linux window shows the scene's icon, which the scene carries.
  const linux = fixture(t, {icon});
  const plain = packageGame({scene: linux.scene, host: linux.host, out: path.join(linux.dir, 'Kite'), name: 'Kite'});
  assert.deepEqual(plain.icon, {file: `scene/${SCENE_ICON}`, edge: 96, sha256});
  assert.ok(readFileSync(path.join(linux.dir, 'Kite', 'scene', SCENE_ICON)).equals(icon));

  // A scene that names its icon by a path, or holds one that is not square, is refused before anything is written.
  const named = fixture(t, {icon});
  writeFileSync(path.join(named.scene, 'desktop-scene.json'), JSON.stringify({schemaVersion: 1, icon: '../icon.png'}));
  assert.throws(() => packageGame({scene: named.scene, host: named.host, out: path.join(named.dir, 'a'), name: 'Kite'}),
    /file name the host does not take/);
  const wide = fixture(t, {icon: pngBytes(96, 64, Buffer.alloc(96 * 64 * 4))});
  assert.throws(() => packageGame({scene: wide.scene, host: wide.host, out: path.join(wide.dir, 'a'), name: 'Kite'}),
    /must be square/);
  assert.equal(existsSync(path.join(wide.dir, 'a')), false);
});

test('a scene, a host and a version must be what a package needs', t => {
  const {dir, scene, host} = fixture(t);
  rmSync(path.join(scene, 'scene.js'));
  assert.throws(() => packageGame({scene, host, out: path.join(dir, 'a'), name: 'Kite'}), /scene\.js/);
  const other = fixture(t);
  writeFileSync(other.host, 'not a program');
  assert.throws(() => packageGame({scene: other.scene, host: other.host, out: path.join(other.dir, 'a'), name: 'Kite'}),
    /not a Windows, macOS or Linux executable/);
  const linux = fixture(t);
  assert.throws(() => packageGame({scene: linux.scene, host: linux.host, out: path.join(linux.dir, 'a'), name: 'Kite',
    platform: 'windows'}), /built for linux, not windows/);
  assert.throws(() => packageGame({scene: linux.scene, host: linux.host, out: path.join(linux.dir, 'a'), name: 'Kite',
    version: '1.x'}), /version/);
  assert.equal(existsSync(path.join(linux.dir, 'a')), false);
});

test('a folder a scanner holds on Windows is moved once it is let go, and other failures are given at once', () => {
  const failure = code => Object.assign(new Error(code), {code});
  let calls = 0;
  const pauses = [];
  const held = () => {
    if (++calls < 3) throw failure('EPERM');
  };
  moveFolder('a', 'b', {rename: held, platform: 'win32', pause: ms => pauses.push(ms)});
  assert.equal(calls, 3);
  assert.deepEqual(pauses, [20, 40]);
  calls = 0;
  assert.throws(() => moveFolder('a', 'b', {rename: held, platform: 'linux', pause: () => assert.fail('paused')}), /EPERM/);
  const missing = () => {
    throw failure('ENOENT');
  };
  assert.throws(() => moveFolder('a', 'b', {rename: missing, platform: 'win32', pause: () => assert.fail('paused')}), /ENOENT/);
  let attempts = 0;
  const stuck = () => {
    attempts++;
    throw failure('EBUSY');
  };
  assert.throws(() => moveFolder('a', 'b', {rename: stuck, platform: 'win32', pause() {}}), /EBUSY/);
  assert.equal(attempts, 10);
});

test('a license file is read as UTF-8 or UTF-16 text, and anything else is refused', () => {
  assert.equal(licenseText(Buffer.from('\ufeffa\r\nb\rc'), 'x'), 'a\nb\nc');
  assert.equal(licenseText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('é\r\n', 'utf16le')]), 'x'), 'é\n');
  assert.equal(licenseText(Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('é', 'utf16le').swap16()]), 'x'), 'é');
  assert.throws(() => licenseText(Buffer.from([0xc3, 0x28]), 'bad.txt'), /bad\.txt is neither/);
  assert.throws(() => licenseText(Buffer.from([0xff, 0xfe, 0x41]), 'odd.txt'), /odd\.txt is neither/);
});

test('a Windows component ships whole, with the license files of its folder', t => {
  const {dir, scene, host} = fixture(t, {platform: 'windows'});
  const dxc = path.join(dir, 'dxc');
  mkdirSync(dxc);
  writeFileSync(path.join(dxc, 'dxcompiler.dll'), 'dxc');
  writeFileSync(path.join(dxc, 'dxil.dll'), 'dxil');
  const angle = path.join(dir, 'angle');
  mkdirSync(angle);
  writeFileSync(path.join(angle, 'libEGL.dll'), 'egl');
  // Without a license file the component is refused.
  assert.throws(() => packageGame({scene, host, out: path.join(dir, 'a'), name: 'Kite', components: {dxc}}),
    /license files/);
  // A UTF-16 file with CRLF line ends, a UTF-8 one with a byte order mark and one that starts indented.
  writeFileSync(path.join(dxc, 'LICENSE-MS.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('ms\r\nterms\r\n', 'utf16le')]));
  writeFileSync(path.join(dxc, 'LICENSE-LLVM.txt'), '\ufeffllvm\r\n');
  writeFileSync(path.join(angle, 'LICENSE'), '\n   bsd\n');
  assert.throws(() => packageGame({scene, host, out: path.join(dir, 'a'), name: 'Kite', components: {dxc, angle}}),
    /libGLESv2\.dll/);
  writeFileSync(path.join(angle, 'libGLESv2.dll'), 'gles');
  const notices = path.join(dir, 'notices.txt');
  writeFileSync(notices, 'Third-party notices for the Egret desktop host\n\nTarget: t\nStatus: complete\n');
  const record = packageGame({scene, host, out: path.join(dir, 'Kite'), name: 'Kite', notices, components: {dxc, angle}});
  assert.deepEqual(record.components.map(item => [item.name, item.files.map(file => file.name), item.licenses]), [
    ['dxc', ['dxcompiler.dll', 'dxil.dll'], ['LICENSE-LLVM.txt', 'LICENSE-MS.txt']],
    ['angle', ['libEGL.dll', 'libGLESv2.dll'], ['LICENSE']]
  ]);
  for (const file of ['dxcompiler.dll', 'dxil.dll', 'libEGL.dll', 'libGLESv2.dll'])
    assert.ok(existsSync(path.join(dir, 'Kite', file)), file);
  // One file holds the host's notices and the license texts of the components, each under its name.
  assert.deepEqual(readdirSync(path.join(dir, 'Kite', 'licenses')), ['egret-desktop-third-party.txt']);
  const text = readFileSync(path.join(dir, 'Kite', 'licenses', 'egret-desktop-third-party.txt'), 'utf8');
  assert.ok(text.startsWith('Third-party notices for the Egret desktop host\n\nTarget: t\nStatus: complete\n\n\n' +
    'Libraries shipped beside the host\n'));
  assert.match(text, /^dxc: The DirectX Shader Compiler for Direct3D 12\n {2}Files: dxcompiler\.dll, dxil\.dll\n {2}License files: LICENSE-LLVM\.txt, LICENSE-MS\.txt$/m);
  assert.match(text, /^--- dxc: LICENSE-LLVM\.txt ---\nllvm\n$/m);
  assert.match(text, /^--- dxc: LICENSE-MS\.txt ---\nms\nterms\n$/m);
  assert.match(text, /^--- angle: LICENSE ---\n {3}bsd\n$/m);
  assert.ok(!text.includes('\r') && !text.includes('\ufeff') && text.endsWith('bsd\n'));
  assert.equal(record.notices.status, 'complete');
  const linux = fixture(t);
  assert.throws(() => packageGame({scene: linux.scene, host: linux.host, out: path.join(linux.dir, 'a'), name: 'Kite',
    components: {dxc}}), /Only a Windows package/);
});

test('notices list each text once and say what is missing', () => {
  const pkg = (name, license, extra = {}) => ({name, version: '1.0.0', license, ...extra});
  const files = {
    alpha: [{name: 'LICENSE-MIT', text: 'MIT text\r\n'}, {name: 'LICENSE-APACHE', text: 'Apache text'}],
    beta: [{name: 'LICENSE', text: 'MIT text'}]
  };
  const packages = [pkg('alpha', 'MIT OR Apache-2.0'), pkg('beta', 'MIT'), pkg('gamma', 'Apache-2.0/MIT'),
    pkg('delta', 'MIT', {authors: ['Ann <ann@example.invalid>']}), pkg('omega', 'BSD-3-Clause')];
  const filesOf = item => files[item.name] ?? [];
  const partial = renderNotices({target: 't', packages, filesOf, apacheText: 'APACHE 2.0'});
  assert.equal(partial.complete, false);
  assert.deepEqual(partial.missing, ['license texts for omega']);
  assert.match(partial.text, /^Status: incomplete: missing license texts for omega$/m);
  // The same text from two packages is printed once.
  assert.equal(partial.text.split('--- text ').length - 1, partial.texts);
  assert.equal(partial.text.match(/^MIT text$/gm).length, 1);
  assert.match(partial.text, /gamma 1\.0\.0\n {2}License: Apache-2\.0\/MIT\n {2}The package publishes no license file\. It is used under Apache-2\.0: text \d+/);
  assert.match(partial.text, /Copyright \(c\) Ann <ann@example\.invalid>/);
  assert.ok(partial.text.includes(MIT_TEXT));
  const v8 = [pkg('v8', 'MIT', {version: '158.1.0', authors: ['the Deno authors']})];
  const without = renderNotices({target: 't', packages: v8, filesOf, apacheText: 'A'});
  assert.deepEqual(without.missing, ['the license texts of the projects in the static library of v8 158.1.0']);
  const kept = {crate: '158.1.0', v8: '15.8.62.23', text: 'Upstream: https://example.invalid/LICENSE\n\nV8 BSD text\n\n'};
  const withTexts = renderNotices({target: 't', packages: v8, filesOf, apacheText: 'A', v8Notices: kept});
  assert.equal(withTexts.complete, true);
  assert.equal(noticesStatus(withTexts.text), 'complete');
  assert.match(withTexts.text, /holds V8 15\.8\.62\.23 and code from these projects/);
  assert.match(withTexts.text, /- ICU 78: Unicode-3\.0/);
  // The crate's own LICENSE is a record of the kept texts, which are printed once.
  assert.match(withTexts.text,
    /Its LICENSE is the rusty_v8 record of text (\d+)\n[\s\S]*Their license texts, each as it came after the address it was copied from: text \1\n/);
  assert.equal(withTexts.texts, 1);
  // The kept texts serve only the version of the crate they were kept for.
  const other = renderNotices({target: 't', packages: [pkg('v8', 'MIT', {version: '159.0.0'})], filesOf, v8Notices: kept});
  assert.deepEqual(other.missing, ['the license texts of the projects in the static library of v8 159.0.0']);
  assert.match(other.text, /keeps the license texts of the static library of v8 158\.1\.0, not of 159\.0\.0\./);
  // A text keeps its lines, the indent of its first one too; blank lines around it go.
  const indented = renderNotices({target: 't', packages: [pkg('alpha', 'MIT')],
    filesOf: () => [{name: 'LICENSE', text: '\r\n\n      Apache License\r\n  Version 2.0\n\n'}]});
  assert.match(indented.text, /--- text 1 ---\n {6}Apache License\n {2}Version 2\.0\n$/);
});

test('the kept V8 texts are of the v8 crate the host locks, each record after the pinned address it came from', () => {
  const kept = readV8Notices(fileURLToPath(new URL('../../', import.meta.url)));
  assert.ok(kept, `${V8_NOTICES.file} is missing`);
  const lock = readFileSync(new URL('./host/Cargo.lock', import.meta.url), 'utf8');
  assert.match(lock, new RegExp(`\\[\\[package\\]\\]\\nname = "v8"\\nversion = "${V8_NOTICES.crate.replaceAll('.', '\\.')}"\\n`));
  const records = kept.text.split(/^Upstream: /m);
  assert.equal(records.shift(), '');
  assert.equal(records.length, 23);
  for (const record of records) assert.match(record, /^https:\/\/\S+\/[0-9a-f]{40}\/\S+\n\n[\s\S]*\S[\s\S]*\n\n$/);
});

test("a V8 static library is read for the projects its symbols name, and one the notices leave out is found", () => {
  const symbols = ['v8::internal::Heap::CollectGarbage()', 'icu_78::UnicodeString::length() const',
    '?length@UnicodeString@icu_78@@QEBAHXZ', 'absl::Mutex::Lock()', 'std::__Cr::basic_string<char>::size() const',
    'std::__Cr::__partition_with_equals_on_left<>()', '___cxa_throw', '__cxa_throw', '__Unwind_Resume',
    'jkj::dragonbox::cache_holder<>::cache', 'v8::internal::JSRawJson::Create()', 'FLAGDEFAULT_vtune_prof_annotate_wasm'];
  const report = v8LibraryReport(symbols);
  assert.equal(report.symbols, symbols.length);
  assert.equal(report.listed['ICU 78'], 2);
  assert.equal(report.listed.Abseil, 1);
  assert.equal(report.listed['libc++'], 2);
  assert.equal(report.listed['libc++abi'], 2);
  assert.equal(report.listed.libunwind, 1);
  assert.equal(report.listed.Dragonbox, 1);
  // Names that only look like those of an unlisted project are not counted as its own.
  assert.deepEqual(report.extra, []);
  const holding = v8LibraryReport([...symbols, 'partition_alloc::PartitionRoot::Alloc()', '?Init@re2@@YAXXZ', 'Cr_z_deflate']);
  assert.deepEqual(holding.extra, ['PartitionAlloc', 'zlib', 're2']);
});

test('a license choice is read from the expression, never from a combined one', () => {
  assert.equal(offers('MIT OR Apache-2.0', 'Apache-2.0'), true);
  assert.equal(offers('Apache-2.0 / MIT', 'MIT'), true);
  assert.equal(offers('(MIT OR Apache-2.0) AND Unicode-3.0', 'MIT'), false);
  assert.equal(offers('Apache-2.0 WITH LLVM-exception', 'Apache-2.0'), false);
  assert.equal(offers('MIT-0', 'MIT'), false);
  assert.equal(offers(null, 'MIT'), false);
});

test('the linked packages leave out build, development and first-party ones', () => {
  const node = (id, deps) => ({id, deps: deps.map(([pkg, kind]) => ({pkg, dep_kinds: [{kind}]}))});
  const pkg = (id, source = 'registry') => ({id, name: id, version: '1.0.0', source, manifest_path: '/x/Cargo.toml'});
  const metadata = {
    packages: [pkg('root', null), pkg('a'), pkg('b'), pkg('builder'), pkg('tester'), pkg('native', null), pkg('deep')],
    resolve: {
      root: 'root',
      nodes: [node('root', [['a', null], ['builder', 'build'], ['tester', 'dev'], ['native', null]]),
        node('a', [['b', null]]), node('b', []), node('builder', [['deep', null]]), node('tester', []),
        node('native', [['deep', null]]), node('deep', [])]
    }
  };
  assert.deepEqual(linkedPackages(metadata).map(item => item.name), ['a', 'b', 'deep']);
});
