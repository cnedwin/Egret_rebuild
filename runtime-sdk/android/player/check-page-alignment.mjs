// SPDX-License-Identifier: Apache-2.0
// Check that the 64-bit native libraries of an Android build load on devices with 16 KB memory pages,
// which Google Play requires of apps that target Android 15 and later. Written from the ELF-64 object
// file format and the PKWARE ZIP application note with Node built-ins only, so every CI host can run it
// without the NDK's llvm-readelf or the Build Tools' zipalign.
import { closeSync, fstatSync, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { crc32, inflateRawSync } from 'node:zlib';

/** Every PT_LOAD alignment, and the data offset of every stored APK library, must be a multiple of this. */
export const PAGE_SIZE = 0x4000;
// Only 64-bit ABIs run on 16 KB-page devices. The directory names the one ELF machine it admits.
const ABIS = new Map([
  ['arm64-v8a', 183], // EM_AARCH64
  ['x86_64', 62] // EM_X86_64
]);
const KINDS = new Map([
  ['.apk', 'apk'],
  ['.aab', 'aab'],
  ['.aar', 'aar']
]);
// Far above any shipped library or archive directory, and far below what exhausts the heap.
const MAX_LIBRARY_BYTES = 1024 * 1024 * 1024;
const MAX_ENTRIES = 1_000_000;
const PT_LOAD = 1;
const PT_GNU_RELRO = 0x6474e552;
const PN_XNUM = 0xffff;
const USAGE =
  'Usage: node runtime-sdk/android/player/check-page-alignment.mjs [--json] <file.apk|file.aab|file.aar|directory>...';

/** A reason the input as a whole cannot be checked. */
class Refusal extends Error {}

const hex = value => (typeof value === 'string' ? value : '0x' + value.toString(16));
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// JSON carries no BigInt. No real library comes near 2^53; a value beyond it is reported as hexadecimal text.
const plain = value => (value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : hex(value));

/**
 * Read the program headers of one ELF64 library from its complete bytes. `abi` is the name of the directory
 * that holds it. Returns the PT_LOAD rows and every reason the library cannot load with 16 KB pages: an
 * alignment below 16 KB, or a PT_GNU_RELRO end that shares a 16 KB page with writable data. Malformed bytes
 * are reported as problems, never thrown.
 */
export function inspectElf(bytes, abi) {
  const loads = [];
  const problems = [];
  let machine = null;
  const refuse = problem => ({ machine, loads, problems: [...problems, problem] });
  if (bytes.length < 4 || bytes.readUInt32BE(0) !== 0x7f454c46) return refuse('not an ELF file');
  if (bytes.length < 64) return refuse('truncated ELF header');
  if (bytes[4] !== 2) return refuse(`not a 64-bit ELF file (EI_CLASS ${bytes[4]})`);
  if (bytes[5] !== 1) return refuse(`not a little-endian ELF file (EI_DATA ${bytes[5]})`);
  machine = bytes.readUInt16LE(18);
  if (ABIS.has(abi) && machine !== ABIS.get(abi)) {
    problems.push(`ELF machine ${machine} does not match ${abi} (${ABIS.get(abi)})`);
  }
  const size = BigInt(bytes.length);
  const table = bytes.readBigUInt64LE(32);
  const entrySize = bytes.readUInt16LE(54);
  let count = bytes.readUInt16LE(56);
  if (count === PN_XNUM) {
    // A count that does not fit in e_phnum is kept in sh_info of section header 0.
    const sections = bytes.readBigUInt64LE(40);
    if (sections === 0n || sections + 64n > size) {
      return refuse('extended program header count without section header 0');
    }
    count = bytes.readUInt32LE(Number(sections) + 44);
  }
  if (count === 0) return refuse('no program headers');
  if (entrySize < 56) return refuse(`program header size ${entrySize} is below 56`);
  if (table + BigInt(count) * BigInt(entrySize) > size) {
    return refuse('program headers extend past the end of the file');
  }
  const headers = [];
  for (let index = 0; index < count; index++) {
    const at = Number(table) + index * entrySize;
    headers.push({
      index,
      type: bytes.readUInt32LE(at),
      writable: (bytes.readUInt32LE(at + 4) & 2) !== 0, // PF_W
      offset: bytes.readBigUInt64LE(at + 8),
      vaddr: bytes.readBigUInt64LE(at + 16),
      memsz: bytes.readBigUInt64LE(at + 40),
      align: bytes.readBigUInt64LE(at + 48)
    });
  }
  const segments = headers.filter(header => header.type === PT_LOAD);
  for (const { index, offset, vaddr, align } of segments) {
    loads.push({ index, offset: plain(offset), vaddr: plain(vaddr), align: plain(align) });
    const name = `PT_LOAD header ${index}`;
    if (align < BigInt(PAGE_SIZE)) problems.push(`${name} has p_align ${hex(align)}, below ${hex(PAGE_SIZE)}`);
    else if ((align & (align - 1n)) !== 0n) problems.push(`${name} has p_align ${hex(align)}, which is not a power of two`);
    // A segment maps at page granularity only when its file offset and address agree modulo the page size.
    else if ((vaddr - offset) % align !== 0n) {
      problems.push(`${name} offset ${hex(offset)} and address ${hex(vaddr)} differ modulo p_align ${hex(align)}`);
    }
  }
  if (loads.length === 0) problems.push('no PT_LOAD segment');
  // After relocation the loader makes the whole page holding the end of PT_GNU_RELRO read-only. On a 16 KB
  // page, writable segment memory in the rest of that page would then fault when it is written.
  const page = BigInt(PAGE_SIZE);
  for (const relro of headers.filter(header => header.type === PT_GNU_RELRO)) {
    const end = relro.vaddr + relro.memsz;
    const pageEnd = ((end + page - 1n) / page) * page;
    for (const segment of segments) {
      if (segment.writable && segment.vaddr < pageEnd && segment.vaddr + segment.memsz > end) {
        problems.push(
          `PT_GNU_RELRO header ${relro.index} ends at ${hex(end)}, and writable PT_LOAD header ` +
            `${segment.index} has data later in the same 16 KB page`
        );
      }
    }
  }
  return { machine, loads, problems };
}

function abiOf(relative) {
  const parts = relative.split('/');
  return parts.length >= 2 && parts.at(-1).endsWith('.so') && ABIS.has(parts.at(-2)) ? parts.at(-2) : null;
}

function offsetOf(value, what) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Refusal(`${what} is out of range`);
  return Number(value);
}

