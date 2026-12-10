// SPDX-License-Identifier: Apache-2.0
// Every ELF and ZIP byte below is built by this file; no binary fixture is committed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';
import { inspectElf } from '../../runtime-sdk/android/player/check-page-alignment.mjs';

const checker = fileURLToPath(new URL('../../runtime-sdk/android/player/check-page-alignment.mjs', import.meta.url));
const PAGE = 0x4000;
const AARCH64 = 183;
const X86_64 = 62;

/**
 * A minimal ELF64 shared library: one PT_DYNAMIC (never checked), the PT_LOAD rows
 * [offset, vaddr, align, memsz, flags] and the PT_GNU_RELRO rows [vaddr, memsz].
 */
function elf({
  elfClass = 2,
  data = 1,
  machine = AARCH64,
  loads = [
    [0, 0, PAGE],
    [PAGE, 2 * PAGE, PAGE]
  ],
  relro = []
} = {}) {
  const headers = [
    [2, 0x180, 0x180, 8, 0x40, 6],
    ...loads.map(([offset, vaddr, align, memsz = 0x40, flags = 5]) => [1, offset, vaddr, align, memsz, flags]),
    ...relro.map(([vaddr, memsz]) => [0x6474e552, vaddr, vaddr, 1, memsz, 4])
  ];
  const bytes = Buffer.alloc(64 + headers.length * 56 + 48);
  bytes.writeUInt32BE(0x7f454c46, 0);
  bytes[4] = elfClass;
  bytes[5] = data;
  bytes[6] = 1;
  bytes.writeUInt16LE(3, 16); // ET_DYN
  bytes.writeUInt16LE(machine, 18);
  bytes.writeUInt32LE(1, 20);
  bytes.writeBigUInt64LE(64n, 32);
  bytes.writeUInt16LE(64, 52);
  bytes.writeUInt16LE(56, 54);
  bytes.writeUInt16LE(headers.length, 56);
  headers.forEach(([type, offset, vaddr, align, memsz, flags], index) => {
    const at = 64 + index * 56;
    bytes.writeUInt32LE(type, at);
    bytes.writeUInt32LE(flags, at + 4);
    bytes.writeBigUInt64LE(BigInt(offset), at + 8);
    bytes.writeBigUInt64LE(BigInt(vaddr), at + 16);
    bytes.writeBigUInt64LE(BigInt(vaddr), at + 24);
    bytes.writeBigUInt64LE(BigInt(Math.min(memsz, 0x40)), at + 32);
    bytes.writeBigUInt64LE(BigInt(memsz), at + 40);
    bytes.writeBigUInt64LE(BigInt(align), at + 48);
  });
  bytes.write('synthetic library', bytes.length - 24, 'latin1');
  return bytes;
}

/**
 * A single-disk ZIP. Stored entries are padded through a local extra field, as zipalign does, so that
 * (data offset - skew) is a multiple of `align`. With `zip64`, the end record and the first local
 * header offset are carried by ZIP64 records.
 */