function openArchive(file) {
  const descriptor = openSync(file, 'r');
  const size = fstatSync(descriptor).size;
  return {
    size,
    read(offset, length) {
      if (offset < 0 || length < 0 || offset + length > size) throw new Refusal('a read reaches past the end of the archive');
      const bytes = Buffer.alloc(length);
      for (let done = 0; done < length; ) {
        const count = readSync(descriptor, bytes, done, length - done, offset + done);
        if (count === 0) throw new Refusal('the archive became shorter while it was read');
        done += count;
      }
      return bytes;
    },
    close: () => closeSync(descriptor)
  };
}

/** Central directory entries of a single-disk ZIP, including ZIP64 records, and where entry data must end. */
function readDirectory(archive) {
  const missing = 'no ZIP end of central directory record';
  if (archive.size < 22) throw new Refusal(missing);
  const tailStart = Math.max(0, archive.size - 22 - 0xffff);
  const tail = archive.read(tailStart, archive.size - tailStart);
  let end = tail.length - 22;
  // The record is followed by its comment and nothing else.
  while (end >= 0 && !(tail.readUInt32LE(end) === 0x06054b50 && end + 22 + tail.readUInt16LE(end + 20) === tail.length)) end--;
  if (end < 0) throw new Refusal(missing);
  let disks = [tail.readUInt16LE(end + 4), tail.readUInt16LE(end + 6)];
  let count = tail.readUInt16LE(end + 10);
  let length = tail.readUInt32LE(end + 12);
  let start = tail.readUInt32LE(end + 16);
  let limit = tailStart + end;
  if (count === 0xffff || length === 0xffffffff || start === 0xffffffff) {
    const locatorAt = limit - 20;
    const locator = locatorAt >= 0 ? archive.read(locatorAt, 20) : null;
    if (!locator || locator.readUInt32LE(0) !== 0x07064b50) throw new Refusal('no ZIP64 end of central directory locator');
    const recordAt = offsetOf(locator.readBigUInt64LE(8), 'the ZIP64 end of central directory offset');
    if (recordAt + 56 > locatorAt) throw new Refusal('the ZIP64 end of central directory record lies outside the archive');
    const record = archive.read(recordAt, 56);
    if (record.readUInt32LE(0) !== 0x06064b50) throw new Refusal('invalid ZIP64 end of central directory record');
    // The locator counts the disks in total, so a single-disk archive declares one (some writers zero).
    disks = [record.readUInt32LE(16), record.readUInt32LE(20), locator.readUInt32LE(4), locator.readUInt32LE(16) > 1 ? 1 : 0];
    count = offsetOf(record.readBigUInt64LE(32), 'the ZIP64 entry count');
    length = offsetOf(record.readBigUInt64LE(40), 'the ZIP64 central directory size');
    start = offsetOf(record.readBigUInt64LE(48), 'the ZIP64 central directory offset');
    limit = recordAt;
  }
  if (disks.some(disk => disk !== 0)) throw new Refusal('multi-disk ZIP archives are not supported');
  if (count > MAX_ENTRIES) throw new Refusal(`more than ${MAX_ENTRIES} ZIP entries`);
  if (start + length > limit) throw new Refusal('the central directory lies outside the archive');
  const directory = archive.read(start, length);
  const entries = [];
  for (let at = 0, index = 0; index < count; index++) {
    if (at + 46 > directory.length || directory.readUInt32LE(at) !== 0x02014b50) {
      throw new Refusal('truncated or invalid central directory');
    }
    const nameLength = directory.readUInt16LE(at + 28);
    const extraLength = directory.readUInt16LE(at + 30);
    const next = at + 46 + nameLength + extraLength + directory.readUInt16LE(at + 32);
    if (next > directory.length) throw new Refusal('truncated or invalid central directory');
    const entry = {
      name: directory.toString('utf8', at + 46, at + 46 + nameLength),
      flags: directory.readUInt16LE(at + 8),
      method: directory.readUInt16LE(at + 10),
      crc: directory.readUInt32LE(at + 16),
      compressed: directory.readUInt32LE(at + 20),
      size: directory.readUInt32LE(at + 24),
      local: directory.readUInt32LE(at + 42)
    };
    // ZIP64 extended information replaces, in this order, each 32-bit field that holds 0xffffffff.
    const wide = ['size', 'compressed', 'local'].filter(field => entry[field] === 0xffffffff);
    if (wide.length) {
      const extra = directory.subarray(at + 46 + nameLength, at + 46 + nameLength + extraLength);
      let field = 0;
      while (field + 4 <= extra.length && extra.readUInt16LE(field) !== 0x0001) field += 4 + extra.readUInt16LE(field + 2);
      const body = field + 4 <= extra.length ? extra.subarray(field + 4, field + 4 + extra.readUInt16LE(field + 2)) : null;
      if (!body || body.length < wide.length * 8) throw new Refusal(`${entry.name} lacks its ZIP64 extended information`);
      wide.forEach((name, slot) => (entry[name] = offsetOf(body.readBigUInt64LE(slot * 8), `the ZIP64 ${name} of ${entry.name}`)));
    }
    entries.push(entry);
    at = next;
  }
  return { entries, dataEnd: start };
}

function emptyLibrary(relative, abi, storage) {
  return { path: relative, abi, storage, dataOffset: null, offsetAligned: null, machine: null, loads: [], problems: [] };
}

function addElf(library, bytes) {
  const elf = inspectElf(bytes, library.abi);
  library.machine = elf.machine;
  library.loads = elf.loads;
  library.problems.push(...elf.problems);
}

function checkEntry(archive, entry, dataEnd, abi, apk) {
  const storage = entry.method === 0 ? 'stored' : entry.method === 8 ? 'deflated' : `method ${entry.method}`;
  const library = emptyLibrary(entry.name, abi, storage);
  if (entry.local + 30 > dataEnd) throw new Refusal(`the local header of ${entry.name} lies outside the archive data`);
  const header = archive.read(entry.local, 30);
  if (header.readUInt32LE(0) !== 0x04034b50) throw new Refusal(`invalid local header for ${entry.name}`);
  library.dataOffset = entry.local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  if (library.dataOffset + entry.compressed > dataEnd) throw new Refusal(`the data of ${entry.name} lies outside the archive data`);
  // Android maps a stored library directly from the APK, so the data itself must start on a page.
  // A compressed library is extracted on installation, and bundletool sets the final offsets of an AAB.
  if (apk && entry.method === 0) {
    library.offsetAligned = library.dataOffset % PAGE_SIZE === 0;
    if (!library.offsetAligned) {
      library.problems.push(`stored data starts at ${hex(library.dataOffset)}, not a multiple of ${hex(PAGE_SIZE)}`);
    }
  }
  if (entry.flags & 0x0001) library.problems.push('encrypted entries cannot be checked');
  else if (entry.method !== 0 && entry.method !== 8) library.problems.push(`unsupported compression method ${entry.method}`);
  else if (entry.size > MAX_LIBRARY_BYTES) library.problems.push(`larger than ${MAX_LIBRARY_BYTES} bytes`);
  else if (entry.method === 0 && entry.compressed !== entry.size) library.problems.push('stored entry sizes disagree');
  else {
    const raw = archive.read(library.dataOffset, entry.compressed);
    let bytes = raw;
    if (entry.method === 8) {
      try {
        bytes = inflateRawSync(raw, { maxOutputLength: Math.max(1, entry.size) });
      } catch (error) {
        library.problems.push(`cannot inflate the entry (${error.code ?? error.message})`);
        return library;
      }
    }
    if (bytes.length !== entry.size) library.problems.push('inflated size does not match the central directory');
    else if (crc32(bytes) !== entry.crc) library.problems.push('CRC-32 does not match the central directory');
    else addElf(library, bytes);
  }
  return library;
}