function zip(entries, { zip64 = false } = {}) {
  const chunks = [];
  const central = [];
  let offset = 0;
  entries.forEach(({ name, data, method = 0, align = 4, skew = 0, crc = crc32(data) }, index) => {
    const nameBytes = Buffer.from(name, 'utf8');
    const body = method === 8 ? deflateRawSync(data) : data;
    let pad = 0;
    if (method === 0 && align > 1) {
      const start = offset + 30 + nameBytes.length;
      pad = (((skew - start) % align) + align) % align;
      if (pad > 0 && pad < 4) pad += align;
    }
    const extra = Buffer.alloc(pad);
    if (pad) {
      extra.writeUInt16LE(0xd935, 0);
      extra.writeUInt16LE(pad - 4, 2);
    }
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc >>> 0, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(extra.length, 28);
    chunks.push(local, nameBytes, extra, body);
    const wideOffset = zip64 && index === 0;
    const wide = Buffer.alloc(wideOffset ? 12 : 0);
    if (wideOffset) {
      wide.writeUInt16LE(0x0001, 0);
      wide.writeUInt16LE(8, 2);
      wide.writeBigUInt64LE(BigInt(offset), 4);
    }
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(0x031e, 4);
    record.writeUInt16LE(wideOffset ? 45 : 20, 6);
    record.writeUInt16LE(0x0800, 8);
    record.writeUInt16LE(method, 10);
    record.writeUInt16LE(0x21, 14);
    record.writeUInt32LE(crc >>> 0, 16);
    record.writeUInt32LE(body.length, 20);
    record.writeUInt32LE(data.length, 24);
    record.writeUInt16LE(nameBytes.length, 28);
    record.writeUInt16LE(wide.length, 30);
    record.writeUInt32LE(wideOffset ? 0xffffffff : offset, 42);
    central.push(record, nameBytes, wide);
    offset += local.length + nameBytes.length + extra.length + body.length;
  });
  const directory = Buffer.concat(central);
  const tail = [];
  if (zip64) {
    const record = Buffer.alloc(56);
    record.writeUInt32LE(0x06064b50, 0);
    record.writeBigUInt64LE(44n, 4);
    record.writeUInt16LE(45, 12);
    record.writeUInt16LE(45, 14);
    record.writeBigUInt64LE(BigInt(entries.length), 24);
    record.writeBigUInt64LE(BigInt(entries.length), 32);
    record.writeBigUInt64LE(BigInt(directory.length), 40);
    record.writeBigUInt64LE(BigInt(offset), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    locator.writeBigUInt64LE(BigInt(offset + directory.length), 8);
    locator.writeUInt32LE(1, 16);
    tail.push(record, locator);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(zip64 ? 0xffff : entries.length, 8);
  end.writeUInt16LE(zip64 ? 0xffff : entries.length, 10);
  end.writeUInt32LE(zip64 ? 0xffffffff : directory.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : offset, 16);
  return Buffer.concat([...chunks, directory, ...tail, end]);
}

async function scratch(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'egret-page-alignment-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function put(root, relative, bytes) {
  const file = path.join(root, ...relative.split('/'));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes);
  return file;
}

function check(...args) {
  const result = spawnSync(process.execPath, [checker, ...args], { encoding: 'utf8' });
  assert.equal(result.error, undefined);
  return result;
}

function checkJson(...paths) {
  const result = check('--json', ...paths);
  return { status: result.status, report: JSON.parse(result.stdout) };
}

const summary = library => ({
  path: library.path,
  abi: library.abi,
  storage: library.storage,
  aligned: library.offsetAligned,
  align: library.loads.map(load => load.align),
  problems: library.problems
});

test('a 16 KB-aligned APK passes with its stored libraries at 16 KB offsets', async t => {
  const root = await scratch(t);
  const apk = await put(
    root,
    'game.apk',
    zip([
      { name: 'AndroidManifest.xml', data: Buffer.from('<manifest/>'), method: 8 },
      { name: 'lib/arm64-v8a/libgame.so', data: elf(), align: PAGE },
      { name: 'lib/x86_64/libgame.so', data: elf({ machine: X86_64, loads: [[0, 0, 0x10000]] }), align: PAGE },
      // 32-bit ABIs are outside the requirement, so a 4 KB-aligned stored entry is not examined.
      { name: 'lib/armeabi-v7a/libgame.so', data: Buffer.from('not examined'), align: 4, skew: 2 }
    ])
  );
  const { status, report } = checkJson(apk);
  assert.equal(status, 0);
  assert.equal(report.ok, true);
  assert.equal(report.pageSize, PAGE);
  assert.equal(report.inputs.length, 1);
  assert.equal(report.inputs[0].kind, 'apk');
  assert.equal(report.inputs[0].status, 'pass');
  assert.deepEqual(report.inputs[0].libraries.map(summary), [
    {
      path: 'lib/arm64-v8a/libgame.so',
      abi: 'arm64-v8a',
      storage: 'stored',
      aligned: true,
      align: [PAGE, PAGE],
      problems: []
    },
    { path: 'lib/x86_64/libgame.so', abi: 'x86_64', storage: 'stored', aligned: true, align: [0x10000], problems: [] }
  ]);
  const human = check(apk);
  assert.equal(human.status, 0);
  assert.match(human.stdout, /^PASS {2}.*game\.apk \(apk, 2 libraries\)$/m);
  assert.match(human.stdout, /1 input: 1 passed, 0 failed, 0 refused\./);
});

test('a library linked for 4 KB pages fails', async t => {
  const root = await scratch(t);
  const apk = await put(
    root,
    'game.apk',
    zip([
      { name: 'lib/arm64-v8a/libaligned.so', data: elf(), align: PAGE },
      {
        name: 'lib/arm64-v8a/libold.so',
        data: elf({
          loads: [
            [0, 0, 0x1000],
            [0x1000, 0x2000, 0x1000]
          ]
        }),
        align: PAGE
      }
    ])
  );
  const { status, report } = checkJson(apk);
  assert.equal(status, 1);
  assert.equal(report.ok, false);
  assert.equal(report.inputs[0].status, 'fail');
  const [aligned, old] = report.inputs[0].libraries;
  assert.deepEqual(aligned.problems, []);
  assert.deepEqual(old.problems, [
    'PT_LOAD header 1 has p_align 0x1000, below 0x4000',
    'PT_LOAD header 2 has p_align 0x1000, below 0x4000'
  ]);
  const human = check(apk);
  assert.equal(human.status, 1);
  assert.match(human.stdout, /^FAIL {2}.*game\.apk/m);
  assert.match(human.stdout, /^ {2}FAIL {2}lib\/arm64-v8a\/libold\.so/m);
  assert.match(human.stdout, /PT_LOAD header 1 has p_align 0x1000, below 0x4000/);
});

test('a stored library outside a 16 KB boundary of the APK fails, and a deflated one is extracted', async t => {
  const root = await scratch(t);
  const misaligned = await put(
    root,
    'misaligned.apk',
    zip([{ name: 'lib/arm64-v8a/libgame.so', data: elf(), align: PAGE, skew: 0x1000 }])
  );
  const { status, report } = checkJson(misaligned);
  assert.equal(status, 1);
  const [library] = report.inputs[0].libraries;
  assert.equal(library.dataOffset % PAGE, 0x1000);
  assert.deepEqual(library.problems, [
    `stored data starts at 0x${library.dataOffset.toString(16)}, not a multiple of 0x4000`
  ]);
  // Legacy packaging compresses the library and Android extracts it on installation.
  const compact = await put(
    root,
    'compact.apk',
    zip([
      { name: 'AndroidManifest.xml', data: Buffer.from('<manifest/>'), method: 8 },
      { name: 'lib/arm64-v8a/libgame.so', data: elf(), method: 8 }
    ])
  );
  const extracted = checkJson(compact);
  assert.equal(extracted.status, 0);
  assert.deepEqual(extracted.report.inputs[0].libraries.map(summary), [
    {
      path: 'lib/arm64-v8a/libgame.so',
      abi: 'arm64-v8a',
      storage: 'deflated',
      aligned: null,
      align: [PAGE, PAGE],
      problems: []
    }
  ]);
});

test('deflated AAB libraries are inflated and checked in every module', async t => {
  const root = await scratch(t);
  const bundle = await put(
    root,
    'game.aab',
    zip([
      { name: 'BundleConfig.pb', data: Buffer.from([0x0a, 0x00]), method: 8 },
      { name: 'base/manifest/AndroidManifest.xml', data: Buffer.from('manifest'), method: 8 },
      { name: 'base/lib/arm64-v8a/libgame.so', data: elf(), method: 8 },
      { name: 'feature/lib/arm64-v8a/libextra.so', data: elf({ loads: [[0, 0, 0x1000]] }), method: 8 },
      // Bundletool chooses the final APK offsets, so an AAB entry's own offset is not a finding.
      { name: 'base/lib/x86_64/libgame.so', data: elf({ machine: X86_64 }), align: 4, skew: 2 }
    ])
  );
  const { status, report } = checkJson(bundle);
  assert.equal(status, 1);
  assert.equal(report.inputs[0].kind, 'aab');
  assert.deepEqual(report.inputs[0].libraries.map(summary), [
    {
      path: 'base/lib/arm64-v8a/libgame.so',
      abi: 'arm64-v8a',
      storage: 'deflated',
      aligned: null,
      align: [PAGE, PAGE],
      problems: []
    },
    {
      path: 'base/lib/x86_64/libgame.so',
      abi: 'x86_64',
      storage: 'stored',
      aligned: null,
      align: [PAGE, PAGE],
      problems: []
    },
    {
      path: 'feature/lib/arm64-v8a/libextra.so',
      abi: 'arm64-v8a',
      storage: 'deflated',
      aligned: null,
      align: [0x1000],
      problems: ['PT_LOAD header 1 has p_align 0x1000, below 0x4000']
    }
  ]);
});

test('ZIP64 directories and unpacked directories are read', async t => {
  const root = await scratch(t);
  const wide = await put(
    root,
    'wide.apk',
    zip(
      [
        { name: 'lib/arm64-v8a/libgame.so', data: elf(), align: PAGE },
        { name: 'assets/game.js', data: Buffer.from('game'), method: 8 }
      ],
      { zip64: true }
    )
  );
  const tree = path.join(root, 'unpacked');
  await put(tree, 'lib/arm64-v8a/libgame.so', elf());
  await put(tree, 'jni/x86_64/libold.so', elf({ machine: X86_64, loads: [[0, 0, 0x1000]] }));
  await put(tree, 'lib/armeabi-v7a/libgame.so', Buffer.from('not examined'));
  await put(tree, 'lib/arm64-v8a/notes.txt', Buffer.from('not a library'));
  const { status, report } = checkJson(wide, tree);
  assert.equal(status, 1);
  assert.deepEqual(
    report.inputs.map(input => [input.kind, input.status]),
    [
      ['apk', 'pass'],
      ['directory', 'fail']
    ]
  );
  assert.deepEqual(report.inputs[1].libraries.map(summary), [
    {
      path: 'jni/x86_64/libold.so',
      abi: 'x86_64',
      storage: 'file',
      aligned: null,
      align: [0x1000],
      problems: ['PT_LOAD header 1 has p_align 0x1000, below 0x4000']
    },
    {
      path: 'lib/arm64-v8a/libgame.so',
      abi: 'arm64-v8a',
      storage: 'file',
      aligned: null,
      align: [PAGE, PAGE],
      problems: []
    }
  ]);
  const empty = path.join(root, 'empty');
  await mkdir(empty);
  const nothing = checkJson(empty);
  assert.equal(nothing.status, 1);
  assert.deepEqual(nothing.report.inputs[0].problems, ['no arm64-v8a or x86_64 shared library was found']);
});

test('malformed archives and unusable paths are refused without a stack trace', async t => {
  const root = await scratch(t);
  const valid = zip([{ name: 'lib/arm64-v8a/libgame.so', data: elf(), align: PAGE }]);
  const inputs = [
    [
      await put(root, 'random.apk', Buffer.from('this is not a zip archive at all')),
      /no ZIP end of central directory record/
    ],
    [await put(root, 'truncated.apk', valid.subarray(0, valid.length - 10)), /no ZIP end of central directory record/],
    [
      await put(
        root,
        'outside.apk',
        Buffer.concat([valid.subarray(0, valid.length - 6), Buffer.from([0xff, 0xff, 0xff, 0x7f, 0, 0])])
      ),
      /central directory lies outside the archive/
    ],
    [await put(root, 'game.zip', valid), /expected an \.apk, \.aab or \.aar file or a directory/],
    [path.join(root, 'missing.apk'), /cannot read/]
  ];
  for (const [file, message] of inputs) {
    const { status, report } = checkJson(file);
    assert.equal(status, 2, file);
    assert.equal(report.inputs[0].status, 'refused');
    assert.match(report.inputs[0].problems[0], message);
    const human = check(file);
    assert.equal(human.status, 2);
    assert.match(human.stdout, /^REFUSED {2}/m);
    assert.doesNotMatch(human.stderr, /\n\s+at /);
  }
  const usage = check('--json');
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /Usage: node .*check-page-alignment\.mjs/);
});