function checkArchive(file, kind) {
  const archive = openArchive(file);
  try {
    const { entries, dataEnd } = readDirectory(archive);
    return entries
      .filter(entry => abiOf(entry.name))
      .map(entry => checkEntry(archive, entry, dataEnd, abiOf(entry.name), kind === 'apk'))
      .sort((a, b) => byName(a.path, b.path));
  } finally {
    archive.close();
  }
}

function checkDirectory(root) {
  const libraries = [];
  const visit = (directory, prefix) => {
    // Symbolic links are neither followed nor checked.
    for (const item of readdirSync(directory, { withFileTypes: true }).sort((a, b) => byName(a.name, b.name))) {
      const relative = prefix + item.name;
      const file = path.join(directory, item.name);
      if (item.isDirectory()) visit(file, relative + '/');
      const abi = item.isFile() && abiOf(relative);
      if (!abi) continue;
      const library = emptyLibrary(relative, abi, 'file');
      if (statSync(file).size > MAX_LIBRARY_BYTES) library.problems.push(`larger than ${MAX_LIBRARY_BYTES} bytes`);
      else addElf(library, readFileSync(file));
      libraries.push(library);
    }
  };
  visit(root, '');
  return libraries.sort((a, b) => byName(a.path, b.path));
}

/** Check one APK, AAB or AAR file, or every 64-bit library below one directory. */
export function checkInput(file) {
  const input = { path: file, kind: null, status: 'refused', problems: [], libraries: [] };
  try {
    const stats = statSync(file);
    const kind = stats.isDirectory() ? 'directory' : stats.isFile() ? KINDS.get(path.extname(file).toLowerCase()) : undefined;
    if (!kind) throw new Refusal('expected an .apk, .aab or .aar file or a directory');
    input.kind = kind;
    input.libraries = kind === 'directory' ? checkDirectory(file) : checkArchive(file, kind);
  } catch (error) {
    if (!(error instanceof Refusal) && typeof error?.code !== 'string') throw error;
    input.problems.push(error instanceof Refusal ? error.message : `cannot read: ${error.message}`);
    input.libraries = [];
    return input;
  }
  if (input.libraries.length === 0) input.problems.push('no arm64-v8a or x86_64 shared library was found');
  const failed = input.problems.length > 0 || input.libraries.some(library => library.problems.length > 0);
  input.status = failed ? 'fail' : 'pass';
  return input;
}

export function checkInputs(files) {
  const inputs = files.map(checkInput);
  return { pageSize: PAGE_SIZE, ok: inputs.every(input => input.status === 'pass'), inputs };
}

export function formatReport(report) {
  const lines = [
    `16 KB page alignment: each PT_LOAD p_align must be at least ${hex(PAGE_SIZE)}, no PT_GNU_RELRO may end ` +
      `in a 16 KB page that holds later writable data, and each stored APK library must start at a multiple of ${hex(PAGE_SIZE)}.`,
    ''
  ];
  for (const input of report.inputs) {
    if (input.status === 'refused') {
      lines.push(`REFUSED  ${input.path}: ${input.problems.join('; ')}`);
      continue;
    }
    const count = input.libraries.length;
    lines.push(`${input.status === 'pass' ? 'PASS' : 'FAIL'}  ${input.path} (${input.kind}, ${count} ${count === 1 ? 'library' : 'libraries'})`);
    for (const problem of input.problems) lines.push(`        - ${problem}`);
    for (const library of input.libraries) {
      const where = library.dataOffset === null ? library.storage : `${library.storage} at ${hex(library.dataOffset)}`;
      const aligns = [...new Set(library.loads.map(load => hex(load.align)))].join(', ') || 'none';
      lines.push(`  ${library.problems.length ? 'FAIL' : 'ok  '}  ${library.path}  ${where}, PT_LOAD align ${aligns}`);
      for (const problem of library.problems) lines.push(`        - ${problem}`);
    }
  }
  const total = report.inputs.length;
  const counted = status => report.inputs.filter(input => input.status === status).length;
  lines.push('', `${total} ${total === 1 ? 'input' : 'inputs'}: ${counted('pass')} passed, ${counted('fail')} failed, ${counted('refused')} refused.`);
  return lines.join('\n') + '\n';
}

/** Returns the exit status: 0 when every input passes, 1 when a library fails, 2 when an input or the usage is refused. */
export function main(args) {
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: { json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
  } catch (error) {
    process.stderr.write(`${error.message}\n${USAGE}\n`);
    return 2;
  }
  if (parsed.values.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  if (parsed.positionals.length === 0) {
    process.stderr.write(USAGE + '\n');
    return 2;
  }
  const report = checkInputs(parsed.positionals);
  process.stdout.write(parsed.values.json ? JSON.stringify(report, null, 2) + '\n' : formatReport(report));
  return report.inputs.some(input => input.status === 'refused') ? 2 : report.ok ? 0 : 1;
}

function invokedDirectly() {
  try {
    return pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
}

if (process.argv[1] && invokedDirectly()) process.exitCode = main(process.argv.slice(2));