test('malformed libraries inside an archive fail with a reason', async t => {
  const root = await scratch(t);
  const corrupt = elf();
  const apk = await put(
    root,
    'game.apk',
    zip([
      { name: 'lib/arm64-v8a/libcorrupt.so', data: corrupt, align: PAGE, crc: crc32(corrupt) ^ 1 },
      { name: 'lib/arm64-v8a/libtext.so', data: Buffer.from('plain text'), align: PAGE },
      { name: 'lib/arm64-v8a/libwrong.so', data: elf({ machine: X86_64 }), align: PAGE }
    ])
  );
  const { status, report } = checkJson(apk);
  assert.equal(status, 1);
  assert.deepEqual(
    report.inputs[0].libraries.map(library => [library.path, library.problems]),
    [
      ['lib/arm64-v8a/libcorrupt.so', ['CRC-32 does not match the central directory']],
      ['lib/arm64-v8a/libtext.so', ['not an ELF file']],
      ['lib/arm64-v8a/libwrong.so', ['ELF machine 62 does not match arm64-v8a (183)']]
    ]
  );
});

test('the ELF reader checks class, byte order, header bounds, segment congruence and RELRO pages', () => {
  assert.deepEqual(inspectElf(elf(), 'arm64-v8a').problems, []);
  assert.deepEqual(inspectElf(elf({ elfClass: 1 }), 'arm64-v8a').problems, ['not a 64-bit ELF file (EI_CLASS 1)']);
  assert.deepEqual(inspectElf(elf({ data: 2 }), 'arm64-v8a').problems, ['not a little-endian ELF file (EI_DATA 2)']);
  assert.deepEqual(inspectElf(elf().subarray(0, 120), 'arm64-v8a').problems, [
    'program headers extend past the end of the file'
  ]);
  assert.deepEqual(inspectElf(elf({ loads: [] }), 'arm64-v8a').problems, ['no PT_LOAD segment']);
  assert.deepEqual(inspectElf(elf({ loads: [[0, 0, 0x6000]] }), 'arm64-v8a').problems, [
    'PT_LOAD header 1 has p_align 0x6000, which is not a power of two'
  ]);
  assert.deepEqual(inspectElf(elf({ loads: [[0x1000, 0x2000, PAGE]] }), 'arm64-v8a').problems, [
    'PT_LOAD header 1 offset 0x1000 and address 0x2000 differ modulo p_align 0x4000'
  ]);
  const relro = (rows, relroRow) => inspectElf(elf({ loads: rows, relro: [relroRow] }), 'arm64-v8a').problems;
  const code = [0, 0, PAGE, 0x1000, 5];
  // RELRO ends mid-page while its own writable segment continues in that page.
  assert.deepEqual(relro([code, [0x1000, 0x5000, PAGE, 0x3000, 6]], [0x5000, 0x1800]), [
    'PT_GNU_RELRO header 3 ends at 0x6800, and writable PT_LOAD header 2 has data later in the same 16 KB page'
  ]);
  // RELRO ending on a 16 KB boundary leaves nothing writable in its last page.
  assert.deepEqual(relro([code, [0x1000, 0x5000, PAGE, 0x3000, 6]], [0x5000, 0x3000]), []);
  // RELRO fills its own segment, and the next writable segment starts on a later 16 KB page.
  assert.deepEqual(
    relro([code, [0x1000, 0x5000, PAGE, 0x1800, 6], [0x2800, 0xa800, PAGE, 0x100, 6]], [0x5000, 0x1800]),
    []
  );
  // The next writable segment begins in the same 16 KB page that RELRO ends in.
  assert.deepEqual(
    relro([code, [0x1000, 0x5000, PAGE, 0x1800, 6], [0x2800, 0x6800, PAGE, 0x100, 6]], [0x5000, 0x1800]),
    ['PT_GNU_RELRO header 4 ends at 0x6800, and writable PT_LOAD header 3 has data later in the same 16 KB page']
  );
  // A read-only segment after RELRO is not writable data.
  assert.deepEqual(
    relro([code, [0x1000, 0x5000, PAGE, 0x1800, 6], [0x2800, 0x6800, PAGE, 0x100, 4]], [0x5000, 0x1800]),
    []
  );
  const loads = inspectElf(elf({ loads: [[0, 0, 0x10000]] }), 'x86_64');
  assert.deepEqual(loads.problems, ['ELF machine 183 does not match x86_64 (62)']);
  assert.deepEqual(loads.loads, [{ index: 1, offset: 0, vaddr: 0, align: 0x10000 }]);
});
